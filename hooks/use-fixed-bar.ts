"use client";

import { useCallback } from "react";

type Edge = "top" | "bottom";

/** Folga entre a barra e o elemento focado, para o contorno do foco aparecer inteiro. */
const GAP_PX = 8;

const bars = new Map<HTMLElement, Edge>();
let observer: ResizeObserver | null = null;

/** A barra está presa na tela agora? (`md:static` na barra de abas da equipe, por exemplo, não está.) */
const isPinned = (element: HTMLElement) => {
  const { position, display } = getComputedStyle(element);
  return display !== "none" && (position === "fixed" || position === "sticky");
};

/**
 * Recalcula o `scroll-padding` do `<html>` com a altura real das barras presas: o navegador
 * rola o elemento focado para fora delas (WCAG 2.4.11). Em cima, a altura do cabeçalho grudado;
 * embaixo, de onde começa a barra mais alta até o fim da tela.
 */
const update = () => {
  let top = 0;
  let bottom = 0;
  for (const [element, edge] of bars) {
    if (!element.isConnected || !isPinned(element)) continue;
    const rect = element.getBoundingClientRect();
    if (edge === "top") top = Math.max(top, rect.height);
    else bottom = Math.max(bottom, window.innerHeight - rect.top);
  }
  const style = document.documentElement.style;
  style.scrollPaddingTop = top > 0 ? `${Math.ceil(top + GAP_PX)}px` : "";
  style.scrollPaddingBottom = bottom > 0 ? `${Math.ceil(bottom + GAP_PX)}px` : "";
};

/**
 * Registra um cabeçalho grudado (`top`) ou uma barra fixa embaixo (`bottom`) enquanto ele está
 * na tela, para o foco do teclado nunca ficar escondido atrás dele. Vale para qualquer largura:
 * a altura é medida, então o cabeçalho que quebra em duas linhas no celular também conta.
 * Devolve uma ref de função (`<nav ref={bar}>`), que acompanha a barra que aparece e some.
 */
export const useFixedBar = (edge: Edge) =>
  useCallback(
    (element: HTMLElement | null) => {
      if (!element) return;
      if (!observer) {
        observer = new ResizeObserver(update);
        window.addEventListener("resize", update);
      }
      bars.set(element, edge);
      observer.observe(element);
      update();
      return () => {
        bars.delete(element);
        observer?.unobserve(element);
        if (bars.size === 0) {
          observer?.disconnect();
          observer = null;
          window.removeEventListener("resize", update);
        }
        update();
      };
    },
    [edge],
  );
