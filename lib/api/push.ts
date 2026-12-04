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

/** Inscreve este aparelho para receber os avisos do restaurante, em nome de quem entrou com o PIN. */
export const subscribePush = async (
  pushStore: PushStore,
  actor: StaffActor,
  restaurantId: string,
  body: unknown,
  now: string,
  enabled: boolean,
): Promise<ApiResult> => {
  if (!canSubscribe(actor) || typeof actor === "string") return error("forbidden");
  if (!enabled) return error("invalid_input");
  const subscription = parseSubscription(parseWith(subscribeBody, body)?.subscription);
  if (!subscription) return error("invalid_input");
  await pushStore.save({ ...subscription, restaurantId, staffId: actor.staffId, createdAt: now });
  return success({ subscribed: true });
};

/** Para de mandar avisos para este aparelho (só a inscrição deste restaurante). */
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
  return success({ subscribed: false });
};
