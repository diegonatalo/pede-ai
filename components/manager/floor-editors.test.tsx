import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { MapEditor } from "@/components/manager/map-editor";
import { TablesEditor } from "@/components/manager/tables-editor";
import { applyFloorChange, type FloorChange } from "@/lib/floor-editor";
import type { MapSpot, Table } from "@/types/domain";

const TABLES: Table[] = [
  { id: "t1", restaurantId: "r", label: "Mesa 1", archived: false },
  { id: "t2", restaurantId: "r", label: "Mesa 2", archived: false },
  { id: "t3", restaurantId: "r", label: "Varanda", archived: false },
];

const SPOTS: MapSpot[] = [
  { id: "s1", restaurantId: "r", kind: "table", label: "1", tableId: "t1", x: 10, y: 10, w: 10, h: 10 },
  { id: "s2", restaurantId: "r", kind: "restroom", label: "Banheiros", x: 80, y: 0, w: 20, h: 10 },
];

const bodyOf = (run: ReturnType<typeof vi.fn>, call = 0) => {
  const args = run.mock.calls[call] as unknown[];
  expect(args[1]).toBe("/api/staff/floor");
  return args[2];
};

describe("TablesEditor", () => {
  const setup = (open: string[] = []) => {
    const run = vi.fn(async () => true);
    render(<TablesEditor tables={TABLES} openTableIds={new Set(open)} busy={null} run={run} />);
    return run;
  };

  it("cria, renomeia e muda a ordem", async () => {
    const run = setup();
    const form = screen.getByRole("form", { name: "Nova mesa" });
    await userEvent.type(within(form).getByLabelText("Nova mesa"), "Mesa 9");
    await userEvent.click(within(form).getByRole("button", { name: "Criar mesa" }));
    expect(bodyOf(run)).toEqual({ type: "save_table", label: "Mesa 9" });
    expect(within(form).getByLabelText("Nova mesa")).toHaveValue("");

    await userEvent.click(screen.getByRole("button", { name: "Renomear Varanda" }));
    const rename = screen.getByRole("form", { name: "Renomear Varanda" });
    await userEvent.clear(within(rename).getByLabelText("Nome da mesa"));
    await userEvent.type(within(rename).getByLabelText("Nome da mesa"), "Varanda 1");
    await userEvent.click(within(rename).getByRole("button", { name: "Salvar" }));
    expect(bodyOf(run, 1)).toEqual({ type: "save_table", id: "t3", label: "Varanda 1" });

    const up = screen.getByRole("button", { name: "Subir Mesa 1" });
    expect(up).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(up);
    expect(run).toHaveBeenCalledTimes(2);
    await userEvent.click(screen.getByRole("button", { name: "Descer Mesa 1" }));
    expect(bodyOf(run, 2)).toEqual({ type: "move_table", id: "t1", direction: "down" });
  });

  it("tira do salão em dois passos, mas não a mesa aberta", async () => {
    const run = setup(["t2"]);
    const inUse = screen.getByRole("button", { name: "Tirar do salão: Mesa 2" });
    expect(inUse).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(inUse);
    expect(screen.queryByRole("button", { name: /^Confirmar/ })).not.toBeInTheDocument();
    expect(screen.getByText("aberta")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Tirar do salão: Mesa 1" }));
    expect(run).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Confirmar: tirar Mesa 1 do salão" }));
    expect(bodyOf(run)).toEqual({ type: "archive_table", id: "t1" });
  });
});

/** O salão de verdade: cada mudança fica `busy` enquanto grava e volta com a ordem nova. */
const LiveTables = () => {
  const [tables, setTables] = useState(TABLES);
  const [busy, setBusy] = useState<string | null>(null);
  const run = async (key: string, _path: string, body?: unknown) => {
    setBusy(key);
    await new Promise((resolve) => setTimeout(resolve, 5));
    const applied = applyFloorChange({ tables, mapSpots: [] }, body as FloorChange, {
      restaurantId: "r",
      newId: () => "novo",
      openTableIds: new Set(),
    });
    if (applied.ok) setTables(applied.value.floor.tables);
    setBusy(null);
    return applied.ok;
  };
  return <TablesEditor tables={tables} openTableIds={new Set()} busy={busy} run={run} />;
};

describe("TablesEditor: foco do teclado", () => {
  const labels = () => screen.getAllByRole("button", { name: /^Renomear/ }).map((button) => button.getAttribute("aria-label"));

  it("subir a mesa duas vezes só com Enter mantém o foco, que passa para a outra seta na ponta", async () => {
    render(<LiveTables />);
    screen.getByRole("button", { name: "Subir Varanda" }).focus();
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(labels()).toEqual(["Renomear Mesa 1", "Renomear Varanda", "Renomear Mesa 2"]));
    await waitFor(() => expect(screen.getByRole("button", { name: "Subir Varanda" })).toHaveFocus());
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(labels()[0]).toBe("Renomear Varanda"));
    await waitFor(() => expect(screen.getByRole("button", { name: "Descer Varanda" })).toHaveFocus());
  });

  it("criar, renomear e desistir de tirar do salão não perdem o foco", async () => {
    render(<LiveTables />);
    await userEvent.type(screen.getByRole("textbox", { name: "Nova mesa" }), "Mesa 9");
    const create = screen.getByRole("button", { name: "Criar mesa" });
    await userEvent.click(create);
    expect(await screen.findByRole("button", { name: "Renomear Mesa 9" })).toBeInTheDocument();
    expect(create).toHaveFocus();

    await userEvent.click(screen.getByRole("button", { name: "Renomear Mesa 1" }));
    await waitFor(() => expect(screen.getByLabelText("Nome da mesa")).toHaveFocus());
    await userEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Renomear Mesa 1" })).toHaveFocus());

    await userEvent.click(screen.getByRole("button", { name: "Tirar do salão: Mesa 1" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Confirmar: tirar Mesa 1 do salão" })).toHaveFocus());
    await userEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Tirar do salão: Mesa 1" })).toHaveFocus());
  });
});

describe("MapEditor", () => {
  const setup = () => {
    const run = vi.fn(async () => true);
    render(<MapEditor tables={TABLES} spots={SPOTS} busy={false} run={run} />);
    return run;
  };

  it("move e redimensiona o ponto escolhido, sem passar da grade, e salva tudo de uma vez", async () => {
    const run = setup();
    expect(screen.getByRole("button", { name: "Salvar mapa" })).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(screen.getByRole("button", { name: "Salvar mapa" }));
    expect(run).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Banheiros" }));
    // Já está encostado à direita e no fundo: não sai da grade.
    await userEvent.click(screen.getByRole("button", { name: "Mover para a direita" }));
    await userEvent.click(screen.getByRole("button", { name: "Mover para o fundo" }));
    await userEvent.click(screen.getByRole("button", { name: "Mover para a esquerda" }));
    await userEvent.click(screen.getByRole("button", { name: "Mais alto" }));
    expect(screen.getByText("Há mudanças não salvas.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Salvar mapa" }));
    expect(bodyOf(run)).toEqual({
      type: "save_map",
      spots: [
        { id: "s1", kind: "table", label: "1", tableId: "t1", x: 10, y: 10, w: 10, h: 10 },
        { id: "s2", kind: "restroom", label: "Banheiros", x: 78, y: 0, w: 20, h: 12 },
      ],
    });
  });

  it("adiciona mesa ainda fora do mapa e lugares, e tira pontos", async () => {
    const run = setup();
    const select = screen.getByLabelText("Adicionar ao mapa");
    // A Mesa 1 já está no mapa: só as outras aparecem.
    expect(within(select).queryByRole("option", { name: "Mesa 1" })).not.toBeInTheDocument();
    await userEvent.selectOptions(select, "table:t3");
    await userEvent.click(screen.getByRole("button", { name: "Adicionar" }));
    expect(screen.getByRole("button", { name: "Varanda", pressed: true })).toBeInTheDocument();
    await userEvent.selectOptions(select, "cashier");
    await userEvent.click(screen.getByRole("button", { name: "Adicionar" }));
    await userEvent.click(screen.getByRole("button", { name: "Mesa 1" }));
    await userEvent.click(screen.getByRole("button", { name: "Tirar do mapa" }));
    await userEvent.click(screen.getByRole("button", { name: "Salvar mapa" }));
    const body = bodyOf(run) as { spots: { kind: string; tableId?: string; id?: string }[] };
    expect(body.spots.map((spot) => [spot.kind, spot.tableId ?? null, spot.id ?? null])).toEqual([
      ["restroom", null, "s2"],
      ["table", "t3", null],
      ["cashier", null, null],
    ]);
  });

  it("desfaz as mudanças não salvas", async () => {
    setup();
    await userEvent.click(screen.getByRole("button", { name: "Mesa 1" }));
    await userEvent.click(screen.getByRole("button", { name: "Tirar do mapa" }));
    await userEvent.click(screen.getByRole("button", { name: "Desfazer mudanças" }));
    expect(screen.getByRole("button", { name: "Mesa 1" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Salvar mapa" })).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("button", { name: "Desfazer mudanças" })).toHaveFocus();
  });

  describe("com o salão mudando no servidor durante a edição", () => {
    const editor = (tables: Table[], spots: MapSpot[], run = vi.fn(async () => true)) => (
      <MapEditor tables={tables} spots={spots} busy={false} run={run} />
    );
    const moveRestroom = async () => {
      await userEvent.click(screen.getByRole("button", { name: "Banheiros" }));
      await userEvent.click(screen.getByRole("button", { name: "Mover para a esquerda" }));
    };
    const PENDING = "Há mudanças não salvas.";
    const OTHER = /O mapa salvo mudou enquanto você editava/;

    it("mover e desmover não guarda um rascunho: o mapa que outra pessoa salva aparece", async () => {
      const { rerender } = render(editor(TABLES, SPOTS));
      await moveRestroom();
      await userEvent.click(screen.getByRole("button", { name: "Mover para a direita" }));
      expect(screen.queryByText(PENDING)).not.toBeInTheDocument();
      rerender(editor(TABLES, [SPOTS[0]]));
      expect(screen.queryByText(PENDING)).not.toBeInTheDocument();
      expect(screen.queryByText(OTHER)).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Banheiros" })).not.toBeInTheDocument();
    });

    it("uma mesa nova ou com outro nome não apaga o rascunho", async () => {
      const { rerender } = render(editor(TABLES, SPOTS));
      await moveRestroom();
      const renamed = [{ ...TABLES[0], label: "Mesa 10" }, ...TABLES.slice(1), { ...TABLES[1], id: "t4", label: "Mesa 4" }];
      rerender(editor(renamed, [{ ...SPOTS[0], label: "10" }, SPOTS[1]]));
      expect(screen.getByText(PENDING)).toBeInTheDocument();
      expect(screen.queryByText(OTHER)).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Mesa 10" })).toBeInTheDocument();
      expect(screen.getByRole("option", { name: "Mesa 4" })).toBeInTheDocument();
    });

    it("a mesa tirada do salão sai do rascunho, e o resto fica", async () => {
      const run = vi.fn(async () => true);
      const { rerender } = render(editor(TABLES, SPOTS, run));
      await moveRestroom();
      rerender(editor(TABLES.slice(1), [SPOTS[1]], run));
      expect(screen.queryByText(OTHER)).not.toBeInTheDocument();
      await userEvent.click(screen.getByRole("button", { name: "Salvar mapa" }));
      expect(bodyOf(run)).toEqual({
        type: "save_map",
        spots: [{ id: "s2", kind: "restroom", label: "Banheiros", x: 78, y: 0, w: 20, h: 10 }],
      });
    });

    it("avisa quando outra pessoa salvou o mapa; desfazer mostra o novo", async () => {
      const { rerender } = render(editor(TABLES, SPOTS));
      await moveRestroom();
      rerender(editor(TABLES, [{ ...SPOTS[0], x: 50 }]));
      expect(screen.getByText(PENDING)).toBeInTheDocument();
      expect(screen.getByText(OTHER)).toHaveAttribute("role", "status");
      await userEvent.click(screen.getByRole("button", { name: "Desfazer mudanças" }));
      expect(screen.queryByText(OTHER)).not.toBeInTheDocument();
      expect(screen.queryByText(PENDING)).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Banheiros" })).not.toBeInTheDocument();
    });

    it("sem mudanças pendentes, segue o que está salvo, e também depois de salvar", async () => {
      const added = [...SPOTS, { ...SPOTS[1], id: "s3", kind: "bar" as const, label: "Bar" }];
      const run = vi.fn(async () => {
        rerender(editor(TABLES, [SPOTS[0]], run));
        return true;
      });
      const { rerender } = render(editor(TABLES, SPOTS, run));
      rerender(editor(TABLES, added, run));
      expect(screen.getByRole("button", { name: "Bar" })).toBeInTheDocument();
      await moveRestroom();
      await userEvent.click(screen.getByRole("button", { name: "Salvar mapa" }));
      expect(screen.queryByText(PENDING)).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Banheiros" })).not.toBeInTheDocument();
    });

    it("se não salvou, o rascunho fica", async () => {
      render(editor(TABLES, SPOTS, vi.fn(async () => false)));
      await moveRestroom();
      await userEvent.click(screen.getByRole("button", { name: "Salvar mapa" }));
      expect(screen.getByText(PENDING)).toBeInTheDocument();
    });
  });
});
