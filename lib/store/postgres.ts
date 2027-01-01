import {
  and,
  asc,
  desc,
  eq,
  getTableColumns,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  max,
  ne,
  notInArray,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import type { Db } from "@/lib/db";
import * as schema from "@/lib/db/schema";
import { ANONYMOUS_NAME } from "@/lib/privacy";
import { DONE_STATUSES, MAX_PREP_MINUTES, normalizePrepStats, roundStat, type PrepGroup, type PrepStats } from "@/lib/prep-stats";
import type { PushStore } from "@/lib/push";
import { JOIN_LIMIT, windowStatus, type CountAttempt, type RateLimitConfig, type RateLimiter } from "@/lib/rate-limit";
import type { RestaurantData } from "@/lib/restaurant-template";
import { defaultStaffPinKey, type StaffPinKey } from "@/lib/staff-pin";
import { SETUP_EVENTS } from "@/lib/store/setup-events";
import type {
  MapSpot,
  MenuItem,
  Order,
  OrderItem,
  PaidBill,
  Restaurant,
  StaffMember,
  Tab,
  Table,
  TableSession,
  WaiterCall,
} from "@/types/domain";
import type {
  NewEvent,
  Repository,
  RestaurantRecord,
  RestaurantRegistry,
  SessionRecord,
  SessionSecret,
  SetupScope,
  StoreEvent,
} from "@/types/store";

const {
  diningTables,
  events,
  mapSpots,
  menuCategories,
  menuItems,
  orderItems,
  orders,
  restaurants,
  staffMembers,
  tableSessions,
  tabs,
  waiterCalls,
  rateLimits,
  pushSubscriptions,
} = schema;

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/**
 * Roda as consultas em ordem, numa transação só: grava tudo ou nada. As consultas são montadas
 * com o `tx`, senão sairiam da transação. No isolamento padrão (read committed), cada consulta vê
 * o que já estava gravado quando ELA começou: uma leitura de várias tabelas pode misturar dois
 * momentos. Quem grava confere a versão, e as telas leem o último evento antes dos dados, então a
 * próxima consulta corrige.
 */
const atomic = <const T extends readonly PromiseLike<unknown>[]>(db: Db, build: (tx: Tx) => T) =>
  db.transaction(async (tx) => {
    const results: unknown[] = [];
    for (const query of build(tx)) results.push(await query);
    return results as { -readonly [K in keyof T]: Awaited<T[K]> };
  });

// --- linhas do banco ↔ domínio (null no banco = campo ausente no domínio) ---

const toRestaurant = (row: typeof restaurants.$inferSelect): Restaurant => ({
  id: row.id,
  slug: row.slug,
  name: row.name,
  serviceFeePercent: row.serviceFeePercent,
  couvertCents: row.couvertCents,
  requireFirstOrderApproval: row.requireFirstOrderApproval,
});

const toStaff = (row: typeof staffMembers.$inferSelect): StaffMember => ({
  id: row.id,
  restaurantId: row.restaurantId,
  name: row.name,
  role: row.role as StaffMember["role"],
  active: row.active,
  system: row.system,
  pinVersion: row.pinVersion,
  createdAt: row.createdAt,
});

const toTable = (row: typeof diningTables.$inferSelect): Table => ({
  id: row.id,
  restaurantId: row.restaurantId,
  label: row.label,
  archived: row.archived,
});

const toSpot = (row: typeof mapSpots.$inferSelect): MapSpot => ({
  id: row.id,
  restaurantId: row.restaurantId,
  kind: row.kind as MapSpot["kind"],
  label: row.label,
  ...(row.tableId !== null && { tableId: row.tableId }),
  x: row.x,
  y: row.y,
  w: row.w,
  h: row.h,
});

const toMenuItem = (row: typeof menuItems.$inferSelect): MenuItem => ({
  id: row.id,
  restaurantId: row.restaurantId,
  categoryId: row.categoryId,
  name: row.name,
  description: row.description,
  priceCents: row.priceCents,
  station: row.station as MenuItem["station"],
  available: row.available,
});

const toSession = (row: typeof tableSessions.$inferSelect): TableSession => ({
  id: row.id,
  restaurantId: row.restaurantId,
  tableId: row.tableId,
  status: row.status as TableSession["status"],
  openedAt: row.openedAt,
  ...(row.closedAt !== null && { closedAt: row.closedAt }),
});

/**
 * Linhas de cada mesa, na ordem em que vieram. Num relatório longo são milhares de mesas: procurar
 * as de cada uma na lista inteira fazia o custo crescer com o quadrado do histórico.
 */
const bySession = <Row extends { sessionId: string }, T>(rows: Row[], convert: (row: Row) => T) => {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const group = groups.get(row.sessionId);
    if (group) group.push(convert(row));
    else groups.set(row.sessionId, [convert(row)]);
  }
  return (sessionId: string) => groups.get(sessionId) ?? [];
};

const toSecret = (row: typeof tableSessions.$inferSelect): SessionSecret => ({ joinCode: row.joinCode });

const toPaidBill = (row: typeof tabs.$inferSelect): PaidBill | undefined => {
  const { paidAt: at, paidSubtotalCents: subtotalCents, paidServiceFeePercent: serviceFeePercent } = row;
  const { paidServiceFeeCents: serviceFeeCents, paidCouvertCents: couvertCents, paidTotalCents: totalCents } = row;
  // As seis colunas são gravadas juntas: ou todas têm valor, ou nenhuma.
  if (at === null || subtotalCents === null || serviceFeePercent === null) return undefined;
  if (serviceFeeCents === null || couvertCents === null || totalCents === null) return undefined;
  return { at, subtotalCents, serviceFeePercent, serviceFeeCents, couvertCents, totalCents };
};

