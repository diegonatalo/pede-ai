import { z } from "zod";
import { seatExp, SEAT_KEY, STAFF_ROLES, type CustomerIdentity, type StaffIdentity } from "@/lib/api/identity";
import { SPOT_KINDS, type FloorChange } from "@/lib/floor-editor";
import type { MenuChange } from "@/lib/menu-editor";
import { MAX_ENDPOINT, MAX_KEY, isPushEndpoint } from "@/lib/push";
import { MAX_STAFF_ID_LENGTH } from "@/lib/rate-limit";
import { REQUEST_ID } from "@/lib/request-id";

/*
 * Schemas zod do que chega de fora: o corpo das requisições, a query e o conteúdo dos cookies.
 * Conferem a forma; as regras de conteúdo (tamanhos, valores permitidos) ficam no store, que vale
 * para qualquer caminho de escrita. Só o servidor importa este arquivo: as constantes que as telas
 * usam ficam nos módulos de origem, para o navegador não carregar o zod.
 */

/** O valor validado, ou null quando a forma não bate. */
export const parseWith = <T extends z.ZodType>(schema: T, value: unknown): z.output<T> | null => {
  const parsed = schema.safeParse(value);
  return parsed.success ? parsed.data : null;
};

const staffRole = z.enum(STAFF_ROLES as readonly ["kitchen", "waiter", "manager"]);

// --- Query ---

/** `?after=` como número de sequência; inválido vira 0 (manda tudo de novo). */
const afterSchema = z.number().int().positive();

export const parseAfter = (value: string | null): number => parseWith(afterSchema, Number(value)) ?? 0;

// --- Corpo das requisições ---

export const joinBody = z.object({ code: z.string() });

export const newTabBody = z.object({
  customerName: z.string(),
  peopleCount: z.number(),
  requestId: z.string().regex(REQUEST_ID).optional(),
});

export const staffTabBody = newTabBody.extend({ sessionId: z.string() });

export const orderBody = z.object({
  tabId: z.string(),
  lines: z.array(z.object({ menuItemId: z.string(), quantity: z.number(), note: z.string().optional() })),
  requestId: z.string().regex(REQUEST_ID).optional(),
});

export const sharesBody = z.object({ shares: z.array(z.object({ tabId: z.string(), parts: z.number() })) });

/** `reason`: por que a equipe cancelou (só com `to: "canceled"`); os valores são conferidos no store. */
export const statusBody = z.object({ to: z.string(), reason: z.string().optional() });

export const refuseBody = z.object({ reason: z.string() });

/** `totalCents`: o total que a tela mostrava ao marcar como paga (telas abertas antes disso não mandam). */
export const tabStatusBody = statusBody.extend({ totalCents: z.number().int().optional() });

export const serviceFeeBody = z.object({ waived: z.boolean() });

export const peopleBody = z.object({ peopleCount: z.number() });

export const callBody = z.object({ tabId: z.string(), reason: z.string(), message: z.string().optional() });

export const openTableBody = z.object({ tableId: z.string() });

/** `confirmUndelivered`: a pessoa já confirmou que fecha a mesa com itens não entregues. */
export const closeTableBody = z.object({ confirmUndelivered: z.boolean().optional() });

export const availabilityBody = z.object({ available: z.boolean() });

export const activeBody = z.object({ active: z.boolean() });

/** Só os campos enviados mudam; o store confere os valores e quem pode mudar. */
export const settingsBody = z.object({
  name: z.string().optional(),
  serviceFeePercent: z.number().optional(),
  couvertCents: z.number().optional(),
  requireFirstOrderApproval: z.boolean().optional(),
});

export const staffLoginBody = z.object({
  role: staffRole,
  pin: z.string(),
  staffId: z.string().max(MAX_STAFF_ID_LENGTH),
});

/** Saída de uma tela só; sem papel válido, sai de todas as telas do restaurante. */
/** Sair de uma tela; `endpoint` é a inscrição de avisos deste aparelho, que sai junto. */
export const logoutBody = z.object({ role: staffRole, endpoint: z.string().max(MAX_ENDPOINT).optional() });

export const teamMemberBody = z.object({ name: z.string(), role: staffRole });

export const newRestaurantBody = z.object({ name: z.string(), slug: z.string() });

export const slugBody = z.object({ slug: z.string() });

export const leaveBody = z.object({ everywhere: z.boolean().optional() });

export const confirmBody = z.object({ confirm: z.string() });

export const endpointBody = z.object({ endpoint: z.string() });

