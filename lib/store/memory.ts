import { sampleRestaurantData, type RestaurantData } from "@/lib/restaurant-template";
import { ANONYMOUS_NAME } from "@/lib/privacy";
import { prepSample, summarizePrepSamples, type PrepSample } from "@/lib/prep-stats";
import type { PushStore, PushSubscriptionRecord } from "@/lib/push";
import {
  JOIN_LIMIT,
  windowActive,
  windowStatus,
  type CountAttempt,
  type RateLimitConfig,
  type RateLimiter,
} from "@/lib/rate-limit";
import { RESTAURANT } from "@/lib/seed-data";
import { defaultStaffPinKey, type StaffPinKey } from "@/lib/staff-pin";
import { createStore, type EngineOptions } from "@/lib/store/engine";
import { SETUP_EVENTS } from "@/lib/store/setup-events";
import type { MapSpot, MenuCategory, MenuItem, Restaurant, StaffMember, Table } from "@/types/domain";
import type {
  Repository,
  RestaurantRegistry,
  SessionChanges,
  SessionRecord,
  SetupScope,
  StaffGuard,
  Store,
  StoreEvent,
} from "@/types/store";

/** Troca as linhas com o mesmo id e acrescenta as novas no fim, mantendo a ordem de criação. */
const upsert = <T extends { id: string }>(list: T[], rows: T[] | undefined): T[] => {
  if (!rows?.length) return list;
  const next = [...list];
  for (const row of rows) {
    const index = next.findIndex((entry) => entry.id === row.id);
    if (index === -1) next.push(row);
    else next[index] = row;
  }
  return next;
};

const apply = (record: SessionRecord, changes: SessionChanges): SessionRecord => ({
  session: changes.session ?? record.session,
  secret: changes.secret ?? record.secret,
  tabs: upsert(record.tabs, changes.tabs),
  orders: upsert(record.orders, changes.orders),
  items: upsert(record.items, changes.items),
  calls: upsert(record.calls, changes.calls),
  version: record.version + 1,
});

/** Tudo de um restaurante na memória. Nada de um restaurante aparece no outro. */
type RestaurantState = {
  restaurant: Restaurant;
  ownerUserId: string | null;
  tables: Table[];
  mapSpots: MapSpot[];
  categories: MenuCategory[];
  menuItems: MenuItem[];
  sessions: Map<string, SessionRecord>;
  events: StoreEvent[];
  /** Cada pessoa com a chave do PIN e a contagem de erros dela. */
  staff: { member: StaffMember; pinKey: string; guard: StaffGuard }[];
};

/** Todos os restaurantes de um processo (`pnpm dev`, `pnpm start` do E2E, CI). */
export type MemoryWorld = { restaurants: Map<string, RestaurantState>; pinKey: StaffPinKey };

const stateFrom = (data: RestaurantData, pinKey: StaffPinKey): RestaurantState => ({
  restaurant: structuredClone(data.restaurant),
  ownerUserId: data.ownerUserId,
  tables: structuredClone(data.tables),
  mapSpots: structuredClone(data.mapSpots),
  categories: structuredClone(data.categories),
  menuItems: structuredClone(data.menuItems),
  sessions: new Map(),
  events: [],
  staff: data.staff.map(({ pin, ...member }) => ({
    member: structuredClone(member),
    pinKey: pinKey(member.restaurantId, pin),
    guard: { failedAttempts: 0 },
  })),
});

/**
 * Mundo novo e vazio: os restaurantes nascem pelo cadastro da conta. Com `sample`, já vem o
 * restaurante de exemplo com ids fixos (base dos testes).
 */
export const createMemoryWorld = ({
  pinKey = defaultStaffPinKey(),
  sample = false,
}: { pinKey?: StaffPinKey; sample?: boolean } = {}): MemoryWorld => {
  const restaurants = new Map<string, RestaurantState>();
  if (sample) {
    const data = sampleRestaurantData();
    restaurants.set(data.restaurant.id, stateFrom(data, pinKey));
  }
  return { restaurants, pinKey };
};

/**
 * Repositório em memória de UM restaurante. Os dados somem quando o processo reinicia.
 * Tudo sai como cópia, para ninguém mexer por fora.
 */
