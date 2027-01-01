import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SettingsForm } from "@/components/manager/settings-form";
import { RESTAURANT } from "@/lib/seed-data";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("SettingsForm", () => {
  it("liga cada campo à própria ajuda, sem id repetido entre cópias da tela", () => {
    render(
      <>
        <SettingsForm restaurant={RESTAURANT} onSaved={vi.fn(async () => {})} />
        <SettingsForm restaurant={RESTAURANT} onSaved={vi.fn(async () => {})} />
      </>,
    );
    const fees = screen.getAllByRole("textbox", { name: "Taxa de serviço (%)" });
    for (const fee of fees) expect(fee).toHaveAccessibleDescription(/Cobrada sobre os itens/);
    expect(fees[0].getAttribute("aria-describedby")).not.toBe(fees[1].getAttribute("aria-describedby"));
  });

  it("começa com a configuração atual e salva taxa, couvert e confirmação", async () => {
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({}));
    const onSaved = vi.fn(async () => {});
    render(<SettingsForm restaurant={{ ...RESTAURANT, couvertCents: 1250 }} onSaved={onSaved} />);

    expect(screen.getByLabelText("Taxa de serviço (%)")).toHaveValue("10");
    expect(screen.getByLabelText("Couvert por pessoa (R$)")).toHaveValue("12,50");
    expect(screen.getByRole("checkbox")).toBeChecked();

    await userEvent.clear(screen.getByLabelText("Taxa de serviço (%)"));
    await userEvent.type(screen.getByLabelText("Taxa de serviço (%)"), "12");
    await userEvent.clear(screen.getByLabelText("Couvert por pessoa (R$)"));
    await userEvent.type(screen.getByLabelText("Couvert por pessoa (R$)"), "15");
    await userEvent.click(screen.getByRole("checkbox"));
    await userEvent.click(screen.getByRole("button", { name: "Salvar ajustes" }));

    const [url, init] = spy.mock.calls[0];
    expect(url).toBe("/api/staff/restaurant?role=manager");
    expect(init).toMatchObject({ method: "PATCH" });
    expect(init?.body).toBe(
      JSON.stringify({ serviceFeePercent: 12, couvertCents: 1500, requireFirstOrderApproval: false }),
    );
    expect(await screen.findByText("Ajustes salvos.")).toHaveAttribute("role", "status");
    expect(onSaved).toHaveBeenCalledOnce();
  });

  it("depois de salvar, a mensagem e o foco continuam, com os valores relidos", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({}));
    const form = (restaurant: typeof RESTAURANT) => <SettingsForm restaurant={restaurant} onSaved={onSaved} />;
    const onSaved = vi.fn(async () => rerender(form({ ...RESTAURANT, serviceFeePercent: 12, couvertCents: 900 })));
    const { rerender } = render(form(RESTAURANT));
    const button = screen.getByRole("button", { name: "Salvar ajustes" });
    const fee = screen.getByLabelText("Taxa de serviço (%)");
    await userEvent.clear(fee);
    await userEvent.type(fee, "12");
    await userEvent.click(button);
    expect(await screen.findByText("Ajustes salvos.")).toBeInTheDocument();
    expect(button).toHaveFocus();
    // o couvert que outra pessoa mudou enquanto isso aparece, sem ter sido regravado
    expect(screen.getByLabelText("Couvert por pessoa (R$)")).toHaveValue("9,00");
    expect(fee).toHaveValue("12");
  });

  it("uma mudança de outra pessoa não apaga o que está sendo digitado", async () => {
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({}));
    const onSaved = vi.fn(async () => {});
    const { rerender } = render(<SettingsForm restaurant={RESTAURANT} onSaved={onSaved} />);
    const name = screen.getByLabelText("Nome do restaurante");
    await userEvent.clear(name);
    await userEvent.type(name, "Cantina Nova");
    rerender(<SettingsForm restaurant={{ ...RESTAURANT, serviceFeePercent: 13 }} onSaved={onSaved} />);
    expect(name).toHaveValue("Cantina Nova");
    expect(name).toHaveFocus();
    expect(screen.getByLabelText("Taxa de serviço (%)")).toHaveValue("13");
    await userEvent.click(screen.getByRole("button", { name: "Salvar ajustes" }));
    expect(spy.mock.calls[0][1]?.body).toBe(JSON.stringify({ name: "Cantina Nova" }));
  });

  it("o campo mexido e devolvido ao valor de antes segue o que outra pessoa salvar", async () => {
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({}));
    const form = (fee: number) => <SettingsForm restaurant={{ ...RESTAURANT, serviceFeePercent: fee }} onSaved={vi.fn(async () => {})} />;
    const { rerender } = render(form(10));
    await userEvent.type(screen.getByLabelText("Taxa de serviço (%)"), "{Backspace}0");
    rerender(form(13));
    expect(screen.getByLabelText("Taxa de serviço (%)")).toHaveValue("13");
    await userEvent.type(screen.getByLabelText("Nome do restaurante"), "!");
    await userEvent.click(screen.getByRole("button", { name: "Salvar ajustes" }));
    expect(spy.mock.calls[0][1]?.body).toBe(JSON.stringify({ name: `${RESTAURANT.name}!` }));
  });

  it("sem mudança, não chama a API", async () => {
    const spy = vi.spyOn(globalThis, "fetch");
    render(<SettingsForm restaurant={RESTAURANT} onSaved={vi.fn(async () => {})} />);
    await userEvent.click(screen.getByRole("button", { name: "Salvar ajustes" }));
    expect(screen.getByText(/^Nada mudou/)).toHaveAttribute("role", "status");
    expect(spy).not.toHaveBeenCalled();
  });

  it("recusa taxa acima do limite e couvert inválido sem chamar a API", async () => {
    const spy = vi.spyOn(globalThis, "fetch");
    render(<SettingsForm restaurant={RESTAURANT} onSaved={vi.fn(async () => {})} />);

    await userEvent.clear(screen.getByLabelText("Taxa de serviço (%)"));
    await userEvent.type(screen.getByLabelText("Taxa de serviço (%)"), "45");
    await userEvent.click(screen.getByRole("button", { name: "Salvar ajustes" }));
    expect(screen.getByRole("alert")).toHaveTextContent("de 0 a 30");

    await userEvent.clear(screen.getByLabelText("Taxa de serviço (%)"));
    await userEvent.type(screen.getByLabelText("Taxa de serviço (%)"), "10");
    await userEvent.clear(screen.getByLabelText("Couvert por pessoa (R$)"));
    await userEvent.type(screen.getByLabelText("Couvert por pessoa (R$)"), "abc");
    await userEvent.click(screen.getByRole("button", { name: "Salvar ajustes" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Couvert inválido");
    expect(spy).not.toHaveBeenCalled();
  });
});
