"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/** Dois bipes curtos, gerados na hora (sem arquivo de áudio). */
const beep = (context: AudioContext) => {
  for (const [offset, frequency] of [
    [0, 880],
    [0.18, 1175],
  ] as const) {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0.2, context.currentTime + offset);
    gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + offset + 0.15);
    oscillator.connect(gain).connect(context.destination);
    oscillator.start(context.currentTime + offset);
    oscillator.stop(context.currentTime + offset + 0.16);
  }
};

/**
 * Avisa (som e vibração) quando surge um id que não estava: item pronto, chamado novo, pedido para
 * confirmar. Compara os ids, e não a quantidade: quando um sai da fila na mesma atualização em que
 * outro chega, a conta fica igual. `known` é tudo o que já existe, também fora do filtro da tela:
 * mudar o filtro mostra mais itens, mas não há novidade.
 * O navegador só toca som depois de um toque na página, por isso o som começa desligado
 * e é ligado pelo botão que chama `enableSound`.
 */
export const useAttentionAlert = (ids: string[], known: string[] = ids) => {
  const previous = useRef(new Set(known));
  const context = useRef<AudioContext | null>(null);
  const [soundOn, setSoundOn] = useState(false);

  useEffect(() => {
    const before = previous.current;
    previous.current = new Set(known);
    if (ids.every((id) => before.has(id))) return;
    if (soundOn && context.current) beep(context.current);
    navigator.vibrate?.([120, 60, 120]);
    // as chaves resumem as listas: o efeito só roda quando elas mudam
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids.join("|"), known.join("|"), soundOn]);

  const toggleSound = useCallback(() => {
    if (!soundOn) {
      context.current ??= new AudioContext();
      void context.current.resume();
      beep(context.current);
    }
    setSoundOn(!soundOn);
  }, [soundOn]);

  return { soundOn, toggleSound };
};
