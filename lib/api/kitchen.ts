import { roleOf } from "@/lib/actor";
import type { StaffActor } from "@/lib/api/identity";
import { error, success, type ApiResult } from "@/lib/api/result";
import { createEstimator, estimateOrder, type OrderEta, type QueueItem } from "@/lib/kitchen-eta";
import { PREP_WINDOW_DAYS, type PrepStats } from "@/lib/prep-stats";
import type { Order, OrderItem } from "@/types/domain";
import type { Store } from "@/types/store";

/**
 * The prep statistics change slowly (30 days of history): each restaurant's store keeps them for
 * a minute, so the kitchen screen and the customers' phones, which reload on every change, do not
 * run the aggregate on each request.
 */
export const PREP_STATS_TTL_MS = 60_000;

const cache = new WeakMap<Store, { at: number; stats: Promise<PrepStats> }>();

export const prepStatsFor = (store: Store, nowMs: number): Promise<PrepStats> => {
  const cached = cache.get(store);
  if (cached && nowMs - cached.at < PREP_STATS_TTL_MS && nowMs >= cached.at) return cached.stats;
  const stats = store.getPrepStats();
  cache.set(store, { at: nowMs, stats });
  // A failed read is not kept: the next request tries again.
  stats.catch(() => {
    if (cache.get(store)?.stats === stats) cache.delete(store);
  });
  return stats;
};

const inKitchen = (item: Pick<OrderItem, "status">) => item.status === "sent" || item.status === "preparing";

/**
 * Estimate per order of the customer (id → minutes), only for orders with items in the kitchen.
 * The queue comes from every open table, but only the estimate leaves the server.
 */
export const customerEtas = async (
  store: Store,
  view: { orders: Order[]; items: OrderItem[] },
  nowMs: number,
): Promise<Record<string, OrderEta>> => {
  const mine = new Set(view.orders.map((order) => order.id));
  if (!view.items.some((item) => mine.has(item.orderId) && inKitchen(item))) return {};
  const [stats, sessions] = await Promise.all([prepStatsFor(store, nowMs), store.listOpenSessions()]);
  const estimate = createEstimator(stats);
  const kitchen: QueueItem[] = sessions.flatMap((session) => session.items.filter(inKitchen));
  const etas: Record<string, OrderEta> = {};
  for (const order of view.orders) {
    const eta = estimateOrder(
      view.items.filter((item) => item.orderId === order.id),
      kitchen,
      estimate,
      nowMs,
    );
    if (eta) etas[order.id] = eta;
  }
  return etas;
};

/** "Gargalos da cozinha": the manager sees the prep statistics of the window. */
export const getKitchenStats = async (store: Store, actor: StaffActor, nowMs: number): Promise<ApiResult> => {
  if (roleOf(actor) !== "manager") return error("forbidden");
  return success({ stats: await prepStatsFor(store, nowMs), windowDays: PREP_WINDOW_DAYS });
};
