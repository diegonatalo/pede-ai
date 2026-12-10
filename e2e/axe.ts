import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

// WCAG 2.1 níveis A e AA. As boas práticas do axe (best-practice) ficam de fora.
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];

type Options = {
  /**
   * Seletores fora da checagem. Só para falso positivo ou conteúdo de terceiros
   * (canvas/WebGL, mapa), cada um com um comentário dizendo o motivo.
   */
  exclude?: string[];
};

/**
 * Roda o axe na página como está e falha com a lista das violações: regra, impacto, alvo,
 * o motivo quando há um só (o contraste medido, por exemplo) e o link de ajuda.
 */
export const expectNoA11yViolations = async (page: Page, { exclude = [] }: Options = {}) => {
  await settle(page);
  const builder = new AxeBuilder({ page }).withTags(TAGS);
  for (const selector of exclude) builder.exclude(selector);
  const { violations } = await builder.analyze();
  const found = violations.flatMap((violation) =>
    violation.nodes.map((node) => {
      const checks = [...node.any, ...node.all, ...node.none];
      const reason = checks.length === 1 ? ` (${checks[0].message})` : "";
      return `${violation.id} (${violation.impact}) em ${node.target.join(" ")}: ${violation.help}${reason} — ${violation.helpUrl}`;
    }),
  );
  expect(found, `violações de acessibilidade em ${page.url()}`).toEqual([]);
};

/**
 * Confere que a página não rola para o lado (WCAG 1.4.10). Chame com a viewport em 320 px de
 * largura (`page.setViewportSize({ width: 320, height: 640 })`), que equivale a um zoom de 400%.
 */
export const expectNoHorizontalScroll = async (page: Page) => {
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(scrollWidth, `rolagem horizontal em ${page.url()} com ${clientWidth} px`).toBeLessThanOrEqual(clientWidth);
};

/**
 * Põe a página em repouso antes de medir: o mouse fora dos botões (sem o estado de hover)
 * e as transições e animações de entrada levadas ao fim, senão o axe mede uma cor no meio
 * do caminho. Animações infinitas (spinner, pulse, cursor piscando) continuam como estão.
 */
const settle = async (page: Page) => {
  await page.mouse.move(0, 0);
  await page.evaluate(() => {
    for (const animation of document.getAnimations()) {
      if (animation.effect?.getTiming().iterations !== Infinity) animation.finish();
    }
  });
};
