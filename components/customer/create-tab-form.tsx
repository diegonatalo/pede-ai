"use client";

import { useRef, useState, type FormEvent } from "react";
import { PeopleStepper } from "@/components/ui/people-stepper";
import { BUTTON, CARD, INPUT, LABEL } from "@/components/ui/styles";
import { useApi } from "@/hooks/use-restaurant";
import { newRequestId } from "@/lib/request-id";
import { LIMITS } from "@/lib/store/input";
import type { Tab } from "@/types/domain";

type Props = {
  /** `self` na primeira comanda do aparelho; `other` para alguém sem celular. */
  mode: "self" | "other";
  onCreated: (tab: Tab) => void;
  onCancel?: () => void;
};

/** Abre uma comanda: nome que aparece para a mesa e para o garçom, e quantas pessoas ela cobre. */
export const CreateTabForm = ({ mode, onCreated, onCancel }: Props) => {
  const apiRequest = useApi();
  const [name, setName] = useState("");
  const [people, setPeople] = useState(1);
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);

  // guardado até o servidor confirmar: tentar de novo depois de uma queda não abre outra comanda
  const requestId = useRef<string | null>(null);

  const blocked = sending || !name.trim();

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (blocked) return;
    setSending(true);
    setMessage("");
    requestId.current ??= newRequestId();
    const response = await apiRequest<Tab>("/api/customer/tabs", {
      method: "POST",
      body: { customerName: name, peopleCount: people, requestId: requestId.current },
    });
    setSending(false);
    if (response.ok) requestId.current = null;
    if (response.ok) onCreated(response.data);
    else setMessage(response.message);
  };

  return (
    <form onSubmit={submit} className={`${CARD} flex flex-col gap-4 p-6`}>
      <div>
        <h1 tabIndex={-1} className="text-2xl font-bold">{mode === "self" ? "Abra a sua comanda" : "Comanda para outra pessoa"}</h1>
        <p className="mt-2 text-muted">
          {mode === "self"
            ? "Cada pessoa (ou casal) da mesa tem a própria comanda, e a conta sai separada."
            : "Para quem está na mesa sem celular. Os pedidos dela ficam neste aparelho."}
        </p>
      </div>
      <label className="flex flex-col gap-2">
        <span className={LABEL}>{mode === "self" ? "Como podemos te chamar?" : "Nome da pessoa"}</span>
        <input
          className={INPUT}
          autoComplete={mode === "self" ? "given-name" : "off"}
          maxLength={LIMITS.customerName}
          required
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder={mode === "self" ? "Ex.: Ana, ou Ana e Rui" : "Ex.: Vó Lúcia"}
        />
      </label>
      <PeopleStepper people={people} onChange={setPeople} />
      {message && (
        <p className="text-sm font-medium text-danger" role="alert">
          {message}
        </p>
      )}
      <div className="flex flex-wrap gap-3">
        <button type="submit" className={BUTTON.primary} aria-disabled={blocked}>
          {sending ? "Abrindo…" : "Abrir comanda"}
        </button>
        {onCancel && (
          <button type="button" className={BUTTON.ghost} onClick={onCancel}>
            Voltar
          </button>
        )}
      </div>
    </form>
  );
};
