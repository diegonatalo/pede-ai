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

export const SEAT_KEY = /^[^:]+:(kitchen|waiter|manager)$/;

/** Quem está agindo numa tela da equipe: o papel da tela e a pessoa. Só o papel nos testes. */
export type StaffActor = StaffRole | { role: StaffRole; staffId: string; name: string };

/** Telas do restaurante em que alguém entrou com PIN neste aparelho. */
export const rolesOf = (identity: StaffIdentity | null, restaurantId: string): StaffRole[] =>
  identity ? STAFF_ROLES.filter((role) => identity.seats[seatKey(restaurantId, role)]) : [];

export const IDENTITY_TTL_MS = 12 * 60 * 60 * 1000;

export const isStaffRole = (value: unknown): value is StaffRole =>
  typeof value === "string" && (STAFF_ROLES as readonly string[]).includes(value);
