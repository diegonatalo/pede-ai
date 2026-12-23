"use client";

import { BUTTON, CARD, COUNT, EMPTY } from "@/components/ui/styles";
import { useMemo } from "react";
import { useNow } from "@/hooks/use-now";
import { cn } from "@/lib/cn";
import { createEstimator, lateness, type Estimator } from "@/lib/kitchen-eta";
import { STATION_LABEL } from "@/lib/labels";
import type { PrepStats } from "@/lib/prep-stats";
import { minutesSince, statusSince, type KitchenQueue, type KitchenTicket } from "@/lib/selectors";

type Props = {
  queue: KitchenQueue;
  showStation: boolean;
  busy: string | null;
  run: (key: string, path: string, body?: unknown) => void;
  /** Tempos de preparo do restaurante: marcam o que passou do p90. Sem eles, nada é marcado. */
  prepStats?: PrepStats | null;
};

/**
 * Item em preparo há mais tempo que o p90 dele (9 em cada 10 preparos já tinham terminado):
 * cartão com borda e o aviso "Atrasado" em texto, não só na cor.
 */
const usePrepLate = (ticket: KitchenTicket, estimate: Estimator | null) => {
  const now = useNow();
  if (!now || !estimate) return null;
  return lateness(ticket.item, estimate(ticket.item.menuItemId, ticket.item.station), now);
};

const COLUMNS = [
  { id: "sent", title: "Novos", empty: "Nenhum pedido novo." },
  { id: "preparing", title: "Em preparo", empty: "Nada no fogo." },
  { id: "ready", title: "Prontos", empty: "Nada esperando o garçom." },
] as const;

const Waited = ({ since, alertAfter }: { since: string; alertAfter: number }) => {
  const now = useNow();
  if (!now) return null;
  const minutes = minutesSince(since, now);
  return (
    <span className={cn("text-sm whitespace-nowrap", minutes >= alertAfter ? "font-bold text-danger" : "text-muted")}>
      {minutes === 0 ? "agora" : `${minutes} min`}
    </span>
  );
};

type TicketProps = { ticket: KitchenTicket; column: (typeof COLUMNS)[number]["id"]; estimate: Estimator | null } & Omit<
  Props,
  "queue" | "prepStats"
>;

const Ticket = ({ ticket, column, showStation, busy, run, estimate }: TicketProps) => {
  const { item, table, tabName } = ticket;
  const status = (to: string) => () => run(item.id, `/api/staff/items/${item.id}/status`, { to });
  const disabled = busy === item.id;
  const late = usePrepLate(ticket, estimate);
  return (
    <li className={cn(CARD, "flex flex-col gap-3 p-4", column === "ready" && "border-success", late && "border-2 border-danger")}>
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-sm font-semibold">
          {table.label} · {tabName}
          {showStation && <span className="text-muted"> · {STATION_LABEL[item.station]}</span>}
        </p>
        <Waited since={statusSince(item)} alertAfter={column === "ready" ? 5 : 15} />
      </div>
      <h3 className="text-xl leading-tight font-bold">
        {item.quantity}× {item.nameSnapshot}
      </h3>
      {late && (
        <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-danger">
          <span className="rounded-full bg-danger px-2.5 py-0.5 text-xs font-bold text-card">Atrasado</span>
          Passou de {late.limitMinutes} min, o tempo de 9 em cada 10 preparos
        </p>
      )}
      {item.note && (
        <p className="rounded-xl bg-warning-soft px-3 py-2 font-semibold text-warning">
          {item.note}
        </p>
      )}
      {column === "sent" && (
        <button type="button" className={BUTTON.primary} aria-disabled={disabled} onClick={status("preparing")} aria-label={`Começar ${item.nameSnapshot} da ${table.label}`}>
          Começar
        </button>
      )}
      {column === "preparing" && (
        <div className="flex flex-wrap gap-2">
          <button type="button" className={cn(BUTTON.primary, "flex-1")} aria-disabled={disabled} onClick={status("ready")} aria-label={`${item.nameSnapshot} da ${table.label} está pronto`}>
            Pronto
          </button>
          <button type="button" className={cn(BUTTON.ghost, "text-sm")} aria-disabled={disabled} onClick={status("sent")} aria-label={`Voltar para a fila: ${item.nameSnapshot} da ${table.label}`}>
            Voltar para a fila
          </button>
        </div>
      )}
      {column === "ready" && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-muted">Esperando o garçom</p>
          <button type="button" className={cn(BUTTON.ghost, "text-sm")} aria-disabled={disabled} onClick={status("preparing")} aria-label={`Não estava pronto: ${item.nameSnapshot} da ${table.label}`}>
            Não estava pronto
          </button>
        </div>
      )}
    </li>
  );
};

/** Três colunas, lado a lado no tablet e uma embaixo da outra no celular. */
export const QueueBoard = ({ queue, showStation, busy, run, prepStats }: Props) => {
  const estimate = useMemo(() => (prepStats ? createEstimator(prepStats) : null), [prepStats]);
  return (
    <div className="grid gap-6 md:grid-cols-3">
      {COLUMNS.map((column) => (
        <section key={column.id} aria-labelledby={`coluna-${column.id}`} className="flex flex-col gap-3">
          <h2 id={`coluna-${column.id}`} className="flex items-center gap-2 text-lg font-bold">
            {column.title}
            <span className={COUNT}>{queue[column.id].length}</span>
          </h2>
          {queue[column.id].length === 0 ? (
            <p className={EMPTY}>{column.empty}</p>
          ) : (
            <ul className="flex flex-col gap-3">
              {queue[column.id].map((ticket) => (
                <Ticket
                  key={ticket.item.id}
                  ticket={ticket}
                  column={column.id}
                  showStation={showStation}
                  busy={busy}
                  run={run}
                  estimate={estimate}
                />
              ))}
            </ul>
          )}
        </section>
      ))}
    </div>
  );
};
