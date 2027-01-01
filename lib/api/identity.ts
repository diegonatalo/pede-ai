import type { StaffRole } from "@/types/domain";

export type { StaffRole };

export const STAFF_ROLES: readonly StaffRole[] = ["kitchen", "waiter", "manager"];

/** Uma mesa (sessão) em que o aparelho entrou e as comandas que abriu nela. */
export type TableTabs = { sessionId: string; tabIds: string[] };

/**
 * Aparelho do cliente: a mesa em que está e as comandas que abriu nela. `previous` guarda as mesas de
 * antes em que ele deixou comanda, da mais recente para a mais antiga: voltando, com o código, elas voltam.
 */
export type CustomerIdentity = TableTabs & { previous?: TableTabs[]; exp: number };

/** Mesas de antes guardadas no cookie, e comandas de cada uma: o cookie tem tamanho máximo. */
export const MAX_PREVIOUS_TABLES = 3;
const MAX_PREVIOUS_TABS = 5;

/** O aparelho entra numa mesa: a anterior vai para `previous`, e uma já visitada volta com as comandas dela. */
export const enterTable = (identity: CustomerIdentity | null, sessionId: string): Omit<CustomerIdentity, "exp"> => {
  const visited: TableTabs[] = identity ? [identity, ...(identity.previous ?? [])] : [];
  const tabIds = visited.find((entry) => entry.sessionId === sessionId)?.tabIds ?? [];
  const previous = visited
    .filter((entry) => entry.sessionId !== sessionId && entry.tabIds.length > 0)
    .slice(0, MAX_PREVIOUS_TABLES)
    .map((entry) => ({ sessionId: entry.sessionId, tabIds: entry.tabIds.slice(-MAX_PREVIOUS_TABS) }));
  return { sessionId, tabIds, ...(previous.length > 0 && { previous }) };
};

/** A mesa fechou: o aparelho volta para a anterior, se deixou comanda em alguma; senão, sai (`null`). */
export const leaveTable = ({ previous = [], exp }: CustomerIdentity): CustomerIdentity | null => {
  const [last, ...rest] = previous;
  return last ? { ...last, ...(rest.length > 0 && { previous: rest }), exp } : null;
};

/**
 * Pessoa da equipe que entrou numa tela, com a versão do PIN dela naquele momento: um PIN novo
 * derruba o assento. Cookie antigo, sem a versão, conta como a versão inicial (0). `exp` é até quando
 * esta entrada vale, contado dela mesma; cookie antigo, sem ele, usa o do cookie (`seatExp`).
 */
export type StaffSeat = { id: string; name: string; pinVersion?: number; exp?: number };

/** A versão do PIN com que a pessoa entrou nesta tela. */
export const seatPinVersion = (seat: StaffSeat) => seat.pinVersion ?? 0;

/**
 * Aparelho da equipe: quem entrou em cada tela de cada restaurante (um aparelho pode abrir várias
 * telas, e o dono pode ter mais de um restaurante). Chave: `restaurante:tela`. `exp` é a validade do
 * cookie, a da última entrada; cada tela vence na própria hora.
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

/** Até quando a entrada de uma tela vale. */
export const seatExp = (seat: StaffSeat | undefined, identity: Pick<StaffIdentity, "exp">) => seat?.exp ?? identity.exp;

/**
 * A pessoa entra numa tela, por `IDENTITY_TTL_MS`. As outras telas do aparelho ficam com a validade que
 * tinham: num tablet que todos usam, cada entrada nova renovava também a do gerente esquecida aberta.
 */
export const enterSeat = (identity: StaffIdentity | null, key: string, seat: Omit<StaffSeat, "exp">, now: number): StaffIdentity => {
  const exp = now + IDENTITY_TTL_MS;
  const others = Object.entries(identity?.seats ?? {}).map(
    ([otherKey, other]) => [otherKey, other && identity ? { ...other, exp: seatExp(other, identity) } : other] as const,
  );
  return { seats: { ...Object.fromEntries(others), [key]: { ...seat, exp } }, exp };
};

/** Quando a pessoa entrou nesta tela (o acesso vale `IDENTITY_TTL_MS` a partir daí). */
export const signedInAt = (identity: StaffIdentity, key: string) =>
  new Date(seatExp(identity.seats[key], identity) - IDENTITY_TTL_MS).toISOString();

export const isStaffRole = (value: unknown): value is StaffRole =>
  typeof value === "string" && (STAFF_ROLES as readonly string[]).includes(value);
