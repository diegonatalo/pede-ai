"use client";

import { useEffect, useRef, useState } from "react";
import { useApi } from "@/hooks/use-restaurant";

export const FEED_INTERVAL_MS = 3000;

/** Sem resposta do servidor por este tempo (umas três consultas), a tela avisa que está desatualizada. */
export const STALE_AFTER_MS = 10_000;

/**
 * Consulta o feed a cada poucos segundos e chama `onChange` quando algo mudou depois de `lastSeq`.
 * Pausa com a aba escondida (economiza bateria e invocações) e consulta na hora ao voltar.
 * `url` nulo desliga o polling. Devolve desde quando a tela está sem resposta (a hora da última), ou
 * `null` com tudo em dia; conta tanto a consulta que falha quanto a que nunca volta.
 */
export const useFeed = (
  url: string | null,
  lastSeq: number,
  onChange: () => void,
  intervalMs = FEED_INTERVAL_MS,
) => {
  const apiRequest = useApi();
  const seq = useRef(lastSeq);
  const handler = useRef(onChange);
  const [staleSince, setStaleSince] = useState<number | null>(null);

  useEffect(() => {
    seq.current = lastSeq;
    handler.current = onChange;
  });

  useEffect(() => {
    if (!url) return;
    let timer: number | undefined;
    let watchdog: number | undefined;
    let stopped = false;
    let lastAnswer = Date.now();

    const watch = () => {
      window.clearTimeout(watchdog);
      watchdog = window.setTimeout(() => setStaleSince(lastAnswer), STALE_AFTER_MS);
    };

    const poll = async () => {
      if (document.visibilityState === "hidden") return;
      const separator = url.includes("?") ? "&" : "?";
      const response = await apiRequest<{ lastSeq: number; changed: boolean }>(
        `${url}${separator}after=${seq.current}`,
      );
      if (stopped) return;
      // recusar (4xx) também é responder; rede fora (0) e erro do servidor (5xx), não
      if (response.ok || (response.status >= 400 && response.status < 500)) {
        lastAnswer = Date.now();
        setStaleSince(null);
        if (document.visibilityState === "visible") watch();
      }
      // nada mudou até este `lastSeq`: a próxima consulta parte dele, sem repassar os eventos das outras mesas
      if (response.ok && !response.data.changed) seq.current = Math.max(seq.current, response.data.lastSeq);
      // 401/409 também acordam a tela: ela descobre que perdeu o acesso ou que a mesa fechou.
      if ((response.ok && response.data.changed) || (!response.ok && response.status >= 400)) {
        handler.current();
      }
    };

    const schedule = () => {
      timer = window.setTimeout(async () => {
        await poll();
        if (!stopped) schedule();
      }, intervalMs);
    };

    const onVisible = () => {
      // escondida, a tela não consulta: ficar sem resposta ali não é queda
      window.clearTimeout(watchdog);
      if (document.visibilityState !== "visible") return;
      watch();
      void poll();
    };

    schedule();
    if (document.visibilityState === "visible") watch();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      window.clearTimeout(watchdog);
      setStaleSince(null);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [apiRequest, url, intervalMs]);

  return staleSince;
};
