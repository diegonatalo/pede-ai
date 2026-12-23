"use client";

import { useRef, useState } from "react";
import { BUTTON, CARD } from "@/components/ui/styles";
import { useFocusAfter } from "@/hooks/use-focus-after";
import { TAB_STATUS_LABEL } from "@/lib/labels";
import { formatCents } from "@/lib/money";
import type { TableSummary } from "@/lib/selectors";
import { cn } from "@/lib/cn";

type Props = {
  board: TableSummary[];
  busy: string | null;
  run: (key: string, path: string, body?: unknown) => void;
  /** Só na tela do gerente: desfazer o pagamento de uma comanda enquanto a mesa está aberta. */
  canUndoPayment?: boolean;
};

/** Desfazer em dois passos: o botão fica onde estava o "Marcar como paga", e um toque a mais só pergunta. */
const UndoPayment = ({ label, busy, onConfirm }: { label: string; busy: boolean; onConfirm: () => void }) => {
  const [asking, setAsking] = useState(false);
  const group = useRef<HTMLDivElement>(null);
  const focusAfter = useFocusAfter();
  const ask = (next: boolean) => {
    setAsking(next);
    focusAfter(() => group.current?.querySelector("button"));
  };
  return (
    <div ref={group} className="flex flex-wrap gap-2">
      {asking ? (
        <>
          <button
            key="confirm"
            type="button"
            className={BUTTON.smallDanger}
            aria-disabled={busy}
            onClick={onConfirm}
            aria-label={`Confirmar: desfazer ${label}`}
          >
            Confirmar
          </button>
          <button type="button" className={BUTTON.smallGhost} onClick={() => ask(false)}>
            Cancelar
          </button>
        </>
      ) : (
        <button key="ask" type="button" className={BUTTON.smallGhost} onClick={() => ask(true)} aria-label={`Desfazer ${label}`}>
          Desfazer pagamento
        </button>
      )}
    </div>
  );
};

/**
 * Salão: abrir mesa e passar o código, ver as comandas com o total, receber e fechar.
 * O título "Mesas" fica só para o leitor de tela: na navegação por títulos, cada mesa (`<h3>`)
 * fica debaixo dele.
 */
export const TablesPanel = ({ board, busy, run, canUndoPayment = false }: Props) => (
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
                    {session.tabs.map((tab) => {
                      const bill = summary.bills.find((entry) => entry.tabId === tab.id);
                      const payable = tab.status === "open" || tab.status === "bill_requested";
                      return (
                        <li key={tab.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2">
                          <div>
                            <p className="font-semibold">{tab.customerName}</p>
                            <p className="text-sm text-muted">
                              {TAB_STATUS_LABEL[tab.status]}
                              {bill && tab.status !== "canceled" && ` · ${formatCents(bill.totalCents)}`}
                              {bill && bill.pendingCount > 0 && ` · ${bill.pendingCount} a entregar`}
                            </p>
                          </div>
                          {payable && (
                            <button
                              type="button"
                              className={BUTTON.small}
                              aria-disabled={busy === tab.id}
                              onClick={() => run(tab.id, `/api/staff/tabs/${tab.id}/status`, { to: "paid", totalCents: bill?.totalCents })}
                              aria-label={`Marcar como paga a comanda de ${tab.customerName} (${table.label})`}
                            >
                              Marcar como paga
                            </button>
                          )}
                          {canUndoPayment && tab.status === "paid" && (
                            <UndoPayment
                              label={`o pagamento de ${tab.customerName} (${table.label})`}
                              busy={busy === tab.id}
                              onConfirm={() => run(tab.id, `/api/staff/tabs/${tab.id}/status`, { to: "bill_requested" })}
                            />
                          )}
                        </li>
                      );
                    })}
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
