import { roleOf, staffIdOf } from "@/lib/actor";
import { isRecord, optionalString } from "@/lib/api/body";
import {
  IDENTITY_TTL_MS,
  isStaffRole,
  rolesOf,
  seatKey,
  type StaffActor,
  type StaffIdentity,
  type StaffRole,
} from "@/lib/api/identity";
import { error, fromResult, success, type ApiResult } from "@/lib/api/result";
import { parseFloorChange } from "@/lib/floor-editor";
import { generateJoinCode } from "@/lib/join-code";
import { parseMenuChange } from "@/lib/menu-editor";
import { computeDayReport } from "@/lib/metrics";
import { MAX_PERIOD_DAYS } from "@/lib/periods";
import {
  MAX_STAFF_ID_LENGTH,
  staffPinPersonScope,
  type AddressGuard,
  type FailureGuard,
  type RateLimiter,
} from "@/lib/rate-limit";
import { reportRows } from "@/lib/report-rows";
import { ownerStaffIdFor } from "@/lib/restaurant-template";
import type { CallStatus, ItemStatus, StaffMember, TabStatus } from "@/types/domain";
import type { RestaurantSettings, Store } from "@/types/store";

/** Serviços das telas da equipe. A pessoa já foi conferida contra o cookie (ver `resolveStaffActor`). */

/** O gerente pode usar qualquer tela; as outras pessoas, só a do próprio papel. */
const canUseScreen = (member: StaffMember, screen: StaffRole) => member.role === screen || member.role === "manager";

/** O texto padrão do bloqueio fala com o cliente da mesa; aqui quem lê é a equipe. */
export const STAFF_LOCKED_MESSAGE = "Muitos PINs errados para esta pessoa. Espere alguns minutos e confira o seu PIN com o gerente.";
const staffLocked = () => error("locked", { body: { error: "locked", message: STAFF_LOCKED_MESSAGE } });

/**
 * Quem aparece na tela de entrada de uma tela da equipe: as pessoas ativas que podem usá-la
 * (o gerente entra em todas). Só nome e id, sem papel nem PIN.
 */
export const staffLoginOptions = async (store: Store, role: string | null): Promise<ApiResult> => {
  if (!isStaffRole(role)) return error("invalid_input");
  const members = await store.listStaffForLogin();
  return success({
    members: members
      .filter((member) => member.role === role || member.role === "manager")
      .map(({ id, name }) => ({ id, name })),
  });
};

/**
 * Entra numa tela da equipe com a pessoa escolhida e o PIN dela. O cookie guarda quem entrou
 * em cada tela. Os erros contam por pessoa (ver `verifyStaffPin`); `guard` ainda limita os
 * PINs errados de um mesmo endereço, em todas as pessoas e restaurantes (passou do limite, o PIN
 * certo ainda entra e só o errado responde `locked`; no teto, nem confere), e `personGuard`, os
 * de um mesmo endereço contra cada pessoa (`STAFF_PIN_PERSON_LIMIT`): sem ele, um endereço só
 * mantinha a equipe inteira travada.
 */
export const staffLogin = async (
  store: Store,
  identity: StaffIdentity | null,
  body: unknown,
  now: number,
  restaurantId: string,
  guard?: AddressGuard,
  personGuard?: (staffId: string) => FailureGuard,
): Promise<ApiResult> => {
  if (
    !isRecord(body) ||
    !isStaffRole(body.role) ||
    typeof body.pin !== "string" ||
    typeof body.staffId !== "string" ||
    body.staffId.length > MAX_STAFF_ID_LENGTH
  ) {
    return error("invalid_input");
  }
  const level = guard ? await guard.claim() : "ok";
  if (level === "blocked") return staffLocked();
  const person = personGuard?.(body.staffId);
  if (person && !(await person.claim())) {
    // Nem chegou a conferir: a tentativa não conta contra o endereço.
    await guard?.refund();
    return staffLocked();
  }
  const result = await store.verifyStaffPin(body.staffId, body.pin.trim());
  // Só PIN errado conta contra o endereço: o resto devolve as tentativas reservadas.
  if (result.ok || result.error !== "wrong_pin") {
    await guard?.refund();
    await person?.refund();
  }
  if (!result.ok) {
    const lockedOut = result.error === "locked" || (level === "over" && result.error === "wrong_pin");
    return lockedOut ? staffLocked() : error(result.error);
  }
  const member = result.value;
  if (!canUseScreen(member, body.role)) return error("wrong_screen");
  const seat = { id: member.id, name: member.name, pinVersion: member.pinVersion };
  const seats = { ...(identity?.seats ?? {}), [seatKey(restaurantId, body.role)]: seat };
  const staff = { seats, exp: now + IDENTITY_TTL_MS };
  return success({ roles: rolesOf(staff, restaurantId), name: member.name }, { staff });
};

