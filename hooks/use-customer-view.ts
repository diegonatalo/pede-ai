"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useFeed } from "@/hooks/use-feed";
import { useApi } from "@/hooks/use-restaurant";
import type { Api } from "@/lib/api-client";
import type { OrderEta } from "@/lib/kitchen-eta";
import type { CustomerView } from "@/lib/views";
import type { Menu } from "@/types/store";

export type CustomerData = {
  /** `etas`: previsão de saída de cada pedido com itens na cozinha, em minutos a partir de `receivedAt`. */
  view: CustomerView & { lastSeq: number; etas?: Record<string, OrderEta> };
  menu: Menu;
  /** Quando a leitura chegou (relógio do aparelho): a previsão conta a partir daqui. */
  receivedAt: number;
};

type ViewResponse = { state: "guest" } | { state: "closed" } | ({ state: "ready"; menu?: Menu } & CustomerData["view"]);

/** O cardápio que o celular já tem e o `lastSeq` da leitura em que ele estava em dia. */
type KnownMenu = { menu: Menu; seq: number };

export type CustomerState =
  | { status: "loading" }
  /** Ainda não entrou numa mesa (ou o cookie venceu). */
  | { status: "guest" }
  /** A mesa em que estava foi fechada. */
  | { status: "closed" }
  | { status: "ready"; data: CustomerData }
  | { status: "error"; message: string };

/**
 * Lê a mesa e diz qual é o próximo estado, a partir do atual. O cardápio vem junto só quando mudou
 * desde `known`: a mesa muda a toda hora, e ele, quase nunca.
 */
const load = async (
  apiRequest: Api,
  known: { current: KnownMenu | null },
): Promise<(current: CustomerState) => CustomerState> => {
  const view = await apiRequest<ViewResponse>(known.current ? `/api/customer?menuAfter=${known.current.seq}` : "/api/customer");
  if (view.ok && view.data.state === "guest") return () => ({ status: "guest" });
  if (view.ok && view.data.state === "closed") return () => ({ status: "closed" });
  if (view.ok && view.data.state === "ready") {
    const { menu = known.current?.menu, ...ready } = view.data;
    if (menu) {
      known.current = { menu, seq: ready.lastSeq };
      const receivedAt = Date.now();
      return () => ({ status: "ready", data: { view: ready, menu, receivedAt } });
    }
  }
  const message = view.ok ? "Recarregue a página." : view.message;
  // Falha momentânea com dados na tela: mantém o que já tem e tenta no próximo ciclo.
  return (current) => (current.status === "ready" ? current : { status: "error", message });
};

/** Mesa e cardápio do cliente, atualizados pelo polling do feed. */
export const useCustomerView = () => {
  const apiRequest = useApi();
  const [state, setState] = useState<CustomerState>({ status: "loading" });
  const knownMenu = useRef<KnownMenu | null>(null);

  const refresh = useCallback(async () => {
    setState(await load(apiRequest, knownMenu));
  }, [apiRequest]);

  useEffect(() => {
    // A primeira leitura só acontece no navegador, onde está o cookie do aparelho.
    let active = true;
    // outro restaurante, outro cardápio
    knownMenu.current = null;
    void load(apiRequest, knownMenu).then((next) => {
      if (active) setState(next);
    });
    return () => {
      active = false;
    };
  }, [apiRequest]);

  const lastSeq = state.status === "ready" ? state.data.view.lastSeq : 0;
  const staleSince = useFeed(state.status === "ready" ? "/api/customer/feed" : null, lastSeq, refresh);

  return { state, refresh, staleSince };
};
