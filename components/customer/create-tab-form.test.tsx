import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CreateTabForm } from "@/components/customer/create-tab-form";
import { REQUEST_ID } from "@/lib/request-id";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("CreateTabForm", () => {
  it("abre a comanda com o nome e o número de pessoas", async () => {
    const tab = { id: "t1", customerName: "Ana e Rui", peopleCount: 2 };
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json(tab));
    const onCreated = vi.fn();
    render(<CreateTabForm mode="self" onCreated={onCreated} />);

    const submit = screen.getByRole("button", { name: "Abrir comanda" });
    // `aria-disabled`, não `disabled`: o botão continua focável e o clique é ignorado
    expect(submit).toHaveAttribute("aria-disabled", "true");
    await userEvent.type(screen.getByLabelText("Como podemos te chamar?"), "Ana e Rui");
    expect(screen.getByRole("button", { name: "Uma pessoa a menos" })).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(screen.getByRole("button", { name: "Uma pessoa a menos" }));
    await userEvent.click(screen.getByRole("button", { name: "Uma pessoa a mais" }));
    await userEvent.click(submit);

    expect(onCreated).toHaveBeenCalledWith(tab);
    const [url, init] = spy.mock.calls[0];
    expect(url).toBe("/api/customer/tabs");
    expect(JSON.parse(init?.body as string)).toEqual({
      customerName: "Ana e Rui",
      peopleCount: 2,
      requestId: expect.stringMatching(REQUEST_ID),
    });
  });

  it("tentar de novo depois de uma queda manda o mesmo id, para não abrir outra comanda", async () => {
    const tab = { id: "t1", customerName: "Ana", peopleCount: 1 };
    const spy = vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new TypeError("offline")).mockResolvedValue(Response.json(tab));
    const onCreated = vi.fn();
    render(<CreateTabForm mode="self" onCreated={onCreated} />);
    await userEvent.type(screen.getByLabelText("Como podemos te chamar?"), "Ana");
    await userEvent.click(screen.getByRole("button", { name: "Abrir comanda" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Sem conexão");
    await userEvent.click(screen.getByRole("button", { name: "Abrir comanda" }));
    expect(onCreated).toHaveBeenCalledOnce();
    const [first, second] = spy.mock.calls.map(([, init]) => JSON.parse(init?.body as string).requestId);
    expect(first).toMatch(REQUEST_ID);
    expect(second).toBe(first);
  });

  it("mostra o erro e deixa voltar no modo para outra pessoa", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      Response.json({ error: "invalid_input", message: "Confira os dados e tente de novo." }, { status: 400 }),
    );
    const onCancel = vi.fn();
    render(<CreateTabForm mode="other" onCreated={vi.fn()} onCancel={onCancel} />);
    await userEvent.type(screen.getByLabelText("Nome da pessoa"), "Vó");
    await userEvent.click(screen.getByRole("button", { name: "Abrir comanda" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Confira os dados");
    await userEvent.click(screen.getByRole("button", { name: "Voltar" }));
    expect(onCancel).toHaveBeenCalledOnce();
  });
});