/** Sai de uma tela do restaurante (ou de todas as telas dele, sem `role`). Outros restaurantes ficam. */
export const staffLogout = (identity: StaffIdentity | null, body: unknown, restaurantId: string): ApiResult => {
  if (!identity) return success({ roles: [] }, { staff: null });
  const role = isRecord(body) && isStaffRole(body.role) ? body.role : null;
  const seats = { ...identity.seats };
  for (const key of Object.keys(seats)) {
    if (role ? key === seatKey(restaurantId, role) : key.startsWith(`${restaurantId}:`)) delete seats[key];
  }
  const next = { seats, exp: identity.exp };
  const roles = rolesOf(next, restaurantId);
  return Object.keys(seats).length === 0 ? success({ roles }, { staff: null }) : success({ roles }, { staff: next });
};

/** A tela pedida na URL (`?role=`) precisa ter alguém da equipe que entrou com PIN. */
export const resolveStaffActor = (
  identity: StaffIdentity | null,
  role: string | null,
  restaurantId: string,
): StaffActor | ApiResult => {
  if (!isStaffRole(role)) return error("invalid_input");
  const seat = identity?.seats[seatKey(restaurantId, role)];
  if (!seat) return error("not_logged_in");
  return { role, staffId: seat.id, name: seat.name };
};

/** Tudo que as telas da equipe precisam: mesas, sessões abertas, cardápio e configuração. */
export const getStaffOverview = async (store: Store, actor: StaffActor): Promise<ApiResult> => {
  const [tables, mapSpots, sessions, menu, restaurant, { lastSeq }] = await Promise.all([
    store.listTables(),
    store.listMapSpots(),
    store.listOpenSessions(),
    store.getMenu(),
    store.getRestaurant(),
    store.getEvents(Number.MAX_SAFE_INTEGER),
  ]);
  // O código da mesa aparece para quem atende, não para a cozinha. Uma leitura só, para todas as mesas.
  const joinCodes: Record<string, string> = {};
  if (roleOf(actor) !== "kitchen") {
    const codes = await store.listJoinCodes(actor);
    if (codes.ok) {
      // Só das sessões da lista acima (uma mesa aberta entre as duas leituras fica para a próxima).
      for (const { session } of sessions) if (session.id in codes.value) joinCodes[session.id] = codes.value[session.id];
    }
  }
  // Quem está na tela, para o cabeçalho ("Garçom · Bruno").
  const me = typeof actor === "string" ? null : { name: actor.name, role: actor.role, staffId: actor.staffId };
  return success({ tables, mapSpots, sessions, menu, restaurant, joinCodes, lastSeq, me });
};

export const openTable = async (store: Store, actor: StaffActor, body: unknown): Promise<ApiResult> => {
  if (!isRecord(body) || typeof body.tableId !== "string") return error("invalid_input");
  const joinCode = generateJoinCode();
  return fromResult(await store.openSession(body.tableId, joinCode, actor), (session) => ({
    session,
    joinCode,
  }));
};

export const closeTable = async (store: Store, actor: StaffActor, sessionId: string) =>
  fromResult(await store.closeSession(sessionId, actor));

export const createStaffTab = async (store: Store, actor: StaffActor, body: unknown): Promise<ApiResult> => {
  if (
    !isRecord(body) ||
    typeof body.sessionId !== "string" ||
    typeof body.customerName !== "string" ||
    typeof body.peopleCount !== "number"
  )
    return error("invalid_input");
  return fromResult(
    await store.createTab(
      { sessionId: body.sessionId, customerName: body.customerName, peopleCount: body.peopleCount },
      actor,
    ),
  );
};

