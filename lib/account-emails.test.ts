// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const sendEmail = vi.hoisted(() => vi.fn<(to: string, content: { subject: string; text: string }) => Promise<void>>());
vi.mock("@/lib/email", () => ({ sendEmail }));

const { ACCOUNT_EMAIL_RATE_LIMITS, FORGOT_PASSWORD_PATH, accountEmails } = await import("@/lib/account-emails");
const templates = await import("@/lib/email-templates");
const { SITE_URL } = await import("@/lib/site");

const user = { id: "u1", name: "Ana", email: "ana@exemplo.test", emailVerified: false };
const updateUser = vi.fn<(id: string, data: { emailVerified: boolean }) => Promise<unknown>>(async () => ({}));
const options = accountEmails(async () => ({ internalAdapter: { updateUser } }));

beforeEach(() => {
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
      [user.email, templates.verifyEmailMessage({ name: user.name, url })],
      [user.email, templates.resetPasswordMessage({ name: user.name, url })],
    ]);
  });

  it("o aviso de cadastro repetido leva ao esqueci minha senha do site", async () => {
    vi.stubEnv("BETTER_AUTH_URL", "");
    await options.emailAndPassword.onExistingUserSignUp({ user });
    const url = `${SITE_URL}${FORGOT_PASSWORD_PATH}`;
    expect(sendEmail).toHaveBeenCalledWith(user.email, templates.existingAccountMessage({ name: user.name, url }));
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
});
