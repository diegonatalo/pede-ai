import type { NextRequest } from "next/server";
import { handleStaff } from "@/lib/api/http";
import { markStaffTableTold } from "@/lib/api/staff";

export async function POST(request: NextRequest, ctx: RouteContext<"/api/staff/items/[id]/told">) {
  const { id: itemId } = await ctx.params;
  return handleStaff(request, (actor, _body, store) => markStaffTableTold(store, actor, itemId));
}