export const approveTab = async (store: Store, actor: StaffActor, tabId: string) =>
  fromResult(await store.approveTab(tabId, actor));

const readTo = (body: unknown) => (isRecord(body) && typeof body.to === "string" ? body.to : null);

export const setStaffTabStatus = async (store: Store, actor: StaffActor, tabId: string, body: unknown) => {
  const to = readTo(body);
  return to ? fromResult(await store.setTabStatus(tabId, to as TabStatus, actor)) : error("invalid_input");
};

export const setStaffItemStatus = async (store: Store, actor: StaffActor, itemId: string, body: unknown) => {
  const to = readTo(body);
  return to ? fromResult(await store.setItemStatus(itemId, to as ItemStatus, actor)) : error("invalid_input");
};

export const setStaffCallStatus = async (store: Store, actor: StaffActor, callId: string, body: unknown) => {
  const to = readTo(body);
  return to ? fromResult(await store.setCallStatus(callId, to as CallStatus, actor)) : error("invalid_input");
};

export const placeStaffOrder = async (store: Store, actor: StaffActor, body: unknown): Promise<ApiResult> => {
  if (!isRecord(body) || typeof body.tabId !== "string" || !Array.isArray(body.lines))
    return error("invalid_input");
  const lines = [];
  for (const line of body.lines) {
    if (!isRecord(line) || typeof line.menuItemId !== "string" || typeof line.quantity !== "number")
      return error("invalid_input");
    const note = optionalString(line.note);
    if (note === null) return error("invalid_input");
    lines.push({ menuItemId: line.menuItemId, quantity: line.quantity, note });
  }
  return fromResult(await store.placeOrder({ tabId: body.tabId, lines }, actor));
};

export const setStaffItemShares = async (
  store: Store,
  actor: StaffActor,
  itemId: string,
  body: unknown,
): Promise<ApiResult> => {
  if (!isRecord(body) || !Array.isArray(body.shares)) return error("invalid_input");
  const shares = [];
  for (const share of body.shares) {
    if (!isRecord(share) || typeof share.tabId !== "string" || typeof share.parts !== "number")
      return error("invalid_input");
    shares.push({ tabId: share.tabId, parts: share.parts });
  }
  return fromResult(await store.setItemShares(itemId, shares, actor));
};

export const setAvailability = async (
  store: Store,
  actor: StaffActor,
  menuItemId: string,
  body: unknown,
): Promise<ApiResult> => {
  if (!isRecord(body) || typeof body.available !== "boolean") return error("invalid_input");
  return fromResult(await store.setItemAvailability(menuItemId, body.available, actor));
};

export const updateSettings = async (store: Store, actor: StaffActor, body: unknown): Promise<ApiResult> => {
  if (!isRecord(body)) return error("invalid_input");
  const settings: RestaurantSettings = {};
  if ("name" in body) settings.name = body.name as string;
  if ("serviceFeePercent" in body) settings.serviceFeePercent = body.serviceFeePercent as number;
  if ("couvertCents" in body) settings.couvertCents = body.couvertCents as number;
  if ("requireFirstOrderApproval" in body)
    settings.requireFirstOrderApproval = body.requireFirstOrderApproval as boolean;
  return fromResult(await store.updateRestaurant(settings, actor));
};

/**
 * Números do período para o gerente. `since` é o início do dia no fuso de quem pede; sem `until`,
 * o período vai até o teto de `MAX_PERIOD_DAYS` dias, para nunca carregar o histórico inteiro.
 */
