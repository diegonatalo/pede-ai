import type { NextRequest } from "next/server";
import { exportAccountData } from "@/lib/api/account";
import { handleAccount } from "@/lib/api/http";
import { getRegistry, getStore } from "@/lib/store";

/** "Baixar meus dados": a conta e os restaurantes dela, em JSON (a tela salva como arquivo). */
export async function GET(request: NextRequest) {
  return handleAccount(request, (_user, _body, _staff, profile) =>
    exportAccountData(getRegistry(), getStore, profile, new Date()),
  );
}
