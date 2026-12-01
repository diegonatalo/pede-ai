import { describe, expect, it, vi } from "vitest";
import { getStore } from "@/lib/store";
import type { Store } from "@/types/store";

// Fora do Next, o `server-only` sempre lança: aqui ele não faz nada, como no servidor.
vi.mock("server-only", () => ({}));

// O getStore daqui é o da memória, mesmo no CI (onde PEDE_AI_STORE=postgres vale para o job).
vi.stubEnv("PEDE_AI_STORE", "");

const holder = globalThis as typeof globalThis & { __pedeAiStores?: Map<string, Store> };

describe("getStore", () => {
  it("devolve sempre o mesmo store para o mesmo restaurante", () => {
    expect(getStore("demo")).toBe(getStore("demo"));
  });

  it("troca o mundo em memória quando o motor ganhou métodos novos (next dev)", () => {
    const old: Partial<Store> = { ...getStore("demo") };
    delete old.listSessionsSince;
    holder.__pedeAiStores = new Map([["demo", old as Store]]);
    const after = getStore("demo");
    expect(after).not.toBe(old);
    expect(typeof after.listSessionsSince).toBe("function");
    expect(getStore("demo")).toBe(after);
  });
});
