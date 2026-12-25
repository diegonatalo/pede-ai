import { computeSessionBills, type TabBill } from "@/lib/billing";
import { needsTelling } from "@/lib/cancellation";
import { canCloseSession } from "@/lib/transitions";
import type { OrderItem, Restaurant, Station, Tab, Table, WaiterCall } from "@/types/domain";
import type { SessionSnapshot } from "@/types/store";

/** Filas das telas da equipe, montadas a partir das mesas abertas. Funções puras. */

const tabOf = (session: SessionSnapshot, item: OrderItem): Tab | undefined => {
  const order = session.orders.find((entry) => entry.id === item.orderId);
  return session.tabs.find((tab) => tab.id === order?.tabId);
};

/**
 * Quando o item entrou no estado em que está. Não é o `updatedAt`: dividir o item também muda o
 * `updatedAt`, e não pode mudar o lugar dele na fila nem zerar a espera.
 */
export const statusSince = (item: Pick<OrderItem, "status" | "timeline" | "updatedAt">) =>
  item.timeline[item.status] ?? item.updatedAt;

export type ApprovalRequest = { session: SessionSnapshot; tab: Tab; items: OrderItem[] };

/** Comandas com primeiro pedido esperando o garçom, da mais antiga para a mais nova. */
export const pendingApprovals = (sessions: SessionSnapshot[]): ApprovalRequest[] =>
  sessions
    .flatMap((session) =>
      session.tabs
        .filter((tab) => !tab.approved)
        .map((tab) => ({
          session,
          tab,
          items: session.items.filter(
            (item) => item.status === "awaiting_approval" && tabOf(session, item)?.id === tab.id,
          ),
        })),
    )
    .filter((request) => request.items.length > 0)
    .sort((a, b) => statusSince(a.items[0]).localeCompare(statusSince(b.items[0])));

export type PickupEntry = { table: Table; tabName: string; item: OrderItem };

/** Itens prontos no balcão e itens a caminho, do que ficou pronto há mais tempo. */
export const pickupQueue = (sessions: SessionSnapshot[]): PickupEntry[] =>
  sessions
    .flatMap((session) =>
      session.items
        .filter((item) => item.status === "ready" || item.status === "picked_up")
        .map((item) => ({ table: session.table, tabName: tabOf(session, item)?.customerName ?? "", item })),
    )
    .sort((a, b) => statusSince(a.item).localeCompare(statusSince(b.item)));

/** Itens que a cozinha recusou e que ninguém avisou à mesa ainda, do mais antigo para o mais novo. */
export const refusedByKitchen = (sessions: SessionSnapshot[]): PickupEntry[] =>
  sessions
    .flatMap((session) =>
      session.items
        .filter((item) => needsTelling(item) && tabOf(session, item)?.status !== "canceled")
        .map((item) => ({ table: session.table, tabName: tabOf(session, item)?.customerName ?? "", item })),
    )
    .sort((a, b) => statusSince(a.item).localeCompare(statusSince(b.item)));

export type CallEntry = { table: Table; tabName?: string; call: WaiterCall };

/** Chamados ainda não resolvidos, do mais antigo para o mais novo. */
export const activeCalls = (sessions: SessionSnapshot[]): CallEntry[] =>
  sessions
    .flatMap((session) =>
      session.calls
        .filter((call) => call.status !== "resolved")
        .map((call) => ({
          table: session.table,
          tabName: session.tabs.find((tab) => tab.id === call.tabId)?.customerName,
          call,
        })),
    )
    .sort((a, b) => a.call.createdAt.localeCompare(b.call.createdAt));

/** Quantas coisas pedem a atenção do garçom agora (para o aviso sonoro e o selo da aba). */
export const waiterAttention = (sessions: SessionSnapshot[]) =>
  pendingApprovals(sessions).length +
  refusedByKitchen(sessions).length +
  pickupQueue(sessions).filter((entry) => entry.item.status === "ready").length +
  activeCalls(sessions).filter((entry) => entry.call.status === "open").length;

