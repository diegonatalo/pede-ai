import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SignInForm } from "@/components/account/sign-in-form";
import { TERMS_VERSION } from "@/lib/terms";

const auth = vi.hoisted(() => ({
  signIn: { email: vi.fn() },
  signUp: { email: vi.fn() },
  sendVerificationEmail: vi.fn(),
}));

vi.mock("@/lib/auth/client", () => ({ authClient: auth }));

afterEach(() => {
  vi.clearAllMocks();
});

const signUpUntilCheckEmail = async () => {
  await userEvent.click(screen.getByRole("button", { name: "Criar conta" }));
  expect(screen.getByRole("heading", { name: "Criar sua conta" })).toBeInTheDocument();
  await userEvent.type(screen.getByLabelText("Seu nome"), "Diego");
  await userEvent.type(screen.getByLabelText("E-mail"), "dono@exemplo.com");
  await userEvent.type(screen.getByLabelText("Senha"), "senha-forte-1");
  expect(screen.getByLabelText("Senha")).toHaveAccessibleDescription("Pelo menos 8 caracteres.");
  await userEvent.click(screen.getByRole("button", { name: "Criar minha conta" }));
  // Sem aceitar os termos, o formulário não envia.
  expect(auth.signUp.email).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole("checkbox", { name: /Li e aceito/ }));
  await userEvent.click(screen.getByRole("button", { name: "Criar minha conta" }));
};

describe("SignInForm", () => {
  it("entra com e-mail e senha", async () => {
    auth.signIn.email.mockResolvedValue({ data: {}, error: null });
    const onSignedIn = vi.fn();
    render(<SignInForm onSignedIn={onSignedIn} />);
    await userEvent.type(screen.getByLabelText("E-mail"), " dono@exemplo.com ");
    await userEvent.type(screen.getByLabelText("Senha"), "senha-forte-1");
    await userEvent.click(screen.getByRole("button", { name: "Entrar na conta" }));
    expect(auth.signIn.email).toHaveBeenCalledWith({
      email: "dono@exemplo.com",
      password: "senha-forte-1",
      callbackURL: "/confirmar-email",
    });
    expect(onSignedIn).toHaveBeenCalledOnce();
  });

  it("no modo entrar, tem o link do esqueci minha senha", async () => {
    render(<SignInForm onSignedIn={vi.fn()} />);
    expect(screen.getByRole("link", { name: "Esqueci minha senha" })).toHaveAttribute("href", "/recuperar-senha");
    await userEvent.click(screen.getByRole("button", { name: "Criar conta" }));
    expect(screen.queryByRole("link", { name: "Esqueci minha senha" })).not.toBeInTheDocument();
  });

  it("cria a conta e pede para confirmar o e-mail, sem entrar", async () => {
    auth.signUp.email.mockResolvedValue({ data: {}, error: null });
    const onSignedIn = vi.fn();
    render(<SignInForm onSignedIn={onSignedIn} />);
    await signUpUntilCheckEmail();
    expect(auth.signUp.email).toHaveBeenCalledWith({
      name: "Diego",
      email: "dono@exemplo.com",
      password: "senha-forte-1",
      termsVersion: TERMS_VERSION,
      callbackURL: "/confirmar-email",
    });
    expect(onSignedIn).not.toHaveBeenCalled();
    expect(await screen.findByRole("heading", { name: "Confira seu e-mail" })).toBeInTheDocument();
    expect(screen.getByText("dono@exemplo.com")).toBeInTheDocument();
    // a tela troca sem navegação: o foco vai ao título e o <title> acompanha
    expect(screen.getByRole("heading", { name: "Confira seu e-mail" })).toHaveFocus();
    expect(document.title).toBe("Confira seu e-mail");
  });

  it("mostra a senha digitada com o botão do campo", async () => {
    render(<SignInForm onSignedIn={vi.fn()} />);
    const field = screen.getByLabelText("Senha");
    expect(field).toHaveAttribute("type", "password");
    const toggle = screen.getByRole("button", { name: "Mostrar senha" });
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    await userEvent.click(toggle);
    expect(field).toHaveAttribute("type", "text");
    expect(toggle).toHaveAttribute("aria-pressed", "true");
  });

  it("reenvia o link de confirmação", async () => {
    auth.signUp.email.mockResolvedValue({ data: {}, error: null });
    auth.sendVerificationEmail.mockResolvedValue({ data: {}, error: null });
    render(<SignInForm onSignedIn={vi.fn()} />);
    await signUpUntilCheckEmail();
    await userEvent.click(await screen.findByRole("button", { name: "Reenviar e-mail" }));
    expect(auth.sendVerificationEmail).toHaveBeenCalledWith({ email: "dono@exemplo.com", callbackURL: "/confirmar-email" });
    expect(await screen.findByRole("status")).toHaveTextContent(/Enviamos outro link/);
    // o botão não fica `disabled` durante o envio: o foco continua nele
    expect(screen.getByRole("button", { name: "Reenviar e-mail" })).toHaveFocus();
  });

  it("ao entrar sem confirmar, mostra o aviso de conta não confirmada", async () => {
    auth.signIn.email.mockResolvedValue({ data: null, error: { code: "EMAIL_NOT_VERIFIED", status: 403 } });
    const onSignedIn = vi.fn();
    render(<SignInForm onSignedIn={onSignedIn} />);
    await userEvent.type(screen.getByLabelText("E-mail"), "dono@exemplo.com");
    await userEvent.type(screen.getByLabelText("Senha"), "senha-forte-1");
    await userEvent.click(screen.getByRole("button", { name: "Entrar na conta" }));
    expect(await screen.findByRole("heading", { name: "Confira seu e-mail" })).toBeInTheDocument();
    expect(screen.getByText(/ainda não foi confirmada/)).toBeInTheDocument();
    expect(onSignedIn).not.toHaveBeenCalled();
    // volta para o formulário de entrar
    await userEvent.click(screen.getByRole("button", { name: "Voltar para entrar" }));
    expect(screen.getByRole("heading", { name: "Entrar na sua conta" })).toBeInTheDocument();
  });

  it("mostra o erro em português e limpa a senha", async () => {
    auth.signIn.email.mockResolvedValue({ data: null, error: { code: "INVALID_EMAIL_OR_PASSWORD", status: 401 } });
    const onSignedIn = vi.fn();
    render(<SignInForm onSignedIn={onSignedIn} />);
    await userEvent.type(screen.getByLabelText("E-mail"), "dono@exemplo.com");
    await userEvent.type(screen.getByLabelText("Senha"), "errada-123");
    await userEvent.click(screen.getByRole("button", { name: "Entrar na conta" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("E-mail ou senha errados.");
    expect(screen.getByLabelText("Senha")).toHaveValue("");
    expect(onSignedIn).not.toHaveBeenCalled();
  });
});
