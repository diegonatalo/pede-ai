import { createHash } from "node:crypto";
import { roleOf, staffIdOf } from "@/lib/actor";
import { isStaffRole } from "@/lib/api/identity";
import { isPartlyPaid, payBill, validateShares } from "@/lib/billing";
import {
  REFUSAL_REASONS,
  cancelItem,
  checkItemCancel,
  checkTabCancel,
  isReasonAllowed,
  itemsOrderedBy,
  needsTelling,
} from "@/lib/cancellation";
import { activeTables, applyFloorChange } from "@/lib/floor-editor";
import { applyMenuChange } from "@/lib/menu-editor";
import { KITCHEN_TIME_ZONE, prepWindow } from "@/lib/prep-stats";
import { defaultStaffPinKey, generateStaffPin, isStaffPin, type StaffPinKey } from "@/lib/staff-pin";
import {
  LIMITS,
  STAFF,
  cleanOptionalText,
  cleanText,
  isIntInRange,
  isJoinCode,
} from "@/lib/store/input";
import {
  canCloseSession,
  canOrder,
  checkCallTransition,
  checkItemTransition,
  checkTabTransition,
  initialItemStatus,
  undeliveredCount,
} from "@/lib/transitions";
import type {
  Actor,
  ItemStatus,
  MenuItem,
  Order,
  OrderItem,
  Role,
  StaffMember,
  TeamMember,
  Tab,
  TabStatus,
  Table,
  TableSession,
  WaiterCall,
} from "@/types/domain";
import type {
  EventType,
  NewEvent,
  OrderLineInput,
  Repository,
  RestaurantSettings,
  Result,
  SessionChanges,
  SessionRecord,
  SessionSnapshot,
  Store,
  StoreError,
} from "@/types/store";

export type EngineOptions = {
  /** Relógio injetável, para os testes. */
  now?: () => Date;
  newId?: () => string;
  /** PIN novo da equipe (injetável nos testes). */
  newPin?: () => string;
  /** Chave guardada no lugar do PIN; precisa ser a mesma do repositório (ver `lib/staff-pin.ts`). */
  pinKey?: StaffPinKey;
};

/** Quantas vezes um comando relê a mesa (ou o cardápio, ou o salão) e tenta de novo quando outra pessoa gravou antes. */
const MAX_ATTEMPTS = 3;

/** Quantas mesas `streamSessions` carrega por vez. */
export const SESSIONS_PER_BATCH = 100;

/** Quantos PINs sortear antes de desistir quando o sorteado já é de outra pessoa. */
const PIN_DRAWS = 8;

const ok = <T>(value: T): Result<T> => ({ ok: true, value: structuredClone(value) });
const fail = <T>(error: StoreError): Result<T> => ({ ok: false, error });
const cleanSeq = (seq: number) => Math.max(0, Number.isFinite(seq) ? seq : 0);
const can = (actor: Actor, allowed: readonly Role[]) => allowed.includes(roleOf(actor));

/**
 * Horários do item no estado novo. "Não estava pronto" (pronto → em preparo) continua o mesmo
 * preparo: vale o começo de antes, e o horário de pronto sai até ficar pronto de verdade. Contar de
 * novo dali fazia um preparo de 20 minutos entrar na previsão como 1.
 *
 * Devolver ao balcão (retirado → pronto) também não é um preparo novo: o prato está pronto desde
 * antes. Regravar o horário somava ao preparo o tempo com o garçom, e zerava a espera no balcão.
 *
 * Voltar para a fila (em preparo → enviado) devolve o item ao lugar dele: a mesa espera desde o
 * envio. Regravar o horário mandava para o fim da fila quem estava na frente. O preparo recomeça.
 */
const nextTimeline = (item: OrderItem, to: ItemStatus, at: string): OrderItem["timeline"] => {
  if (item.status === "ready" && to === "preparing") {
    const timeline = { ...item.timeline, preparing: item.timeline.preparing ?? at };
    delete timeline.ready;
    return timeline;
  }
  if (item.status === "picked_up" && to === "ready") {
    const timeline = { ...item.timeline, ready: item.timeline.ready ?? at };
    delete timeline.picked_up;
    return timeline;
  }
  if (item.status === "preparing" && to === "sent") {
    const timeline = { ...item.timeline, sent: item.timeline.sent ?? at };
    delete timeline.preparing;
    return timeline;
  }
  return { ...item.timeline, [to]: at };
};

/** Os itens gravados são os mesmos que o celular mandou, na mesma ordem. */
const sameLines = (items: OrderItem[], lines: OrderLineInput[]) =>
  items.length === lines.length &&
  items.every(({ menuItemId, quantity, note }, index) => {
    const line = lines[index];
    return menuItemId === line.menuItemId && quantity === line.quantity && note === cleanOptionalText(line.note, LIMITS.note);
  });

