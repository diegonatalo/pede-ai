import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useManagerReport } from "@/hooks/use-manager-report";

const DAY = 86_400_000;
const range = (startDaysAgo: number, endDaysAgo: number) => ({
  since: new Date(Date.now() - startDaysAgo * DAY).toISOString(),
  until: new Date(Date.now() - endDaysAgo * DAY).toISOString(),
  label: "Período",
});

/** Responde com quantas mesas abertas houver no momento da chamada. */
const mockReport = (openTables: () => number) =>
  vi.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json({ report: { openTables: openTables() } }));

const setup = (initial: ReturnType<typeof range>) =>
  renderHook(({ period, seq }) => useManagerReport(period, seq), { initialProps: { period: initial, seq: 1 } });

afterEach(() => {
  vi.restoreAllMocks();
});

describe("useManagerReport", () => {
  it("período encerrado não é relido a cada pedido novo", async () => {
    const spy = mockReport(() => 0);
    const [yesterday, week] = [range(2, 1), range(9, 1)];
    const { result, rerender } = setup(yesterday);
    await waitFor(() => expect(result.current.data).not.toBeNull());
    for (const seq of [2, 3, 4]) rerender({ period: yesterday, seq });
    expect(spy).toHaveBeenCalledOnce();
    // trocar de período busca, e voltar também
    rerender({ period: week, seq: 4 });
    expect(result.current.data).toBeNull();
    await waitFor(() => expect(result.current.data).not.toBeNull());
    rerender({ period: yesterday, seq: 4 });
    await waitFor(() => expect(result.current.data).not.toBeNull());
    expect(spy).toHaveBeenCalledTimes(3);
  });

  it("o período de hoje, ou com mesa ainda aberta, acompanha os pedidos", async () => {
    let open = 1;
    const spy = mockReport(() => open);
    const today = range(0.5, -0.5);
    const { result, rerender } = setup(today);
    await waitFor(() => expect(result.current.data).not.toBeNull());
    rerender({ period: today, seq: 2 });
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(2));

    const yesterday = range(2, 1);
    rerender({ period: yesterday, seq: 2 });
    await waitFor(() => expect(result.current.data).not.toBeNull());
    open = 0;
    rerender({ period: yesterday, seq: 3 });
    await waitFor(() => expect(result.current.data?.report.openTables).toBe(0));
    expect(spy).toHaveBeenCalledTimes(4);
    rerender({ period: yesterday, seq: 4 });
    expect(spy).toHaveBeenCalledTimes(4);
  });
});
