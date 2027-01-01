"use client";

import { useId, useReducer, useRef, useState } from "react";
import { BillView } from "@/components/customer/bill-view";
import { CallWaiter } from "@/components/customer/call-waiter";
import { CartBar } from "@/components/customer/cart-bar";
import { CartView } from "@/components/customer/cart-view";
import { CreateTabForm } from "@/components/customer/create-tab-form";
import { MenuList } from "@/components/customer/menu-list";
import { OrdersList } from "@/components/customer/orders-list";
import { StaleNotice } from "@/components/ui/stale-notice";
import { ALERT, BUTTON, EYEBROW, SELECT } from "@/components/ui/styles";
import { VenueMap } from "@/components/venue-map";
import type { CustomerData } from "@/hooks/use-customer-view";
import { useFixedBar } from "@/hooks/use-fixed-bar";
import { useFocusAfter } from "@/hooks/use-focus-after";
import { useApi } from "@/hooks/use-restaurant";
import { cartAnnouncement, cartReducer, cartToLines, type CartAction } from "@/lib/cart";
import { newRequestId } from "@/lib/request-id";
import { canOrder } from "@/lib/transitions";
import { TabBar } from "@/components/ui/tab-bar";
import { BellIcon, ReceiptIcon, UtensilsIcon, WalletIcon } from "@/components/ui/icons";

type Section = "menu" | "cart" | "orders" | "bill" | "call" | "map" | "new-tab";

type Props = {
  data: CustomerData;
  refresh: () => Promise<void>;
  /** Desde quando a tela está sem resposta do servidor (`useCustomerView`). */
  staleSince?: number | null;
};

