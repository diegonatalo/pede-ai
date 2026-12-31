import { releaseClockText } from "@/lib/wait";

/**
 * Chamadas à API do próprio app. Sempre JSON, sem cache, com o cookie do aparelho.
 * Erros viram `{ ok: false }` com o código e a mensagem para mostrar na tela.
 */

export type ApiResponse<T> =
  | { ok: true; data: T }
  | { ok: false; status: number; error: string; message: string; retryAfter?: number };

/** Opções de uma chamada. */
export type RequestOptions = { method?: "GET" | "POST" | "PATCH" | "DELETE"; body?: unknown };

/** Chamada à API já presa a um restaurante (ver `useApi`). */
export type Api = <T>(path: string, options?: RequestOptions) => Promise<ApiResponse<T>>;

/** Leva o restaurante para a API em `?r=<slug>` (sem restaurante, o caminho fica como está). */
export const withRestaurant = (path: string, slug: string) => {
  if (!slug) return path;
  const separator = path.includes("?") ? "&" : "?";
  return `${path}${separator}r=${encodeURIComponent(slug)}`;
};

const NETWORK_MESSAGE = "Sem conexão. Confira a internet e tente de novo.";

export const apiRequest = async <T>(
  path: string,
  { method = "GET", body }: RequestOptions = {},
): Promise<ApiResponse<T>> => {
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      cache: "no-store",
      credentials: "same-origin",
      headers: method === "GET" ? undefined : { "content-type": "application/json" },
      body: method === "GET" ? undefined : JSON.stringify(body ?? {}),
    });
  } catch {
    return { ok: false, status: 0, error: "network", message: NETWORK_MESSAGE };
  }

  let data: unknown = null;
  try {
    data = await response.json();
  } catch {
    // Deu certo, mas o corpo veio cortado (a conexão caiu no meio de um arquivo grande): não são os dados.
    if (response.ok) return { ok: false, status: 0, error: "network", message: NETWORK_MESSAGE };
    // Resposta sem JSON (ex.: 500 do servidor): cai na mensagem genérica abaixo.
  }

  if (response.ok) return { ok: true, data: data as T };
  const payload = (data ?? {}) as { error?: unknown; message?: unknown; retryAfter?: unknown };
  const message = typeof payload.message === "string" ? payload.message : "Algo deu errado. Tente de novo.";
  // Bloqueio com tempo (PIN, código da mesa): a mensagem já diz quanto esperar; aqui entra a hora
  // em que libera, no relógio do aparelho, para o texto continuar certo enquanto fica na tela.
  const retryAfter = typeof payload.retryAfter === "number" && payload.retryAfter > 0 ? payload.retryAfter : undefined;
  const clock = retryAfter === undefined ? null : releaseClockText(retryAfter);
  return {
    ok: false,
    status: response.status,
    error: typeof payload.error === "string" ? payload.error : "unknown",
    message: clock ? `${message} ${clock}` : message,
    ...(retryAfter !== undefined && { retryAfter }),
  };
};
