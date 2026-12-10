import { describe, expect, it } from "vitest";
import type { RateLimiter } from "@/lib/rate-limit";

/** Contrato do limitador (memória e Postgres): 3 tentativas erradas em 1 minuto. */
export const describeRateLimiterContract = (makeLimiter: (config: { failures: number; windowMs: number }) => RateLimiter) => {
  const MINUTE = 60_000;
  const T0 = Date.parse("2026-11-20T12:00:00.000Z");

  describe("limitador de tentativas", () => {
    it("deixa passar até o limite, barra a seguinte e libera quando a janela passa", async () => {
      const limiter = makeLimiter({ failures: 3, windowMs: MINUTE });
      for (const offset of [0, 1000, 2000]) expect(await limiter.claim("join:a", T0 + offset)).toBe(true);
      expect(await limiter.claim("join:a", T0 + 3000)).toBe(false);
      // Outra chave não é afetada.
      expect(await limiter.claim("join:b", T0 + 3000)).toBe(true);
      // A janela conta da primeira tentativa: passou um minuto, começa de novo.
      expect(await limiter.claim("join:a", T0 + MINUTE)).toBe(true);
    });

    it("devolver a tentativa (código certo) não conta como erro", async () => {
      const limiter = makeLimiter({ failures: 2, windowMs: MINUTE });
      for (let attempt = 0; attempt < 5; attempt += 1) {
        expect(await limiter.claim("join:c", T0)).toBe(true);
        await limiter.refund("join:c", T0);
      }
      expect(await limiter.claim("join:c", T0)).toBe(true);
      expect(await limiter.claim("join:c", T0)).toBe(true);
      expect(await limiter.claim("join:c", T0)).toBe(false);
    });

    it("muitas tentativas ao mesmo tempo não passam do limite", async () => {
      const limiter = makeLimiter({ failures: 5, windowMs: MINUTE });
      const results = await Promise.all(Array.from({ length: 30 }, () => limiter.claim("join:d", T0)));
      expect(results.filter(Boolean)).toHaveLength(5);
      expect(await limiter.claim("join:d", T0 + 1)).toBe(false);
    });

    it("apaga as contagens de um prefixo, sem tratar % e _ como curinga", async () => {
      const limiter = makeLimiter({ failures: 1, windowMs: MINUTE });
      for (const key of ["staff-pin-person:ana:x", "staff-pin-person:ana:y", "staff-pin-person:anabel:x", "staff-pin-person:a_a:x"]) {
        expect(await limiter.claim(key, T0)).toBe(true);
      }
      expect(await limiter.clear("staff-pin-person:ana:")).toBe(2);
      expect(await limiter.claim("staff-pin-person:ana:x", T0)).toBe(true);
      expect(await limiter.claim("staff-pin-person:anabel:x", T0)).toBe(false);
      expect(await limiter.clear("staff-pin-person:a%:")).toBe(0);
      expect(await limiter.clear("staff-pin-person:a_a:")).toBe(1);
    });

    it("diz quantas tentativas ainda cabem e quando a janela acaba, sem contar", async () => {
      const limiter = makeLimiter({ failures: 2, windowMs: MINUTE });
      expect(await limiter.peek("join:e", T0)).toBeNull();
      await limiter.claim("join:e", T0);
      expect(await limiter.peek("join:e", T0 + 1000)).toEqual({ remaining: 1, until: T0 + MINUTE });
      await limiter.claim("join:e", T0 + 1000);
      await limiter.claim("join:e", T0 + 2000);
      expect(await limiter.peek("join:e", T0 + 2000)).toEqual({ remaining: -1, until: T0 + MINUTE });
      // olhar não conta: a contagem continua a mesma
      expect(await limiter.peek("join:e", T0 + 2000)).toEqual({ remaining: -1, until: T0 + MINUTE });
      expect(await limiter.peek("join:e", T0 + MINUTE)).toBeNull();
    });

    it("apaga contagens antigas", async () => {
      const limiter = makeLimiter({ failures: 3, windowMs: MINUTE });
      await limiter.claim("join:velha", T0);
      await limiter.claim("join:nova", T0 + 10 * MINUTE);
      expect(await limiter.prune(T0 + MINUTE)).toBe(1);
      expect(await limiter.prune(T0 + MINUTE)).toBe(0);
    });
  });
};