export const createMemoryRepository = (world: MemoryWorld, restaurantId: string): Repository => {
  const state = () => {
    const found = world.restaurants.get(restaurantId);
    if (!found) throw new Error(`restaurante ${restaurantId} não existe`);
    return found;
  };

  const push = (event: Omit<StoreEvent, "seq">) => {
    const { events } = state();
    events.push({ ...event, seq: events.length + 1 });
  };

  // Síncrono, como tudo aqui: conferir e gravar acontece sem nada no meio.
  const lastSetupSeq = (scope: SetupScope) =>
    state().events.findLast((event) => SETUP_EVENTS[scope].includes(event.type))?.seq ?? 0;

  return {
    async getRestaurant() {
      return structuredClone(state().restaurant);
    },
    async saveRestaurant(changes, event) {
      const current = state();
      current.restaurant = { ...current.restaurant, ...changes };
      push(event);
      return structuredClone(current.restaurant);
    },
    async listTables() {
      return structuredClone(state().tables);
    },
    async listMapSpots() {
      return structuredClone(state().mapSpots);
    },
    async getMenu() {
      const { categories, menuItems } = state();
      return structuredClone({ categories, items: menuItems });
    },
    async saveItemAvailability(menuItemId, available, event) {
      const item = state().menuItems.find((entry) => entry.id === menuItemId);
      if (!item) return false;
      item.available = available;
      push(event);
      return true;
    },
    setupSeq: async (scope, afterSeq = 0) => {
      const seq = lastSetupSeq(scope);
      return seq > afterSeq ? seq : 0;
    },
    async saveFloor(floor, event, expectedSeq) {
      if (lastSetupSeq("floor") !== expectedSeq) return false;
      const current = state();
      current.tables = structuredClone(floor.tables);
      current.mapSpots = structuredClone(floor.mapSpots);
      push(event);
      return true;
    },
    async saveMenu(menu, event, expectedSeq) {
      if (lastSetupSeq("menu") !== expectedSeq) return false;
      const current = state();
      current.categories = structuredClone(menu.categories);
      current.menuItems = structuredClone(menu.items);
      push(event);
      return true;
    },

    async findSessionId(ref) {
      for (const record of state().sessions.values()) {
        if ("openAtTable" in ref) {
          if (record.session.tableId === ref.openAtTable && record.session.status === "open") return record.session.id;
        } else if ("tabId" in ref) {
          if (record.tabs.some((tab) => tab.id === ref.tabId)) return record.session.id;
        } else if ("itemId" in ref) {
          if (record.items.some((item) => item.id === ref.itemId)) return record.session.id;
        } else if (record.calls.some((call) => call.id === ref.callId)) {
          return record.session.id;
        }
      }
      return null;
    },

    async loadSession(sessionId) {
      const record = state().sessions.get(sessionId);
      return record ? structuredClone(record) : null;
    },

    async listSessions({ since, until }) {
      const sinceMs = since ? Date.parse(since) : Number.POSITIVE_INFINITY;
      const untilMs = until ? Date.parse(until) : Number.POSITIVE_INFINITY;
      return structuredClone(
        [...state().sessions.values()].filter((record) => {
          const opened = Date.parse(record.session.openedAt);
          return record.session.status === "open" || (opened >= sinceMs && opened < untilMs);
        }),
      );
    },

    async listSessionIds({ since, until }) {
      const untilMs = until ? Date.parse(until) : Number.POSITIVE_INFINITY;
      return [...state().sessions.values()]
        .filter(({ session }) => Date.parse(session.openedAt) >= Date.parse(since) && Date.parse(session.openedAt) < untilMs)
        .map(({ session }) => session.id);
    },

    async loadSessions(sessionIds) {
      const wanted = new Set(sessionIds);
      return structuredClone([...state().sessions.values()].filter(({ session }) => wanted.has(session.id)));
    },

    async prepStats({ since, sessionsSince, timeZone }) {
      const samples: PrepSample[] = [];
      for (const record of state().sessions.values()) {
        if (record.session.openedAt < sessionsSince) continue;
        for (const item of record.items) {
          const sample = prepSample(item, since);
          if (sample) samples.push(sample);
        }
      }
      return summarizePrepSamples(samples, timeZone);
    },

    async listOpenJoinCodes() {
      return [...state().sessions.values()]
        .filter((record) => record.session.status === "open")
        .map((record) => ({ sessionId: record.session.id, joinCode: record.secret.joinCode }));
    },

    async insertSession(record, event) {
      const { sessions, tables } = state();
      if (!tables.some((table) => table.id === record.session.tableId && !table.archived)) return "not_found";
      const busy = [...sessions.values()].some(
        (entry) => entry.session.tableId === record.session.tableId && entry.session.status === "open",
      );
      if (busy) return "already_open";
      sessions.set(record.session.id, { ...structuredClone(record), version: 1 });
      push(event);
      return "created";
    },

    async saveSession(sessionId, expectedVersion, changes, event) {
      const { sessions } = state();
      const record = sessions.get(sessionId);
      // Tudo aqui é síncrono: ler a versão, aplicar e gravar acontece sem nada no meio.
      if (!record || record.version !== expectedVersion) return false;
      sessions.set(sessionId, apply(record, structuredClone(changes)));
      if (event) push(event);
      return true;
    },

    async getEvents(afterSeq, sessionId) {
      const { events } = state();
      const after = events.slice(afterSeq);
      return {
        events: structuredClone(
          sessionId === undefined
            ? after
            : // Eventos sem mesa (cardápio, configuração) valem para todas.
              after.filter((event) => event.sessionId === sessionId || event.sessionId === undefined),
        ),
        lastSeq: events.length,
      };
    },

    async getFeed(afterSeq, sessionId) {
      const { events, sessions } = state();
      return {
        changed: events
          .slice(afterSeq)
          .some((event) => sessionId === undefined || event.sessionId === sessionId || event.sessionId === undefined),
        lastSeq: events.length,
        sessionOpen: sessionId !== undefined && sessions.get(sessionId)?.session.status === "open",
      };
    },

    async listStaff() {
      return structuredClone(state().staff.map((entry) => entry.member));
    },

    async findStaffByPinKey(key) {
      const found = state().staff.find((entry) => entry.pinKey === key);
      return found ? structuredClone(found.member) : null;
    },

    async findStaffById(staffId) {
      const found = state().staff.find((entry) => entry.member.id === staffId);
      return found ? structuredClone(found.member) : null;
    },

    async insertStaff(member, key, event) {
      const current = state();
      if (current.staff.some((entry) => entry.pinKey === key)) return false;
      current.staff = [...current.staff, { member: structuredClone(member), pinKey: key, guard: { failedAttempts: 0 } }];
      push(event);
      return true;
    },

    async updateStaff(staffId, { active, pinKey: key }, event) {
      const current = state();
      if (key !== undefined && current.staff.some((entry) => entry.pinKey === key && entry.member.id !== staffId)) return false;
      current.staff = current.staff.map((entry) =>
        entry.member.id === staffId
          ? {
              ...entry,
              member: {
                ...entry.member,
                ...(active !== undefined && { active }),
                pinVersion: entry.member.pinVersion + (key === undefined ? 0 : 1),
              },
              pinKey: key ?? entry.pinKey,
              // PIN novo também destrava: o gerente tem como tirar a pessoa de um bloqueio.
              guard: key === undefined ? entry.guard : { failedAttempts: 0 },
            }
          : entry,
      );
      push(event);
      return true;
    },

    async bumpStaffVersion(staffId, event) {
      const entry = state().staff.find((candidate) => candidate.member.id === staffId);
      if (!entry) return;
      entry.member.pinVersion += 1;
      push(event);
    },

    async deleteStaff(staffId, event) {
      const current = state();
      current.staff = current.staff.filter((entry) => entry.member.id !== staffId);
      push(event);
    },

    async recordStaffPinFailure(staffId) {
      const entry = state().staff.find((candidate) => candidate.member.id === staffId);
      if (entry) entry.guard = { failedAttempts: entry.guard.failedAttempts + 1 };
    },

    async resetStaffPinAttempts(staffId) {
      const entry = state().staff.find((candidate) => candidate.member.id === staffId);
      if (entry) entry.guard = { failedAttempts: 0 };
    },

    async listStaffPinGuards() {
      return state()
        .staff.filter(({ guard }) => guard.failedAttempts > 0)
        .map(({ member, guard }) => ({ staffId: member.id, ...guard }));
    },
  };
};

