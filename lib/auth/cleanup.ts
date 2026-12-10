import type { HookContext } from "@/lib/auth-cleanup";
import { authAccounts, authSessions, authUsers, authVerifications } from "@/lib/db/schema";

/** As tabelas do login no Postgres, com os nomes de modelo do Better Auth (lib/auth/server.ts). */
export const AUTH_SCHEMA = { user: authUsers, session: authSessions, account: authAccounts, verification: authVerifications };

/**
 * O `lib/auth-cleanup.ts` (igual ao modelo) também apaga as contagens do modelo `rateLimit` do
 * Better Auth. O pede-ai não tem esse modelo: o limite do login fica na tabela `rate_limits`,
 * com o IP em HMAC (lib/auth/rate-limit.ts), e a rotina diária (`/api/cron/privacy`) já apaga
 * as contagens velhas. Sem este filtro, o adaptador lançaria "Model rateLimit not found" e a
 * limpeza pararia antes de apagar os cadastros nunca confirmados.
 */
const AUTH_MODELS: readonly string[] = Object.keys(AUTH_SCHEMA);

export const withAuthModelsOnly = (ctx: HookContext): HookContext => {
  if (!ctx) return ctx;
  const { adapter } = ctx.context;
  return {
    context: {
      adapter: {
        deleteMany: async (data) =>
          AUTH_MODELS.includes(data.model) ? adapter.deleteMany(data) : 0,
      },
    },
  };
};
