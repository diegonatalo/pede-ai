import { describe, expect, it } from "vitest";
import {
  cancelItem,
  checkItemCancel,
  checkTabCancel,
  isReasonAllowed,
  itemsOrderedBy,
  needsTelling,
  reasonsFor,
} from "@/lib/cancellation";
import type { ItemStatus, OrderItem, Tab } from "@/types/domain";

const AT = "2026-11-18T20:00:00.000Z";

const item = (tabId: string, status: ItemStatus, shares = [{ tabId, parts: 1 }]): OrderItem => ({
  id: `${tabId}-${status}`,
  orderId: `o-${tabId}`,
  menuItemId: "chope",
  nameSnapshot: "Chope",
  unitPriceCents: 1300,
  quantity: 1,
  station: "bar",
  status,
  shares,
  updatedAt: AT,
  timeline: { [status]: AT },
});

const orders = [
  { id: "o-ana", tabId: "ana" },
  { id: "o-bia", tabId: "bia" },
];
const ana = { id: "ana", status: "open" } satisfies Pick<Tab, "id" | "status">;
const both = [
  { tabId: "ana", parts: 1 },
  { tabId: "bia", parts: 1 },
];

describe("checkItemCancel", () => {
  const check = (status: ItemStatus, role: Parameters<typeof checkItemCancel>[2]) => checkItemCancel(item("ana", status), [ana], role);

  it("deixa o garçom, a cozinha e o cliente cancelarem só até o preparo começar", () => {
    for (const role of ["customer", "waiter", "kitchen", "manager"] as const) expect(check("sent", role)).toBe("ok");
    for (const status of ["preparing", "ready", "picked_up", "delivered"] as const) {
      expect(check(status, "manager")).toBe("ok");
      for (const role of ["customer", "waiter", "kitchen"] as const) expect(check(status, role)).toBe("forbidden");
    }
  });

  it("não deixa a cozinha recusar o que ainda espera o garçom", () => {
    expect(check("awaiting_approval", "kitchen")).toBe("forbidden");
    expect(check("awaiting_approval", "waiter")).toBe("ok");
  });

  it("não deixa ninguém cancelar item com parte paga, nem cancelar duas vezes", () => {
    const tabs = [ana, { id: "bia", status: "paid" as const }];
    for (const role of ["customer", "waiter", "manager"] as const) {
      expect(checkItemCancel(item("ana", "sent", both), tabs, role)).toBe("cancel_paid");
    }
    expect(check("canceled", "manager")).toBe("invalid_transition");
  });
});

describe("checkTabCancel", () => {
  const check = (items: OrderItem[], role: "waiter" | "manager" | "customer" | "kitchen", tab: Pick<Tab, "id" | "status"> = ana) =>
    checkTabCancel({ orders, items }, tab, role);

  it("deixa o garçom cancelar enquanto nada começou; depois, só o gerente", () => {
    expect(check([], "waiter")).toBe("ok");
    expect(check([item("ana", "awaiting_approval"), item("ana", "sent"), item("bia", "preparing")], "waiter")).toBe("ok");
    for (const status of ["preparing", "ready", "picked_up", "delivered"] as const) {
      expect(check([item("ana", "sent"), item("ana", status)], "waiter")).toBe("forbidden");
      expect(check([item("ana", "sent"), item("ana", status)], "manager")).toBe("ok");
    }
  });

  it("não conta item já cancelado", () => {
    expect(check([item("ana", "canceled", both)], "waiter")).toBe("ok");
  });

  it("pede para refazer a divisão antes, dos dois lados dela", () => {
    expect(check([item("ana", "sent", both)], "manager")).toBe("tab_shared");
    expect(check([item("bia", "sent", both)], "manager")).toBe("tab_shared");
    // O item inteiro foi para a conta da outra pessoa.
    expect(check([item("ana", "sent", [{ tabId: "bia", parts: 1 }])], "manager")).toBe("tab_shared");
  });

  it("não cancela comanda paga, nem a pedido do cliente ou da cozinha", () => {
    expect(check([], "manager", { id: "ana", status: "paid" })).toBe("invalid_transition");
    expect(check([], "customer")).toBe("forbidden");
    expect(check([], "kitchen")).toBe("forbidden");
  });
});

describe("motivos", () => {
  it("oferece 'problema no prato' só depois que o preparo começou", () => {
    expect(reasonsFor(["awaiting_approval", "sent"])).not.toContain("dish_problem");
    expect(reasonsFor(["sent", "ready"])).toContain("dish_problem");
    expect(reasonsFor(["delivered"])).toContain("dish_problem");
  });

  it("confere o motivo de cada papel", () => {
    expect(isReasonAllowed("wrong_order", "waiter")).toBe(true);
    expect(isReasonAllowed(undefined, "manager")).toBe(false);
    expect(isReasonAllowed("não existe", "manager")).toBe(false);
    // Só ao recusar o primeiro pedido.
    expect(isReasonAllowed("not_at_table", "waiter")).toBe(false);
    expect(isReasonAllowed("out_of_stock", "kitchen")).toBe(true);
    expect(isReasonAllowed("other", "kitchen")).toBe(false);
    expect(isReasonAllowed(undefined, "customer")).toBe(true);
    expect(isReasonAllowed("out_of_stock", "customer")).toBe(false);
  });
});

describe("cancelItem e needsTelling", () => {
  const later = "2026-11-18T20:05:00.000Z";

  it("guarda quem cancelou, o motivo e o estado de antes", () => {
    expect(cancelItem(item("ana", "preparing"), "manager", "dish_problem", later)).toMatchObject({
      status: "canceled",
      updatedAt: later,
      timeline: { preparing: AT, canceled: later },
      cancellation: { by: "manager", from: "preparing", reason: "dish_problem" },
    });
    expect(cancelItem(item("ana", "sent"), "customer", undefined, later).cancellation).toEqual({ by: "customer", from: "sent" });
  });

  it("avisa a mesa só do que a cozinha recusou, até o garçom dizer que avisou", () => {
    const refused = cancelItem(item("ana", "sent"), "kitchen", "out_of_stock", later);
    expect(needsTelling(refused)).toBe(true);
    expect(needsTelling({ cancellation: { by: "kitchen", from: "sent", toldAt: later } })).toBe(false);
    expect(needsTelling(cancelItem(item("ana", "sent"), "waiter", "other", later))).toBe(false);
    expect(needsTelling(item("ana", "sent"))).toBe(false);
  });
});

describe("itemsOrderedBy", () => {
  it("traz os itens que a comanda pediu, mesmo os que outra paga", () => {
    const items = [item("ana", "sent", [{ tabId: "bia", parts: 1 }]), item("bia", "sent", both)];
    expect(itemsOrderedBy({ orders, items }, "ana")).toEqual([items[0]]);
  });
});
