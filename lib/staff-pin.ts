import { createHmac } from "node:crypto";
import { readSessionSecret } from "@/lib/api/config";

/** PIN da equipe: 4 a 8 dígitos (os da demonstração têm 4; os gerados, 6). */
export const isStaffPin = (value: unknown): value is string => typeof value === "string" && /^\d{4,8}$/.test(value);

export const STAFF_PIN_LENGTH = 6;

/**
 * Bloqueio do PIN, por pessoa: a cada `every` erros seguidos, o login dela fica parado por
 * `baseMs`, e o tempo dobra a cada novo bloqueio até `maxMs`. Um PIN certo zera a contagem.
 * Por pessoa, quem tenta adivinhar fica preso ao PIN de quem escolheu (10^6 combinações),
 * e errar de propósito só trava aquela pessoa, nunca a equipe toda.
 */
export const STAFF_PIN_POLICY = { every: 5, baseMs: 60_000, maxMs: 60 * 60_000 } as const;

export type StaffPinPolicy = { every: number; baseMs: number; maxMs: number };

/**
 * Por quanto tempo bloquear depois do erro número `failedAttempts` (contando este), ou
 * `null` se ele ainda não bloqueia. O Postgres faz a mesma conta em SQL (lib/store/postgres.ts).
 */
export const staffPinLockMs = (failedAttempts: number, policy: StaffPinPolicy = STAFF_PIN_POLICY): number | null => {
  if (failedAttempts <= 0 || failedAttempts % policy.every !== 0) return null;
  const locks = failedAttempts / policy.every;
  return Math.min(policy.baseMs * 2 ** Math.min(locks - 1, 30), policy.maxMs);
};

/** Sorteia um PIN de 6 dígitos com `crypto.getRandomValues` (viés do módulo desprezível). */
export const generateStaffPin = (
  random: (array: Uint32Array) => Uint32Array = (array) => crypto.getRandomValues(array),
): string => {
  const [value] = random(new Uint32Array(1));
  return String(value % 10 ** STAFF_PIN_LENGTH).padStart(STAFF_PIN_LENGTH, "0");
};

/**
 * Chave guardada no banco no lugar do PIN: HMAC com a chave do app e o restaurante.
 * Com ela dá para achar a pessoa pelo PIN numa consulta e impedir PIN repetido no restaurante;
 * quem vê só o banco não descobre os PINs (precisaria também da chave do app).
 */
export const staffPinKeyFor =
  (secret: string) =>
  (restaurantId: string, pin: string): string =>
    createHmac("sha256", secret).update(`${restaurantId}:${pin}`).digest("base64url");

export type StaffPinKey = ReturnType<typeof staffPinKeyFor>;

/** Chave com o segredo do ambiente (`SESSION_SECRET`). */
export const defaultStaffPinKey = (): StaffPinKey => staffPinKeyFor(readSessionSecret(process.env));
