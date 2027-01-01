import { NextResponse, type NextRequest } from "next/server";
import type { AccountProfile, AccountUser } from "@/lib/api/account";
import { readSessionSecret } from "@/lib/api/config";
import {
  type CustomerIdentity,
  type StaffIdentity,
  seatKey,
  seatPinVersion,
  type StaffActor,
} from "@/lib/api/identity";
import { error, lockedError, type ApiResult } from "@/lib/api/result";
import { parseCustomerIdentity, parseStaffIdentity } from "@/lib/api/schema";
import { resolveStaffActor } from "@/lib/api/staff";
import { privacyCleanupDeps } from "@/lib/api/privacy";
import { getAuth } from "@/lib/auth/server";
import { schedulePrivacyCleanup } from "@/lib/privacy-cleanup";
import {
  ACCOUNT_WRITE_LIMIT,
  accountWriteKey,
  clientIp,
  CUSTOMER_WRITE_LIMIT,
  customerWriteKey,
  guardFor,
  PUBLIC_READ_LIMIT,
  rateKey,
  STAFF_WRITE_LIMIT,
  staffWriteKey,
  type RateLimitConfig,
} from "@/lib/rate-limit";
import { signToken, verifyToken } from "@/lib/signed-token";
import { getRateLimiter, getRegistry, getStore } from "@/lib/store";
import type { Store } from "@/types/store";

/** Ponte entre os Route Handlers e os serviços de `lib/api`: cookies, JSON e respostas. */

export const CUSTOMER_COOKIE = "pede-ai-customer";
export const STAFF_COOKIE = "pede-ai-staff";

const secret = () => readSessionSecret(process.env);

const readCustomer = async (request: NextRequest) =>
  parseCustomerIdentity(await verifyToken(request.cookies.get(CUSTOMER_COOKIE)?.value, secret()), Date.now());

const readStaff = async (request: NextRequest) =>
  parseStaffIdentity(await verifyToken(request.cookies.get(STAFF_COOKIE)?.value, secret()), Date.now());

/**
 * Diz se o corpo é JSON pelo tipo em si (o que vem antes do `;`). Procurar `application/json`
 * em qualquer lugar aceitava `text/plain; x=application/json`, que o navegador manda de outro
 * site sem perguntar ao servidor (CORS "simples").
 */
export const isJsonContentType = (value: string | null) =>
  value?.split(";")[0]?.trim().toLowerCase() === "application/json";

/** Maior corpo aceito, em bytes: o salão inteiro (100 mesas e 150 pontos no mapa) cabe com folga. */
export const MAX_BODY_BYTES = 64 * 1024;

/**
 * Lê o corpo em JSON. Exigir `application/json` impede que um formulário de outro site
 * faça a requisição com os cookies da pessoa (o navegador não manda JSON sem CORS).
 * O tamanho declarado é recusado antes de ler; sem ele (envio em partes), vale o que chegou.
 */
const readJson = async (request: Request): Promise<{ ok: true; body: unknown } | { ok: false; result: ApiResult }> => {
  if (!isJsonContentType(request.headers.get("content-type"))) return { ok: false, result: error("unsupported_media_type") };
  if (Number(request.headers.get("content-length")) > MAX_BODY_BYTES) return { ok: false, result: error("payload_too_large") };
  const text = await request.text();
  if (Buffer.byteLength(text) > MAX_BODY_BYTES) return { ok: false, result: error("payload_too_large") };
  if (!text) return { ok: true, body: {} };
  try {
    return { ok: true, body: JSON.parse(text) };
  } catch {
    return { ok: false, result: error("invalid_input") };
  }
};

const setCookie = async (
  response: NextResponse,
  name: string,
  value: CustomerIdentity | StaffIdentity | null,
) => {
  if (value === null) {
    response.cookies.delete(name);
    return;
  }
  response.cookies.set(name, await signToken(value, secret()), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: new Date(value.exp),
  });
};

/**
 * Corpo em pedaços, no ritmo de quem baixa. O primeiro sai antes da resposta: uma falha logo no
 * começo ainda vira erro. Depois disso o status já foi, e a falha corta a resposta no meio (quem
 * lê recebe um JSON incompleto e trata como erro). Desistir do download encerra a leitura do banco.
 */
