import type { NextRequest } from "next/server";
import { handleStaff } from "@/lib/api/http";
import { getKitchenStats } from "@/lib/api/kitchen";

export async function GET(request: NextRequest) {
  return handleStaff(request, (actor, _body, store) => getKitchenStats(store, actor, Date.now()));
}
