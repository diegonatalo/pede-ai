import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CustomerHome } from "@/components/customer/customer-home";
import type { CustomerData } from "@/hooks/use-customer-view";
import { REQUEST_ID } from "@/lib/request-id";
import { MENU_CATEGORIES, MENU_ITEMS, TABLES } from "@/lib/seed-data";

const data: CustomerData = {
  view: {
    session: { id: "s1", status: "open", tableId: "mesa-6" },
    table: TABLES[5],
    restaurant: { name: "Cantina", serviceFeePercent: 10, couvertCents: 0 },
    tabs: [{ id: "a", customerName: "Ana", peopleCount: 1, status: "open", approved: true, mine: true }],
    orders: [],
    items: [],
    calls: [],
    mapSpots: [],
    lastSeq: 1,
  },
  menu: { categories: MENU_CATEGORIES, items: MENU_ITEMS },
  receivedAt: 0,
};

const openCart = async () => {
  await userEvent.click(screen.getByRole("button", { name: "Adicionar Chope" }));
  await userEvent.click(screen.getByRole("button", { name: /Ver pedido/ }));
};
const send = () => userEvent.click(screen.getByRole("button", { name: "Enviar pedido" }));

beforeEach(() => {
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  // o jsdom não tem (hooks/use-fixed-bar.ts)
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("CustomerHome: enviar o pedido", () => {
  const idsOf = (spy: { mock: { calls: Parameters<typeof fetch>[] } }) =>
    spy.mock.calls.map(([, init]) => (JSON.parse(String(init?.body)) as { requestId?: string }).requestId);

  it("depois de uma queda de rede, reenvia com o mesmo id; o pedido seguinte ganha outro", async () => {
    const spy = vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new TypeError("Failed to fetch"));
    spy.mockImplementation(async () => Response.json({}));
    render(<CustomerHome data={data} refresh={vi.fn(async () => {})} />);
    await openCart();
    await send();
    expect(screen.getByRole("alert")).toHaveTextContent("Sem conexão");
    await send();
    expect(screen.getByText("Pedido enviado!")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Cardápio" }));
    await openCart();
    await send();

    const [first, second, third] = idsOf(spy);
    expect(first).toMatch(REQUEST_ID);
    expect(second).toBe(first);
    expect(third).toMatch(REQUEST_ID);
    expect(third).not.toBe(first);
  });

  it("o que entra no carrinho durante o envio continua nele", async () => {
    let answer: (response: Response) => void = () => {};
    vi.spyOn(globalThis, "fetch").mockReturnValue(new Promise((resolve) => (answer = resolve)));
    render(<CustomerHome data={data} refresh={vi.fn(async () => {})} />);
    await openCart();
    await send();
    await userEvent.click(screen.getByRole("button", { name: "Mais um Chope" }));
    await userEvent.click(screen.getByRole("button", { name: "Continuar escolhendo" }));
    await userEvent.click(screen.getByRole("button", { name: "Adicionar Lasanha à bolonhesa" }));
    answer(Response.json({}));
    expect(await screen.findByText("Pedido enviado!")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Cardápio" }));
    await userEvent.click(screen.getByRole("button", { name: /Ver pedido/ }));
    expect(screen.getByText(/^1 × R\$\s13,00$/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Lasanha à bolonhesa" })).toBeInTheDocument();
  });

  it("quando o servidor avisa que o anterior já chegou, mantém o carrinho e o próximo envio é um pedido novo", async () => {
    const message = "O pedido que você tentou enviar antes já chegou.";
    const spy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(Response.json({ error: "order_already_sent", message }, { status: 409 }));
    spy.mockImplementation(async () => Response.json({}));
    render(<CustomerHome data={data} refresh={vi.fn(async () => {})} />);
    await openCart();
    await send();
    expect(screen.getByRole("alert")).toHaveTextContent(message);
    await send();
    const [first, second] = idsOf(spy);
    expect(second).toMatch(REQUEST_ID);
    expect(second).not.toBe(first);
  });
});

it("se não der para cancelar o item, diz como erro, e não como confirmação", async () => {
  const at = new Date().toISOString();
  const withOrder: CustomerData = {
    ...data,
    view: {
      ...data.view,
      orders: [{ id: "o1", sessionId: "s1", tabId: "a", createdAt: at }],
      items: [
        {
          id: "i1",
          orderId: "o1",
          menuItemId: "chope",
          nameSnapshot: "Chope",
          unitPriceCents: 1300,
          quantity: 1,
          station: "bar",
          status: "sent",
          shares: [{ tabId: "a", parts: 1 }],
          updatedAt: at,
          timeline: {},
        },
      ],
    },
  };
  const message = "O preparo já começou. Para cancelar este item, chame o garçom.";
  vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ error: "forbidden", message }, { status: 403 }));
  render(<CustomerHome data={withOrder} refresh={vi.fn(async () => {})} />);
  await userEvent.click(screen.getByRole("button", { name: "Pedidos" }));
  await userEvent.click(screen.getByRole("button", { name: /Cancelar/ }));
  expect(await screen.findByRole("alert")).toHaveTextContent(message);
  for (const region of screen.getAllByRole("status")) expect(region).not.toHaveTextContent(message);
});
