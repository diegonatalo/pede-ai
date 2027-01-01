import { roleOf, staffIdOf } from "@/lib/actor";
import {
  enterSeat,
  isStaffRole,
  rolesOf,
  seatKey,
  type StaffActor,
  type StaffIdentity,
  type StaffRole,
} from "@/lib/api/identity";
import { prepStatsFor } from "@/lib/api/kitchen";
import { ERROR_MESSAGES, error, fromResult, jsonItems, lockedError, streamed, success, withHead, type ApiResult } from "@/lib/api/result";
import {
  activeBody,
  availabilityBody,
  closeTableBody,
  logoutBody,
  openTableBody,
  orderBody,
  parseFloorChange,
  parseMenuChange,
  parseWith,
  peopleBody,
  refuseBody,
  resetPinBody,
  serviceFeeBody,
  settingsBody,
  sharesBody,
  staffLoginBody,
  staffTabBody,
  statusBody,
  tabStatusBody,
  teamMemberBody,
} from "@/lib/api/schema";
import { generateJoinCode } from "@/lib/join-code";
import type { PushStore } from "@/lib/push";
import { computeDayReport } from "@/lib/metrics";
import { MAX_PERIOD_DAYS } from "@/lib/periods";
import {
  staffPinPersonScope,
  type AddressGuard,
  type FailureGuard,
  type RateLimiter,
} from "@/lib/rate-limit";
import { sheetRows, type SheetKind } from "@/lib/report-rows";
import { ownerStaffIdFor } from "@/lib/restaurant-template";
import type { CallStatus, CancelReason, ItemStatus, StaffMember, TabStatus } from "@/types/domain";
import type { Result, Store, StoreError } from "@/types/store";

/** Serviços das telas da equipe. A pessoa já foi conferida contra o cookie (ver `resolveStaffActor`). */

/** O gerente pode usar qualquer tela; as outras pessoas, só a do próprio papel. */
const canUseScreen = (member: StaffMember, screen: StaffRole) => member.role === screen || member.role === "manager";

/** O texto padrão do bloqueio fala com o cliente da mesa; aqui quem lê é a equipe. */
export const staffLockedMessage = (wait: string) =>
  `Muitos PINs errados para esta pessoa neste aparelho. Espere ${wait} e confira o seu PIN com o gerente.`;
/** Sem saber até quando (não deveria acontecer): o texto sem o tempo. */
export const STAFF_LOCKED_MESSAGE = staffLockedMessage("alguns minutos");

/** Bloqueio que acaba em `retryAt` (ms): a mensagem diz quanto falta. Com mais de um, vale o mais longo. */
const staffLocked = (now: number, ...retryAt: (number | null | undefined)[]) => {
  const known = retryAt.filter((value): value is number => typeof value === "number");
  return lockedError(known.length > 0 ? Math.max(...known) : null, now, staffLockedMessage);
};

