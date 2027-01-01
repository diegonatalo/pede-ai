"use client";

import { useEffect, useRef, useState } from "react";

export type Arrival = { id: string; text: string };

/**
 * Texto para uma região `role="status"` quando chega algo novo numa fila (pedido para
 * confirmar, chamado, item para retirar). Sem isso, a novidade só tocava o bipe e mudava a
 * contagem da aba, e quem usa leitor de tela com o som desligado não ficava sabendo.
 * O que já estava na tela ao abrir não é anunciado, nem o que aparece ao mudar o filtro: `known` são
 * os ids de tudo o que já existe, também fora dele (ver `useAttentionAlert`).
 */
export const useArrivalAnnouncer = (entries: Arrival[], ready: boolean, known = entries.map((entry) => entry.id)) => {
  const [text, setText] = useState("");
  const seen = useRef<Set<string> | null>(null);
  const key = entries.map((entry) => entry.id).join("|");
  const knownKey = known.join("|");

  useEffect(() => {
    if (!ready) return;
    const previous = seen.current;
    seen.current = new Set(known);
    if (!previous) return;
    const fresh = entries.filter((entry) => !previous.has(entry.id));
    if (fresh.length > 0) setText(fresh.map((entry) => entry.text).join(". "));
    // as chaves resumem as listas: o efeito só roda quando elas mudam
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, knownKey, ready]);

  return text;
};
