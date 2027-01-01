import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useCustomerView } from "@/hooks/use-customer-view";
import { MENU_CATEGORIES, MENU_ITEMS } from "@/lib/seed-data";

afterEach(() => {
  vi.restoreAllMocks();
});

it("lê o cardápio uma vez e, enquanto ele não muda, atualiza só a mesa", async () => {
  const menu = { categories: MENU_CATEGORIES, items: MENU_ITEMS };
  const soldOut = { ...menu, items: menu.items.map((item) => ({ ...item, available: false })) };
  const answers = [
    { state: "ready", lastSeq: 5, menu },
    { state: "ready", lastSeq: 8 },
    { state: "ready", lastSeq: 9, menu: soldOut },
  ];
  const spy = vi.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json(answers.shift()));
  const { result } = renderHook(() => useCustomerView());
  const data = () => (result.current.state.status === "ready" ? result.current.state.data : null);
  await waitFor(() => expect(data()?.menu).toEqual(menu));

  await act(() => result.current.refresh());
  expect(data()?.view.lastSeq).toBe(8);
  expect(data()?.menu).toEqual(menu);
  await act(() => result.current.refresh());
  expect(data()?.menu).toEqual(soldOut);
  expect(spy.mock.calls.map(([url]) => url)).toEqual(["/api/customer", "/api/customer?menuAfter=5", "/api/customer?menuAfter=8"]);
});
