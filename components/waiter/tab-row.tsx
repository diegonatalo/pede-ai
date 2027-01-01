"use client";

import { useId, useRef, useState, type ReactNode } from "react";
import { SplitItemForm } from "@/components/customer/split-item-form";
import { AskFirst, type Choice } from "@/components/ui/ask-first";
import { BUTTON } from "@/components/ui/styles";
import { TabPeople } from "@/components/waiter/tab-people";
import { useFocusAfter } from "@/hooks/use-focus-after";
import { isPartlyPaid, type TabBill } from "@/lib/billing";
import { checkItemCancel, checkTabCancel, itemsOrderedBy, reasonsFor } from "@/lib/cancellation";
import { CANCEL_REASON_LABEL, cancellationLabel, ITEM_STATUS_LABEL, TAB_STATUS_LABEL } from "@/lib/labels";
import { formatCents } from "@/lib/money";
import { splitNote, splittableTabs } from "@/lib/split";
import { canOrder } from "@/lib/transitions";
import type { CancelReason, OrderItem, Tab } from "@/types/domain";
import type { SessionSnapshot } from "@/types/store";

/** Tela em que o salão aparece: o gerente cancela o que já começou e desfaz pagamentos. */
export type FloorRole = "waiter" | "manager";

type Run = (key: string, path: string, body?: unknown) => void;

const reasonChoices = (reasons: CancelReason[]): Choice<CancelReason>[] =>
  reasons.map((id) => ({ id, label: CANCEL_REASON_LABEL[id] }));

type SplitProps = {
  item: OrderItem;
  session: SessionSnapshot;
  where: string;
  role: FloorRole;
  open: boolean;
  onOpen: () => void;
  onDone: (saved: boolean) => void;
};

/** Quem fica com o item: dividir ou passar inteiro, também o que foi pedido sem celular. */
const SplitItem = ({ item, session, where, role, open, onOpen, onDone }: SplitProps) => {
  if (open) {
    return (
      <div className="w-full basis-full">
        <SplitItemForm item={item} tabs={session.tabs} staffPath={`/api/staff/items/${item.id}/shares?role=${role}`} onDone={onDone} />
      </div>
    );
  }
  // o servidor recusa o que já foi pago em parte; com uma comanda só, não há com quem dividir
  if (item.status === "canceled" || isPartlyPaid(item, session.tabs) || splittableTabs(session.tabs).length < 2) return null;
  return (
    <button
      type="button"
      className={BUTTON.smallGhost}
      data-split={item.id}
      onClick={onOpen}
      aria-label={`Dividir ou passar: ${item.nameSnapshot} de ${where}`}
    >
      Dividir ou passar
    </button>
  );
};

type ItemProps = {
  item: OrderItem;
  session: SessionSnapshot;
  tabId: string;
  where: string;
  role: FloorRole;
  busy: string | null;
  run: Run;
  children: ReactNode;
};

const ItemLine = ({ item, session, tabId, where, role, busy, run, children }: ItemProps) => {
  const check = checkItemCancel(item, session.tabs, role);
  const delivered = item.status === "delivered";
  const trigger = delivered ? "Tirar da conta" : "Cancelar";
  const name = `${item.quantity}× ${item.nameSnapshot}`;
  const split = splitNote(item, session.tabs, tabId);
  const hint =
    check === "cancel_paid" ? "Já pago, inteiro ou em parte" : check === "forbidden" ? "Só o gerente cancela" : null;
  return (
    <li className="flex flex-wrap items-center justify-between gap-2">
      <div className="min-w-0">
        <p className="text-sm font-semibold">{name}</p>
        <p className="text-sm text-muted">
          {ITEM_STATUS_LABEL[item.status]}
          {item.cancellation && ` · ${cancellationLabel(item.cancellation)}`}
          {split && ` · ${split}`}
          {hint && ` · ${hint}`}
        </p>
      </div>
      {check === "ok" && (
        <AskFirst
          trigger={trigger}
          triggerLabel={`${trigger}: ${item.nameSnapshot} de ${where}`}
          question={delivered ? `Por que tirar ${name} da conta?` : `Por que cancelar ${name}?`}
          choices={reasonChoices(reasonsFor([item.status]))}
          busy={busy === item.id}
          onChoose={(reason) => run(item.id, `/api/staff/items/${item.id}/status`, { to: "canceled", reason })}
        />
      )}
      {children}
    </li>
  );
};

