import type { CustomerIdentity, StaffIdentity } from "@/lib/api/identity";
import { LIMITS } from "@/lib/store/input";
import { secondsUntil, waitText } from "@/lib/wait";
import type { Result, StoreError } from "@/types/store";

export type ApiError =
  | StoreError
  | "unsupported_media_type"
  | "payload_too_large"
  | "not_joined"
  | "not_logged_in"
  | "wrong_pin"
  | "wrong_screen"
  | "restaurant_not_found"
  | "not_signed_in"
  | "invalid_slug"
  | "slug_taken"
  | "too_many_restaurants"
  | "too_many_device_tabs";

/**
 * Resposta de um serviço da API, sem depender do Next: os Route Handlers só a convertem.
 * `customer`/`staff` presentes mandam gravar (objeto) ou apagar (`null`) o cookie.
 */
export type ApiResult = {
  status: number;
  body: unknown;
  /** JSON já em pedaços, no lugar de `body`: o que é grande sai aos poucos, sem ficar inteiro na memória. */
  stream?: AsyncIterable<string>;
  customer?: CustomerIdentity | null;
  staff?: StaffIdentity | null;
};

const STATUS: Record<ApiError, number> = {
  invalid_input: 400,
  invalid_slug: 400,
  not_signed_in: 401,
  slug_taken: 409,
  too_many_restaurants: 409,
  empty: 400,
  invalid_parts: 400,
  duplicate_tab: 400,
  unknown_tab: 400,
  owner_required: 400,
  wrong_code: 401,
  wrong_pin: 401,
  not_joined: 401,
  not_logged_in: 401,
  forbidden: 403,
  wrong_screen: 403,
  not_found: 404,
  restaurant_not_found: 404,
  invalid_transition: 409,
  session_closed: 409,
  tab_closed: 409,
  order_already_sent: 409,
  bill_changed: 409,
  split_paid: 409,
  cancel_paid: 409,
  tab_shared: 409,
  team_full: 409,
  item_unavailable: 409,
  cannot_close: 409,
  items_undelivered: 409,
  already_open: 409,
  category_not_empty: 409,
  duplicate_label: 409,
  floor_full: 409,
  table_in_use: 409,
  too_many_tabs: 409,
  table_full: 409,
  too_many_device_tabs: 409,
  too_many_calls: 409,
  call_too_soon: 429,
  too_many_recent_calls: 429,
  too_many_recent_orders: 429,
  table_calls_limit: 429,
  menu_full: 409,
  conflict: 409,
  unsupported_media_type: 415,
  payload_too_large: 413,
  locked: 429,
};

/** Texto do bloqueio do código da mesa, com o tempo por extenso ("5 minutos"). */
export const joinLockedMessage = (wait: string) => `Muitas tentativas. Espere ${wait} e peça ajuda ao garçom.`;

