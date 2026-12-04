/*
 * The store's overlay blocks (PRD 95, part C).
 *
 * Free delivery says the order total that ships free where the visitor is
 * (the server works it out from the store's shipping zones), then how far
 * their cart has to go, with a bar that fills, then that it ships free.
 * With no rate that ships free to them, it shows nothing.
 *
 * Discount code shows a code from Store → Discounts, a button that copies
 * it and what it takes off. The server adds the code's terms to the block
 * only while the code works; an overlay whose code doesn't isn't sent at
 * all, so a visitor never sees a dead code.
 *
 * In the editors both show the store's own figures (or say what's
 * missing), and the gallery's previews give them a sample. Their settings
 * are the editor's (editor/store-promo-blocks.tsx).
 */
import type { UserComponent } from "@craftjs/core";
import {
  type Discount,
  type DiscountCodeProps,
  discountCodeDefaults,
  discountTerms,
  type FreeDeliveryProps,
  freeDeliveryDefaults,
  freeDeliveryFor,
  freeDeliveryState,
  type PublicDiscount,
  type ShippingZone,
} from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, type Ref, useEffect, useState } from "react";
import { useHydrated } from "../../../lib/ssr";
import { useBlockRoot, useEditing } from "../../site/kit/editable";
import { visitorOptions } from "../../site/overlays/facts";
import { useCart, useCartHint } from "../cart/queries";
import { adminDiscountsOptions, storeOverviewOptions } from "../queries";
import "./promos.css";

type Reach = { amount: number; currency: string };

/** In the editors: what the block can't show visitors yet, and why. */
function Missing({
  root,
  className,
  children,
}: {
  root: Ref<HTMLDivElement>;
  className: string;
  children: ReactNode;
}) {
  return (
    <div ref={root} className={className}>
      <p className="site-promo-missing t-sm">{children}</p>
    </div>
  );
}

/** The amount that ships free everywhere, or else the lowest of a zone's. */
function editorFreeDelivery(zones: ShippingZone[]) {
  const amounts = zones
    .map((zone) => freeDeliveryFor([zone], null))
    .filter((amount): amount is number => amount !== null);
  return (
    freeDeliveryFor(zones, null) ??
    (amounts.length ? Math.min(...amounts) : null)
  );
}

export const FreeDelivery: UserComponent<
  Partial<FreeDeliveryProps> & {
    /** The gallery's preview: an amount, never saved. */
    sample?: Reach;
  }
> = (given) => {
  const props = { ...freeDeliveryDefaults, ...given };
  const connect = useBlockRoot<HTMLDivElement>();
  const editing = useEditing();
  const hydrated = useHydrated();
  const preview = editing || !!props.sample;
  const live = hydrated && !preview;
  const visitor = useQuery({ ...visitorOptions, enabled: live });
  // Only a browser that has something in its cart asks for it.
  const items = useCartHint();
  const cart = useCart(live && items > 0);
  // The editors show the amount that holds everywhere, or else the lowest
  // a zone has (or say there's none).
  const store = useQuery({
    ...storeOverviewOptions,
    enabled: editing && !props.sample,
  });
  const editorAmount = store.data
    ? editorFreeDelivery(store.data.settings.shippingZones)
    : null;
  const reach: Reach | null =
    props.sample ??
    (editing
      ? store.data && editorAmount !== null
        ? { amount: editorAmount, currency: store.data.settings.currency }
        : null
      : (visitor.data?.freeDelivery ?? null));
  if (!reach) {
    if (!editing || store.isPending) return null;
    return (
      <Missing root={connect} className="site-free-delivery">
        No delivery rate ships free yet, so visitors see nothing. Set a
        free-over amount on a rate in Store → Settings → Checkout.
      </Missing>
    );
  }
  // A preview with no offer to show (the cart reminder's) shows the way.
  const subtotal = preview
    ? props.offer.trim()
      ? null
      : Math.round(reach.amount * 0.6)
    : (cart.data?.subtotal ?? null);
  const state = freeDeliveryState(props, reach, subtotal);
  if (!state.text.trim()) return null;
  return (
    <div ref={connect} className="site-free-delivery" data-stage={state.stage}>
      <p className="site-free-delivery-text t-sm">{state.text}</p>
      {props.bar && state.stage !== "offer" && (
        <div
          className="site-free-delivery-bar"
          role="progressbar"
          aria-label="Towards free delivery"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={
            state.stage === "away" ? Math.round(state.progress * 100) : 100
          }
        >
          <span
            style={{
              width: `${state.stage === "away" ? state.progress * 100 : 100}%`,
            }}
          />
        </div>
      )}
    </div>
  );
};