const tabRow = ({ paidBill, ...tab }: Tab): typeof tabs.$inferInsert => ({
  ...tab,
  serviceFeeWaived: tab.serviceFeeWaived ?? false,
  paidAt: paidBill?.at ?? null,
  paidSubtotalCents: paidBill?.subtotalCents ?? null,
  paidServiceFeePercent: paidBill?.serviceFeePercent ?? null,
  paidServiceFeeCents: paidBill?.serviceFeeCents ?? null,
  paidCouvertCents: paidBill?.couvertCents ?? null,
  paidTotalCents: paidBill?.totalCents ?? null,
});

const toTab = (row: typeof tabs.$inferSelect): Tab => {
  const paidBill = toPaidBill(row);
  return {
    id: row.id,
    sessionId: row.sessionId,
    customerName: row.customerName,
    peopleCount: row.peopleCount,
    status: row.status as Tab["status"],
    approved: row.approved,
    createdAt: row.createdAt,
    ...(row.serviceFeeWaived && { serviceFeeWaived: true }),
    ...(paidBill && { paidBill }),
  };
};

const toOrder = (row: typeof orders.$inferSelect): Order => ({
  id: row.id,
  sessionId: row.sessionId,
  tabId: row.tabId,
  createdAt: row.createdAt,
  ...(row.requestId !== null && { requestId: row.requestId }),
});

const toItem = (row: typeof orderItems.$inferSelect): OrderItem => ({
  id: row.id,
  orderId: row.orderId,
  menuItemId: row.menuItemId,
  nameSnapshot: row.nameSnapshot,
  unitPriceCents: row.unitPriceCents,
  quantity: row.quantity,
  ...(row.note !== null && { note: row.note }),
  station: row.station as OrderItem["station"],
  status: row.status as OrderItem["status"],
  shares: row.shares,
  updatedAt: row.updatedAt,
  timeline: row.timeline,
  ...(row.cancellation !== null && { cancellation: row.cancellation }),
});

const toCall = (row: typeof waiterCalls.$inferSelect): WaiterCall => ({
  id: row.id,
  sessionId: row.sessionId,
  ...(row.tabId !== null && { tabId: row.tabId }),
  reason: row.reason as WaiterCall["reason"],
  ...(row.message !== null && { message: row.message }),
  status: row.status as WaiterCall["status"],
  createdAt: row.createdAt,
});

const toEvent = (row: typeof events.$inferSelect): StoreEvent => ({
  seq: row.seq,
  type: row.type as StoreEvent["type"],
  at: row.at,
  actor: row.actor as StoreEvent["actor"],
  ...(row.actorStaffId !== null && { actorStaffId: row.actorStaffId }),
  ...(row.sessionId !== null && { sessionId: row.sessionId }),
  entityId: row.entityId,
});

const eventRow = (event: NewEvent, restaurantId: string): typeof events.$inferInsert => ({
  restaurantId,
  type: event.type,
  at: event.at,
  actor: event.actor,
  actorStaffId: event.actorStaffId ?? null,
  entityId: event.entityId,
  sessionId: event.sessionId ?? null,
});

/** `SET coluna = excluded.coluna` para todas as colunas, menos as chaves: o upsert troca a linha inteira. */
const replaceAll = (table: PgTable, skip: string[] = ["id", "n"]): Record<string, SQL> =>
  Object.fromEntries(
    Object.entries(getTableColumns(table))
      .filter(([key]) => !skip.includes(key))
      .map(([key, column]) => [key, sql.raw(`excluded."${column.name}"`)]),
  );

/** Procura o código do Postgres (e a mensagem) no erro e nas causas que o Drizzle encadeia. */
const pgError = (error: unknown): { code?: string; message: string } => {
  let current: unknown = error;
  const messages: string[] = [];
  let code: string | undefined;
  while (current && typeof current === "object") {
    const entry = current as { code?: unknown; message?: unknown; cause?: unknown };
    if (typeof entry.code === "string") code ??= entry.code;
    if (typeof entry.message === "string") messages.push(entry.message);
    current = entry.cause;
  }
  return { code, message: messages.join(" | ") };
};

/** Linhas de um restaurante inteiro (configuração, salão, cardápio e equipe) para gravar de uma vez. */
const restaurantRows = (db: Tx, data: RestaurantData, pinKey: StaffPinKey) => ({
  restaurant: db.insert(restaurants).values({ ...data.restaurant, ownerUserId: data.ownerUserId }),
  tables: db.insert(diningTables).values(data.tables.map((table, position) => ({ ...table, position }))),
  spots: db
    .insert(mapSpots)
    .values(data.mapSpots.map((spot, position) => ({ ...spot, tableId: spot.tableId ?? null, position }))),
  categories: db.insert(menuCategories).values(data.categories),
  items: db.insert(menuItems).values(data.menuItems.map((item, position) => ({ ...item, position }))),
  staff: db
    .insert(staffMembers)
    .values(data.staff.map(({ pin, ...member }) => ({ ...member, pinKey: pinKey(member.restaurantId, pin) }))),
});


/**
 * Repositório no Postgres (Neon, pelo driver `pg`). Cada gravação, e cada leitura de várias
 * tabelas, roda numa transação (`atomic`).
 */
