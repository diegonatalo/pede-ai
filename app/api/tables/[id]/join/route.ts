import type { NextRequest } from "next/server";
import { readSessionSecret } from "@/lib/api/config";
import { joinTable } from "@/lib/api/customer";
import { handleCustomer } from "@/lib/api/http";
import { JOIN_HARD_LIMIT, addressGuardFor, clientIp, guardFor, hardScope, rateKey } from "@/lib/rate-limit";
import { getRateLimiter } from "@/lib/store";

export async function POST(request: NextRequest, ctx: RouteContext<"/api/tables/[id]/join">) {
  const { id: tableId } = await ctx.params;
  // Quem erra o código muitas vezes, em qualquer mesa, espera um pouco (contra tentar mesa por mesa).
  const secret = readSessionSecret(process.env);
  const ip = clientIp(request.headers);
  const guard = addressGuardFor(
    guardFor(getRateLimiter(), rateKey("join", ip, secret)),
    guardFor(getRateLimiter(JOIN_HARD_LIMIT), rateKey(hardScope("join"), ip, secret)),
  );
  return handleCustomer(request, (identity, body, store) => joinTable(store, identity, tableId, body, Date.now(), guard));
}
