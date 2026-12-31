import type { NextRequest } from "next/server";
import { handleStaff } from "@/lib/api/http";
import { getReportSheet } from "@/lib/api/staff";

/** Linhas de uma planilha do período (`?kind=items` ou `tabs`), em partes. */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  return handleStaff(request, (actor, _body, store) =>
    getReportSheet(store, actor, params.get("kind"), params.get("since"), params.get("until")),
  );
}
