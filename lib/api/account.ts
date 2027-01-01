import { confirmBody, leaveBody, newRestaurantBody, parseWith, slugBody } from "@/lib/api/schema";
import { enterSeat, seatKey, type StaffIdentity } from "@/lib/api/identity";
import { error, jsonItems, streamed, success, withHead, type ApiResult } from "@/lib/api/result";
import {
  isReservedSlug,
  isValidSlug,
  MAX_RESTAURANTS_PER_OWNER,
  newRestaurantData,
  ownerStaffIdFor,
} from "@/lib/restaurant-template";
import type { PushStore } from "@/lib/push";
import type { RestaurantRegistry, Store } from "@/types/store";

/** Conta logada (Better Auth): só o que os serviços usam. */
export type AccountUser = { id: string; name: string };

const NAME_MIN = 2;
const NAME_MAX = 60;

export type AccountDeps = {
  registry: RestaurantRegistry;
  now: () => string;
  newId: () => string;
  newPin: () => string;
};

/** Restaurantes da conta. */
export const listOwnRestaurants = async (registry: RestaurantRegistry, user: AccountUser): Promise<ApiResult> =>
  success({ restaurants: await registry.listByOwner(user.id) });

/**
 * Cria o restaurante da conta com o salão e o cardápio de exemplo. O dono entra na equipe como
 * gerente, com um PIN mostrado uma vez só (para entrar pelos aparelhos do restaurante).
 */
export const createOwnRestaurant = async (deps: AccountDeps, user: AccountUser, body: unknown): Promise<ApiResult> => {
  const input = parseWith(newRestaurantBody, body);
  if (!input) return error("invalid_input");
  const name = input.name.trim();
  const slug = input.slug.trim();
  if (name.length < NAME_MIN || name.length > NAME_MAX) return error("invalid_input");
  if (isReservedSlug(slug)) return error("slug_taken");
  if (!isValidSlug(slug)) return error("invalid_slug");
  if ((await deps.registry.listByOwner(user.id)).length >= MAX_RESTAURANTS_PER_OWNER) {
    return error("too_many_restaurants");
  }

  const id = deps.newId();
  const pin = deps.newPin();
  const created = await deps.registry.create(
    newRestaurantData({
      id,
      slug,
      name,
      ownerUserId: user.id,
      owner: { staffId: ownerStaffIdFor(id), name: user.name.trim() || "Dono", pin },
      createdAt: deps.now(),
      newId: deps.newId,
    }),
  );
  if (!created) return error("slug_taken");
  return success({ restaurant: { id, slug, name, ownerUserId: user.id }, pin });
};

/**
 * Apaga um restaurante da conta. Pede o endereço digitado de novo (`confirm`), como confirmação:
 * não tem volta.
 */
export const deleteOwnRestaurant = async (
  registry: RestaurantRegistry,
  user: AccountUser,
  body: unknown,
): Promise<ApiResult> => {
  const slug = parseWith(slugBody, body)?.slug ?? "";
  const record = slug ? await registry.findBySlug(slug) : null;
  if (!record || record.ownerUserId !== user.id) return error("restaurant_not_found");
  if (parseWith(confirmBody, body)?.confirm !== record.slug) return error("invalid_input");
  await registry.remove(record.id);
  return success({ deleted: record.slug });
};

/** Apaga todos os restaurantes da conta (antes de apagar a própria conta). */
export const deleteOwnedRestaurants = async (registry: RestaurantRegistry, userId: string) => {
  for (const record of await registry.listByOwner(userId)) await registry.remove(record.id);
};

/**
 * O dono entra na tela do gerente do próprio restaurante sem digitar o PIN: a conta já prova
 * quem é. Grava a tela no cookie da equipe, como o login com PIN faria.
 */
export const enterAsOwner = async (
  registry: RestaurantRegistry,
  storeFor: (restaurantId: string) => Store,
  user: AccountUser,
  identity: StaffIdentity | null,
  body: unknown,
  nowMs: number,
): Promise<ApiResult> => {
  const slug = parseWith(slugBody, body)?.slug ?? "";
  const record = slug ? await registry.findBySlug(slug) : null;
  // Restaurante de outra conta responde como inexistente: não confirma que o endereço existe.
  if (!record || record.ownerUserId !== user.id) return error("restaurant_not_found");
  const member = await storeFor(record.id).getStaffMember(ownerStaffIdFor(record.id));
  if (!member?.active) return error("forbidden");
  const seat = { id: member.id, name: member.name, pinVersion: member.pinVersion };
  return success({ slug: record.slug }, { staff: enterSeat(identity, seatKey(record.id, "manager"), seat, nowMs) });
};