/** Cancelar a comanda inteira. Sem nada pedido, só confirma; com itens, o motivo vai em cada um. */
const CancelTab = ({ tab, items, session, where, role, busy, run }: Pick<Props, "tab" | "session" | "role" | "busy" | "run"> & { items: OrderItem[]; where: string }) => {
  const check = checkTabCancel(session, tab, role);
  if (check === "tab_shared") {
    return (
      <p className="text-sm text-muted">
        Para cancelar a comanda, antes deixe o item dividido só com quem pediu, em “Dividir ou passar”, ou cancele o item.
      </p>
    );
  }
  if (check === "forbidden") {
    return <p className="text-sm text-muted">Já tem item em preparo ou entregue: só o gerente cancela a comanda.</p>;
  }
  if (check !== "ok") return null;
  const live = items.filter((item) => item.status !== "canceled");
  const cancel = (reason?: CancelReason) => run(tab.id, `/api/staff/tabs/${tab.id}/status`, { to: "canceled", reason });
  const shared = {
    trigger: "Cancelar comanda",
    triggerLabel: `Cancelar comanda de ${where}`,
    busy: busy === tab.id,
  };
  if (live.length === 0) {
    return (
      <AskFirst
        {...shared}
        question={`Cancelar a comanda de ${tab.customerName}?`}
        choices={[{ id: "confirm", label: "Confirmar", ariaLabel: `Confirmar: cancelar a comanda de ${where}` }]}
        onChoose={() => cancel()}
      />
    );
  }
  return (
    <AskFirst
      {...shared}
      question={`Por que cancelar a comanda de ${tab.customerName}? ${live.length === 1 ? "O item dela sai" : `Os ${live.length} itens dela saem`} junto.`}
      choices={reasonChoices(reasonsFor(live.map((item) => item.status)))}
      onChoose={cancel}
    />
  );
};

type Props = {
  tab: Tab;
  bill: TabBill | undefined;
  session: SessionSnapshot;
  tableLabel: string;
  role: FloorRole;
  busy: string | null;
  run: Run;
  /** Relê a tela depois de dividir ou passar um item. */
  refresh: () => Promise<void>;
  /** Quantos itens já estão num pedido começado e não enviado. */
  draftCount: number;
  onOrder: () => void;
};

