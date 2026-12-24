"use client";

import { useId, useRef, useState } from "react";
import { BUTTON } from "@/components/ui/styles";
import { useFocusAfter } from "@/hooks/use-focus-after";

export type Choice<T extends string> = {
  id: T;
  label: string;
  /** Nome para o leitor de tela, quando o texto do botão sozinho não diz o que ele faz. */
  ariaLabel?: string;
};

type Props<T extends string> = {
  /** Texto do botão que abre as opções. */
  trigger: string;
  /** Nome completo do botão ("Cancelar Chope de Ana (Mesa 1)"): começa pelo texto visível. */
  triggerLabel: string;
  triggerClassName?: string;
  /** O que a pessoa escolhe ("Por que cancelar 1× Chope?"). */
  question: string;
  choices: Choice<T>[];
  back?: string;
  busy: boolean;
  onChoose: (id: T) => void;
};

/**
 * Ação que não se desfaz, em dois passos: o primeiro toque só pergunta, e o segundo escolhe (o
 * motivo, ou só confirmar). A pergunta ocupa o lugar do botão, então um toque duplo sem querer cai
 * no texto. Esc ou "Voltar" fecham, e o foco volta para o botão.
 */
export const AskFirst = <T extends string>({
  trigger,
  triggerLabel,
  triggerClassName = BUTTON.smallGhost,
  question,
  choices,
  back = "Voltar",
  busy,
  onChoose,
}: Props<T>) => {
  const questionId = useId();
  const [asking, setAsking] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const focusAfter = useFocusAfter();
  const ask = (next: boolean) => {
    setAsking(next);
    focusAfter(() => root.current?.querySelector("button"));
  };

  if (!asking) {
    return (
      <div ref={root}>
        <button type="button" className={triggerClassName} aria-disabled={busy} onClick={() => !busy && ask(true)} aria-label={triggerLabel}>
          {trigger}
        </button>
      </div>
    );
  }

  return (
    <div
      ref={root}
      role="group"
      aria-labelledby={questionId}
      className="flex w-full min-w-0 basis-full flex-col gap-2 rounded-2xl bg-surface p-3"
      onKeyDown={(event) => {
        if (event.key === "Escape") ask(false);
      }}
    >
      <p id={questionId} className="py-2 text-sm font-semibold wrap-break-word">
        {question}
      </p>
      <div className="flex flex-wrap gap-2">
        {choices.map((choice) => (
          <button
            key={choice.id}
            type="button"
            className={BUTTON.small}
            aria-disabled={busy}
            onClick={() => !busy && onChoose(choice.id)}
            aria-label={choice.ariaLabel}
          >
            {choice.label}
          </button>
        ))}
        <button type="button" className={BUTTON.smallGhost} onClick={() => ask(false)}>
          {back}
        </button>
      </div>
    </div>
  );
};