export const CustomerHome = ({ data, refresh, staleSince }: Props) => {
  const mapTitleId = useId();
  const apiRequest = useApi();
  const { view, menu } = data;
  const myTabs = view.tabs.filter((tab) => tab.mine);
  const [section, setSection] = useState<Section>("menu");
  const [cart, dispatch] = useReducer(cartReducer, []);
  const [chosenTabId, setChosenTabId] = useState(myTabs[0]?.id ?? "");
  const [sending, setSending] = useState(false);
  // id do pedido deste carrinho, guardado até o servidor confirmar: reenviar depois de uma queda
  // de rede não cria outro. Vive o mesmo que o carrinho, que também some ao recarregar a página
  const requestId = useRef<string | null>(null);
  const [busyItemId, setBusyItemId] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [notice, setNotice] = useState("");
  /** O que não deu certo fora do carrinho (cancelar um item). */
  const [problem, setProblem] = useState("");
  // o que mudou no carrinho, só para o leitor de tela ("Chope: 2 no pedido. Total R$ 26,00.")
  const [cartStatus, setCartStatus] = useState("");
  const main = useRef<HTMLElement>(null);
  const focusAfter = useFocusAfter();
  // cabeçalho grudado: o foco do teclado não fica escondido atrás dele
  const header = useFixedBar("top");

  /** O título da seção aberta (`<h2>` ou o `<h1>` do formulário), que recebe o foco ao trocar de seção. */
  const sectionHeading = () => {
    const heading = main.current?.querySelector<HTMLElement>("h1, h2");
    if (heading && !heading.hasAttribute("tabindex")) heading.tabIndex = -1;
    return heading;
  };

  const changeCart = (action: CartAction) => {
    dispatch(action);
    if (action.type !== "add" && action.type !== "decrement") return;
    const next = cartReducer(cart, action);
    if (next !== cart) setCartStatus(cartAnnouncement(next, action.menuItemId, menu.items));
  };

  // A comanda escolhida pode ter sido fechada (conta pedida, paga): cai na primeira que aceita pedido.
  const activeTab =
    myTabs.find((tab) => tab.id === chosenTabId && canOrder(tab)) ?? myTabs.find((tab) => canOrder(tab)) ?? myTabs[0];

  const send = async () => {
    if (!activeTab) return;
    setSending(true);
    setMessage("");
    requestId.current ??= newRequestId();
    const response = await apiRequest("/api/customer/orders", {
      method: "POST",
      body: { tabId: activeTab.id, lines: cartToLines(cart), requestId: requestId.current },
    });
    setSending(false);
    // confirmado, ou o anterior já tinha chegado com outros itens: o próximo envio é outro pedido
    if (response.ok || response.error === "order_already_sent") requestId.current = null;
    if (!response.ok) {
      setMessage(response.message);
      await refresh();
      return;
    }
    // `cart` é o que foi neste envio; o que entrou no carrinho enquanto ele ia continua lá
    dispatch({ type: "sent", lines: cart });
    // A confirmação pendente já aparece na lista de pedidos; aqui basta dizer que foi.
    go("orders", true);
    setNotice("Pedido enviado!");
    await refresh();
  };

  const cancel = async (itemId: string) => {
    setBusyItemId(itemId);
    setNotice("");
    setProblem("");
    const response = await apiRequest(`/api/customer/items/${itemId}/status`, {
      method: "POST",
      body: { to: "canceled" },
    });
    setBusyItemId(null);
    if (response.ok) setNotice("Item cancelado.");
    else setProblem(response.message);
    await refresh();
    // o "Cancelar" do item some: o foco vai para o título dos pedidos
    focusAfter(sectionHeading);
  };

  /**
   * Troca de seção. Com `moveFocus`, o foco vai para o título da seção nova: é o caso de quando
   * o botão que abriu some junto com a seção antiga ("Ver pedido", "Enviar pedido", "Voltar").
   * Pela barra de abas o foco fica na própria aba, que continua na tela.
   */
  const go = (next: Section, moveFocus = false) => {
    setNotice("");
    setProblem("");
    setMessage("");
    setCartStatus("");
    setSection(next);
    // Cada seção começa do topo, senão o carrinho abre no meio da rolagem do cardápio.
    window.scrollTo({ top: 0 });
    if (moveFocus) focusAfter(sectionHeading);
  };

  return (
    <div className="flex flex-1 flex-col pb-40 md:pb-24">
      <header ref={header} className="sticky top-0 z-10 border-b border-border bg-background/85 backdrop-blur-lg">
        <div className="mx-auto flex w-full max-w-xl flex-wrap items-center justify-between gap-2 px-4 py-3">
          <div>
            <p className={EYEBROW}>{view.restaurant.name}</p>
            <div className="flex items-baseline gap-3">
              <h1 className="text-2xl leading-tight font-bold">{view.table.label}</h1>
              {view.mapSpots.length > 0 && (
                <button
                  type="button"
                  className="min-h-11 text-sm font-semibold text-accent underline-offset-2 hover:underline"
                  aria-current={section === "map" ? "page" : undefined}
                  onClick={() => go("map", true)}
                >
                  Onde fica?
                </button>
              )}
            </div>
          </div>
          {myTabs.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              {/* o select só escolhe a comanda: abrir outra é um botão, para as setas não trocarem de tela */}
              <label className="flex items-center gap-2 text-sm">
                <span className="text-muted">Comanda</span>
                <select
                  className={SELECT}
                  value={activeTab?.id}
                  onChange={(event) => setChosenTabId(event.target.value)}
                >
                  {myTabs.map((tab) => (
                    <option key={tab.id} value={tab.id} disabled={!canOrder(tab)}>
                      {tab.customerName}
                      {canOrder(tab) ? "" : " (fechada)"}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className={BUTTON.smallGhost}
                aria-current={section === "new-tab" ? "page" : undefined}
                onClick={() => go("new-tab", true)}
              >
                + Nova comanda
              </button>
            </div>
          )}
        </div>
        <StaleNotice since={staleSince} />
      </header>

      <main ref={main} id="conteudo" className="mx-auto w-full max-w-xl flex-1 px-4 py-5">
        {/* as regiões existem antes das mensagens, para o leitor de tela anunciá-las */}
        <div role="status">
          {notice && (
            <p className="mb-4 rounded-2xl bg-success-soft p-3 text-sm font-medium text-success">{notice}</p>
          )}
        </div>
        {problem && (
          <p role="alert" className={`${ALERT.danger} mb-4`}>
            {problem}
          </p>
        )}
        <p role="status" className="sr-only">
          {cartStatus}
        </p>
        {section === "menu" && <MenuList menu={menu} cart={cart} dispatch={changeCart} />}
        {section === "cart" && (
          <CartView
            menu={menu}
            cart={cart}
            dispatch={changeCart}
            tabName={activeTab?.customerName ?? ""}
            needsApproval={activeTab ? !activeTab.approved : false}
            sending={sending}
            message={activeTab && canOrder(activeTab) ? message : "Esta comanda não aceita novos pedidos."}
            onSend={() => void send()}
            onBack={() => go("menu", true)}
          />
        )}
        {section === "orders" && (
          <OrdersList
            view={view}
            etas={view.etas}
            etaReceivedAt={data.receivedAt}
            busyItemId={busyItemId}
            onCancel={(id) => void cancel(id)}
            onBrowse={() => go("menu", true)}
          />
        )}
        {section === "bill" && <BillView view={view} refresh={refresh} />}
        {section === "map" && (
          <section className="flex flex-col gap-4" aria-labelledby={mapTitleId}>
            <h2 id={mapTitleId} tabIndex={-1} className="text-xl font-bold">
              Mapa do salão
            </h2>
            <VenueMap spots={view.mapSpots} tables={[view.table]} highlightTableId={view.table.id} />
          </section>
        )}
        {section === "call" && <CallWaiter view={view} tabId={activeTab?.id} refresh={refresh} />}
        {section === "new-tab" && (
          <CreateTabForm
            mode="other"
            onCancel={() => go("menu", true)}
            onCreated={async (tab) => {
              await refresh();
              setChosenTabId(tab.id);
              go("menu", true);
              setNotice(`Comanda de ${tab.customerName} aberta. Os próximos pedidos vão para ela.`);
            }}
          />
        )}
      </main>

      {section === "menu" && <CartBar cart={cart} menu={menu} onReview={() => go("cart", true)} className="bottom-16 md:bottom-20" />}

      <TabBar
        current={section === "cart" || section === "new-tab" || section === "map" ? "menu" : section}
        onSelect={go}
        items={[
          { id: "menu", label: "Cardápio", icon: UtensilsIcon },
          {
            id: "orders",
            label: "Pedidos",
            icon: ReceiptIcon,
            hint: view.items.some((item) => item.status === "ready" || item.status === "picked_up") ? "a caminho!" : undefined,
          },
          { id: "bill", label: "Conta", icon: WalletIcon },
          {
            id: "call",
            label: "Chamar",
            icon: BellIcon,
            hint: view.calls.some((call) => call.status === "acknowledged") ? "vindo!" : undefined,
          },
        ]}
      />
    </div>
  );
};
