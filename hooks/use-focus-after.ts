"use client";

import { useEffect, useRef } from "react";

type Target = () => HTMLElement | null | undefined;

/**
 * Move o foco depois da próxima renderização. Serve para quando o elemento focado some ou
 * muda (abrir ou fechar um formulário, excluir um item, trocar de seção): quem chama diz para
 * onde o foco vai, e ele vai quando o destino já está no DOM, sem cair no `<body>`.
 *
 * ```ts
 * const focusAfter = useFocusAfter();
 * const open = () => { setOpen(true); focusAfter(() => fieldRef.current); };
 * ```
 */
export const useFocusAfter = () => {
  const pending = useRef<Target | null>(null);

  useEffect(() => {
    const target = pending.current;
    if (!target) return;
    pending.current = null;
    target()?.focus();
  });

  return (target: Target) => {
    pending.current = target;
  };
};
