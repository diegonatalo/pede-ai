// @vitest-environment node
import { describe, expect, it } from "vitest";
import { STAFF_PIN_POLICY, generateStaffPin, isStaffPin, staffPinKeyFor, staffPinLockMs } from "@/lib/staff-pin";

describe("staffPinLockMs", () => {
  const policy = { every: 5, baseMs: 60_000, maxMs: 60 * 60_000 };

  it("só bloqueia a cada 5 erros seguidos", () => {
    for (const attempts of [0, 1, 4, 6, 9]) expect(staffPinLockMs(attempts, policy)).toBeNull();
    expect(staffPinLockMs(5, policy)).toBe(60_000);
  });

  it("dobra o tempo a cada bloqueio, até 1 hora", () => {
    expect(staffPinLockMs(10, policy)).toBe(2 * 60_000);
    expect(staffPinLockMs(15, policy)).toBe(4 * 60_000);
    expect(staffPinLockMs(30, policy)).toBe(32 * 60_000);
    expect(staffPinLockMs(35, policy)).toBe(60 * 60_000);
    expect(staffPinLockMs(5_000, policy)).toBe(60 * 60_000);
  });

  it("usa a política padrão", () => {
    expect(staffPinLockMs(STAFF_PIN_POLICY.every)).toBe(STAFF_PIN_POLICY.baseMs);
  });
});

describe("isStaffPin", () => {
  it("aceita de 4 a 8 dígitos", () => {
    expect(isStaffPin("1111")).toBe(true);
    expect(isStaffPin("482913")).toBe(true);
    expect(isStaffPin("123")).toBe(false);
    expect(isStaffPin("123456789")).toBe(false);
    expect(isStaffPin("12a4")).toBe(false);
    expect(isStaffPin(1234)).toBe(false);
  });
});

describe("generateStaffPin", () => {
  it("gera sempre 6 dígitos, com zeros à esquerda", () => {
    for (let index = 0; index < 100; index += 1) expect(generateStaffPin()).toMatch(/^\d{6}$/);
    expect(generateStaffPin((array) => array.fill(42))).toBe("000042");
  });
});

describe("staffPinKeyFor", () => {
  const key = staffPinKeyFor("segredo");

  it("é estável e não contém o PIN", () => {
    expect(key("demo", "482913")).toBe(key("demo", "482913"));
    expect(key("demo", "482913")).not.toContain("482913");
  });

  it("muda com o restaurante, o PIN e a chave do app", () => {
    expect(key("demo", "482913")).not.toBe(key("outro", "482913"));
    expect(key("demo", "482913")).not.toBe(key("demo", "482914"));
    expect(staffPinKeyFor("outra-chave")("demo", "482913")).not.toBe(key("demo", "482913"));
  });
});
