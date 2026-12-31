import { betterAuth } from "better-auth";
import { APIError } from "better-auth/api";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { memoryAdapter } from "better-auth/adapters/memory";
import { waitUntil } from "@vercel/functions";
import { ACCOUNT_EMAIL_RATE_LIMITS, accountEmailAllowance, accountEmails } from "@/lib/account-emails";
import { deleteOwnedRestaurants } from "@/lib/api/account";
import {
  authBaseURL,
  authRateLimitEnabled,
  authSecret,
  missingSecretOnVercel,
  PASSWORD_MIN,
  USER_NAME_MAX,
} from "@/lib/auth/config";
import { guardAccountRoutes, limitUser } from "@/lib/auth-guard";
import { deleteAccountLeftovers, scheduleAuthCleanup } from "@/lib/auth-cleanup";
import { AUTH_SCHEMA, withAuthModelsOnly } from "@/lib/auth/cleanup";
import { createAuthRateLimit } from "@/lib/auth/rate-limit";
import { ACCOUNT_WRITE_LIMIT, accountWriteKey, consumeRateLimit } from "@/lib/rate-limit";
import { db } from "@/lib/db";
import { SITE_NAME, SITE_URL } from "@/lib/site";
import { getRateLimiter, getRegistry, storeKind } from "@/lib/store";
import { createMemoryAttemptCounter } from "@/lib/store/memory";
import { createPostgresAttemptCounter } from "@/lib/store/postgres";
import { termsAcceptance } from "@/lib/terms";

type Env = Record<string, string | undefined>;

const termsNotAccepted = () =>
  new APIError("BAD_REQUEST", { code: "TERMS_NOT_ACCEPTED", message: "Aceite a versão atual dos termos de uso." });

/** Banco do login: o Postgres quando o app usa o Postgres; memória no resto (CI, E2E, `pnpm dev`). */
const database = (env: Env) => {
  if (storeKind(env) === "postgres") {
    return drizzleAdapter(db, {
      provider: "pg",
      schema: AUTH_SCHEMA,
      // o cadastro grava o usuário e a senha juntos: sem isso, uma falha deixa a conta sem senha
      transaction: true,
    });
  }
  // Mesmo motivo do store: o globalThis sobrevive ao recarregamento e às cópias do módulo por rota.
  const holder = globalThis as typeof globalThis & { __pedeAiAuthMemory?: Record<string, unknown[]> };
  holder.__pedeAiAuthMemory ??= { user: [], session: [], account: [], verification: [] };
  return memoryAdapter(holder.__pedeAiAuthMemory as Record<string, never[]>);
};

/**
 * Login das contas dos donos de restaurante: e-mail e senha, com o e-mail confirmado antes de
 * entrar e "esqueci minha senha" pelos e-mails do Resend (lib/account-emails.ts).
 */