/** Uma comanda na mesa: situação e total, lançar pedido, receber, e os itens com o que dá para dividir ou cancelar. */
export const TabRow = ({ tab, bill, session, tableLabel, role, busy, run, refresh, draftCount, onOrder }: Props) => {
  const detailsId = useId();
  const [open, setOpen] = useState(false);
  const [splitting, setSplitting] = useState<string | null>(null);
  const [splitStatus, setSplitStatus] = useState("");
  const row = useRef<HTMLLIElement>(null);
  const viewButton = useRef<HTMLButtonElement>(null);
  const focusAfter = useFocusAfter();
  const where = `${tab.customerName} (${tableLabel})`;
  const payable = tab.status === "open" || tab.status === "bill_requested";
  const items = itemsOrderedBy(session, tab.id);
  // Itens que outra comanda pediu e dividiu com esta: estão no total, mas quem cancela é a outra.
  const received = session.items.filter(
    (item) => item.status !== "canceled" && !items.includes(item) && item.shares.some((share) => share.tabId === tab.id),
  );
  // Pedido sem confirmação está na conta, mas não foi para a cozinha: receber agora cobra o que não vai chegar.
  const unconfirmed = session.items.filter(
    (item) => item.status === "awaiting_approval" && item.shares.some((share) => share.tabId === tab.id),
  ).length;
  const warning =
    unconfirmed === 0
      ? ""
      : `${unconfirmed === 1 ? "1 item espera a confirmação e ainda não foi" : `${unconfirmed} itens esperam a confirmação e ainda não foram`} para o preparo. `;
  const closeSplit = async (itemId: string, saved: boolean) => {
    if (saved) {
      setSplitStatus("Divisão salva.");
      await refresh();
    }
    setSplitting(null);
    // o item passado adiante pode ter saído desta comanda: aí o foco volta ao botão dela
    focusAfter(() => row.current?.querySelector<HTMLElement>(`[data-split="${CSS.escape(itemId)}"]`) ?? viewButton.current);
  };
  const splitOf = (item: OrderItem) => (
    <SplitItem
      item={item}
      session={session}
      where={where}
      role={role}
      open={splitting === item.id}
      onOpen={() => {
        setSplitStatus("");
        setSplitting(item.id);
      }}
      onDone={(saved) => void closeSplit(item.id, saved)}
    />
  );
  const setStatus = (body: unknown) => run(tab.id, `/api/staff/tabs/${tab.id}/status`, body);

  return (
    <li ref={row} className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2">
      <div>
        <p className="font-semibold">{tab.customerName}</p>
        <p className="text-sm text-muted">
          {TAB_STATUS_LABEL[tab.status]}
          {bill && tab.status !== "canceled" && ` · ${formatCents(bill.totalCents)}`}
          {tab.serviceFeeWaived && tab.status !== "canceled" && " · sem taxa de serviço"}
          {bill && bill.pendingCount > 0 && ` · ${bill.pendingCount} a entregar`}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <button
          ref={viewButton}
          type="button"
          className={BUTTON.smallGhost}
          aria-expanded={open}
          aria-controls={detailsId}
          onClick={() => setOpen(!open)}
          aria-label={`Ver comanda de ${where}`}
        >
          Ver comanda
        </button>
        {canOrder(tab) && (
          <button
            type="button"
            className={BUTTON.small}
            data-order={tab.id}
            onClick={onOrder}
            aria-label={draftCount > 0 ? `Continuar pedido (${draftCount}) de ${where}` : `Lançar pedido de ${where}`}
          >
            {draftCount > 0 ? `Continuar pedido (${draftCount})` : "Lançar pedido"}
          </button>
        )}
        {payable && (
          <AskFirst
            trigger="Marcar como paga"
            triggerLabel={`Marcar como paga a comanda de ${where}`}
            triggerClassName={BUTTON.small}
            // o nome e o valor: a comanda errada, paga por engano, só o gerente desfaz
            question={`${warning}${bill ? `Recebeu ${formatCents(bill.totalCents)}` : "Recebeu a conta"} de ${tab.customerName}?`}
            choices={[{ id: "confirm", label: "Confirmar", ariaLabel: `Confirmar: marcar como paga a comanda de ${where}` }]}
            busy={busy === tab.id}
            onChoose={() => setStatus({ to: "paid", totalCents: bill?.totalCents })}
          />
        )}
      </div>
      {role === "manager" && tab.status === "paid" && (
        <AskFirst
          trigger="Desfazer pagamento"
          triggerLabel={`Desfazer o pagamento de ${where}`}
          question={`Desfazer o pagamento de ${tab.customerName}?`}
          choices={[{ id: "confirm", label: "Confirmar", ariaLabel: `Confirmar: desfazer o pagamento de ${where}` }]}
          busy={busy === tab.id}
          onChoose={() => setStatus({ to: "bill_requested" })}
        />
      )}
      <div id={detailsId} hidden={!open} className="w-full basis-full">
        {/* a região existe antes da mensagem, para o leitor de tela anunciá-la */}
        <p role="status" className="sr-only">
          {splitStatus}
        </p>
        {open && (
          <div className="flex flex-col gap-3 rounded-2xl border border-border p-3">
            <TabPeople
              people={tab.peopleCount}
              couvertCents={tab.status === "canceled" ? 0 : (bill?.couvertCents ?? 0)}
              where={where}
              busy={busy === tab.id}
              onSave={payable ? (peopleCount) => run(tab.id, `/api/staff/tabs/${tab.id}/people`, { peopleCount }) : undefined}
            />
            {items.length === 0 && received.length === 0 ? (
              <p className="text-sm text-muted">Nenhum pedido ainda.</p>
            ) : (
              <ul className="flex flex-col gap-3" aria-label={`Itens de ${where}`}>
                {items.map((item) => (
                  <ItemLine key={item.id} item={item} session={session} tabId={tab.id} where={where} role={role} busy={busy} run={run}>
                    {splitOf(item)}
                  </ItemLine>
                ))}
                {received.map((item) => (
                  <li key={item.id} className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold">
                        {item.shares.length > 1 && "Parte de "}
                        {item.quantity}× {item.nameSnapshot}
                      </p>
                      <p className="text-sm text-muted">Pedido por outra comanda da mesa</p>
                    </div>
                    {splitOf(item)}
                  </li>
                ))}
              </ul>
            )}
            {tab.status === "bill_requested" && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm text-muted">A conta já foi pedida.</p>
                <button
                  type="button"
                  className={BUTTON.smallGhost}
                  aria-disabled={busy === tab.id}
                  onClick={() => setStatus({ to: "open" })}
                  aria-label={`Reabrir para pedir mais: comanda de ${where}`}
                >
                  Reabrir para pedir mais
                </button>
              </div>
            )}
            {payable && (tab.serviceFeeWaived || (bill !== undefined && bill.serviceFeePercent > 0)) && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                {/* a região já existe antes do toque, para o leitor de tela anunciar a mudança */}
                <p role="status" className="text-sm text-muted">
                  {tab.serviceFeeWaived ? "Sem taxa de serviço." : `Com taxa de serviço de ${bill?.serviceFeePercent}%.`}
                </p>
                <button
                  type="button"
                  className={BUTTON.smallGhost}
                  aria-disabled={busy === tab.id}
                  onClick={() => run(tab.id, `/api/staff/tabs/${tab.id}/service-fee`, { waived: !tab.serviceFeeWaived })}
                  aria-label={`${tab.serviceFeeWaived ? "Cobrar a taxa de serviço" : "Tirar a taxa de serviço"}: comanda de ${where}`}
                >
                  {tab.serviceFeeWaived ? "Cobrar a taxa de serviço" : "Tirar a taxa de serviço"}
                </button>
              </div>
            )}
            {payable && <CancelTab tab={tab} items={items} session={session} where={where} role={role} busy={busy} run={run} />}
          </div>
        )}
      </div>
    </li>
  );
};
