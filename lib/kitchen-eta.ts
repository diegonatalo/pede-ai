import type { HourPrepStats, ItemPrepStats, PrepGroup, PrepStats, StationPrepStats } from "@/lib/prep-stats";
import type { OrderItem, Station } from "@/types/domain";

/**
 * Kitchen wait-time estimates from the prep statistics (`lib/prep-stats.ts`). Pure functions,
 * shared by the server (customer estimate) and the screens (late tickets, bottleneck panel).
 *
 * Fallback: item → station → restaurant → default. A level with fewer than `MIN_SAMPLES` preps
 * is skipped; with more, it is pulled toward its parent with weight n / (n + PRIOR_WEIGHT), so a
 * dish seen 5 times lands halfway between its own times and its station's. The restaurant level
 * is used as measured; without it, only the default is left and the screens hide the estimate.
 */

/** Fewer preps than this say little: the level falls back to its parent. */
export const MIN_SAMPLES = 5;

/** How many "virtual preps" of the parent level weigh against the level's own. */
export const PRIOR_WEIGHT = 5;

/** Typical times while the restaurant has no data of its own (never shown to the customer). */
export const DEFAULT_PREP: Record<Station, { p50: number; p90: number }> = {
  kitchen: { p50: 15, p90: 25 },
  bar: { p50: 5, p90: 10 },
};

/** How many tickets a station works on at once: each full round ahead in the queue adds its typical time. */
export const STATION_CAPACITY = 3;

export type PrepSource = "item" | "station" | "restaurant" | "default";

/** Expected prep minutes for one ticket and where they came from. `count` is the samples of that level. */
export type PrepEstimate = { p50: number; p90: number; count: number; source: PrepSource };

export type Estimator = (menuItemId: string | null, station: Station) => PrepEstimate;

const blend = (own: PrepGroup, parent: PrepEstimate, source: PrepSource): PrepEstimate => {
  const weight = own.count / (own.count + PRIOR_WEIGHT);
  const mix = (a: number, b: number) => weight * a + (1 - weight) * b;
  // p90 never below p50, even when the blend crosses them.
  const p50 = mix(own.p50, parent.p50);
  return { p50, p90: Math.max(p50, mix(own.p90, parent.p90)), count: own.count, source };
};

/** Builds the lookup once per statistics; `menuItemId` null asks for the station level. */
export const createEstimator = (stats: PrepStats): Estimator => {
  const items = new Map(stats.items.map((entry) => [entry.menuItemId, entry]));
  const stations = new Map(stats.stations.map((entry) => [entry.station, entry]));
  const overall = stats.overall;

  const restaurantLevel = (station: Station): PrepEstimate =>
    overall && overall.count >= MIN_SAMPLES
      ? { p50: overall.p50, p90: overall.p90, count: overall.count, source: "restaurant" }
      : { ...DEFAULT_PREP[station], count: 0, source: "default" };

  const stationLevel = (station: Station): PrepEstimate => {
    const parent = restaurantLevel(station);
    const own = stations.get(station);
    return own && own.count >= MIN_SAMPLES && parent.source !== "default" ? blend(own, parent, "station") : parent;
  };

  return (menuItemId, station) => {
    const parent = stationLevel(station);
    const own = menuItemId === null ? undefined : items.get(menuItemId);
    return own && own.count >= MIN_SAMPLES && parent.source !== "default" ? blend(own, parent, "item") : parent;
  };
};

export type QueueItem = Pick<OrderItem, "id" | "menuItemId" | "station" | "status" | "timeline" | "updatedAt">;

/** Whole minutes until the order leaves the kitchen: probably `minMinutes`, at most `maxMinutes`. */
export type OrderEta = { minMinutes: number; maxMinutes: number };

const inKitchen = (item: QueueItem) => item.status === "sent" || item.status === "preparing";

const enteredAt = (item: QueueItem, status: "sent" | "preparing") => Date.parse(item.timeline[status] ?? item.updatedAt);

/**
 * When an order leaves the kitchen: the slowest of its pending items.
 * - In prep: its typical time (p50 to p90) minus what has already passed.
 * - In the queue: the same full time, plus one typical station time (p50) for each full round of
 *   `STATION_CAPACITY` tickets ahead of it at the station (in prep, or queued before it).
 * Null when nothing is in the kitchen, when the restaurant has no data yet, or when the order is
 * already past its p90 (better no number than a wrong one).
 */
