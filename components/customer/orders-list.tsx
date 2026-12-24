"use client";

import { useId } from "react";
import { ItemStatusBadge } from "@/components/customer/item-status-badge";
import { BUTTON, CARD } from "@/components/ui/styles";
import { ClockIcon } from "@/components/ui/icons";
import { useNow } from "@/hooks/use-now";
import { checkItemCancel } from "@/lib/cancellation";
import { etaLabel, etaSpeech, type OrderEta } from "@/lib/kitchen-eta";
import { CANCEL_REASON_FOR_CUSTOMER } from "@/lib/labels";
import type { CustomerView } from "@/lib/views";

type Props = {
  view: CustomerView;
  onCancel: (itemId: string) => void;
  busyItemId: string | null;
  onBrowse: () => void;
  /** Previsão de saída por pedido (só os que têm item na cozinha e dados do restaurante). */
  etas?: Record<string, OrderEta>;
  /** Quando a previsão chegou ao aparelho, em ms. */
  etaReceivedAt?: number;
};

/** "Sai em ~N min", descontando o tempo desde a leitura; some sem previsão ou depois do limite. */
const EtaLine = ({ eta, receivedAt }: { eta: OrderEta; receivedAt: number }) => {
  const now = useNow();
  if (!now) return null;
  const label = etaLabel(eta, Math.max(0, now - receivedAt) / 60_000);
  if (!label) return null;
  return (
    <p className="mb-3 inline-flex items-center gap-1.5 rounded-full bg-accent-soft px-3 py-1 text-sm font-semibold text-accent-strong">
      <ClockIcon className="size-4" aria-hidden="true" />
      <span aria-hidden="true">{label}</span>
      <span className="sr-only">{etaSpeech(label)}</span>
    </p>
  );
};

const timeFormat = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });

/** Pedidos das comandas do aparelho, do mais novo para o mais antigo, com o estado de cada item. */
export const OrdersList = ({ view, onCancel, busyItemId, onBrowse, etas = {}, etaReceivedAt = 0 }: Props) => {
  const titleId = useId();
  const tabName = new Map(view.tabs.map((tab) => [tab.id, tab.customerName]));
  const orders = [...view.orders].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const waiting = view.items.some((item) => item.status === "awaiting_approval");

  if (orders.length === 0) {
    return (
      <section className={`${CARD} p-6 text-center`}>
        <h2 tabIndex={-1} className="text-xl font-bold">
          Nenhum pedido ainda
        </h2>
        <p className="mt-2 text-muted">Os pedidos aparecem aqui, com o andamento de cada item.</p>
        <button type="button" className={`${BUTTON.primary} mt-6`} onClick={onBrowse}>
          Ver o cardápio
        </button>
      </section>
    );
  }

  return (
    <section className="flex flex-col gap-4" aria-labelledby={titleId}>
      <h2 id={titleId} tabIndex={-1} className="text-xl font-bold">
        Seus pedidos
      </h2>
      {waiting && (
        <p className="rounded-2xl bg-warning-soft p-3 text-sm font-medium text-warning" role="status">
          O garçom vai confirmar seu primeiro pedido e ele segue para a cozinha.
        </p>
      )}
      {orders.map((order) => (
        <article key={order.id} className={`${CARD} p-4`}>
          <header className="mb-3 flex items-baseline justify-between gap-2 text-sm text-muted">
            <span>Comanda de {tabName.get(order.tabId)}</span>
            {/* Hora formatada só no navegador: o componente é cliente e carrega depois da hidratação. */}
            <time dateTime={order.createdAt}>{timeFormat.format(new Date(order.createdAt))}</time>
          </header>
          {etas[order.id] && <EtaLine eta={etas[order.id]} receivedAt={etaReceivedAt} />}
          <ul className="flex flex-col gap-3">
            {view.items
              .filter((item) => item.orderId === order.id)
              .map((item) => (
                <li key={item.id} className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold">
                      {item.quantity}× {item.nameSnapshot}
                    </p>
                    {item.note && <p className="text-sm text-muted">{item.note}</p>}
                    {item.cancellation?.reason && (
                      <p className="text-sm font-medium">{CANCEL_REASON_FOR_CUSTOMER[item.cancellation.reason]}</p>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <ItemStatusBadge status={item.status} />
                    {checkItemCancel(item, view.tabs, "customer") === "ok" && (
                      <button
                        type="button"
                        className="text-sm font-semibold text-danger underline-offset-2 hover:underline aria-disabled:opacity-50"
                        aria-disabled={busyItemId === item.id}
                        onClick={() => busyItemId !== item.id && onCancel(item.id)}
                        aria-label={`Cancelar ${item.nameSnapshot}`}
                      >
                        Cancelar
                      </button>
                    )}
                  </div>
                </li>
              ))}
          </ul>
        </article>
      ))}
    </section>
  );
};