/**
 * Id da comanda a partir do id do envio: o reenvio cai na mesma linha, sem coluna nova. É um hash com a
 * mesa, e não o próprio `requestId`, para ninguém escolher o id de uma comanda que já existe; e o
 * `requestId` nunca sai do celular que o sorteou, então ninguém chega à comanda de outra pessoa com ele.
 */
const tabIdFor = (sessionId: string, requestId: string) =>
  createHash("sha256").update(`tab:${sessionId}:${requestId}`).digest("hex").slice(0, 32);

/** Resultado de um comando sobre a mesa: o que devolver e, se deu certo, o que gravar. */
type Outcome<T> =
  | { result: Result<T> }
  | { result: Result<T>; changes: SessionChanges; event: NewEvent | null };

/**
 * As regras do store, iguais para qualquer repositório. Cada comando lê a mesa inteira,
 * decide com as funções puras de `lib/` e grava só o que mudou, com controle de versão:
 * se outra pessoa gravou a mesma mesa no meio do caminho, lê de novo e repete.
 */
export const createStore = (
  repo: Repository,
  {
    now = () => new Date(),
    newId = () => crypto.randomUUID(),
    newPin = () => generateStaffPin(),
    pinKey = defaultStaffPinKey(),
  }: EngineOptions = {},
): Store => {
  const iso = () => now().toISOString();
  const event = (type: EventType, actor: Actor, entityId: string, sessionId?: string): NewEvent => {
    const actorStaffId = staffIdOf(actor);
    return {
      type,
      at: iso(),
      actor: roleOf(actor),
      ...(actorStaffId !== undefined && { actorStaffId }),
      entityId,
      ...(sessionId !== undefined && { sessionId }),
    };
  };

  const snapshot = (record: SessionRecord, tables: Table[]): SessionSnapshot => {
    const table = tables.find((entry) => entry.id === record.session.tableId);
    if (!table) throw new Error(`mesa ${record.session.tableId} não existe`);
    const { session, tabs, orders, items, calls } = record;
    return { session, table, tabs, orders, items, calls };
  };

  /** Lê a mesa, aplica `decide` e grava; repete se outra gravação chegou antes. */
  const mutate = async <T>(
    sessionId: string | null,
    decide: (record: SessionRecord) => Outcome<T>,
  ): Promise<Result<T>> => {
    if (!sessionId) return fail("not_found");
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
      const record = await repo.loadSession(sessionId);
      if (!record) return fail("not_found");
      const outcome = decide(record);
      if (!("changes" in outcome)) return outcome.result;
      if (await repo.saveSession(sessionId, record.version, outcome.changes, outcome.event)) return outcome.result;
    }
    return fail("conflict");
  };

  const requireOpen = (record: SessionRecord) => record.session.status === "open";

  return {
    getRestaurant: () => repo.getRestaurant(),

    async updateRestaurant(settings, actor) {
      if (roleOf(actor) !== "manager") return fail("forbidden");
      const { serviceFeePercent, couvertCents, requireFirstOrderApproval } = settings;
      const name = settings.name === undefined ? undefined : cleanText(settings.name, LIMITS.restaurantName);
      if (settings.name !== undefined && (!name || name.length < 2)) return fail("invalid_input");
      if (serviceFeePercent !== undefined && !isIntInRange(serviceFeePercent, 0, LIMITS.serviceFeePercent))
        return fail("invalid_input");
      if (couvertCents !== undefined && !isIntInRange(couvertCents, 0, LIMITS.couvertCents))
        return fail("invalid_input");
      if (requireFirstOrderApproval !== undefined && typeof requireFirstOrderApproval !== "boolean")
        return fail("invalid_input");
      const changes: RestaurantSettings = {
        ...(name && { name }),
        ...(serviceFeePercent !== undefined && { serviceFeePercent }),
        ...(couvertCents !== undefined && { couvertCents }),
        ...(requireFirstOrderApproval !== undefined && { requireFirstOrderApproval }),
      };
      const current = await repo.getRestaurant();
      if (Object.keys(changes).length === 0) return ok(current);
      return ok(await repo.saveRestaurant(changes, event("restaurant_updated", actor, current.id)));
    },

    listTables: async () => activeTables(await repo.listTables()),
    listMapSpots: () => repo.listMapSpots(),
    getMenu: () => repo.getMenu(),
    hasMenuChanged: async (afterSeq) => (await repo.setupSeq("menu", cleanSeq(afterSeq))) > 0,

    async setItemAvailability(menuItemId, available, actor) {
      if (!can(actor, ["kitchen", "manager"])) return fail("forbidden");
      const menuItem = (await repo.getMenu()).items.find((item) => item.id === menuItemId);
      if (!menuItem) return fail("not_found");
      if (typeof available !== "boolean") return fail("invalid_input");
      const saved = await repo.saveItemAvailability(menuItemId, available, event("item_availability_changed", actor, menuItemId));
      return saved ? ok<MenuItem>({ ...menuItem, available }) : fail("not_found");
    },

    async editFloor(change, actor) {
      if (roleOf(actor) !== "manager") return fail("forbidden");
      const restaurant = await repo.getRestaurant();
      for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
        const seq = await repo.setupSeq("floor");
        const [tables, mapSpots, open] = await Promise.all([repo.listTables(), repo.listMapSpots(), repo.listSessions({})]);
        const openTableIds = new Set(open.map((record) => record.session.tableId));
        const applied = applyFloorChange({ tables, mapSpots }, change, { restaurantId: restaurant.id, newId, openTableIds });
        if (!applied.ok) return applied;
        const { floor, entityId } = applied.value;
        if (await repo.saveFloor(floor, event("floor_updated", actor, entityId), seq))
          return ok({ tables: activeTables(floor.tables), mapSpots: floor.mapSpots });
      }
      return fail("conflict");
    },

    async editMenu(change, actor) {
      if (roleOf(actor) !== "manager") return fail("forbidden");
      const restaurant = await repo.getRestaurant();
      for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
        const seq = await repo.setupSeq("menu");
        const applied = applyMenuChange(await repo.getMenu(), change, { restaurantId: restaurant.id, newId });
        if (!applied.ok) return applied;
        const { menu, entityId } = applied.value;
        if (await repo.saveMenu(menu, event("menu_updated", actor, entityId), seq)) return ok(menu);
      }
      return fail("conflict");
    },

    async openSession(tableId, joinCode, actor) {
      if (!can(actor, STAFF)) return fail("forbidden");
      if (!activeTables(await repo.listTables()).some((table) => table.id === tableId)) return fail("not_found");
      if (!isJoinCode(joinCode)) return fail("invalid_input");
      const restaurant = await repo.getRestaurant();
      const session: TableSession = {
        id: newId(),
        restaurantId: restaurant.id,
        tableId,
        status: "open",
        openedAt: iso(),
      };
      const created = await repo.insertSession(
        { session, secret: { joinCode }, tabs: [], orders: [], items: [], calls: [] },
        event("session_opened", actor, session.id, session.id),
      );
      return created === "created" ? ok(session) : fail(created);
    },

    async getJoinCode(sessionId, actor) {
      if (!can(actor, STAFF)) return fail("forbidden");
      const record = await repo.loadSession(sessionId);
      return record && requireOpen(record) ? ok(record.secret.joinCode) : fail("not_found");
    },

    async listJoinCodes(actor) {
      if (!can(actor, STAFF)) return fail("forbidden");
      const codes = await repo.listOpenJoinCodes();
      return ok(Object.fromEntries(codes.map(({ sessionId, joinCode }) => [sessionId, joinCode])));
    },

    // Sem trava da mesa: uma trava por mesa recusava também quem sabe o código, e qualquer um
    // travava a mesa dos outros com 5 erros. Os erros contam por endereço (lib/rate-limit.ts).
    async verifyJoinCode(sessionId, code) {
      const record = await repo.loadSession(sessionId);
      if (!record) return fail("not_found");
      if (!requireOpen(record)) return fail("session_closed");
      return code === record.secret.joinCode ? ok(true as const) : fail("wrong_code");
    },

    async getOpenSessionByTable(tableId) {
      const id = await repo.findSessionId({ openAtTable: tableId });
      const record = id ? await repo.loadSession(id) : null;
      return record ? structuredClone(record.session) : null;
    },

    async getSessionSnapshot(sessionId) {
      const record = await repo.loadSession(sessionId);
      return record ? ok(snapshot(record, await repo.listTables())) : fail("not_found");
    },

    async listOpenSessions() {
      const [records, tables] = await Promise.all([repo.listSessions({}), repo.listTables()]);
      return structuredClone(records.filter(requireOpen).map((record) => snapshot(record, tables)));
    },

    async listSessionsSince(since, actor, until) {
      if (roleOf(actor) !== "manager") return fail("forbidden");
      if (Number.isNaN(Date.parse(since)) || (until !== undefined && Number.isNaN(Date.parse(until)))) {
        return fail("invalid_input");
      }
      const [records, tables] = await Promise.all([repo.listSessions({ since, until: until && new Date(until).toISOString() }), repo.listTables()]);
      return ok(records.map((record) => snapshot(record, tables)));
    },

    streamSessions({ since, until }, actor) {
      if (roleOf(actor) !== "manager") return fail("forbidden");
      if (Number.isNaN(Date.parse(since)) || (until !== undefined && Number.isNaN(Date.parse(until)))) {
        return fail("invalid_input");
      }
      const period = { since: new Date(since).toISOString(), until: until && new Date(until).toISOString() };
      const batches = async function* () {
        // os ids antes das mesas do salão: uma mesa criada no meio já aparece na segunda leitura
        const ids = await repo.listSessionIds(period);
        const tables = await repo.listTables();
        for (let start = 0; start < ids.length; start += SESSIONS_PER_BATCH) {
          const records = await repo.loadSessions(ids.slice(start, start + SESSIONS_PER_BATCH));
          yield structuredClone(records.map((record) => snapshot(record, tables)));
        }
      };
      return { ok: true, value: batches() };
    },

    getPrepStats: () => repo.prepStats({ ...prepWindow(now().getTime()), timeZone: KITCHEN_TIME_ZONE }),

    async closeSession(sessionId, actor, confirmUndelivered = false) {
      if (!can(actor, STAFF)) return fail("forbidden");
      return mutate(sessionId, (record) => {
        if (!requireOpen(record)) return { result: fail("session_closed") };
        if (!canCloseSession(record.tabs)) return { result: fail("cannot_close") };
        if (!confirmUndelivered && undeliveredCount(record.items) > 0) return { result: fail("items_undelivered") };
        const closed: TableSession = { ...record.session, status: "closed", closedAt: iso() };
        return { result: ok(closed), changes: { session: closed }, event: event("session_closed", actor, sessionId, sessionId) };
      });
    },

    async createTab(input, actor) {
      if (!can(actor, ["customer", ...STAFF])) return fail("forbidden");
      const restaurant = await repo.getRestaurant();
      return mutate(input.sessionId, (record) => {
        if (!requireOpen(record)) return { result: fail("session_closed") };
        const customerName = cleanText(input.customerName, LIMITS.customerName);
        if (!customerName || !isIntInRange(input.peopleCount, 1, LIMITS.peopleCount)) return { result: fail("invalid_input") };
        // Antes dos limites: o reenvio de uma comanda que já entrou não abre outra.
        const id = input.requestId ? tabIdFor(record.session.id, input.requestId) : newId();
        const sent = record.tabs.find((tab) => tab.id === id);
        if (sent) {
          const same = sent.customerName === customerName && sent.peopleCount === input.peopleCount;
          if (same || sent.status !== "open" || record.orders.some((order) => order.tabId === id)) return { result: ok(sent) };
          const fixed: Tab = { ...sent, customerName, peopleCount: input.peopleCount };
          return { result: ok(fixed), changes: { tabs: [fixed] }, event: event("tab_status_changed", actor, id, record.session.id) };
        }
        const openTabs = record.tabs.filter((tab) => tab.status === "open" || tab.status === "bill_requested");
        // O cliente para no limite dos celulares; a equipe tem um teto maior (ver LIMITS).
        if (can(actor, STAFF)) {
          if (openTabs.length >= LIMITS.openTabsPerSessionStaff) return { result: fail("table_full") };
        } else if (openTabs.length >= LIMITS.openTabsPerSession) return { result: fail("too_many_tabs") };
        const tab: Tab = {
          id,
          sessionId: record.session.id,
          customerName,
          peopleCount: input.peopleCount,
          status: "open",
          // Comanda aberta pela equipe já nasce confirmada.
          approved: !restaurant.requireFirstOrderApproval || can(actor, STAFF),
          createdAt: iso(),
        };
        return { result: ok(tab), changes: { tabs: [tab] }, event: event("tab_created", actor, tab.id, record.session.id) };
      });
    },

    async approveTab(tabId, actor) {
      if (!can(actor, STAFF)) return fail("forbidden");
      return mutate(await repo.findSessionId({ tabId }), (record) => {
        const tab = record.tabs.find((entry) => entry.id === tabId);
        if (!tab) return { result: fail("not_found") };
        if (!requireOpen(record)) return { result: fail("session_closed") };
        const approved: Tab = { ...tab, approved: true };
        const at = iso();
        const tabOrderIds = new Set(record.orders.filter((order) => order.tabId === tabId).map((order) => order.id));
        const released: OrderItem[] = record.items
          .filter((item) => tabOrderIds.has(item.orderId) && item.status === "awaiting_approval")
          .map((item) => ({ ...item, status: "sent", updatedAt: at, timeline: { ...item.timeline, sent: at } }));
        return {
          result: ok(approved),
          changes: { tabs: [approved], items: released },
          event: event("tab_approved", actor, tabId, record.session.id),
        };
      });
    },

    async setTabStatus(tabId, to, actor, expectedTotalCents) {
      const restaurant = await repo.getRestaurant();
      return mutate(await repo.findSessionId({ tabId }), (record) => {
        const tab = record.tabs.find((entry) => entry.id === tabId);
        if (!tab) return { result: fail("not_found") };
        if (!requireOpen(record)) return { result: fail("session_closed") };
        const check = checkTabTransition(tab.status, to, roleOf(actor));
        if (!check.ok) return { result: fail(check.error) };
        // Cancelar mexe também nos itens: só por `cancelTab`.
        if ((to as TabStatus) === "canceled") return { result: fail("invalid_input") };
        const updated: Tab = { ...tab, status: to };
        delete updated.paidBill;
        if (to === "paid") {
          updated.paidBill = payBill(tab, record.items, restaurant, iso());
          if (expectedTotalCents !== undefined && expectedTotalCents !== updated.paidBill.totalCents) {
            return { result: fail("bill_changed") };
          }
        }
        const type = tab.status === "paid" ? "tab_payment_undone" : "tab_status_changed";
        return { result: ok(updated), changes: { tabs: [updated] }, event: event(type, actor, tabId, record.session.id) };
      });
    },

    async setServiceFeeWaived(tabId, waived, actor) {
      if (!can(actor, STAFF)) return fail("forbidden");
      if (typeof waived !== "boolean") return fail("invalid_input");
      return mutate(await repo.findSessionId({ tabId }), (record) => {
        const tab = record.tabs.find((entry) => entry.id === tabId);
        if (!tab) return { result: fail("not_found") };
        if (!requireOpen(record)) return { result: fail("session_closed") };
        if (tab.status !== "open" && tab.status !== "bill_requested") return { result: fail("invalid_transition") };
        // Dois toques, ou duas pessoas da equipe: vale o primeiro.
        if (Boolean(tab.serviceFeeWaived) === waived) return { result: ok(tab) };
        const updated: Tab = { ...tab };
        if (waived) updated.serviceFeeWaived = true;
        else delete updated.serviceFeeWaived;
        const type = waived ? "tab_service_fee_waived" : "tab_service_fee_restored";
        return { result: ok(updated), changes: { tabs: [updated] }, event: event(type, actor, tabId, record.session.id) };
      });
    },

    async setPeopleCount(tabId, peopleCount, actor) {
      if (!can(actor, STAFF)) return fail("forbidden");
      if (!isIntInRange(peopleCount, 1, LIMITS.peopleCount)) return fail("invalid_input");
      return mutate(await repo.findSessionId({ tabId }), (record) => {
        const tab = record.tabs.find((entry) => entry.id === tabId);
        if (!tab) return { result: fail("not_found") };
        if (!requireOpen(record)) return { result: fail("session_closed") };
        if (tab.status !== "open" && tab.status !== "bill_requested") return { result: fail("invalid_transition") };
        if (tab.peopleCount === peopleCount) return { result: ok(tab) };
        const updated: Tab = { ...tab, peopleCount };
        return { result: ok(updated), changes: { tabs: [updated] }, event: event("tab_people_changed", actor, tabId, record.session.id) };
      });
    },

    async refuseOrder(tabId, reason, actor) {
      if (!can(actor, STAFF)) return fail("forbidden");
      if (!REFUSAL_REASONS.includes(reason)) return fail("invalid_input");
      return mutate(await repo.findSessionId({ tabId }), (record) => {
        const tab = record.tabs.find((entry) => entry.id === tabId);
        if (!tab) return { result: fail("not_found") };
        if (!requireOpen(record)) return { result: fail("session_closed") };
        const waiting = itemsOrderedBy(record, tabId).filter((item) => item.status === "awaiting_approval");
        // Outra pessoa da equipe já confirmou ou recusou.
        if (waiting.length === 0) return { result: fail("invalid_transition") };
        if (waiting.some((item) => isPartlyPaid(item, record.tabs))) return { result: fail("cancel_paid") };
        const at = iso();
        return {
          result: ok(tab),
          changes: { items: waiting.map((item) => cancelItem(item, roleOf(actor), reason, at)) },
          event: event("order_refused", actor, tabId, record.session.id),
        };
      });
    },

    async cancelTab(tabId, reason, actor) {
      return mutate(await repo.findSessionId({ tabId }), (record) => {
        const tab = record.tabs.find((entry) => entry.id === tabId);
        if (!tab) return { result: fail("not_found") };
        if (!requireOpen(record)) return { result: fail("session_closed") };
        const check = checkTabCancel(record, tab, roleOf(actor));
        if (check !== "ok") return { result: fail(check) };
        const items = itemsOrderedBy(record, tabId).filter((item) => item.status !== "canceled");
        if (items.length > 0 && !isReasonAllowed(reason, roleOf(actor))) return { result: fail("invalid_input") };
        const at = iso();
        const updated: Tab = { ...tab, status: "canceled" };
        return {
          result: ok(updated),
          changes: { tabs: [updated], items: items.map((item) => cancelItem(item, roleOf(actor), reason, at)) },
          event: event("tab_status_changed", actor, tabId, record.session.id),
        };
      });
    },

    async placeOrder(input, actor) {
      if (!can(actor, ["customer", ...STAFF])) return fail("forbidden");
      const [restaurant, menu] = await Promise.all([repo.getRestaurant(), repo.getMenu()]);
      const menuItems = new Map(menu.items.map((item) => [item.id, item]));

      return mutate(await repo.findSessionId({ tabId: input.tabId }), (record) => {
        const tab = record.tabs.find((entry) => entry.id === input.tabId);
        if (!tab) return { result: fail("not_found") };
        if (!requireOpen(record)) return { result: fail("session_closed") };
        // Antes das outras regras: o reenvio de um pedido que já entrou não depende do limite, do
        // cardápio nem da comanda de agora. Dois envios ao mesmo tempo caem na versão da mesa.
        const sent = input.requestId && record.orders.find((order) => order.requestId === input.requestId);
        if (sent) {
          const items = record.items.filter((item) => item.orderId === sent.id);
          if (sent.tabId !== tab.id || !sameLines(items, input.lines)) return { result: fail("order_already_sent") };
          return { result: ok({ order: sent, items, repeated: true as const }) };
        }
        if (!canOrder(tab)) return { result: fail("tab_closed") };
        if (roleOf(actor) === "customer") {
          const windowStart = now().getTime() - LIMITS.orderWindowMinutes * 60_000;
          const recent = record.orders.filter((order) => order.tabId === tab.id && Date.parse(order.createdAt) > windowStart);
          if (recent.length >= LIMITS.ordersPerTabWindow) return { result: fail("too_many_recent_orders") };
        }
        if (!Array.isArray(input.lines) || input.lines.length < 1 || input.lines.length > LIMITS.linesPerOrder)
          return { result: fail("invalid_input") };

        const lines: { menuItem: MenuItem; quantity: number; note?: string }[] = [];
        for (const line of input.lines) {
          const menuItem = menuItems.get(line.menuItemId);
          if (!menuItem) return { result: fail("not_found") };
          if (!menuItem.available) return { result: fail("item_unavailable") };
          const note = cleanOptionalText(line.note, LIMITS.note);
          if (!isIntInRange(line.quantity, 1, LIMITS.quantity) || note === null) return { result: fail("invalid_input") };
          lines.push({ menuItem, quantity: line.quantity, note });
        }

        const at = iso();
        const order: Order = {
          id: newId(),
          sessionId: record.session.id,
          tabId: tab.id,
          createdAt: at,
          ...(input.requestId && { requestId: input.requestId }),
        };
        // Pedido lançado pela equipe não precisa da própria confirmação.
        const status = can(actor, STAFF) ? "sent" : initialItemStatus(restaurant, tab);
        const created: OrderItem[] = lines.map(({ menuItem, quantity, note }) => ({
          id: newId(),
          orderId: order.id,
          menuItemId: menuItem.id,
          nameSnapshot: menuItem.name,
          unitPriceCents: menuItem.priceCents,
          quantity,
          ...(note !== undefined && { note }),
          station: menuItem.station,
          status,
          shares: [{ tabId: tab.id, parts: 1 }],
          updatedAt: at,
          timeline: { [status]: at },
        }));
        return {
          result: ok({ order, items: created }),
          changes: { orders: [order], items: created },
          event: event("order_placed", actor, order.id, record.session.id),
        };
      });
    },

    async setItemStatus(itemId, to, actor, reason) {
      return mutate(await repo.findSessionId({ itemId }), (record) => {
        const item = record.items.find((entry) => entry.id === itemId);
        if (!item) return { result: fail("not_found") };
        if (!requireOpen(record)) return { result: fail("session_closed") };
        const at = iso();
        let updated: OrderItem;
        if (to === "canceled") {
          const check = checkItemCancel(item, record.tabs, roleOf(actor));
          if (check !== "ok") return { result: fail(check) };
          if (!isReasonAllowed(reason, roleOf(actor))) return { result: fail("invalid_input") };
          updated = cancelItem(item, roleOf(actor), reason, at);
        } else {
          const check = checkItemTransition(item.status, to, roleOf(actor));
          if (!check.ok) return { result: fail(check.error) };
          updated = { ...item, status: to, updatedAt: at, timeline: nextTimeline(item, to, at) };
        }
        return { result: ok(updated), changes: { items: [updated] }, event: event("item_status_changed", actor, itemId, record.session.id) };
      });
    },

    async markTableTold(itemId, actor) {
      if (!can(actor, STAFF)) return fail("forbidden");
      return mutate(await repo.findSessionId({ itemId }), (record) => {
        const item = record.items.find((entry) => entry.id === itemId);
        if (!item) return { result: fail("not_found") };
        if (!requireOpen(record)) return { result: fail("session_closed") };
        if (item.cancellation?.by !== "kitchen") return { result: fail("invalid_transition") };
        // Dois garçons tocaram em "Avisei": vale o primeiro.
        if (!needsTelling(item)) return { result: ok(item) };
        const at = iso();
        const updated: OrderItem = { ...item, updatedAt: at, cancellation: { ...item.cancellation, toldAt: at } };
        return { result: ok(updated), changes: { items: [updated] }, event: event("item_status_changed", actor, itemId, record.session.id) };
      });
    },

    async setItemShares(itemId, shares, actor) {
      if (!can(actor, ["customer", ...STAFF])) return fail("forbidden");
      return mutate(await repo.findSessionId({ itemId }), (record) => {
        const item = record.items.find((entry) => entry.id === itemId);
        if (!item) return { result: fail("not_found") };
        if (!requireOpen(record)) return { result: fail("session_closed") };
        if (item.status === "canceled") return { result: fail("invalid_transition") };
        // Refazer a divisão mudaria o valor de uma conta que já foi paga.
        if (isPartlyPaid(item, record.tabs)) return { result: fail("split_paid") };
        const openTabIds = record.tabs
          .filter((tab) => tab.status === "open" || tab.status === "bill_requested")
          .map((tab) => tab.id);
        const error = validateShares(shares, openTabIds);
        if (error) return { result: fail(error) };
        // O cliente só divide o que pediu sem sair da conta: tirar a própria comanda jogaria o
        // item inteiro na de outra pessoa, que não consegue desfazer. Só a equipe faz isso.
        const ownerTabId = record.orders.find((order) => order.id === item.orderId)?.tabId;
        if (roleOf(actor) === "customer" && !shares.some((share) => share.tabId === ownerTabId)) {
          return { result: fail("owner_required") };
        }
        const updated: OrderItem = {
          ...item,
          shares: shares.map(({ tabId, parts }) => ({ tabId, parts })),
          updatedAt: iso(),
        };
        return { result: ok(updated), changes: { items: [updated] }, event: event("item_shares_changed", actor, itemId, record.session.id) };
      });
    },

    async createCall(input, actor) {
      if (!can(actor, ["customer", ...STAFF])) return fail("forbidden");
      return mutate(input.sessionId, (record) => {
        if (!requireOpen(record)) return { result: fail("session_closed") };
        if (input.tabId !== undefined && !record.tabs.some((tab) => tab.id === input.tabId)) return { result: fail("not_found") };
        if (!["question", "bill", "other"].includes(input.reason)) return { result: fail("invalid_input") };
        const message = cleanOptionalText(input.message, LIMITS.callMessage);
        if (message === null) return { result: fail("invalid_input") };
        // Chamados da mesma comanda (ou da mesa, sem comanda): cada um avisa o celular da equipe.
        const sameTab = record.calls.filter((call) => call.tabId === input.tabId);
        if (sameTab.filter((call) => call.status !== "resolved").length >= LIMITS.openCallsPerTab)
          return { result: fail("too_many_calls") };
        const last = Math.max(...sameTab.map((call) => Date.parse(call.createdAt)));
        if (now().getTime() - last < LIMITS.callIntervalSeconds * 1000) return { result: fail("call_too_soon") };
        // Tetos por janela: contam também os chamados já resolvidos, então encerrar o próprio chamado
        // e abrir outro não burla o limite.
        const windowStart = now().getTime() - LIMITS.callWindowMinutes * 60_000;
        const recent = (calls: WaiterCall[]) => calls.filter((call) => Date.parse(call.createdAt) > windowStart).length;
        if (recent(sameTab) >= LIMITS.callsPerTabWindow) return { result: fail("too_many_recent_calls") };
        if (recent(record.calls) >= LIMITS.callsPerSessionWindow) return { result: fail("table_calls_limit") };
        const call: WaiterCall = {
          id: newId(),
          sessionId: record.session.id,
          ...(input.tabId !== undefined && { tabId: input.tabId }),
          reason: input.reason,
          ...(message !== undefined && { message }),
          status: "open",
          createdAt: iso(),
        };
        return { result: ok(call), changes: { calls: [call] }, event: event("call_created", actor, call.id, record.session.id) };
      });
    },

    async setCallStatus(callId, to, actor) {
      return mutate(await repo.findSessionId({ callId }), (record) => {
        const call = record.calls.find((entry) => entry.id === callId);
        if (!call) return { result: fail("not_found") };
        const check = checkCallTransition(call.status, to, roleOf(actor));
        if (!check.ok) return { result: fail(check.error) };
        const updated: WaiterCall = { ...call, status: to };
        return { result: ok(updated), changes: { calls: [updated] }, event: event("call_status_changed", actor, callId, record.session.id) };
      });
    },

    async listStaff(actor) {
      if (roleOf(actor) !== "manager") return fail("forbidden");
      const [members, guards] = await Promise.all([repo.listStaff(), repo.listStaffPinGuards()]);
      return ok(
        members.map(
          (member): TeamMember => ({
            ...member,
            failedPinAttempts: guards.find((entry) => entry.staffId === member.id)?.failedAttempts ?? 0,
          }),
        ),
      );
    },

    async createStaff(input, actor) {
      if (roleOf(actor) !== "manager") return fail("forbidden");
      const name = cleanText(input.name, LIMITS.customerName);
      if (!name || !isStaffRole(input.role)) return fail("invalid_input");
      if ((await repo.listStaff()).length >= LIMITS.staffMembers) return fail("team_full");
      const restaurant = await repo.getRestaurant();
      const member: StaffMember = {
        id: newId(),
        restaurantId: restaurant.id,
        name,
        role: input.role,
        active: true,
        system: false,
        pinVersion: 0,
        createdAt: iso(),
      };
      // O PIN sorteado pode já ser de outra pessoa do restaurante: sorteia de novo.
      for (let draw = 0; draw < PIN_DRAWS; draw += 1) {
        const pin = newPin();
        if (await repo.insertStaff(member, pinKey(restaurant.id, pin), event("staff_created", actor, member.id))) {
          return ok({ member, pin });
        }
      }
      return fail("conflict");
    },

    async resetStaffPin(staffId, actor) {
      if (roleOf(actor) !== "manager") return fail("forbidden");
      const member = (await repo.listStaff()).find((entry) => entry.id === staffId);
      if (!member) return fail("not_found");
      if (member.system) return fail("forbidden");
      for (let draw = 0; draw < PIN_DRAWS; draw += 1) {
        const pin = newPin();
        // Com a chave nova, o repositório também sobe a versão do PIN (derruba as sessões abertas).
        if (await repo.updateStaff(member.id, { pinKey: pinKey(member.restaurantId, pin) }, event("staff_updated", actor, member.id))) {
          return ok({ member: (await repo.findStaffById(member.id)) ?? member, pin });
        }
      }
      return fail("conflict");
    },

    async endOwnSeats(actor) {
      const staffId = staffIdOf(actor);
      const member = staffId ? await repo.findStaffById(staffId) : null;
      if (!member) return fail("not_found");
      await repo.bumpStaffVersion(member.id, event("staff_updated", actor, member.id));
      return ok({ ...member, pinVersion: member.pinVersion + 1 });
    },

    async unlockStaff(staffId, actor) {
      if (roleOf(actor) !== "manager") return fail("forbidden");
      const member = await repo.findStaffById(staffId);
      if (!member) return fail("not_found");
      await repo.resetStaffPinAttempts(member.id);
      return ok(member);
    },

    async setStaffActive(staffId, active, actor) {
      if (roleOf(actor) !== "manager") return fail("forbidden");
      if (typeof active !== "boolean") return fail("invalid_input");
      const member = (await repo.listStaff()).find((entry) => entry.id === staffId);
      if (!member) return fail("not_found");
      // Pessoas fixas do sistema (as do restaurante de exemplo) não podem ser desativadas.
      if (member.system) return fail("forbidden");
      // Quem está usando a tela não desativa a si mesmo (ficaria sem acesso no meio do trabalho).
      if (!active && staffIdOf(actor) === staffId) return fail("forbidden");
      await repo.updateStaff(member.id, { active }, event("staff_updated", actor, member.id));
      return ok((await repo.findStaffById(member.id)) ?? { ...member, active });
    },

    async removeStaff(staffId, actor) {
      if (roleOf(actor) !== "manager") return fail("forbidden");
      const member = await repo.findStaffById(staffId);
      if (!member) return fail("not_found");
      // Pessoas fixas do sistema não saem; quem está ativo é desativado antes (dois passos, sem susto).
      if (member.system || member.active || staffIdOf(actor) === staffId) return fail("forbidden");
      await repo.deleteStaff(member.id, event("staff_updated", actor, member.id));
      return ok({ id: member.id });
    },

    getStaffMember: (staffId) => repo.findStaffById(staffId),

    async verifyStaffPin(staffId, pin) {
      if (typeof staffId !== "string" || !isStaffPin(pin)) return fail("wrong_pin");
      // Pessoa que não existe (ou foi desativada) responde como PIN errado, sem dizer qual dos dois.
      const member = await repo.findStaffById(staffId);
      if (!member?.active) return fail("wrong_pin");
      // O PIN é único no restaurante: a chave dele leva a uma pessoa só, que precisa ser a escolhida.
      // O erro só é anotado para o gerente: a trava é por endereço e pessoa, na API.
      const owner = await repo.findStaffByPinKey(pinKey(member.restaurantId, pin));
      if (owner?.id !== member.id) {
        await repo.recordStaffPinFailure(member.id);
        return fail("wrong_pin");
      }
      await repo.resetStaffPinAttempts(member.id);
      return ok(member);
    },

    async listStaffForLogin() {
      return (await repo.listStaff())
        .filter((member) => member.active)
        .map(({ id, name, role }) => ({ id, name, role }));
    },

    async getEvents(afterSeq, sessionId) {
      return structuredClone(await repo.getEvents(cleanSeq(afterSeq), sessionId));
    },

    getFeed: (afterSeq, sessionId) => repo.getFeed(cleanSeq(afterSeq), sessionId),
  };
};
