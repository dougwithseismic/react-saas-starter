/*
 * The cart as a page (/cart): the drawer's items and totals with room to
 * breathe, for a link to the cart from anywhere (an email, the header on a
 * phone without the drawer). Without Stripe, labelled as a preview, its
 * Checkout opens checkout's preview (PRD 104).
 */
import { cartReady, checkoutPath, shopPath } from "@repo/contracts";
import { ShoppingBag } from "lucide-react";
import { useId } from "react";
import { StoreFrame } from "./frame";
import {
  CartDiscount,
  CartInstalments,
  CartLines,
  CartNote,
  CartProblems,
  CartTotals,
} from "./lines";
import { CartLink } from "./link";
import { PreviewLabel } from "./preview-label";
import { useCart } from "./queries";

export default function CartPage() {
  const previewId = useId();
  const cart = useCart();
  const data = cart.data;
  const describedBy = data?.checkoutPreview ? previewId : undefined;
  return (
    <StoreFrame>
      <div className="ck-page">
        <h1 className="ck-title">Your cart</h1>
        {cart.isPending ? (
          <div aria-busy="true">
            <div className="ct-skeleton" />
            <div className="ct-skeleton" />
          </div>
        ) : !data ? (
          <div className="ck-state">
            <p>Your cart didn't load.</p>
            <button
              type="button"
              className="site-btn"
              data-variant="dark"
              onClick={() => void cart.refetch()}
            >
              Try again
            </button>
          </div>
        ) : data.lines.length === 0 ? (
          <div className="ck-state">
            <ShoppingBag size={32} aria-hidden="true" />
            <p className="t-lg">Your cart is empty.</p>
            <CartLink href={shopPath} className="site-btn" data-variant="dark">
              Shop now
            </CartLink>
          </div>
        ) : (
          <div className="ck-grid">
            {/* Items first, so a phone reads them before the totals. */}
            <div>
              <CartProblems cart={data} />
              <CartLines cart={data} />
              <CartNote cart={data} />
            </div>
            <aside className="ck-aside ck-card" aria-label="Summary">
              <CartInstalments cart={data} />
              <CartDiscount cart={data} />
              <CartTotals cart={data} />
              {data.checkoutPreview && <PreviewLabel id={previewId} />}
              {data.checkout || data.checkoutPreview ? (
                cartReady(data) ? (
                  <CartLink
                    href={checkoutPath}
                    className="site-btn ct-checkout"
                    aria-describedby={describedBy}
                  >
                    Checkout
                  </CartLink>
                ) : (
                  <button
                    type="button"
                    className="site-btn ct-checkout"
                    disabled
                    aria-describedby={describedBy}
                  >
                    Checkout
                  </button>
                )
              ) : (
                <p className="ct-fine" role="note">
                  This shop isn't taking payments online yet.
                </p>
              )}
              <CartLink href={shopPath} className="ct-link ct-center">
                Continue shopping
              </CartLink>
            </aside>
          </div>
        )}
      </div>
    </StoreFrame>
  );
}
