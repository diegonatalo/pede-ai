import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { KitchenBottlenecks } from "@/components/manager/kitchen-bottlenecks";
import { EMPTY_PREP_STATS, type PrepStats } from "@/lib/prep-stats";

const STATS: PrepStats = {
  overall: { count: 30, p50: 9, p90: 21 },
  items: [
    { menuItemId: "lasanha", name: "Lasanha", station: "kitchen", count: 12, p50: 14, p90: 26.25 },
    { menuItemId: "chope", name: "Chope", station: "bar", count: 15, p50: 1, p90: 2 },
    { menuItemId: "raro", name: "Prato raro", station: "kitchen", count: 2, p50: 40, p90: 60 },
  ],
  stations: [
    { station: "bar", count: 15, p50: 1, p90: 2 },
    { station: "kitchen", count: 15, p50: 13, p90: 25 },
  ],
  hours: [
    { hour: 19, count: 3, p50: 30, p90: 40 },
    { hour: 20, count: 27, p50: 8, p90: 20 },
  ],
};

describe("KitchenBottlenecks", () => {
  it("lista os mais demorados com mediana, p90 e quantos preparos", () => {
    render(<KitchenBottlenecks stats={STATS} windowDays={30} />);
    expect(screen.getByRole("heading", { name: "Gargalos da cozinha" })).toBeInTheDocument();
    const items = screen.getByRole("region", { name: "Itens mais demorados" });
    const rows = within(items).getAllByRole("row").slice(1);
    expect(rows.map((row) => within(row).getByRole("rowheader").textContent)).toEqual(["Lasanha", "Chope"]);
    expect(rows[0]).toHaveTextContent("14 min");
    expect(rows[0]).toHaveTextContent("26,3 min");
    expect(rows[0]).toHaveTextContent("12 preparos");
    // Com menos de 5 preparos, o prato raro e as 19h ficam de fora.
    expect(screen.queryByText("Prato raro")).not.toBeInTheDocument();
    const stations = screen.getByRole("region", { name: "Estações" });
    expect(within(stations).getAllByRole("rowheader").map((cell) => cell.textContent)).toEqual(["Cozinha", "Bar"]);
    const hours = screen.getByRole("region", { name: "Horários mais demorados" });
    expect(within(hours).getAllByRole("rowheader").map((cell) => cell.textContent)).toEqual(["20h–21h"]);
  });

  it("sem dados suficientes, explica quando os tempos aparecem", () => {
    render(<KitchenBottlenecks stats={EMPTY_PREP_STATS} windowDays={30} />);
    expect(screen.getByText(/Ainda sem dados suficientes/)).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });
});
