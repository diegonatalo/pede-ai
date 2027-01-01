import type { NextRequest } from "next/server";
import { handleStaff } from "@/lib/api/http";
import { notifyStaff } from "@/lib/api/notify";
import { setStaffItemStatus } from "@/lib/api/staff";
import { itemMessage } from "@/lib/push";
import type { OrderItem } from "@/types/domain";

export async function POST(request: NextRequest, ctx: RouteContext<"/api/staff/items/[id]/status">) {
  const { id: itemId } = await ctx.params;
  return handleStaff(request, async (actor, body, store) => {
    const result = await setStaffItemStatus(store, actor, itemId, body);
    const item = result.body as OrderItem;
    const message = result.status === 200 ? itemMessage(item, actor.role) : null;
    if (message) {
      notifyStaff(store, async (slug) => {
        const snapshot = (await store.listOpenSessions()).find((entry) => entry.items.some((entry) => entry.id === item.id));
        return snapshot ? message(snapshot, item, slug) : null;
      });
    }
    return result;
  });
}
