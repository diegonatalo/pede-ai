import { waitUntil } from "@vercel/functions";
import { RETENTION_DAYS, retentionCutoff } from "@/lib/privacy";
import type { RateLimiter } from "@/lib/rate-limit";
import type { RestaurantRegistry } from "@/types/store";

/*
 * Rotina de privacidade (LGPD): o que a política promete apagar, apagado de verdade.
 * Roda de dois jeitos, para não depender só de um agendador:
 * - todo dia, pela rota `/api/cron/privacy` (agendada em `.github/workflows/privacy-cleanup.yml`);
 * - depois de uma ação da equipe, no máximo uma vez por hora em cada instância
 *   (`schedulePrivacyCleanup`), sem cron nem segredo. Se o GitHub desligar o agendamento
 *   (60 dias sem commits), a limpeza continua enquanto algum restaurante usa o sistema.
 */

/** Contagens de tentativas só valem por minutos; as de mais de um dia já não servem para nada. */
export const RATE_LIMIT_KEEP_MS = 24 * 60 * 60 * 1000;
const RUN_EVERY_MS = 60 * 60 * 1000;

export type PrivacyCleanupDeps = {
  registry: Pick<RestaurantRegistry, "anonymizeExpired">;
  limiter: Pick<RateLimiter, "prune">;
  /** Sessões, links e cadastros não confirmados vencidos do login (lib/auth-cleanup.ts). */
  purgeAuth?: (nowMs: number) => Promise<void>;
};

/**
 * Nas mesas fechadas há mais de `RETENTION_DAYS` dias, troca o nome das comandas por "Cliente" e
 * apaga observações e recados. Nas que continuam abertas, faz o mesmo com o que foi escrito há mais
 * de `RETENTION_DAYS` dias: uma mesa pode ficar aberta de um dia para o outro sem ninguém fechar.
 * Apaga também as contagens de tentativas velhas. Devolve só números, sem dado pessoal.
 */
export const runPrivacyCleanup = async (deps: PrivacyCleanupDeps, now: Date = new Date()) => {
  const cutoff = retentionCutoff(now);
  const anonymizedTabs = await deps.registry.anonymizeExpired({ closedBefore: cutoff, writtenBefore: cutoff });
  const prunedRateLimits = await deps.limiter.prune(now.getTime() - RATE_LIMIT_KEEP_MS);
  await deps.purgeAuth?.(now.getTime());
  return { retentionDays: RETENTION_DAYS, cutoff, anonymizedTabs, prunedRateLimits };
};

let lastRun = 0;

/**
 * Agenda a rotina para depois da resposta, no máximo uma vez por hora nesta instância. Um erro
 * vai para o log sem dado pessoal e não atrapalha a ação de quem está usando o sistema.
 */
export const schedulePrivacyCleanup = (deps: () => PrivacyCleanupDeps, now: number = Date.now()): void => {
  if (now - lastRun < RUN_EVERY_MS) return;
  lastRun = now;
  waitUntil(
    runPrivacyCleanup(deps(), new Date(now)).then(
      () => undefined,
      (error: unknown) => {
        console.error("Limpeza de privacidade falhou:", error instanceof Error ? error.name : "erro");
      },
    ),
  );
};

/** Só para os testes: volta o relógio da rotina. */
export const resetPrivacyCleanupForTests = () => {
  lastRun = 0;
};
