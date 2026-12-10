// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const waitUntil = vi.hoisted(() => vi.fn());
vi.mock("@vercel/functions", () => ({ waitUntil }));

import {
  RATE_LIMIT_KEEP_MS,
  UNCONFIRMED_ACCOUNT_DAYS,
  deleteAccountLeftovers,
  purgeExpiredAuthData,
  resetAuthCleanupForTests,
  scheduleAuthCleanup,
} from "@/lib/auth-cleanup";

/*
 * As regras pelo adaptador do Better Auth, com um adaptador falso que só registra os
 * pedidos. O lib/auth.test.ts do app confere a exclusão da conta com o adaptador em memória.
 */

const deleteMany = vi.fn<(data: { model: string; where: unknown[] }) => Promise<number>>(async () => 0);
const ctx = { context: { adapter: { deleteMany } } };
const NOW = Date.UTC(2026, 0, 10);
const DAY = 24 * 60 * 60 * 1000;

beforeEach(() => {
  deleteMany.mockReset();
  deleteMany.mockResolvedValue(0);
  waitUntil.mockReset();
  resetAuthCleanupForTests();
});

describe("purgeExpiredAuthData", () => {
  it("apaga sessões e links vencidos, contagens paradas e contas nunca confirmadas", async () => {
    await purgeExpiredAuthData(ctx.context.adapter, NOW);
    expect(deleteMany.mock.calls.map(([data]) => data)).toEqual([
      { model: "session", where: [{ field: "expiresAt", operator: "lt", value: new Date(NOW) }] },
      { model: "verification", where: [{ field: "expiresAt", operator: "lt", value: new Date(NOW) }] },
      { model: "rateLimit", where: [{ field: "lastRequest", operator: "lt", value: NOW - RATE_LIMIT_KEEP_MS }] },
      {
        model: "user",
        where: [
          { field: "emailVerified", value: false },
          { field: "createdAt", operator: "lt", value: new Date(NOW - UNCONFIRMED_ACCOUNT_DAYS * DAY) },
        ],
      },
    ]);
  });

  it("uma parte que falha não impede as outras", async () => {
    deleteMany.mockImplementation(async ({ model }) => {
      if (model === "rateLimit") throw new Error("Model rateLimit not found");
      return 0;
    });
    await expect(purgeExpiredAuthData(ctx.context.adapter, NOW)).rejects.toThrow("rateLimit");
    expect(deleteMany.mock.calls.map(([data]) => data.model)).toEqual(["session", "verification", "rateLimit", "user"]);
  });
});

describe("scheduleAuthCleanup", () => {
  it("roda depois da resposta e no máximo uma vez por hora", async () => {
    scheduleAuthCleanup(ctx, NOW);
    scheduleAuthCleanup(ctx, NOW + 30 * 60 * 1000);
    expect(waitUntil).toHaveBeenCalledTimes(1);
    await waitUntil.mock.calls[0][0];
    scheduleAuthCleanup(ctx, NOW + 61 * 60 * 1000);
    expect(waitUntil).toHaveBeenCalledTimes(2);
  });

  it("fora de uma requisição (sem contexto), não faz nada", () => {
    scheduleAuthCleanup(null, NOW);
    expect(waitUntil).not.toHaveBeenCalled();
  });

  it("um erro do banco vai para o log sem dado pessoal e não quebra o login", async () => {
    deleteMany.mockRejectedValueOnce(new Error("falhou para ana@exemplo.com"));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    scheduleAuthCleanup(ctx, NOW);
    await expect(waitUntil.mock.calls[0][0]).resolves.toBeUndefined();
    expect(log).toHaveBeenCalledWith("Limpeza da conta falhou:", "Error");
    log.mockRestore();
  });
});

describe("deleteAccountLeftovers", () => {
  it("apaga os links de troca de senha da conta excluída", async () => {
    await deleteAccountLeftovers({ id: "u1" }, ctx);
    expect(deleteMany).toHaveBeenCalledWith({ model: "verification", where: [{ field: "value", value: "u1" }] });
  });
});
