import { describe, expect, it } from "vitest";
import { releaseClockText, secondsUntil, waitText } from "@/lib/wait";

describe("waitText", () => {
  it("escreve o tempo por extenso, arredondando para cima", () => {
    expect(waitText(1)).toBe("1 segundo");
    expect(waitText(45)).toBe("45 segundos");
    expect(waitText(60)).toBe("1 minuto");
    expect(waitText(61)).toBe("2 minutos");
    expect(waitText(300)).toBe("5 minutos");
    expect(waitText(3600)).toBe("1 hora");
    expect(waitText(2 * 3600 + 600)).toBe("2 horas e 10 minutos");
    expect(waitText(3600 + 60)).toBe("1 hora e 1 minuto");
  });

  it("conta os segundos que faltam", () => {
    expect(secondsUntil(10_500, 10_000)).toBe(1);
    expect(secondsUntil(70_000, 10_000)).toBe(60);
  });
});

describe("releaseClockText", () => {
  const now = new Date(2026, 11, 9, 14, 30, 10).getTime();

  it("dá a hora em que libera, no minuto seguinte", () => {
    expect(releaseClockText(120, now)).toBe("Libera às 14:33.");
  });

  it("diz amanhã quando passa da meia-noite", () => {
    expect(releaseClockText(12 * 3600, now)).toBe("Libera amanhã às 02:31.");
  });

  it("não fala de hora em esperas de menos de 1 minuto", () => {
    expect(releaseClockText(30, now)).toBeNull();
  });
});
