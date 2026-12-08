import { readSessionSecret } from "@/lib/api/config";

type Env = Record<string, string | undefined>;

/** Nome da pessoa da conta: o mesmo limite no formulário e no servidor. */
export const USER_NAME_MAX = 60;

/** Tamanho mínimo da senha: o mesmo no formulário e no servidor. */
export const PASSWORD_MIN = 8;

/** Hosts locais aceitos fora da Vercel (`pnpm dev`, `pnpm start` do E2E), em qualquer porta. */
const LOCAL_HOSTS = ["localhost:*", "127.0.0.1:*"];

/**
 * Endereço base do login. Na Vercel, o endereço publicado; no computador, o host da própria
 * requisição, desde que seja local (o Better Auth recusa hosts fora da lista).
 */
export const authBaseURL = (env: Env, siteUrl: string) =>
  env.VERCEL
    ? (env.BETTER_AUTH_URL ?? siteUrl)
    : { allowedHosts: LOCAL_HOSTS, protocol: "http" as const, fallback: "http://localhost:3000" };

/**
 * Chave do login: `BETTER_AUTH_SECRET`, senão a mesma `SESSION_SECRET` dos cookies do app,
 * para não exigir mais uma variável. Sem nenhuma das duas, uma chave aleatória por processo
 * (só serve num processo só, como no computador).
 */
export const authSecret = (env: Env) => env.BETTER_AUTH_SECRET || readSessionSecret(env);

/** Na Vercel sem chave fixa, cada instância teria a própria chave e as sessões cairiam. */
export const missingSecretOnVercel = (env: Env) =>
  Boolean(env.VERCEL) && !env.BETTER_AUTH_SECRET && !env.SESSION_SECRET;

/**
 * Limite de tentativas do login: sempre ligado em produção (na Vercel ou num `next start` em
 * outro servidor). O E2E desliga com `AUTH_RATE_LIMIT=off` (playwright.config.ts), porque todos
 * os testes vêm do mesmo endereço e criam contas mais rápido que o limite de cadastro.
 */
export const authRateLimitEnabled = (env: Env) =>
  (env.NODE_ENV === "production" || Boolean(env.VERCEL)) &&
  // o "off" nunca vale em produção na Vercel: uma variável configurada por engano não desliga o limite
  (env.AUTH_RATE_LIMIT !== "off" || env.VERCEL_ENV === "production");
