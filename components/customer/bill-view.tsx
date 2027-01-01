"use client";

import { useId, useRef, useState } from "react";
import { SplitItemForm } from "@/components/customer/split-item-form";
import { BUTTON, CARD } from "@/components/ui/styles";
import { useFocusAfter } from "@/hooks/use-focus-after";
import { useApi } from "@/hooks/use-restaurant";
import { computeTabBill, isPartlyPaid } from "@/lib/billing";
import { cn } from "@/lib/cn";
import { peopleLabel } from "@/lib/labels";
import { formatCents } from "@/lib/money";
import { describeSplit } from "@/lib/split";
import type { CustomerView } from "@/lib/views";

type Props = { view: CustomerView; refresh: () => Promise<void> };

/** Conta de cada comanda do aparelho, com divisão de itens e o pedido da conta ao garçom. */
export const BillView = ({ view, refresh }: Props) => {
  const titleId = useId();
  const apiRequest = useApi();
  const [splitting, setSplitting] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  // comandas com a conta pedida em que o chamado do garçom falhou: a tela não promete que ele vem
  const [notCalled, setNotCalled] = useState<string[]>([]);
  // aviso para o leitor de tela ("Divisão salva", "Conta pedida"), numa região que já existe
  const [status, setStatus] = useState("");
  const section = useRef<HTMLElement>(null);
  const focusAfter = useFocusAfter();
  /** Um botão desta tela pelo `data-*` (o botão de antes some ou troca depois da ação). */
  const control = (attribute: string, id: string) =>
    section.current?.querySelector<HTMLElement>(`[data-${attribute}="${CSS.escape(id)}"]`);

  const nameOf = (tabId: string) => view.tabs.find((tab) => tab.id === tabId)?.customerName ?? "";
  const ownerOf = (orderId: string) => view.orders.find((order) => order.id === orderId)?.tabId;
  const myTabs = view.tabs.filter((tab) => tab.mine);

  const requestBill = async (tabId: string) => {
    if (busy) return;
    setBusy(tabId);
    setMessage("");
    setStatus("");
    const response = await apiRequest(`/api/customer/tabs/${tabId}/status`, { method: "POST", body: { to: "bill_requested" } });
    if (response.ok) {
      // Avisa o garçom também pelos chamados, onde ele recebe o bipe.
      const call = await apiRequest("/api/customer/calls", { method: "POST", body: { tabId, reason: "bill" } });
      setNotCalled((tabs) => [...tabs.filter((id) => id !== tabId), ...(call.ok ? [] : [tabId])]);
      if (call.ok) setStatus(`Pedido de conta de ${nameOf(tabId)} enviado ao garçom.`);
      else setMessage(`A conta de ${nameOf(tabId)} foi pedida, mas o aviso ao garçom não saiu. ${call.message}`);
    } else {
      setMessage(response.message);
    }
    setBusy(null);
    await refresh();
    // "Pedir a conta" vira "Quero pedir mais": o foco vai para o botão novo da mesma comanda
    focusAfter(() => control("reopen", tabId) ?? control("request", tabId));
  };

  const reopen = async (tabId: string) => {
    if (busy) return;
    setBusy(tabId);
    setStatus("");
    const response = await apiRequest(`/api/customer/tabs/${tabId}/status`, { method: "POST", body: { to: "open" } });
    if (!response.ok) setMessage(response.message);
    else setStatus(`Comanda de ${nameOf(tabId)} aberta de novo. Dá para pedir mais.`);
    setBusy(null);
    await refresh();
    focusAfter(() => control("request", tabId) ?? control("reopen", tabId));
  };

  const openSplit = (itemId: string) => {
    setStatus("");
    setSplitting(itemId);
  };

  const closeSplit = (itemId: string, saved: boolean) => {
    setSplitting(null);
    if (saved) {
      setStatus("Divisão salva.");
      void refresh();
    }
    // o formulário some: o foco volta ao "Dividir" do mesmo item
    focusAfter(() => control("split", itemId));
  };

  return (
    <section ref={section} className="flex flex-col gap-4" aria-labelledby={titleId}>
      <h2 id={titleId} tabIndex={-1} className="text-xl font-bold">
        Conta
      </h2>
      <p role="status" className="sr-only">
        {status}
      </p>
      {message && (
        <p className="text-sm font-medium text-danger" role="alert">
          {message}
        </p>
      )}
      {myTabs.map((tab) => {
        if (tab.status === "canceled") {
          return (
            <article key={tab.id} className={cn(CARD, "flex flex-col gap-2 p-4")} aria-label={`Conta de ${tab.customerName}`}>
              <h3 className="text-lg font-bold">{tab.customerName}</h3>
              <p className="text-sm text-muted">Comanda cancelada pelo restaurante. Não há nada a pagar.</p>
            </article>
          );
        }
        const bill = computeTabBill(tab, view.items, view.restaurant);
        return (
          <article key={tab.id} className={cn(CARD, "flex flex-col gap-3 p-4")} aria-label={`Conta de ${tab.customerName}`}>
            <header className="flex items-baseline justify-between gap-2">
              <h3 className="text-lg font-bold">{tab.customerName}</h3>
              <span className="text-sm text-muted">
                {peopleLabel(tab.peopleCount)}
              </span>
            </header>

            {bill.lines.length === 0 ? (
              <p className="text-sm text-muted">Nada na conta ainda.</p>
            ) : (
              <ul className="flex flex-col gap-3">
                {bill.lines.map((line) => {
                  const item = view.items.find((entry) => entry.id === line.itemId);
                  if (!item) return null;
                  const canSplit =
                    ownerOf(item.orderId) === tab.id &&
                    (tab.status === "open" || tab.status === "bill_requested") &&
                    !isPartlyPaid(item, view.tabs);
                  return (
                    <li key={line.itemId} className="border-t border-border pt-3 first:border-t-0 first:pt-0">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="font-semibold">
                            {line.quantity}× {line.name}
                          </p>
                          <p className="text-sm text-muted">
                            {describeSplit(item, view.tabs, tab.id)}
                            {line.pending && " · ainda não chegou"}
                          </p>
                        </div>
                        <div className="flex flex-col items-end gap-1">
                          <span className="font-semibold">{formatCents(line.amountCents)}</span>
                          {canSplit && splitting !== item.id && (
                            <button
                              type="button"
                              className="text-sm font-semibold text-accent underline-offset-2 hover:underline"
                              data-split={item.id}
                              onClick={() => openSplit(item.id)}
                              aria-label={`Dividir ${line.name}`}
                            >
                              Dividir
                            </button>
                          )}
                        </div>
                      </div>
                      {splitting === item.id && (
                        <SplitItemForm
                          item={item}
                          tabs={view.tabs}
                          ownerTabId={tab.id}
                          onDone={(saved) => closeSplit(item.id, saved)}
                        />
                      )}
                    </li>
                  );
                })}
              </ul>
            )}

            <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 border-t border-border pt-3 text-sm">
              <dt className="text-muted">Itens</dt>
              <dd className="text-right">{formatCents(bill.subtotalCents)}</dd>
              {!tab.serviceFeeWaived && (
                <>
                  <dt className="text-muted">Taxa de serviço ({bill.serviceFeePercent}%)</dt>
                  <dd className="text-right">{formatCents(bill.serviceFeeCents)}</dd>
                </>
              )}
              {bill.couvertCents > 0 && (
                <>
                  <dt className="text-muted">Couvert ({tab.peopleCount}×)</dt>
                  <dd className="text-right">{formatCents(bill.couvertCents)}</dd>
                </>
              )}
              <dt className="text-base font-bold">Total</dt>
              <dd className="text-right text-base font-bold">{formatCents(bill.totalCents)}</dd>
            </dl>

            {bill.pendingCount > 0 && tab.status === "open" && (
              <p className="text-sm text-muted">
                {bill.pendingCount === 1 ? "1 item ainda não chegou" : `${bill.pendingCount} itens ainda não chegaram`} e
                já está na conta.
              </p>
            )}

            {tab.status === "open" && (
              <button
                type="button"
                className={BUTTON.primary}
                data-request={tab.id}
                aria-disabled={busy === tab.id}
                onClick={() => void requestBill(tab.id)}
              >
                Pedir a conta de {tab.customerName}
              </button>
            )}
            {tab.status === "bill_requested" && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-info-soft p-3 text-info">
                <p className="font-semibold">Conta pedida.{!notCalled.includes(tab.id) && " O garçom já vem."}</p>
                <button
                  type="button"
                  className={BUTTON.smallGhost}
                  data-reopen={tab.id}
                  aria-disabled={busy === tab.id}
                  onClick={() => void reopen(tab.id)}
                >
                  Quero pedir mais
                </button>
              </div>
            )}
            {tab.status === "paid" && (
              <p className="rounded-2xl bg-success-soft p-3 font-semibold text-success">
                Conta paga. Obrigado!
              </p>
            )}
          </article>
        );
      })}
    </section>
  );
};
