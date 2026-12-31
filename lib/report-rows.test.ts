import { describe, expect, it } from "vitest";
import { sheetRows, sortRows, type ItemRow, type TabRow } from "@/lib/report-rows";
import { createMemoryStore } from "@/lib/store/memory";
import type { Result } from "@/types/store";

const unwrap = <T>(result: Result<T>): T => {
  if (!result.ok) throw new Error(result.error);
  return result.value;
};

describe("sortRows", () => {
  it("põe em ordem de horário os itens de mesas diferentes, sem trocar os do mesmo instante", () => {
    const row = (item: string, orderedAt: string) => ({ item, orderedAt }) as ItemRow;
    const rows = [row("c", "2026-11-20T22:05:00.000Z"), row("a", "2026-11-20T22:01:00.000Z"), row("b", "2026-11-20T22:01:00.000Z")];
    expect(sortRows(rows).map(({ item }) => item)).toEqual(["a", "b", "c"]);
  });
});

describe("sheetRows", () => {
  it("uma linha por item (cancelado sem valor) e uma por comanda, com a conta", async () => {
    let tick = 0;
    const store = createMemoryStore({ now: () => new Date(Date.UTC(2026, 10, 20, 22, tick++)) });
    const session = unwrap(await store.openSession("mesa-2", "123456", "waiter"));
    const ana = unwrap(await store.createTab({ sessionId: session.id, customerName: "Ana", peopleCount: 2 }, "waiter"));
    const { items } = unwrap(
      await store.placeOrder(
        { tabId: ana.id, lines: [{ menuItemId: "chope", quantity: 2 }, { menuItemId: "cafe", quantity: 1 }] },
        "waiter",
      ),
    );
    unwrap(await store.setItemStatus(items[1].id, "canceled", "waiter", "wrong_order"));
    const errada = unwrap(await store.createTab({ sessionId: session.id, customerName: "Errada", peopleCount: 2 }, "waiter"));
    unwrap(await store.cancelTab(errada.id, undefined, "waiter"));
    const [snapshot] = unwrap(await store.listSessionsSince("2000-01-01T00:00:00.000Z", "manager"));
    const fees = { serviceFeePercent: 10, couvertCents: 0 };
    const rows = {
      items: sheetRows("items", [snapshot], fees) as ItemRow[],
      tabs: sheetRows("tabs", [snapshot], fees) as TabRow[],
    };

    expect(rows.items.map(({ item, quantity, totalCents, status, table, tab, station }) => ({ item, quantity, totalCents, status, table, tab, station }))).toEqual([
      { item: "Chope", quantity: 2, totalCents: 2600, status: "Na fila", table: "Mesa 2", tab: "Ana", station: "Bar" },
      { item: "Café espresso", quantity: 1, totalCents: 0, status: "Cancelado", table: "Mesa 2", tab: "Ana", station: "Bar" },
    ]);
    expect(rows.items.map((row) => row.cancelReason)).toEqual(["", "Pedido errado"]);
    // Comanda cancelada não cobra nem o couvert.
    const withCouvert = sheetRows("tabs", [snapshot], { serviceFeePercent: 10, couvertCents: 500 }) as TabRow[];
    expect(withCouvert.map((row) => [row.tab, row.status, row.couvertCents, row.totalCents])).toEqual([
      ["Ana", "Aberta", 1000, 3860],
      ["Errada", "Cancelada", 0, 0],
    ]);
    expect(rows.tabs.slice(0, 1)).toEqual([
      {
        openedAt: session.openedAt,
        table: "Mesa 2",
        tab: "Ana",
        people: 2,
        status: "Aberta",
        itemsCents: 2600,
        serviceFeeCents: 260,
        couvertCents: 0,
        totalCents: 2860,
      },
    ]);
  });
});
