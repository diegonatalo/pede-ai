import type { NextRequest } from "next/server";
import { handleStaff } from "@/lib/api/http";
import { resetTeamPin } from "@/lib/api/staff";
import { STAFF_PIN_PERSON_LIMIT } from "@/lib/rate-limit";
import { getPushStore, getRateLimiter } from "@/lib/store";

export async function POST(request: NextRequest, ctx: RouteContext<"/api/staff/team/[id]/pin">) {
  const { id: staffId } = await ctx.params;
  return handleStaff(request, (actor, body, store, identity) =>
    resetTeamPin(store, actor, staffId, identity, getRateLimiter(STAFF_PIN_PERSON_LIMIT), getPushStore(), body),
  );
}
