import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ReportSection } from "@/components/manager/report-section";
import { computeDayReport } from "@/lib/metrics";
import type { ItemRow } from "@/lib/report-rows";

const EMPTY = computeDayReport([], { serviceFeePercent: 10, couvertCents: 0 });
const row = (item: string, orderedAt: string): ItemRow => ({
  orderedAt,
  table: "Mesa 1",
  tab: "Ana",
  item,
  station: "Bar",
  quantity: 1,
  unitPriceCents: 1300,
  totalCents: 1300,
  status: "Entregue",
  cancelReason: "",
});

const mockApi = (report: Partial<typeof EMPTY>, sheet: () => Response) =>
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input);
    if (url.startsWith("/api/staff/report/sheet")) return sheet();
    if (url.startsWith("/api/staff/report")) return Response.json({ report: { ...EMPTY, ...report } });
    return Response.json({ error: "unknown", message: "fora do teste" }, { status: 500 });
  });
const sheetCalls = (spy: ReturnType<typeof mockApi>) => spy.mock.calls.map(([url]) => String(url)).filter((url) => url.includes("/sheet"));

const files: Blob[] = [];
beforeEach(() => {
  files.length = 0;
  Object.assign(URL, { createObjectURL: (blob: Blob) => (files.push(blob), "blob:planilha"), revokeObjectURL: () => {} });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("ReportSection: planilhas", () => {
  it("busca as linhas só ao baixar, e põe em ordem de horário", async () => {
    const rows = [row("Segundo", "2026-11-20T22:05:00.000Z"), row("Primeiro", "2026-11-20T22:01:00.000Z")];
    const spy = mockApi({ itemsSold: 2, closedTables: 1 }, () => Response.json({ rows }));
    render(<ReportSection lastSeq={1} />);
    const button = await screen.findByRole("button", { name: "Baixar itens (CSV)" });
    expect(sheetCalls(spy)).toEqual([]);
    await userEvent.click(button);
    expect(await screen.findByText("Planilha baixada.")).toHaveAttribute("role", "status");
    expect(sheetCalls(spy)).toEqual([expect.stringMatching(/role=manager&kind=items&since=.+&until=.+/)]);
    expect(button).toHaveFocus();
    const text = await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.readAsText(files[0]);
    });
    expect(text.indexOf("Primeiro")).toBeGreaterThan(0);
    expect(text.indexOf("Primeiro")).toBeLessThan(text.indexOf("Segundo"));
  });

  it("sem nada no período, não baixa", async () => {
    const spy = mockApi({}, () => Response.json({ rows: [] }));
    render(<ReportSection lastSeq={1} />);
    const button = await screen.findByRole("button", { name: "Baixar comandas (CSV)" });
    expect(button).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(button);
    expect(sheetCalls(spy)).toEqual([]);
  });

  it("download cortado no meio vira aviso, não planilha pela metade", async () => {
    mockApi({ itemsSold: 2, closedTables: 1 }, () => new Response('{"rows":[{'));
    render(<ReportSection lastSeq={1} />);
    await userEvent.click(await screen.findByRole("button", { name: "Baixar comandas (CSV)" }));
    expect(await screen.findByText(/^Sem conexão/)).toHaveAttribute("role", "alert");
    expect(files).toEqual([]);
  });
});
