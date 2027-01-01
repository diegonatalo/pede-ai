import { enterTable, IDENTITY_TTL_MS, leaveTable, type CustomerIdentity } from "@/lib/api/identity";
import { customerEtas } from "@/lib/api/kitchen";
import { error, fromResult, lockedError, success, type ApiResult } from "@/lib/api/result";
import { callBody, joinBody, newTabBody, orderBody, parseWith, sharesBody, statusBody } from "@/lib/api/schema";
import type { AddressGuard } from "@/lib/rate-limit";
import { LIMITS } from "@/lib/store/input";
import { customerView, tabOfItem } from "@/lib/views";
import type { CallReason, CallStatus, ItemStatus, TabStatus } from "@/types/domain";
import type { SessionSnapshot, Store } from "@/types/store";

/** Serviços do celular do cliente. Cada um confere que a comanda, o item ou o chamado é dele. */

type Identity = CustomerIdentity | null;

const renew = (identity: Omit<CustomerIdentity, "exp">, now: number): CustomerIdentity => ({
  ...identity,
  exp: now + IDENTITY_TTL_MS,
});

/**
 * Carrega a mesa do cliente; a que fechou sai do cookie. A que não existe aqui pode ser de outro
 * restaurante, onde a comanda continua aberta: o cookie fica (ele vence sozinho).
 */
const loadMine = async (
  store: Store,
  identity: Identity,
): Promise<{ snapshot: SessionSnapshot; identity: CustomerIdentity } | ApiResult> => {
  if (!identity) return error("not_joined");
  const result = await store.getSessionSnapshot(identity.sessionId);
  if (!result.ok) return error("not_joined");
  if (result.value.session.status !== "open") return error("session_closed", { customer: leaveTable(identity) });
  return { snapshot: result.value, identity };
};

const isFailure = (value: object): value is ApiResult => "status" in value;

/** Mesa do QR code. Mesa que não existe responde `table: null` (200), sem sujar o console. */
export const getTableStatus = async (store: Store, tableId: string): Promise<ApiResult> => {
  const table = (await store.listTables()).find((entry) => entry.id === tableId);
  if (!table) return success({ table: null, open: false });
  const session = await store.getOpenSessionByTable(tableId);
  return success({ table, open: session !== null });
};

/**
 * Limite de códigos errados de quem está tentando (o endereço de internet), em todas as mesas.
 * Passou do limite, o código ainda é conferido e o certo entra (outras pessoas na mesma rede);
 * só o errado responde `locked`. No teto, nem confere.
 */
export type JoinGuard = AddressGuard;

export const joinTable = async (
  store: Store,
  identity: Identity,
  tableId: string,
  body: unknown,
  now: number,
  guard?: JoinGuard,
): Promise<ApiResult> => {
  const input = parseWith(joinBody, body);
  if (!input) return error("invalid_input");
  const level = guard ? await guard.claim() : "ok";
  if (level === "blocked") return lockedError(await guard?.overUntil?.(), now);
  const session = await store.getOpenSessionByTable(tableId);
  if (!session) {
    await guard?.refund();
    return error("session_closed");
  }
  const verified = await store.verifyJoinCode(session.id, input.code.trim());
  // Só código errado conta contra o endereço: o resto devolve a tentativa reservada. A mesa não
  // trava: erros de outros endereços nunca impedem quem sabe o código de entrar.
  if (verified.ok || verified.error !== "wrong_code") await guard?.refund();
  if (!verified.ok) {
    if (level === "over" && verified.error === "wrong_code") return lockedError(await guard?.overUntil?.(), now);
    return error(verified.error);
  }
  // Quem já esteve nesta mesa mantém as comandas dela; as da mesa de onde veio ficam guardadas.
  return success({ sessionId: session.id }, { customer: renew(enterTable(identity, session.id), now) });
};

