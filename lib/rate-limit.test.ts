// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  JOIN_HARD_LIMIT,
  JOIN_LIMIT,
  addressGuardFor,
  clientIp,
  guardFor,
  hardScope,
  networkOf,
  rateKey,
  windowActive,
} from "@/lib/rate-limit";
import { createMemoryRateLimiter } from "@/lib/store/memory";

describe("networkOf", () => {
  it("mantém o IPv4 e agrupa o IPv6 pela faixa /64", () => {
    expect(networkOf("200.1.2.3")).toBe("200.1.2.3");
    expect(networkOf("2804:14c:5b80:8a10:1c2d:3e4f:5a6b:7c8d")).toBe("2804:14c:5b80:8a10::/64");
    expect(networkOf("2804:14c:5b80:8a10::1")).toBe("2804:14c:5b80:8a10::/64");
    expect(networkOf("2804:14c::1")).toBe("2804:14c:0:0::/64");
    expect(networkOf("[2804:14C:5B80:8A10::abcd]")).toBe("2804:14c:5b80:8a10::/64");
    expect(networkOf("::ffff:200.1.2.3")).toBe("200.1.2.3");
    expect(networkOf("fe80::1%eth0")).toBe("fe80:0:0:0::/64");
  });

  it("endereços da mesma faixa /64 dividem a mesma chave", () => {
    expect(rateKey("join", "2804:14c:5b80:8a10::1", "s")).toBe(rateKey("join", "2804:14c:5b80:8a10::ffff", "s"));
    expect(rateKey("join", "2804:14c:5b80:8a10::1", "s")).not.toBe(rateKey("join", "2804:14c:5b80:8a11::1", "s"));
  });
});

describe("clientIp", () => {
  it("usa o primeiro endereço do x-forwarded-for, depois o x-real-ip", () => {
    expect(clientIp(new Headers({ "x-forwarded-for": "200.1.2.3, 10.0.0.1" }))).toBe("200.1.2.3");
    expect(clientIp(new Headers({ "x-real-ip": "200.9.9.9" }))).toBe("200.9.9.9");
    expect(clientIp(new Headers())).toBe("local");
  });
});

describe("rateKey", () => {
  it("guarda um HMAC do endereço, nunca o endereço, separado por escopo", () => {
    const key = rateKey("join", "200.1.2.3", "segredo");
    expect(key.startsWith("join:")).toBe(true);
    expect(key).not.toContain("200.1.2.3");
    expect(rateKey("join", "200.1.2.3", "segredo")).toBe(key);
    expect(rateKey("join", "200.1.2.4", "segredo")).not.toBe(key);
    expect(rateKey("join", "200.1.2.3", "outro")).not.toBe(key);
    expect(rateKey("login", "200.1.2.3", "segredo")).not.toBe(key);
  });
});

describe("windowActive", () => {
  it("vale enquanto não passou a janela", () => {
    expect(windowActive(1000, 1500, 600)).toBe(true);
    expect(windowActive(1000, 1600, 600)).toBe(false);
  });
});

describe("addressGuardFor", () => {
  it("diz se o endereço está dentro, passou do limite ou chegou ao teto, e devolve nos dois", async () => {
    const soft = createMemoryRateLimiter({ failures: 1, windowMs: 60_000 });
    const hard = createMemoryRateLimiter({ failures: 2, windowMs: 60_000 });
    const guard = addressGuardFor(guardFor(soft, "join:x", () => 0), guardFor(hard, `${hardScope("join")}:x`, () => 0));
    expect(await guard.claim()).toBe("ok");
    expect(await guard.claim()).toBe("over");
    await guard.refund();
    expect(await guard.claim()).toBe("over");
    expect(await guard.claim()).toBe("blocked");
    expect(hardScope("join")).toBe("join-hard");
  });

  it("deixa o teto no dobro do limite, na mesma janela", () => {
    expect(JOIN_HARD_LIMIT).toEqual({ failures: JOIN_LIMIT.failures * 2, windowMs: JOIN_LIMIT.windowMs });
  });
});
