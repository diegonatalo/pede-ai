import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { WaiterApp } from "@/components/waiter/waiter-app";
import { MENU_CATEGORIES, MENU_ITEMS, RESTAURANT, TABLES } from "@/lib/seed-data";
import type { OrderItem } from "@/types/domain";

// O que a consulta periódica trouxe por último; cada teste muda e desenha de novo.
const server = vi.hoisted(() => ({ data: {} as object }));
vi.mock("@/hooks/use-staff-overview", () => ({
  useStaffOverview: () => ({ state: { status: "ready", data: server.data }, refresh: vi.fn(), staleSince: null }),
}));

const AT = "2026-12-31T20:00:00.000Z";
const vibrate = vi.fn();

const item = (id: string, status: OrderItem["status"]): OrderItem => ({
  id,
  orderId: "o1",
  menuItemId: id,
  nameSnapshot: `Item ${id}`,
  unitPriceCents: 1000,
  quantity: 1,
  station: "kitchen",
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
  me: { name: "Bruno", role: "waiter", staffId: "w1" },
  prepStats: null,
});

beforeEach(() => {
  vibrate.mockClear();
  Object.defineProperty(navigator, "vibrate", { value: vibrate, configurable: true });
  // o cabeçalho pergunta se o servidor tem avisos no celular
  vi.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json({ publicKey: null }));
  // a barra de abas mede a própria altura; o jsdom não tem o observador
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("o item devolvido ao balcão não toca de novo; o que ficou pronto, sim", () => {
  server.data = overviewWith([item("a", "picked_up"), item("b", "preparing")]);
  const { rerender } = render(<WaiterApp />);
  server.data = overviewWith([item("a", "ready"), item("b", "preparing")]);
  rerender(<WaiterApp />);
  expect(vibrate).not.toHaveBeenCalled();
  expect(screen.queryByText(/^Pronto para retirar:/)).not.toBeInTheDocument();

  server.data = overviewWith([item("a", "ready"), item("b", "ready")]);
  rerender(<WaiterApp />);
  expect(vibrate).toHaveBeenCalledOnce();
  expect(screen.getByText(`Pronto para retirar: Item b, ${TABLES[0].label}`)).toBeInTheDocument();
});
