import type { NextRequest } from "next/server";
import { handleStaff } from "@/lib/api/http";
import { setStaffPeopleCount } from "@/lib/api/staff";

export async function POST(request: NextRequest, ctx: RouteContext<"/api/staff/tabs/[id]/people">) {
  const { id: tabId } = await ctx.params;
  return handleStaff(request, (actor, body, store) => setStaffPeopleCount(store, actor, tabId, body));
}
