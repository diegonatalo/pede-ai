import { describe, expect, it } from "vitest";
import {
  createEstimator,
  DEFAULT_PREP,
  estimateOrder,
  etaLabel,
  etaSpeech,
  formatMinutes,
  hourLabel,
  kitchenBottlenecks,
  lateness,
  MIN_SAMPLES,
  PRIOR_WEIGHT,
  STATION_CAPACITY,
  type Estimator,
  type QueueItem,
} from "@/lib/kitchen-eta";
import { EMPTY_PREP_STATS, type PrepStats } from "@/lib/prep-stats";
import type { ItemStatus } from "@/types/domain";

const NOW = Date.parse("2026-11-18T20:00:00.000Z");
const at = (minutes: number) => new Date(NOW + minutes * 60_000).toISOString();

const STATS: PrepStats = {
  overall: { count: 40, p50: 10, p90: 20 },
  items: [
    { menuItemId: "lasanha", name: "Lasanha", station: "kitchen", count: 15, p50: 20, p90: 30 },
    { menuItemId: "raro", name: "Raro", station: "kitchen", count: MIN_SAMPLES - 1, p50: 60, p90: 90 },
    { menuItemId: "chope", name: "Chope", station: "bar", count: 10, p50: 2, p90: 3 },
  ],
  stations: [
    { station: "bar", count: 10, p50: 2, p90: 3 },
    { station: "kitchen", count: 30, p50: 12, p90: 22 },
  ],
  hours: [
    { hour: 12, count: 3, p50: 50, p90: 60 },
    { hour: 19, count: 20, p50: 14, p90: 25 },
    { hour: 20, count: 17, p50: 8, p90: 15 },
  ],
};

const ticket = (
  id: string,
  status: ItemStatus,
  enteredMinutesAgo: number,
  overrides: Partial<QueueItem> = {},
): QueueItem => ({
  id,
  menuItemId: "lasanha",
  station: "kitchen",
  status,
  timeline: { [status]: at(-enteredMinutesAgo) },
  updatedAt: at(-enteredMinutesAgo),
  ...overrides,
});

/** Estimador fixo, para conferir a conta da fila sem a mistura dos níveis. */
const fixed =
  (p50: number, p90: number): Estimator =>
  () => ({ p50, p90, count: 50, source: "item" });

describe("createEstimator", () => {
  const estimate = createEstimator(STATS);

  it("puxa o item para a estação, pelo peso das amostras", () => {
    // estação: 30/(30+5) dela + 5/35 do restaurante
    const kitchenWeight = 30 / (30 + PRIOR_WEIGHT);
    const station50 = kitchenWeight * 12 + (1 - kitchenWeight) * 10;
    const itemWeight = 15 / (15 + PRIOR_WEIGHT);
    const result = estimate("lasanha", "kitchen");
    expect(result.source).toBe("item");
    expect(result.count).toBe(15);
    expect(result.p50).toBeCloseTo(itemWeight * 20 + (1 - itemWeight) * station50);
    expect(result.p90).toBeGreaterThan(result.p50);
  });

  it("item com poucas amostras usa a estação; item desconhecido também", () => {
    expect(estimate("raro", "kitchen").source).toBe("station");
    expect(estimate("raro", "kitchen")).toEqual(estimate("nao-existe", "kitchen"));
    expect(estimate(null, "bar").source).toBe("station");
  });

  it("estação com poucas amostras usa o restaurante", () => {
    const stats = { ...STATS, stations: [{ station: "bar" as const, count: 2, p50: 1, p90: 1 }] };
    expect(createEstimator(stats)(null, "bar")).toEqual({ p50: 10, p90: 20, count: 40, source: "restaurant" });
  });

  it("sem dados do restaurante, fica no padrão da estação", () => {
    expect(createEstimator(EMPTY_PREP_STATS)("lasanha", "kitchen")).toEqual({ ...DEFAULT_PREP.kitchen, count: 0, source: "default" });
    const few = { ...STATS, overall: { count: MIN_SAMPLES - 1, p50: 1, p90: 1 } };
    expect(createEstimator(few)("chope", "bar").source).toBe("default");
  });

  it("o p90 nunca fica abaixo do p50", () => {
    const stats: PrepStats = {
      overall: { count: 10, p50: 30, p90: 30 },
      items: [],
      stations: [{ station: "kitchen", count: 100, p50: 5, p90: 5.1 }],
      hours: [],
    };
    const result = createEstimator(stats)(null, "kitchen");
    expect(result.p90).toBeGreaterThanOrEqual(result.p50);
  });
});

