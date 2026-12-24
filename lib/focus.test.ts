import { afterEach, describe, expect, it } from "vitest";
import { afterRender, focusHeading, keepFocusInList } from "@/lib/focus";

const tick = () => new Promise<void>((resolve) => afterRender(resolve));

afterEach(() => {
  document.body.innerHTML = "";
});

describe("focusHeading", () => {
  it("dá tabIndex -1 ao título e foca", () => {
    document.body.innerHTML = "<h2>Fila</h2>";
    const heading = document.querySelector("h2") as HTMLElement;
    expect(focusHeading(heading)).toBe(true);
    expect(heading.tabIndex).toBe(-1);
    expect(document.activeElement).toBe(heading);
    expect(focusHeading(null)).toBe(false);
  });
});

describe("keepFocusInList", () => {
  const setup = () => {
    document.body.innerHTML = `
      <main id="conteudo"><section><h2>Fila</h2><ul>
        <li><button>Começar A</button></li>
        <li><button>Começar B</button></li>
      </ul></section></main>`;
    return Array.from(document.querySelectorAll("button"));
  };

  it("leva o foco ao cartão que ficou no lugar do que saiu", async () => {
    const [first] = setup();
    first.focus();
    const restore = keepFocusInList(first);
    first.closest("li")!.remove();
    restore();
    await tick();
    expect(document.activeElement?.textContent).toBe("Começar B");
  });

  it("com a lista vazia, vai para o título da seção", async () => {
    const [first, second] = setup();
    first.focus();
    const restore = keepFocusInList(first);
    first.closest("li")!.remove();
    second.closest("li")!.remove();
    restore();
    await tick();
    expect(document.activeElement?.textContent).toBe("Fila");
  });

  it("numa lista dentro de outra, vai para o cartão de fora quando nada sobrou na de dentro", async () => {
    document.body.innerHTML = `
      <main id="conteudo"><section><h2>Mesas</h2><ul>
        <li><button>Ver comanda</button><ul><li><button>Cancelar</button></li><li>Entregue</li></ul></li>
      </ul></section></main>`;
    const cancel = document.querySelectorAll("button")[1];
    cancel.focus();
    const restore = keepFocusInList(cancel);
    cancel.remove();
    restore();
    await tick();
    expect(document.activeElement?.textContent).toBe("Ver comanda");
  });

  it("se o botão continua na tela, o foco fica nele", async () => {
    const [first] = setup();
    first.focus();
    const restore = keepFocusInList(first);
    restore();
    await tick();
    expect(document.activeElement).toBe(first);
  });
});
