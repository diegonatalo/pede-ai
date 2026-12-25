import { describe, expect, it } from "vitest";
import { RESTAURANT, TABLES } from "@/lib/seed-data";
import {
  activeCalls,
  canceledInKitchen,
  kitchenQueue,
  minutesSince,
  pendingApprovals,
  pickupQueue,
  refusedByKitchen,
  statusSince,
  tableBoard,
  waiterAttention,
} from "@/lib/selectors";
import { createMemoryStore } from "@/lib/store/memory";
import type { ItemStatus, OrderItem, Tab, WaiterCall } from "@/types/domain";
import type { Result, SessionSnapshot } from "@/types/store";

const at = (minute: number) => `2026-11-18T20:${String(minute).padStart(2, "0")}:00.000Z`;

const tab = (id: string, approved: boolean, status: Tab["status"] = "open"): Tab => ({
  id,
  sessionId: `s-${id}`,
  customerName: id.toUpperCase(),
  peopleCount: 1,
  status,
  approved,
  createdAt: at(0),
});

const item = (id: string, tabId: string, status: ItemStatus, minute: number, price = 1000): OrderItem => ({
  id,
  orderId: `o-${tabId}`,
  menuItemId: id,
  nameSnapshot: id,
  unitPriceCents: price,
  quantity: 1,
  station: "kitchen",
  status,
  shares: [{ tabId, parts: 1 }],
  updatedAt: at(minute),
  timeline: {},
});

const call = (id: string, tabId: string, status: WaiterCall["status"], minute: number): WaiterCall => ({
  id,
  sessionId: "s",
  tabId,
  reason: "question",
  status,
  createdAt: at(minute),
});

const session = (tableIndex: number, tabs: Tab[], items: OrderItem[], calls: WaiterCall[] = []): SessionSnapshot => ({
  session: {
    id: `sessao-${tableIndex}`,
    restaurantId: "demo",
    tableId: TABLES[tableIndex].id,
    status: "open",
    openedAt: at(0),
  },
  table: TABLES[tableIndex],
  tabs,
  orders: tabs.map((entry) => ({ id: `o-${entry.id}`, sessionId: `sessao-${tableIndex}`, tabId: entry.id, createdAt: at(0) })),
  items,
  calls,
});

// Mesa 1: Ana esperando confirmação, Bia já confirmada com um item pronto.
// Mesa 3: Caio com um item a caminho, um chamado aberto e a conta pedida.
const sessions = [
  session(0, [tab("ana", false), tab("bia", true)], [
    item("chope", "ana", "awaiting_approval", 5),
    item("risoto", "bia", "ready", 3),
    item("agua", "bia", "delivered", 1),
  ]),
  session(2, [tab("caio", true, "bill_requested")], [item("vinho", "caio", "picked_up", 2, 12900)], [
    call("c1", "caio", "open", 4),
    call("c2", "caio", "resolved", 1),
  ]),
];

describe("pendingApprovals", () => {
  it("lista comandas não confirmadas que têm itens esperando", () => {
    const requests = pendingApprovals(sessions);
    expect(requests.map((request) => request.tab.id)).toEqual(["ana"]);
    expect(requests[0].items.map((entry) => entry.id)).toEqual(["chope"]);
  });

  it("ignora comanda não confirmada sem pedido", () => {
    expect(pendingApprovals([session(1, [tab("zé", false)], [])])).toEqual([]);
  });
});

describe("pickupQueue", () => {
  it("traz prontos e a caminho, do mais antigo para o mais novo", () => {
    const queue = pickupQueue(sessions);
    expect(queue.map((entry) => [entry.item.id, entry.table.label, entry.tabName])).toEqual([
      ["vinho", "Mesa 3", "CAIO"],
      ["risoto", "Mesa 1", "BIA"],
    ]);
  });
});

describe("activeCalls", () => {
  it("traz só os chamados não resolvidos, com a mesa e a comanda", () => {
    expect(activeCalls(sessions).map((entry) => [entry.call.id, entry.table.label, entry.tabName])).toEqual([
      ["c1", "Mesa 3", "CAIO"],
    ]);
  });
});

