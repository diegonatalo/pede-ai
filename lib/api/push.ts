import { roleOf } from "@/lib/actor";
import type { StaffActor } from "@/lib/api/identity";
import { error, success, type ApiResult } from "@/lib/api/result";
import type { PushStore } from "@/lib/push";
import { endpointBody, parseSubscription, parseWith, subscribeBody } from "@/lib/api/schema";

/** Telas que recebem avisos: a do garçom (e o gerente quando usa a tela do garçom). */
const canSubscribe = (actor: StaffActor) => roleOf(actor) === "waiter" || roleOf(actor) === "manager";

/** Chave pública para o navegador se inscrever; `null` quando os avisos não estão configurados. */
export const getPushConfig = (actor: StaffActor, publicKey: string | null): ApiResult =>
  canSubscribe(actor) ? success({ publicKey }) : error("forbidden");

/**
 * Inscreve este aparelho para receber os avisos do restaurante, em nome de quem entrou com o PIN.
 * `since` é quando a pessoa entrou (`signedInAt`): os avisos valem o mesmo tempo que o acesso.
 */
export const subscribePush = async (
  pushStore: PushStore,
  actor: StaffActor,
  restaurantId: string,
  body: unknown,
  since: string,
  enabled: boolean,
): Promise<ApiResult> => {
  if (!canSubscribe(actor) || typeof actor === "string") return error("forbidden");
  if (!enabled) return error("invalid_input");
  const subscription = parseSubscription(parseWith(subscribeBody, body)?.subscription);
  if (!subscription) return error("invalid_input");
  await pushStore.save({ ...subscription, restaurantId, staffId: actor.staffId, createdAt: since });
  return success({ subscribed: true });
};

/**
 * Diz se os avisos deste aparelho estão ligados para quem entrou. O navegador só sabe que tem uma
 * inscrição, não de quem ela é: se ficou a de quem usou o aparelho antes, ela sai aqui, para essa
 * pessoa não continuar recebendo os avisos num aparelho que agora é de outra. Se é a da mesma
 * pessoa, que entrou de novo, os avisos voltam a valer pelo tempo do acesso novo.
 */
export const checkPush = async (
  pushStore: PushStore,
  actor: StaffActor,
  restaurantId: string,
  body: unknown,
  since: string,
): Promise<ApiResult> => {
  if (!canSubscribe(actor) || typeof actor === "string") return error("forbidden");
  const endpoint = parseWith(endpointBody, body)?.endpoint;
  if (!endpoint) return error("invalid_input");
  const found = (await pushStore.listForRestaurant(restaurantId)).find((entry) => entry.endpoint === endpoint);
  const mine = found?.staffId === actor.staffId;
  if (found && !mine) await pushStore.remove(endpoint, restaurantId);
  if (found && mine && Date.parse(found.createdAt) < Date.parse(since)) await pushStore.save({ ...found, createdAt: since });
  return success({ subscribed: mine });
};

/**
 * Para de mandar avisos para este aparelho (só a inscrição deste restaurante). `pushElsewhere` diz ao
 * navegador para guardar a inscrição dele: outro restaurante ainda a usa.
 */
export const unsubscribePush = async (
  pushStore: PushStore,
  actor: StaffActor,
  restaurantId: string,
  body: unknown,
): Promise<ApiResult> => {
  if (!canSubscribe(actor)) return error("forbidden");
  const endpoint = parseWith(endpointBody, body)?.endpoint ?? "";
  if (!endpoint) return error("invalid_input");
  await pushStore.remove(endpoint, restaurantId);
  return success({ subscribed: false, pushElsewhere: await pushStore.isUsed(endpoint) });
};
