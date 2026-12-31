"use client";

import { useEffect, useRef, useState } from "react";
import { useApi } from "@/hooks/use-restaurant";
import type { DayReport } from "@/lib/metrics";
import type { PeriodRange } from "@/lib/periods";

export type ReportData = { report: DayReport };

/** O período como a API o recebe na URL. */
export const periodQuery = ({ since, until }: Pick<PeriodRange, "since" | "until">) =>
  `since=${encodeURIComponent(since)}&until=${encodeURIComponent(until)}`;

/**
 * Números do período para o gerente. Relê quando o período muda e quando `lastSeq` muda
 * (o polling da tela já avisa de pedidos novos). Período que já acabou, sem mesa aberta, não muda
 * mais: fica o que foi lido. Sem período, não busca.
 */
export const useManagerReport = (range: PeriodRange | null, lastSeq: number) => {
  const apiRequest = useApi();
  const [data, setData] = useState<{ key: string; value: ReportData } | null>(null);
  const [message, setMessage] = useState("");
  /** Período na tela que não muda mais. */
  const settled = useRef("");
  const key = range ? `${range.since}|${range.until}` : "";

  useEffect(() => {
    if (!range || settled.current === key) return;
    let active = true;
    void apiRequest<ReportData>(`/api/staff/report?role=manager&${periodQuery(range)}`).then((response) => {
      if (!active) return;
      if (response.ok) {
        const over = Date.parse(range.until) <= Date.now() && response.data.report.openTables === 0;
        settled.current = over ? key : "";
        setData({ key, value: response.data });
        setMessage("");
      } else {
        setMessage(response.message);
      }
    });
    return () => {
      active = false;
    };
  }, [apiRequest, range, key, lastSeq]);

  // Enquanto o período novo carrega, não mostra os números do período anterior.
  return { data: data && data.key === key ? data.value : null, message };
};
