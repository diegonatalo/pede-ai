import { PASSWORD_MIN } from "@/lib/auth/config";
import { releaseClockText, waitText } from "@/lib/wait";

/** Senha mais longa que isso o Better Auth recusa (padrão dele: 128). */
const PASSWORD_MAX = 128;

/** Mensagens em português para os códigos de erro do Better Auth que a tela pode receber. */
// Nenhuma mensagem diz se um e-mail tem conta (hoje o Better Auth nem devolve esses erros com a
// confirmação de e-mail ligada; se um dia devolver, a tela continua sem revelar quem tem conta).
const NOT_CREATED = "Não foi possível criar a conta com esses dados. Se você já tem conta, tente entrar.";

const MESSAGES: Record<string, string> = {
  USER_ALREADY_EXISTS: NOT_CREATED,
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: NOT_CREATED,
  INVALID_EMAIL_OR_PASSWORD: "E-mail ou senha errados.",
  INVALID_EMAIL: "Este e-mail não parece válido.",
  INVALID_PASSWORD: "Senha errada.",
  PASSWORD_REQUIRED: "Digite a sua senha para excluir a conta.",
  INVALID_NAME: "O nome precisa ter de 1 a 60 caracteres.",
  PASSWORD_TOO_SHORT: "A senha precisa ter pelo menos 8 caracteres.",
  PASSWORD_TOO_LONG: "A senha está longa demais.",
  USER_NOT_FOUND: "E-mail ou senha errados.",
  TERMS_NOT_ACCEPTED: "Para continuar, aceite os termos de uso.",
  FAILED_TO_CREATE_USER: "Não deu para criar a conta agora. Tente de novo.",
  EMAIL_NOT_VERIFIED: "Confirme seu e-mail antes de entrar. Enviamos um link novo para a sua caixa de entrada.",
  INVALID_TOKEN: "Esse link venceu ou já foi usado. Peça um novo.",
  TOKEN_EXPIRED: "Esse link venceu ou já foi usado. Peça um novo.",
};

const TOO_MANY = "Muitas tentativas. Espere um pouco e tente de novo.";
const FALLBACK = "Algo deu errado. Tente de novo.";

/** Formato simples de e-mail (o servidor confere de novo). */
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Erro do campo de e-mail ("esqueci minha senha"), ou `undefined` se estiver certo. */
export const emailError = (email: string): string | undefined => {
  const value = email.trim();
  if (!value) return "Digite o seu e-mail.";
  if (!EMAIL_PATTERN.test(value)) return MESSAGES.INVALID_EMAIL;
  return undefined;
};

/** Erro do campo de senha nova, ou `undefined` se estiver certa. */
export const newPasswordError = (password: string): string | undefined => {
  if (!password) return "Digite a senha nova.";
  if (password.length < PASSWORD_MIN) return MESSAGES.PASSWORD_TOO_SHORT;
  if (password.length > PASSWORD_MAX) return MESSAGES.PASSWORD_TOO_LONG;
  return undefined;
};

/**
 * O limite de tentativas, com o tempo exato de espera quando o servidor manda (`retryAfter`, em
 * segundos; ver `withRetryAfterInBody`) e a hora em que libera.
 */
const tooManyMessage = (retryAfter: unknown, now: number) => {
  if (typeof retryAfter !== "number" || !Number.isFinite(retryAfter) || retryAfter <= 0) return TOO_MANY;
  const clock = releaseClockText(retryAfter, now);
  return `Muitas tentativas. Espere ${waitText(retryAfter)} e tente de novo.${clock ? ` ${clock}` : ""}`;
};

/** Traduz o erro do cliente do Better Auth (`{ code, status, message }`) para mostrar na tela. */
export const authErrorMessage = (
  error: { code?: string; status?: number; retryAfter?: unknown } | null | undefined,
  now: number = Date.now(),
) => {
  if (!error) return FALLBACK;
  if (error.status === 429) return tooManyMessage(error.retryAfter, now);
  return (error.code && MESSAGES[error.code]) || FALLBACK;
};
