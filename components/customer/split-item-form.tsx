"use client";

import { useEffect, useId, useRef, useState } from "react";
import { BUTTON } from "@/components/ui/styles";
import { useApi } from "@/hooks/use-restaurant";
import { allocateCents, itemTotal } from "@/lib/billing";
import { formatCents } from "@/lib/money";
import { MAX_PARTS, draftFromItem, draftToShares, setParts, splittableTabs } from "@/lib/split";
import type { OrderItem, Tab } from "@/types/domain";

type Props = {
  item: OrderItem;
  /** Comandas da mesa; `mine` marca a do celular (na tela da equipe, nenhuma). */
  tabs: (Pick<Tab, "id" | "customerName" | "status"> & { mine?: boolean })[];
  /** Comanda que pediu o item, no celular do cliente: o servidor exige que ela fique na divisão. */
  ownerTabId?: string;
  /** Rota da equipe: quem usa a tela pode também passar o item inteiro para outra comanda. */
  staffPath?: string;
  onDone: (saved: boolean) => void;
};

/**
 * Divide um item entre comandas da mesa. Cada comanda marcada entra com 1 parte;
 * mais partes servem para quem comeu mais (ex.: o casal fica com 2 de 3). Serve ao cliente, na
 * conta dele, e à equipe, em "Ver comanda" (com `staffPath`).
 */
export const SplitItemForm = ({ item, tabs, ownerTabId, staffPath, onDone }: Props) => {
  const apiRequest = useApi();
  const keepsOwnerId = useId();
  const options = splittableTabs(tabs);
  const [draft, setDraft] = useState(() => draftFromItem(item, options));
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  // partes e valor de quem mudou, para o leitor de tela ("Bia: 2 partes, R$ 13,00")
  const [status, setStatus] = useState("");
  const firstBox = useRef<HTMLInputElement>(null);

  // o formulário abre no lugar do "Dividir": o foco entra nele
  useEffect(() => {
    firstBox.current?.focus();
  }, []);

  const shares = draftToShares(draft, options);
  const amounts = shares.length > 0 ? allocateCents(itemTotal(item), shares.map((share) => share.parts)) : [];
  const amountOf = (tabId: string) => amounts[shares.findIndex((share) => share.tabId === tabId)];
  const blocked = saving || shares.length === 0;

  const change = (tabId: string, parts: number) => {
    const next = setParts(draft, tabId, parts);
    setDraft(next);
    const nextShares = draftToShares(next, options);
    const nextAmounts =
      nextShares.length > 0 ? allocateCents(itemTotal(item), nextShares.map((share) => share.parts)) : [];
    const describe = ({ tabId: id, parts: count }: { tabId: string; parts: number }, index: number) =>
      `${options.find((tab) => tab.id === id)?.customerName}: ${count} ${count === 1 ? "parte" : "partes"}, ${formatCents(nextAmounts[index] ?? 0)}`;
    setStatus(nextShares.length > 0 ? `${nextShares.map(describe).join("; ")}.` : "Nenhuma comanda marcada.");
  };

  const save = async () => {
    if (blocked) return;
    setSaving(true);
    setMessage("");
    const response = await apiRequest(staffPath ?? `/api/customer/items/${item.id}/shares`, { method: "POST", body: { shares } });
    setSaving(false);
    if (response.ok) onDone(true);
    else setMessage(response.message);
  };

  return (
    <fieldset className="mt-3 flex min-w-0 flex-col gap-3 rounded-xl border border-border p-3">
      <legend className="px-1 text-sm font-semibold">
        {staffPath ? `Com quem fica ${item.nameSnapshot}?` : `Dividir ${item.nameSnapshot} com…`}
      </legend>
      {staffPath && (
        <p className="text-sm text-muted">
          Marque quem divide. Para passar o item inteiro, deixe marcada só a comanda que fica com ele.
        </p>
      )}
      <ul className="flex flex-col gap-2">
        {options.map((tab, index) => {
          const parts = draft[tab.id] ?? 0;
          const name = tab.mine ? `${tab.customerName} (você)` : tab.customerName;
          // Quem pediu fica na divisão, mesmo com outra comanda deste celular marcada: passar o item
          // inteiro para outra comanda é com o garçom.
          const locked = tab.id === ownerTabId && parts > 0;
          return (
            <li key={tab.id} className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex min-h-11 items-center gap-3">
                {/* travada com `aria-disabled` (e não `disabled`): continua focável e diz por quê */}
                <input
                  ref={index === 0 ? firstBox : undefined}
                  type="checkbox"
                  className="size-5 accent-accent aria-disabled:opacity-60"
                  checked={parts > 0}
                  aria-disabled={locked || undefined}
                  aria-describedby={locked ? keepsOwnerId : undefined}
                  onChange={(event) => {
                    if (!locked) change(tab.id, event.target.checked ? 1 : 0);
                  }}
                />
                <span>{name}</span>
              </label>
              {parts > 0 && (
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <button
                    type="button"
                    className={`${BUTTON.icon} size-9`}
                    aria-label={`Uma parte a menos para ${tab.customerName}`}
                    aria-disabled={parts <= 1}
                    onClick={() => parts > 1 && change(tab.id, parts - 1)}
                  >
                    −
                  </button>
                  <span className="min-w-14 text-center">
                    {parts} {parts === 1 ? "parte" : "partes"}
                  </span>
                  <button
                    type="button"
                    className={`${BUTTON.icon} size-9`}
                    aria-label={`Uma parte a mais para ${tab.customerName}`}
                    aria-disabled={parts >= MAX_PARTS}
                    onClick={() => parts < MAX_PARTS && change(tab.id, parts + 1)}
                  >
                    +
                  </button>
                  <span className="min-w-20 text-right font-semibold">{formatCents(amountOf(tab.id) ?? 0)}</span>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {ownerTabId && (draft[ownerTabId] ?? 0) > 0 && (
        <p id={keepsOwnerId} className="text-sm text-muted">
          Quem pediu o item fica na divisão. Para passar o item inteiro para outra pessoa, chame o garçom.
        </p>
      )}
      <p role="status" className="sr-only">
        {status}
      </p>
      {options.length === 1 && (
        <p className="text-sm text-muted">
          {staffPath
            ? "Só há uma comanda em aberto na mesa. Abra outra para dividir ou passar o item."
            : "Só há uma comanda na mesa. Quem está sem celular pode ganhar uma em “+ Nova comanda”, no topo da tela."}
        </p>
      )}
      {shares.length === 0 && <p className="text-sm text-muted">Marque pelo menos uma comanda.</p>}
      {message && (
        <p className="text-sm font-medium text-danger" role="alert">
          {message}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={BUTTON.primary} aria-disabled={blocked} onClick={() => void save()}>
          {saving ? "Salvando…" : "Salvar divisão"}
        </button>
        <button type="button" className={BUTTON.ghost} onClick={() => onDone(false)}>
          Cancelar
        </button>
      </div>
    </fieldset>
  );
};
