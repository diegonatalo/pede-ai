import type { NextRequest } from "next/server";
import { handleStaff } from "@/lib/api/http";
import { setStaffServiceFee } from "@/lib/api/staff";

export async function POST(request: NextRequest, ctx: RouteContext<"/api/staff/tabs/[id]/service-fee">) {
  const { id: tabId } = await ctx.params;
  return handleStaff(request, (actor, body, store) => setStaffServiceFee(store, actor, tabId, body));
}