/**
 * Leitura da tela do cliente. Responde sempre 200 com `state` (`guest`, `closed` ou `ready`):
 * quem ainda não entrou não é um erro, e um 401 sujaria o console do navegador.
 * `etas` traz a previsão de saída de cada pedido com itens na cozinha (lib/kitchen-eta.ts).
 */
/**
 * `menuAfter` é o `lastSeq` da leitura anterior do mesmo celular: o cardápio só vai junto se mudou
 * depois dela (ou na primeira leitura, sem ele). É a maior parte da resposta, e quase nunca muda.
 */
export const getCustomerView = async (
  store: Store,
  identity: Identity,
  now = Date.now(),
  menuAfter = 0,
): Promise<ApiResult> => {
  if (!identity) return success({ state: "guest" });
  // Antes dos dados: o que for gravado durante a leitura fica depois deste `lastSeq`, e o feed avisa.
  const { lastSeq } = await store.getEvents(Number.MAX_SAFE_INTEGER);
  const result = await store.getSessionSnapshot(identity.sessionId);
  // Mesa de outro restaurante: aqui é um visitante, e o cookie fica para quando voltar lá.
  if (!result.ok) return success({ state: "guest" });
  if (result.value.session.status !== "open") return success({ state: "closed" }, { customer: leaveTable(identity) });
  // `lastSeq` menor que o do celular: os eventos recomeçaram, e a comparação não vale
  const sameMenu = menuAfter > 0 && menuAfter <= lastSeq && !(await store.hasMenuChanged(menuAfter));
  const [restaurant, mapSpots, menu] = await Promise.all([
    store.getRestaurant(),
    store.listMapSpots(),
    sameMenu ? undefined : store.getMenu(),
  ]);
  const view = customerView(result.value, restaurant, identity.tabIds, mapSpots);
  const etas = await customerEtas(store, view, now);
  return success({ state: "ready", ...view, etas, lastSeq, menu });
};

export const createCustomerTab = async (
  store: Store,
  identity: Identity,
  body: unknown,
  now: number,
): Promise<ApiResult> => {
  const loaded = await loadMine(store, identity);
  if (isFailure(loaded)) return loaded;
  const input = parseWith(newTabBody, body);
  if (!input) return error("invalid_input");
  // Cada celular abre poucas comandas; o resto da mesa (e a equipe) continua abrindo.
  const mine = new Set(loaded.identity.tabIds);
  const openOnDevice = loaded.snapshot.tabs.filter(
    (tab) => mine.has(tab.id) && (tab.status === "open" || tab.status === "bill_requested"),
  ).length;
  if (openOnDevice >= LIMITS.openTabsPerDevice) return error("too_many_device_tabs");
  const result = await store.createTab(
    { sessionId: loaded.snapshot.session.id, ...input },
    "customer",
  );
  if (!result.ok) return error(result.error);
  // O reenvio devolve a mesma comanda, que pode já estar no cookie.
  const tabIds = [...new Set([...loaded.identity.tabIds, result.value.id])];
  return success(result.value, { customer: renew({ ...loaded.identity, tabIds }, now) });
};

export const placeCustomerOrder = async (
  store: Store,
  identity: Identity,
  body: unknown,
): Promise<ApiResult> => {
  const loaded = await loadMine(store, identity);
  if (isFailure(loaded)) return loaded;
  const input = parseWith(orderBody, body);
  if (!input) return error("invalid_input");
  if (!loaded.identity.tabIds.includes(input.tabId)) return error("forbidden");
  return fromResult(await store.placeOrder(input, "customer"));
};

export const setCustomerTabStatus = async (
  store: Store,
  identity: Identity,
  tabId: string,
  body: unknown,
): Promise<ApiResult> => {
  const loaded = await loadMine(store, identity);
  if (isFailure(loaded)) return loaded;
  if (!loaded.identity.tabIds.includes(tabId)) return error("forbidden");
  const input = parseWith(statusBody, body);
  if (!input) return error("invalid_input");
  return fromResult(await store.setTabStatus(tabId, input.to as Exclude<TabStatus, "canceled">, "customer"));
};

