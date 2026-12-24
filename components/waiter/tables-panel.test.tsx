import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { TablesPanel } from "@/components/waiter/tables-panel";
import { RESTAURANT, TABLES } from "@/lib/seed-data";
import { tableBoard } from "@/lib/selectors";
import type { ItemStatus, Tab } from "@/types/domain";
import type { SessionSnapshot } from "@/types/store";

const AT = "2026-11-18T20:00:00.000Z";

const snapshot = (tabs: Tab[]): SessionSnapshot => ({
  session: { id: "s1", restaurantId: "demo", tableId: "mesa-1", status: "open", openedAt: AT },
  table: TABLES[0],
  tabs,
  orders: [{ id: "o1", sessionId: "s1", tabId: "ana", createdAt: AT }],
  items: [
    {
      id: "i1",
      orderId: "o1",
      menuItemId: "chope",
      nameSnapshot: "Chope",
      unitPriceCents: 1300,
      quantity: 2,
      station: "bar",
      status: "delivered",
      shares: [{ tabId: "ana", parts: 1 }],
      updatedAt: AT,
      timeline: {},
    },
  ],
  calls: [],
});

const ana = (status: Tab["status"]): Tab => ({
  id: "ana",
  sessionId: "s1",
  customerName: "Ana",
  peopleCount: 1,
  status,
  approved: true,
  createdAt: AT,
});

const board = (tabs: Tab[]) => tableBoard(TABLES.slice(0, 2), [snapshot(tabs)], RESTAURANT, { s1: "4821" });

