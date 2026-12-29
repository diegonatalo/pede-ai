import type { MetadataRoute } from "next";

/** As telas da equipe que viram atalho no celular, pelo endereço de cada uma. */
const SCREENS: Record<string, string> = { garcom: "Garçom", cozinha: "Cozinha", gerente: "Gerente" };

/**
 * O manifesto de uma tela da equipe, ou `null` se ela não existe. O do site abre a conta do dono;
 * este abre a própria tela, no restaurante certo.
 */
export const staffShortcut = (slug: string, screen: string): MetadataRoute.Manifest | null => {
  if (!Object.hasOwn(SCREENS, screen) || !/^[a-z0-9-]+$/.test(slug)) return null;
  const url = `/r/${slug}/${screen}`;
  return {
    id: url,
    name: `${SCREENS[screen]} · Pede Aí`,
    short_name: SCREENS[screen],
    start_url: url,
    scope: "/",
    display: "standalone",
    background_color: "#0f0c0a",
    theme_color: "#c43d16",
    lang: "pt-BR",
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" }],
  };
};
