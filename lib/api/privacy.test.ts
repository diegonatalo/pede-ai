// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
// o login e o store em memória, como no `pnpm dev`
vi.stubEnv("PEDE_AI_STORE", "");
vi.stubEnv("DATABASE_URL", "");

import { privacyCleanupDeps } from "@/lib/api/privacy";
import { getAuth } from "@/lib/auth/server";
import { runPrivacyCleanup } from "@/lib/privacy-cleanup";

describe("privacyCleanupDeps", () => {
  it("a rotina diária também limpa o login; a que roda depois das ações da equipe, não", () => {
    expect(privacyCleanupDeps({ withAuth: true }).purgeAuth).toBeTypeOf("function");
    expect(privacyCleanupDeps({ withAuth: false }).purgeAuth).toBeUndefined();
  });

  it("apaga as sessões vencidas do login, fora de um login", async () => {
    const ctx = await getAuth().$context;
    const now = Date.now();
    await ctx.adapter.create({
      model: "user",
      data: { id: "dono-velho", name: "Dono", email: "dono-velho@exemplo.com", emailVerified: true, createdAt: new Date(now), updatedAt: new Date(now) },
      forceAllowId: true,
    });
    for (const [id, offset] of [["vencida", -1000], ["valendo", 60_000]] as const) {
      await ctx.adapter.create({
        model: "session",
        data: { id, token: id, userId: "dono-velho", expiresAt: new Date(now + offset), createdAt: new Date(now), updatedAt: new Date(now) },
        forceAllowId: true,
      });
    }
    await runPrivacyCleanup(privacyCleanupDeps({ withAuth: true }), new Date(now));
    const left = await ctx.adapter.findMany<{ id: string }>({ model: "session", where: [{ field: "userId", value: "dono-velho" }] });
    expect(left.map((row) => row.id)).toEqual(["valendo"]);
  });
});
