/**
 * Destinos do foco quando o elemento focado some (WCAG 2.4.3): o foco nunca fica no `<body>`.
 * Só roda no navegador.
 */

const FOCUSABLE = "button, a[href], input, select, textarea";

/** Foca um título (ou outro elemento sem foco próprio), dando `tabIndex={-1}` se faltar. */
export const focusHeading = (element: HTMLElement | null | undefined) => {
  if (!element) return false;
  if (!element.hasAttribute("tabindex")) element.tabIndex = -1;
  element.focus();
  return true;
};

/** O foco se perdeu: está no `<body>` ou num elemento que saiu da página. */
const focusLost = () => {
  const active = document.activeElement;
  return !active || active === document.body || !active.isConnected;
};

/** Espera o React pintar a tela nova (o estado mudou, mas a renderização vem depois). */
export const afterRender = (callback: () => void) => requestAnimationFrame(() => setTimeout(callback, 0));

/**
 * Para ações num cartão de uma fila (confirmar, começar, retirei, resolvido): guarda onde o
 * botão estava e devolve a função que, depois da ação, leva o foco ao cartão que ficou no lugar
 * dele na mesma lista (o próximo da fila), ou ao título da seção, se o botão sumiu. Se o botão
 * continua na tela (só mudou o texto), o foco fica nele.
 */
export const keepFocusInList = (origin: Element | null) => {
  if (!(origin instanceof HTMLElement)) return () => {};
  // do cartão do botão para fora: numa lista dentro de outra (itens da comanda, comandas da mesa),
  // se nada sobrou para focar na de dentro, vale o cartão de fora
  const places: { list: Element; index: number }[] = [];
  for (let card = origin.closest("li"); card; card = card.parentElement?.closest("li") ?? null) {
    const list = card.parentElement;
    if (list) places.push({ list, index: Array.from(list.children).indexOf(card) });
  }
  const section = origin.closest("section");

  return () =>
    afterRender(() => {
      // a página (ou o ambiente de teste) pode ter sido desmontada antes do timer
      if (typeof document === "undefined" || !focusLost()) return;
      for (const { list, index } of places) {
        if (!list.isConnected) continue;
        const cards = Array.from(list.children);
        const target = cards[Math.min(index, cards.length - 1)]?.querySelector<HTMLElement>(FOCUSABLE);
        if (target) return target.focus();
      }
      const scope = section?.isConnected ? section : document.getElementById("conteudo");
      focusHeading(scope?.querySelector<HTMLElement>("h2, h1"));
    });
};
