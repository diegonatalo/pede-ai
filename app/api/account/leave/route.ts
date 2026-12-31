import type { NextRequest } from "next/server";
import { leaveOwnerSeats } from "@/lib/api/account";
import { handleAccount } from "@/lib/api/http";
import { getPushStore, getRegistry, getStore } from "@/lib/store";

/** Chamada logo antes de sair da conta: a tela do gerente do dono sai junto. */
export async function POST(request: NextRequest) {
  return handleAccount(request, (user, body, staff) => leaveOwnerSeats(getRegistry(), getStore, user, staff, body, getPushStore()));
}
