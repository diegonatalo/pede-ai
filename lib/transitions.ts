import type {
  CallStatus,
  ItemStatus,
  OrderItem,
  Restaurant,
  Role,
  Tab,
  TabStatus,
} from "@/types/domain";

/**
 * Regras de mudança de estado: para cada estado, os próximos permitidos e quem pode fazer.
 * Funções puras, usadas pelos dois adaptadores (memória e Postgres) antes de gravar.
 */
type Rules<S extends string> = Record<S, Partial<Record<S, readonly Role[]>>>;

const STAFF = ["waiter", "manager"] as const;

const ITEM_RULES: Rules<ItemStatus> = {
  awaiting_approval: {
    sent: STAFF,
    canceled: ["customer", ...STAFF],
  },
  sent: {
    preparing: ["kitchen", "manager"],
    // A cozinha recusa o que ainda não começou ("acabou").
    canceled: ["customer", "kitchen", ...STAFF],
  },
  preparing: {
    ready: ["kitchen", "manager"],
    // A cozinha começou o item errado e devolve para a fila.
    sent: ["kitchen", "manager"],
    // Com o preparo começado, há comida e dinheiro em jogo: só o gerente cancela.
    canceled: ["manager"],
  },
  ready: {
    picked_up: STAFF,
    // Marcado como pronto sem querer.
    preparing: ["kitchen", "manager"],
    canceled: ["manager"],
  },
  picked_up: {
    delivered: STAFF,
    // O garçom pegou o item da mesa errada e devolve ao balcão.
    ready: STAFF,
    canceled: ["manager"],
  },
  delivered: {
    // Sai da conta (prato com problema, cobrado errado).
    canceled: ["manager"],
  },
  canceled: {},
};

const TAB_RULES: Rules<TabStatus> = {
  open: {
    bill_requested: ["customer", ...STAFF],
    paid: STAFF,
    // O garçom, só enquanto nada começou a ser preparado (ver `checkTabCancel` em lib/cancellation.ts).
    canceled: STAFF,
  },
  bill_requested: {
    // Pediu a conta e resolveu pedir mais alguma coisa.
    open: ["customer", ...STAFF],
    paid: STAFF,
    canceled: STAFF,
  },
  paid: {
    // Marcada como paga por engano. Volta para a conta pedida, e não para aberta: falta receber.
    bill_requested: ["manager"],
  },
  canceled: {},
};

const CALL_RULES: Rules<CallStatus> = {
  open: {
    acknowledged: STAFF,
    // O cliente desiste do chamado; o garçom resolve direto.
    resolved: ["customer", ...STAFF],
  },
  acknowledged: {
    resolved: STAFF,
  },
  resolved: {},
};

export type TransitionResult = { ok: true } | { ok: false; error: "invalid_transition" | "forbidden" };

const check = <S extends string>(rules: Rules<S>, from: S, to: S, role: Role): TransitionResult => {
  // `to` vem da requisição: um nome herdado ("constructor") não é um estado.
  const allowed = Object.hasOwn(rules[from], to) ? rules[from][to] : undefined;
  if (!allowed) return { ok: false, error: "invalid_transition" };
  if (!allowed.includes(role)) return { ok: false, error: "forbidden" };
  return { ok: true };
};

export const checkItemTransition = (from: ItemStatus, to: ItemStatus, role: Role) =>
  check(ITEM_RULES, from, to, role);

export const checkTabTransition = (from: TabStatus, to: TabStatus, role: Role) =>
  check(TAB_RULES, from, to, role);

export const checkCallTransition = (from: CallStatus, to: CallStatus, role: Role) =>
  check(CALL_RULES, from, to, role);

/** Próximos estados que o papel pode escolher (para montar os botões da tela). */
export const nextItemStatuses = (from: ItemStatus, role: Role): ItemStatus[] =>
  (Object.keys(ITEM_RULES[from]) as ItemStatus[]).filter((to) =>
    ITEM_RULES[from][to]?.includes(role),
  );

export const isFinalItemStatus = (status: ItemStatus) =>
  Object.keys(ITEM_RULES[status]).length === 0;

/** Estado com que os itens de um pedido novo nascem. */
export const initialItemStatus = (
  restaurant: Pick<Restaurant, "requireFirstOrderApproval">,
  tab: Pick<Tab, "approved">,
): ItemStatus =>
  restaurant.requireFirstOrderApproval && !tab.approved ? "awaiting_approval" : "sent";

/** A comanda aceita pedidos novos só enquanto está aberta. */
export const canOrder = (tab: Pick<Tab, "status">) => tab.status === "open";

/** A mesa só fecha quando todas as comandas foram pagas ou canceladas. */
export const canCloseSession = (tabs: Pick<Tab, "status">[]) =>
  tabs.every((tab) => tab.status === "paid" || tab.status === "canceled");

/** Itens que ainda não chegaram à mesa: fechar tira eles da fila da cozinha e do bar, sem volta. */
export const undeliveredCount = (items: Pick<OrderItem, "status">[]) =>
  items.filter(({ status }) => status !== "delivered" && status !== "canceled").length;
