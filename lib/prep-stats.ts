import type { IsoDateTime, OrderItem, Station } from "@/types/domain";

/**
 * Prep time statistics: how long the kitchen takes from "Começar" (`preparing`) to "Pronto"
 * (`ready`). Pure functions. The memory adapter summarizes with them; the Postgres adapter runs
 * the same rules in SQL (`percentile_cont`), and the shared store contract checks both agree.
 */

/** Only the last days count: the menu, the team and the kitchen change. */
export const PREP_WINDOW_DAYS = 30;

/** Longer than this is a forgotten ticket, not a prep time. */
export const MAX_PREP_MINUTES = 180;

/**
 * A table stays open for less than this: only sessions opened since the window start minus it
 * are read, so the database filters by the `table_sessions_opened_at` index first.
 */
export const SESSION_LOOKBACK_DAYS = 2;

/** Hour-of-day buckets use the restaurant's clock (the app is Brazilian, like the order times). */
export const KITCHEN_TIME_ZONE = "America/Sao_Paulo";

/** Items whose prep is over: the timeline has both timestamps from the last time through. */
export const DONE_STATUSES = ["ready", "picked_up", "delivered"] as const satisfies OrderItem["status"][];

/** Percentiles in minutes and how many preps they come from. */
export type PrepGroup = { count: number; p50: number; p90: number };

export type ItemPrepStats = PrepGroup & {
  menuItemId: string;
  /** Name in the most recent prep (the menu may have renamed it since). */
  name: string;
  /** Station in the most recent prep. */
  station: Station;
};

export type StationPrepStats = PrepGroup & { station: Station };

/** `hour` is 0–23, in `KITCHEN_TIME_ZONE`, of when the prep started. */
export type HourPrepStats = PrepGroup & { hour: number };

/** Every group sorted by its key; `overall` is null without any sample. */
export type PrepStats = {
  overall: PrepGroup | null;
  items: ItemPrepStats[];
  stations: StationPrepStats[];
  hours: HourPrepStats[];
};

export type PrepSample = {
  menuItemId: string;
  name: string;
  station: Station;
  startedAt: IsoDateTime;
  endedAt: IsoDateTime;
  minutes: number;
};

const DAY_MS = 86_400_000;

/** Window of the statistics at `nowMs`: preps that ended since `since`, from sessions opened since `sessionsSince`. */
export const prepWindow = (nowMs: number) => ({
  since: new Date(nowMs - PREP_WINDOW_DAYS * DAY_MS).toISOString(),
  sessionsSince: new Date(nowMs - (PREP_WINDOW_DAYS + SESSION_LOOKBACK_DAYS) * DAY_MS).toISOString(),
});

/** Prep minutes of a finished item, or null when it does not count (unfinished, outside the window, nonsense). */
export const prepSample = (item: OrderItem, since: IsoDateTime): PrepSample | null => {
  if (!(DONE_STATUSES as readonly string[]).includes(item.status)) return null;
  const { preparing, ready } = item.timeline;
  if (!preparing || !ready || ready < since) return null;
  const minutes = (Date.parse(ready) - Date.parse(preparing)) / 60_000;
  if (!(minutes > 0 && minutes <= MAX_PREP_MINUTES)) return null;
  return { menuItemId: item.menuItemId, name: item.nameSnapshot, station: item.station, startedAt: preparing, endedAt: ready, minutes };
};

/** Percentile with linear interpolation between the closest ranks, like Postgres' `percentile_cont`. */
export const percentile = (sorted: readonly number[], fraction: number): number => {
  if (sorted.length === 0) return Number.NaN;
  const position = (sorted.length - 1) * fraction;
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (position - lower);
};

/** Two decimals: both adapters return the same numbers, whatever the float noise. */
export const roundStat = (value: number) => Math.round(value * 100) / 100;

const hourFormat = new Map<string, Intl.DateTimeFormat>();

/** Hour of the day (0–23) of `iso` in `timeZone`. */
export const hourOf = (iso: IsoDateTime, timeZone = KITCHEN_TIME_ZONE): number => {
  let format = hourFormat.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat("en-US", { hour: "numeric", hourCycle: "h23", timeZone });
    hourFormat.set(timeZone, format);
  }
  const hour = format.formatToParts(new Date(iso)).find((part) => part.type === "hour")?.value;
  return Number(hour) % 24;
};

const group = (minutes: number[]): PrepGroup => {
  const sorted = [...minutes].sort((a, b) => a - b);
  return { count: sorted.length, p50: roundStat(percentile(sorted, 0.5)), p90: roundStat(percentile(sorted, 0.9)) };
};

const byKey = <T>(key: (entry: T) => string | number) => (a: T, b: T) => {
  const left = key(a);
  const right = key(b);
  return left < right ? -1 : left > right ? 1 : 0;
};

/** Same order and rounding for both adapters. */
export const normalizePrepStats = (stats: PrepStats): PrepStats => ({
  overall: stats.overall,
  items: [...stats.items].sort(byKey((entry) => entry.menuItemId)),
  stations: [...stats.stations].sort(byKey((entry) => entry.station)),
  hours: [...stats.hours].sort(byKey((entry) => entry.hour)),
});

/**
 * Percentiles per item, station and hour. The prep that ended last names the item (ties: the one
 * created last, so samples go in creation order), like the Postgres query.
 */
export const summarizePrepSamples = (samples: readonly PrepSample[], timeZone = KITCHEN_TIME_ZONE): PrepStats => {
  const items = new Map<string, { name: string; station: Station; minutes: number[] }>();
  const stations = new Map<Station, number[]>();
  const hours = new Map<number, number[]>();
  // stable sort: equal end times keep the creation order
  for (const sample of [...samples].sort(byKey((entry) => entry.endedAt))) {
    const item = items.get(sample.menuItemId) ?? { name: sample.name, station: sample.station, minutes: [] };
    item.name = sample.name;
    item.station = sample.station;
    item.minutes.push(sample.minutes);
    items.set(sample.menuItemId, item);
    stations.set(sample.station, [...(stations.get(sample.station) ?? []), sample.minutes]);
    const hour = hourOf(sample.startedAt, timeZone);
    hours.set(hour, [...(hours.get(hour) ?? []), sample.minutes]);
  }
  return normalizePrepStats({
    overall: samples.length === 0 ? null : group(samples.map((sample) => sample.minutes)),
    items: [...items].map(([menuItemId, { name, station, minutes }]) => ({ menuItemId, name, station, ...group(minutes) })),
    stations: [...stations].map(([station, minutes]) => ({ station, ...group(minutes) })),
    hours: [...hours].map(([hour, minutes]) => ({ hour, ...group(minutes) })),
  });
};

export const EMPTY_PREP_STATS: PrepStats = { overall: null, items: [], stations: [], hours: [] };
