import { purgeExpiredAuthData } from "@/lib/auth-cleanup";
import { withAuthModelsOnly } from "@/lib/auth/cleanup";
import { getAuth } from "@/lib/auth/server";
import type { PrivacyCleanupDeps } from "@/lib/privacy-cleanup";
import { getRateLimiter, getRegistry } from "@/lib/store";

/** Apaga o que venceu no login (sessões, links e cadastros não confirmados), fora de um login. */
const purgeAuth = async (nowMs: number) => {
  const ctx = withAuthModelsOnly({ context: await getAuth().$context });
  if (ctx) await purgeExpiredAuthData(ctx.context.adapter, nowMs);
};

/** A rotina diária limpa tudo; a que roda depois das ações da equipe deixa o login com o próprio gancho. */
export const privacyCleanupDeps = ({ withAuth }: { withAuth: boolean }): PrivacyCleanupDeps => ({
  registry: getRegistry(),
  limiter: getRateLimiter(),
  ...(withAuth && { purgeAuth }),
});
