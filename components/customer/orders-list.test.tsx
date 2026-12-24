import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { OrdersList } from "@/components/customer/orders-list";
import { RESTAURANT, TABLES } from "@/lib/seed-data";
import type { CustomerView } from "@/lib/views";
import type { ItemStatus, OrderItem } from "@/types/domain";

const item = (id: string, nameSnapshot: string, status: ItemStatus): OrderItem => ({
  id,
  orderId: "o1",
  menuItemId: id,
  nameSnapshot,
  unitPriceCents: 1000,
  quantity: 1,
  station: "kitchen",
  status,
  shares: [{ tabId: "t1", parts: 1 }],
  updatedAt: "2026-11-18T20:00:00.000Z",
  timeline: {},
});

const view = (items: OrderItem[]): CustomerView => ({
  session: { id: "s1", status: "open", tableId: "mesa-3" },
  table: TABLES[2],
  restaurant: RESTAURANT,
  tabs: [{ id: "t1", customerName: "Ana", peopleCount: 1, status: "open", approved: false, mine: true }],
  orders: [{ id: "o1", sessionId: "s1", tabId: "t1", createdAt: "2026-11-18T20:00:00.000Z" }],
  items,
  calls: [],
  mapSpots: [],
});

describe("OrdersList", () => {
  it("mostra o estado de cada item e cancela só o que ainda não foi para o preparo", async () => {
    const onCancel = vi.fn();
    render(
      <OrdersList
        view={view([item("a", "Chope", "awaiting_approval"), item("b", "Risoto", "preparing")])}
        onCancel={onCancel}
        busyItemId={null}
        onBrowse={vi.fn()}
      />,
    );
    expect(screen.getByText("Aguardando o garçom")).toBeInTheDocument();
    expect(screen.getByText("Em preparo")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Cancelar Risoto" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Cancelar Chope" }));
    expect(onCancel).toHaveBeenCalledWith("a");
    expect(screen.getByRole("status")).toHaveTextContent("O garçom vai confirmar");
  });

  it("diz por que o restaurante cancelou", () => {
    const refused: OrderItem = {
      ...item("a", "Chope", "canceled"),
      cancellation: { by: "kitchen", from: "sent", reason: "out_of_stock" },
    };
    const own: OrderItem = { ...item("b", "Risoto", "canceled"), cancellation: { by: "customer", from: "sent" } };
    render(<OrdersList view={view([refused, own])} onCancel={vi.fn()} busyItemId={null} onBrowse={vi.fn()} />);
    expect(screen.getByText("Chope", { exact: false }).closest("li")).toHaveTextContent("Este item acabou.");
    expect(screen.getByText("Risoto", { exact: false }).closest("li")).toHaveTextContent(/^1× RisotoCancelado$/);
  });

  it("não oferece cancelar um item pago, nem o dividido com quem já pagou", () => {
    const shared = { ...item("a", "Chope", "sent"), shares: [{ tabId: "t1", parts: 1 }, { tabId: "t2", parts: 1 }] };
    const base = view([shared, item("b", "Risoto", "sent")]);
    const friend = { id: "t2", customerName: "Lia", peopleCount: 1, status: "paid" as const, approved: true, mine: false };
    const props = { onCancel: vi.fn(), busyItemId: null, onBrowse: vi.fn() };
    const { rerender } = render(<OrdersList view={{ ...base, tabs: [base.tabs[0], friend] }} {...props} />);
    expect(screen.queryByRole("button", { name: "Cancelar Chope" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancelar Risoto" })).toBeInTheDocument();
    rerender(<OrdersList view={{ ...base, tabs: [{ ...base.tabs[0], status: "paid" }, friend] }} {...props} />);
    expect(screen.queryByRole("button", { name: /^Cancelar/ })).not.toBeInTheDocument();
  });

  it("mostra a previsão de saída do pedido, para quem vê e para o leitor de tela", () => {
    render(
      <OrdersList
        view={view([item("b", "Risoto", "preparing")])}
        onCancel={vi.fn()}
        busyItemId={null}
        onBrowse={vi.fn()}
        etas={{ o1: { minMinutes: 12, maxMinutes: 18 } }}
        etaReceivedAt={Date.now()}
      />,
    );
    expect(screen.getByText("Sai em ~15–20 min")).toBeInTheDocument();
    expect(screen.getByText("Sai em cerca de 15 a 20 min")).toHaveClass("sr-only");
  });

  it("sem previsão ou com ela vencida, não mostra nada", () => {
    const { rerender } = render(
      <OrdersList view={view([item("b", "Risoto", "sent")])} onCancel={vi.fn()} busyItemId={null} onBrowse={vi.fn()} />,
    );
    expect(screen.queryByText(/Sai em/)).not.toBeInTheDocument();
    rerender(
      <OrdersList
        view={view([item("b", "Risoto", "sent")])}
        onCancel={vi.fn()}
        busyItemId={null}
        onBrowse={vi.fn()}
        etas={{ o1: { minMinutes: 5, maxMinutes: 8 } }}
        etaReceivedAt={Date.now() - 9 * 60_000}
      />,
    );
    expect(screen.queryByText(/Sai em/)).not.toBeInTheDocument();
  });

  it("convida a ver o cardápio quando não há pedidos", async () => {
    const onBrowse = vi.fn();
    render(<OrdersList view={{ ...view([]), orders: [] }} onCancel={vi.fn()} busyItemId={null} onBrowse={onBrowse} />);
    await userEvent.click(screen.getByRole("button", { name: "Ver o cardápio" }));
    expect(onBrowse).toHaveBeenCalledOnce();
  });
});