/** O cliente mexe só nos itens que a própria comanda pediu. */
const ownItem = (loaded: { snapshot: SessionSnapshot; identity: CustomerIdentity }, itemId: string) => {
  const item = loaded.snapshot.items.find((entry) => entry.id === itemId);
  if (!item) return error("not_found");
  const owner = tabOfItem(loaded.snapshot, item);
  return owner && loaded.identity.tabIds.includes(owner) ? null : error("forbidden");
};

/** O botão só aparece antes do preparo: se não pode mais, é que ele começou com a tela aberta. */
export const CUSTOMER_ITEM_STARTED_MESSAGE = "O preparo já começou. Para cancelar este item, chame o garçom.";

export const setCustomerItemStatus = async (
  store: Store,
  identity: Identity,
  itemId: string,
  body: unknown,
): Promise<ApiResult> => {
  const loaded = await loadMine(store, identity);
  if (isFailure(loaded)) return loaded;
  const denied = ownItem(loaded, itemId);
  if (denied) return denied;
  const input = parseWith(statusBody, body);
  if (!input) return error("invalid_input");
  const result = await store.setItemStatus(itemId, input.to as ItemStatus, "customer");
  if (input.to === "canceled" && !result.ok && result.error === "forbidden") {
    return error("forbidden", { body: { error: "forbidden", message: CUSTOMER_ITEM_STARTED_MESSAGE } });
  }
  return fromResult(result);
};

export const setCustomerItemShares = async (
  store: Store,
  identity: Identity,
  itemId: string,
  body: unknown,
): Promise<ApiResult> => {
  const loaded = await loadMine(store, identity);
  if (isFailure(loaded)) return loaded;
  const denied = ownItem(loaded, itemId);
  if (denied) return denied;
  const input = parseWith(sharesBody, body);
  if (!input) return error("invalid_input");
  return fromResult(await store.setItemShares(itemId, input.shares, "customer"));
};

export const createCustomerCall = async (
  store: Store,
  identity: Identity,
  body: unknown,
): Promise<ApiResult> => {
  const loaded = await loadMine(store, identity);
  if (isFailure(loaded)) return loaded;
  const input = parseWith(callBody, body);
  if (!input) return error("invalid_input");
  if (!loaded.identity.tabIds.includes(input.tabId)) return error("forbidden");
  return fromResult(
    await store.createCall(
      {
        sessionId: loaded.snapshot.session.id,
        tabId: input.tabId,
        reason: input.reason as CallReason,
        message: input.message,
      },
      "customer",
    ),
  );
};

export const setCustomerCallStatus = async (
  store: Store,
  identity: Identity,
  callId: string,
  body: unknown,
): Promise<ApiResult> => {
  const loaded = await loadMine(store, identity);
  if (isFailure(loaded)) return loaded;
  const call = loaded.snapshot.calls.find((entry) => entry.id === callId);
  if (!call) return error("not_found");
  if (!call.tabId || !loaded.identity.tabIds.includes(call.tabId)) return error("forbidden");
  const input = parseWith(statusBody, body);
  if (!input) return error("invalid_input");
  return fromResult(await store.setCallStatus(callId, input.to as CallStatus, "customer"));
};

/**
 * Polling: diz se algo mudou na mesa depois de `after`. Sem acesso ou com a mesa fechada,
 * responde `changed: true` para a tela reler a visão e descobrir o motivo (sem erro no console).
 */
export const getCustomerFeed = async (store: Store, identity: Identity, after: number): Promise<ApiResult> => {
  const feed = identity ? await store.getFeed(after, identity.sessionId) : null;
  if (!feed?.sessionOpen) return success({ lastSeq: after, changed: true });
  return success({ lastSeq: feed.lastSeq, changed: feed.changed });
};