describe("waiterAttention", () => {
  it("soma confirmações, itens prontos e chamados abertos", () => {
    // ana (confirmação) + risoto (pronto) + c1 (chamado); o vinho já está a caminho.
    expect(waiterAttention(sessions)).toBe(3);
    expect(waiterAttention([])).toBe(0);
  });
});

describe("tableBoard", () => {
  it("resume cada mesa do salão", () => {
    const board = tableBoard(TABLES, sessions, RESTAURANT, { "sessao-0": "1234" });
    expect(board).toHaveLength(TABLES.length);

    const first = board[0];
    expect(first).toMatchObject({ joinCode: "1234", needsApproval: true, billRequested: false, canClose: false });
    // Ana: chope 1000 + 10% = 1100. Bia: risoto 1000 + água 1000 + 10% = 2200.
    expect(first.bills.map((bill) => bill.totalCents)).toEqual([1100, 2200]);
    expect(first.totalCents).toBe(3300);

    expect(board[1].session).toBeUndefined();
    expect(board[1]).toMatchObject({ totalCents: 0, canClose: false });
    expect(board[2]).toMatchObject({ billRequested: true, needsApproval: false, totalCents: 14190 });
  });

  it("deixa fechar quando todas as comandas estão pagas", () => {
    const paid = session(4, [tab("lia", true, "paid")], [item("cafe", "lia", "delivered", 1)]);
    expect(tableBoard(TABLES, [paid], RESTAURANT, {})[4]).toMatchObject({ canClose: true, undelivered: 0 });
  });

  it("conta os itens que ainda não chegaram à mesa, sem os entregues e os cancelados", () => {
    const paid = session(4, [tab("lia", true, "paid")], [
      item("cafe", "lia", "delivered", 1),
      item("risoto", "lia", "preparing", 2),
      item("chope", "lia", "awaiting_approval", 3),
      item("pudim", "lia", "canceled", 4),
    ]);
    expect(tableBoard(TABLES, [paid], RESTAURANT, {})[4]).toMatchObject({ canClose: true, undelivered: 2 });
  });
});

describe("kitchenQueue", () => {
  const bar = (entry: OrderItem): OrderItem => ({ ...entry, station: "bar" });
  const kitchenSessions = [
    session(0, [tab("ana", true)], [
      item("risoto", "ana", "preparing", 4),
      bar(item("chope", "ana", "sent", 6)),
      item("lasanha", "ana", "sent", 2),
      item("agua", "ana", "delivered", 1),
      item("pudim", "ana", "awaiting_approval", 1),
    ]),
    session(2, [tab("caio", true)], [item("nhoque", "caio", "sent", 5), item("bruschetta", "caio", "ready", 3)]),
  ];

  it("separa em colunas, do mais antigo para o mais novo, com mesa e comanda", () => {
    const queue = kitchenQueue(kitchenSessions, "all");
    expect(queue.sent.map((ticket) => ticket.item.id)).toEqual(["lasanha", "nhoque", "chope"]);
    expect(queue.preparing.map((ticket) => [ticket.item.id, ticket.table.label, ticket.tabName])).toEqual([
      ["risoto", "Mesa 1", "ANA"],
    ]);
    expect(queue.ready.map((ticket) => ticket.item.id)).toEqual(["bruschetta"]);
  });

  it("filtra por estação e deixa de fora o que não é da cozinha", () => {
    expect(kitchenQueue(kitchenSessions, "bar").sent.map((ticket) => ticket.item.id)).toEqual(["chope"]);
    const kitchen = kitchenQueue(kitchenSessions, "kitchen");
    const ids = [...kitchen.sent, ...kitchen.preparing, ...kitchen.ready].map((ticket) => ticket.item.id);
    expect(ids).not.toContain("chope");
    expect(ids).not.toContain("agua");
    expect(ids).not.toContain("pudim");
  });
});

