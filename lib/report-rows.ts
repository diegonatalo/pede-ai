import { computeTabBill } from "@/lib/billing";
import { cancellationLabel, ITEM_STATUS_LABEL, STATION_LABEL, TAB_STATUS_LABEL } from "@/lib/labels";
import type { Cents, Restaurant } from "@/types/domain";
import type { SessionSnapshot } from "@/types/store";

/** Uma linha por item pedido (inclusive cancelados, marcados como tal). */
export type ItemRow = {
  orderedAt: string;
  table: string;
  tab: string;
  item: string;
  station: string;
  quantity: number;
  unitPriceCents: Cents;
  totalCents: Cents;
  status: string;
  /** Vazio nos itens que não foram cancelados. */
  cancelReason: string;
};

/** Uma linha por comanda, com a conta (itens, taxa, couvert e total). */
export type TabRow = {
  openedAt: string;
  table: string;
  tab: string;
  people: number;
  status: string;
  itemsCents: Cents;
  serviceFeeCents: Cents;
  couvertCents: Cents;
  totalCents: Cents;
};

const NO_CHARGE = { serviceFeePercent: 0, couvertCents: 0 };

/** Planilhas do relatório: uma linha por item, ou uma por comanda. */
export type SheetRows = { items: ItemRow; tabs: TabRow };
export type SheetKind = keyof SheetRows;

const itemRows = ({ session, table, tabs, orders, items }: SessionSnapshot): ItemRow[] => {
  const orderOf = new Map(orders.map((order) => [order.id, order]));
  const tabName = new Map(tabs.map((tab) => [tab.id, tab.customerName]));
  return items.map((item) => {
    const order = orderOf.get(item.orderId);
    return {
      orderedAt: order?.createdAt ?? session.openedAt,
      table: table.label,
      tab: (order && tabName.get(order.tabId)) ?? "",
      item: item.nameSnapshot,
      station: STATION_LABEL[item.station],
      quantity: item.quantity,
      unitPriceCents: item.unitPriceCents,
      totalCents: item.status === "canceled" ? 0 : item.unitPriceCents * item.quantity,
      status: ITEM_STATUS_LABEL[item.status],
      cancelReason: item.status === "canceled" ? cancellationLabel(item.cancellation) : "",
    };
  });
};

type Fees = Pick<Restaurant, "serviceFeePercent" | "couvertCents">;

const tabRows = ({ session, table, tabs, items }: SessionSnapshot, restaurant: Fees): TabRow[] =>
  tabs.map((tab) => {
    // Comanda cancelada não cobra nada, nem o couvert.
    const bill = computeTabBill(tab, items, tab.status === "canceled" ? NO_CHARGE : restaurant);
    return {
      openedAt: session.openedAt,
      table: table.label,
      tab: tab.customerName,
      people: tab.peopleCount,
      status: TAB_STATUS_LABEL[tab.status],
      itemsCents: bill.subtotalCents,
      serviceFeeCents: bill.serviceFeeCents,
      couvertCents: bill.couvertCents,
      totalCents: bill.totalCents,
    };
  });

/** Linhas de uma planilha para as mesas dadas, na ordem delas. */
export const sheetRows = (kind: SheetKind, sessions: SessionSnapshot[], restaurant: Fees): (ItemRow | TabRow)[] =>
  sessions.flatMap((session): (ItemRow | TabRow)[] => (kind === "items" ? itemRows(session) : tabRows(session, restaurant)));

const timeOf = (row: ItemRow | TabRow) => ("orderedAt" in row ? row.orderedAt : row.openedAt);

/** Das mais antigas para as mais novas: mesas diferentes pedem ao mesmo tempo. */
export const sortRows = <Row extends ItemRow | TabRow>(rows: Row[]): Row[] =>
  [...rows].sort((a, b) => timeOf(a).localeCompare(timeOf(b)));
