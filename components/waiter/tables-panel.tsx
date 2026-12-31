"use client";

import { useEffect, useRef } from "react";
import { AskFirst } from "@/components/ui/ask-first";
import { ALERT, BUTTON, CARD } from "@/components/ui/styles";
import { NewTabForm } from "@/components/waiter/new-tab-form";
import { PlaceOrder } from "@/components/waiter/place-order";
import { TabRow, type FloorRole } from "@/components/waiter/tab-row";
import type { StaffOrder } from "@/hooks/use-staff-order";
import { cartCount } from "@/lib/cart";
import { formatCents } from "@/lib/money";
import { focusHeading } from "@/lib/focus";
import type { TableSummary } from "@/lib/selectors";
import { cn } from "@/lib/cn";
import type { Menu, SessionSnapshot } from "@/types/store";

type Props = {
  board: TableSummary[];
  busy: string | null;
  run: (key: string, path: string, body?: unknown) => void;
  /** Relê a tela depois de uma mudança que não passa por `run` (a divisão de um item). */
  refresh: () => Promise<void>;
  /** Na tela do gerente, dá para desfazer pagamentos e cancelar o que já começou a ser preparado. */
  role?: FloorRole;
  menu: Menu;
  /** Pedido que a equipe está lançando e comandas novas (`useStaffOrder`). */
  order: StaffOrder;
};

/**
 * Fechar a mesa: um toque com tudo entregue. Com item faltando, pergunta antes, porque o pedido sai da
 * fila da cozinha e não volta.
 */
const CloseTable = ({ summary, session, busy, run }: Pick<Props, "busy" | "run"> & { summary: TableSummary; session: SessionSnapshot }) => {
  const { table, undelivered } = summary;
  const { id } = session.session;
  const path = `/api/staff/sessions/${id}/close`;
  if (undelivered > 0) {
    return (
      <AskFirst
        trigger="Fechar a mesa"
        triggerLabel={`Fechar a ${table.label}`}
        triggerClassName={cn(BUTTON.primary, "w-full")}
        question={`${undelivered === 1 ? "Falta entregar 1 item, que sai" : `Faltam entregar ${undelivered} itens, que saem`} da fila da cozinha e do bar. Fechar a ${table.label} mesmo assim?`}
        choices={[{ id: "confirm", label: "Fechar mesmo assim", ariaLabel: `Fechar mesmo assim a ${table.label}` }]}
        busy={busy === id}
        onChoose={() => run(id, path, { confirmUndelivered: true })}
      />
    );
  }
  return (
    <button type="button" className={BUTTON.primary} aria-disabled={busy === id} onClick={() => run(id, path)} aria-label={`Fechar a ${table.label}`}>
      Fechar a mesa
    </button>
  );
};

/**
 * Salão: abrir mesa e passar o código, abrir comanda, lançar pedido, ver as comandas (itens, total e o
 * que dá para dividir, passar ou cancelar), receber e fechar. Enquanto um pedido é lançado, ele ocupa o lugar das mesas.
 * O título "Mesas" fica só para o leitor de tela: na navegação por títulos, cada mesa (`<h3>`)
 * fica debaixo dele.
 */
export const TablesPanel = ({ board, busy, run: runCommand, refresh, role = "waiter", menu, order }: Props) => {
  const root = useRef<HTMLElement>(null);
  const ordering = order.tabId;
  // ao abrir o pedido, o foco vai para o título dele; ao voltar, para o botão da comanda
  const last = useRef(ordering);
  useEffect(() => {
    const previous = last.current;
    last.current = ordering;
    if (previous === ordering) return;
    window.scrollTo({ top: 0 });
    const button = previous && root.current?.querySelector<HTMLElement>(`[data-order="${CSS.escape(previous)}"]`);
    focusHeading((!ordering && button) || root.current?.querySelector<HTMLElement>("h2"));
  }, [ordering]);
  const run: Props["run"] = (...command) => {
    order.clearNotice();
    runCommand(...command);
  };

  if (ordering) {
    const entry = board.find(({ session }) => session?.tabs.some((tab) => tab.id === ordering));
    const tab = entry?.session?.tabs.find((candidate) => candidate.id === ordering);
    return (
      <section ref={root} aria-label="Lançar pedido">
        <PlaceOrder key={ordering} menu={menu} target={entry && tab ? { tab, tableLabel: entry.table.label } : null} order={order} />
      </section>
    );
  }

  return (
    <section ref={root} aria-label="Mesas">
      <h2 className="sr-only">
        Mesas
      </h2>
      {/* a região existe antes da mensagem, para o leitor de tela anunciá-la */}
      <div role="status">{order.notice && <p className={cn(ALERT.success, "mb-4")}>{order.notice}</p>}</div>
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {board.map((summary) => {
          const { table, session, joinCode } = summary;
          return (
            <li
              key={table.id}
              className={cn(
                CARD,
                "flex flex-col gap-3 p-4",
                summary.billRequested && "border-info",
                summary.needsApproval && "border-warning",
              )}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-lg font-bold">{table.label}</h3>
                  <p className="text-sm text-muted">
                    {session ? "Ocupada" : "Livre"}
                    {summary.billRequested && " · pediram a conta"}
                  </p>
                </div>
                {joinCode && (
                  <p className="text-right">
                    <span className="block text-xs text-muted" aria-hidden="true">
                      Código
                    </span>
                    {/* o leitor de tela lê dígito por dígito ("0 0 6 6"), e não como número */}
                    <span className="font-mono text-2xl font-bold tracking-widest">
                      <span aria-hidden="true">{joinCode}</span>
                      <span className="sr-only">
                        Código da {table.label}: {joinCode.split("").join(" ")}
                      </span>
                    </span>
                  </p>
                )}
              </div>

              {!session ? (
                <button
                  type="button"
                  className={BUTTON.secondary}
                  aria-disabled={busy === table.id}
                  onClick={() => run(table.id, "/api/staff/sessions", { tableId: table.id })}
                  aria-label={`Abrir a ${table.label}`}
                >
                  Abrir a mesa
                </button>
              ) : (
                <>
                  {session.tabs.length === 0 ? (
                    <p className="text-sm text-muted">Ninguém entrou ainda. Passe o código para a mesa ou abra uma comanda.</p>
                  ) : (
                    <ul className="flex flex-col gap-2">
                      {session.tabs.map((tab) => (
                        <TabRow
                          key={tab.id}
                          tab={tab}
                          bill={summary.bills.find((entry) => entry.tabId === tab.id)}
                          session={session}
                          tableLabel={table.label}
                          role={role}
                          busy={busy}
                          run={run}
                          refresh={refresh}
                          draftCount={cartCount(order.draftOf(tab.id))}
                          onOrder={() => order.open(tab.id)}
                        />
                      ))}
                    </ul>
                  )}
                  <NewTabForm sessionId={session.session.id} tableLabel={table.label} createTab={order.createTab} />
                  <div className="flex items-center justify-between border-t border-border pt-2">
                    <span className="text-sm text-muted">Total da mesa</span>
                    <span className="font-bold">{formatCents(summary.totalCents)}</span>
                  </div>
                  {summary.canClose && <CloseTable summary={summary} session={session} busy={busy} run={run} />}
                </>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
};
