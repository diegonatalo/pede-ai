"use client";

import { useEffect, useState } from "react";
import { useApi } from "@/hooks/use-restaurant";
import type { PrepStats } from "@/lib/prep-stats";

export type KitchenStats = { stats: PrepStats; windowDays: number };

/**
 * Tempos de preparo dos últimos dias, para o painel de gargalos do gerente. Relê quando
 * `lastSeq` muda (o servidor guarda os números por um minuto, então a leitura é barata).
 */
export const useKitchenStats = (lastSeq: number) => {
  const apiRequest = useApi();
  const [data, setData] = useState<KitchenStats | null>(null);
  const [message, setMessage] = useState("");

  useEffect(() => {
    let active = true;
    void apiRequest<KitchenStats>("/api/staff/kitchen-stats?role=manager").then((response) => {
      if (!active) return;
      if (response.ok) {
        setData(response.data);
        setMessage("");
      } else {
        setMessage(response.message);
      }
    });
    return () => {
      active = false;
    };
  }, [apiRequest, lastSeq]);

  return { data, message };
};
