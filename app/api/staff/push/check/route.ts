import type { NextRequest } from "next/server";
import { handleStaff } from "@/lib/api/http";
import { seatKey, signedInAt } from "@/lib/api/identity";
import { checkPush } from "@/lib/api/push";
import { getPushStore } from "@/lib/store";

export async function POST(request: NextRequest) {
  return handleStaff(request, async (actor, body, store, identity) => {
    const { id } = await store.getRestaurant();
    return checkPush(getPushStore(), actor, id, body, signedInAt(identity, seatKey(id, actor.role)));
  });
}
