"use client";

import { useRef, useState } from "react";
import { useApi } from "@/hooks/use-restaurant";
import type { StaffRole } from "@/lib/api/identity";
import { cartReducer, cartToLines, type Cart, type CartAction } from "@/lib/cart";
import { newRequestId } from "@/lib/request-id";
import type { Tab } from "@/types/domain";

const EMPTY_CART: Cart = [];

/**
 * Pedidos que a equipe lança e comandas que ela abre. Cada comanda tem o próprio rascunho, guardado
 * fora da aba Mesas: quem para no meio para atender outra coisa volta e continua de onde estava.
 */
export const useStaffOrder = (role: Extract<StaffRole, "waiter" | "manager">, refresh: () => Promise<void>) => {
  const apiRequest = useApi();
  const [tabId, setTabId] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Cart>>({});
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState("");
  const [notice, setNotice] = useState("");
  const running = useRef(false);
  // id de cada pedido, guardado até o servidor confirmar: reenviar depois de uma queda não duplica
  const requestIds = useRef(new Map<string, string>());

  const draftOf = (id: string) => drafts[id] ?? EMPTY_CART;

  const open = (id: string) => {
    setTabId(id);
    setMessage("");
    setNotice("");
  };

  const close = () => {
    setTabId(null);
    setMessage("");
  };

  const change = (id: string, action: CartAction) =>
    setDrafts((current) => ({ ...current, [id]: cartReducer(current[id] ?? EMPTY_CART, action) }));

  const send = async (tab: Pick<Tab, "id">, where: string) => {
    if (running.current) return;
    running.current = true;
    setSending(true);
    setMessage("");
    const lines = draftOf(tab.id);
    const requestId = requestIds.current.get(tab.id) ?? newRequestId();
    requestIds.current.set(tab.id, requestId);
    try {
      const response = await apiRequest(`/api/staff/orders?role=${role}`, {
        method: "POST",
        body: { tabId: tab.id, lines: cartToLines(lines), requestId },
      });
      // confirmado, ou o anterior já tinha chegado com outros itens: o próximo envio é outro pedido
      if (response.ok || response.error === "order_already_sent") requestIds.current.delete(tab.id);
      if (response.ok) change(tab.id, { type: "sent", lines });
      else setMessage(response.message);
      await refresh();
      if (!response.ok) return;
      setNotice(`Pedido de ${where} enviado para o preparo.`);
      // quem já voltou às mesas e abriu outra comanda enquanto este ia continua nela
      setTabId((current) => (current === tab.id ? null : current));
    } finally {
      running.current = false;
      setSending(false);
    }
  };

  /** Abre a comanda e devolve o id dela, ou a mensagem do que deu errado. */
  const createTab = async (input: { sessionId: string; customerName: string; peopleCount: number; requestId: string }) => {
    setNotice("");
    const response = await apiRequest<Tab>(`/api/staff/tabs?role=${role}`, { method: "POST", body: input });
    await refresh();
    return response.ok ? { ok: true as const, tab: response.data } : { ok: false as const, message: response.message };
  };

  /** Outra pessoa vai entrar neste aparelho: os rascunhos de quem saiu não ficam para ela. */
  const reset = () => {
    close();
    setNotice("");
    setDrafts({});
    requestIds.current.clear();
  };

  return { tabId, draftOf, sending, message, notice, open, close, change, send, createTab, reset, clearNotice: () => setNotice("") };
};

export type StaffOrder = ReturnType<typeof useStaffOrder>;
