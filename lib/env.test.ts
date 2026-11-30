import { describe, expect, it } from "vitest";
import { assertProductionSecrets, missingProductionSecrets } from "@/lib/env";

const build = { NEXT_PHASE: "phase-production-build", VERCEL_ENV: "production" };

describe("segredos de produção", () => {
  it("lista o que falta só no build de produção da Vercel", () => {
    expect(missingProductionSecrets(build, ["A", "B"])).toEqual(["A", "B"]);
    expect(missingProductionSecrets({ ...build, A: "x" }, ["A", "B"])).toEqual(["B"]);
    // fora do build (o app rodando), no preview e no computador, nunca para nada
    expect(missingProductionSecrets({ VERCEL_ENV: "production" }, ["A"])).toEqual([]);
    expect(missingProductionSecrets({ ...build, VERCEL_ENV: "preview" }, ["A"])).toEqual([]);
    expect(missingProductionSecrets({ NEXT_PHASE: "phase-production-build" }, ["A"])).toEqual([]);
  });

  it("interrompe o build com o nome do que falta", () => {
    expect(() => assertProductionSecrets(["SESSION_SECRET"], build)).toThrow("SESSION_SECRET");
    expect(() => assertProductionSecrets(["SESSION_SECRET"], { ...build, SESSION_SECRET: "x" })).not.toThrow();
  });
});
