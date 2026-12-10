"use client";

import { useEffect, useRef } from "react";

/**
 * Para a tela que troca sem navegação (o formulário vira "Confira seu e-mail"): ao montar,
 * leva o foco ao título (que precisa de `tabIndex={-1}`), para o leitor de tela ler a tela nova
 * e o foco não cair no `<body>`, e troca o `<title>` da aba. Ao desmontar, devolve o `<title>`.
 */
export const useScreenFocus = <T extends HTMLElement = HTMLHeadingElement>(title?: string) => {
  const ref = useRef<T>(null);

  useEffect(() => {
    ref.current?.focus();
  }, []);

  useEffect(() => {
    if (!title) return;
    const previous = document.title;
    document.title = title;
    return () => {
      document.title = previous;
    };
  }, [title]);

  return ref;
};