describe("itens cancelados", () => {
  const canceled = (id: string, minute: number, cancellation: NonNullable<OrderItem["cancellation"]>): OrderItem => ({
    ...item(id, "ana", "canceled", minute),
    timeline: { canceled: at(minute) },
    cancellation,
  });
  const items = [
    canceled("lasanha", 4, { by: "kitchen", from: "sent", reason: "out_of_stock" }),
    canceled("nhoque", 2, { by: "kitchen", from: "sent", reason: "out_of_stock" }),
    canceled("avisado", 1, { by: "kitchen", from: "sent", reason: "out_of_stock", toldAt: at(3) }),
    canceled("risoto", 5, { by: "manager", from: "preparing", reason: "changed_mind" }),
    { ...canceled("chope", 6, { by: "manager", from: "ready", reason: "changed_mind" }), station: "bar" as const },
    canceled("cafe", 6, { by: "customer", from: "sent" }),
  ];
  const ids = (entries: { item: OrderItem }[]) => entries.map((entry) => entry.item.id);

  it("o garçom vê os que a cozinha recusou até avisar a mesa, e eles contam na aba", () => {
    const open = [session(0, [tab("ana", true)], items)];
    expect(ids(refusedByKitchen(open))).toEqual(["nhoque", "lasanha"]);
    expect(waiterAttention(open)).toBe(2);
    expect(refusedByKitchen([session(0, [tab("ana", true, "canceled")], items)])).toEqual([]);
  });

  it("a cozinha vê os que já estavam em preparo ou prontos, do mais novo para o mais antigo", () => {
    const open = [session(0, [tab("ana", true)], items)];
    expect(ids(canceledInKitchen(open, "all"))).toEqual(["chope", "risoto"]);
    expect(ids(canceledInKitchen(open, "kitchen"))).toEqual(["risoto"]);
  });
});

describe("dividir um item", () => {
  it("não muda o lugar dele na fila da cozinha, na retirada nem na confirmação", async () => {
    let minute = 0;
    const store = createMemoryStore({ now: () => new Date(Date.parse(at(0)) + minute * 60_000) });
    const unwrap = <T,>(result: Result<T>): T => {
      if (!result.ok) throw new Error(result.error);
      return result.value;
    };
    const opened = unwrap(await store.openSession("mesa-1", "123456", "waiter"));
    const tabs: Tab[] = [];
    for (const customerName of ["Ana", "Bia"]) {
      tabs.push(unwrap(await store.createTab({ sessionId: opened.id, customerName, peopleCount: 1 }, "customer")));
    }
    const items: OrderItem[] = [];
    for (const { id } of tabs) {
      minute += 1;
      items.push(...unwrap(await store.placeOrder({ tabId: id, lines: [{ menuItemId: "risoto", quantity: 1 }] }, "customer")).items);
    }
    const [first, second] = items.map((entry) => entry.id);
    const split = async () => {
      minute += 1;
      unwrap(await store.setItemShares(first, tabs.map(({ id }) => ({ tabId: id, parts: 1 })), "customer"));
      return store.listOpenSessions();
    };
    const move = async (to: ItemStatus, actor: "kitchen" | "waiter") => {
      for (const id of [first, second]) {
        minute += 1;
        unwrap(await store.setItemStatus(id, to, actor));
      }
    };

    expect(pendingApprovals(await split()).map((request) => request.tab.id)).toEqual(tabs.map(({ id }) => id));
    for (const { id } of tabs) {
      minute += 1;
      unwrap(await store.approveTab(id, "waiter"));
    }
    expect(kitchenQueue(await split(), "all").sent.map((ticket) => ticket.item.id)).toEqual([first, second]);
    await move("preparing", "kitchen");
    expect(kitchenQueue(await split(), "all").preparing.map((ticket) => ticket.item.id)).toEqual([first, second]);
    await move("ready", "kitchen");
    const ready = await split();
    expect(kitchenQueue(ready, "all").ready.map((ticket) => ticket.item.id)).toEqual([first, second]);
    expect(pickupQueue(ready).map((entry) => entry.item.id)).toEqual([first, second]);
    // A espera também conta da entrada no estado, e não da divisão.
    const [{ item: oldest }] = pickupQueue(ready);
    expect(statusSince(oldest)).toBe(oldest.timeline.ready);
    expect(statusSince(oldest) < oldest.updatedAt).toBe(true);
  });
});

describe("minutesSince", () => {
  it("conta minutos inteiros e não fica negativo", () => {
    const now = Date.parse(at(10));
    expect(minutesSince(at(3), now)).toBe(7);
    expect(minutesSince(at(10), now)).toBe(0);
    expect(minutesSince(at(12), now)).toBe(0);
  });
});