/** O próximo PIN errado bloqueia: a tela avisa antes, e não só depois. */
export const STAFF_LAST_TRY_MESSAGE = "PIN errado. Mais um erro bloqueia o login desta pessoa neste aparelho.";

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
 * em cada tela. Os erros contam por endereço: `guard` limita os PINs errados de um mesmo endereço,
 * em todas as pessoas e restaurantes (passou do limite, o PIN certo ainda entra e só o errado
 * responde `locked`; no teto, nem confere), e `personGuard`, os de um mesmo endereço contra cada
 * pessoa (`STAFF_PIN_PERSON_LIMIT`). Nada trava a pessoa para todos: erros de outros endereços
 * nunca impedem o PIN certo de entrar.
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
  const input = parseWith(staffLoginBody, body);
  if (!input) return error("invalid_input");
  const level = guard ? await guard.claim() : "ok";
  if (level === "blocked") return staffLocked(now, await guard?.overUntil?.());
  const person = personGuard?.(input.staffId);
  if (person && !(await person.claim())) {
    // Nem chegou a conferir: a tentativa não conta contra o endereço.
    await guard?.refund();
    return staffLocked(now, (await person.peek?.())?.until);
  }
  const result = await store.verifyStaffPin(input.staffId, input.pin.trim());
  // Só PIN errado conta contra o endereço: o resto devolve as tentativas reservadas.
  const wrongPin = !result.ok && result.error === "wrong_pin";
  if (!wrongPin) {
    await guard?.refund();
    await person?.refund();
  }
  if (!result.ok) {
    if (!wrongPin) return error(result.error);
    // Este erro pode ter acabado de bloquear esta pessoa a partir deste endereço: a resposta já
    // diz que bloqueou e até quando, em vez de "PIN errado".
    const personWindow = await person?.peek?.();
    const personUntil = personWindow && personWindow.remaining <= 0 ? personWindow.until : null;
    const addressUntil = level === "over" ? ((await guard?.overUntil?.()) ?? null) : null;
    if (personUntil !== null || level === "over") return staffLocked(now, personUntil, addressUntil);
    const lastTry = personWindow?.remaining === 1;
    return lastTry ? error("wrong_pin", { body: { error: "wrong_pin", message: STAFF_LAST_TRY_MESSAGE } }) : error("wrong_pin");
  }
  const member = result.value;
  if (!canUseScreen(member, input.role)) return error("wrong_screen");
  const seat = { id: member.id, name: member.name, pinVersion: member.pinVersion };
  const staff = enterSeat(identity, seatKey(restaurantId, input.role), seat, now);
  return success({ roles: rolesOf(staff, restaurantId), name: member.name }, { staff });
};

/**
 * Sai de uma tela do restaurante (ou de todas as telas dele, sem `role`). Outros restaurantes ficam.
 * Os avisos do aparelho saem no mesmo pedido: ou a pessoa sai com eles, ou nada muda.
 */
