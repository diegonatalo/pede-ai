import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StaffLogin } from "@/components/staff/staff-login";

afterEach(() => {
  vi.restoreAllMocks();
});

const TEAM = {
  members: [
    { id: "w1", name: "Bruno" },
    { id: "m1", name: "Dona" },
  ],
};

/** Responde a lista da equipe e, depois, o login. */
const mockApi = (login: Response) =>
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) =>
    String(input).startsWith("/api/staff/members") ? Response.json(TEAM) : login,
  );

describe("StaffLogin", () => {
  it("entra com a pessoa escolhida e o PIN dela", async () => {
    const spy = mockApi(Response.json({ roles: ["waiter"] }));
    const onLoggedIn = vi.fn();
    render(<StaffLogin role="waiter" onLoggedIn={onLoggedIn} />);
    expect(screen.getByRole("heading", { name: "Garçom" })).toBeInTheDocument();
    expect(String(spy.mock.calls[0][0])).toBe("/api/staff/members?role=waiter");
    await userEvent.selectOptions(await screen.findByLabelText("Quem é você?"), "Bruno");
    await userEvent.type(screen.getByLabelText("PIN"), "22a22");
    await userEvent.click(screen.getByRole("button", { name: "Entrar" }));
    expect(onLoggedIn).toHaveBeenCalledOnce();
    const [, init] = spy.mock.calls[1];
    expect(init?.body).toBe(JSON.stringify({ role: "waiter", staffId: "w1", pin: "2222" }));
  });

  it("não deixa entrar sem escolher a pessoa", async () => {
    mockApi(Response.json({ roles: ["waiter"] }));
    render(<StaffLogin role="waiter" onLoggedIn={vi.fn()} />);
    await userEvent.type(await screen.findByLabelText("PIN"), "2222");
    expect(screen.getByRole("button", { name: "Entrar" })).toHaveAttribute("aria-disabled", "true");
  });

  it("já escolhe a pessoa quando só uma pode usar a tela", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ members: [{ id: "m1", name: "Dona" }] }));
    render(<StaffLogin role="manager" onLoggedIn={vi.fn()} />);
    expect(await screen.findByLabelText("Quem é você?")).toHaveValue("m1");
  });

  it("mostra o erro e limpa o PIN errado", async () => {
    mockApi(Response.json({ error: "wrong_pin", message: "PIN errado." }, { status: 401 }));
    const onLoggedIn = vi.fn();
    render(<StaffLogin role="kitchen" onLoggedIn={onLoggedIn} />);
    await userEvent.selectOptions(await screen.findByLabelText("Quem é você?"), "Dona");
    await userEvent.type(screen.getByLabelText("PIN"), "9999");
    await userEvent.click(screen.getByRole("button", { name: "Entrar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("PIN errado.");
    expect(screen.getByLabelText("PIN")).toHaveValue("");
    expect(onLoggedIn).not.toHaveBeenCalled();
  });

  it("avisa quando ninguém pode usar a tela", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ members: [] }));
    render(<StaffLogin role="kitchen" onLoggedIn={vi.fn()} />);
    expect(await screen.findByText(/Ninguém da equipe pode usar esta tela/)).toBeInTheDocument();
    expect(screen.queryByLabelText("PIN")).not.toBeInTheDocument();
  });

  it("deixa tentar de novo quando a equipe não carrega", async () => {
    const spy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(Response.json({ error: "unknown", message: "Algo deu errado." }, { status: 500 }))
      .mockResolvedValueOnce(Response.json(TEAM));
    render(<StaffLogin role="waiter" onLoggedIn={vi.fn()} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Algo deu errado.");
    await userEvent.click(screen.getByRole("button", { name: "Tentar de novo" }));
    expect(await screen.findByLabelText("Quem é você?")).toBeInTheDocument();
    expect(spy).toHaveBeenCalledTimes(2);
  });
});
