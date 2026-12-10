import { toNextJsHandler } from "better-auth/next-js";
import { withRetryAfterInBody } from "@/lib/auth/rate-limit";
import { getAuth } from "@/lib/auth/server";

// Todas as rotas do login (criar conta, entrar, sair, sessão) ficam com o Better Auth. No limite
// de tentativas (429), o tempo de espera vai também no corpo, para a tela dizer quanto esperar.
const handler = async (request: Request) => withRetryAfterInBody(await getAuth().handler(request));

export const { GET, POST } = toNextJsHandler(handler);
