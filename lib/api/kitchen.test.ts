import { describe, expect, it, vi } from "vitest";
import { customerEtas, getKitchenStats, PREP_STATS_TTL_MS, prepStatsFor } from "@/lib/api/kitchen";
import { getCustomerView } from "@/lib/api/customer";
import { getStaffOverview } from "@/lib/api/staff";
import type { CustomerIdentity } from "@/lib/api/identity";
import { MIN_SAMPLES } from "@/lib/kitchen-eta";
import { EMPTY_PREP_STATS } from "@/lib/prep-stats";
import { createMemoryStore } from "@/lib/store/memory";
import type { Result, Store } from "@/types/store";

const START = Date.parse("2026-11-18T20:00:00.000Z");

const unwrap = <T>(result: Result<T>): T => {
  if (!result.ok) throw new Error(result.error);
  return result.value;
};

/**
 * Restaurante com histórico: `history` lasanhas de 10 min cada, feitas uma depois da outra,
 * e uma mesa aberta com a comanda da Lia.
 */
const kitchenWithHistory = async (history = MIN_SAMPLES) => {
  let time = START;
  const store = createMemoryStore({ now: () => new Date(time) });
  const session = unwrap(await store.openSession("mesa-3", "123456", "waiter"));
  const tab = unwrap(await store.createTab({ sessionId: session.id, customerName: "Lia", peopleCount: 1 }, "waiter"));
  const lines = Array.from({ length: history }, () => ({ menuItemId: "lasanha", quantity: 1 }));
  if (history > 0) {
    for (const item of unwrap(await store.placeOrder({ tabId: tab.id, lines }, "waiter")).items) {
      unwrap(await store.setItemStatus(item.id, "preparing", "kitchen"));
      time += 10 * 60_000;
      unwrap(await store.setItemStatus(item.id, "ready", "kitchen"));
    }
  }
  const identity: CustomerIdentity = { sessionId: session.id, tabIds: [tab.id], exp: time + 3_600_000 };
  return { store, tab, identity, now: () => time };
};

describe("prepStatsFor", () => {
  const counting = () => {
    const getPrepStats = vi.fn(async () => EMPTY_PREP_STATS);
    return { store: { getPrepStats } as unknown as Store, getPrepStats };
  };

  it("guarda por um minuto e lê de novo depois", async () => {
    const { store, getPrepStats } = counting();
    await prepStatsFor(store, START);
    await prepStatsFor(store, START + PREP_STATS_TTL_MS - 1);
    expect(getPrepStats).toHaveBeenCalledTimes(1);
    await prepStatsFor(store, START + PREP_STATS_TTL_MS);
    expect(getPrepStats).toHaveBeenCalledTimes(2);
  });

  it("não guarda uma leitura que falhou", async () => {
    const getPrepStats = vi.fn().mockRejectedValueOnce(new Error("banco fora")).mockResolvedValue(EMPTY_PREP_STATS);
    const store = { getPrepStats } as unknown as Store;
    await expect(prepStatsFor(store, START)).rejects.toThrow("banco fora");
    await expect(prepStatsFor(store, START + 1)).resolves.toEqual(EMPTY_PREP_STATS);
  });
});

describe("customerEtas", () => {
  it("sem item na cozinha, não calcula nada", async () => {
    const { store } = await kitchenWithHistory();
    const getPrepStats = vi.spyOn(store, "getPrepStats");
    expect(await customerEtas(store, { orders: [], items: [] }, START)).toEqual({});
    expect(getPrepStats).not.toHaveBeenCalled();
  });

  it("estima o pedido na fila pelo histórico do restaurante", async () => {
    const { store, tab, identity, now } = await kitchenWithHistory();
    const { order } = unwrap(await store.placeOrder({ tabId: tab.id, lines: [{ menuItemId: "lasanha", quantity: 1 }] }, "waiter"));
    const body = (await getCustomerView(store, identity, now())).body as { etas: Record<string, unknown> };
    expect(body.etas).toEqual({ [order.id]: { minMinutes: 10, maxMinutes: 10 } });
  });

  it("sem histórico suficiente, o cliente não vê previsão", async () => {
    const { store, tab, identity, now } = await kitchenWithHistory(MIN_SAMPLES - 1);
    unwrap(await store.placeOrder({ tabId: tab.id, lines: [{ menuItemId: "lasanha", quantity: 1 }] }, "waiter"));
    const body = (await getCustomerView(store, identity, now())).body as { etas: Record<string, unknown> };
    expect(body.etas).toEqual({});
  });
});

describe("telas da equipe", () => {
  it("a cozinha recebe os tempos de preparo; o garçom, não", async () => {
    const { store, now } = await kitchenWithHistory();
    const kitchen = (await getStaffOverview(store, "kitchen", now())).body as { prepStats: { overall: unknown } };
    expect(kitchen.prepStats.overall).toEqual({ count: MIN_SAMPLES, p50: 10, p90: 10 });
    const waiter = (await getStaffOverview(store, "waiter", now())).body as { prepStats: unknown };
    expect(waiter.prepStats).toBeNull();
  });

  it("só o gerente vê os gargalos", async () => {
    const { store, now } = await kitchenWithHistory();
    expect((await getKitchenStats(store, "kitchen", now())).status).toBe(403);
    const result = await getKitchenStats(store, { role: "manager", staffId: "m", name: "Gi" }, now());
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({ windowDays: 30, stats: { overall: { count: MIN_SAMPLES } } });
  });
});
