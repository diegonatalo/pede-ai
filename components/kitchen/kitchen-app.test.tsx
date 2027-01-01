import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { KitchenApp } from "@/components/kitchen/kitchen-app";
import { MENU_CATEGORIES, MENU_ITEMS, RESTAURANT, TABLES } from "@/lib/seed-data";
import type { OrderItem } from "@/types/domain";

// O que a consulta periódica trouxe por último; cada teste muda e desenha de novo.
const server = vi.hoisted(() => ({ data: {} as object }));
vi.mock("@/hooks/use-staff-overview", () => ({
  useStaffOverview: () => ({ state: { status: "ready", data: server.data }, refresh: vi.fn(), staleSince: null }),
}));

const AT = "2026-12-31T20:00:00.000Z";
const vibrate = vi.fn();

const item = (id: string, station: OrderItem["station"], status: OrderItem["status"] = "sent"): OrderItem => ({
  id,
  orderId: "o1",
  menuItemId: id,
  nameSnapshot: `Item ${id}`,
  unitPriceCents: 1000,
  quantity: 1,
  station,
  status,
  shares: [{ tabId: "ana", parts: 1 }],
  updatedAt: AT,
  timeline: { [status]: AT },
});

const overviewWith = (items: OrderItem[]) => ({
  tables: TABLES,
  mapSpots: [],
  sessions: [
    {
      session: { id: "s1", restaurantId: RESTAURANT.id, tableId: TABLES[0].id, status: "open", openedAt: AT },
      table: TABLES[0],
      tabs: [{ id: "ana", sessionId: "s1", customerName: "Ana", peopleCount: 1, status: "open", approved: true, createdAt: AT }],
      orders: [{ id: "o1", sessionId: "s1", tabId: "ana", createdAt: AT }],
      items,
      calls: [],
    },
  ],
  menu: { categories: MENU_CATEGORIES, items: MENU_ITEMS },
  restaurant: RESTAURANT,
  joinCodes: {},
  lastSeq: 1,
  me: { name: "Chef", role: "kitchen", staffId: "k1" },
  prepStats: null,
});

beforeEach(() => {
  vibrate.mockClear();
  Object.defineProperty(navigator, "vibrate", { value: vibrate, configurable: true });
  // a barra de abas mede a própria altura; o jsdom não tem o observador
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

it("avisa o pedido novo mesmo quando outro sai da fila na mesma atualização", () => {
  server.data = overviewWith([item("a", "kitchen")]);
  const { rerender } = render(<KitchenApp />);
  server.data = overviewWith([item("a", "kitchen", "preparing"), item("b", "kitchen")]);
  rerender(<KitchenApp />);
  expect(vibrate).toHaveBeenCalledOnce();
  expect(screen.getByText(`Novo pedido: 1× Item b, ${TABLES[0].label}`)).toBeInTheDocument();
});

it("trocar de estação não avisa: o que aparece já estava na fila", async () => {
  server.data = overviewWith([item("a", "kitchen"), item("b", "bar")]);
  render(<KitchenApp />);
  await userEvent.click(screen.getByRole("button", { name: "Bar" }));
  await userEvent.click(screen.getByRole("button", { name: "Tudo" }));
  expect(vibrate).not.toHaveBeenCalled();
  expect(screen.queryByText(/^Novo pedido/)).not.toBeInTheDocument();
});
