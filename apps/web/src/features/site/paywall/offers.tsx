/*
 * A "Bought a product" paywall's offers (PRD 94, part C): each product on
 * the lock that's on sale, with its price and a Buy button. Buy puts it in
 * the cart and goes to checkout, as a course's Buy does; a product whose
 * options the buyer picks opens its own page instead. A page or a course
 * goes on an account, so someone signed out creates one first and comes
 * back. Checkout's page remembers the page the paywall was on, so after
 * paying there's a way back to it, and the paywall, so the paid order
 * counts as its conversion. Nothing here opens the lock: the server does,
 * from the paid order.
 */
import {
  checkoutPath,
  formatPrice,
  type LockOffer,
  productPath,
} from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { useId, useState } from "react";
import { ApiError } from "../../../lib/auth-client";
import { purchaseModeOf } from "../../store/blocks/purchase";
import { rememberPaywallReturn } from "../../store/cart/paywall-return";
import { PreviewLabel } from "../../store/cart/preview-label";
import { useCartActions } from "../../store/cart/queries";
import { lockOffersOptions } from "../../store/queries";
import {
  paywallSaleOf,
  signInHref,
  signUpHref,
  trackClicked,
  useSignedIn,
} from "./actions";
import type { LockInfo } from "./context";

const rememberReturn = (lock: LockInfo, offer: LockOffer) =>
  rememberPaywallReturn(
    { path: lock.path, title: lock.pageTitle },
    paywallSaleOf(lock, [offer.productId]),
  );

function OfferButton({
  offer,
  lock,
  preview,
  signedIn,
  primary,
}: {
  offer: LockOffer;
  lock: LockInfo | null;
  preview: boolean;
  signedIn: boolean;
  primary: boolean;
}) {
  const labelId = useId();
  const router = useRouter();
  const { add } = useCartActions();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const mode = purchaseModeOf(offer);
  const label = `Buy for ${formatPrice(offer.price, offer.currency)}`;
  const variant = primary ? undefined : "outline-dark";
  if (preview || !lock)
    return (
      <button type="button" className="site-btn" data-variant={variant}>
        {label}
      </button>
    );
  if (mode === "off")
    return <p className="site-paywall-billed">Not on sale right now.</p>;
  if (offer.needsAccount && !signedIn)
    return (
      <>
        <a
          href={signUpHref(lock.path)}
          className="site-btn"
          data-variant={variant}
          onClick={(event) =>
            trackClicked(lock, "plan", {
              plan: "product",
              from: event.currentTarget,
            })
          }
        >
          {label}
        </a>
        <p className="site-paywall-billed">
          It goes on your account: create one first, or{" "}
          <a href={signInHref(lock.path)}>sign in</a>.
        </p>
      </>
    );
  // Options or bundle items to pick: its own page.
  if (!offer.variantId)
    return offer.slug ? (
      <a
        href={productPath(offer.slug)}
        className="site-btn"
        data-variant={variant}
        onClick={(event) => {
          rememberReturn(lock, offer);
          trackClicked(lock, "plan", {
            plan: "product",
            from: event.currentTarget,
          });
        }}
      >
        Choose options
      </a>
    ) : null;
  const variantId = offer.variantId;
  async function buy(from: Element) {
    if (!lock) return;
    setBusy(true);
    setProblem(null);
    trackClicked(lock, "plan", { plan: "product", from });
    try {
      await add.mutateAsync({ variantId, quantity: 1 });
      rememberReturn(lock, offer);
      // Already in the cart is fine: checkout is where it's going.
      await router.navigate({ to: checkoutPath });
    } catch (error) {
      setProblem(
        error instanceof ApiError && error.status < 500
          ? error.message
          : "That didn't go in the cart. Try again.",
      );
      setBusy(false);
    }
  }
  return (
    <>
      <button
        type="button"
        className="site-btn"
        data-variant={variant}
        disabled={busy}
        aria-busy={busy || undefined}
        aria-describedby={mode === "preview" ? labelId : undefined}
        onClick={(event) => void buy(event.currentTarget)}
      >
        {busy ? "One moment…" : label}
      </button>
      {problem && (
        <p role="alert" className="site-paywall-problem">
          {problem}
        </p>
      )}
      {mode === "preview" && <PreviewLabel id={labelId} />}
    </>
  );
}

export function ProductOffers({
  ids,
  lock,
  preview,
  connect,
}: {
  ids: readonly string[];
  lock: LockInfo | null;
  preview: boolean;
  connect: (element: HTMLDivElement | null) => void;
}) {
  const { signedIn } = useSignedIn(preview);
  const offers = useQuery({
    ...lockOffersOptions(ids),
    enabled: ids.length > 0,
  });
  const list = offers.data?.offers ?? [];
  if (offers.isPending && ids.length > 0)
    return (
      <div
        ref={connect}
        className="site-paywall-plans"
        data-count="1"
        aria-busy="true"
      />
    );
  if (!list.length)
    return (
      <div ref={connect} className="site-paywall-plans" data-count="1">
        <p className="site-paywall-billed">
          {offers.isError
            ? "What's for sale didn't load. Reload the page to try again."
            : "This isn't on sale right now."}
        </p>
      </div>
    );
  return (
    <div
      ref={connect}
      className="site-paywall-plans"
      data-count={list.length}
      data-products=""
    >
      {list.map((offer, index) => (
        <div key={offer.productId} className="site-paywall-plan">
          <div className="site-paywall-plan-head">
            <span className="site-paywall-plan-name">
              {offer.kind === "page" ? "This page" : offer.title}
            </span>
            <span className="site-paywall-plan-price">
              {offer.compareAtPrice !== null &&
                offer.compareAtPrice > offer.price && (
                  <s className="site-paywall-plan-was">
                    {formatPrice(offer.compareAtPrice, offer.currency)}
                  </s>
                )}
              {formatPrice(offer.price, offer.currency)}
              {offer.kind === "page" ? ", once" : ""}
            </span>
          </div>
          <OfferButton
            offer={offer}
            lock={lock}
            preview={preview}
            signedIn={signedIn}
            primary={index === 0}
          />
        </div>
      ))}
    </div>
  );
}
