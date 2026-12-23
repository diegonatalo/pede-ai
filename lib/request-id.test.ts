import { describe, expect, it } from "vitest";
import { REQUEST_ID, newRequestId } from "@/lib/request-id";

describe("newRequestId", () => {
  it("sorteia 32 caracteres hexadecimais, com os zeros à esquerda de cada byte", () => {
    expect(newRequestId((bytes) => bytes.fill(7))).toBe("07".repeat(16));
    expect(newRequestId()).toMatch(REQUEST_ID);
  });

  it("não repete", () => {
    expect(new Set(Array.from({ length: 100 }, () => newRequestId())).size).toBe(100);
  });
});