/** Cadastro dos restaurantes do mundo em memória. */
export const createMemoryRegistry = (world: MemoryWorld): RestaurantRegistry => {
  const record = (state: RestaurantState) => ({
    id: state.restaurant.id,
    slug: state.restaurant.slug,
    name: state.restaurant.name,
    ownerUserId: state.ownerUserId,
  });
  return {
    async findBySlug(slug) {
      const found = [...world.restaurants.values()].find((state) => state.restaurant.slug === slug);
      return found ? record(found) : null;
    },
    async listByOwner(ownerUserId) {
      return [...world.restaurants.values()].filter((state) => state.ownerUserId === ownerUserId).map(record);
    },
    async create(data) {
      const taken = [...world.restaurants.values()].some(
        (state) => state.restaurant.slug === data.restaurant.slug || state.restaurant.id === data.restaurant.id,
      );
      if (taken) return false;
      world.restaurants.set(data.restaurant.id, stateFrom(data, world.pinKey));
      return true;
    },
    async remove(restaurantId) {
      world.restaurants.delete(restaurantId);
    },
    async anonymizeExpired({ closedBefore, writtenBefore }) {
      let changed = 0;
      for (const state of world.restaurants.values()) {
        for (const record of state.sessions.values()) {
          const { status, closedAt } = record.session;
          // mesa aberta: conta a idade de cada dado; quem chegou ontem numa mesa aberta há meses fica
          const expired = (writtenAt: string | undefined) =>
            status === "closed"
              ? closedAt !== undefined && closedAt < closedBefore
              : writtenAt !== undefined && writtenAt < writtenBefore;
          const orderedAt = new Map(record.orders.map((order) => [order.id, order.createdAt]));
          for (const tab of record.tabs) {
            if (expired(tab.createdAt) && tab.customerName !== ANONYMOUS_NAME) {
              tab.customerName = ANONYMOUS_NAME;
              changed += 1;
            }
          }
          for (const item of record.items) if (expired(orderedAt.get(item.orderId))) delete item.note;
          for (const call of record.calls) if (expired(call.createdAt)) delete call.message;
        }
      }
      return changed;
    },
  };
};

