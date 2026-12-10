// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@vercel/functions", () => ({ waitUntil: vi.fn() }));

import { purgeExpiredAuthData } from "@/lib/auth-cleanup";
import { withAuthModelsOnly } from "@/lib/auth/cleanup";

describe("withAuthModelsOnly", () => {
  it("passa as tabelas do login e pula o rateLimit, que o pede-ai guarda em rate_limits", async () => {
    const deleteMany = vi.fn(async (data: { model: string }) => {
      if (!["user", "session", "account", "verification"].includes(data.model)) {
        throw new Error(`Model "${data.model}" not found in schema`);
      }
      return 1;
    });
    const ctx = withAuthModelsOnly({ context: { adapter: { deleteMany } } });
    // sem o filtro, o erro do rateLimit pararia a limpeza antes dos cadastros não confirmados
    await expect(purgeExpiredAuthData(ctx!.context.adapter, Date.UTC(2026, 0, 10))).resolves.toBeUndefined();
    expect(deleteMany.mock.calls.map(([data]) => data.model)).toEqual(["session", "verification", "user"]);
  });

  it("fora de uma requisição (sem contexto), continua sem contexto", () => {
    expect(withAuthModelsOnly(null)).toBeNull();
    expect(withAuthModelsOnly(undefined)).toBeUndefined();
  });
});