export const createPostgresRepository = ({ restaurantId, db }: { restaurantId: string; db: Db }): Repository => {
  /** Sessões deste restaurante: toda consulta por comanda, item ou chamado passa por aqui. */
  const ownSessions = () =>
    db.select({ id: tableSessions.id }).from(tableSessions).where(eq(tableSessions.restaurantId, restaurantId));

  /**
   * Grava o evento de uma mudança, sempre por último na transação. O `seq` é reservado no INSERT, antes
   * do commit: sem a trava, duas gravações juntas podiam confirmar fora de ordem, e quem lesse no meio
   * guardava o `seq` maior e nunca via o menor. A trava é do restaurante e sai no commit, então o próximo
   * `seq` só é reservado com o anterior já visível. Por último, ela dura pouco e quem a segura não
   * espera mais nenhuma linha (não há como duas gravações travarem uma à outra).
   */
  const appendEvent = (tx: Tx, event: NewEvent) =>
    [
      tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`pede-ai:events:${restaurantId}`}, 0))`),
      tx.insert(events).values(eventRow(event, restaurantId)),
    ] as const;

  const readSetupSeq = async (tx: Tx | Db, scope: SetupScope, afterSeq = 0) => {
    const [row] = await tx
      .select({ seq: events.seq })
      .from(events)
      .where(
        and(eq(events.restaurantId, restaurantId), gt(events.seq, afterSeq), inArray(events.type, [...SETUP_EVENTS[scope]])),
      )
      .orderBy(desc(events.seq))
      .limit(1);
    return row?.seq ?? 0;
  };

  /**
   * Mudanças de cardápio e salão e abertura de mesa, uma de cada vez por restaurante: quem entra já vê
   * o que a anterior gravou, então o que `write` confere continua valendo até o commit. Esta trava é
   * sempre a primeira da transação, e a dos eventos (`appendEvent`) a última: não há como cruzarem.
   */
  const withSetupLock = <T>(write: (tx: Tx) => Promise<T>) =>
    db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`pede-ai:setup:${restaurantId}`}, 0))`);
      return write(tx);
    });

  const loadRecords = async (condition: SQL): Promise<SessionRecord[]> => {
    // Nunca carrega mesa de outro restaurante, nem pelo id.
    const where = and(condition, eq(tableSessions.restaurantId, restaurantId)) as SQL;
    const ids = db.select({ id: tableSessions.id }).from(tableSessions).where(where);
    const [sessionRows, tabRows, orderRows, itemRows, callRows] = await atomic(db, (tx) => [
      tx.select().from(tableSessions).where(where).orderBy(asc(tableSessions.n)),
      tx.select().from(tabs).where(inArray(tabs.sessionId, ids)).orderBy(asc(tabs.n)),
      tx.select().from(orders).where(inArray(orders.sessionId, ids)).orderBy(asc(orders.n)),
      tx.select().from(orderItems).where(inArray(orderItems.sessionId, ids)).orderBy(asc(orderItems.n)),
      tx.select().from(waiterCalls).where(inArray(waiterCalls.sessionId, ids)).orderBy(asc(waiterCalls.n)),
    ] as const);
    const tabsOf = bySession(tabRows, toTab);
    const ordersOf = bySession(orderRows, toOrder);
    const itemsOf = bySession(itemRows, toItem);
    const callsOf = bySession(callRows, toCall);
    return sessionRows.map((row) => ({
      session: toSession(row),
      secret: toSecret(row),
      tabs: tabsOf(row.id),
      orders: ordersOf(row.id),
      items: itemsOf(row.id),
      calls: callsOf(row.id),
      version: row.version,
    }));
  };

  return {
    async getRestaurant() {
      const [row] = await db.select().from(restaurants).where(eq(restaurants.id, restaurantId));
      return toRestaurant(row);
    },

    async saveRestaurant({ name, serviceFeePercent, couvertCents, requireFirstOrderApproval }, event) {
      const [[row]] = await atomic(db, (tx) => [
        tx
          .update(restaurants)
          // o que vem `undefined` fica fora do UPDATE
          .set({ name, serviceFeePercent, couvertCents, requireFirstOrderApproval })
          .where(eq(restaurants.id, restaurantId))
          .returning(),
        ...appendEvent(tx, event),
      ] as const);
      return toRestaurant(row);
    },

    // Sem cache: o gerente edita o salão, e cada instância da Vercel precisa ver a mudança.
    async listTables() {
      const rows = await db
        .select()
        .from(diningTables)
        .where(eq(diningTables.restaurantId, restaurantId))
        .orderBy(asc(diningTables.position));
      return rows.map(toTable);
    },

    async listMapSpots() {
      const rows = await db
        .select()
        .from(mapSpots)
        .where(eq(mapSpots.restaurantId, restaurantId))
        .orderBy(asc(mapSpots.position));
      return rows.map(toSpot);
    },

    setupSeq: (scope, afterSeq) => readSetupSeq(db, scope, afterSeq),

    async saveFloor(floor, event, expectedSeq) {
      const ownTable = eq(diningTables.restaurantId, restaurantId);
      const ownSpot = eq(mapSpots.restaurantId, restaurantId);
      const spotIds = floor.mapSpots.map((spot) => spot.id);
      return withSetupLock(async (tx) => {
        if ((await readSetupSeq(tx, "floor")) !== expectedSeq) return false;
        const writes: PromiseLike<unknown>[] = [];
        // Mesas não são apagadas (as sessões antigas apontam para elas): arquivar é marcar `archived`.
        if (floor.tables.length > 0) {
          writes.push(
            tx
              .insert(diningTables)
              .values(floor.tables.map((table, position) => ({ ...table, restaurantId, position })))
              .onConflictDoUpdate({ target: diningTables.id, set: replaceAll(diningTables, ["id"]), setWhere: ownTable }),
          );
        }
        writes.push(tx.delete(mapSpots).where(spotIds.length > 0 ? and(ownSpot, notInArray(mapSpots.id, spotIds)) : ownSpot));
        if (floor.mapSpots.length > 0) {
          writes.push(
            tx
              .insert(mapSpots)
              .values(floor.mapSpots.map((spot, position) => ({ ...spot, tableId: spot.tableId ?? null, restaurantId, position })))
              .onConflictDoUpdate({ target: mapSpots.id, set: replaceAll(mapSpots, ["id"]), setWhere: ownSpot }),
          );
        }
        writes.push(...appendEvent(tx, event));
        for (const query of writes) await query;
        return true;
      });
    },

    async getMenu() {
      const [categories, items] = await atomic(db, (tx) => [
        tx
          .select()
          .from(menuCategories)
          .where(eq(menuCategories.restaurantId, restaurantId))
          .orderBy(asc(menuCategories.position)),
        tx.select().from(menuItems).where(eq(menuItems.restaurantId, restaurantId)).orderBy(asc(menuItems.position)),
      ] as const);
      return { categories, items: items.map(toMenuItem) };
    },

    async saveItemAvailability(menuItemId, available, event) {
      return withSetupLock(async (tx) => {
        const updated = await tx
          .update(menuItems)
          .set({ available })
          .where(and(eq(menuItems.id, menuItemId), eq(menuItems.restaurantId, restaurantId)))
          .returning({ id: menuItems.id });
        if (updated.length === 0) return false;
        for (const query of appendEvent(tx, event)) await query;
        return true;
      });
    },

    async saveMenu(menu, event, expectedSeq) {
      const ownCategory = eq(menuCategories.restaurantId, restaurantId);
      const ownItem = eq(menuItems.restaurantId, restaurantId);
      const categoryIds = menu.categories.map((category) => category.id);
      const itemIds = menu.items.map((item) => item.id);
      return withSetupLock(async (tx) => {
        if ((await readSetupSeq(tx, "menu")) !== expectedSeq) return false;
        const writes: PromiseLike<unknown>[] = [];
        // Upsert só troca linhas do próprio restaurante (`setWhere`); ids de outro ficam como estão.
        if (menu.categories.length > 0) {
          writes.push(
            tx
              .insert(menuCategories)
              .values(menu.categories.map((category, position) => ({ ...category, restaurantId, position })))
              .onConflictDoUpdate({ target: menuCategories.id, set: replaceAll(menuCategories, ["id"]), setWhere: ownCategory }),
          );
        }
        if (menu.items.length > 0) {
          writes.push(
            tx
              .insert(menuItems)
              .values(menu.items.map((item, position) => ({ ...item, restaurantId, position })))
              .onConflictDoUpdate({ target: menuItems.id, set: replaceAll(menuItems, ["id"]), setWhere: ownItem }),
          );
        }
        writes.push(
          tx.delete(menuItems).where(itemIds.length > 0 ? and(ownItem, notInArray(menuItems.id, itemIds)) : ownItem),
          tx
            .delete(menuCategories)
            .where(categoryIds.length > 0 ? and(ownCategory, notInArray(menuCategories.id, categoryIds)) : ownCategory),
          ...appendEvent(tx, event),
        );
        for (const query of writes) await query;
        return true;
      });
    },

    async findSessionId(ref) {
      const [row] =
        "openAtTable" in ref
          ? await db
              .select({ id: tableSessions.id })
              .from(tableSessions)
              .where(
                and(
                  eq(tableSessions.restaurantId, restaurantId),
                  eq(tableSessions.tableId, ref.openAtTable),
                  eq(tableSessions.status, "open"),
                ),
              )
          : "tabId" in ref
            ? await db
                .select({ id: tabs.sessionId })
                .from(tabs)
                .where(and(eq(tabs.id, ref.tabId), inArray(tabs.sessionId, ownSessions())))
            : "itemId" in ref
              ? await db
                  .select({ id: orderItems.sessionId })
                  .from(orderItems)
                  .where(and(eq(orderItems.id, ref.itemId), inArray(orderItems.sessionId, ownSessions())))
              : await db
                  .select({ id: waiterCalls.sessionId })
                  .from(waiterCalls)
                  .where(and(eq(waiterCalls.id, ref.callId), inArray(waiterCalls.sessionId, ownSessions())));
      return row?.id ?? null;
    },

    async loadSession(sessionId) {
      const [record] = await loadRecords(eq(tableSessions.id, sessionId));
      return record ?? null;
    },

    async listSessionIds({ since, until }) {
      const rows = await db
        .select({ id: tableSessions.id })
        .from(tableSessions)
        .where(
          and(
            eq(tableSessions.restaurantId, restaurantId),
            gte(tableSessions.openedAt, since),
            until ? lt(tableSessions.openedAt, until) : undefined,
          ),
        )
        .orderBy(asc(tableSessions.n));
      return rows.map((row) => row.id);
    },

    async loadSessions(sessionIds) {
      return sessionIds.length > 0 ? loadRecords(inArray(tableSessions.id, sessionIds)) : [];
    },

    async listSessions({ since, until }) {
      const open = eq(tableSessions.status, "open");
      // Datas em ISO UTC comparam certo como texto.
      const period = since
        ? until
          ? and(gte(tableSessions.openedAt, since), lt(tableSessions.openedAt, until))
          : gte(tableSessions.openedAt, since)
        : undefined;
      return loadRecords(period ? (or(open, period) as SQL) : open);
    },

    async prepStats({ since, sessionsSince, timeZone }) {
      // Same rules as `prepSample` and `summarizePrepSamples` (lib/prep-stats.ts), computed in the
      // database: one pass with GROUPING SETS gives item, station, hour and overall percentiles.
      // The sessions filter uses the `table_sessions_opened_at` index; items come by `order_items_session`.
      const preparing = sql`(${orderItems.timeline}->>'preparing')`;
      const ready = sql`(${orderItems.timeline}->>'ready')`;
      const done = sql.join(
        DONE_STATUSES.map((status) => sql`${status}`),
        sql`, `,
      );
      const result = await db.execute<{
        level: number;
        menu_item_id: string | null;
        station: string | null;
        hour: number | null;
        name: string | null;
        item_station: string | null;
        count: number;
        p50: number;
        p90: number;
      }>(sql`
        with samples as (
          select
            ${orderItems.menuItemId} as menu_item_id,
            ${orderItems.nameSnapshot} as name,
            ${orderItems.station} as station,
            ${orderItems.n} as n,
            ${ready} as ended_at,
            extract(hour from (${preparing}::timestamptz at time zone ${timeZone}))::int as hour,
            (extract(epoch from (${ready}::timestamptz - ${preparing}::timestamptz)) / 60)::float8 as minutes
          from ${orderItems}
          join ${tableSessions} on ${tableSessions.id} = ${orderItems.sessionId}
          where ${tableSessions.restaurantId} = ${restaurantId}
            and ${tableSessions.openedAt} >= ${sessionsSince}
            and ${orderItems.status} in (${done})
            and ${preparing} is not null
            and ${ready} >= ${since}
        )
        select
          grouping(menu_item_id, station, hour)::int as level,
          menu_item_id,
          station,
          hour,
          (array_agg(name order by ended_at desc, n desc))[1] as name,
          (array_agg(station order by ended_at desc, n desc))[1] as item_station,
          count(*)::int as count,
          percentile_cont(0.5) within group (order by minutes)::float8 as p50,
          percentile_cont(0.9) within group (order by minutes)::float8 as p90
        from samples
        where minutes > 0 and minutes <= ${MAX_PREP_MINUTES}
        group by grouping sets ((menu_item_id), (station), (hour), ())
      `);
      const stats: PrepStats = { overall: null, items: [], stations: [], hours: [] };
      for (const row of result.rows) {
        // The empty grouping set answers even without samples, with count 0.
        if (Number(row.count) === 0) continue;
        const group: PrepGroup = { count: Number(row.count), p50: roundStat(Number(row.p50)), p90: roundStat(Number(row.p90)) };
        // grouping() bits, left to right: menu_item_id, station, hour (1 = not in this set).
        if (row.level === 0b011 && row.menu_item_id !== null) {
          stats.items.push({
            menuItemId: row.menu_item_id,
            name: row.name ?? "",
            station: row.item_station as MenuItem["station"],
            ...group,
          });
        } else if (row.level === 0b101 && row.station !== null) {
          stats.stations.push({ station: row.station as MenuItem["station"], ...group });
        } else if (row.level === 0b110 && row.hour !== null) {
          stats.hours.push({ hour: Number(row.hour), ...group });
        } else if (row.level === 0b111) {
          stats.overall = group;
        }
      }
      return normalizePrepStats(stats);
    },

    async listOpenJoinCodes() {
      const rows = await db
        .select({ sessionId: tableSessions.id, joinCode: tableSessions.joinCode })
        .from(tableSessions)
        .where(and(eq(tableSessions.restaurantId, restaurantId), eq(tableSessions.status, "open")))
        .orderBy(asc(tableSessions.n));
      return rows;
    },

    async insertSession({ session, secret }, event) {
      try {
        return await withSetupLock(async (tx) => {
          const [table] = await tx
            .select({ id: diningTables.id })
            .from(diningTables)
            .where(
              and(
                eq(diningTables.id, session.tableId),
                eq(diningTables.restaurantId, restaurantId),
                eq(diningTables.archived, false),
              ),
            );
          if (!table) return "not_found" as const;
          await tx.insert(tableSessions).values({
            ...session,
            closedAt: session.closedAt ?? null,
            joinCode: secret.joinCode,
            version: 1,
          });
          for (const query of appendEvent(tx, event)) await query;
          return "created" as const;
        });
      } catch (error) {
        // Índice "uma sessão aberta por mesa": outro garçom abriu a mesa antes.
        if (pgError(error).code === "23505") return "already_open";
        throw error;
      }
    },

    async saveSession(sessionId, expectedVersion, changes, event) {
      const build = (tx: Tx) => {
        const queries: PromiseLike<unknown>[] = [
          tx.execute(sql`select pede_ai_bump_session_version(${sessionId}, ${expectedVersion})`),
        ];
        if (changes.session || changes.secret) {
          queries.push(
            tx
              .update(tableSessions)
              .set({
                ...(changes.session && { status: changes.session.status, closedAt: changes.session.closedAt ?? null }),
                ...(changes.secret && { joinCode: changes.secret.joinCode }),
              })
              .where(eq(tableSessions.id, sessionId)),
          );
        }
        if (changes.tabs?.length) {
          queries.push(tx.insert(tabs).values(changes.tabs.map(tabRow)).onConflictDoUpdate({ target: tabs.id, set: replaceAll(tabs) }));
        }
        if (changes.orders?.length) {
          queries.push(
            tx
              .insert(orders)
              .values(changes.orders.map((order) => ({ ...order, requestId: order.requestId ?? null })))
              .onConflictDoUpdate({ target: orders.id, set: replaceAll(orders) }),
          );
        }
        if (changes.items?.length) {
          queries.push(
            tx
              .insert(orderItems)
              .values(
                changes.items.map((item) => ({
                  ...item,
                  sessionId,
                  note: item.note ?? null,
                  cancellation: item.cancellation ?? null,
                })),
              )
              .onConflictDoUpdate({ target: orderItems.id, set: replaceAll(orderItems) }),
          );
        }
        if (changes.calls?.length) {
          queries.push(
            tx
              .insert(waiterCalls)
              .values(changes.calls.map((call) => ({ ...call, tabId: call.tabId ?? null, message: call.message ?? null })))
              .onConflictDoUpdate({ target: waiterCalls.id, set: replaceAll(waiterCalls) }),
          );
        }
        if (event) queries.push(...appendEvent(tx, event));
        return queries;
      };

      try {
        await atomic(db, build);
        return true;
      } catch (error) {
        const { code, message } = pgError(error);
        if (code === "40001" || message.includes("pede_ai_conflict")) return false;
        throw error;
      }
    },

    async getEvents(afterSeq, sessionId) {
      const own = eq(events.restaurantId, restaurantId);
      const filter =
        sessionId === undefined
          ? and(own, gt(events.seq, afterSeq))
          : and(own, gt(events.seq, afterSeq), or(eq(events.sessionId, sessionId), isNull(events.sessionId)));
      const [rows, [last]] = await atomic(db, (tx) => [
        tx.select().from(events).where(filter).orderBy(asc(events.seq)),
        tx.select({ lastSeq: max(events.seq) }).from(events).where(own),
      ] as const);
      return { events: rows.map(toEvent), lastSeq: last?.lastSeq ?? 0 };
    },

    async getFeed(afterSeq, sessionId) {
      // Uma instrução só: um retrato só do banco, e uma ida só (cada celular aberto faz esta consulta).
      const own = sql`${events.restaurantId} = ${restaurantId}`;
      const mine =
        sessionId === undefined ? sql`true` : sql`(${events.sessionId} = ${sessionId} or ${events.sessionId} is null)`;
      const open =
        sessionId === undefined
          ? sql`false`
          : sql`exists (select 1 from ${tableSessions} where ${tableSessions.id} = ${sessionId}
              and ${tableSessions.restaurantId} = ${restaurantId} and ${tableSessions.status} = 'open')`;
      const result = await db.execute<{ changed: boolean; last_seq: string | number | null; session_open: boolean }>(sql`
        select
          exists (select 1 from ${events} where ${own} and ${events.seq} > ${afterSeq} and ${mine}) as changed,
          (select max(${events.seq}) from ${events} where ${own}) as last_seq,
          ${open} as session_open
      `);
      const [row] = result.rows;
      // `bigint` chega como texto no driver `pg`
      return { changed: row.changed, lastSeq: Number(row.last_seq ?? 0), sessionOpen: row.session_open };
    },

    async listStaff() {
      const rows = await db
        .select()
        .from(staffMembers)
        .where(eq(staffMembers.restaurantId, restaurantId))
        .orderBy(asc(staffMembers.n));
      return rows.map(toStaff);
    },

    async findStaffByPinKey(key) {
      const [row] = await db
        .select()
        .from(staffMembers)
        .where(and(eq(staffMembers.restaurantId, restaurantId), eq(staffMembers.pinKey, key)));
      return row ? toStaff(row) : null;
    },

    async findStaffById(staffId) {
      const [row] = await db
        .select()
        .from(staffMembers)
        .where(and(eq(staffMembers.id, staffId), eq(staffMembers.restaurantId, restaurantId)));
      return row ? toStaff(row) : null;
    },

    async insertStaff(member, key, event) {
      try {
        await atomic(db, (tx) => [
          tx.insert(staffMembers).values({ ...member, pinKey: key }),
          ...appendEvent(tx, event),
        ] as const);
        return true;
      } catch (error) {
        // Índice "um PIN por restaurante": o PIN sorteado já é de outra pessoa.
        if (pgError(error).code === "23505") return false;
        throw error;
      }
    },

    async updateStaff(staffId, { active, pinKey: key }, event) {
      try {
        await atomic(db, (tx) => [
          tx
            .update(staffMembers)
            .set({
              // o que vem `undefined` fica fora do UPDATE
              active,
              // PIN novo sobe a versão no próprio UPDATE: os cookies com a versão anterior caem.
              // E zera os erros e o bloqueio: trocar o PIN também destrava a pessoa.
              ...(key !== undefined && {
                pinKey: key,
                pinVersion: sql`${staffMembers.pinVersion} + 1`,
                failedAttempts: 0,
                lockedUntil: null,
              }),
            })
            .where(and(eq(staffMembers.id, staffId), eq(staffMembers.restaurantId, restaurantId))),
          ...appendEvent(tx, event),
        ] as const);
        return true;
      } catch (error) {
        if (pgError(error).code === "23505") return false;
        throw error;
      }
    },

    async bumpStaffVersion(staffId, event) {
      await atomic(db, (tx) => [
        tx
          .update(staffMembers)
          .set({ pinVersion: sql`${staffMembers.pinVersion} + 1` })
          .where(and(eq(staffMembers.id, staffId), eq(staffMembers.restaurantId, restaurantId))),
        ...appendEvent(tx, event),
      ] as const);
    },

    async deleteStaff(staffId, event) {
      await atomic(db, (tx) => [
        tx.delete(staffMembers).where(and(eq(staffMembers.id, staffId), eq(staffMembers.restaurantId, restaurantId))),
        ...appendEvent(tx, event),
      ] as const);
    },

    // Um UPDATE só: duas tentativas ao mesmo tempo nunca perdem uma contagem.
    async recordStaffPinFailure(staffId) {
      await db
        .update(staffMembers)
        .set({ failedAttempts: sql`${staffMembers.failedAttempts} + 1` })
        .where(and(eq(staffMembers.id, staffId), eq(staffMembers.restaurantId, restaurantId)));
    },

    async resetStaffPinAttempts(staffId) {
      await db
        .update(staffMembers)
        .set({ failedAttempts: 0, lockedUntil: null })
        .where(
          and(
            eq(staffMembers.id, staffId),
            eq(staffMembers.restaurantId, restaurantId),
            or(gt(staffMembers.failedAttempts, 0), isNotNull(staffMembers.lockedUntil)),
          ),
        );
    },

    async listStaffPinGuards() {
      return db
        .select({ staffId: staffMembers.id, failedAttempts: staffMembers.failedAttempts })
        .from(staffMembers)
        .where(and(eq(staffMembers.restaurantId, restaurantId), gt(staffMembers.failedAttempts, 0)));
    },
  };
};

