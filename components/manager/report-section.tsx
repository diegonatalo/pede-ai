"use client";

import { useId, useMemo, useState } from "react";
import { KitchenBottlenecks } from "@/components/manager/kitchen-bottlenecks";
import { ReportPanel } from "@/components/manager/report-panel";
import { BUTTON, INPUT, LABEL } from "@/components/ui/styles";
import { useKitchenStats } from "@/hooks/use-kitchen-stats";
import { periodQuery, useManagerReport } from "@/hooks/use-manager-report";
import { useApi } from "@/hooks/use-restaurant";
import { useToday } from "@/hooks/use-today";
import { cn } from "@/lib/cn";
import { itemsCsv, tabsCsv } from "@/lib/csv";
import { sortRows, type ItemRow, type SheetKind, type TabRow } from "@/lib/report-rows";
import { parseLocalDate, PERIOD_LABEL, periodRange, toDateInput, type PeriodPreset } from "@/lib/periods";

const PRESETS: PeriodPreset[] = ["today", "yesterday", "last7", "month", "custom"];

/** Baixa um texto como arquivo (o CSV é montado no aparelho, no fuso de quem baixa). */
const download = (name: string, content: string) => {
  const url = URL.createObjectURL(new Blob([content], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
};

const SHEETS: { kind: SheetKind; file: string; label: string }[] = [
  { kind: "items", file: "itens", label: "Baixar itens (CSV)" },
  { kind: "tabs", file: "comandas", label: "Baixar comandas (CSV)" },
];

/** Números do gerente: escolher o período, ver o resumo e baixar as planilhas. */
export const ReportSection = ({ lastSeq }: { lastSeq: number }) => {
  const sheetsTitleId = useId();
  const apiRequest = useApi();
  const today = useToday();
  const [preset, setPreset] = useState<PeriodPreset>("today");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");

  // O período depende da data do aparelho: só existe depois da hidratação.
  const range = useMemo(() => {
    // `today` é "AAAA-MM-DD" local; lido como data local, não UTC.
    const now = today ? parseLocalDate(today) : null;
    if (!now) return null;
    return periodRange(preset, now, { from: from || today, to: to || today });
  }, [today, preset, from, to]);
  const { data, message } = useManagerReport(range, lastSeq);
  const kitchen = useKitchenStats(lastSeq);
  const [preparing, setPreparing] = useState<SheetKind | null>(null);
  const [sheetNotice, setSheetNotice] = useState("");
  const [sheetError, setSheetError] = useState("");

  const fileName = (kind: string) => {
    const start = range ? toDateInput(new Date(range.since)) : today;
    const end = range ? toDateInput(new Date(Date.parse(range.until) - 1)) : start;
    return `pede-ai-${kind}-${start === end ? start : `${start}-a-${end}`}.csv`;
  };

  /** Quantas linhas a planilha teria, pelos números da tela (0 = nada para baixar). */
  const amount = (kind: SheetKind) => {
    if (!data) return 0;
    const { itemsSold, canceledItems, openTables, closedTables } = data.report;
    return kind === "items" ? itemsSold + canceledItems : openTables + closedTables;
  };

  /** As linhas vêm só agora: num período longo são muitas, e a tela não precisa delas. */
  const downloadSheet = async ({ kind, file }: (typeof SHEETS)[number]) => {
    if (preparing || !range || amount(kind) === 0) return;
    const name = fileName(file);
    setPreparing(kind);
    setSheetNotice("");
    setSheetError("");
    const response = await apiRequest<{ rows: ItemRow[] | TabRow[] }>(
      `/api/staff/report/sheet?role=manager&kind=${kind}&${periodQuery(range)}`,
    );
    setPreparing(null);
    if (!response.ok) return setSheetError(response.message);
    const { rows } = response.data;
    if (rows.length === 0) return setSheetNotice("Nada para baixar neste período.");
    download(name, kind === "items" ? itemsCsv(sortRows(rows as ItemRow[])) : tabsCsv(sortRows(rows as TabRow[])));
    setSheetNotice("Planilha baixada.");
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <div role="group" aria-label="Período" className="flex flex-wrap gap-2">
          {PRESETS.map((entry) => (
            <button
              key={entry}
              type="button"
              aria-pressed={preset === entry}
              className={preset === entry ? BUTTON.smallPrimary : BUTTON.small}
              onClick={() => {
                setPreset(entry);
                setSheetNotice("");
                setSheetError("");
              }}
            >
              {PERIOD_LABEL[entry]}
            </button>
          ))}
        </div>
        {preset === "custom" && today && (
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1">
              <span className={LABEL}>De</span>
              <input
                type="date"
                className={cn(INPUT, "w-auto")}
                value={from || today}
                max={today}
                onChange={(event) => setFrom(event.target.value)}
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className={LABEL}>Até</span>
              <input
                type="date"
                className={cn(INPUT, "w-auto")}
                value={to || today}
                max={today}
                onChange={(event) => setTo(event.target.value)}
              />
            </label>
          </div>
        )}
        {preset === "custom" && today && !range && (
          <p className="text-sm font-medium text-danger" role="alert">
            Escolha um período válido: a data inicial antes da final, em até um ano.
          </p>
        )}
      </div>

      {!range ? null : data ? (
        <>
          <ReportPanel report={data.report} periodLabel={range.label} />
          <section aria-labelledby={sheetsTitleId} className="flex flex-col gap-3">
            <h2 id={sheetsTitleId} className="text-lg font-bold">
              Planilhas
            </h2>
            <p className="text-sm text-muted">
              Para abrir no Excel ou no Google Planilhas. Uma linha por item pedido, ou uma por comanda com taxa, couvert e
              total.
            </p>
            <div className="flex flex-wrap gap-2">
              {SHEETS.map((sheet) => (
                <button
                  key={sheet.kind}
                  type="button"
                  className={BUTTON.secondary}
                  aria-disabled={preparing !== null || amount(sheet.kind) === 0}
                  onClick={() => void downloadSheet(sheet)}
                >
                  {preparing === sheet.kind ? "Preparando…" : sheet.label}
                </button>
              ))}
            </div>
            {/* as regiões existem antes do aviso, para o leitor de tela anunciá-lo */}
            <p role="status" className="text-sm font-medium text-success empty:hidden">
              {sheetNotice}
            </p>
            <p role="alert" className="text-sm font-medium text-danger empty:hidden">
              {sheetError}
            </p>
          </section>
        </>
      ) : (
        <p className="text-muted" role="status">
          {message || "Carregando os números…"}
        </p>
      )}

      {/* Não depende do período escolhido: sempre a janela recente dos tempos de preparo. */}
      {kitchen.data && <KitchenBottlenecks stats={kitchen.data.stats} windowDays={kitchen.data.windowDays} />}
      {/* Região de aviso sempre no DOM, para o leitor de tela anunciar o erro quando ele aparece. */}
      <p className="text-sm font-medium text-danger empty:hidden" role="alert">
        {!kitchen.data && kitchen.message ? `Não deu para carregar os gargalos da cozinha: ${kitchen.message}` : ""}
      </p>
    </div>
  );
};
