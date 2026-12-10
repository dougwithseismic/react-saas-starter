/*
 * Where buying mounts (PRD 93). Add to cart puts the combination picked in
 * the cart and opens the drawer on it; Buy now puts it in and goes straight
 * to checkout. Without Stripe's keys the store either shows its checkout
 * preview (PRD 104, part B: both work, checkout is labelled and can't be
 * paid through, and so is this) or neither shows. ProductDetails works out
 * how buying works once and renders this under the quantity. A bundle goes
 * in with the buyer's picks for its items (PRD 93, part D1).
 */
import {
  type BundleChoices,
  checkoutPath,
  type PublicProduct,
  type PublicVariant,
} from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { type ReactNode, useId, useState } from "react";
import { ApiError } from "../../../lib/auth-client";
import { PreviewLabel } from "../cart/preview-label";
import { checkoutInfoOptions, useCartActions } from "../cart/queries";
import { openCart } from "../cart/state";
import "../cart/buttons.css";

/**
 * Buying works and checkout takes payments; works, as a preview; is hidden;
 * or isn't known yet (the quantity stays, the buttons wait).
 */
export type PurchaseMode = "on" | "preview" | "off" | "unknown";

/** What the server said with the product: checkout on, its preview, or neither. */
export function purchaseModeOf(known: {
  checkout?: boolean;
  checkoutPreview?: boolean;
}): PurchaseMode | null {
  if (known.checkout === undefined) return null;
  if (known.checkout) return "on";
  return known.checkoutPreview ? "preview" : "off";
}

/**
 * How buying works for a product. The server sends it with the product (a
 * product's own page, or the product a block on another page shows), so
 * the first HTML has the buttons; without it, this asks checkout.
 */
export function usePurchaseMode(
  editing: boolean,
  known: PurchaseMode | null,
): PurchaseMode {
  const info = useQuery({
    ...checkoutInfoOptions,
    enabled: known === null && !editing,
  });
  if (editing) return "on";
  if (known) return known;
  if (!info.data) return "unknown";
  return purchaseModeOf({
    checkout: info.data.enabled,
    checkoutPreview: info.data.checkoutPreview,
  }) as PurchaseMode;
}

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
  mode: PurchaseMode;
  /** A bundle's picks for its items. */
  choices?: BundleChoices;
};

const failure = (error: unknown) =>
  error instanceof ApiError && error.status < 500
    ? error.message
    : "That didn't go in the cart. Try again.";

/**
 * Putting the picked combination in the cart: Add to cart opens the drawer
 * on it, Buy now goes on to checkout. The buttons use it, and so do the
 * page's Add to cart and Buy now links (PRD 156) through the Buy box.
 */
export function useCartPut({
  variant,
  quantity,
  editing,
  choices,
}: Pick<PurchaseProps, "variant" | "quantity" | "editing" | "choices">) {
  const router = useRouter();
  const { add } = useCartActions();
  const [busy, setBusy] = useState<"add" | "buy" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const put = async (how: "add" | "buy", from: HTMLElement) => {
    if (!variant || editing || busy) return;
    setBusy(how);
    setError(null);
    try {
      const change = await add.mutateAsync({
        variantId: variant.id,
        quantity,
        ...(choices ? { choices } : {}),
      });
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
  return { busy, error, put };
}

export function ProductPurchase({
  available,
  editing,
  mode,
  cart,
}: Pick<PurchaseProps, "available" | "editing" | "mode"> & {
  /** The box's `useCartPut`: its links put things in too. */
  cart: ReturnType<typeof useCartPut>;
}): ReactNode {
  const labelId = useId();
  const { busy, error, put } = cart;
  if (mode === "off" || mode === "unknown") return null;

  const disabled = !editing && (!available || busy !== null);
  // In the preview each button says so to a screen reader, as the label does.
  const describedBy = mode === "preview" ? labelId : undefined;
  return (
    <div className="st-buy">
      <div className="st-buy-row">
        <button
          type="button"
          className="site-btn"
          data-variant="outline-dark"
          disabled={disabled}
          aria-busy={busy === "add" || undefined}
          aria-describedby={describedBy}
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
          aria-describedby={describedBy}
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
      {mode === "preview" && <PreviewLabel id={labelId} />}
    </div>
  );
}