/**
 * O dono vai sair da conta: a tela do gerente em que ele entrou, nos restaurantes dele, sai do cookie
 * deste aparelho (as telas de outras pessoas ficam). Com `everywhere`, sai também dos outros aparelhos,
 * que param de receber os avisos dele; o PIN dele continua o mesmo.
 */
export const leaveOwnerSeats = async (
  registry: RestaurantRegistry,
  storeFor: (restaurantId: string) => Store,
  user: AccountUser,
  identity: StaffIdentity | null,
  body: unknown,
  pushStore?: Pick<PushStore, "removeForStaff">,
): Promise<ApiResult> => {
  const input = parseWith(leaveBody, body);
  if (!input) return error("invalid_input");
  const owned = await registry.listByOwner(user.id);
  if (input.everywhere) {
    for (const { id } of owned) {
      const staffId = ownerStaffIdFor(id);
      await storeFor(id).endOwnSeats({ role: "manager", staffId });
      await pushStore?.removeForStaff(staffId, id);
    }
  }
  if (!identity) return success({ left: true });
  const seats = Object.fromEntries(
    Object.entries(identity.seats).filter(
      ([key, seat]) => !owned.some(({ id }) => key === seatKey(id, "manager") && seat?.id === ownerStaffIdFor(id)),
    ),
  );
  return success({ left: true }, { staff: Object.keys(seats).length > 0 ? { seats, exp: identity.exp } : null });
};

/** O que a conta tem além do id e do nome (da sessão do Better Auth). */
export type AccountProfile = AccountUser & {
  email: string;
  createdAt?: Date | string;
  termsVersion?: string | null;
  termsAcceptedAt?: Date | string | null;
};

/** Formato do arquivo "Baixar meus dados". */
export const ACCOUNT_EXPORT_VERSION = 1;
/** Desde quando o arquivo traz as mesas: todas. */
const SINCE_ALWAYS = "1970-01-01T00:00:00.000Z";

const isoOrNull = (value: Date | string | null | undefined) =>
  value === null || value === undefined ? null : new Date(value).toISOString();

/** O objeto em JSON sem a chave final, para continuar com o que vem em partes. */
const openObject = (value: object) => JSON.stringify(value).slice(0, -1);

/**
 * "Baixar meus dados" (LGPD, art. 18, V): a conta e tudo dos restaurantes dela, num JSON. Fica
 * de fora o que é segredo e não é dado da pessoa: a senha (hash), os PINs e os códigos das mesas.
 * O histórico pode ter anos: as mesas são lidas e enviadas em lotes.
 */
export const exportAccountData = async (
  registry: RestaurantRegistry,
  storeFor: (restaurantId: string) => Store,
  user: AccountProfile,
  now: Date,
): Promise<ApiResult> => {
  const head = {
    app: "pede-ai",
    version: ACCOUNT_EXPORT_VERSION,
    exportedAt: now.toISOString(),
    account: {
      name: user.name,
      email: user.email,
      createdAt: isoOrNull(user.createdAt),
      termsVersion: user.termsVersion ?? null,
      termsAcceptedAt: isoOrNull(user.termsAcceptedAt),
    },
  };
  const owned = await registry.listByOwner(user.id);
  const restaurants = async function* () {
    let separator = "";
    for (const record of owned) {
      const store = storeFor(record.id);
      const [restaurant, tables, menu, team] = await Promise.all([
        store.getRestaurant(),
        store.listTables(),
        store.getMenu(),
        store.listStaff("manager"),
      ]);
      const sessions = store.streamSessions({ since: SINCE_ALWAYS }, "manager");
      // um arquivo sem parte dos dados não pode parecer completo
      if (!team.ok || !sessions.ok) throw new Error("exportação sem permissão de gerente");
      const people = team.value.map(({ name, role, active, createdAt }) => ({ name, role, active, createdAt }));
      yield* withHead(
        `${separator}${openObject({ ...restaurant, tables, menu, team: people })},"sessions":[`,
        jsonItems(sessions.value),
      );
      yield "]}";
      separator = ",";
    }
  };
  const file = async function* () {
    yield* withHead(`${openObject(head)},"restaurants":[`, restaurants());
    yield "]}";
  };
  return streamed(file());
};
