import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AccountData, exportFileName } from "@/components/account/account-data";

const auth = vi.hoisted(() => ({ updateUser: vi.fn() }));
vi.mock("@/lib/auth/client", () => ({ authClient: auth }));
const api = vi.hoisted(() => ({ apiRequest: vi.fn() }));
vi.mock("@/lib/api-client", () => api);

afterEach(() => {
  vi.clearAllMocks();
});

describe("AccountData", () => {
  it("corrige o nome da conta", async () => {
    auth.updateUser.mockResolvedValue({ data: {}, error: null });
    const onSaved = vi.fn();
    render(<AccountData name="Ana" onSaved={onSaved} />);
    const field = screen.getByRole("textbox", { name: "Seu nome" });
    await userEvent.clear(field);
    await userEvent.type(field, "  Ana Souza ");
    await userEvent.click(screen.getByRole("button", { name: "Salvar nome" }));
    expect(auth.updateUser).toHaveBeenCalledWith({ name: "Ana Souza" });
    expect(onSaved).toHaveBeenCalledOnce();
    expect(screen.getByRole("status")).toHaveTextContent("Nome salvo.");
  });

  it("sem rede, avisa e o botão volta a funcionar", async () => {
    auth.updateUser.mockRejectedValue(new TypeError("offline"));
    const onSaved = vi.fn();
    render(<AccountData name="Ana" onSaved={onSaved} />);
    await userEvent.click(screen.getByRole("button", { name: "Salvar nome" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Algo deu errado. Tente de novo.");
    expect(screen.getByRole("button", { name: "Salvar nome" })).toHaveAttribute("aria-disabled", "false");
    expect(onSaved).not.toHaveBeenCalled();
  });

  it("não salva nome vazio e leva o foco ao campo", async () => {
    render(<AccountData name="Ana" onSaved={() => {}} />);
    const field = screen.getByRole("textbox", { name: "Seu nome" });
    await userEvent.clear(field);
    await userEvent.click(screen.getByRole("button", { name: "Salvar nome" }));
    expect(auth.updateUser).not.toHaveBeenCalled();
    expect(field).toHaveAttribute("aria-invalid", "true");
    expect(field).toHaveFocus();
    expect(screen.getByRole("alert")).toHaveTextContent("O nome precisa ter de 1 a 60 caracteres.");
  });

  it("baixa os dados da conta num arquivo JSON", async () => {
    api.apiRequest.mockResolvedValue({ ok: true, data: { app: "pede-ai", account: { name: "Ana" } } });
    const createObjectURL = vi.fn(() => "blob:dados");
    const revokeObjectURL = vi.fn();
    Object.assign(URL, { createObjectURL, revokeObjectURL });
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    render(<AccountData name="Ana" onSaved={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: "Baixar meus dados" }));
    expect(api.apiRequest).toHaveBeenCalledWith("/api/account/export");
    expect(click).toHaveBeenCalledOnce();
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:dados");
    expect(screen.getByRole("status")).toHaveTextContent("Arquivo com os seus dados baixado.");
    click.mockRestore();
  });

  it("mostra o erro se não der para baixar", async () => {
    api.apiRequest.mockResolvedValue({ ok: false, status: 0, error: "network", message: "Sem conexão." });
    render(<AccountData name="Ana" onSaved={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: "Baixar meus dados" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Sem conexão.");
  });
});

describe("exportFileName", () => {
  it("leva a data do aparelho", () => {
    expect(exportFileName(new Date(2026, 11, 3, 9, 0))).toBe("pede-ai-meus-dados-2026-12-03.json");
  });
});