/** Mensagem para a pessoa ver na tela. */
export const ERROR_MESSAGES: Record<ApiError, string> = {
  invalid_input: "Confira os dados e tente de novo.",
  empty: "Escolha pelo menos uma comanda.",
  invalid_parts: "As partes precisam ser números inteiros de 1 a 10.",
  duplicate_tab: "Cada comanda aparece uma vez só na divisão.",
  unknown_tab: "Só dá para dividir com comandas abertas desta mesa.",
  owner_required: "Quem pediu o item continua na divisão. Para passar o item inteiro para outra comanda, chame o garçom.",
  wrong_code: "Código errado. Confira com o garçom.",
  wrong_pin: "PIN errado.",
  wrong_screen: "Este PIN não dá acesso a esta tela. Use a tela do seu papel.",
  not_joined: "Entre na mesa com o código do garçom.",
  not_logged_in: "Entre com o PIN da equipe.",
  forbidden: "Você não pode fazer isso.",
  not_found: "Não encontrado.",
  restaurant_not_found: "Restaurante não encontrado. Confira o endereço.",
  not_signed_in: "Entre na sua conta para continuar.",
  invalid_slug: "O endereço usa de 3 a 40 letras minúsculas, números e hífens (ex.: cantina-do-ze).",
  slug_taken: "Esse endereço já está em uso. Escolha outro.",
  too_many_restaurants: "Cada conta pode ter até 3 restaurantes por enquanto.",
  invalid_transition: "Isso não pode ser feito agora.",
  session_closed: "Esta mesa já foi fechada.",
  tab_closed: "Esta comanda não aceita novos pedidos.",
  order_already_sent:
    "O pedido que você tentou enviar antes já chegou. Veja em Pedidos o que já foi e deixe aqui só o que falta antes de enviar.",
  bill_changed: "A conta mudou enquanto você recebia. Confira o total novo antes de marcar como paga.",
  split_paid: "Parte deste item já foi paga, então a divisão dele não muda mais.",
  cancel_paid: "Este item já foi pago, inteiro ou em parte. Para cancelar, fale com o garçom.",
  tab_shared:
    "Esta comanda divide um item com outra. Em “Ver comanda”, deixe o item só com quem pediu ou cancele o item, e depois cancele a comanda.",
  team_full: `A equipe chegou ao limite de ${LIMITS.staffMembers} pessoas. Desative e remova quem já saiu antes de cadastrar outra.`,
  item_unavailable: "Um dos itens acabou de esgotar.",
  cannot_close: "Ainda há comandas sem pagar.",
  items_undelivered: "Ainda há itens que não chegaram à mesa. Confira quantos faltam e confirme antes de fechar.",
  already_open: "Esta mesa já está aberta.",
  category_not_empty: "Mova ou exclua os itens da categoria antes de excluí-la.",
  duplicate_label: "Já existe uma mesa com esse nome.",
  floor_full: "O salão chegou ao limite de 100 mesas ou 150 pontos no mapa.",
  table_in_use: "Esta mesa está aberta. Feche a mesa antes de tirá-la do salão.",
  too_many_tabs: `Esta mesa chegou ao limite de ${LIMITS.openTabsPerSession} comandas abertas pelo celular. Chame o garçom.`,
  table_full: `Esta mesa chegou ao limite de ${LIMITS.openTabsPerSessionStaff} comandas abertas. Feche ou cancele uma antes de abrir outra.`,
  too_many_device_tabs: `Este celular já tem ${LIMITS.openTabsPerDevice} comandas abertas. Para abrir outra, chame o garçom.`,
  too_many_calls: "Você já tem chamados esperando o garçom. Aguarde ele chegar.",
  call_too_soon: `Você acabou de chamar o garçom. Espere ${LIMITS.callIntervalSeconds} segundos antes de chamar de novo.`,
  too_many_recent_calls: `Você já chamou o garçom ${LIMITS.callsPerTabWindow} vezes nos últimos ${LIMITS.callWindowMinutes} minutos e ele já foi avisado. Espere alguns minutos antes de chamar de novo.`,
  too_many_recent_orders: `Esta comanda já fez ${LIMITS.ordersPerTabWindow} pedidos nos últimos ${LIMITS.orderWindowMinutes} minutos. Espere alguns minutos ou chame o garçom.`,
  table_calls_limit: `Esta mesa já chamou o garçom ${LIMITS.callsPerSessionWindow} vezes nos últimos ${LIMITS.callWindowMinutes} minutos e ele já foi avisado. Espere alguns minutos antes de chamar de novo.`,
  menu_full: "O cardápio chegou ao limite de 30 categorias ou 300 itens.",
  conflict: "Outra pessoa fez uma mudança ao mesmo tempo. Tente de novo.",
  unsupported_media_type: "Envie os dados em JSON.",
  payload_too_large: "O envio é grande demais. Diminua o texto e tente de novo.",
  locked: joinLockedMessage("alguns minutos"),
};

export const error = (code: ApiError, extra: Partial<ApiResult> = {}): ApiResult => ({
  status: STATUS[code],
  body: { error: code, message: ERROR_MESSAGES[code] },
  ...extra,
});

/**
 * Bloqueio por excesso de erros (código da mesa, PIN da equipe). Com `retryAt` (ms), a mensagem
 * diz o tempo exato de espera e a resposta leva `retryAfter` (segundos), para a tela mostrar
 * também a hora em que libera. Sem ele (não deveria acontecer), fica "alguns minutos".
 */
export const lockedError = (
  retryAt: number | null | undefined,
  now: number,
  message: (wait: string) => string = joinLockedMessage,
): ApiResult => {
  if (retryAt === null || retryAt === undefined || retryAt <= now) {
    return { status: STATUS.locked, body: { error: "locked", message: message("alguns minutos") } };
  }
  const retryAfter = secondsUntil(retryAt, now);
  return {
    status: STATUS.locked,
    body: { error: "locked", message: message(waitText(retryAfter)), retryAfter },
  };
};

export const success = (body: unknown, extra: Partial<ApiResult> = {}): ApiResult => ({
  status: 200,
  body,
  ...extra,
});

/** Resposta grande: o texto do JSON, gerado aos poucos (o limite de tamanho da hospedagem é da resposta inteira). */
export const streamed = (stream: AsyncIterable<string>): ApiResult => ({ status: 200, body: null, stream });

/** Os itens de uma lista JSON (sem os colchetes), um pedaço por lote. */
export const jsonItems = async function* <T>(batches: AsyncIterable<T[]>) {
  let first = true;
  for await (const batch of batches) {
    if (batch.length === 0) continue;
    yield (first ? "" : ",") + batch.map((entry) => JSON.stringify(entry)).join(",");
    first = false;
  }
};

/**
 * O texto fixo do começo junto do primeiro pedaço com dados. Sozinho, ele saía antes da primeira leitura
 * do banco, e uma falha nela já pegava a resposta como 200 (ver `respond`).
 */
export const withHead = async function* (head: string, chunks: AsyncIterable<string>) {
  let pending = head;
  for await (const chunk of chunks) {
    yield pending + chunk;
    pending = "";
  }
  if (pending) yield pending;
};

/** Converte o resultado do store: valor vira 200, erro vira o status correspondente. */
export const fromResult = <T>(
  result: Result<T>,
  map: (value: T) => unknown = (value) => value,
): ApiResult => (result.ok ? success(map(result.value)) : error(result.error));