/** Store do restaurante de exemplo num mundo novo (testes). */
export const createMemoryStore = (options: EngineOptions = {}): Store =>
  createStore(createMemoryRepository(createMemoryWorld({ pinKey: options.pinKey, sample: true }), RESTAURANT.id), options);

/** Contador de pedidos por janela em memória (um processo), como o do Postgres. */
export const createMemoryAttemptCounter = (): CountAttempt => {
  const counts = new Map<string, { count: number; windowStart: number }>();
  return async ({ key, nowMs, windowMs, max }) => {
    const entry = counts.get(key);
    const next =
      entry && windowActive(entry.windowStart, nowMs, windowMs)
        ? { count: Math.min(entry.count + 1, max + 1), windowStart: entry.windowStart }
        : { count: 1, windowStart: nowMs };
    counts.set(key, next);
    return next;
  };
};

/** Limitador em memória (um processo: `pnpm dev`, E2E, testes). */
export const createMemoryRateLimiter = ({ failures, windowMs }: RateLimitConfig = JOIN_LIMIT): RateLimiter => {
  const counts = new Map<string, { count: number; windowStart: number }>();
  return {
    // Sem `await` entre ler e gravar: no processo, cada reserva acontece inteira.
    async claim(key, nowMs) {
      const entry = counts.get(key);
      const next =
        entry && windowActive(entry.windowStart, nowMs, windowMs)
          ? { count: Math.min(entry.count + 1, failures + 1), windowStart: entry.windowStart }
          : { count: 1, windowStart: nowMs };
      counts.set(key, next);
      return next.count <= failures;
    },
    async refund(key, nowMs) {
      const entry = counts.get(key);
      if (entry && windowActive(entry.windowStart, nowMs, windowMs)) {
        counts.set(key, { count: Math.max(0, entry.count - 1), windowStart: entry.windowStart });
      }
    },
    async peek(key, nowMs) {
      return windowStatus(counts.get(key), nowMs, { failures, windowMs });
    },
    async prune(beforeMs) {
      let removed = 0;
      for (const [key, entry] of counts) {
        if (entry.windowStart < beforeMs) {
          counts.delete(key);
          removed += 1;
        }
      }
      return removed;
    },
    async clear(prefix) {
      let removed = 0;
      for (const key of counts.keys()) {
        if (key.startsWith(prefix)) {
          counts.delete(key);
          removed += 1;
        }
      }
      return removed;
    },
  };
};

/** Inscrições de push em memória (um processo). */
export const createMemoryPushStore = (): PushStore => {
  const records = new Map<string, PushSubscriptionRecord>();
  const keyOf = (endpoint: string, restaurantId: string) => `${endpoint}#${restaurantId}`;
  return {
    async save(record) {
      records.set(keyOf(record.endpoint, record.restaurantId), structuredClone(record));
    },
    async remove(endpoint, restaurantId) {
      records.delete(keyOf(endpoint, restaurantId));
    },
    async removeForStaff(staffId, restaurantId, keepEndpoint) {
      for (const [key, record] of records) {
        const own = record.staffId === staffId && record.restaurantId === restaurantId;
        if (own && record.endpoint !== keepEndpoint) records.delete(key);
      }
    },
    async listForRestaurant(restaurantId) {
      return [...records.values()].filter((record) => record.restaurantId === restaurantId).map((record) => structuredClone(record));
    },
    async isUsed(endpoint) {
      return [...records.values()].some((record) => record.endpoint === endpoint);
    },
  };
};
