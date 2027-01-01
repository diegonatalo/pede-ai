"use client";

import { useState } from "react";
import { SIGN_OUT_FAILED } from "@/components/account/sign-out-button";
import { BUTTON } from "@/components/ui/styles";
import { apiRequest } from "@/lib/api-client";
import { authClient } from "@/lib/auth/client";

type Props = { onSignedOut: () => void };

/**
 * "Sair de todos os aparelhos": encerra antes as sessões dos outros aparelhos (um celular
 * perdido, um computador emprestado) e depois a deste, com as telas do gerente em que o dono
 * entrou nos restaurantes dele. Se a primeira parte falha, avisa e
 * continua na conta, para a pessoa tentar de novo.
 */
export const SignOutEverywhere = ({ onSignedOut }: Props) => {
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  const run = async () => {
    if (pending) return;
    setPending(true);
    setFailed(false);
    const seats = await apiRequest("/api/account/leave", { method: "POST", body: { everywhere: true } });
    const others = seats.ok ? await authClient.revokeOtherSessions().catch(() => ({ error: true })) : { error: true };
    const { error } = others.error ? others : await authClient.signOut().catch(() => ({ error: true }));
    if (error) {
      setPending(false);
      setFailed(true);
      return;
    }
    onSignedOut();
  };

  return (
    <div className="flex flex-col gap-2">
      <button type="button" className={`${BUTTON.secondary} self-start`} aria-disabled={pending} onClick={() => void run()}>
        Sair de todos os aparelhos
      </button>
      {failed && (
        <p role="alert" className="text-sm font-medium text-danger">
          {SIGN_OUT_FAILED}
        </p>
      )}
    </div>
  );
};
