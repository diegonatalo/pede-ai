import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useStaffOrder } from "@/hooks/use-staff-order";

afterEach(() => {
  vi.restoreAllMocks();
});

it("o que entra no rascunho durante o envio continua nele", async () => {
  let answer: (response: Response) => void = () => {};
  const spy = vi.spyOn(globalThis, "fetch").mockReturnValue(new Promise((resolve) => (answer = resolve)));
  const refresh = async () => {};
  const { result } = renderHook(() => useStaffOrder("waiter", refresh));
  act(() => result.current.change("ana", { type: "add", menuItemId: "chope" }));

  let sent = Promise.resolve();
  act(() => {
    sent = result.current.send({ id: "ana" }, "Ana (Mesa 1)");
  });
  act(() => result.current.change("ana", { type: "add", menuItemId: "pudim" }));
  await act(async () => {
    answer(Response.json({}));
    await sent;
  });

  const body = JSON.parse(String(spy.mock.calls[0][1]?.body)) as { lines: unknown };
  expect(body.lines).toEqual([{ menuItemId: "chope", quantity: 1 }]);
  expect(result.current.draftOf("ana")).toEqual([{ menuItemId: "pudim", quantity: 1, note: "" }]);
  expect(result.current.notice).toBe("Pedido de Ana (Mesa 1) enviado para o preparo.");
});
