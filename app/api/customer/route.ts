import type { NextRequest } from "next/server";
import { getCustomerView } from "@/lib/api/customer";
import { handleCustomer } from "@/lib/api/http";
import { parseAfter } from "@/lib/api/schema";

export async function GET(request: NextRequest) {
  const menuAfter = parseAfter(request.nextUrl.searchParams.get("menuAfter"));
  return handleCustomer(request, (identity, _body, store) => getCustomerView(store, identity, Date.now(), menuAfter));
}
