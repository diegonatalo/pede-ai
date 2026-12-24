import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { QueueBoard } from "@/components/kitchen/queue-board";
import { TABLES } from "@/lib/seed-data";
import type { PrepStats } from "@/lib/prep-stats";
import type { KitchenQueue } from "@/lib/selectors";
import type { ItemStatus, OrderItem } from "@/types/domain";

const ticket = (id: string, name: string, status: ItemStatus, note?: string) => ({
  table: TABLES[2],
  tabName: "Ana",
  item: {
    id,
    orderId: "o1",
    menuItemId: id,
    nameSnapshot: name,
    unitPriceCents: 1000,
    quantity: 2,
    note,
    station: "bar",
    status,
    shares: [{ tabId: "ana", parts: 1 }],
    updatedAt: "2026-11-18T20:00:00.000Z",
    timeline: {},
  } satisfies OrderItem,
});

const queue: KitchenQueue = {
  sent: [ticket("i1", "Caipirinha", "sent", "pouco açúcar")],
  preparing: [ticket("i2", "Aperol spritz", "preparing")],
  ready: [ticket("i3", "Chope", "ready")],
};

describe("QueueBoard", () => {
  it("mostra as três colunas com quantidade, mesa e observação", () => {
    render(<QueueBoard queue={queue} showStation busy={null} run={vi.fn()} />);
    const novos = screen.getByRole("region", { name: /Novos/ });
    expect(within(novos).getByRole("heading", { name: "2× Caipirinha" })).toBeInTheDocument();
    expect(within(novos).getByText("pouco açúcar")).toBeInTheDocument();
    expect(within(novos).getByText(/Mesa 3 · Ana/)).toHaveTextContent("Bar");
  });

  it("avança e desfaz cada etapa", async () => {
    const run = vi.fn();
    render(<QueueBoard queue={queue} showStation={false} busy={null} run={run} />);
    await userEvent.click(screen.getByRole("button", { name: "Começar Caipirinha da Mesa 3" }));
    expect(run).toHaveBeenLastCalledWith("i1", "/api/staff/items/i1/status", { to: "preparing" });
    await userEvent.click(screen.getByRole("button", { name: "Aperol spritz da Mesa 3 está pronto" }));
    expect(run).toHaveBeenLastCalledWith("i2", "/api/staff/items/i2/status", { to: "ready" });
    await userEvent.click(screen.getByRole("button", { name: "Voltar para a fila: Aperol spritz da Mesa 3" }));
    expect(run).toHaveBeenLastCalledWith("i2", "/api/staff/items/i2/status", { to: "sent" });
    await userEvent.click(screen.getByRole("button", { name: "Não estava pronto: Chope da Mesa 3" }));
    expect(run).toHaveBeenLastCalledWith("i3", "/api/staff/items/i3/status", { to: "preparing" });
  });

  it("recusa o que acabou e oferece tirar do cardápio", async () => {
    const run = vi.fn(async () => true);
    render(<QueueBoard queue={queue} showStation={false} busy={null} run={run} onMenu={new Set(["i1"])} />);
    await userEvent.click(screen.getByRole("button", { name: "Acabou Caipirinha: recusar o pedido da Mesa 3" }));
    expect(run).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Recusar e tirar do cardápio" }));
    expect(run.mock.calls).toEqual([
      ["i1", "/api/staff/items/i1/status", { to: "canceled", reason: "out_of_stock" }],
      ["i1", "/api/staff/menu/i1/availability", { available: false }],
    ]);
    expect(await screen.findByText("Caipirinha recusado e fora do cardápio. O garçom vai avisar a mesa.")).toBeInTheDocument();
  });

  it("não mexe no cardápio se a recusa falhou, nem oferece quando o item já saiu dele", async () => {
    const run = vi.fn(async () => false);
    const { rerender } = render(<QueueBoard queue={queue} showStation={false} busy={null} run={run} onMenu={new Set(["i1"])} />);
    await userEvent.click(screen.getByRole("button", { name: /^Acabou Caipirinha/ }));
    await userEvent.click(screen.getByRole("button", { name: "Recusar e tirar do cardápio" }));
    expect(run).toHaveBeenCalledOnce();
    expect(screen.queryByText(/recusado/)).not.toBeInTheDocument();
    rerender(<QueueBoard queue={queue} showStation={false} busy={null} run={run} onMenu={new Set()} />);
    expect(screen.getByRole("button", { name: "Recusar" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /cardápio/ })).not.toBeInTheDocument();
  });

  it("avisa por 5 minutos o que cancelaram no meio do preparo", () => {
    const canceled = (id: string, name: string, minutesAgo: number) => {
      const entry = ticket(id, name, "canceled");
      const at = new Date(Date.now() - minutesAgo * 60_000).toISOString();
      return {
        ...entry,
        item: { ...entry.item, timeline: { canceled: at }, cancellation: { by: "manager" as const, from: "preparing" as const, reason: "changed_mind" as const } },
      };
    };
    const props = { queue, showStation: false, busy: null, run: vi.fn() };
    const { rerender } = render(<QueueBoard {...props} canceled={[canceled("x", "Risoto", 1), canceled("y", "Nhoque", 6)]} />);
    const notice = screen.getByRole("region", { name: "Cancelados: pode parar" });
    expect(notice).toHaveTextContent("2× Risoto · Mesa 3 · Ana · Cliente desistiu");
    expect(notice).not.toHaveTextContent("Nhoque");
    rerender(<QueueBoard {...props} canceled={[canceled("y", "Nhoque", 6)]} />);
    expect(screen.queryByRole("region", { name: "Cancelados: pode parar" })).not.toBeInTheDocument();
  });

  it("conta a espera desde a entrada na fila, mesmo com o item dividido depois", () => {
    const split = ticket("i6", "Spritz", "sent");
    split.item.timeline = { sent: new Date(Date.now() - 20 * 60_000).toISOString() };
    split.item.updatedAt = new Date().toISOString();
    render(<QueueBoard queue={{ sent: [split], preparing: [], ready: [] }} showStation busy={null} run={vi.fn()} />);
    expect(screen.getByText("20 min")).toBeInTheDocument();
  });

  it("marca como atrasado o item em preparo há mais que o p90 dele", () => {
    const stats: PrepStats = {
      overall: { count: 20, p50: 3, p90: 6 },
      items: [],
      stations: [{ station: "bar", count: 20, p50: 3, p90: 6 }],
      hours: [],
    };
    const startedAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
    const late = ticket("i4", "Negroni", "preparing");
    late.item.timeline = { preparing: startedAgo(30) };
    const onTime = ticket("i5", "Mojito", "preparing");
    onTime.item.timeline = { preparing: startedAgo(1) };
    render(
      <QueueBoard
        queue={{ sent: [], preparing: [late, onTime], ready: [] }}
        showStation={false}
        busy={null}
        run={vi.fn()}
        prepStats={stats}
      />,
    );
    const lateCard = screen.getByRole("heading", { name: "2× Negroni" }).closest("li") as HTMLElement;
    expect(within(lateCard).getByText("Atrasado")).toBeInTheDocument();
    expect(within(lateCard).getByText(/Passou de 6 min/)).toBeInTheDocument();
    const onTimeCard = screen.getByRole("heading", { name: "2× Mojito" }).closest("li") as HTMLElement;
    expect(within(onTimeCard).queryByText("Atrasado")).not.toBeInTheDocument();
  });

  it("sem dados do restaurante, não marca atraso", () => {
    const late = ticket("i4", "Negroni", "preparing");
    late.item.timeline = { preparing: new Date(Date.now() - 60 * 60_000).toISOString() };
    render(
      <QueueBoard
        queue={{ sent: [], preparing: [late], ready: [] }}
        showStation={false}
        busy={null}
        run={vi.fn()}
        prepStats={{ overall: null, items: [], stations: [], hours: [] }}
      />,
    );
    expect(screen.queryByText("Atrasado")).not.toBeInTheDocument();
  });

  it("avisa as colunas vazias", () => {
    render(<QueueBoard queue={{ sent: [], preparing: [], ready: [] }} showStation={false} busy={null} run={vi.fn()} />);
    expect(screen.getByText("Nenhum pedido novo.")).toBeInTheDocument();
    expect(screen.getByText("Nada no fogo.")).toBeInTheDocument();
    expect(screen.getByText("Nada esperando o garçom.")).toBeInTheDocument();
  });
});
