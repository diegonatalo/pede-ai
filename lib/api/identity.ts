import type { StaffRole } from "@/types/domain";

export type { StaffRole };

export const STAFF_ROLES: readonly StaffRole[] = ["kitchen", "waiter", "manager"];

/** Aparelho do cliente: a mesa em que entrou e as comandas que abriu nela. */
export type CustomerIdentity = { sessionId: string; tabIds: string[]; exp: number };

/**
 * Pessoa da equipe que entrou numa tela, com a versão do PIN dela naquele momento: um PIN novo
 * derruba o assento. Cookie antigo, sem a versão, conta como a versão inicial (0).
 */
export type StaffSeat = { id: string; name: string; pinVersion?: number };

/** A versão do PIN com que a pessoa entrou nesta tela. */
export const seatPinVersion = (seat: StaffSeat) => seat.pinVersion ?? 0;

/**
 * Aparelho da equipe: quem entrou em cada tela de cada restaurante (um aparelho pode abrir várias
 * telas, e o dono pode ter mais de um restaurante). Chave: `restaurante:tela`.
 */
export type StaffIdentity = { seats: Partial<Record<string, StaffSeat>>; exp: number };

export const seatKey = (restaurantId: string, role: StaffRole) => `${restaurantId}:${role}`;

const SEAT_KEY = /^[^:]+:(kitchen|waiter|manager)$/;

/** Quem está agindo numa tela da equipe: o papel da tela e a pessoa. Só o papel nos testes. */
export type StaffActor = StaffRole | { role: StaffRole; staffId: string; name: string };

/** Telas do restaurante em que alguém entrou com PIN neste aparelho. */
export const rolesOf = (identity: StaffIdentity | null, restaurantId: string): StaffRole[] =>
  identity ? STAFF_ROLES.filter((role) => identity.seats[seatKey(restaurantId, role)]) : [];

export const IDENTITY_TTL_MS = 12 * 60 * 60 * 1000;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export const isStaffRole = (value: unknown): value is StaffRole =>
  typeof value === "string" && (STAFF_ROLES as readonly string[]).includes(value);

/** Lê o conteúdo do cookie do cliente; `null` se estiver malformado ou vencido. */
export const parseCustomerIdentity = (value: unknown, nowMs: number): CustomerIdentity | null => {
  if (!isRecord(value)) return null;
  const { sessionId, tabIds, exp } = value;
  if (typeof sessionId !== "string" || typeof exp !== "number" || exp <= nowMs) return null;
  if (!Array.isArray(tabIds) || !tabIds.every((id) => typeof id === "string")) return null;
  return { sessionId, tabIds, exp };
};

const isSeat = (value: unknown): value is StaffSeat =>
  isRecord(value) &&
  typeof value.id === "string" &&
  typeof value.name === "string" &&
  (value.pinVersion === undefined || (Number.isInteger(value.pinVersion) && (value.pinVersion as number) >= 0));

export const parseStaffIdentity = (value: unknown, nowMs: number): StaffIdentity | null => {
  if (!isRecord(value)) return null;
  const { seats, exp } = value;
  if (typeof exp !== "number" || exp <= nowMs || !isRecord(seats)) return null;
  const parsed: Partial<Record<string, StaffSeat>> = {};
  for (const [key, seat] of Object.entries(seats)) {
    if (!SEAT_KEY.test(key) || !isSeat(seat)) return null;
    parsed[key] = { id: seat.id, name: seat.name, ...(seat.pinVersion !== undefined && { pinVersion: seat.pinVersion }) };
  }
  return Object.keys(parsed).length > 0 ? { seats: parsed, exp } : null;
};
