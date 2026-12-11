import { describe, expect, it } from "vitest";
import { JOIN_CODE_LENGTH, generateJoinCode } from "@/lib/join-code";

describe("generateJoinCode", () => {
  it("gera sempre seis dígitos", () => {
    expect(JOIN_CODE_LENGTH).toBe(6);
    for (let index = 0; index < 200; index += 1) expect(generateJoinCode()).toMatch(/^\d{6}$/);
  });

  it("completa com zeros à esquerda", () => {
    expect(generateJoinCode((array) => array.fill(7))).toBe("000007");
    expect(generateJoinCode((array) => array.fill(123_456_789))).toBe("456789");
  });
});
