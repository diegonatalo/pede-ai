"use client";

import { useRef, useState, type FormEvent } from "react";
import { PeopleStepper } from "@/components/ui/people-stepper";
import { BUTTON, INPUT, LABEL, PANEL } from "@/components/ui/styles";
import { useFocusAfter } from "@/hooks/use-focus-after";
import type { StaffOrder } from "@/hooks/use-staff-order";
import { newRequestId } from "@/lib/request-id";
import { LIMITS } from "@/lib/store/input";

type Props = { sessionId: string; tableLabel: string; createTab: StaffOrder["createTab"] };

/**
 * Abre uma comanda para quem está sem celular. Depois de abrir, o foco vai para o "Lançar pedido"
 * dela, que é o passo seguinte.
 */
export const NewTabForm = ({ sessionId, tableLabel, createTab }: Props) => {
  const root = useRef<HTMLDivElement>(null);
  const sending = useRef(false);
  // guardado até o servidor confirmar: tentar de novo depois de uma queda não abre outra comanda
  const requestId = useRef<string | null>(null);
  const focusAfter = useFocusAfter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [people, setPeople] = useState(1);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const blocked = busy || !name.trim();

  const toggle = (next: boolean) => {
    setOpen(next);
    setName("");
    setPeople(1);
    setMessage("");
    requestId.current = null;
    focusAfter(() => root.current?.querySelector<HTMLElement>(next ? "input" : "button"));
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (blocked || sending.current) return;
    sending.current = true;
    setBusy(true);
    setMessage("");
    try {
      requestId.current ??= newRequestId();
      const result = await createTab({ sessionId, customerName: name, peopleCount: people, requestId: requestId.current });
      if (!result.ok) return setMessage(result.message);
      toggle(false);
      const trigger = () => root.current?.querySelector<HTMLElement>("button");
      focusAfter(() => document.querySelector<HTMLElement>(`[data-order="${CSS.escape(result.tab.id)}"]`) ?? trigger());
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };

  return (
    <div ref={root}>
      {!open ? (
        <button type="button" className={`${BUTTON.small} w-full`} onClick={() => toggle(true)} aria-label={`Abrir comanda na ${tableLabel}`}>
          Abrir comanda
        </button>
      ) : (
        <form
          onSubmit={submit}
          aria-label={`Nova comanda na ${tableLabel}`}
          className={`${PANEL} flex flex-col gap-4 p-4`}
          onKeyDown={(event) => {
            if (event.key === "Escape" && !busy) toggle(false);
          }}
        >
          <label className="flex flex-col gap-2">
            <span className={LABEL}>Nome da pessoa</span>
            <input
              className={INPUT}
              autoComplete="off"
              maxLength={LIMITS.customerName}
              required
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Ex.: Vó Lúcia"
            />
          </label>
          <PeopleStepper people={people} onChange={setPeople} />
          {message && (
            <p className="text-sm font-medium text-danger" role="alert">
              {message}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="submit" className={BUTTON.smallPrimary} aria-disabled={blocked}>
              {busy ? "Abrindo…" : "Abrir comanda"}
            </button>
            <button type="button" className={BUTTON.smallGhost} aria-disabled={busy} onClick={() => !busy && toggle(false)}>
              Voltar
            </button>
          </div>
        </form>
      )}
    </div>
  );
};
