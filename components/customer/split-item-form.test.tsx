import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SplitItemForm } from "@/components/customer/split-item-form";
import type { CustomerTab } from "@/lib/views";
import type { OrderItem } from "@/types/domain";

const tab = (id: string, customerName: string, mine: boolean, status: CustomerTab["status"] = "open"): CustomerTab => ({
  id,
  customerName,
  peopleCount: 2,
  status,
  approved: true,
  mine,
});

const tabs = [tab("a", "Ana e Rui", true), tab("b", "Bia e Leo", false), tab("z", "Zé", false, "paid")];

const wine: OrderItem = {
  id: "vinho",
  orderId: "o1",
  menuItemId: "vinho-garrafa",
  nameSnapshot: "Vinho tinto (garrafa)",
  unitPriceCents: 12900,
  quantity: 1,
  station: "bar",
  status: "delivered",
  shares: [{ tabId: "a", parts: 1 }],
  updatedAt: "2026-11-18T20:00:00.000Z",
  timeline: {},
};

/** O texto visível nas linhas (a região `status` repete os valores para o leitor de tela). */
const VISIBLE = { ignore: "script, style, [role=status]" };

afterEach(() => {
  vi.restoreAllMocks();
});

describe("SplitItemForm", () => {
  it("divide igualmente entre as comandas marcadas e mostra o valor de cada uma", async () => {
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({}));
    const onDone = vi.fn();
    render(<SplitItemForm item={wine} tabs={tabs} ownerTabId="a" onDone={onDone} />);

    // Comanda paga não aparece.
    expect(screen.queryByLabelText("Zé")).not.toBeInTheDocument();
    await userEvent.click(screen.getByLabelText("Bia e Leo"));
    expect(screen.getAllByText(/R\$\s64,50/, VISIBLE)).toHaveLength(2);
    // e o leitor de tela ouve como ficou a divisão
    expect(screen.getByRole("status")).toHaveTextContent(/Ana e Rui: 1 parte, R\$\s64,50; Bia e Leo: 1 parte, R\$\s64,50\./);

    await userEvent.click(screen.getByRole("button", { name: "Salvar divisão" }));
    expect(onDone).toHaveBeenCalledWith(true);
    const [url, init] = spy.mock.calls[0];
    expect(url).toBe("/api/customer/items/vinho/shares");
    expect(init?.body).toBe(JSON.stringify({ shares: [{ tabId: "a", parts: 1 }, { tabId: "b", parts: 1 }] }));
  });

  it("aceita partes diferentes", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({}));
    render(<SplitItemForm item={wine} tabs={tabs} ownerTabId="a" onDone={vi.fn()} />);
    await userEvent.click(screen.getByLabelText("Bia e Leo"));
    await userEvent.click(screen.getByRole("button", { name: "Uma parte a mais para Ana e Rui" }));
    // 12900 em 2:1 → 8600 e 4300.
    expect(screen.getByText(/R\$\s86,00/, VISIBLE)).toBeInTheDocument();
    expect(screen.getByText(/R\$\s43,00/, VISIBLE)).toBeInTheDocument();
  });

  it("quem pediu não sai da divisão: passar o item inteiro é com o garçom", async () => {
    render(<SplitItemForm item={wine} tabs={tabs} ownerTabId="a" onDone={vi.fn()} />);
    const mine = screen.getByLabelText("Ana e Rui (você)");
    // o formulário abre com o foco na primeira caixa, que diz por que está travada
    expect(mine).toHaveFocus();
    expect(mine).toBeChecked();
    expect(mine).toHaveAttribute("aria-disabled", "true");
    expect(mine).toHaveAccessibleDescription(/Quem pediu o item fica na divisão/);
    await userEvent.click(mine);
    expect(mine).toBeChecked();
    expect(screen.getByLabelText("Bia e Leo")).toBeEnabled();
  });

  it("com outra comanda do mesmo celular marcada, quem pediu continua na divisão", async () => {
    const both = [...tabs, tab("n", "Nina", true)];
    render(<SplitItemForm item={wine} tabs={both} ownerTabId="a" onDone={vi.fn()} />);
    const nina = screen.getByLabelText("Nina (você)");
    await userEvent.click(nina);
    await userEvent.click(screen.getByLabelText("Ana e Rui (você)"));
    expect(screen.getByLabelText("Ana e Rui (você)")).toBeChecked();
    // a outra comanda do celular não pediu o item: pode sair
    await userEvent.click(nina);
    expect(nina).not.toBeChecked();
  });

  it("não salva sem nenhuma comanda e cancela", async () => {
    const onDone = vi.fn();
    // o garçom já passou o item para a Bia: a sua comanda começa fora da divisão
    const moved = { ...wine, shares: [{ tabId: "b", parts: 1 }] };
    render(<SplitItemForm item={moved} tabs={tabs} ownerTabId="a" onDone={onDone} />);
    await userEvent.click(screen.getByLabelText("Bia e Leo"));
    expect(screen.getByRole("button", { name: "Salvar divisão" })).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByText("Marque pelo menos uma comanda.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(onDone).toHaveBeenCalledWith(false);
  });
});
