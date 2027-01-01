import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TablesPanel } from "@/components/waiter/tables-panel";
import { useStaffOrder } from "@/hooks/use-staff-order";
import { REQUEST_ID } from "@/lib/request-id";
import { MENU_CATEGORIES, MENU_ITEMS, RESTAURANT, TABLES } from "@/lib/seed-data";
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

const menu = { categories: MENU_CATEGORIES, items: MENU_ITEMS };
const refresh = async () => {};

/** O salão com o lançamento de pedidos de verdade, como nas telas do garçom e do gerente. */
const Panel = (props: Omit<ComponentProps<typeof TablesPanel>, "menu" | "order" | "refresh"> & { refresh?: () => Promise<void> }) => (
  <TablesPanel refresh={refresh} {...props} menu={menu} order={useStaffOrder(props.role ?? "waiter", refresh)} />
);

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("TablesPanel", () => {
  it("abre uma mesa livre", async () => {
    const run = vi.fn();
    render(<Panel board={board([ana("open")])} busy={null} run={run} />);
    await userEvent.click(screen.getByRole("button", { name: "Abrir a Mesa 2" }));
    expect(run).toHaveBeenCalledWith("mesa-2", "/api/staff/sessions", { tableId: "mesa-2" });
  });

  it("mostra se a mesa está livre ou ocupada, sem a quantidade de lugares (que muda no dia a dia)", () => {
    render(<Panel board={board([ana("open")])} busy={null} run={vi.fn()} />);
    expect(screen.getByText("Ocupada")).toBeInTheDocument();
    expect(screen.getByText("Livre")).toBeInTheDocument();
    expect(screen.queryByText(/lugares/)).not.toBeInTheDocument();
  });

  it("mostra o código, a comanda com o total e recebe", async () => {
    const run = vi.fn();
    render(<Panel board={board([ana("bill_requested")])} busy={null} run={run} />);
    expect(screen.getByText("4821")).toBeInTheDocument();
    expect(screen.getByText(/pediram a conta/)).toBeInTheDocument();
    // 2 × 13,00 + 10% = 28,60
    expect(screen.getByText(/Conta pedida · R\$\s28,60/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Fechar a Mesa 1" })).not.toBeInTheDocument();
    // o primeiro toque só pergunta, com o nome e o valor
    await userEvent.click(screen.getByRole("button", { name: "Marcar como paga a comanda de Ana (Mesa 1)" }));
    expect(run).not.toHaveBeenCalled();
    expect(screen.getByRole("group", { name: /^Recebeu R\$\s28,60 de Ana\?$/ })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Confirmar: marcar como paga a comanda de Ana (Mesa 1)" }));
    expect(run).toHaveBeenCalledWith("ana", "/api/staff/tabs/ana/status", { to: "paid", totalCents: 2860 });
  });

  it("só a tela do gerente desfaz um pagamento, em dois passos", async () => {
    const run = vi.fn();
    const { rerender } = render(<Panel board={board([ana("paid")])} busy={null} run={run} />);
    const undo = { name: "Desfazer o pagamento de Ana (Mesa 1)" };
    expect(screen.queryByRole("button", undo)).not.toBeInTheDocument();

    rerender(<Panel board={board([ana("paid")])} busy={null} run={run} role="manager" />);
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
      render(<Panel board={withItem("sent")} busy={null} run={run} />);
      expect(screen.queryByRole("button", cancelItem)).not.toBeInTheDocument();
      await openTab();
      await userEvent.click(screen.getByRole("button", cancelItem));
      expect(screen.queryByRole("button", { name: "Problema no prato" })).not.toBeInTheDocument();
      await userEvent.click(screen.getByRole("button", { name: "Pedido errado" }));
      expect(run).toHaveBeenCalledExactlyOnceWith("i1", "/api/staff/items/i1/status", { to: "canceled", reason: "wrong_order" });
    });

    it("com o preparo começado, o garçom vê que só o gerente cancela", async () => {
      const { rerender } = render(<Panel board={withItem("preparing")} busy={null} run={vi.fn()} />);
      await openTab();
      expect(screen.queryByRole("button", { name: /^Cancelar/ })).not.toBeInTheDocument();
      expect(screen.getByText(/Em preparo · Só o gerente cancela/)).toBeInTheDocument();
      expect(screen.getByText(/só o gerente cancela a comanda/)).toBeInTheDocument();
      rerender(<Panel board={withItem("preparing")} busy={null} run={vi.fn()} role="manager" />);
      expect(screen.getByRole("button", cancelItem)).toBeInTheDocument();
      expect(screen.getByRole("button", cancelTab)).toBeInTheDocument();
    });

    it("o gerente tira da conta o item entregue", async () => {
      const run = vi.fn();
      render(<Panel board={withItem("delivered")} busy={null} run={run} role="manager" />);
      await openTab();
      await userEvent.click(screen.getByRole("button", { name: "Tirar da conta: Chope de Ana (Mesa 1)" }));
      await userEvent.click(screen.getByRole("button", { name: "Problema no prato" }));
      expect(run).toHaveBeenCalledWith("i1", "/api/staff/items/i1/status", { to: "canceled", reason: "dish_problem" });
    });

    it("não oferece cancelar o que já foi pago", async () => {
      render(<Panel board={withItem("delivered", [ana("paid")])} busy={null} run={vi.fn()} role="manager" />);
      await openTab();
      expect(screen.getByText(/Já pago/)).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /^(Cancelar|Tirar)/ })).not.toBeInTheDocument();
    });

    it("cancela a comanda com o motivo, ou só confirma quando ela está vazia", async () => {
      const run = vi.fn();
      const { rerender } = render(<Panel board={withItem("sent")} busy={null} run={run} />);
      await openTab();
      await userEvent.click(screen.getByRole("button", cancelTab));
      expect(screen.getByText(/O item dela sai junto/)).toBeInTheDocument();
      await userEvent.click(screen.getByRole("button", { name: "Cliente desistiu" }));
      expect(run).toHaveBeenLastCalledWith("ana", "/api/staff/tabs/ana/status", { to: "canceled", reason: "changed_mind" });

      rerender(<Panel board={withItem("canceled")} busy={null} run={run} />);
      await userEvent.click(screen.getByRole("button", { name: "Confirmar: cancelar a comanda de Ana (Mesa 1)" }));
      expect(run).toHaveBeenLastCalledWith("ana", "/api/staff/tabs/ana/status", { to: "canceled", reason: undefined });
    });

    it("com item dividido, manda refazer a divisão antes", async () => {
      const bia = { ...ana("open"), id: "bia", customerName: "Bia" };
      const base = snapshot([ana("open"), bia]);
      const shares = [{ tabId: "ana", parts: 1 }, { tabId: "bia", parts: 1 }];
      const shared = tableBoard(TABLES.slice(0, 1), [{ ...base, items: [{ ...base.items[0], status: "sent", shares }] }], RESTAURANT, {});
      render(<Panel board={shared} busy={null} run={vi.fn()} role="manager" />);
      await userEvent.click(screen.getByRole("button", { name: "Ver comanda de Bia (Mesa 1)" }));
      expect(screen.getByText("Parte de 2× Chope")).toBeInTheDocument();
      expect(screen.getByText(/antes deixe o item dividido só com quem pediu/)).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /^Cancelar/ })).not.toBeInTheDocument();
    });
  });

  describe("dividir ou passar um item", () => {
    const bia = { ...ana("open"), id: "bia", customerName: "Bia" };
    const withShares = (shares: { tabId: string; parts: number }[], tabs = [ana("open"), bia]) => {
      const base = snapshot(tabs);
      return tableBoard(TABLES.slice(0, 1), [{ ...base, items: [{ ...base.items[0], shares }] }], RESTAURANT, {});
    };
    const own = [{ tabId: "ana", parts: 1 }];
    const split = (name = "Ana") => ({ name: `Dividir ou passar: Chope de ${name} (Mesa 1)` });
    const view = (name = "Ana") => userEvent.click(screen.getByRole("button", { name: `Ver comanda de ${name} (Mesa 1)` }));

    it("o garçom passa o item inteiro para outra comanda, relê a tela e volta ao botão", async () => {
      const spy = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({}));
      const passed = withShares([{ tabId: "bia", parts: 1 }]);
      const reload = vi.fn(async () => rerender(<Panel board={passed} busy={null} run={vi.fn()} refresh={reload} />));
      const { rerender } = render(<Panel board={withShares(own)} busy={null} run={vi.fn()} refresh={reload} />);
      await view();
      await userEvent.click(screen.getByRole("button", split()));
      expect(screen.getByRole("checkbox", { name: "Ana" })).toHaveFocus();
      expect(screen.getByText(/deixe marcada só a comanda que fica com ele/)).toBeInTheDocument();
      await userEvent.click(screen.getByRole("checkbox", { name: "Bia" }));
      await userEvent.click(screen.getByRole("checkbox", { name: "Ana" }));
      await userEvent.click(screen.getByRole("button", { name: "Salvar divisão" }));

      expect(await screen.findByText("Divisão salva.")).toHaveAttribute("role", "status");
      expect(spy).toHaveBeenCalledExactlyOnceWith(
        "/api/staff/items/i1/shares?role=waiter",
        expect.objectContaining({ method: "POST", body: JSON.stringify({ shares: [{ tabId: "bia", parts: 1 }] }) }),
      );
      expect(reload).toHaveBeenCalledOnce();
      expect(screen.getByText(/passado para Bia/)).toBeInTheDocument();
      expect(screen.getByRole("button", split())).toHaveFocus();
    });

    it("também pela comanda que recebeu o item; quando ele sai dela, o foco volta a “Ver comanda”", async () => {
      vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({}));
      const reload = vi.fn(async () => rerender(<Panel board={withShares(own)} busy={null} run={vi.fn()} refresh={reload} role="manager" />));
      const both = withShares([...own, { tabId: "bia", parts: 1 }]);
      const { rerender } = render(<Panel board={both} busy={null} run={vi.fn()} refresh={reload} role="manager" />);
      await view("Bia");
      await userEvent.click(screen.getByRole("button", split("Bia")));
      await userEvent.click(screen.getByRole("checkbox", { name: "Bia" }));
      await userEvent.click(screen.getByRole("button", { name: "Salvar divisão" }));
      await screen.findByText("Divisão salva.");
      expect(screen.queryByText("Parte de 2× Chope")).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Ver comanda de Bia (Mesa 1)" })).toHaveFocus();
    });

    it("mostra o erro no formulário, e cancelar devolve o foco", async () => {
      vi.spyOn(globalThis, "fetch").mockResolvedValue(
        Response.json({ error: "split_paid", message: "Parte deste item já foi paga." }, { status: 409 }),
      );
      render(<Panel board={withShares(own)} busy={null} run={vi.fn()} />);
      await view();
      await userEvent.click(screen.getByRole("button", split()));
      await userEvent.click(screen.getByRole("button", { name: "Salvar divisão" }));
      expect(await screen.findByRole("alert")).toHaveTextContent("Parte deste item já foi paga.");
      await userEvent.click(screen.getByRole("button", { name: "Cancelar" }));
      expect(screen.getByRole("button", split())).toHaveFocus();
    });

    it("não oferece com uma comanda só, com parte paga nem em item cancelado", async () => {
      const { rerender } = render(<Panel board={withShares(own, [ana("open")])} busy={null} run={vi.fn()} />);
      await view();
      expect(screen.queryByRole("button", split())).not.toBeInTheDocument();
      const caio = { ...bia, id: "caio", customerName: "Caio" };
      const paid = withShares([...own, { tabId: "bia", parts: 1 }], [ana("open"), { ...bia, status: "paid" }, caio]);
      rerender(<Panel board={paid} busy={null} run={vi.fn()} />);
      expect(screen.queryByRole("button", split())).not.toBeInTheDocument();
      const [canceled] = withShares(own);
      canceled.session!.items[0].status = "canceled";
      rerender(<Panel board={[canceled]} busy={null} run={vi.fn()} />);
      expect(screen.queryByRole("button", split())).not.toBeInTheDocument();
    });
  });

  it("fecha a mesa quando está tudo pago", async () => {
    const run = vi.fn();
    render(<Panel board={board([ana("paid")])} busy={null} run={run} />);
    expect(screen.queryByRole("button", { name: /^Marcar como paga/ })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Fechar a Mesa 1" }));
    expect(run).toHaveBeenCalledWith("s1", "/api/staff/sessions/s1/close");
  });

  it("com item não entregue, pergunta antes de fechar e diz quantos faltam", async () => {
    const run = vi.fn();
    const base = snapshot([ana("paid")]);
    const items = [base.items[0], { ...base.items[0], id: "i2", status: "preparing" as const }];
    const { rerender } = render(<Panel board={tableBoard(TABLES.slice(0, 1), [{ ...base, items }], RESTAURANT, {})} busy={null} run={run} />);
    await userEvent.click(screen.getByRole("button", { name: "Fechar a Mesa 1" }));
    expect(run).not.toHaveBeenCalled();
    expect(screen.getByRole("group", { name: /^Falta entregar 1 item, .* Fechar a Mesa 1 mesmo assim\?$/ })).toBeInTheDocument();

    const three = [...items, { ...items[1], id: "i3" }];
    rerender(<Panel board={tableBoard(TABLES.slice(0, 1), [{ ...base, items: three }], RESTAURANT, {})} busy={null} run={run} />);
    expect(screen.getByRole("group", { name: /^Faltam entregar 2 itens/ })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Fechar mesmo assim a Mesa 1" }));
    expect(run).toHaveBeenCalledWith("s1", "/api/staff/sessions/s1/close", { confirmUndelivered: true });
  });

  it("tira a taxa de serviço da comanda e volta a cobrar, em Ver comanda", async () => {
    const run = vi.fn();
    const { rerender } = render(<Panel board={board([ana("open")])} busy={null} run={run} />);
    await userEvent.click(screen.getByRole("button", { name: "Ver comanda de Ana (Mesa 1)" }));
    expect(screen.getByText("Com taxa de serviço de 10%.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Tirar a taxa de serviço: comanda de Ana (Mesa 1)" }));
    expect(run).toHaveBeenLastCalledWith("ana", "/api/staff/tabs/ana/service-fee", { waived: true });

    rerender(<Panel board={board([{ ...ana("open"), serviceFeeWaived: true }])} busy={null} run={run} />);
    expect(screen.getByText("Sem taxa de serviço.")).toHaveAttribute("role", "status");
    expect(screen.getByText(/R\$\s26,00 · sem taxa de serviço/)).toBeInTheDocument();
    // o mesmo botão, então o foco continua nele
    expect(screen.getByRole("button", { name: "Cobrar a taxa de serviço: comanda de Ana (Mesa 1)" })).toHaveFocus();
    await userEvent.click(screen.getByRole("button", { name: "Cobrar a taxa de serviço: comanda de Ana (Mesa 1)" }));
    expect(run).toHaveBeenLastCalledWith("ana", "/api/staff/tabs/ana/service-fee", { waived: false });

    // comanda paga não muda
    rerender(<Panel board={board([{ ...ana("paid"), serviceFeeWaived: true }])} busy={null} run={run} />);
    expect(screen.queryByRole("button", { name: /taxa de serviço/ })).not.toBeInTheDocument();
  });

  it("mostra as pessoas da comanda e corrige o número, em Ver comanda", async () => {
    const run = vi.fn();
    const { rerender } = render(<Panel board={board([ana("open")])} busy={null} run={run} />);
    await userEvent.click(screen.getByRole("button", { name: "Ver comanda de Ana (Mesa 1)" }));
    expect(screen.getByText("1 pessoa")).toBeInTheDocument();
    const fix = { name: "Corrigir pessoas: comanda de Ana (Mesa 1)" };
    await userEvent.click(screen.getByRole("button", fix));
    await userEvent.click(screen.getByRole("button", { name: "Uma pessoa a mais" }));
    // desistir não muda nada, e o foco volta ao botão
    await userEvent.keyboard("{Escape}");
    expect(screen.getByRole("button", fix)).toHaveFocus();
    expect(run).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole("button", fix));
    await userEvent.click(screen.getByRole("button", { name: "Uma pessoa a mais" }));
    await userEvent.click(screen.getByRole("button", { name: "Salvar pessoas" }));
    expect(run).toHaveBeenCalledExactlyOnceWith("ana", "/api/staff/tabs/ana/people", { peopleCount: 2 });
    expect(screen.getByRole("button", fix)).toHaveFocus();

    rerender(<Panel board={board([{ ...ana("paid"), peopleCount: 2 }])} busy={null} run={run} role="manager" />);
    expect(screen.getByText("2 pessoas")).toBeInTheDocument();
    expect(screen.queryByRole("button", fix)).not.toBeInTheDocument();
  });

  it("ao receber, avisa do pedido que ainda espera a confirmação, também na comanda que divide o item", async () => {
    const bia = { ...ana("open"), id: "bia", customerName: "Bia" };
    const base = snapshot([ana("open"), bia]);
    const waiting = { ...base.items[0], status: "awaiting_approval" as const };
    const items = [waiting, { ...waiting, id: "i2", shares: [{ tabId: "ana", parts: 1 }, { tabId: "bia", parts: 1 }] }];
    render(<Panel board={tableBoard(TABLES.slice(0, 1), [{ ...base, items }], RESTAURANT, {})} busy={null} run={vi.fn()} />);
    await userEvent.click(screen.getByRole("button", { name: "Marcar como paga a comanda de Ana (Mesa 1)" }));
    expect(
      screen.getByRole("group", { name: /^2 itens esperam a confirmação e ainda não foram para o preparo\. Recebeu R\$\s42,90 de Ana\?$/ }),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Marcar como paga a comanda de Bia (Mesa 1)" }));
    expect(screen.getByRole("group", { name: /^1 item espera a confirmação e ainda não foi para o preparo\. Recebeu/ })).toBeInTheDocument();
  });
});

