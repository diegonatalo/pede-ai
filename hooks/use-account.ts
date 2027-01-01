"use client";

import { useCallback, useEffect, useState } from "react";
import { apiRequest } from "@/lib/api-client";
import { authClient } from "@/lib/auth/client";

/** `termsVersion`: versão dos termos que o dono aceitou (`null` se nunca aceitou). */
export type Account = { id: string; name: string; email: string; termsVersion: string | null };

export type AccountState =
  | { status: "loading" }
  | { status: "guest" }
  | { status: "signed-in"; account: Account }
  /** Não deu para saber (sem rede, servidor fora): é diferente de não ter sessão. */
  | { status: "error" };

const load = async (): Promise<AccountState> => {
  const { data, error } = await authClient.getSession().catch(() => ({ data: null, error: true }));
  if (error) return { status: "error" };
  if (!data?.user) return { status: "guest" };
  const { id, name, email, termsVersion } = data.user;
  return { status: "signed-in", account: { id, name, email, termsVersion: termsVersion ?? null } };
};

/** Conta do dono logada neste navegador (sessão do Better Auth, lida só no navegador). */
export const useAccount = () => {
  const [state, setState] = useState<AccountState>({ status: "loading" });

  const refresh = useCallback(async () => {
    const next = await load();
    // sem resposta, a conta que já está na tela continua
    setState((current) => (next.status === "error" && current.status === "signed-in" ? current : next));
  }, []);

  useEffect(() => {
    let active = true;
    void load().then((next) => {
      if (active) setState(next);
    });
    return () => {
      active = false;
    };
  }, []);

  /** Sai da conta neste aparelho. Devolve `false`, e continua na conta, se o servidor não confirmar. */
  const signOut = useCallback(async () => {
    // antes, com a sessão ainda valendo: a tela do gerente do dono sai junto neste aparelho
    const seats = await apiRequest("/api/account/leave", { method: "POST", body: {} });
    // sessão que já venceu: falta só apagar o cookie
    if (!seats.ok && seats.error !== "not_signed_in") return false;
    const { error } = await authClient.signOut().catch(() => ({ error: true }));
    if (error) return false;
    setState({ status: "guest" });
    return true;
  }, []);

  return { state, refresh, signOut };
};
