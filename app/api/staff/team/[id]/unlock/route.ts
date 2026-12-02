import type { NextRequest } from "next/server";
import { handleStaff } from "@/lib/api/http";
import { unlockTeamMember } from "@/lib/api/staff";
import { STAFF_PIN_PERSON_LIMIT } from "@/lib/rate-limit";
import { getRateLimiter } from "@/lib/store";

export async function POST(request: NextRequest, ctx: RouteContext<"/api/staff/team/[id]/unlock">) {
  const { id: staffId } = await ctx.params;
  return handleStaff(request, (actor, _body, store) =>
    unlockTeamMember(store, actor, staffId, getRateLimiter(STAFF_PIN_PERSON_LIMIT)),
  );
}