/** PIN novo: o aparelho de quem troca o próprio PIN diz qual inscrição de avisos é a dele. */
export const resetPinBody = z.object({ endpoint: z.string().max(MAX_ENDPOINT).optional() });

// --- Avisos (push) ---

export const subscriptionSchema = z.object({
  endpoint: z.string().max(MAX_ENDPOINT).refine(isPushEndpoint),
  keys: z.object({ p256dh: z.string().min(1).max(MAX_KEY), auth: z.string().min(1).max(MAX_KEY) }),
});

export const subscribeBody = z.object({ subscription: subscriptionSchema });

/** Inscrição do navegador como o banco guarda; `null` se a forma não bate ou o endereço não é de push. */
export const parseSubscription = (value: unknown): { endpoint: string; p256dh: string; auth: string } | null => {
  const parsed = parseWith(subscriptionSchema, value);
  return parsed && { endpoint: parsed.endpoint, p256dh: parsed.keys.p256dh, auth: parsed.keys.auth };
};

// --- Cookies ---

const tableTabsSchema = z.object({ sessionId: z.string(), tabIds: z.array(z.string()) });

const customerIdentitySchema = tableTabsSchema.extend({ previous: z.array(tableTabsSchema).optional(), exp: z.number() });

/** Lê o conteúdo do cookie do cliente; `null` se estiver malformado ou vencido. */
export const parseCustomerIdentity = (value: unknown, nowMs: number): CustomerIdentity | null => {
  const parsed = parseWith(customerIdentitySchema, value);
  return parsed && parsed.exp > nowMs ? parsed : null;
};

const seatSchema = z.object({
  id: z.string(),
  name: z.string(),
  pinVersion: z.number().int().min(0).optional(),
  exp: z.number().optional(),
});

const staffIdentitySchema = z.object({ seats: z.record(z.string().regex(SEAT_KEY), seatSchema), exp: z.number() });

/** Lê o conteúdo do cookie da equipe, sem as telas que venceram; `null` se estiver malformado ou sem nenhuma tela. */
export const parseStaffIdentity = (value: unknown, nowMs: number): StaffIdentity | null => {
  const parsed = parseWith(staffIdentitySchema, value);
  if (!parsed || parsed.exp <= nowMs) return null;
  const seats = Object.fromEntries(Object.entries(parsed.seats).filter(([, seat]) => seatExp(seat, parsed) > nowMs));
  return Object.keys(seats).length > 0 ? { ...parsed, seats } : null;
};

// --- Cardápio ---

const optionalId = z.string().optional();
const requiredId = z.string().min(1);
const direction = z.enum(["up", "down"]);

const menuChangeSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("save_category"), id: optionalId, name: z.string() }),
  z.object({ type: z.enum(["delete_category", "delete_item"]), id: requiredId }),
  z.object({ type: z.enum(["move_category", "move_item"]), id: requiredId, direction }),
  z.object({
    type: z.literal("save_item"),
    id: optionalId,
    categoryId: z.string(),
    name: z.string(),
    description: z.string().default(""),
    priceCents: z.number(),
    station: z.enum(["kitchen", "bar"]),
  }),
]);

/** Lê o corpo da requisição como uma mudança no cardápio; `null` se a forma não bate. */
export const parseMenuChange = (body: unknown): MenuChange | null => parseWith(menuChangeSchema, body);

// --- Salão ---

const coordinate = z.number().int();

const spotSchema = z.object({
  id: z.string().optional(),
  kind: z.enum(SPOT_KINDS as readonly [string, ...string[]]).transform((kind) => kind as (typeof SPOT_KINDS)[number]),
  label: z.string().optional(),
  tableId: z.string().optional(),
  x: coordinate,
  y: coordinate,
  w: coordinate,
  h: coordinate,
});

const floorChangeSchema = z.discriminatedUnion("type", [
  z
    .object({ type: z.literal("save_table"), id: optionalId, label: z.string() })
    // Id vazio cria uma mesa nova, como sem id.
    .transform(({ id, label }) => ({ type: "save_table" as const, ...(id && { id }), label })),
  z.object({ type: z.literal("archive_table"), id: requiredId }),
  z.object({ type: z.literal("move_table"), id: requiredId, direction }),
  z
    .object({ type: z.literal("save_map"), id: optionalId, spots: z.array(spotSchema) })
    .transform(({ spots }) => ({ type: "save_map" as const, spots })),
]);

/** Lê o corpo da requisição como uma mudança no salão; `null` se a forma não bate. */
export const parseFloorChange = (body: unknown): FloorChange | null => parseWith(floorChangeSchema, body);