export type TableSummary = {
  table: Table;
  session?: SessionSnapshot;
  joinCode?: string;
  bills: TabBill[];
  totalCents: number;
  billRequested: boolean;
  needsApproval: boolean;
  canClose: boolean;
  /** Itens que ainda não chegaram à mesa: fechar agora tira eles da fila da cozinha. */
  undelivered: number;
};

/** Situação de cada mesa do salão, na ordem do cadastro. */
export const tableBoard = (
  tables: Table[],
  sessions: SessionSnapshot[],
  restaurant: Pick<Restaurant, "serviceFeePercent" | "couvertCents">,
  joinCodes: Record<string, string>,
): TableSummary[] =>
  tables.map((table) => {
    const session = sessions.find((entry) => entry.table.id === table.id);
    if (!session) {
      return { table, bills: [], totalCents: 0, billRequested: false, needsApproval: false, canClose: false, undelivered: 0 };
    }
    const { bills, totalCents } = computeSessionBills(session.tabs, session.items, restaurant);
    return {
      table,
      session,
      joinCode: joinCodes[session.session.id],
      bills,
      totalCents,
      billRequested: session.tabs.some((tab) => tab.status === "bill_requested"),
      needsApproval: pendingApprovals([session]).length > 0,
      canClose: canCloseSession(session.tabs),
      undelivered: session.items.filter(({ status }) => status !== "delivered" && status !== "canceled").length,
    };
  });

export type StationFilter = Station | "all";

export type KitchenTicket = { table: Table; tabName: string; item: OrderItem };

export type KitchenQueue = { sent: KitchenTicket[]; preparing: KitchenTicket[]; ready: KitchenTicket[] };

/**
 * Fila da cozinha ou do bar em três colunas, do item que espera há mais tempo.
 * Itens aguardando o garçom ainda não chegam aqui; entregues e cancelados saem.
 */
export const kitchenQueue = (sessions: SessionSnapshot[], station: StationFilter): KitchenQueue => {
  const queue: KitchenQueue = { sent: [], preparing: [], ready: [] };
  for (const session of sessions) {
    for (const item of session.items) {
      if (station !== "all" && item.station !== station) continue;
      if (item.status !== "sent" && item.status !== "preparing" && item.status !== "ready") continue;
      queue[item.status].push({ table: session.table, tabName: tabOf(session, item)?.customerName ?? "", item });
    }
  }
  for (const column of Object.values(queue)) {
    column.sort((a, b) => statusSince(a.item).localeCompare(statusSince(b.item)));
  }
  return queue;
};

/** Por quanto tempo a cozinha vê o aviso de um item cancelado no meio do preparo. */
export const CANCELED_NOTICE_MINUTES = 5;

/**
 * Itens cancelados quando já estavam em preparo ou prontos no balcão, do mais novo para o mais
 * antigo: sem o aviso, o cartão só sumia da fila, e a cozinha podia terminar o prato à toa.
 */
export const canceledInKitchen = (sessions: SessionSnapshot[], station: StationFilter): KitchenTicket[] =>
  sessions
    .flatMap((session) =>
      session.items
        .filter(
          ({ status, cancellation, station: itemStation }) =>
            status === "canceled" &&
            (cancellation?.from === "preparing" || cancellation?.from === "ready") &&
            (station === "all" || itemStation === station),
        )
        .map((item) => ({ table: session.table, tabName: tabOf(session, item)?.customerName ?? "", item })),
    )
    .sort((a, b) => statusSince(b.item).localeCompare(statusSince(a.item)));

/** Minutos inteiros desde `iso` (0 se for no futuro). */
export const minutesSince = (iso: string, nowMs: number) =>
  Math.max(0, Math.floor((nowMs - Date.parse(iso)) / 60_000));
