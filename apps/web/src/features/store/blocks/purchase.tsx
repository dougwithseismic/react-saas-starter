/*
 * Where buying mounts (PRD 93). Add to cart puts the combination picked in
 * the cart and opens the drawer on it; Buy now puts it in and goes straight
 * to checkout. Without Stripe's keys the store either shows its checkout
 * preview (PRD 104, part B: both work, checkout is labelled and can't be
 * paid through, and so is this) or neither shows. ProductDetails renders
 * it once, under the quantity.
 */
import {
  checkoutPath,
  type PublicProduct,
  type PublicVariant,
} from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";
import { ApiError } from "../../../lib/auth-client";
import { useSite } from "../../site/kit/editable";
import { PreviewLabel } from "../cart/preview-label";
import { checkoutInfoOptions, useCartActions } from "../cart/queries";
import { openCart } from "../cart/state";
import "../cart/buttons.css";

export type PurchaseProps = {
  product: PublicProduct;
  /** The combination picked; null while an option has no value. */
  variant: PublicVariant | null;
  quantity: number;
  currency: string;
  /** Whether that combination can be bought now: offered, and in stock or sold when out. */
  available: boolean;
  /** In the editor: show what's there without acting on it. */
  editing: boolean;
};

/** Buying works and checkout takes payments; works, as a preview; or is hidden. */
export type PurchaseMode = "on" | "preview" | "off";

/**
 * How buying works here. A product's own page knows from the site's data
 * (so the server draws the buttons); a product shown on another page asks.
 */
export function usePurchaseMode(editing: boolean): PurchaseMode {
  const { store } = useSite();
  const known = store?.checkout;
  const info = useQuery({
    ...checkoutInfoOptions,
    enabled: known === undefined && !editing,
  });
  if (editing) return "on";
  if (known !== undefined)
    return known ? "on" : store?.checkoutPreview ? "preview" : "off";
  if (!info.data) return "off";
  return info.data.enabled ? "on" : info.data.preview ? "preview" : "off";
}

const failure = (error: unknown) =>
  error instanceof ApiError && error.status < 500
    ? error.message
    : "That didn't go in the cart. Try again.";

export function ProductPurchase({
  variant,
  quantity,
  available,
  editing,
}: PurchaseProps): ReactNode {
  const mode = usePurchaseMode(editing);
  const router = useRouter();
  const { add } = useCartActions();
  const [busy, setBusy] = useState<"add" | "buy" | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (mode === "off") return null;

  const put = async (how: "add" | "buy", from: HTMLElement) => {
    if (!variant || editing || busy) return;
    setBusy(how);
    setError(null);
    try {
      const change = await add.mutateAsync({ variantId: variant.id, quantity });
      if (how === "buy" && !change.notice) {
        await router.navigate({ to: checkoutPath });
        return;
      }
      openCart({ from, added: variant.id, notice: change.notice });
    } catch (caught) {
      setError(failure(caught));
    } finally {
      setBusy(null);
    }
  };

  const disabled = !editing && (!available || busy !== null);
  return (
    <div className="st-buy">
      <div className="st-buy-row">
        <button
          type="button"
          className="site-btn"
          data-variant="outline-dark"
          disabled={disabled}
          aria-busy={busy === "add" || undefined}
          onClick={(event) => void put("add", event.currentTarget)}
        >
          {busy === "add" ? "Adding…" : "Add to cart"}
        </button>
        <button
          type="button"
          className="site-btn"
          data-variant="dark"
          disabled={disabled}
          aria-busy={busy === "buy" || undefined}
          onClick={(event) => void put("buy", event.currentTarget)}
        >
          {busy === "buy" ? "One moment…" : "Buy now"}
        </button>
      </div>
      {error && (
        <p className="st-buy-error" role="alert">
          {error}
        </p>
      )}
      {mode === "preview" && <PreviewLabel />}
    </div>
  );
}
