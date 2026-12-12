import { describe, expect, it } from "vitest";
import {
  EMPTY_PREP_STATS,
  hourOf,
  MAX_PREP_MINUTES,
  normalizePrepStats,
  percentile,
  prepSample,
  prepWindow,
  summarizePrepSamples,
  type PrepSample,
} from "@/lib/prep-stats";
import type { ItemStatus, OrderItem } from "@/types/domain";

const START = Date.parse("2026-11-18T20:00:00.000Z");
const at = (minutes: number) => new Date(START + minutes * 60_000).toISOString();

const item = (status: ItemStatus, timeline: OrderItem["timeline"], overrides: Partial<OrderItem> = {}): OrderItem => ({
  id: "i1",
  orderId: "o1",
  menuItemId: "lasanha",
  nameSnapshot: "Lasanha",
  unitPriceCents: 6200,
  quantity: 1,
  station: "kitchen",
  status,
  shares: [],
  updatedAt: at(0),
  timeline,
  ...overrides,
});

const sample = (menuItemId: string, minutes: number, startedAt = at(0), overrides: Partial<PrepSample> = {}): PrepSample => ({
  menuItemId,
  name: menuItemId,
  station: "kitchen",
  startedAt,
  endedAt: new Date(Date.parse(startedAt) + minutes * 60_000).toISOString(),
  minutes,
  ...overrides,
});

describe("percentile", () => {
  it("interpola entre as posições, como o percentile_cont do Postgres", () => {
    expect(percentile([1, 2, 3, 4], 0.5)).toBe(2.5);
    expect(percentile([10, 20, 30, 40, 50, 60, 70, 80, 90, 100], 0.9)).toBeCloseTo(91);
    expect(percentile([7], 0.9)).toBe(7);
    expect(percentile([], 0.5)).toBeNaN();
  });

  it("é robusto a um valor fora da curva na mediana", () => {
    expect(percentile([10, 11, 12, 13, 170], 0.5)).toBe(12);
  });
});

describe("prepSample", () => {
  const since = at(-60);

  it("mede do início do preparo até ficar pronto", () => {
    const value = prepSample(item("delivered", { sent: at(0), preparing: at(5), ready: at(17), delivered: at(20) }), since);
    expect(value).toEqual({ menuItemId: "lasanha", name: "Lasanha", station: "kitchen", startedAt: at(5), endedAt: at(17), minutes: 12 });
  });

  it("ignora item que ainda não ficou pronto, cancelado ou que voltou para o preparo", () => {
    expect(prepSample(item("preparing", { preparing: at(5) }), since)).toBeNull();
    expect(prepSample(item("canceled", { preparing: at(5), ready: at(10), canceled: at(11) }), since)).toBeNull();
    // "Não estava pronto": voltou para o preparo, a marca de pronto antiga não vale.
    expect(prepSample(item("preparing", { preparing: at(12), ready: at(10) }), since)).toBeNull();
  });

  it("ignora tempos sem sentido e os que terminaram antes da janela", () => {
    expect(prepSample(item("ready", { ready: at(10) }), since)).toBeNull();
    expect(prepSample(item("ready", { preparing: at(10), ready: at(10) }), since)).toBeNull();
    expect(prepSample(item("ready", { preparing: at(0), ready: at(MAX_PREP_MINUTES + 1) }), since)).toBeNull();
    expect(prepSample(item("ready", { preparing: at(0), ready: at(MAX_PREP_MINUTES) }), since)?.minutes).toBe(MAX_PREP_MINUTES);
    expect(prepSample(item("ready", { preparing: at(-90), ready: at(-61) }), since)).toBeNull();
  });
});

describe("prepWindow", () => {
  it("vai 30 dias para trás, e as mesas um pouco antes", () => {
    expect(prepWindow(START)).toEqual({ since: "2026-10-19T20:00:00.000Z", sessionsSince: "2026-10-17T20:00:00.000Z" });
  });
});

describe("hourOf", () => {
  it("usa o fuso do restaurante", () => {
    expect(hourOf("2026-11-18T20:30:00.000Z")).toBe(17);
    expect(hourOf("2026-11-19T02:59:00.000Z")).toBe(23);
    expect(hourOf("2026-11-19T03:00:00.000Z")).toBe(0);
    expect(hourOf("2026-11-18T20:30:00.000Z", "UTC")).toBe(20);
  });
});

describe("summarizePrepSamples", () => {
  it("sem amostras, fica vazio", () => {
    expect(summarizePrepSamples([])).toEqual(EMPTY_PREP_STATS);
  });

  it("calcula p50 e p90 por item, estação, hora e no total, com o nome mais recente", () => {
    const stats = summarizePrepSamples([
      sample("lasanha", 10),
      sample("lasanha", 20, at(60), { name: "Lasanha da casa" }),
      sample("chope", 1, at(0), { station: "bar" }),
      sample("chope", 3, at(0), { station: "bar" }),
    ]);
    expect(stats.overall).toEqual({ count: 4, p50: 6.5, p90: 17 });
    expect(stats.items).toEqual([
      { menuItemId: "chope", name: "chope", station: "bar", count: 2, p50: 2, p90: 2.8 },
      { menuItemId: "lasanha", name: "Lasanha da casa", station: "kitchen", count: 2, p50: 15, p90: 19 },
    ]);
    expect(stats.stations).toEqual([
      { station: "bar", count: 2, p50: 2, p90: 2.8 },
      { station: "kitchen", count: 2, p50: 15, p90: 19 },
    ]);
    expect(stats.hours).toEqual([
      { hour: 17, count: 3, p50: 3, p90: 8.6 },
      { hour: 18, count: 1, p50: 20, p90: 20 },
    ]);
  });

  it("o nome vem do preparo que terminou por último, não do último criado", () => {
    const stats = summarizePrepSamples([
      sample("lasanha", 10, at(30), { name: "Nova" }),
      sample("lasanha", 10, at(0), { name: "Antiga" }),
    ]);
    expect(stats.items[0].name).toBe("Nova");
  });

  it("arredonda em duas casas", () => {
    expect(summarizePrepSamples([sample("a", 1 / 3)]).overall).toEqual({ count: 1, p50: 0.33, p90: 0.33 });
  });
});

describe("normalizePrepStats", () => {
  it("ordena cada grupo pela chave, igual nos dois adaptadores", () => {
    const stats = normalizePrepStats({
      overall: null,
      items: [
        { menuItemId: "b", name: "b", station: "bar", count: 1, p50: 1, p90: 1 },
        { menuItemId: "a", name: "a", station: "bar", count: 1, p50: 1, p90: 1 },
      ],
      stations: [],
      hours: [
        { hour: 20, count: 1, p50: 1, p90: 1 },
        { hour: 3, count: 1, p50: 1, p90: 1 },
      ],
    });
    expect(stats.items.map((entry) => entry.menuItemId)).toEqual(["a", "b"]);
    expect(stats.hours.map((entry) => entry.hour)).toEqual([3, 20]);
  });
});
