"use client";

import { useState } from "react";
import { AuthError, AuthHeading, AuthNotice } from "@/components/account/auth-card";
import { BUTTON } from "@/components/ui/styles";
import { authClient } from "@/lib/auth/client";
import { authErrorMessage } from "@/lib/auth/messages";
import { paths } from "@/lib/auth/paths";

type Props = {
  email: string;
  /** `sign-up`: conta recém-criada. `unverified`: tentou entrar sem confirmar. */
  reason: "sign-up" | "unverified";
  /** Volta para o formulário de entrar. */
  onBack: () => void;
};

/** Depois do cadastro (ou de entrar sem confirmar): o link está no e-mail. */
export const CheckEmail = ({ email, reason, onBack }: Props) => {
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState<string | null>(null);

  const resend = async () => {
    setState("sending");
    setError(null);
    try {
      const { error: failure } = await authClient.sendVerificationEmail({ email, callbackURL: paths.confirmEmail });
      if (!failure) return setState("sent");
      setError(authErrorMessage(failure));
    } catch {
      setError(authErrorMessage(null));
    }
    setState("idle");
  };

  return (
    <>
      <AuthHeading
        title="Confira seu e-mail"
        lead={
          <>
            {reason === "sign-up"
              ? "Enviamos um link de confirmação para "
              : "Sua conta ainda não foi confirmada. Enviamos um link novo para "}
            <strong className="text-foreground">{email}</strong>. Abra o e-mail e toque em &quot;Confirmar e-mail&quot;
            para entrar. O link vale por 24 horas.
          </>
        }
      />
      <p className="text-sm text-muted">Não chegou? Veja a caixa de spam ou peça outro.</p>
      {state === "sent" && <AuthNotice>Enviamos outro link. Ele pode levar alguns minutos para chegar.</AuthNotice>}
      {error && <AuthError>{error}</AuthError>}
      <button type="button" onClick={resend} disabled={state === "sending"} className={BUTTON.primary}>
        {state === "sending" ? "Enviando…" : "Reenviar e-mail"}
      </button>
      <button type="button" onClick={onBack} className={BUTTON.ghost}>
        Voltar para entrar
      </button>
    </>
  );
};
