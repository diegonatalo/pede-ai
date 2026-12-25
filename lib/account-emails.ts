import "server-only";
import { createHash } from "node:crypto";
import { sendEmail } from "@/lib/email";
import { existingAccountMessage, resetPasswordMessage, verifyEmailMessage } from "@/lib/email-templates";
import { SITE_URL } from "@/lib/site";

/*
 * Os e-mails da conta no Better Auth, iguais em todos os projetos
 * (standard-kit/templates/db/lib/): confirmação de e-mail obrigatória e "esqueci
 * minha senha". O lib/auth.ts espalha `emailAndPassword` e `emailVerification` e
 * junta ACCOUNT_EMAIL_RATE_LIMITS ao `rateLimit.customRules`.
 *
 * Os limites do Better Auth contam por IP; com vários IPs, alguém ainda mandaria e-mail
 * sem parar para um endereço (ou gastaria a cota do Resend, que é a mesma para os apps
 * do domínio). Por isso cada envio passa também por `allow` (ACCOUNT_EMAIL_LIMITS): por
 * destinatário e por um teto diário do app. O teto é dividido em dois: qualquer pessoa pode
 * provocar os e-mails de cadastro, então eles não gastam a parte de quem já confirmou a
 * conta e quer trocar a senha. Passando do limite, o e-mail não sai, sem erro: a tela
 * responde igual, para não revelar o limite nem quem tem conta.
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

/** Quantos pedidos (`max`) cabem em cada janela de `windowMs` milissegundos. */
type Limit = { windowMs: number; max: number };

const DAY_MS = 24 * 60 * 60_000;

/**
 * Os limites de envio: por destinatário e o teto do app por dia. Os dois tetos somam 50,
 * para caber na cota diária do Resend, que é uma só para todos os apps.
 */
export const ACCOUNT_EMAIL_LIMITS = {
  perRecipient: { windowMs: 60 * 60_000, max: 3 },
  /** Cadastro, confirmação de e-mail e aviso de cadastro repetido. */
  newAccountsDaily: { windowMs: DAY_MS, max: 30 },
  /** Troca de senha de quem já confirmou o e-mail. */
  confirmedAccountsDaily: { windowMs: DAY_MS, max: 20 },
} satisfies Record<string, Limit>;

/** Chave do limite de um destinatário: o e-mail não fica no banco, só o hash dele. */
export const recipientLimitKey = (email: string) =>
  `email:to:${createHash("sha256").update(email.trim().toLowerCase()).digest("hex")}`;

/** De qual teto diário sai o e-mail. */
export type EmailBudget = "newAccounts" | "confirmedAccounts";

/** Chave de cada teto diário de envios do app. */
export const DAILY_EMAIL_LIMIT_KEYS = {
  newAccounts: "email:daily:new",
  confirmedAccounts: "email:daily:confirmed",
} satisfies Record<EmailBudget, string>;

/** Diz se um e-mail para `to` ainda pode sair; conta o envio quando pode. */
export type EmailAllowance = (to: string, budget: EmailBudget) => Promise<boolean>;

/**
 * O `allow` de accountEmails a partir de um contador (o `consumeRateLimit` de
 * lib/account-rate-limit.ts). O destinatário vem antes: quem já passou do limite dele
 * não gasta o teto do dia.
 */
export const accountEmailAllowance =
  (consume: (key: string, limit: Limit) => Promise<boolean>): EmailAllowance =>
  async (to, budget) =>
    (await consume(recipientLimitKey(to), ACCOUNT_EMAIL_LIMITS.perRecipient)) &&
    (await consume(DAILY_EMAIL_LIMIT_KEYS[budget], ACCOUNT_EMAIL_LIMITS[`${budget}Daily`]));

/** O pedaço do contexto do Better Auth usado aqui (`auth.$context`). */
type AuthContext = {
  internalAdapter: { updateUser: (id: string, data: { emailVerified: boolean }) => Promise<unknown> };
};

/**
 * Opções do Better Auth. `getContext` devolve o `auth.$context`, para confirmar o e-mail
 * de quem trocou a senha; `allow` limita os envios (ex.:
 * `accountEmails(() => auth.$context, accountEmailAllowance(consumeRateLimit))`).
 */
export const accountEmails = (getContext: () => Promise<AuthContext>, allow: EmailAllowance) => {
  const send = async (to: string, budget: EmailBudget, content: Parameters<typeof sendEmail>[1]) => {
    // sem o endereço no log: o limite é o que importa saber
    if (!(await allow(to, budget))) return console.warn(`E-mail da conta não enviado: limite de envios (${budget}).`);
    await sendEmail(to, content);
  };
  return {
  emailAndPassword: {
    // sem confirmar o e-mail, não entra: o cadastro não abre sessão e o login responde
    // EMAIL_NOT_VERIFIED (e manda um link novo, em emailVerification.sendOnSignIn)
    requireEmailVerification: true,
    resetPasswordTokenExpiresIn: RESET_PASSWORD_EXPIRES_IN,
    // trocar a senha tira da conta os outros aparelhos (quem tinha a senha antiga)
    revokeSessionsOnPasswordReset: true,
    sendResetPassword: async ({ user, url }: { user: User; url: string }) => {
      // quem não confirmou o e-mail pode ser um cadastro falso: não gasta a parte reservada
      await send(user.email, user.emailVerified ? "confirmedAccounts" : "newAccounts", resetPasswordMessage({ url }));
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
      await send(user.email, "newAccounts", existingAccountMessage({ url }));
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
      await send(user.email, "newAccounts", verifyEmailMessage({ url }));
    },
  },
  };
};

/**
 * Os pedidos que mandam e-mail ficam mais apertados que o padrão do Better Auth (3 por
 * minuto), para ninguém encher a caixa de outra pessoa nem gastar a cota do Resend.
 */
export const ACCOUNT_EMAIL_RATE_LIMITS = {
  "/sign-up/email": { window: 10 * 60, max: 5 },
  "/request-password-reset": { window: 10 * 60, max: 3 },
  "/send-verification-email": { window: 10 * 60, max: 3 },
};