describe("TablesPanel: lançar pedido e abrir comanda", () => {
  const LAUNCH = { name: "Lançar pedido de Ana (Mesa 1)" };
  const bodies = (spy: { mock: { calls: unknown[][] } }) =>
    spy.mock.calls.map(([url, init]) => [url, JSON.parse((init as RequestInit).body as string)] as const);

  it("lança o pedido na comanda, volta às mesas e devolve o foco ao botão dela", async () => {
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({}));
    render(<Panel board={board([ana("open")])} busy={null} run={vi.fn()} />);
    await userEvent.click(screen.getByRole("button", LAUNCH));
    expect(screen.getByRole("heading", { name: "Pedido de Ana · Mesa 1" })).toHaveFocus();
    // na versão da equipe não há foto nem descrição
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Adicionar Chope" }));
    await userEvent.click(screen.getByRole("button", { name: "Mais um Chope" }));
    await userEvent.click(screen.getByRole("button", { name: /Ver pedido \(2\)/ }));
    expect(screen.getByRole("heading", { name: "Confira o pedido" })).toHaveFocus();
    await userEvent.click(screen.getByRole("button", { name: "Enviar pedido" }));

    expect(await screen.findByText("Pedido de Ana (Mesa 1) enviado para o preparo.")).toBeInTheDocument();
    expect(screen.getByRole("button", LAUNCH)).toHaveFocus();
    expect(bodies(spy)).toEqual([
      [
        "/api/staff/orders?role=waiter",
        { tabId: "ana", lines: [{ menuItemId: "chope", quantity: 2 }], requestId: expect.stringMatching(/^[0-9a-f]{32}$/) },
      ],
    ]);
  });

  it("guarda o pedido pela metade ao voltar às mesas", async () => {
    render(<Panel board={board([ana("open")])} busy={null} run={vi.fn()} />);
    await userEvent.click(screen.getByRole("button", LAUNCH));
    await userEvent.click(screen.getByRole("button", { name: "Adicionar Chope" }));
    await userEvent.click(screen.getByRole("button", { name: /Voltar às mesas/ }));
    const resume = screen.getByRole("button", { name: "Continuar pedido (1) de Ana (Mesa 1)" });
    expect(resume).toHaveFocus();
    await userEvent.click(resume);
    expect(screen.getByRole("button", { name: "Mais um Chope" })).toBeInTheDocument();
  });

  it("reenvia com o mesmo id depois de uma falha, e com outro se o anterior já tinha chegado", async () => {
    const failure = (error: string, message: string) => Response.json({ error, message }, { status: 409 });
    const spy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(failure("conflict", "Tente de novo."))
      .mockResolvedValueOnce(failure("order_already_sent", "Já chegou."))
      .mockResolvedValueOnce(Response.json({}));
    render(<Panel board={board([ana("open")])} busy={null} run={vi.fn()} role="manager" />);
    await userEvent.click(screen.getByRole("button", LAUNCH));
    await userEvent.click(screen.getByRole("button", { name: "Adicionar Chope" }));
    await userEvent.click(screen.getByRole("button", { name: /Ver pedido/ }));
    const send = () => userEvent.click(screen.getByRole("button", { name: "Enviar pedido" }));
    await send();
    expect(await screen.findByRole("alert")).toHaveTextContent("Tente de novo.");
    await send();
    expect(await screen.findByText("Já chegou.")).toBeInTheDocument();
    await send();
    const sent = bodies(spy);
    expect(sent.map(([url]) => url)).toEqual(Array(3).fill("/api/staff/orders?role=manager"));
    const [first, second, third] = sent.map(([, body]) => body.requestId);
    expect(second).toBe(first);
    expect(third).not.toBe(first);
  });

  it("avisa quando a mesa fechou com o pedido aberto", async () => {
    const { rerender } = render(<Panel board={board([ana("open")])} busy={null} run={vi.fn()} />);
    await userEvent.click(screen.getByRole("button", LAUNCH));
    rerender(<Panel board={tableBoard(TABLES.slice(0, 2), [], RESTAURANT, {})} busy={null} run={vi.fn()} />);
    expect(screen.getByRole("heading", { name: "Esta mesa já foi fechada" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Voltar às mesas/ }));
    expect(screen.getByRole("button", { name: "Abrir a Mesa 1" })).toBeInTheDocument();
  });

  it("só lança em comanda aberta; com a conta pedida, reabre antes", async () => {
    const run = vi.fn();
    render(<Panel board={board([ana("bill_requested")])} busy={null} run={run} />);
    expect(screen.queryByRole("button", LAUNCH)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Ver comanda de Ana (Mesa 1)" }));
    await userEvent.click(screen.getByRole("button", { name: "Reabrir para pedir mais: comanda de Ana (Mesa 1)" }));
    expect(run).toHaveBeenCalledWith("ana", "/api/staff/tabs/ana/status", { to: "open" });
  });

  it("abre uma comanda com nome e pessoas, e fecha o formulário", async () => {
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ ...ana("open"), id: "vo" }));
    render(<Panel board={board([])} busy={null} run={vi.fn()} />);
    const trigger = { name: "Abrir comanda na Mesa 1" };
    await userEvent.click(screen.getByRole("button", trigger));
    const name = screen.getByLabelText("Nome da pessoa");
    expect(name).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    expect(screen.getByRole("button", trigger)).toHaveFocus();

    await userEvent.click(screen.getByRole("button", trigger));
    await userEvent.type(screen.getByLabelText("Nome da pessoa"), "Vó Lúcia");
    await userEvent.click(screen.getByRole("button", { name: "Uma pessoa a mais" }));
    await userEvent.click(screen.getByRole("button", { name: "Abrir comanda" }));
    expect(await screen.findByRole("button", trigger)).toBeInTheDocument();
    expect(bodies(spy)).toEqual([
      [
        "/api/staff/tabs?role=waiter",
        { sessionId: "s1", customerName: "Vó Lúcia", peopleCount: 2, requestId: expect.stringMatching(REQUEST_ID) },
      ],
    ]);
  });

  it("tentar de novo manda o mesmo id; a comanda seguinte ganha outro", async () => {
    const spy = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValueOnce(new TypeError("offline"))
      .mockImplementation(async () => Response.json({ ...ana("open"), id: "vo" }));
    render(<Panel board={board([])} busy={null} run={vi.fn()} />);
    const openWith = async (name: string) => {
      await userEvent.click(await screen.findByRole("button", { name: "Abrir comanda na Mesa 1" }));
      await userEvent.type(screen.getByLabelText("Nome da pessoa"), name);
      await userEvent.click(screen.getByRole("button", { name: "Abrir comanda" }));
    };
    await openWith("Vó");
    expect(await screen.findByRole("alert")).toHaveTextContent("Sem conexão");
    await userEvent.click(screen.getByRole("button", { name: "Abrir comanda" }));
    await openWith("Leo");
    await screen.findByRole("button", { name: "Abrir comanda na Mesa 1" });
    const [first, again, next] = bodies(spy).map(([, body]) => body.requestId);
    expect(again).toBe(first);
    expect(next).not.toBe(first);
  });

  it("mostra por que a comanda não abriu e mantém o que foi digitado", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      Response.json({ error: "table_full", message: "A mesa está cheia." }, { status: 409 }),
    );
    render(<Panel board={board([])} busy={null} run={vi.fn()} />);
    await userEvent.click(screen.getByRole("button", { name: "Abrir comanda na Mesa 1" }));
    await userEvent.type(screen.getByLabelText("Nome da pessoa"), "Leo");
    await userEvent.click(screen.getByRole("button", { name: "Abrir comanda" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("A mesa está cheia.");
    expect(screen.getByLabelText("Nome da pessoa")).toHaveValue("Leo");
  });
});
