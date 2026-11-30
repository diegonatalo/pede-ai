import type { NextRequest } from "next/server";
import { handlePublic } from "@/lib/api/http";
import { staffLoginOptions } from "@/lib/api/staff";

export async function GET(request: NextRequest) {
  // Público: a tela de entrada mostra os nomes antes do PIN. A lista muda com a equipe, então
  // é lida a cada requisição.
  return handlePublic(request, (store) => staffLoginOptions(store, request.nextUrl.searchParams.get("role")));
}
