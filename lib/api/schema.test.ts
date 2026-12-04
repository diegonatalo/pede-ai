import { describe, expect, it } from "vitest";
import { orderBody, parseAfter, parseWith, settingsBody } from "@/lib/api/schema";

describe("parseWith", () => {
  it("aceita só objetos simples", () => {
    expect(parseWith(settingsBody, {})).toEqual({});
    expect(parseWith(settingsBody, [])).toBeNull();
    expect(parseWith(settingsBody, null)).toBeNull();
    expect(parseWith(settingsBody, "x")).toBeNull();
  });
});

describe("orderBody", () => {
  const line = { menuItemId: "m1", quantity: 1 };

  it("separa observação ausente, texto e tipo errado", () => {
    expect(parseWith(orderBody, { tabId: "t1", lines: [line] })?.lines[0].note).toBeUndefined();
    expect(parseWith(orderBody, { tabId: "t1", lines: [{ ...line, note: "sem gelo" }] })?.lines[0].note).toBe("sem gelo");
    expect(parseWith(orderBody, { tabId: "t1", lines: [{ ...line, note: 3 }] })).toBeNull();
    expect(parseWith(orderBody, { tabId: "t1", lines: [{ ...line, note: null }] })).toBeNull();
  });

  it("recusa linhas fora de uma lista", () => {
    expect(parseWith(orderBody, { tabId: "t1", lines: line })).toBeNull();
    expect(parseWith(orderBody, { tabId: "t1", lines: [[]] })).toBeNull();
  });
});

describe("settingsBody", () => {
  it("recusa campo com tipo errado", () => {
    expect(parseWith(settingsBody, { serviceFeePercent: 12 })).toEqual({ serviceFeePercent: 12 });
    expect(parseWith(settingsBody, { name: 3 })).toBeNull();
    expect(parseWith(settingsBody, { requireFirstOrderApproval: "sim" })).toBeNull();
  });
});

describe("parseAfter", () => {
  it.each([
    ["12", 12],
    [null, 0],
    ["", 0],
    ["-3", 0],
    ["1.5", 0],
    ["abc", 0],
  ])("lê %j como %i", (value, expected) => {
    expect(parseAfter(value)).toBe(expected);
  });
});
