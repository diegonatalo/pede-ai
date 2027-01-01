import type { NextRequest } from "next/server";
import { handleStaff } from "@/lib/api/http";
import { seatKey, signedInAt } from "@/lib/api/identity";
import { getPushConfig, subscribePush, unsubscribePush } from "@/lib/api/push";
import { vapidConfig } from "@/lib/push-send";
import { getPushStore } from "@/lib/store";

export async function GET(request: NextRequest) {
  return handleStaff(request, (actor) => getPushConfig(actor, vapidConfig(process.env)?.publicKey ?? null));
}

export async function POST(request: NextRequest) {
  return handleStaff(request, async (actor, body, store, identity) => {
    const restaurant = await store.getRestaurant();
    const enabled = vapidConfig(process.env) !== null;
    return subscribePush(getPushStore(), actor, restaurant.id, body, signedInAt(identity, seatKey(restaurant.id, actor.role)), enabled);
  });
}

export async function DELETE(request: NextRequest) {
  return handleStaff(
    request,
    async (actor, body, store) => unsubscribePush(getPushStore(), actor, (await store.getRestaurant()).id, body),
    { json: true },
  );
}
