import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { ManagerApp } from "@/components/manager/manager-app";
import { MAP_SPOTS, MENU_CATEGORIES, MENU_ITEMS, RESTAURANT, TABLES } from "@/lib/seed-data";

const overview = {
  tables: TABLES,
  mapSpots: MAP_SPOTS,
  sessions: [],
  menu: { categories: MENU_CATEGORIES, items: MENU_ITEMS },
  restaurant: RESTAURANT,
  joinCodes: {},
  lastSeq: 1,
  me: { name: "Dona", role: "manager", staffId: "m1" },
  prepStats: null,
};

// O que a consulta periódica trouxe por último; cada teste muda e desenha de novo.
const server = vi.hoisted(() => ({ data: {} as object }));
vi.mock("@/hooks/use-staff-overview", () => ({
  useStaffOverview: () => ({ state: { status: "ready", data: server.data }, refresh: vi.fn(), staleSince: null }),
}));

beforeEach(() => {
  server.data = overview;
  vi.stubGlobal("scrollTo", vi.fn());
  // a barra de abas mede a própria altura; o jsdom não tem o observador
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});

it("uma mudança no servidor não apaga o que o gerente está mexendo nos ajustes", async () => {
  const { rerender } = render(<ManagerApp />);
  await userEvent.click(screen.getByRole("button", { name: "Ajustes" }));
  const name = screen.getByLabelText("Nome do restaurante");
  await userEvent.clear(name);
  await userEvent.type(name, "Cantina Nova");
  await userEvent.click(screen.getByRole("button", { name: "Banheiros" }));
  await userEvent.click(screen.getByRole("button", { name: "Mover para a esquerda" }));
  expect(screen.getByText("Há mudanças não salvas.")).toBeInTheDocument();

  // outra pessoa mudou a taxa e criou uma mesa
  server.data = {
    ...overview,
    restaurant: { ...RESTAURANT, serviceFeePercent: 13 },
    tables: [...TABLES, { id: "nova", restaurantId: RESTAURANT.id, label: "Mesa nova", archived: false }],
  };
  rerender(<ManagerApp />);
  expect(screen.getByLabelText("Nome do restaurante")).toHaveValue("Cantina Nova");
  expect(screen.getByLabelText("Taxa de serviço (%)")).toHaveValue("13");
  expect(screen.getByText("Há mudanças não salvas.")).toBeInTheDocument();
});
