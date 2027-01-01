"use client";

import { useState } from "react";
import { BUTTON } from "@/components/ui/styles";

export const SIGN_OUT_FAILED = "Não foi possível sair. Verifique sua conexão e tente de novo.";

/**
 * "Sair" da conta. `onSignOut` diz se saiu: se não (sem rede, por exemplo), a pessoa continua na
 * conta e a tela avisa, para ninguém largar o aparelho achando que saiu.
 */
export const SignOutButton = ({ onSignOut }: { onSignOut: () => Promise<boolean> }) => {
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  const run = async () => {
    if (pending) return;
    setPending(true);
    setFailed(false);
    const left = await onSignOut();
    setPending(false);
    setFailed(!left);
  };

  return (
    <div className="flex flex-col gap-2">
      <button type="button" className={`${BUTTON.secondary} self-start`} aria-disabled={pending} onClick={() => void run()}>
        Sair
      </button>
      {failed && (
        <p role="alert" className="text-sm font-medium text-danger">
          {SIGN_OUT_FAILED}
        </p>
      )}
    </div>
  );
};
