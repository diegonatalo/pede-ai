"use client";

import { useState } from "react";
import { PushToggle } from "@/components/staff/push-toggle";
import { ROLE_LABEL } from "@/components/staff/staff-login";
import { UtensilsIcon } from "@/components/ui/icons";
import { StaleNotice } from "@/components/ui/stale-notice";
import { ALERT, BUTTON, EYEBROW } from "@/components/ui/styles";
import { cn } from "@/lib/cn";
import type { StaffRole } from "@/lib/api/identity";
import { useFixedBar } from "@/hooks/use-fixed-bar";
import { currentPushEndpoint, forgetPush, type PushRemoved } from "@/hooks/use-push";
import { useApi } from "@/hooks/use-restaurant";

type Props = {
  role: StaffRole;
  restaurantName: string;
  /** Nome de quem entrou com o PIN nesta tela. */
  personName?: string;
  /** Sem `onToggleSound`, o botão de som não aparece (tela sem avisos sonoros). */
  soundOn?: boolean;
  onToggleSound?: () => void;
  /** Mostra o botão de avisos no celular (tela do garçom). */
  push?: boolean;
  /** Desde quando a tela está sem resposta do servidor (`useStaffOverview`). */
  staleSince?: number | null;
  onLoggedOut: () => void;
};

export const StaffHeader = ({ role, restaurantName, personName, soundOn, onToggleSound, push, staleSince, onLoggedOut }: Props) => {
  const apiRequest = useApi();
  const header = useFixedBar("top");
  const [leaving, setLeaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const logout = async () => {
    if (leaving) return;
    setLeaving(true);
    setFailed(false);
    // o servidor apaga o acesso e os avisos do aparelho juntos: sem resposta dele, a pessoa continua na tela
    const endpoint = push ? await currentPushEndpoint() : undefined;
    const response = await apiRequest<PushRemoved>("/api/staff/logout", { method: "POST", body: { role, endpoint } });
    setLeaving(false);
    if (!response.ok) return setFailed(true);
    if (endpoint) await forgetPush(response.data);
    onLoggedOut();
  };

  return (
    <header ref={header} className="sticky top-0 z-10 border-b border-border bg-background/85 backdrop-blur-lg print:hidden">
      <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-3">
        <div className="flex items-center gap-3">
          <span className="grid size-10 place-items-center rounded-2xl bg-accent text-on-accent shadow-soft" aria-hidden="true">
            <UtensilsIcon className="size-5" strokeWidth={2.1} />
          </span>
          <div>
            <p className={EYEBROW}>{restaurantName}</p>
            <h1 className="text-lg leading-tight font-bold">
              {ROLE_LABEL[role]}
              {personName && <span className="font-normal text-muted"> · {personName}</span>}
            </h1>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {push && <PushToggle role={role} />}
          {onToggleSound && (
            <button
              type="button"
              className={soundOn ? BUTTON.smallPrimary : BUTTON.small}
              onClick={onToggleSound}
            >
              {/* o nome diz o que o botão faz; o estado não vai também no aria-pressed */}
              {soundOn ? "Desligar som" : "Ligar som"}
            </button>
          )}
          <button type="button" className={BUTTON.smallGhost} aria-disabled={leaving} onClick={() => void logout()}>
            Sair
          </button>
        </div>
      </div>
      {failed && (
        <p role="alert" className={cn(ALERT.danger, "mx-4 mb-3")}>
          Você ainda não saiu desta tela. Confira a internet e toque em Sair de novo.
        </p>
      )}
      <StaleNotice since={staleSince} />
    </header>
  );
};
