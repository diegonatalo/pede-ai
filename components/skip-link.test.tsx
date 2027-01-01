import { fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InPageLink, SkipLink } from "@/components/skip-link";

// Como o Next com cacheComponents deixa a tela anterior: montada, com display: none.
const Hidden = ({ children }: { children: ReactNode }) => <div style={{ display: "none" }}>{children}</div>;

beforeEach(() => {
  // O jsdom não implementa scrollIntoView.
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  window.history.replaceState(null, "", "/");
});

describe("SkipLink", () => {
  it("foca o #conteudo visível, não a cópia escondida da tela anterior", () => {
    render(
      <>
        <SkipLink />
        <Hidden>
          <main id="conteudo">Tela anterior</main>
        </Hidden>
        <main id="conteudo">Tela atual</main>
      </>,
    );
    const link = screen.getByRole("link", { name: "Pular para o conteúdo" });
    expect(link).toHaveAttribute("href", "#conteudo");

    const notPrevented = fireEvent.click(link);

    const current = screen.getByText("Tela atual");
    expect(notPrevented).toBe(false);
    expect(current).toHaveFocus();
    expect(current).toHaveAttribute("tabindex", "-1");
    expect(current.scrollIntoView).toHaveBeenCalled();
    expect(screen.getByText("Tela anterior")).not.toHaveAttribute("tabindex");
  });

  it("sem #conteudo, foca o <main> visível", () => {
    render(
      <>
        <SkipLink className="sr-only">Ir ao conteúdo</SkipLink>
        <div hidden>
          <main>Escondida</main>
        </div>
        <main>Visível</main>
      </>,
    );
    const link = screen.getByRole("link", { name: "Ir ao conteúdo" });
    expect(link).toHaveClass("sr-only");
    fireEvent.click(link);
    expect(screen.getByText("Visível")).toHaveFocus();
  });

  it("não troca o tabindex que o alvo já tem", () => {
    render(
      <>
        <SkipLink />
        <main id="conteudo" tabIndex={0}>
          Tela
        </main>
      </>,
    );
    fireEvent.click(screen.getByRole("link"));
    expect(screen.getByText("Tela")).toHaveAttribute("tabindex", "0");
    expect(screen.getByText("Tela")).toHaveFocus();
  });

  it("com Ctrl (nova aba) ou sem alvo visível, deixa o navegador seguir o link", () => {
    render(
      <>
        <SkipLink />
        <Hidden>
          <main id="conteudo">Escondida</main>
        </Hidden>
      </>,
    );
    const link = screen.getByRole("link");
    expect(fireEvent.click(link, { ctrlKey: true })).toBe(true);
    expect(fireEvent.click(link)).toBe(true);
  });

  it("usa checkVisibility quando o navegador tem", () => {
    const checkVisibility = vi.fn(function (this: Element) {
      return this.textContent === "Segunda";
    });
    Object.defineProperty(Element.prototype, "checkVisibility", { value: checkVisibility, configurable: true });
    try {
      render(
        <>
          <SkipLink />
          <main id="conteudo">Primeira</main>
          <main id="conteudo">Segunda</main>
        </>,
      );
      fireEvent.click(screen.getByRole("link"));
      expect(screen.getByText("Segunda")).toHaveFocus();
      expect(checkVisibility).toHaveBeenCalled();
    } finally {
      delete (Element.prototype as { checkVisibility?: unknown }).checkVisibility;
    }
  });
});

describe("InPageLink", () => {
  it("vai para a seção visível e atualiza o endereço", () => {
    render(
      <>
        <InPageLink href="#contato">Contato</InPageLink>
        <Hidden>
          <section id="contato">Contato dos termos</section>
        </Hidden>
        <section id="contato">Contato da privacidade</section>
      </>,
    );
    fireEvent.click(screen.getByRole("link", { name: "Contato" }));
    expect(screen.getByText("Contato da privacidade")).toHaveFocus();
    expect(window.location.hash).toBe("#contato");
  });

  // O navegador guarda a rolagem da página de onde se sai ao criar a entrada nova.
  it("cria a entrada do histórico antes de rolar, para o voltar ir ao lugar de antes", () => {
    const hashes: string[] = [];
    Element.prototype.scrollIntoView = vi.fn(() => hashes.push(window.location.hash));
    render(
      <>
        <InPageLink href="#contato">Contato</InPageLink>
        <section id="contato">Fale com a gente</section>
      </>,
    );
    const link = screen.getByRole("link", { name: "Contato" });
    const entries = window.history.length;
    fireEvent.click(link);
    fireEvent.click(link);
    expect(hashes).toEqual(["#contato", "#contato"]);
    expect(window.history.length).toBe(entries + 1);
  });
});