describe("estimateOrder", () => {
  it("sem item na cozinha, não estima", () => {
    expect(estimateOrder([ticket("a", "ready", 1), ticket("b", "awaiting_approval", 1)], [], fixed(10, 20), NOW)).toBeNull();
  });

  it("sem dados do restaurante, não estima", () => {
    const item = ticket("a", "sent", 0);
    expect(estimateOrder([item], [item], createEstimator(EMPTY_PREP_STATS), NOW)).toBeNull();
  });

  it("item na fila vazia leva o tempo típico inteiro", () => {
    const item = ticket("a", "sent", 0);
    expect(estimateOrder([item], [item], fixed(10, 20), NOW)).toEqual({ minMinutes: 10, maxMinutes: 20 });
  });

  it("item em preparo desconta o que já passou", () => {
    const item = ticket("a", "preparing", 4);
    expect(estimateOrder([item], [item], fixed(10, 20), NOW)).toEqual({ minMinutes: 6, maxMinutes: 16 });
  });

  it("vale o item mais lento do pedido", () => {
    const slow = ticket("a", "sent", 0);
    const fast = ticket("b", "sent", 0, { menuItemId: "chope", station: "bar" });
    const estimate = createEstimator(STATS);
    const eta = estimateOrder([slow, fast], [slow, fast], estimate, NOW);
    expect(eta?.maxMinutes).toBe(Math.ceil(estimate("lasanha", "kitchen").p90));
  });

  it("cada rodada cheia de itens à frente na mesma estação soma o tempo típico", () => {
    const mine = ticket("z", "sent", 0);
    const ahead = Array.from({ length: STATION_CAPACITY }, (_, index) => ticket(`q${index}`, "sent", 5));
    expect(estimateOrder([mine], [...ahead, mine], fixed(10, 20), NOW)).toEqual({ minMinutes: 20, maxMinutes: 30 });
    // Menos que uma rodada não espera.
    expect(estimateOrder([mine], [...ahead.slice(1), mine], fixed(10, 20), NOW)).toEqual({ minMinutes: 10, maxMinutes: 20 });
  });

  it("na fila, contam os itens em preparo e os que chegaram antes, só da mesma estação", () => {
    const mine = ticket("m", "sent", 2);
    const kitchen = [
      mine,
      ticket("p1", "preparing", 1),
      ticket("p2", "preparing", 1),
      ticket("s1", "sent", 3),
      ticket("later", "sent", 1),
      ticket("bar", "preparing", 1, { station: "bar" }),
      // Mesmo instante: desempata pelo id, como uma fila.
      ticket("a-tie", "sent", 2),
      ticket("z-tie", "sent", 2),
    ];
    // à frente: p1, p2, s1, a-tie = 4 → uma rodada
    expect(estimateOrder([mine], kitchen, fixed(10, 20), NOW)).toEqual({ minMinutes: 20, maxMinutes: 30 });
  });

  it("pedido que já passou do p90 não mostra número", () => {
    const item = ticket("a", "preparing", 25);
    expect(estimateOrder([item], [item], fixed(10, 20), NOW)).toBeNull();
  });

  it("passou do p50 mas não do p90: no mínimo 1 minuto", () => {
    const item = ticket("a", "preparing", 15);
    expect(estimateOrder([item], [item], fixed(10, 20), NOW)).toEqual({ minMinutes: 1, maxMinutes: 5 });
  });

  it("sem a marca do estado, usa a última atualização", () => {
    const item = { ...ticket("a", "preparing", 4), timeline: {} };
    expect(estimateOrder([item], [item], fixed(10, 20), NOW)).toEqual({ minMinutes: 6, maxMinutes: 16 });
  });
});

describe("etaLabel", () => {
  it("mostra um número ou uma faixa", () => {
    expect(etaLabel({ minMinutes: 6, maxMinutes: 6 })).toBe("Sai em ~6 min");
    expect(etaLabel({ minMinutes: 6, maxMinutes: 9 })).toBe("Sai em ~6–9 min");
  });

  it("acima de 10 minutos, arredonda para cima de 5 em 5", () => {
    expect(etaLabel({ minMinutes: 12, maxMinutes: 23 })).toBe("Sai em ~15–25 min");
    expect(etaLabel({ minMinutes: 11, maxMinutes: 14 })).toBe("Sai em ~15 min");
  });

  it("desconta o tempo desde a estimativa e some depois do limite", () => {
    expect(etaLabel({ minMinutes: 6, maxMinutes: 9 }, 2.5)).toBe("Sai em ~4–7 min");
    expect(etaLabel({ minMinutes: 6, maxMinutes: 9 }, 8)).toBe("Sai em ~1 min");
    expect(etaLabel({ minMinutes: 6, maxMinutes: 9 }, 9)).toBeNull();
  });
});

describe("etaSpeech", () => {
  it("troca os sinais por palavras", () => {
    expect(etaSpeech("Sai em ~6–9 min")).toBe("Sai em cerca de 6 a 9 min");
    expect(etaSpeech("Sai em ~6 min")).toBe("Sai em cerca de 6 min");
  });
});

describe("lateness", () => {
  const prep = { p50: 10, p90: 20.2, count: 30, source: "item" as const };

  it("atrasado depois do p90 em preparo", () => {
    expect(lateness(ticket("a", "preparing", 21), prep, NOW)).toEqual({ limitMinutes: 21 });
    expect(lateness(ticket("a", "preparing", 19), prep, NOW)).toBeNull();
  });

  it("só no preparo e só com dados do restaurante", () => {
    expect(lateness(ticket("a", "sent", 60), prep, NOW)).toBeNull();
    expect(lateness(ticket("a", "preparing", 60), { ...prep, source: "default" }, NOW)).toBeNull();
  });
});

describe("kitchenBottlenecks", () => {
  it("mais lentos primeiro, só com amostras suficientes", () => {
    const result = kitchenBottlenecks(STATS);
    expect(result.items.map((entry) => entry.menuItemId)).toEqual(["lasanha", "chope"]);
    expect(result.stations.map((entry) => entry.station)).toEqual(["kitchen", "bar"]);
    expect(result.hours.map((entry) => entry.hour)).toEqual([19, 20]);
    expect(result.total).toBe(40);
  });

  it("respeita o limite e fica vazio sem dados", () => {
    expect(kitchenBottlenecks(STATS, 1).items).toHaveLength(1);
    expect(kitchenBottlenecks(EMPTY_PREP_STATS)).toEqual({ items: [], stations: [], hours: [], total: 0 });
  });
});

describe("formatação", () => {
  it("minutos com vírgula e faixa de hora", () => {
    expect(formatMinutes(7.46)).toBe("7,5 min");
    expect(formatMinutes(12)).toBe("12 min");
    expect(hourLabel(19)).toBe("19h–20h");
    expect(hourLabel(23)).toBe("23h–0h");
  });
});
