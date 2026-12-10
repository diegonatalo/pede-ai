"use client";

import { useEffect, useRef, useState } from "react";

export type Arrival = { id: string; text: string };

/**
 * Texto para uma região `role="status"` quando chega algo novo numa fila (pedido para
 * confirmar, chamado, item para retirar). Sem isso, a novidade só tocava o bipe e mudava a
 * contagem da aba, e quem usa leitor de tela com o som desligado não ficava sabendo.
 * O que já estava na tela ao abrir não é anunciado.
 */
export const useArrivalAnnouncer = (entries: Arrival[], ready: boolean) => {
  const [text, setText] = useState("");
  const seen = useRef<Set<string> | null>(null);
  const key = entries.map((entry) => entry.id).join("|");

  useEffect(() => {
    if (!ready) return;
    const ids = new Set(entries.map((entry) => entry.id));
    const previous = seen.current;
    seen.current = ids;
    if (!previous) return;
    const fresh = entries.filter((entry) => !previous.has(entry.id));
    if (fresh.length > 0) setText(fresh.map((entry) => entry.text).join(". "));
    // `key` resume as entradas: o efeito só roda quando a lista muda
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, ready]);

  return text;
};
