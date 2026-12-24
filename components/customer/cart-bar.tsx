"use client";

import { BUTTON } from "@/components/ui/styles";
import { useFixedBar } from "@/hooks/use-fixed-bar";
import { cartCount, cartTotal, type Cart } from "@/lib/cart";
import { cn } from "@/lib/cn";
import { formatCents } from "@/lib/money";
import type { Menu } from "@/types/store";

type Props = {
  cart: Cart;
  menu: Menu;
  onReview: () => void;
  /** Onde a barra fica: acima da barra de abas de cada tela. */
  className: string;
};

/** Botão fixo com a contagem e o total do carrinho; some com o carrinho vazio. */
export const CartBar = ({ cart, menu, onReview, className }: Props) => {
  // o foco do teclado não fica escondido atrás dela
  const bar = useFixedBar("bottom");
  const count = cartCount(cart);
  if (count === 0) return null;
  return (
    <div ref={bar} className={cn("fixed inset-x-0 z-20 px-4", className)}>
      <div className="mx-auto max-w-xl">
        <button type="button" className={cn(BUTTON.primary, "w-full")} onClick={onReview}>
          <span className="flex-1 text-left">Ver pedido ({count})</span>
          <span>{formatCents(cartTotal(cart, menu.items))}</span>
        </button>
      </div>
    </div>
  );
};
