"use client";

import { BUTTON, CARD } from "@/components/ui/styles";
import { TabRow, type FloorRole } from "@/components/waiter/tab-row";
import { formatCents } from "@/lib/money";
import type { TableSummary } from "@/lib/selectors";
import { cn } from "@/lib/cn";

type Props = {
  board: TableSummary[];
  busy: string | null;
  run: (key: string, path: string, body?: unknown) => void;
  /** Na tela do gerente, dá para desfazer pagamentos e cancelar o que já começou a ser preparado. */
  role?: FloorRole;
};

/**
 * Salão: abrir mesa e passar o código, ver as comandas (itens, total e o que dá para cancelar), receber e fechar.
 * O título "Mesas" fica só para o leitor de tela: na navegação por títulos, cada mesa (`<h3>`)
 * fica debaixo dele.
 */
export const TablesPanel = ({ board, busy, run, role = "waiter" }: Props) => (
  <section aria-label="Mesas">
    <h2 className="sr-only">
      Mesas
    </h2>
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
                  <p className="text-sm text-muted">Ninguém entrou ainda. Passe o código para a mesa.</p>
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
                      />
                    ))}
                  </ul>
                )}
                <div className="flex items-center justify-between border-t border-border pt-2">
                  <span className="text-sm text-muted">Total da mesa</span>
                  <span className="font-bold">{formatCents(summary.totalCents)}</span>
                </div>
                {summary.canClose && (
                  <button
                    type="button"
                    className={BUTTON.primary}
                    aria-disabled={busy === session.session.id}
                    onClick={() => run(session.session.id, `/api/staff/sessions/${session.session.id}/close`)}
                    aria-label={`Fechar a ${table.label}`}
                  >
                    Fechar a mesa
                  </button>
                )}
              </>
            )}
          </li>
        );
      })}
    </ul>
  </section>
);