const toRecord = (row: typeof restaurants.$inferSelect): RestaurantRecord => ({
  id: row.id,
  slug: row.slug,
  name: row.name,
  ownerUserId: row.ownerUserId,
});

/** Cadastro dos restaurantes no Postgres. Criar um restaurante grava tudo numa transação só. */
export const createPostgresRegistry = ({
  db,
  pinKey = defaultStaffPinKey(),
}: {
  db: Db;
  pinKey?: StaffPinKey;
}): RestaurantRegistry => {
  return {
    async findBySlug(slug) {
      const [row] = await db.select().from(restaurants).where(eq(restaurants.slug, slug));
      return row ? toRecord(row) : null;
    },
    async listByOwner(ownerUserId) {
      const rows = await db.select().from(restaurants).where(eq(restaurants.ownerUserId, ownerUserId));
      return rows.map(toRecord);
    },
    async create(data) {
      try {
        await atomic(db, (tx) => {
          const rows = restaurantRows(tx, data, pinKey);
          return [rows.restaurant, rows.tables, rows.spots, rows.categories, rows.items, rows.staff] as const;
        });
        return true;
      } catch (error) {
        // Endereço (slug) já usado por outro restaurante.
        if (pgError(error).code === "23505") return false;
        throw error;
      }
    },
    async remove(restaurantId) {
      const sessions = db
        .select({ id: tableSessions.id })
        .from(tableSessions)
        .where(eq(tableSessions.restaurantId, restaurantId));
      // Numa transação, dos filhos para os pais (as chaves estrangeiras não apagam em cascata).
      await atomic(db, (tx) => [
        tx.delete(orderItems).where(inArray(orderItems.sessionId, sessions)),
        tx.delete(orders).where(inArray(orders.sessionId, sessions)),
        tx.delete(waiterCalls).where(inArray(waiterCalls.sessionId, sessions)),
        tx.delete(tabs).where(inArray(tabs.sessionId, sessions)),
        tx.delete(tableSessions).where(eq(tableSessions.restaurantId, restaurantId)),
        tx.delete(events).where(eq(events.restaurantId, restaurantId)),
        tx.delete(staffMembers).where(eq(staffMembers.restaurantId, restaurantId)),
        tx.delete(menuItems).where(eq(menuItems.restaurantId, restaurantId)),
        tx.delete(menuCategories).where(eq(menuCategories.restaurantId, restaurantId)),
        tx.delete(mapSpots).where(eq(mapSpots.restaurantId, restaurantId)),
        tx.delete(diningTables).where(eq(diningTables.restaurantId, restaurantId)),
        tx.delete(pushSubscriptions).where(eq(pushSubscriptions.restaurantId, restaurantId)),
        tx.delete(restaurants).where(eq(restaurants.id, restaurantId)),
      ] as const);
    },
    async anonymizeExpired({ closedBefore, writtenBefore }) {
      const closed = db
        .select({ id: tableSessions.id })
        .from(tableSessions)
        .where(and(eq(tableSessions.status, "closed"), lt(tableSessions.closedAt, closedBefore)));
      // mesa aberta: conta a idade de cada dado; quem chegou ontem numa mesa aberta há meses fica
      const open = db.select({ id: tableSessions.id }).from(tableSessions).where(eq(tableSessions.status, "open"));
      const oldOrders = db
        .select({ id: orders.id })
        .from(orders)
        .where(and(inArray(orders.sessionId, open), lt(orders.createdAt, writtenBefore)));
      const [renamed] = await atomic(db, (tx) => [
        tx
          .update(tabs)
          .set({ customerName: ANONYMOUS_NAME })
          .where(
            and(
              ne(tabs.customerName, ANONYMOUS_NAME),
              or(inArray(tabs.sessionId, closed), and(inArray(tabs.sessionId, open), lt(tabs.createdAt, writtenBefore))),
            ),
          )
          .returning({ id: tabs.id }),
        tx
          .update(orderItems)
          .set({ note: null })
          .where(and(isNotNull(orderItems.note), or(inArray(orderItems.sessionId, closed), inArray(orderItems.orderId, oldOrders)))),
        tx
          .update(waiterCalls)
          .set({ message: null })
          .where(
            and(
              isNotNull(waiterCalls.message),
              or(
                inArray(waiterCalls.sessionId, closed),
                and(inArray(waiterCalls.sessionId, open), lt(waiterCalls.createdAt, writtenBefore)),
              ),
            ),
          ),
      ] as const);
      return renamed.length;
    },
  };
};

