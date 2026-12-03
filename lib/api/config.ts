import { assertProductionSecrets } from "@/lib/env";

/**
 * Cookies e PINs da equipe dependem de SESSION_SECRET; a limpeza LGPD diária, de CRON_SECRET.
 * O deploy confere os mesmos antes das migrações (scripts/check-deploy-env.mjs); este fica
 * como segunda linha, para o `next build` rodado sem o `prevercel-build`.
 */
export const PRODUCTION_SECRETS = ["SESSION_SECRET", "CRON_SECRET"] as const;

assertProductionSecrets(PRODUCTION_SECRETS);

type Env = Record<string, string | undefined>;

const holder = globalThis as typeof globalThis & { __pedeAiSecret?: string };

/**
 * Chave que assina os cookies. Sem `SESSION_SECRET`, usa uma aleatória por processo:
 * serve para o adaptador em memória, que também vive num processo só.
 */
export const readSessionSecret = (env: Env): string => {
  if (env.SESSION_SECRET) return env.SESSION_SECRET;
  holder.__pedeAiSecret ??= Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url");
  return holder.__pedeAiSecret;
};
