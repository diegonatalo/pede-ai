import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

// Sem `globals`, o Testing Library não registra o cleanup sozinho.
afterEach(cleanup);

// Nos testes nenhuma media query casa, tenha o jsdom o próprio matchMedia (que responde
// como uma janela de desktop) ou não. O teste que precisa de outra resposta troca a dele.
if (typeof window !== "undefined") {
  window.matchMedia = (query: string) =>
    ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }) as unknown as MediaQueryList;
}
