import { isPartlyPaid } from "@/lib/billing";
import { checkItemTransition, checkTabTransition } from "@/lib/transitions";
import type { CancelReason, ItemStatus, Order, OrderItem, Role, Tab } from "@/types/domain";

/** Regras de cancelar e recusar: as telas montam os botões com as mesmas funções que o store confere. */

/** Motivos da equipe para cancelar um item ou uma comanda. */
export const CANCEL_REASONS: readonly CancelReason[] = [
  "out_of_stock",
  "wrong_order",
  "changed_mind",
  "dish_problem",
  "other",
];

/** Motivos para recusar o primeiro pedido de uma comanda (nada foi preparado ainda). */
export const REFUSAL_REASONS: readonly CancelReason[] = [
  "not_at_table",
  "out_of_stock",
  "wrong_order",
  "changed_mind",
  "other",
];

/** A cozinha só recusa por um motivo: acabou. */
export const KITCHEN_REASON: CancelReason = "out_of_stock";

/** O preparo já começou (ou acabou): daí em diante, só o gerente cancela. */
const hasStarted = (status: ItemStatus) =>
  status === "preparing" || status === "ready" || status === "picked_up" || status === "delivered";

/** Motivos que a tela oferece: "problema no prato" só faz sentido depois que o preparo começou. */
export const reasonsFor = (statuses: ItemStatus[]) =>
  CANCEL_REASONS.filter((reason) => reason !== "dish_problem" || statuses.some(hasStarted));

/** O motivo vale para este papel. O cliente cancela sem dizer o motivo. */
export const isReasonAllowed = (reason: unknown, role: Role) => {
  if (role === "customer") return reason === undefined;
  if (role === "kitchen") return reason === KITCHEN_REASON;
  return CANCEL_REASONS.includes(reason as CancelReason);
};

export type CancelCheck =
  | "ok"
  /** Já cancelado, ou fechado de outro jeito. */
  | "invalid_transition"
  | "forbidden"
  /** Alguma parte já foi paga: o gerente desfaz o pagamento antes. */
  | "cancel_paid"
  /** A comanda divide um item com outra: a conta da outra pessoa mudaria sem ela saber. */
  | "tab_shared";

export const checkItemCancel = (
  item: Pick<OrderItem, "status" | "shares">,
  tabs: Pick<Tab, "id" | "status">[],
  role: Role,
): CancelCheck => {
  const check = checkItemTransition(item.status, "canceled", role);
  if (!check.ok) return check.error;
  return isPartlyPaid(item, tabs) ? "cancel_paid" : "ok";
};

type TabContext = { orders: Pick<Order, "id" | "tabId">[]; items: OrderItem[] };

/** Itens que a comanda pediu (inclusive os divididos com outras). */
export const itemsOrderedBy = ({ orders, items }: TabContext, tabId: string) => {
  const orderIds = new Set(orders.filter((order) => order.tabId === tabId).map((order) => order.id));
  return items.filter((item) => orderIds.has(item.orderId));
};

/** O garçom cancela a comanda enquanto nada dela começou a ser preparado; depois, só o gerente. */
export const checkTabCancel = (context: TabContext, tab: Pick<Tab, "id" | "status">, role: Role): CancelCheck => {
  const check = checkTabTransition(tab.status, "canceled", role);
  if (!check.ok) return check.error;
  const own = itemsOrderedBy(context, tab.id).filter((item) => item.status !== "canceled");
  if (role !== "manager" && own.some((item) => hasStarted(item.status))) return "forbidden";
  // Pediu e outra comanda paga uma parte, ou paga uma parte do que outra pediu.
  const given = own.some((item) => item.shares.some((share) => share.tabId !== tab.id));
  const received = context.items.some(
    (item) => item.status !== "canceled" && !own.includes(item) && item.shares.some((share) => share.tabId === tab.id),
  );
  return given || received ? "tab_shared" : "ok";
};

/** O item cancelado, com quem cancelou, por quê e em que ponto ele estava. */
export const cancelItem = (item: OrderItem, by: Role, reason: CancelReason | undefined, at: string): OrderItem => ({
  ...item,
  status: "canceled",
  updatedAt: at,
  timeline: { ...item.timeline, canceled: at },
  cancellation: { by, from: item.status, ...(reason && { reason }) },
});

/** Item recusado pela cozinha que ninguém avisou à mesa ainda. */
export const needsTelling = (item: Pick<OrderItem, "cancellation">) =>
  item.cancellation?.by === "kitchen" && item.cancellation.toldAt === undefined;
