import type { NextRequest } from "next/server";
import { handleStaff } from "@/lib/api/http";
import { removeTeamMember } from "@/lib/api/staff";
import { getPushStore } from "@/lib/store";

export async function POST(request: NextRequest, ctx: RouteContext<"/api/staff/team/[id]/remove">) {
  const { id: staffId } = await ctx.params;
  return handleStaff(request, (actor, _body, store) => removeTeamMember(store, actor, staffId, getPushStore()));
}
