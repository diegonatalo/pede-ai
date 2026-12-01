type Env = Record<string, string | undefined>;

const isBuild = (env: Env) => env.NEXT_PHASE === "phase-production-build";

/**
 * Qual banco usar. Postgres na Vercel (`VERCEL`) ou quando pedido (`PEDE_AI_STORE=postgres`, que no
 * computador usa a branch `dev` do Neon do `.env.local`). No `pnpm dev` e nos testes, memória.
 *
 * Em produção fora da Vercel (`next start` num servidor), a memória só vale com `PEDE_AI_STORE=memory`
 * explícito (o E2E faz isso): sem ela, o app perderia contas e pedidos ao reiniciar sem ninguém notar.
 */
export const storeKind = (env: Env): "postgres" | "memory" => {
  // Na Vercel, sem banco, o app gravaria pedidos e contas na memória e os perderia: melhor parar.
  if (env.VERCEL && !env.DATABASE_URL) throw new Error("pede-ai: DATABASE_URL ausente na Vercel.");
  if (env.DATABASE_URL && (env.VERCEL || env.PEDE_AI_STORE === "postgres")) return "postgres";
  if (env.NODE_ENV === "production" && env.PEDE_AI_STORE !== "memory" && !isBuild(env)) {
    throw new Error(
      env.PEDE_AI_STORE === "postgres"
        ? "pede-ai: PEDE_AI_STORE=postgres sem DATABASE_URL."
        : "pede-ai: em produção fora da Vercel, defina PEDE_AI_STORE=postgres (com DATABASE_URL) " +
            "ou PEDE_AI_STORE=memory (os dados somem quando o servidor reinicia).",
    );
  }
  return "memory";
};

/**
 * Aviso para o log de inicialização do servidor: erro se a configuração do banco está incompleta,
 * alerta se a produção roda na memória (pedida de propósito), nada no resto.
 */
export const storeStartupNotice = (env: Env): { level: "error" | "warn"; message: string } | null => {
  if (isBuild(env)) return null;
  let kind: "postgres" | "memory";
  try {
    kind = storeKind(env);
  } catch (error) {
    return { level: "error", message: (error as Error).message };
  }
  if (kind === "memory" && env.NODE_ENV === "production") {
    return {
      level: "warn",
      message: "pede-ai: PEDE_AI_STORE=memory em produção. Contas, restaurantes e pedidos ficam na memória e somem ao reiniciar.",
    };
  }
  return null;
};
