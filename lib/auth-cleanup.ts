import "server-only";
import { waitUntil } from "@vercel/functions";

/*
 * Retenção dos dados da conta (LGPD, art. 15 e 16). O Better Auth só apaga uma sessão
 * vencida quando o mesmo cookie volta, e nunca apaga os links vencidos, as contagens de
 * tentativas (com o IP na chave) nem as contas que nunca foram confirmadas. Esta limpeza
 * apaga essas linhas pelo adaptador do próprio Better Auth (vale para qualquer schema).
 *
 * No lib/auth.ts:
 *   databaseHooks: {
 *     session: { create: { after: async (_session, ctx) => scheduleAuthCleanup(ctx) } },
 *     user: { delete: { after: async (user, ctx) => deleteAccountLeftovers(user, ctx) } },
 *   }
 * A limpeza roda depois da resposta de cada login, no máximo uma vez por hora em cada
 * instância, sem cron nem segredo a configurar.
 */

type Where = { field: string; value: string | number | boolean | Date; operator?: "eq" | "lt" };
type Adapter = { deleteMany: (data: { model: string; where: Where[] }) => Promise<number> };
/** O contexto que o Better Auth passa aos `databaseHooks` (null fora de uma requisição). */
export type HookContext = { context: { adapter: Adapter } } | null | undefined;

/** Por quanto tempo uma conta sem confirmar o e-mail fica guardada. */
export const UNCONFIRMED_ACCOUNT_DAYS = 7;
/** Por quanto tempo fica uma contagem de tentativas parada (as janelas são de minutos). */
export const RATE_LIMIT_KEEP_MS = 24 * 60 * 60 * 1000;
const RUN_EVERY_MS = 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Apaga sessões e links vencidos, contagens paradas há um dia e contas nunca confirmadas.
 * Cada parte roda mesmo que outra falhe (um app sem o modelo `rateLimit` no Better Auth,
 * por exemplo); no fim, a primeira falha é lançada.
 */
export async function purgeExpiredAuthData(adapter: Adapter, now = Date.now()): Promise<void> {
  const date = new Date(now);
  const steps: { model: string; where: Where[] }[] = [
    { model: "session", where: [{ field: "expiresAt", operator: "lt", value: date }] },
    { model: "verification", where: [{ field: "expiresAt", operator: "lt", value: date }] },
    { model: "rateLimit", where: [{ field: "lastRequest", operator: "lt", value: now - RATE_LIMIT_KEEP_MS }] },
    {
      model: "user",
      where: [
        { field: "emailVerified", value: false },
        { field: "createdAt", operator: "lt", value: new Date(now - UNCONFIRMED_ACCOUNT_DAYS * DAY_MS) },
      ],
    },
  ];
  const failures: unknown[] = [];
  for (const step of steps) await adapter.deleteMany(step).catch((error: unknown) => failures.push(error));
  if (failures.length > 0) throw failures[0];
}

let lastRun = 0;

/**
 * Agenda a limpeza para depois da resposta, no máximo uma vez por hora nesta instância.
 * Um erro vai para o log sem dado pessoal e não atrapalha o login.
 */
export function scheduleAuthCleanup(ctx: HookContext, now = Date.now()): void {
  if (!ctx || now - lastRun < RUN_EVERY_MS) return;
  lastRun = now;
  waitUntil(
    purgeExpiredAuthData(ctx.context.adapter, now).catch((error: unknown) => {
      console.error("Limpeza da conta falhou:", error instanceof Error ? error.name : "erro");
    }),
  );
}

/**
 * Ao excluir a conta: o Better Auth apaga o usuário, as sessões e as contas, mas não os
 * links de troca de senha, que guardam o id da conta em `verification.value`.
 */
export async function deleteAccountLeftovers(user: { id: string }, ctx: HookContext): Promise<void> {
  await ctx?.context.adapter.deleteMany({ model: "verification", where: [{ field: "value", value: user.id }] });
}

/** Só para os testes: volta o relógio da limpeza. */
export function resetAuthCleanupForTests(): void {
  lastRun = 0;
}
