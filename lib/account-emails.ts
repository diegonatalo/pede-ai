import "server-only";
import { sendEmail } from "@/lib/email";
import { existingAccountMessage, resetPasswordMessage, verifyEmailMessage } from "@/lib/email-templates";
import { SITE_URL } from "@/lib/site";

/*
 * Os e-mails da conta no Better Auth, iguais em todos os projetos
 * (standard-kit/templates/db/lib/): confirmação de e-mail obrigatória e "esqueci
 * minha senha". O lib/auth.ts espalha `emailAndPassword` e `emailVerification` e
 * junta ACCOUNT_EMAIL_RATE_LIMITS ao `rateLimit.customRules`.
 *
 * As telas ficam em /recuperar-senha, /redefinir-senha e /confirmar-email.
 */

/** Tela do "esqueci minha senha", para o link do aviso de cadastro repetido. */
export const FORGOT_PASSWORD_PATH = "/recuperar-senha";

/** O link de confirmação vale 24 horas; o de trocar a senha, 1 hora. */
export const VERIFY_EMAIL_EXPIRES_IN = 60 * 60 * 24;
export const RESET_PASSWORD_EXPIRES_IN = 60 * 60;

/** Endereço do site, para os links dos e-mails. */
const siteUrl = () => (process.env.BETTER_AUTH_URL || SITE_URL).replace(/\/+$/, "");

type User = { id: string; name: string; email: string; emailVerified: boolean };

/** O pedaço do contexto do Better Auth usado aqui (`auth.$context`). */
type AuthContext = {
  internalAdapter: { updateUser: (id: string, data: { emailVerified: boolean }) => Promise<unknown> };
};

/**
 * Opções do Better Auth. `getContext` devolve o `auth.$context` (ex.:
 * `accountEmails(() => auth.$context)`), para confirmar o e-mail de quem trocou a senha.
 */
export const accountEmails = (getContext: () => Promise<AuthContext>) => ({
  emailAndPassword: {
    // sem confirmar o e-mail, não entra: o cadastro não abre sessão e o login responde
    // EMAIL_NOT_VERIFIED (e manda um link novo, em emailVerification.sendOnSignIn)
    requireEmailVerification: true,
    resetPasswordTokenExpiresIn: RESET_PASSWORD_EXPIRES_IN,
    // trocar a senha tira da conta os outros aparelhos (quem tinha a senha antiga)
    revokeSessionsOnPasswordReset: true,
    sendResetPassword: async ({ user, url }: { user: User; url: string }) => {
      await sendEmail(user.email, resetPasswordMessage({ name: user.name, url }));
    },
    // quem trocou a senha pelo link do e-mail provou que lê esse e-mail
    onPasswordReset: async ({ user }: { user: User }) => {
      if (user.emailVerified) return;
      await (await getContext()).internalAdapter.updateUser(user.id, { emailVerified: true });
    },
    // o cadastro com e-mail que já tem conta responde igual a um novo (para não revelar
    // quem tem conta); o aviso vai para o e-mail
    onExistingUserSignUp: async ({ user }: { user: User }) => {
      const url = `${siteUrl()}${FORGOT_PASSWORD_PATH}`;
      await sendEmail(user.email, existingAccountMessage({ name: user.name, url }));
    },
  },
  emailVerification: {
    sendOnSignUp: true,
    // tentar entrar sem confirmar (com a senha certa) manda um link novo
    sendOnSignIn: true,
    // o link do e-mail já entra na conta
    autoSignInAfterVerification: true,
    expiresIn: VERIFY_EMAIL_EXPIRES_IN,
    sendVerificationEmail: async ({ user, url }: { user: User; url: string }) => {
      await sendEmail(user.email, verifyEmailMessage({ name: user.name, url }));
    },
  },
});

/**
 * Os pedidos que mandam e-mail ficam mais apertados que o padrão do Better Auth (3 por
 * minuto), para ninguém encher a caixa de outra pessoa nem gastar a cota do Resend.
 */
export const ACCOUNT_EMAIL_RATE_LIMITS = {
  "/sign-up/email": { window: 10 * 60, max: 5 },
  "/request-password-reset": { window: 10 * 60, max: 3 },
  "/send-verification-email": { window: 10 * 60, max: 3 },
};
