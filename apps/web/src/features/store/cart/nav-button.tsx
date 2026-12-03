/*
 * The header's cart button (PRD 93, part B): shown once this browser has
 * something in the cart, with how many. Not on the checkout pages, nor in
 * the editor. The nav block draws it beside search.
 */
import { checkoutPath } from "@repo/contracts";
import { useRouterState } from "@tanstack/react-router";
import { ShoppingBag } from "lucide-react";
import { useEditing } from "../../site/kit/editable";
import { useCart, useCartHint } from "./queries";
import { openCart } from "./state";
import "./buttons.css";

export function NavCartButton() {
  const editing = useEditing();
  const hint = useCartHint();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const onCheckout = pathname.startsWith(checkoutPath);
  // The real count, once the hint says there's a cart to ask about.
  const cart = useCart(hint > 0 && !editing && !onCheckout);
  const count = cart.data?.count ?? hint;
  if (editing || onCheckout || count === 0) return null;
  return (
    <button
      type="button"
      className="nav-search nav-cart"
      data-spot="store"
      aria-label={`Cart, ${count} ${count === 1 ? "item" : "items"}`}
      aria-haspopup="dialog"
      onClick={(event) => openCart({ from: event.currentTarget })}
    >
      <ShoppingBag size={20} aria-hidden="true" />
      <span className="nav-cart-count" aria-hidden="true">
        {count > 99 ? "99+" : count}
      </span>
    </button>
  );
}