const bodyStream = async (chunks: AsyncIterable<string>) => {
  const iterator = chunks[Symbol.asyncIterator]();
  const encoder = new TextEncoder();
  let next: Promise<IteratorResult<string>> | null = Promise.resolve(await iterator.next());
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const { done, value } = await (next ?? iterator.next());
      next = null;
      if (done) controller.close();
      else controller.enqueue(encoder.encode(value));
    },
    async cancel() {
      await iterator.return?.();
    },
  });
};

export const respond = async (result: ApiResult) => {
  const headers = { "cache-control": "no-store" };
  const response = result.stream
    ? new NextResponse(await bodyStream(result.stream), {
        status: result.status,
        headers: { ...headers, "content-type": "application/json" },
      })
    : NextResponse.json(result.body, { status: result.status, headers });
  if (result.customer !== undefined) await setCookie(response, CUSTOMER_COOKIE, result.customer);
  if (result.staff !== undefined) await setCookie(response, STAFF_COOKIE, result.staff);
  return response;
};

type Options = { json?: boolean };

/** Restaurante da requisição e a camada de dados dele. */
export type RequestRestaurant = { id: string; store: Store };

/** Restaurante pedido em `?r=<slug>`. `null` sem o parâmetro ou se ele não existe. */
export const resolveRestaurant = async (request: NextRequest): Promise<RequestRestaurant | null> => {
  const slug = request.nextUrl.searchParams.get("r");
  if (!slug) return null;
  // Sem cache: um restaurante apagado precisa sumir em todas as instâncias na hora.
  const found = await getRegistry().findBySlug(slug);
  if (!found) return null;
  const { id } = found;
  return { id, store: getStore(id) };
};

/** Corpo em JSON quando o método manda corpo; senão, nada. */
const readBody = async (request: NextRequest, json: boolean) => {
  if (!json) return { ok: true as const, body: undefined as unknown };
  return readJson(request);
};

/** Conta mais uma nesta chave; acima do teto, devolve o bloqueio com o tempo de espera. */
const overLimit = async (config: RateLimitConfig, key: string, what: string): Promise<ApiResult | null> => {
  const guard = guardFor(getRateLimiter(config), key);
  if (await guard.claim()) return null;
  const window = await guard.peek?.();
  return lockedError(window?.until, Date.now(), (wait) => `${what}. Espere ${wait} e tente de novo.`);
};

const publicReadBlock = (request: NextRequest) =>
  overLimit(PUBLIC_READ_LIMIT, rateKey("public-read", clientIp(request.headers), secret()), "Muitos acessos desta rede");

const MANY_CHANGES = "Muitas mudanças em pouco tempo";

/** Rota pública (cardápio, mesa): só o restaurante, com um teto por endereço. */
export const handlePublic = async (
  request: NextRequest,
  run: (store: Store) => Promise<ApiResult> | ApiResult,
) => {
  const blocked = await publicReadBlock(request);
  if (blocked) return respond(blocked);
  const restaurant = await resolveRestaurant(request);
  if (!restaurant) return respond(error("restaurant_not_found"));
  return respond(await run(restaurant.store));
};

/** Rota do cliente: identidade pelo cookie do aparelho, dentro do restaurante pedido. */
export const handleCustomer = async (
  request: NextRequest,
  run: (identity: CustomerIdentity | null, body: unknown, store: Store) => Promise<ApiResult> | ApiResult,
  { json = request.method !== "GET" }: Options = {},
) => {
  const parsed = await readBody(request, json);
  if (!parsed.ok) return respond(parsed.result);
  const restaurant = await resolveRestaurant(request);
  if (!restaurant) return respond(error("restaurant_not_found"));
  // Mesa de outro restaurante não existe no store deste: o serviço trata como "não entrou".
  const identity = await readCustomer(request);
  if (identity && request.method !== "GET") {
    const blocked = await overLimit(CUSTOMER_WRITE_LIMIT, customerWriteKey(identity.sessionId, identity.tabIds), MANY_CHANGES);
    if (blocked) return respond(blocked);
  }
  return respond(await run(identity, parsed.body, restaurant.store));
};

