import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConfirmEmailScreen } from "@/components/account/confirm-email-screen";
import { ForgotPasswordScreen } from "@/components/account/forgot-password-screen";
import { ResetPasswordScreen } from "@/components/account/reset-password-screen";

const auth = vi.hoisted(() => ({ requestPasswordReset: vi.fn(), resetPassword: vi.fn() }));
vi.mock("@/lib/auth/client", () => ({ authClient: auth }));

const openAt = (search: string) => window.history.replaceState(null, "", `/tela${search}`);

afterEach(() => {
  vi.clearAllMocks();
  openAt("");
});

describe("ForgotPasswordScreen", () => {
  it("confere o e-mail antes de pedir o link", async () => {
    render(<ForgotPasswordScreen />);
    await userEvent.type(screen.getByRole("textbox", { name: "E-mail" }), "dono");
    await userEvent.click(screen.getByRole("button", { name: "Enviar link" }));
    expect(auth.requestPasswordReset).not.toHaveBeenCalled();
    expect(screen.getByRole("textbox", { name: "E-mail" })).toHaveAccessibleDescription("Este e-mail não parece válido.");
    expect(screen.getByRole("textbox", { name: "E-mail" })).toHaveFocus();
  });

  it("pede o link e responde igual com ou sem conta", async () => {
    auth.requestPasswordReset.mockResolvedValue({ data: {}, error: null });
    render(<ForgotPasswordScreen />);
    await userEvent.type(screen.getByRole("textbox", { name: "E-mail" }), " dono@exemplo.com ");
    await userEvent.click(screen.getByRole("button", { name: "Enviar link" }));
    expect(auth.requestPasswordReset).toHaveBeenCalledWith({ email: "dono@exemplo.com", redirectTo: "/redefinir-senha" });
    expect(await screen.findByRole("status")).toHaveTextContent("Se existir uma conta com dono@exemplo.com");
  });
});

describe("ResetPasswordScreen", () => {
  it("troca a senha com o token do link", async () => {
    openAt("?token=abc");
    auth.resetPassword.mockResolvedValue({ data: {}, error: null });
    render(<ResetPasswordScreen />);
    expect(screen.getByRole("heading", { level: 1, name: "Senha nova" })).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Senha nova"), "curta");
    await userEvent.click(screen.getByRole("button", { name: "Salvar senha" }));
    expect(auth.resetPassword).not.toHaveBeenCalled();
    await userEvent.clear(screen.getByLabelText("Senha nova"));
    await userEvent.type(screen.getByLabelText("Senha nova"), "senha-nova-456789");
    await userEvent.click(screen.getByRole("button", { name: "Salvar senha" }));
    expect(auth.resetPassword).toHaveBeenCalledWith({ newPassword: "senha-nova-456789", token: "abc" });
    expect(await screen.findByRole("status")).toHaveTextContent("Senha alterada");
  });

  it("com o link vencido, oferece um link novo", async () => {
    openAt("?error=INVALID_TOKEN");
    render(<ResetPasswordScreen />);
    expect(screen.getByRole("alert")).toHaveTextContent("Esse link venceu ou já foi usado.");
    expect(screen.getByRole("link", { name: "Pedir um link novo" })).toHaveAttribute("href", "/recuperar-senha");
  });

  it("se o token vencer no meio do caminho, mostra o mesmo aviso", async () => {
    openAt("?token=abc");
    auth.resetPassword.mockResolvedValue({ data: null, error: { code: "INVALID_TOKEN", status: 400 } });
    render(<ResetPasswordScreen />);
    await userEvent.type(screen.getByLabelText("Senha nova"), "senha-nova-456789");
    await userEvent.click(screen.getByRole("button", { name: "Salvar senha" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Esse link venceu ou já foi usado.");
  });
});

describe("ConfirmEmailScreen", () => {
  it("com o link válido, abre a conta", () => {
    render(<ConfirmEmailScreen />);
    expect(screen.getByRole("heading", { level: 1, name: "E-mail confirmado" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Abrir o app" })).toHaveAttribute("href", "/conta");
  });

  it("com o link vencido, manda entrar de novo", () => {
    openAt("?error=INVALID_TOKEN");
    render(<ConfirmEmailScreen />);
    expect(screen.getByRole("heading", { level: 1, name: "Link vencido" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Entrar" })).toHaveAttribute("href", "/entrar");
  });
});
