import { describe, expect, it } from "vitest";
import { storeKind, storeStartupNotice } from "@/lib/store/kind";

const url = "postgres://exemplo";
const production = { NODE_ENV: "production" };

describe("storeKind", () => {
  it("usa o Postgres na Vercel com DATABASE_URL", () => {
    expect(storeKind({ ...production, DATABASE_URL: url, VERCEL: "1" })).toBe("postgres");
  });

  it("usa memória no computador, mesmo com DATABASE_URL no .env.local", () => {
    expect(storeKind({ NODE_ENV: "development", DATABASE_URL: url })).toBe("memory");
    expect(storeKind({ NODE_ENV: "test" })).toBe("memory");
    expect(storeKind({})).toBe("memory");
  });

  it("na Vercel sem DATABASE_URL, para em vez de gravar na memória", () => {
    expect(() => storeKind({ ...production, VERCEL: "1" })).toThrow("DATABASE_URL ausente");
  });

  it("usa o Postgres fora da Vercel só quando pedido", () => {
    expect(storeKind({ DATABASE_URL: url, PEDE_AI_STORE: "postgres" })).toBe("postgres");
    expect(storeKind({ ...production, DATABASE_URL: url, PEDE_AI_STORE: "postgres" })).toBe("postgres");
  });

  it("em produção fora da Vercel, para sem PEDE_AI_STORE explícito, mesmo com DATABASE_URL", () => {
    expect(() => storeKind(production)).toThrow("PEDE_AI_STORE=memory");
    expect(() => storeKind({ ...production, DATABASE_URL: url })).toThrow("PEDE_AI_STORE=postgres");
    expect(() => storeKind({ ...production, PEDE_AI_STORE: "postgres" })).toThrow("sem DATABASE_URL");
    expect(() => storeKind({ ...production, PEDE_AI_STORE: "outro" })).toThrow("fora da Vercel");
  });

  it("em produção fora da Vercel, usa memória com PEDE_AI_STORE=memory (E2E)", () => {
    expect(storeKind({ ...production, PEDE_AI_STORE: "memory" })).toBe("memory");
    expect(storeKind({ ...production, PEDE_AI_STORE: "memory", DATABASE_URL: url })).toBe("memory");
  });

  it("não para o `next build` local, que não grava nada", () => {
    expect(storeKind({ ...production, NEXT_PHASE: "phase-production-build" })).toBe("memory");
  });
});

describe("storeStartupNotice", () => {
  it("fica quieto no computador, no Postgres e no build", () => {
    expect(storeStartupNotice({ NODE_ENV: "development" })).toBeNull();
    expect(storeStartupNotice({ ...production, VERCEL: "1", DATABASE_URL: url })).toBeNull();
    expect(storeStartupNotice({ ...production, NEXT_PHASE: "phase-production-build" })).toBeNull();
  });

  it("alerta quando a produção roda na memória de propósito", () => {
    expect(storeStartupNotice({ ...production, PEDE_AI_STORE: "memory" })).toMatchObject({
      level: "warn",
      message: expect.stringContaining("somem ao reiniciar"),
    });
  });

  it("dá erro quando falta escolher o banco em produção", () => {
    expect(storeStartupNotice(production)).toMatchObject({ level: "error", message: expect.stringContaining("PEDE_AI_STORE") });
    expect(storeStartupNotice({ ...production, VERCEL: "1" })).toMatchObject({ level: "error" });
  });
});
