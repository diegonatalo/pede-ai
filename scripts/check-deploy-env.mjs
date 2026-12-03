// Confere os segredos de produção ANTES das migrações. O pnpm roda `prevercel-build` antes do
// `vercel-build` (`drizzle-kit migrate && next build`): sem isto, a conferência só acontecia dentro
// do `next build` (lib/api/config.ts), depois que a migração já tinha mudado o banco de produção, e
// o banco ficava à frente do código que continuava no ar.
import { pathToFileURL } from "node:url";

/** Segredos sem os quais o deploy de produção não sobe. Os mesmos de lib/api/config.ts (o teste confere). */
export const DEPLOY_SECRETS = ["SESSION_SECRET", "CRON_SECRET"];

/** O que falta, só no deploy de produção da Vercel; no computador, no CI e no preview, nada. */
export const missingDeploySecrets = (env) =>
  env.VERCEL_ENV === "production" ? DEPLOY_SECRETS.filter((name) => !env[name]) : [];

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const missing = missingDeploySecrets(process.env);
  if (missing.length) {
    console.error(
      `Defina na Vercel (Production): ${missing.join(", ")}. O deploy parou antes das migrações, e o banco não mudou.`,
    );
    process.exit(1);
  }
}