/** Conta tentativas (login) num upsert só, que devolve o número desta tentativa. */
export const createPostgresAttemptCounter =
  (db: Db): CountAttempt =>
  async ({ key, nowMs, windowMs, max }) => {
    const expired = sql`${rateLimits.windowStart} <= ${nowMs - windowMs}`;
    const [row] = await db
      .insert(rateLimits)
      .values({ key, count: 1, windowStart: nowMs })
      .onConflictDoUpdate({
        target: rateLimits.key,
        set: {
          count: sql`case when ${expired} then 1 else least(${rateLimits.count} + 1, ${max + 1}) end`,
          windowStart: sql`case when ${expired} then ${nowMs} else ${rateLimits.windowStart} end`,
        },
      })
      .returning({ count: rateLimits.count, windowStart: rateLimits.windowStart });
    return row;
  };

/**
 * Limitador no Postgres: vale para todas as instâncias da Vercel. Somar uma falha é um upsert
 * atômico (duas requisições ao mesmo tempo não perdem contagem).
 */
export const createPostgresRateLimiter = ({
  db,
  failures = JOIN_LIMIT.failures,
  windowMs = JOIN_LIMIT.windowMs,
}: { db: Db } & Partial<RateLimitConfig>): RateLimiter => {
  return {
    // Um INSERT … ON CONFLICT só: a linha fica travada durante ele, então duas reservas ao
    // mesmo tempo nunca leem a mesma contagem.
    async claim(key, nowMs) {
      const expired = sql`${rateLimits.windowStart} <= ${nowMs - windowMs}`;
      const [row] = await db
        .insert(rateLimits)
        .values({ key, count: 1, windowStart: nowMs })
        .onConflictDoUpdate({
          target: rateLimits.key,
          set: {
            count: sql`case when ${expired} then 1 else least(${rateLimits.count} + 1, ${failures + 1}) end`,
            windowStart: sql`case when ${expired} then ${nowMs} else ${rateLimits.windowStart} end`,
          },
        })
        .returning({ count: rateLimits.count });
      return row.count <= failures;
    },
    async refund(key, nowMs) {
      await db
        .update(rateLimits)
        .set({ count: sql`greatest(${rateLimits.count} - 1, 0)` })
        .where(and(eq(rateLimits.key, key), gt(rateLimits.windowStart, nowMs - windowMs)));
    },
    async peek(key, nowMs) {
      const [row] = await db
        .select({ count: rateLimits.count, windowStart: rateLimits.windowStart })
        .from(rateLimits)
        .where(eq(rateLimits.key, key));
      return windowStatus(row, nowMs, { failures, windowMs });
    },
    async prune(beforeMs) {
      const removed = await db.delete(rateLimits).where(lt(rateLimits.windowStart, beforeMs)).returning({ key: rateLimits.key });
      return removed.length;
    },
    async clear(prefix) {
      // `starts_with` compara o texto como é: `%` e `_` no prefixo não viram curinga (como no LIKE).
      const removed = await db
        .delete(rateLimits)
        .where(sql`starts_with(${rateLimits.key}, ${prefix})`)
        .returning({ key: rateLimits.key });
      return removed.length;
    },
  };
};

