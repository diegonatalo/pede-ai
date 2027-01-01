"use client";

import { useRef, useState } from "react";
import { PeopleStepper } from "@/components/ui/people-stepper";
import { BUTTON, PANEL } from "@/components/ui/styles";
import { useFocusAfter } from "@/hooks/use-focus-after";
import { peopleLabel } from "@/lib/labels";
import { formatCents } from "@/lib/money";

type Props = {
  people: number;
  couvertCents: number;
  /** Comanda e mesa, para o nome do botão ("Ana (Mesa 1)"). */
  where: string;
  busy: boolean;
  /** Ausente na comanda paga ou cancelada, que não muda mais. */
  onSave?: (people: number) => void;
};

/**
 * Quantas pessoas a comanda cobre. Quem abre a comanda pelo celular diz o número, e ele multiplica o
 * couvert: a equipe confere com quem está na mesa e corrige antes de receber.
 */
export const TabPeople = ({ people, couvertCents, where, busy, onSave }: Props) => {
  const root = useRef<HTMLDivElement>(null);
  const focusAfter = useFocusAfter();
  const [draft, setDraft] = useState<number | null>(null);

  const edit = (next: number | null) => {
    setDraft(next);
    focusAfter(() => root.current?.querySelector("button"));
  };

  return (
    <div
      ref={root}
      className="flex flex-wrap items-center justify-between gap-2"
      onKeyDown={(event) => {
        if (event.key === "Escape" && draft !== null) edit(null);
      }}
    >
      {/* a região já existe antes da mudança, para o leitor de tela anunciá-la */}
      <p role="status" className="text-sm text-muted">
        {peopleLabel(people)}
        {couvertCents > 0 && ` · couvert de ${formatCents(couvertCents)}`}
      </p>
      {onSave && draft === null && (
        <button
          type="button"
          className={BUTTON.smallGhost}
          aria-disabled={busy}
          onClick={() => !busy && edit(people)}
          aria-label={`Corrigir pessoas: comanda de ${where}`}
        >
          Corrigir pessoas
        </button>
      )}
      {onSave && draft !== null && (
        <div role="group" aria-label={`Pessoas na comanda de ${where}`} className={`${PANEL} flex w-full basis-full flex-col gap-3 p-3`}>
          <PeopleStepper people={draft} onChange={setDraft} />
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={BUTTON.smallPrimary}
              aria-disabled={busy}
              onClick={() => {
                if (busy) return;
                if (draft !== people) onSave(draft);
                edit(null);
              }}
            >
              Salvar pessoas
            </button>
            <button type="button" className={BUTTON.smallGhost} onClick={() => edit(null)}>
              Voltar
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
