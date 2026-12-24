"use client";

import { useId, useRef, useState } from "react";
import { CartBar } from "@/components/customer/cart-bar";
import { CartView } from "@/components/customer/cart-view";
import { MenuList } from "@/components/customer/menu-list";
import { BUTTON, CARD } from "@/components/ui/styles";
import { useFocusAfter } from "@/hooks/use-focus-after";
import type { StaffOrder } from "@/hooks/use-staff-order";
import { cartAnnouncement, cartReducer, type CartAction } from "@/lib/cart";
import { cn } from "@/lib/cn";
import { canOrder } from "@/lib/transitions";
import type { Tab } from "@/types/domain";
import type { Menu } from "@/types/store";

type Props = {
  menu: Menu;
  /** Some se a mesa fechou enquanto o pedido era montado. */
  target: { tab: Tab; tableLabel: string } | null;
  order: StaffOrder;
};

/** A equipe lança um pedido numa comanda: cardápio compacto, conferência e envio direto para o preparo. */
export const PlaceOrder = ({ menu, target, order }: Props) => {
  const titleId = useId();
  const content = useRef<HTMLDivElement>(null);
  const focusAfter = useFocusAfter();
  const [reviewing, setReviewing] = useState(false);
  const [cartStatus, setCartStatus] = useState("");

  const back = (
    <button type="button" className={cn(BUTTON.smallGhost, "-ml-4 self-start")} onClick={order.close}>
      ← Voltar às mesas
    </button>
  );

  if (!target) {
    return (
      <section aria-labelledby={titleId} className="flex flex-col gap-4">
        {back}
        <div className={cn(CARD, "p-6 text-center")}>
          <h2 id={titleId} tabIndex={-1} className="text-xl font-bold">
            Esta mesa já foi fechada
          </h2>
          <p className="mt-2 text-muted">O pedido não foi enviado.</p>
        </div>
      </section>
    );
  }

  const { tab, tableLabel } = target;
  const cart = order.draftOf(tab.id);

  const change = (action: CartAction) => {
    order.change(tab.id, action);
    if (action.type === "add" || action.type === "decrement") {
      setCartStatus(cartAnnouncement(cartReducer(cart, action), action.menuItemId, menu.items));
    }
  };

  const review = (next: boolean) => {
    setReviewing(next);
    setCartStatus("");
    window.scrollTo({ top: 0 });
    focusAfter(() => content.current?.querySelector<HTMLElement>("h2"));
  };

  return (
    <section aria-labelledby={titleId} className="mx-auto flex w-full max-w-xl flex-col gap-4 pb-20">
      {back}
      <h2 id={titleId} tabIndex={-1} className="text-2xl font-bold wrap-break-word">
        Pedido de {tab.customerName} · {tableLabel}
      </h2>
      <p role="status" className="sr-only">
        {cartStatus}
      </p>
      <div ref={content}>
        {reviewing ? (
          <CartView
            title="Confira o pedido"
            menu={menu}
            cart={cart}
            dispatch={change}
            tabName={tab.customerName}
            needsApproval={false}
            sending={order.sending}
            message={canOrder(tab) ? order.message : "Esta comanda não aceita novos pedidos. Volte às mesas para reabri-la."}
            onSend={() => void order.send(tab, `${tab.customerName} (${tableLabel})`)}
            onBack={() => review(false)}
          />
        ) : (
          <MenuList menu={menu} cart={cart} dispatch={change} compact />
        )}
      </div>
      {!reviewing && <CartBar cart={cart} menu={menu} onReview={() => review(true)} className="bottom-18 md:bottom-4" />}
    </section>
  );
};
