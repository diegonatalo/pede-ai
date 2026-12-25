// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const sendEmail = vi.hoisted(() => vi.fn<(to: string, content: { subject: string; text: string }) => Promise<void>>());
vi.mock("@/lib/email", () => ({ sendEmail }));

const {
  ACCOUNT_EMAIL_LIMITS,
  ACCOUNT_EMAIL_RATE_LIMITS,
  DAILY_EMAIL_LIMIT_KEYS,
  FORGOT_PASSWORD_PATH,
  accountEmailAllowance,
  accountEmails,
  recipientLimitKey,
} = await import("@/lib/account-emails");
const templates = await import("@/lib/email-templates");
const { SITE_URL } = await import("@/lib/site");

const user = { id: "u1", name: "Ana", email: "ana@exemplo.test", emailVerified: false };
const updateUser = vi.fn<(id: string, data: { emailVerified: boolean }) => Promise<unknown>>(async () => ({}));
const allow = vi.fn<(to: string, budget: string) => Promise<boolean>>(async () => true);
const options = accountEmails(async () => ({ internalAdapter: { updateUser } }), allow);

beforeEach(() => {
  allow.mockReset();
  allow.mockResolvedValue(true);
  sendEmail.mockReset();
  updateUser.mockClear();
  vi.unstubAllEnvs();
});

describe("accountEmails", () => {
  it("exige o e-mail confirmado e tira os outros aparelhos ao trocar a senha", () => {
    expect(options.emailAndPassword.requireEmailVerification).toBe(true);
    expect(options.emailAndPassword.revokeSessionsOnPasswordReset).toBe(true);
    expect(options.emailVerification).toMatchObject({ sendOnSignUp: true, sendOnSignIn: true, autoSignInAfterVerification: true });
  });

  it("manda cada link no e-mail certo", async () => {
    const url = "https://exemplo.test/link";
    await options.emailVerification.sendVerificationEmail({ user, url });
    await options.emailAndPassword.sendResetPassword({ user, url });
    expect(sendEmail.mock.calls).toEqual([
      [user.email, templates.verifyEmailMessage({ url })],
      [user.email, templates.resetPasswordMessage({ url })],
    ]);
  });

  it("o aviso de cadastro repetido leva ao esqueci minha senha do site", async () => {
    vi.stubEnv("BETTER_AUTH_URL", "");
    await options.emailAndPassword.onExistingUserSignUp({ user });
    const url = `${SITE_URL}${FORGOT_PASSWORD_PATH}`;
    expect(sendEmail).toHaveBeenCalledWith(user.email, templates.existingAccountMessage({ url }));
  });

  it("trocar a senha pelo link confirma o e-mail, só se ainda não estava confirmado", async () => {
    await options.emailAndPassword.onPasswordReset({ user });
    expect(updateUser).toHaveBeenCalledWith("u1", { emailVerified: true });
    updateUser.mockClear();
    await options.emailAndPassword.onPasswordReset({ user: { ...user, emailVerified: true } });
    expect(updateUser).not.toHaveBeenCalled();
  });

  it("limita os pedidos que mandam e-mail", () => {
    expect(Object.keys(ACCOUNT_EMAIL_RATE_LIMITS)).toEqual([
      "/sign-up/email",
      "/request-password-reset",
      "/send-verification-email",
    ]);
  });

  it("passando do limite de envios, o e-mail não sai e o pedido não falha", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    allow.mockResolvedValue(false);
    await options.emailVerification.sendVerificationEmail({ user, url: "https://exemplo.test/link" });
    await options.emailAndPassword.sendResetPassword({ user, url: "https://exemplo.test/link" });
    await options.emailAndPassword.onExistingUserSignUp({ user });
    expect(allow).toHaveBeenCalledTimes(3);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("só a troca de senha de quem confirmou o e-mail usa a parte reservada", async () => {
    const url = "https://exemplo.test/link";
    await options.emailVerification.sendVerificationEmail({ user, url });
    await options.emailAndPassword.onExistingUserSignUp({ user: { ...user, emailVerified: true } });
    await options.emailAndPassword.sendResetPassword({ user, url });
    await options.emailAndPassword.sendResetPassword({ user: { ...user, emailVerified: true }, url });
    expect(allow.mock.calls).toEqual([
      [user.email, "newAccounts"],
      [user.email, "newAccounts"],
      [user.email, "newAccounts"],
      [user.email, "confirmedAccounts"],
    ]);
  });
});

describe("accountEmailAllowance", () => {
  const counter = () => {
    const counts = new Map<string, number>();
    return vi.fn(async (key: string, limit: { max: number }) => {
      counts.set(key, (counts.get(key) ?? 0) + 1);
      return counts.get(key)! <= limit.max;
    });
  };

  it("limita por destinatário, sem diferença de maiúsculas e espaços", async () => {
    const consume = counter();
    const allowed = accountEmailAllowance(consume);
    const results = [];
    for (let i = 0; i <= ACCOUNT_EMAIL_LIMITS.perRecipient.max; i++) results.push(await allowed(i % 2 ? " ANA@exemplo.test" : "ana@exemplo.test", "newAccounts"));
    expect(results.at(-1)).toBe(false);
    expect(results.slice(0, -1).every(Boolean)).toBe(true);
    expect(await allowed("bia@exemplo.test", "newAccounts")).toBe(true);
  });

  it("guarda só o hash do e-mail na chave", () => {
    expect(recipientLimitKey("Ana@Exemplo.test ")).toBe(recipientLimitKey("ana@exemplo.test"));
    expect(recipientLimitKey("ana@exemplo.test")).not.toContain("ana");
  });

  it("tem um teto por dia para o app, e quem passou do próprio limite não gasta o teto", async () => {
    const consume = counter();
    const allowed = accountEmailAllowance(consume);
    for (let i = 0; i < 5; i++) await allowed("ana@exemplo.test", "newAccounts");
    const daily = consume.mock.calls.filter(([key]) => key === DAILY_EMAIL_LIMIT_KEYS.newAccounts).length;
    expect(daily).toBe(ACCOUNT_EMAIL_LIMITS.perRecipient.max);
    for (let i = 0; i < ACCOUNT_EMAIL_LIMITS.newAccountsDaily.max; i++) await allowed(`p${i}@exemplo.test`, "newAccounts");
    expect(await allowed("nova@exemplo.test", "newAccounts")).toBe(false);
  });

  it("cadastros em massa não impedem a troca de senha de quem já tem conta", async () => {
    const allowed = accountEmailAllowance(counter());
    for (let i = 0; i < 200; i++) await allowed(`falso${i}@exemplo.test`, "newAccounts");
    expect(await allowed("outra@exemplo.test", "newAccounts")).toBe(false);
    expect(await allowed("ana@exemplo.test", "confirmedAccounts")).toBe(true);
  });

  it("os dois tetos somados não passam de 50 envios por dia", () => {
    const { newAccountsDaily, confirmedAccountsDaily } = ACCOUNT_EMAIL_LIMITS;
    expect(newAccountsDaily.max + confirmedAccountsDaily.max).toBe(50);
  });
});
