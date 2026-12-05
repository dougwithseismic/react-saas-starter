/*
 * The cart drawer (PRD 93, part B), loaded when it first opens: slides in from the right over any page
 * when something's added or the header's cart button is pressed, with the
 * items, what's wrong with any of them, the subtotal and Checkout. On a
 * phone it fills the screen. Escape, the close button or the shade close
 * it; Tab stays inside while it's open. Without Stripe it works the same,
 * labelled as a preview, and Checkout opens checkout's preview (PRD 104).
 */
import { cartReady, checkoutPath, shopPath } from "@repo/contracts";
import { useRouter, useRouterState } from "@tanstack/react-router";
import { ShoppingBag, X } from "lucide-react";
import { type KeyboardEvent, useEffect, useId, useRef } from "react";
import { wrapTab } from "../../site/kit/focus";
import { useScrollLock } from "../../site/scroll-lock";
import {
  CartDiscount,
  CartInstalments,
  CartLines,
  CartNote,
  CartProblems,
  CartTotals,
} from "./lines";
import { PreviewLabel } from "./preview-label";
import { useCart } from "./queries";
import { closeCart, leaveCart, useCartDrawer } from "./state";
import "../../site/kit/site.css";
import "../store.css";
import "./cart.css";

export default function CartDrawer() {
  const id = useId();
  const router = useRouter();
  const panel = useRef<HTMLDivElement>(null);
  const { added, notice } = useCartDrawer();
  const cart = useCart();
  useScrollLock(true);
  useEffect(() => panel.current?.focus(), []);
  // Going to another page (a product's link, Back) closes it.
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const openedOn = useRef(pathname);
  useEffect(() => {
    if (pathname !== openedOn.current) leaveCart();
  }, [pathname]);
  // Escape closes it wherever focus is: a stepper's button that has just
  // turned disabled drops focus to the page.
  useEffect(() => {
    const onEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      closeCart();
    };
    document.addEventListener("keydown", onEscape);
    return () => document.removeEventListener("keydown", onEscape);
  }, []);
  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Tab")
      wrapTab(
        event,
        event.currentTarget,
        "a[href], button:not([disabled]), textarea, [tabindex='-1'][data-panel]",
      );
  };
  const data = cart.data;
  const ready = data
    ? cartReady(data) && (data.checkout || data.checkoutPreview)
    : false;
  const go = (href: string) => {
    leaveCart();
    void router.navigate({ href });
  };
  return (
    <div className="site ct-layer" data-cart-drawer="">
      <button
        type="button"
        className="ct-shade"
        aria-label="Close cart"
        tabIndex={-1}
        onClick={closeCart}
      />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        className="ct-panel"
        tabIndex={-1}
        data-panel=""
        onKeyDown={onKey}
      >
        <header className="ct-bar">
          <h2 id={`${id}-title`} className="ct-heading">
            Your cart
            {data && data.count > 0 && (
              <span className="ct-count">{data.count}</span>
            )}
          </h2>
          <button
            type="button"
            className="ct-close"
            aria-label="Close cart"
            onClick={closeCart}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </header>
        {added && (
          <p className="ct-added" role="status">
            {notice ?? "Added to your cart."}
          </p>
        )}
        {cart.isPending ? (
          <div className="ct-scroll" aria-busy="true">
            <div className="ct-skeleton" />
            <div className="ct-skeleton" />
          </div>
        ) : cart.isError || !data ? (
          <div className="ct-empty">
            <p>Your cart didn't load.</p>
            <button
              type="button"
              className="site-btn ct-small"
              data-variant="dark"
              onClick={() => void cart.refetch()}
            >
              Try again
            </button>
          </div>
        ) : data.lines.length === 0 ? (
          <div className="ct-empty">
            <ShoppingBag size={32} aria-hidden="true" />
            <p className="t-lg">Your cart is empty</p>
            <button
              type="button"
              className="site-btn"
              data-variant="dark"
              onClick={() => go(shopPath)}
            >
              Shop now
            </button>
          </div>
        ) : (
          <>
            <div className="ct-scroll">
              <CartProblems cart={data} />
              <CartLines cart={data} added={added} onNavigate={leaveCart} />
              <CartNote cart={data} />
              <CartInstalments cart={data} />
              <CartDiscount cart={data} />
            </div>
            <footer className="ct-foot">
              <CartTotals cart={data} />
              {data.checkoutPreview ? (
                <PreviewLabel id={`${id}-preview`} />
              ) : (
                !data.checkout && (
                  <p className="ct-fine" role="note">
                    This shop isn't taking payments online yet.
                  </p>
                )
              )}
              <button
                type="button"
                className="site-btn ct-checkout"
                disabled={!ready}
                aria-describedby={
                  data.checkoutPreview ? `${id}-preview` : undefined
                }
                onClick={() => go(checkoutPath)}
              >
                Checkout
              </button>
              <button
                type="button"
                className="ct-link ct-center"
                onClick={closeCart}
              >
                Continue shopping
              </button>
            </footer>
          </>
        )}
      </div>
    </div>
  );
}