FreeDelivery.craft = {
  displayName: "Free delivery",
  props: { ...freeDeliveryDefaults },
};

/**
 * Why a code from Store → Discounts doesn't work now, as the server checks
 * it, or null when it does. The store's currency is checked once it's in.
 */
export function discountProblem(
  discount: Discount,
  promotionCodes: boolean,
  storeCurrency?: string,
) {
  if (!promotionCodes)
    return "Discount codes are off in Store → Settings → Checkout";
  if (!discount.active) return "This code is switched off in Store → Discounts";
  if (discount.expiresAt && Date.parse(discount.expiresAt) <= Date.now())
    return "This code has ended";
  if (
    discount.maxRedemptions !== null &&
    discount.used >= discount.maxRedemptions
  )
    return "This code has been used as many times as it can be";
  // An amount or a minimum made before the store's currency changed.
  if (
    storeCurrency &&
    (discount.kind === "amount" || discount.minimum !== null) &&
    discount.currency?.toUpperCase() !== storeCurrency.toUpperCase()
  )
    return "This code is in another currency than the store's";
  return null;
}

/** A code from Store → Discounts as the block shows it. */
export const shownDiscount = (discount: Discount): PublicDiscount => ({
  code: discount.code,
  kind: discount.kind,
  value: discount.value,
  // Only an amount, or a minimum, says money: those have a currency.
  currency: discount.currency ?? "",
  minimum: discount.minimum,
  expiresAt: discount.expiresAt,
});

export const DiscountCode: UserComponent<Partial<DiscountCodeProps>> = (
  given,
) => {
  const props = { ...discountCodeDefaults, ...given };
  const connect = useBlockRoot<HTMLDivElement>();
  const editing = useEditing();
  const lookup = editing && !props.discount && !!props.code;
  const list = useQuery({ ...adminDiscountsOptions, enabled: lookup });
  const store = useQuery({ ...storeOverviewOptions, enabled: lookup });
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(timer);
  }, [copied]);
  const saved = editing
    ? list.data?.discounts.find((each) => each.code === props.code)
    : undefined;
  const discount = props.discount ?? (saved ? shownDiscount(saved) : null);
  if (!discount) {
    if (!editing || (props.code && list.isPending)) return null;
    return (
      <Missing root={connect} className="site-discount-code">
        {props.code
          ? `There's no code called ${props.code} in Store → Discounts any more. Choose another in its settings.`
          : "Choose a code from Store → Discounts in its settings. Until then, visitors don't see this overlay."}
      </Missing>
    );
  }
  const problem =
    saved && list.data
      ? discountProblem(
          saved,
          list.data.promotionCodes,
          store.data?.settings.currency,
        )
      : null;
  const copy = () => {
    void navigator.clipboard
      ?.writeText(discount.code)
      .then(() => setCopied(true))
      .catch(() => undefined);
  };
  return (
    <div ref={connect} className="site-discount-code">
      <div className="site-discount-code-row">
        <code className="site-discount-code-value">{discount.code}</code>
        <button
          type="button"
          className="site-btn site-discount-code-copy"
          data-variant="outline-dark"
          onClick={copy}
        >
          {copied ? "Copied" : props.copyLabel}
        </button>
      </div>
      <p className="site-discount-code-terms t-sm">{discountTerms(discount)}</p>
      <span className="sr-only" role="status">
        {copied ? `${discount.code} copied` : ""}
      </span>
      {problem && (
        <p className="site-promo-missing t-sm">
          {problem}, so visitors don't see this overlay.
        </p>
      )}
    </div>
  );
};

DiscountCode.craft = {
  displayName: "Discount code",
  props: { ...discountCodeDefaults },
};