/** Rota de login da equipe: mexe no cookie da equipe sem exigir papel. */
export const handleStaffSession = async (
  request: NextRequest,
  run: (identity: StaffIdentity | null, body: unknown, restaurant: RequestRestaurant) => Promise<ApiResult> | ApiResult,
  { json = request.method !== "GET" }: Options = {},
) => {
  const parsed = await readBody(request, json);
  if (!parsed.ok) return respond(parsed.result);
  const restaurant = await resolveRestaurant(request);
  if (!restaurant) return respond(error("restaurant_not_found"));
  return respond(await run(await readStaff(request), parsed.body, restaurant));
};

/**
 * Rota da equipe: a tela vem de `?role=`, e alguém da equipe precisa ter entrado nela com PIN,
 * neste restaurante, e continuar ativo e com o mesmo PIN (quem foi desativado ou teve o PIN
 * trocado perde o acesso na hora).
 */
export const handleStaff = async (
  request: NextRequest,
  run: (actor: Exclude<StaffActor, string>, body: unknown, store: Store, identity: StaffIdentity) => Promise<ApiResult> | ApiResult,
  options: Options = {},
) =>
  handleStaffSession(
    request,
    async (identity, body, restaurant) => {
      const actor = resolveStaffActor(identity, request.nextUrl.searchParams.get("role"), restaurant.id);
      if ("status" in (actor as object)) return actor as ApiResult;
      const resolved = actor as Exclude<StaffActor, string>;
      const member = await restaurant.store.getStaffMember(resolved.staffId);
      const key = seatKey(restaurant.id, resolved.role);
      const seat = identity?.seats[key];
      // Desativada, ou com PIN trocado depois que entrou nesta tela: perde o acesso na hora.
      if (!identity || !seat || !member?.active || seatPinVersion(seat) !== member.pinVersion) {
        return error("not_logged_in", { staff: withoutSeat(identity, key) });
      }
      if (request.method !== "GET") {
        const blocked = await overLimit(STAFF_WRITE_LIMIT, staffWriteKey(restaurant.id, member.id), MANY_CHANGES);
        if (blocked) return blocked;
      }
      // a rotina de privacidade também roda depois do uso, sem depender só do agendador
      schedulePrivacyCleanup(() => privacyCleanupDeps({ withAuth: false }));
      return run(resolved, body, restaurant.store, identity);
    },
    options,
  );

/**
 * Rota da conta do dono (Better Auth). Lê também o cookie da equipe, que a entrada como gerente
 * atualiza. Sem conta logada: 401 `not_signed_in`.
 */
export const handleAccount = async (
  request: NextRequest,
  run: (
    user: AccountUser,
    body: unknown,
    staff: StaffIdentity | null,
    profile: AccountProfile,
  ) => Promise<ApiResult> | ApiResult,
  { json = request.method !== "GET" }: Options = {},
) => {
  const parsed = await readBody(request, json);
  if (!parsed.ok) return respond(parsed.result);
  const session = await getAuth().api.getSession({ headers: request.headers });
  if (!session?.user) return respond(error("not_signed_in"));
  const user = { id: session.user.id, name: session.user.name };
  if (request.method !== "GET") {
    const blocked = await overLimit(ACCOUNT_WRITE_LIMIT, accountWriteKey(user.id), MANY_CHANGES);
    if (blocked) return respond(blocked);
  }
  const { email, createdAt, termsVersion, termsAcceptedAt } = session.user;
  const profile = { ...user, email, createdAt, termsVersion, termsAcceptedAt };
  return respond(await run(user, parsed.body, await readStaff(request), profile));
};

/** Tira uma tela do cookie da equipe (`null` apaga o cookie se não sobrar nenhuma). */
const withoutSeat = (identity: StaffIdentity | null, key: string): StaffIdentity | null => {
  if (!identity) return null;
  const seats = { ...identity.seats };
  delete seats[key];
  return Object.keys(seats).length > 0 ? { seats, exp: identity.exp } : null;
};