export const createAuth = (env: Env = process.env) => {
  if (missingSecretOnVercel(env)) {
    console.warn("pede-ai: defina SESSION_SECRET (ou BETTER_AUTH_SECRET) na Vercel; sem ela, as sessões caem entre instâncias.");
  }
  // Os e-mails da conta têm limite por destinatário e um teto diário (lib/account-emails.ts),
  // contados na mesma tabela das outras contagens (no Postgres, valem em todas as instâncias).
  // Ligados junto com o limite de tentativas: o E2E desliga os dois com AUTH_RATE_LIMIT=off.
  const counter = storeKind(env) === "postgres" ? createPostgresAttemptCounter(db) : createMemoryAttemptCounter();
  const allow = authRateLimitEnabled(env)
    ? accountEmailAllowance((key, limit) => consumeRateLimit(counter, key, limit))
    : async () => true;
  // referência adiada: o auth.$context só é lido quando alguém troca a senha
  const emails = accountEmails(() => auth.$context, allow);
  const auth = betterAuth({
    appName: SITE_NAME,
    baseURL: authBaseURL(env, SITE_URL),
    secret: authSecret(env),
    database: database(env),
    // excluir a conta sempre pede a senha (lib/auth-guard.ts)
    hooks: { before: guardAccountRoutes() },
    // Limite de tentativas sempre em produção, contado no Postgres quando o app o usa. O E2E
    // desliga com AUTH_RATE_LIMIT=off: todos os testes vêm do mesmo endereço e criariam contas
    // mais rápido que o limite de cadastro (3 a cada 10 s).
    rateLimit: {
      enabled: authRateLimitEnabled(env),
      // a senha de quem já está logado não pode ser adivinhada pela exclusão da conta, e os
      // pedidos que mandam e-mail têm limite próprio (lib/account-emails.ts)
      customRules: { "/delete-user": { window: 60, max: 5 }, ...ACCOUNT_EMAIL_RATE_LIMITS },
      ...(storeKind(env) === "postgres" && {
        customStorage: createAuthRateLimit(createPostgresAttemptCounter(db), authSecret(env)),
      }),
    },
    user: {
      // Aceite dos termos: o navegador manda a versão; a data é sempre a do servidor.
      additionalFields: {
        termsVersion: { type: "string", required: false, input: true },
        termsAcceptedAt: { type: "date", required: false, input: false },
      },
      // A pessoa apaga a própria conta confirmando a senha; os restaurantes dela vão junto (LGPD).
      deleteUser: {
        enabled: true,
        beforeDelete: async (user) => {
          await deleteOwnedRestaurants(getRegistry(), user.id);
          await getRateLimiter(ACCOUNT_WRITE_LIMIT).clear(accountWriteKey(user.id));
        },
      },
    },
    databaseHooks: {
      user: {
        // Sem aceitar a versão atual dos termos, a conta não é criada.
        create: {
          before: async (user) => {
            const accepted = termsAcceptance(user.termsVersion, new Date());
            if (!accepted) throw termsNotAccepted();
            return { data: limitUser({ ...user, ...accepted }, USER_NAME_MAX) };
          },
        },
        // Quem já tem conta aceita a versão nova pela tela da conta (`updateUser`).
        update: {
          before: async (data) => {
            if (data.termsVersion === undefined) return { data: limitUser(data, USER_NAME_MAX) };
            const accepted = termsAcceptance(data.termsVersion, new Date());
            if (!accepted) throw termsNotAccepted();
            return { data: limitUser({ ...data, ...accepted }, USER_NAME_MAX) };
          },
        },
        // o Better Auth deixa os links de troca de senha da conta excluída (lib/auth-cleanup.ts)
        delete: { after: async (user, ctx) => deleteAccountLeftovers(user, ctx) },
      },
      // Depois de cada login, no máximo uma vez por hora: apaga sessões e links vencidos e os
      // cadastros nunca confirmados há 7 dias (lib/auth-cleanup.ts). As contagens de tentativas
      // ficam em `rate_limits` e saem na rotina diária (lib/auth/cleanup.ts).
      session: { create: { after: async (_session, ctx) => scheduleAuthCleanup(withAuthModelsOnly(ctx)) } },
    },
    // Os e-mails saem depois da resposta: com conta ou sem, "esqueci minha senha" responde no
    // mesmo tempo, sem revelar quem tem conta, e uma falha do Resend vai só para o log.
    advanced: {
      backgroundTasks: { handler: waitUntil },
      // o IP do limite de tentativas: na Vercel, o cabeçalho que ela mesma escreve (um
      // x-forwarded-for com vários IPs juntaria todo mundo num balde só)
      ipAddress: { ipAddressHeaders: ["x-vercel-forwarded-for", "x-forwarded-for"] },
    },
    // a senha só muda pelo link do e-mail, que tira os outros aparelhos da conta; a troca
    // pela API (sem tela no app) não tiraria
    disabledPaths: ["/change-password"],
    emailAndPassword: {
      enabled: true,
      minPasswordLength: PASSWORD_MIN,
      ...emails.emailAndPassword,
    },
    // confirmação de e-mail obrigatória e "esqueci minha senha" (lib/account-emails.ts)
    emailVerification: emails.emailVerification,
  });
  return auth;
};

export type Auth = ReturnType<typeof createAuth>;

const holder = globalThis as typeof globalThis & { __pedeAiAuth?: Auth };

export const getAuth = (): Auth => {
  holder.__pedeAiAuth ??= createAuth();
  return holder.__pedeAiAuth;
};
