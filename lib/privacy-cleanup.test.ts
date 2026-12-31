// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const waitUntil = vi.hoisted(() => vi.fn());
vi.mock("@vercel/functions", () => ({ waitUntil }));

import {
  RATE_LIMIT_KEEP_MS,
  resetPrivacyCleanupForTests,
  runPrivacyCleanup,
  schedulePrivacyCleanup,
  type PrivacyCleanupDeps,
} from "@/lib/privacy-cleanup";

const NOW = new Date("2026-12-10T12:00:00.000Z");
const CUTOFF = "2026-11-10T12:00:00.000Z";

const deps = () => {
  const anonymizeExpired = vi.fn<PrivacyCleanupDeps["registry"]["anonymizeExpired"]>(async () => 3);
  const prune = vi.fn<PrivacyCleanupDeps["limiter"]["prune"]>(async () => 5);
  const purgeAuth = vi.fn(async () => {});
  return { registry: { anonymizeExpired }, limiter: { prune }, purgeAuth };
};

beforeEach(() => {
  waitUntil.mockReset();
  resetPrivacyCleanupForTests();
});

describe("runPrivacyCleanup", () => {
  it("anonimiza as mesas fechadas há 30 dias e o que foi escrito há 30 dias nas abertas e apaga contagens velhas", async () => {
    const d = deps();
    expect(await runPrivacyCleanup(d, NOW)).toEqual({
      retentionDays: 30,
      cutoff: CUTOFF,
      anonymizedTabs: 3,
      prunedRateLimits: 5,
    });
    expect(d.registry.anonymizeExpired).toHaveBeenCalledWith({ closedBefore: CUTOFF, writtenBefore: CUTOFF });
    expect(d.limiter.prune).toHaveBeenCalledWith(NOW.getTime() - RATE_LIMIT_KEEP_MS);
    expect(d.purgeAuth).toHaveBeenCalledWith(NOW.getTime());
  });

  it("sem a limpeza do login, faz o resto", async () => {
    const { registry, limiter } = deps();
    await expect(runPrivacyCleanup({ registry, limiter }, NOW)).resolves.toMatchObject({ anonymizedTabs: 3 });
  });
});

describe("schedulePrivacyCleanup", () => {
  it("roda depois da resposta e no máximo uma vez por hora", async () => {
    const d = deps();
    schedulePrivacyCleanup(() => d, NOW.getTime());
    schedulePrivacyCleanup(() => d, NOW.getTime() + 30 * 60_000);
    expect(waitUntil).toHaveBeenCalledTimes(1);
    await waitUntil.mock.calls[0][0];
    expect(d.registry.anonymizeExpired).toHaveBeenCalledTimes(1);
    schedulePrivacyCleanup(() => d, NOW.getTime() + 61 * 60_000);
    expect(waitUntil).toHaveBeenCalledTimes(2);
  });

  it("um erro do banco vai para o log sem dado pessoal e não quebra a ação", async () => {
    const d = deps();
    d.registry.anonymizeExpired.mockRejectedValueOnce(new Error("falhou na comanda da Ana"));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    schedulePrivacyCleanup(() => d, NOW.getTime());
    await expect(waitUntil.mock.calls[0][0]).resolves.toBeUndefined();
    expect(log).toHaveBeenCalledWith("Limpeza de privacidade falhou:", "Error");
    log.mockRestore();
  });
});