export const estimateOrder = (
  orderItems: readonly QueueItem[],
  kitchen: readonly QueueItem[],
  estimate: Estimator,
  nowMs: number,
): OrderEta | null => {
  const pending = orderItems.filter(inKitchen);
  if (pending.length === 0) return null;
  let low = 0;
  let high = 0;
  for (const item of pending) {
    const prep = estimate(item.menuItemId, item.station);
    if (prep.source === "default") return null;
    if (item.status === "preparing") {
      const elapsed = (nowMs - enteredAt(item, "preparing")) / 60_000;
      low = Math.max(low, prep.p50 - elapsed);
      high = Math.max(high, prep.p90 - elapsed);
      continue;
    }
    const sentAt = enteredAt(item, "sent");
    const ahead = kitchen.filter(
      (other) =>
        other.id !== item.id &&
        other.station === item.station &&
        (other.status === "preparing" ||
          (other.status === "sent" &&
            (enteredAt(other, "sent") < sentAt || (enteredAt(other, "sent") === sentAt && other.id < item.id)))),
    ).length;
    const wait = Math.floor(ahead / STATION_CAPACITY) * estimate(null, item.station).p50;
    low = Math.max(low, wait + prep.p50);
    high = Math.max(high, wait + prep.p90);
  }
  if (high <= 0) return null;
  const minMinutes = Math.max(1, Math.ceil(low));
  return { minMinutes, maxMinutes: Math.max(minMinutes, Math.ceil(high)) };
};

/** Above 10 minutes, steps of 5: "~25 min" promises less precision than "~23 min". */
const friendly = (minutes: number) => (minutes > 10 ? Math.ceil(minutes / 5) * 5 : minutes);

/**
 * Text for the customer, `elapsedMinutes` after the estimate arrived: "Sai em ~N min" or a range.
 * Null once the upper bound has passed (the screen hides it instead of counting below zero).
 */
export const etaLabel = (eta: OrderEta, elapsedMinutes = 0): string | null => {
  const high = eta.maxMinutes - elapsedMinutes;
  if (high <= 0) return null;
  const from = friendly(Math.max(1, Math.ceil(eta.minMinutes - elapsedMinutes)));
  const to = Math.max(from, friendly(Math.ceil(high)));
  return from === to ? `Sai em ~${from} min` : `Sai em ~${from}–${to} min`;
};

/** The label as a screen reader should say it: "Sai em cerca de 10 a 15 min". */
export const etaSpeech = (label: string) => label.replace("~", "cerca de ").replace("–", " a ");

/**
 * The ticket is late when it has been in prep for longer than its p90 (9 in 10 preps of it were
 * done by then). Never late on the default times: the restaurant has no data to compare yet.
 */
export const lateness = (item: QueueItem, prep: PrepEstimate, nowMs: number): { limitMinutes: number } | null => {
  if (item.status !== "preparing" || prep.source === "default") return null;
  const elapsed = (nowMs - enteredAt(item, "preparing")) / 60_000;
  return elapsed > prep.p90 ? { limitMinutes: Math.max(1, Math.ceil(prep.p90)) } : null;
};

export type Bottlenecks = {
  items: ItemPrepStats[];
  stations: StationPrepStats[];
  hours: HourPrepStats[];
  /** Preps in the window (all items). */
  total: number;
};

/** Slowest first by p90, then p50; only groups with enough samples to mean something. */
export const kitchenBottlenecks = (stats: PrepStats, limit = 5): Bottlenecks => {
  const slowest = <T extends PrepGroup>(groups: readonly T[]) =>
    groups
      .filter((entry) => entry.count >= MIN_SAMPLES)
      .sort((a, b) => b.p90 - a.p90 || b.p50 - a.p50 || b.count - a.count)
      .slice(0, limit);
  return {
    items: slowest(stats.items),
    stations: slowest(stats.stations),
    hours: slowest(stats.hours),
    total: stats.overall?.count ?? 0,
  };
};

/** "7,5 min" (one decimal at most, Brazilian format). */
export const formatMinutes = (minutes: number) =>
  `${(Math.round(minutes * 10) / 10).toLocaleString("pt-BR")} min`;

/** "19h–20h" for the hour bucket 19. */
export const hourLabel = (hour: number) => `${hour}h–${(hour + 1) % 24}h`;
