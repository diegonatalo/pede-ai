"use client";

import type { MouseEvent, ReactNode } from "react";

/**
 * Com `cacheComponents`, o Next mantém as telas já visitadas montadas e escondidas
 * (React Activity, `display: none`). Um id fixo como `conteudo` passa a existir
 * várias vezes no DOM, e o salto nativo do navegador vai para o primeiro, que pode
 * estar escondido. Por isso o clique procura o elemento visível.
 */
const isRendered = (el: Element) => {
  if (typeof el.checkVisibility === "function") return el.checkVisibility();
  // Navegadores sem checkVisibility (e o jsdom): algum ancestral com display: none.
  for (let node: Element | null = el; node; node = node.parentElement) {
    if (node.hasAttribute("hidden") || getComputedStyle(node).display === "none") return false;
  }
  return true;
};

const findVisible = (elements: Iterable<Element>) => Array.from(elements).find(isRendered);

const findVisibleById = (id: string) =>
  findVisible(Array.from(document.querySelectorAll("[id]")).filter((el) => el.id === id));

const focusTarget = (target: Element) => {
  if (!(target instanceof HTMLElement)) return;
  // Um <main> ou <section> não recebe foco sem tabindex; -1 não o põe na ordem do Tab.
  if (target.tabIndex < 0 && !target.hasAttribute("tabindex")) target.tabIndex = -1;
  target.focus({ preventScroll: true });
  target.scrollIntoView({ block: "start" });
};

/** Clique simples: troca o salto nativo pelo foco no alvo visível. Com modificador, segue o padrão. */
const jumpTo = (event: MouseEvent<HTMLAnchorElement>, find: () => Element | undefined, hash?: string) => {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const target = find();
  if (!target) return;
  event.preventDefault();
  // Mantém o endereço compartilhável (#secao) e o "voltar", como no salto nativo. Antes de rolar:
  // o navegador guarda a posição de onde se saiu, e não a de destino.
  if (hash && window.location.hash !== hash) window.history.pushState(window.history.state, "", hash);
  focusTarget(target);
};

type InPageLinkProps = {
  /** Âncora na própria página, no formato `#id`. */
  href: `#${string}`;
  className?: string;
  children: ReactNode;
};

/**
 * Link para uma âncora da própria página que ignora as cópias escondidas do mesmo id.
 * Sem JavaScript (antes da hidratação) é um link comum: na primeira carga só há uma cópia.
 */
export const InPageLink = ({ href, className, children }: InPageLinkProps) => {
  const id = decodeURIComponent(href.slice(1));
  return (
    <a href={href} onClick={(event) => jumpTo(event, () => findVisibleById(id), href)} className={className}>
      {children}
    </a>
  );
};

type SkipLinkProps = {
  /** O visual do link é de cada projeto (ex.: `sr-only focus:not-sr-only ...`). */
  className?: string;
  children?: ReactNode;
};

/**
 * "Pular para o conteúdo": vai para o `#conteudo` visível ou, se a tela não tiver
 * esse id, para o `<main>` visível. Fica no layout raiz, antes de `{children}`.
 */
export const SkipLink = ({ className, children = "Pular para o conteúdo" }: SkipLinkProps) => {
  const find = () => findVisibleById("conteudo") ?? findVisible(document.querySelectorAll("main"));
  return (
    <a href="#conteudo" onClick={(event) => jumpTo(event, find)} className={className}>
      {children}
    </a>
  );
};