export const getManagerReport = async (
  store: Store,
  actor: StaffActor,
  since: string | null,
  until: string | null = null,
): Promise<ApiResult> => {
  const start = since ? Date.parse(since) : Number.NaN;
  const end = until ? Date.parse(until) : start + MAX_PERIOD_DAYS * 86_400_000;
  // `new Date(end)` fora do intervalo de datas do JavaScript também é inválido.
  if (Number.isNaN(start) || Number.isNaN(new Date(end).getTime()) || end <= start) return error("invalid_input");
  if ((end - start) / 86_400_000 > MAX_PERIOD_DAYS + 1) return error("invalid_input");
  const sessions = await store.listSessionsSince(new Date(start).toISOString(), actor, new Date(end).toISOString());
  if (!sessions.ok) return error(sessions.error);
  // Mesas abertas no período (a lista do store também traz as abertas agora, de qualquer dia).
  const inPeriod = sessions.value.filter(({ session }) => {
    const opened = Date.parse(session.openedAt);
    return opened >= start && opened < end;
  });
  const restaurant = await store.getRestaurant();
  return success({
    since,
    until,
    report: computeDayReport(inPeriod, restaurant),
    rows: reportRows(inPeriod, restaurant),
  });
};

/** Gerente edita o cardápio: uma mudança por requisição (ver `MenuChange`). */
export const editMenu = async (store: Store, actor: StaffActor, body: unknown): Promise<ApiResult> => {
  const change = parseMenuChange(body);
  if (!change) return error("invalid_input");
  return fromResult(await store.editMenu(change, actor));
};

/** Gerente edita as mesas e o mapa: uma mudança por requisição (ver `FloorChange`). */
export const editFloor = async (store: Store, actor: StaffActor, body: unknown): Promise<ApiResult> => {
  const change = parseFloorChange(body);
  if (!change) return error("invalid_input");
  return fromResult(await store.editFloor(change, actor));
};

export const getStaffFeed = async (store: Store, after: number): Promise<ApiResult> => {
  const { events, lastSeq } = await store.getEvents(after);
  // Contagem menor que a da tela: os eventos foram apagados ou reiniciados; a tela relê tudo.
  return success({ lastSeq, changed: events.length > 0 || lastSeq < after });
};

// --- Equipe (só o gerente; o store confere) ---

export const getTeam = async (store: Store, actor: StaffActor) => fromResult(await store.listStaff(actor));

export const createTeamMember = async (store: Store, actor: StaffActor, body: unknown): Promise<ApiResult> => {
  if (!isRecord(body) || typeof body.name !== "string" || !isStaffRole(body.role)) return error("invalid_input");
  return fromResult(await store.createStaff({ name: body.name, role: body.role }, actor));
};

/**
 * Gera outro PIN. A versão do PIN sobe e as sessões abertas da pessoa caem; se o gerente trocou o
 * próprio PIN, este aparelho continua dentro (as telas dele ganham a versão nova).
 */
export const resetTeamPin = async (
  store: Store,
  actor: StaffActor,
  staffId: string,
  identity: StaffIdentity | null = null,
  limiter?: RateLimiter,
): Promise<ApiResult> => {
  const result = await store.resetStaffPin(staffId, actor);
  // PIN novo também destrava: zera os erros da pessoa (no store) e os de cada endereço.
  if (result.ok) await limiter?.clear(`${staffPinPersonScope(staffId)}:`);
  if (!result.ok || !identity || staffIdOf(actor) !== staffId) return fromResult(result);
  const { pinVersion } = result.value.member;
  const seats = Object.fromEntries(
    Object.entries(identity.seats).map(([key, seat]) => [key, seat?.id === staffId ? { ...seat, pinVersion } : seat]),
  );
  return success(result.value, { staff: { seats, exp: identity.exp } });
};

/**
 * Destrava o login por PIN da pessoa: zera os erros e o bloqueio dela e as contagens de cada
 * endereço contra ela. O PIN continua o mesmo.
 */
export const unlockTeamMember = async (
  store: Store,
  actor: StaffActor,
  staffId: string,
  limiter?: RateLimiter,
): Promise<ApiResult> => {
  const result = await store.unlockStaff(staffId, actor);
  if (result.ok) await limiter?.clear(`${staffPinPersonScope(staffId)}:`);
  return fromResult(result);
};

export const setTeamActive = async (store: Store, actor: StaffActor, staffId: string, body: unknown): Promise<ApiResult> => {
  if (!isRecord(body) || typeof body.active !== "boolean") return error("invalid_input");
  // Desativar o dono o deixaria fora do próprio restaurante.
  if (!body.active && staffId === ownerStaffIdFor((await store.getRestaurant()).id)) return error("forbidden");
  return fromResult(await store.setStaffActive(staffId, body.active, actor));
};
