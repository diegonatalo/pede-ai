import { percentOf, sumCents } from "@/lib/money";
import type { Cents, ItemShare, OrderItem, PaidBill, Restaurant, Tab } from "@/types/domain";

/**
 * Divide um valor em centavos conforme os pesos, sem perder nem criar centavos.
 * Cada parte recebe o piso da sua fração; os centavos que sobram vão, um por vez,
 * para as primeiras partes. Ex.: 1000 em [1, 1, 1] → [334, 333, 333].
 */
export const allocateCents = (total: Cents, weights: number[]): Cents[] => {
  const weightSum = weights.reduce((sum, weight) => sum + weight, 0);
  if (weightSum <= 0) throw new Error("allocateCents: a soma dos pesos precisa ser positiva");

  const shares = weights.map((weight) => Math.floor((total * weight) / weightSum));
  let leftover = total - sumCents(shares);
  for (let index = 0; leftover > 0; index = (index + 1) % shares.length) {
    if (weights[index] > 0) {
      shares[index] += 1;
      leftover -= 1;
    }
  }
  return shares;
};

/**
 * Partes de uma comanda num item dividido: inteiro de 1 a 10, como na tela de dividir.
 * O servidor repete o limite: sem ele, `[{própria, 1}, {vizinha, 1000000}]` jogava quase todo o
 * item na conta de outra pessoa, e números enormes levavam as contas a `Infinity`/`NaN`.
 */
export const MAX_PARTS = 10;

export type SharesError = "empty" | "invalid_parts" | "duplicate_tab" | "unknown_tab" | "owner_required";

/** Confere a divisão de um item antes de gravar. `null` quando está tudo certo. */
export const validateShares = (shares: ItemShare[], tabIds: string[]): SharesError | null => {
  if (shares.length === 0) return "empty";
  if (shares.some((share) => !Number.isInteger(share.parts) || share.parts < 1 || share.parts > MAX_PARTS)) {
    return "invalid_parts";
  }
  if (new Set(shares.map((share) => share.tabId)).size !== shares.length) return "duplicate_tab";
  const known = new Set(tabIds);
  if (shares.some((share) => !known.has(share.tabId))) return "unknown_tab";
  return null;
};

/** Alguma comanda da divisão já pagou a parte dela neste item. */
export const isPartlyPaid = (item: Pick<OrderItem, "shares">, tabs: Pick<Tab, "id" | "status">[]) =>
  item.shares.some((share) => tabs.some((tab) => tab.id === share.tabId && tab.status === "paid"));

export const itemTotal = (item: Pick<OrderItem, "unitPriceCents" | "quantity">): Cents =>
  item.unitPriceCents * item.quantity;

/** Quanto do item cabe a cada comanda, na ordem das partes. */
export const allocateItem = (item: OrderItem): { tabId: string; amountCents: Cents }[] => {
  const amounts = allocateCents(
    itemTotal(item),
    item.shares.map((share) => share.parts),
  );
  return item.shares.map((share, index) => ({ tabId: share.tabId, amountCents: amounts[index] }));
};

export type BillLine = {
  itemId: string;
  name: string;
  quantity: number;
  /** Partes desta comanda e total de partes do item: 1 de 1 quando não foi dividido. */
  parts: number;
  totalParts: number;
  amountCents: Cents;
  /** O item ainda não chegou à mesa. */
  pending: boolean;
};

export type TabBill = {
  tabId: string;
  lines: BillLine[];
  subtotalCents: Cents;
  serviceFeePercent: number;
  serviceFeeCents: Cents;
  couvertCents: Cents;
  totalCents: Cents;
  pendingCount: number;
};

type BillConfig = Pick<Restaurant, "serviceFeePercent" | "couvertCents">;

/** Cancelado depois do pagamento: fez parte da conta que a pessoa pagou. */
const canceledAfterPayment = (item: OrderItem, paidBill: PaidBill | undefined) =>
  paidBill !== undefined && item.timeline.canceled !== undefined && item.timeline.canceled > paidBill.at;

/**
 * Conta de uma comanda: itens próprios e partes de itens divididos (cancelados ficam de fora),
 * taxa de serviço sobre os itens (0% se a equipe tirou a taxa) e couvert por pessoa (sem taxa). Comanda paga usa os valores
 * gravados no pagamento; as pagas antes de eles existirem seguem calculadas com `config`.
 */
export const computeTabBill = (
  tab: Pick<Tab, "id" | "peopleCount" | "paidBill" | "serviceFeeWaived">,
  items: OrderItem[],
  config: BillConfig,
): TabBill => {
  const lines: BillLine[] = [];

  for (const item of items) {
    const canceled = item.status === "canceled";
    if (canceled && !canceledAfterPayment(item, tab.paidBill)) continue;
    const share = item.shares.find((entry) => entry.tabId === tab.id);
    if (!share) continue;
    const allocation = allocateItem(item).find((entry) => entry.tabId === tab.id);
    lines.push({
      itemId: item.id,
      name: item.nameSnapshot,
      quantity: item.quantity,
      parts: share.parts,
      totalParts: item.shares.reduce((sum, entry) => sum + entry.parts, 0),
      amountCents: allocation?.amountCents ?? 0,
      pending: item.status !== "delivered" && !canceled,
    });
  }

  const pendingCount = lines.filter((line) => line.pending).length;

  if (tab.paidBill) {
    const { subtotalCents, serviceFeePercent, serviceFeeCents, couvertCents, totalCents } = tab.paidBill;
    return { tabId: tab.id, lines, subtotalCents, serviceFeePercent, serviceFeeCents, couvertCents, totalCents, pendingCount };
  }

  const subtotalCents = sumCents(lines.map((line) => line.amountCents));
  const serviceFeePercent = tab.serviceFeeWaived ? 0 : config.serviceFeePercent;
  const serviceFeeCents = percentOf(subtotalCents, serviceFeePercent);
  const couvertCents = config.couvertCents * tab.peopleCount;

  return {
    tabId: tab.id,
    lines,
    subtotalCents,
    serviceFeePercent,
    serviceFeeCents,
    couvertCents,
    totalCents: subtotalCents + serviceFeeCents + couvertCents,
    pendingCount,
  };
};

/** A conta da comanda agora, para gravar junto com o pagamento. */
export const payBill = (tab: Tab, items: OrderItem[], config: BillConfig, at: string): PaidBill => {
  const { subtotalCents, serviceFeePercent, serviceFeeCents, couvertCents, totalCents } = computeTabBill(tab, items, config);
  return { at, subtotalCents, serviceFeePercent, serviceFeeCents, couvertCents, totalCents };
};

/** Contas de todas as comandas da mesa, para o garçom e o gerente. */
export const computeSessionBills = (
  tabs: Pick<Tab, "id" | "peopleCount" | "status" | "paidBill" | "serviceFeeWaived">[],
  items: OrderItem[],
  config: BillConfig,
): { bills: TabBill[]; totalCents: Cents } => {
  const bills = tabs
    .filter((tab) => tab.status !== "canceled")
    .map((tab) => computeTabBill(tab, items, config));
  return { bills, totalCents: sumCents(bills.map((bill) => bill.totalCents)) };
};
