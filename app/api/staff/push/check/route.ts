import type { NextRequest } from "next/server";
import { handleStaff } from "@/lib/api/http";
import { signedInAt } from "@/lib/api/identity";
import { checkPush } from "@/lib/api/push";
import { getPushStore } from "@/lib/store";

export async function POST(request: NextRequest) {
  return handleStaff(request, async (actor, body, store, identity) =>
    checkPush(getPushStore(), actor, (await store.getRestaurant()).id, body, signedInAt(identity)),
  );
}