describe("TablesPanel", () => {
  it("abre uma mesa livre", async () => {
    const run = vi.fn();
    render(<TablesPanel board={board([ana("open")])} busy={null} run={run} />);
    await userEvent.click(screen.getByRole("button", { name: "Abrir a Mesa 2" }));
    expect(run).toHaveBeenCalledWith("mesa-2", "/api/staff/sessions", { tableId: "mesa-2" });
  });

  it("mostra se a mesa está livre ou ocupada, sem a quantidade de lugares (que muda no dia a dia)", () => {
    render(<TablesPanel board={board([ana("open")])} busy={null} run={vi.fn()} />);
    expect(screen.getByText("Ocupada")).toBeInTheDocument();
    expect(screen.getByText("Livre")).toBeInTheDocument();
    expect(screen.queryByText(/lugares/)).not.toBeInTheDocument();
  });

  it("mostra o código, a comanda com o total e recebe", async () => {
    const run = vi.fn();
    render(<TablesPanel board={board([ana("bill_requested")])} busy={null} run={run} />);
    expect(screen.getByText("4821")).toBeInTheDocument();
    expect(screen.getByText(/pediram a conta/)).toBeInTheDocument();
    // 2 × 13,00 + 10% = 28,60
    expect(screen.getByText(/Conta pedida · R\$\s28,60/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Fechar a Mesa 1" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Marcar como paga a comanda de Ana (Mesa 1)" }));
    expect(run).toHaveBeenCalledWith("ana", "/api/staff/tabs/ana/status", { to: "paid", totalCents: 2860 });
  });

  it("só a tela do gerente desfaz um pagamento, em dois passos", async () => {
    const run = vi.fn();
    const { rerender } = render(<TablesPanel board={board([ana("paid")])} busy={null} run={run} />);
    const undo = { name: "Desfazer o pagamento de Ana (Mesa 1)" };
    expect(screen.queryByRole("button", undo)).not.toBeInTheDocument();

    rerender(<TablesPanel board={board([ana("paid")])} busy={null} run={run} role="manager" />);
    await userEvent.click(screen.getByRole("button", undo));
    expect(run).not.toHaveBeenCalled();
    const confirm = { name: "Confirmar: desfazer o pagamento de Ana (Mesa 1)" };
    expect(screen.getByRole("button", confirm)).toHaveFocus();
    await userEvent.click(screen.getByRole("button", { name: "Voltar" }));
    expect(screen.getByRole("button", undo)).toHaveFocus();
    await userEvent.click(screen.getByRole("button", undo));
    await userEvent.click(screen.getByRole("button", confirm));
    expect(run).toHaveBeenCalledWith("ana", "/api/staff/tabs/ana/status", { to: "bill_requested" });
  });

  describe("cancelar", () => {
    const withItem = (status: ItemStatus, tabs = [ana("open")]) => {
      const base = snapshot(tabs);
      return tableBoard(TABLES.slice(0, 1), [{ ...base, items: [{ ...base.items[0], status }] }], RESTAURANT, {});
    };
    const openTab = () => userEvent.click(screen.getByRole("button", { name: "Ver comanda de Ana (Mesa 1)" }));
    const cancelItem = { name: "Cancelar: Chope de Ana (Mesa 1)" };
    const cancelTab = { name: "Cancelar comanda de Ana (Mesa 1)" };

    it("o garçom cancela o item antes do preparo, com o motivo", async () => {
      const run = vi.fn();
      render(<TablesPanel board={withItem("sent")} busy={null} run={run} />);
      expect(screen.queryByRole("button", cancelItem)).not.toBeInTheDocument();
      await openTab();
      await userEvent.click(screen.getByRole("button", cancelItem));
      expect(screen.queryByRole("button", { name: "Problema no prato" })).not.toBeInTheDocument();
      await userEvent.click(screen.getByRole("button", { name: "Pedido errado" }));
      expect(run).toHaveBeenCalledExactlyOnceWith("i1", "/api/staff/items/i1/status", { to: "canceled", reason: "wrong_order" });
    });

    it("com o preparo começado, o garçom vê que só o gerente cancela", async () => {
      const { rerender } = render(<TablesPanel board={withItem("preparing")} busy={null} run={vi.fn()} />);
      await openTab();
      expect(screen.queryByRole("button", { name: /^Cancelar/ })).not.toBeInTheDocument();
      expect(screen.getByText(/Em preparo · Só o gerente cancela/)).toBeInTheDocument();
      expect(screen.getByText(/só o gerente cancela a comanda/)).toBeInTheDocument();
      rerender(<TablesPanel board={withItem("preparing")} busy={null} run={vi.fn()} role="manager" />);
      expect(screen.getByRole("button", cancelItem)).toBeInTheDocument();
      expect(screen.getByRole("button", cancelTab)).toBeInTheDocument();
    });

    it("o gerente tira da conta o item entregue", async () => {
      const run = vi.fn();
      render(<TablesPanel board={withItem("delivered")} busy={null} run={run} role="manager" />);
      await openTab();
      await userEvent.click(screen.getByRole("button", { name: "Tirar da conta: Chope de Ana (Mesa 1)" }));
      await userEvent.click(screen.getByRole("button", { name: "Problema no prato" }));
      expect(run).toHaveBeenCalledWith("i1", "/api/staff/items/i1/status", { to: "canceled", reason: "dish_problem" });
    });

    it("não oferece cancelar o que já foi pago", async () => {
      render(<TablesPanel board={withItem("delivered", [ana("paid")])} busy={null} run={vi.fn()} role="manager" />);
      await openTab();
      expect(screen.getByText(/Já pago/)).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /^(Cancelar|Tirar)/ })).not.toBeInTheDocument();
    });

    it("cancela a comanda com o motivo, ou só confirma quando ela está vazia", async () => {
      const run = vi.fn();
      const { rerender } = render(<TablesPanel board={withItem("sent")} busy={null} run={run} />);
      await openTab();
      await userEvent.click(screen.getByRole("button", cancelTab));
      expect(screen.getByText(/O item dela sai junto/)).toBeInTheDocument();
      await userEvent.click(screen.getByRole("button", { name: "Cliente desistiu" }));
      expect(run).toHaveBeenLastCalledWith("ana", "/api/staff/tabs/ana/status", { to: "canceled", reason: "changed_mind" });

      rerender(<TablesPanel board={withItem("canceled")} busy={null} run={run} />);
      await userEvent.click(screen.getByRole("button", { name: "Confirmar: cancelar a comanda de Ana (Mesa 1)" }));
      expect(run).toHaveBeenLastCalledWith("ana", "/api/staff/tabs/ana/status", { to: "canceled", reason: undefined });
    });

    it("com item dividido, manda refazer a divisão antes", async () => {
      const bia = { ...ana("open"), id: "bia", customerName: "Bia" };
      const base = snapshot([ana("open"), bia]);
      const shares = [{ tabId: "ana", parts: 1 }, { tabId: "bia", parts: 1 }];
      const shared = tableBoard(TABLES.slice(0, 1), [{ ...base, items: [{ ...base.items[0], status: "sent", shares }] }], RESTAURANT, {});
      render(<TablesPanel board={shared} busy={null} run={vi.fn()} role="manager" />);
      await userEvent.click(screen.getByRole("button", { name: "Ver comanda de Bia (Mesa 1)" }));
      expect(screen.getByText("Parte de 2× Chope")).toBeInTheDocument();
      expect(screen.getByText(/antes refaça a divisão/)).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /^Cancelar/ })).not.toBeInTheDocument();
    });
  });

  it("fecha a mesa quando está tudo pago", async () => {
    const run = vi.fn();
    render(<TablesPanel board={board([ana("paid")])} busy={null} run={run} />);
    expect(screen.queryByRole("button", { name: /^Marcar como paga/ })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Fechar a Mesa 1" }));
    expect(run).toHaveBeenCalledWith("s1", "/api/staff/sessions/s1/close");
  });
});