export const staffLogout = async (
  identity: StaffIdentity | null,
  body: unknown,
  restaurantId: string,
  pushStore?: Pick<PushStore, "remove" | "isUsed">,
): Promise<ApiResult> => {
  if (!identity) return success({ roles: [] }, { staff: null });
  const { role = null, endpoint } = parseWith(logoutBody, body) ?? {};
  if (role && endpoint && identity.seats[seatKey(restaurantId, role)]) await pushStore?.remove(endpoint, restaurantId);
  const seats = { ...identity.seats };
  for (const key of Object.keys(seats)) {
    if (role ? key === seatKey(restaurantId, role) : key.startsWith(`${restaurantId}:`)) delete seats[key];
  }
  const next = { seats, exp: identity.exp };
  // como em `unsubscribePush`: o navegador só desfaz a inscrição que nenhum restaurante usa mais
  const pushElsewhere = endpoint && pushStore ? await pushStore.isUsed(endpoint) : undefined;
  const left = { roles: rolesOf(next, restaurantId), pushElsewhere };
  return success(left, { staff: Object.keys(seats).length === 0 ? null : next });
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

/**
 * Tudo que as telas da equipe precisam: mesas, sessões abertas, cardápio e configuração. A cozinha
 * recebe também os tempos de preparo, para marcar o que passou do p90 (lib/kitchen-eta.ts).
 */
export const getStaffOverview = async (store: Store, actor: StaffActor, now = Date.now()): Promise<ApiResult> => {
  // Antes dos dados, e não junto: o que for gravado durante a leitura fica depois deste `lastSeq`, e o feed avisa.
  const { lastSeq } = await store.getEvents(Number.MAX_SAFE_INTEGER);
  const [tables, mapSpots, sessions, menu, restaurant] = await Promise.all([
    store.listTables(),
    store.listMapSpots(),
    store.listOpenSessions(),
    store.getMenu(),
    store.getRestaurant(),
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
  const prepStats = roleOf(actor) === "kitchen" ? await prepStatsFor(store, now) : null;
  return success({ tables, mapSpots, sessions, menu, restaurant, joinCodes, lastSeq, me, prepStats });
};

export const openTable = async (store: Store, actor: StaffActor, body: unknown): Promise<ApiResult> => {
  const input = parseWith(openTableBody, body);
  if (!input) return error("invalid_input");
  const joinCode = generateJoinCode();
  return fromResult(await store.openSession(input.tableId, joinCode, actor), (session) => ({
    session,
    joinCode,
  }));
};

export const closeTable = async (store: Store, actor: StaffActor, sessionId: string, body: unknown): Promise<ApiResult> => {
  const input = parseWith(closeTableBody, body);
  if (!input) return error("invalid_input");
  return fromResult(await store.closeSession(sessionId, actor, input.confirmUndelivered));
};

export const createStaffTab = async (store: Store, actor: StaffActor, body: unknown): Promise<ApiResult> => {
  const input = parseWith(staffTabBody, body);
  if (!input) return error("invalid_input");
  return fromResult(await store.createTab(input, actor));
};

export const approveTab = async (store: Store, actor: StaffActor, tabId: string) =>
  fromResult(await store.approveTab(tabId, actor));

const readTo = (body: unknown) => parseWith(statusBody, body)?.to ?? null;

/** O texto padrão de "já foi pago" manda o cliente falar com o garçom; aqui quem lê é a equipe. */
export const STAFF_CANCEL_PAID_MESSAGE =
  "Este item já foi pago, inteiro ou em parte. Antes de cancelar, o gerente desfaz o pagamento em Salão.";
export const ITEM_STARTED_MESSAGE = "O preparo já começou. Agora só o gerente cancela.";
export const TAB_STARTED_MESSAGE = "Já tem item em preparo ou entregue. Só o gerente cancela esta comanda.";

/**
 * Resposta de um cancelamento. O botão só aparece para quem pode, então `forbidden` quer dizer que o
 * preparo começou enquanto a tela estava aberta: a mensagem diz isso, e não só "você não pode".
 */
const fromCancel = (result: Result<unknown>, startedMessage: string): ApiResult => {
  if (result.ok) return success(result.value);
  const message = { forbidden: startedMessage, cancel_paid: STAFF_CANCEL_PAID_MESSAGE }[result.error as string];
  return message ? error(result.error, { body: { error: result.error, message } }) : error(result.error);
};

export const setStaffTabStatus = async (store: Store, actor: StaffActor, tabId: string, body: unknown) => {
  const input = parseWith(tabStatusBody, body);
  if (!input?.to) return error("invalid_input");
  const to = input.to as TabStatus;
  if (to === "canceled") {
    return fromCancel(await store.cancelTab(tabId, input.reason as CancelReason | undefined, actor), TAB_STARTED_MESSAGE);
  }
  return fromResult(await store.setTabStatus(tabId, to, actor, input.totalCents));
};

/** Tira a taxa de serviço de uma comanda, ou volta a cobrar. */
export const setStaffServiceFee = async (store: Store, actor: StaffActor, tabId: string, body: unknown): Promise<ApiResult> => {
  const input = parseWith(serviceFeeBody, body);
  if (!input) return error("invalid_input");
  return fromResult(await store.setServiceFeeWaived(tabId, input.waived, actor));
};

/** Corrige quantas pessoas uma comanda cobre. */
export const setStaffPeopleCount = async (store: Store, actor: StaffActor, tabId: string, body: unknown): Promise<ApiResult> => {
  const input = parseWith(peopleBody, body);
  if (!input) return error("invalid_input");
  return fromResult(await store.setPeopleCount(tabId, input.peopleCount, actor));
};

/** Recusa o primeiro pedido de uma comanda, que continua aberta. */
export const refuseStaffOrder = async (store: Store, actor: StaffActor, tabId: string, body: unknown) => {
  const input = parseWith(refuseBody, body);
  if (!input) return error("invalid_input");
  return fromCancel(await store.refuseOrder(tabId, input.reason as CancelReason, actor), ERROR_MESSAGES.forbidden);
};

export const setStaffItemStatus = async (store: Store, actor: StaffActor, itemId: string, body: unknown) => {
  const input = parseWith(statusBody, body);
  if (!input?.to) return error("invalid_input");
  const to = input.to as ItemStatus;
  if (to === "canceled") {
    return fromCancel(await store.setItemStatus(itemId, to, actor, input.reason as CancelReason | undefined), ITEM_STARTED_MESSAGE);
  }
  return fromResult(await store.setItemStatus(itemId, to, actor));
};

/** O garçom avisou a mesa que a cozinha recusou o item. */
export const markStaffTableTold = async (store: Store, actor: StaffActor, itemId: string) =>
  fromResult(await store.markTableTold(itemId, actor));

export const setStaffCallStatus = async (store: Store, actor: StaffActor, callId: string, body: unknown) => {
  const to = readTo(body);
  return to ? fromResult(await store.setCallStatus(callId, to as CallStatus, actor)) : error("invalid_input");
};

/** Os textos padrão falam com o cliente; aqui quem lê é quem está lançando o pedido. */
export const STAFF_ORDER_MESSAGES: Partial<Record<StoreError, string>> = {
  tab_closed: "A conta desta comanda já foi pedida ou fechada. Para lançar mais, volte às mesas e reabra a comanda.",
  order_already_sent:
    "O pedido que você tentou enviar antes já chegou. Volte às mesas, veja a comanda e deixe aqui só o que falta.",
};

export const placeStaffOrder = async (store: Store, actor: StaffActor, body: unknown): Promise<ApiResult> => {
  const input = parseWith(orderBody, body);
  if (!input) return error("invalid_input");
  const result = await store.placeOrder(input, actor);
  const message = result.ok ? undefined : STAFF_ORDER_MESSAGES[result.error];
  if (!result.ok && message) return error(result.error, { body: { error: result.error, message } });
  return fromResult(result);
};

export const setStaffItemShares = async (
  store: Store,
  actor: StaffActor,
  itemId: string,
  body: unknown,
): Promise<ApiResult> => {
  const input = parseWith(sharesBody, body);
  if (!input) return error("invalid_input");
  return fromResult(await store.setItemShares(itemId, input.shares, actor));
};

export const setAvailability = async (
  store: Store,
  actor: StaffActor,
  menuItemId: string,
  body: unknown,
): Promise<ApiResult> => {
  const input = parseWith(availabilityBody, body);
  if (!input) return error("invalid_input");
  return fromResult(await store.setItemAvailability(menuItemId, input.available, actor));
};

export const updateSettings = async (store: Store, actor: StaffActor, body: unknown): Promise<ApiResult> => {
  const settings = parseWith(settingsBody, body);
  if (!settings) return error("invalid_input");
  return fromResult(await store.updateRestaurant(settings, actor));
};

/** Período pedido na URL, em ms; `null` se não serve (inválido, invertido ou longo demais). */
const parsePeriod = (since: string | null, until: string | null) => {
  const start = since ? Date.parse(since) : Number.NaN;
  const end = until ? Date.parse(until) : start + MAX_PERIOD_DAYS * 86_400_000;
  // `new Date(end)` fora do intervalo de datas do JavaScript também é inválido.
  if (Number.isNaN(start) || Number.isNaN(new Date(end).getTime()) || end <= start) return null;
  if ((end - start) / 86_400_000 > MAX_PERIOD_DAYS + 1) return null;
  return { start, end };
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
  const period = parsePeriod(since, until);
  if (!period) return error("invalid_input");
  const { start, end } = period;
  const sessions = await store.listSessionsSince(new Date(start).toISOString(), actor, new Date(end).toISOString());
  if (!sessions.ok) return error(sessions.error);
  // Mesas abertas no período (a lista do store também traz as abertas agora, de qualquer dia).
  const inPeriod = sessions.value.filter(({ session }) => {
    const opened = Date.parse(session.openedAt);
    return opened >= start && opened < end;
  });
  const restaurant = await store.getRestaurant();
  return success({ since, until, report: computeDayReport(inPeriod, restaurant) });
};

/**
 * Linhas de uma planilha do período (`{ rows: [...] }`), só quando o gerente baixa: na tela dos
 * números elas iam junto a cada atualização. Vão em lotes, mesa a mesa; quem baixa ordena.
 */
export const getReportSheet = async (
  store: Store,
  actor: StaffActor,
  kind: string | null,
  since: string | null,
  until: string | null,
): Promise<ApiResult> => {
  const period = parsePeriod(since, until);
  if (!period || (kind !== "items" && kind !== "tabs")) return error("invalid_input");
  const sheet: SheetKind = kind;
  const sessions = store.streamSessions(
    { since: new Date(period.start).toISOString(), until: new Date(period.end).toISOString() },
    actor,
  );
  if (!sessions.ok) return error(sessions.error);
  const restaurant = await store.getRestaurant();
  const batches = async function* () {
    for await (const batch of sessions.value) yield sheetRows(sheet, batch, restaurant);
  };
  const file = async function* () {
    yield* withHead('{"rows":[', jsonItems(batches()));
    yield "]}";
  };
  return streamed(file());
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
  const { changed, lastSeq } = await store.getFeed(after);
  // Contagem menor que a da tela: os eventos foram apagados ou reiniciados; a tela relê tudo.
  return success({ lastSeq, changed: changed || lastSeq < after });
};

// --- Equipe (só o gerente; o store confere) ---

export const getTeam = async (store: Store, actor: StaffActor) => fromResult(await store.listStaff(actor));

export const createTeamMember = async (store: Store, actor: StaffActor, body: unknown): Promise<ApiResult> => {
  const input = parseWith(teamMemberBody, body);
  if (!input) return error("invalid_input");
  return fromResult(await store.createStaff(input, actor));
};

/**
 * Gera outro PIN. A versão do PIN sobe e as sessões abertas da pessoa caem; se o gerente trocou o
 * próprio PIN, este aparelho continua dentro (as telas dele ganham a versão nova). Os avisos no
 * celular param nos aparelhos que perderam o acesso.
 */
export const resetTeamPin = async (
  store: Store,
  actor: StaffActor,
  staffId: string,
  identity: StaffIdentity | null = null,
  limiter?: RateLimiter,
  pushStore?: Pick<PushStore, "removeForStaff">,
  body: unknown = {},
): Promise<ApiResult> => {
  const input = parseWith(resetPinBody, body);
  if (!input) return error("invalid_input");
  const own = identity !== null && staffIdOf(actor) === staffId;
  const result = await store.resetStaffPin(staffId, actor);
  // PIN novo também destrava: zera os erros da pessoa (no store) e os de cada endereço.
  if (result.ok) await limiter?.clear(`${staffPinPersonScope(staffId)}:`);
  if (result.ok) await pushStore?.removeForStaff(staffId, (await store.getRestaurant()).id, own ? input.endpoint : undefined);
  if (!result.ok || !own) return fromResult(result);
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

/**
 * Desativa ou reativa a pessoa. Desativar apaga na hora os avisos no celular dela: o endereço
 * do aparelho não fica guardado esperando o próximo aviso.
 */
export const setTeamActive = async (
  store: Store,
  actor: StaffActor,
  staffId: string,
  body: unknown,
  pushStore?: Pick<PushStore, "removeForStaff">,
): Promise<ApiResult> => {
  const input = parseWith(activeBody, body);
  if (!input) return error("invalid_input");
  const restaurantId = (await store.getRestaurant()).id;
  // Desativar o dono o deixaria fora do próprio restaurante.
  if (!input.active && staffId === ownerStaffIdFor(restaurantId)) return error("forbidden");
  const result = await store.setStaffActive(staffId, input.active, actor);
  if (result.ok && !input.active) await pushStore?.removeForStaff(staffId, restaurantId);
  return fromResult(result);
};

/**
 * Remove de vez quem já foi desativado (LGPD): nome, papel e PIN saem do banco, junto com os
 * avisos no celular. O dono nunca sai da equipe do próprio restaurante.
 */
export const removeTeamMember = async (
  store: Store,
  actor: StaffActor,
  staffId: string,
  pushStore?: Pick<PushStore, "removeForStaff">,
): Promise<ApiResult> => {
  const restaurantId = (await store.getRestaurant()).id;
  if (staffId === ownerStaffIdFor(restaurantId)) return error("forbidden");
  const result = await store.removeStaff(staffId, actor);
  if (result.ok) await pushStore?.removeForStaff(staffId, restaurantId);
  return fromResult(result);
};