/**
 * Inscrições de push no Postgres (vale para todas as instâncias). O endereço é a chave da tabela, e o
 * mesmo aparelho pode estar em mais de um restaurante: o restaurante vai no fim do endereço gravado, como
 * fragmento (`#id`), que nunca é enviado numa requisição. As linhas de antes, sem ele, continuam valendo.
 */
export const createPostgresPushStore = ({ db }: { db: Db }): PushStore => {
  const keyOf = (endpoint: string, restaurantId: string) => `${endpoint}#${restaurantId}`;
  const endpointOf = (key: string, restaurantId: string) =>
    key.endsWith(`#${restaurantId}`) ? key.slice(0, -restaurantId.length - 1) : key;
  return {
    async save(record) {
      const { endpoint, restaurantId } = record;
      await db
        .insert(pushSubscriptions)
        .values({ ...record, endpoint: keyOf(endpoint, restaurantId) })
        .onConflictDoUpdate({ target: pushSubscriptions.endpoint, set: replaceAll(pushSubscriptions, ["endpoint"]) });
      // a linha de antes do mesmo aparelho, no formato antigo: ficando, o aviso sairia duas vezes
      await db
        .delete(pushSubscriptions)
        .where(and(eq(pushSubscriptions.endpoint, endpoint), eq(pushSubscriptions.restaurantId, restaurantId)));
    },
    async remove(endpoint, restaurantId) {
      await db
        .delete(pushSubscriptions)
        .where(
          and(
            inArray(pushSubscriptions.endpoint, [endpoint, keyOf(endpoint, restaurantId)]),
            eq(pushSubscriptions.restaurantId, restaurantId),
          ),
        );
    },
    async removeForStaff(staffId, restaurantId, keepEndpoint) {
      await db
        .delete(pushSubscriptions)
        .where(
          and(
            eq(pushSubscriptions.staffId, staffId),
            eq(pushSubscriptions.restaurantId, restaurantId),
            keepEndpoint === undefined
              ? undefined
              : notInArray(pushSubscriptions.endpoint, [keepEndpoint, keyOf(keepEndpoint, restaurantId)]),
          ),
        );
    },
    async listForRestaurant(restaurantId) {
      const rows = await db.select().from(pushSubscriptions).where(eq(pushSubscriptions.restaurantId, restaurantId));
      return rows.map((row) => ({ ...row, endpoint: endpointOf(row.endpoint, restaurantId) }));
    },
    async isUsed(endpoint) {
      const [found] = await db
        .select({ restaurantId: pushSubscriptions.restaurantId })
        .from(pushSubscriptions)
        .where(
          or(
            eq(pushSubscriptions.endpoint, endpoint),
            eq(pushSubscriptions.endpoint, sql`${`${endpoint}#`}::text || ${pushSubscriptions.restaurantId}`),
          ),
        )
        .limit(1);
      return found !== undefined;
    },
  };
};
