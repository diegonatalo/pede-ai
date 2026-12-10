import { roleOf, staffIdOf } from "@/lib/actor";
import { isStaffRole } from "@/lib/api/identity";
import { validateShares } from "@/lib/billing";
import { activeTables, applyFloorChange } from "@/lib/floor-editor";
import { applyMenuChange } from "@/lib/menu-editor";
import {
  STAFF_PIN_POLICY,
  defaultStaffPinKey,
  generateStaffPin,
  isStaffPin,
  staffPinLockMs,
  type StaffPinKey,
} from "@/lib/staff-pin";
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
} from "@/lib/transitions";
import type {
  Actor,
  MenuItem,
  Order,
  OrderItem,
  Role,
  StaffMember,
  TeamMember,
  Tab,
  Table,
  TableSession,
  WaiterCall,
} from "@/types/domain";
import type {
  EventType,
  NewEvent,
  Repository,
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

/** Quantas vezes um comando relê a mesa e tenta de novo quando outra pessoa gravou antes. */
const MAX_ATTEMPTS = 3;

/** Quantos PINs sortear antes de desistir quando o sorteado já é de outra pessoa. */
const PIN_DRAWS = 8;

const ok = <T>(value: T): Result<T> => ({ ok: true, value: structuredClone(value) });
const fail = <T>(error: StoreError): Result<T> => ({ ok: false, error });
const can = (actor: Actor, allowed: readonly Role[]) => allowed.includes(roleOf(actor));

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

  /** Erros seguidos e bloqueio do PIN de uma pessoa (sem erros, `undefined`). */
  const staffPinGuardOf = async (staffId: string) =>
    (await repo.listStaffPinGuards()).find((guard) => guard.staffId === staffId);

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
      const current = await repo.getRestaurant();
      const restaurant = {
        ...current,
        ...(name && { name }),
        ...(serviceFeePercent !== undefined && { serviceFeePercent }),
        ...(couvertCents !== undefined && { couvertCents }),
        ...(requireFirstOrderApproval !== undefined && { requireFirstOrderApproval }),
      };
      await repo.saveRestaurant(restaurant, event("restaurant_updated", actor, restaurant.id));
      return ok(restaurant);
    },

    listTables: async () => activeTables(await repo.listTables()),
    listMapSpots: () => repo.listMapSpots(),
    getMenu: () => repo.getMenu(),

    async setItemAvailability(menuItemId, available, actor) {
      if (!can(actor, ["kitchen", "manager"])) return fail("forbidden");
      const menuItem = (await repo.getMenu()).items.find((item) => item.id === menuItemId);
      if (!menuItem) return fail("not_found");
      if (typeof available !== "boolean") return fail("invalid_input");
      const updated: MenuItem = { ...menuItem, available };
      await repo.saveMenuItem(updated, event("item_availability_changed", actor, menuItemId));
      return ok(updated);
    },

    async editFloor(change, actor) {
      if (roleOf(actor) !== "manager") return fail("forbidden");
      const [restaurant, tables, mapSpots, open] = await Promise.all([
        repo.getRestaurant(),
        repo.listTables(),
        repo.listMapSpots(),
        repo.listSessions({}),
      ]);
      const openTableIds = new Set(open.map((record) => record.session.tableId));
      const applied = applyFloorChange({ tables, mapSpots }, change, { restaurantId: restaurant.id, newId, openTableIds });
      if (!applied.ok) return applied;
      const { floor, entityId } = applied.value;
      await repo.saveFloor(floor, event("floor_updated", actor, entityId));
      return ok({ tables: activeTables(floor.tables), mapSpots: floor.mapSpots });
    },

    async editMenu(change, actor) {
      if (roleOf(actor) !== "manager") return fail("forbidden");
      const restaurant = await repo.getRestaurant();
      const applied = applyMenuChange(await repo.getMenu(), change, { restaurantId: restaurant.id, newId });
      if (!applied.ok) return applied;
      await repo.saveMenu(applied.value.menu, event("menu_updated", actor, applied.value.entityId));
      return ok(applied.value.menu);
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
        { session, secret: { joinCode, failedAttempts: 0 }, tabs: [], orders: [], items: [], calls: [] },
        event("session_opened", actor, session.id, session.id),
      );
      return created ? ok(session) : fail("already_open");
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

    verifyJoinCode: (sessionId, code) =>
      mutate(sessionId, (record) => {
        if (!requireOpen(record)) return { result: fail("session_closed") };
        const { secret } = record;
        const time = now().getTime();
        if (secret.lockedUntil !== undefined && secret.lockedUntil > time)
          return { result: { ok: false, error: "locked", retryAt: secret.lockedUntil } };
        if (code === secret.joinCode) {
          // Acerto zera os erros; só grava se havia algo a zerar.
          if (secret.failedAttempts === 0 && secret.lockedUntil === undefined) return { result: ok(true as const) };
          return { result: ok(true as const), changes: { secret: { joinCode: secret.joinCode, failedAttempts: 0 } }, event: null };
        }
        const failedAttempts = secret.failedAttempts + 1;
        if (failedAttempts >= LIMITS.joinAttempts) {
          const lockedUntil = time + LIMITS.joinLockMinutes * 60_000;
          return {
            // o erro que bloqueia já responde com o bloqueio e o tempo dele
            result: { ok: false, error: "locked", retryAt: lockedUntil, wrong: true },
            changes: { secret: { joinCode: secret.joinCode, failedAttempts: 0, lockedUntil } },
            event: null,
          };
        }
        return { result: fail("wrong_code"), changes: { secret: { ...secret, failedAttempts } }, event: null };
      }),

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

    async closeSession(sessionId, actor) {
      if (!can(actor, STAFF)) return fail("forbidden");
      return mutate(sessionId, (record) => {
        if (!requireOpen(record)) return { result: fail("session_closed") };
        if (!canCloseSession(record.tabs)) return { result: fail("cannot_close") };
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
        const openTabs = record.tabs.filter((tab) => tab.status === "open" || tab.status === "bill_requested");
        // O cliente para no limite dos celulares; a equipe tem um teto maior (ver LIMITS).
        if (can(actor, STAFF)) {
          if (openTabs.length >= LIMITS.openTabsPerSessionStaff) return { result: fail("table_full") };
        } else if (openTabs.length >= LIMITS.openTabsPerSession) return { result: fail("too_many_tabs") };
        const tab: Tab = {
          id: newId(),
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

    async setTabStatus(tabId, to, actor) {
      return mutate(await repo.findSessionId({ tabId }), (record) => {
        const tab = record.tabs.find((entry) => entry.id === tabId);
        if (!tab) return { result: fail("not_found") };
        if (!requireOpen(record)) return { result: fail("session_closed") };
        const check = checkTabTransition(tab.status, to, roleOf(actor));
        if (!check.ok) return { result: fail(check.error) };
        const updated: Tab = { ...tab, status: to };
        return { result: ok(updated), changes: { tabs: [updated] }, event: event("tab_status_changed", actor, tabId, record.session.id) };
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
        if (!canOrder(tab)) return { result: fail("tab_closed") };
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
        const order: Order = { id: newId(), sessionId: record.session.id, tabId: tab.id, createdAt: at };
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

    async setItemStatus(itemId, to, actor) {
      return mutate(await repo.findSessionId({ itemId }), (record) => {
        const item = record.items.find((entry) => entry.id === itemId);
        if (!item) return { result: fail("not_found") };
        if (!requireOpen(record)) return { result: fail("session_closed") };
        const check = checkItemTransition(item.status, to, roleOf(actor));
        if (!check.ok) return { result: fail(check.error) };
        const at = iso();
        const updated: OrderItem = { ...item, status: to, updatedAt: at, timeline: { ...item.timeline, [to]: at } };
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
      const nowMs = now().getTime();
      return ok(
        members.map((member): TeamMember => {
          const guard = guards.find((entry) => entry.staffId === member.id);
          return {
            ...member,
            failedPinAttempts: guard?.failedAttempts ?? 0,
            pinLocked: guard?.lockedUntil !== undefined && guard.lockedUntil > nowMs,
          };
        }),
      );
    },

    async createStaff(input, actor) {
      if (roleOf(actor) !== "manager") return fail("forbidden");
      const name = cleanText(input.name, LIMITS.customerName);
      if (!name || !isStaffRole(input.role)) return fail("invalid_input");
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
        if (await repo.updateStaff(member, pinKey(member.restaurantId, pin), event("staff_updated", actor, member.id))) {
          return ok({ member: (await repo.findStaffById(member.id)) ?? member, pin });
        }
      }
      return fail("conflict");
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
      const updated: StaffMember = { ...member, active };
      await repo.updateStaff(updated, null, event("staff_updated", actor, member.id));
      return ok(updated);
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
      // A tentativa é reservada antes de conferir o PIN: com qualquer número de tentativas ao
      // mesmo tempo, passam no máximo STAFF_PIN_POLICY.every até o bloqueio da pessoa.
      if (!(await repo.claimStaffPinAttempt(member.id, now().getTime(), STAFF_PIN_POLICY))) {
        const guard = await staffPinGuardOf(member.id);
        return { ok: false, error: "locked", ...(guard?.lockedUntil !== undefined && { retryAt: guard.lockedUntil }) };
      }
      // O PIN é único no restaurante: a chave dele leva a uma pessoa só, que precisa ser a escolhida.
      const owner = await repo.findStaffByPinKey(pinKey(member.restaurantId, pin));
      if (owner?.id !== member.id) {
        // O erro que completa um bloco já bloqueia (a reserva acima gravou o bloqueio): responde
        // com ele e o tempo, e não "PIN errado". Antes disso, avisa quando o próximo erro bloqueia.
        const guard = await staffPinGuardOf(member.id);
        if (guard?.lockedUntil !== undefined && guard.lockedUntil > now().getTime()) {
          return { ok: false, error: "locked", retryAt: guard.lockedUntil, wrong: true };
        }
        const lockAfterNext = guard !== undefined && staffPinLockMs(guard.failedAttempts + 1) !== null;
        return { ok: false, error: "wrong_pin", ...(lockAfterNext && { lockAfterNext }) };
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
      return structuredClone(await repo.getEvents(Math.max(0, Number.isFinite(afterSeq) ? afterSeq : 0), sessionId));
    },
  };
};
