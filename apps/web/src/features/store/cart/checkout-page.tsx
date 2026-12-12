/*
 * Checkout (/checkout, PRD 93 part B): where it ships, when the store has
 * shipping zones, then Stripe's embedded form beside the order. The order is
 * created pending when the form opens; only Stripe's webhook marks it paid.
 * Without Stripe's keys, while the store shows its preview (PRD 104), the
 * same layout holds a disabled lookalike of the form, labelled, and nothing
 * starts: no session, order or payment.
 */
import {
  type CheckoutSession,
  cartChangedCode,
  cartPath,
  cartReady,
  formatPrice,
  minorToMajor,
  shopPath,
} from "@repo/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState } from "react";
import { analytics } from "../../../lib/analytics";
import { pushDataLayerEvent } from "../../../lib/analytics-datalayer";
import { ApiError } from "../../../lib/auth-client";
import { checkoutVisit } from "../../../lib/visit";
import { trackMeta } from "../../feeds/pixel";
import { StoreFrame } from "./frame";
import {
  CartDiscount,
  CartInstalments,
  CartProblems,
  ChargedIn,
  CheckoutBump,
  DiscountRows,
} from "./lines";
import { CartLink } from "./link";
import { paywallSale } from "./paywall-return";
import { ConnectStripe, PreviewForm, PreviewNotice } from "./preview";
import {
  cartKey,
  checkoutInfoOptions,
  startCheckout,
  useCart,
  useCartActions,
} from "./queries";
import { EmbeddedStripe, stripeFor } from "./stripe-form";

function StripeForm({ session }: { session: CheckoutSession }) {
  return (
    <EmbeddedStripe
      clientSecret={session.clientSecret}
      publishableKey={session.publishableKey}
      checkoutUrl={session.checkoutUrl}
    />
  );
}

export default function CheckoutPage() {
  const id = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const client = useQueryClient();
  const cart = useCart();
  const info = useQuery(checkoutInfoOptions);
  const { settle } = useCartActions();
  const [country, setCountry] = useState("");
  const [chosen, setChosen] = useState<string | null>(null);
  const [session, setSession] = useState<CheckoutSession | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const data = cart.data;
  const details = info.data;
  const needsCountry = Boolean(data?.shipping && details?.countries);
  // Checkout's layout without Stripe: shown, labelled, never started.
  const preview = Boolean(
    details && !details.enabled && details.checkoutPreview,
  );
  // An admin's, while checkout is off: the settings Stripe still needs.
  const missing = details?.missing ?? [];
  // Arriving from the drawer leaves focus nowhere: start it at the top.
  useEffect(() => {
    if (document.activeElement === document.body)
      heading.current?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    if (details?.country && !country) setCountry(details.country);
  }, [details?.country, country]);
  // Checkout takes payments on Stripe: fetch Stripe.js now, beside the session
  // the form waits for (hosted MoR checkouts and previews never load Stripe.js).
  const publishableKey =
    details?.enabled && details.mode !== "hosted"
      ? details.publishableKey
      : null;
  useEffect(() => {
    if (publishableKey) void stripeFor(publishableKey).catch(() => null);
  }, [publishableKey]);

  const initiated = useRef(false);
  const start = async (shipTo: string | null) => {
    setStarting(true);
    setError(null);
    try {
      // A paywall's Buy sent them (PRD 94, part C): paid, it's that
      // paywall's conversion.
      const fromPaywall = paywallSale();
      const next = await startCheckout({
        ...(shipTo ? { country: shipTo } : {}),
        pageUrl: window.location.href,
        ...(fromPaywall ? { paywall: fromPaywall } : {}),
        // Where the sale came from (PRD 147, part C3).
        visit: checkoutVisit(),
      });
      settle(next.cart);
      setSession(next);
      // Meta's InitiateCheckout (PRD 103) + GTM dataLayer begin_checkout (PRD 162).
      if (!initiated.current) {
        initiated.current = true;
        const value = minorToMajor(next.cart.subtotal, next.cart.currency);
        pushDataLayerEvent(
          "store.checkout_started",
          {
            order: next.orderId,
            amount: next.cart.subtotal,
            currency: next.cart.currency,
            items: next.cart.lines.reduce((sum, l) => sum + l.quantity, 0),
          },
          {
            eventId: `checkout:${next.orderId}`,
            allowed: analytics.sending(),
            ecommerce: {
              currency: next.cart.currency.toUpperCase(),
              ...(value !== undefined ? { value } : {}),
              items: next.cart.lines.map((line) => ({
                item_id: line.variantId,
                item_name: line.title,
                ...(line.variantTitle
                  ? { item_variant: line.variantTitle }
                  : {}),
                ...(minorToMajor(line.unitPrice, next.cart.currency) !==
                undefined
                  ? { price: minorToMajor(line.unitPrice, next.cart.currency) }
                  : {}),
                quantity: line.quantity,
              })),
            },
          },
        );
        void trackMeta({
          name: "InitiateCheckout",
          orderId: next.orderId,
          pageUrl: window.location.href,
        });
      }
    } catch (caught) {
      if (caught instanceof ApiError && caught.code === cartChangedCode) {
        await client.invalidateQueries({ queryKey: cartKey });
        setError(
          "Your cart changed while you were away. Check it and carry on.",
        );
      } else
        setError(
          caught instanceof Error ? caught.message : "Payment couldn't start.",
        );
      setChosen(null);
    } finally {
      setStarting(false);
    }
  };

  // A code applied or removed, the order bump ticked (PRD 126, part A1),
  // or instalments chosen or not, after the form opened: the open
  // session has the old terms, so start a fresh one (the newest session
  // wins).
  const restart = () => {
    if (!session) return;
    const shipTo = session.country;
    setSession(null);
    void start(shipTo);
  };

  const ready = Boolean(data && details?.enabled && cartReady(data));
  const isHosted = details?.mode === "hosted";
  const startRef = useRef(start);
  startRef.current = start;
  // With embedded checkout and no country to ask for, open the form on its own.
  // Hosted MoR checkouts wait for the shopper to click "Continue to payment" so
  // they can review their order, apply discount codes, and avoid a Back-button trap.
  const autoStarted = useRef(false);
  useEffect(() => {
    if (!ready || needsCountry || isHosted || autoStarted.current) return;
    autoStarted.current = true;
    void startRef.current(null);
  }, [ready, needsCountry, isHosted]);

  const body = () => {
    if (cart.isPending || info.isPending)
      return <div className="ck-form" data-loading="" aria-busy="true" />;
    // A failed load isn't an empty cart or a shop that's closed: say so.
    if (cart.isError || info.isError)
      return (
        <div className="ck-state" role="alert">
          <p className="t-lg">Checkout didn't load.</p>
          <p>Check your connection and try again. Your cart is safe.</p>
          <button
            type="button"
            className="site-btn"
            data-variant="dark"
            onClick={() => {
              if (cart.isError) void cart.refetch();
              if (info.isError) void info.refetch();
            }}
          >
            Try again
          </button>
        </div>
      );
    if (!details?.enabled && !preview)
      return (
        <div className="ck-state">
          <p className="t-lg">This shop isn't taking payments online yet.</p>
          <CartLink href={shopPath} className="site-btn" data-variant="dark">
            Back to the shop
          </CartLink>
        </div>
      );
    if (!data || data.lines.length === 0)
      return (
        <div className="ck-state">
          <p className="t-lg">Your cart is empty.</p>
          <CartLink href={shopPath} className="site-btn" data-variant="dark">
            Shop now
          </CartLink>
        </div>
      );
    if (!cartReady(data)) return <CartProblems cart={data} />;
    if (preview && details)
      return (
        <PreviewForm
          cart={data}
          country={details.country ?? details.countries?.[0]?.code ?? "GB"}
          labelId={`${id}-preview`}
        />
      );
    if (session) return <StripeForm session={session} />;
    if (needsCountry && !chosen && details)
      return (
        <form
          className="ck-card ck-step"
          onSubmit={(event) => {
            event.preventDefault();
            if (!country) return;
            setChosen(country);
            void start(country);
          }}
        >
          <label htmlFor={`${id}-country`} className="st-label block">
            Where should we send it?
          </label>
          <select
            id={`${id}-country`}
            className="ck-select"
            value={country}
            required
            onChange={(event) => setCountry(event.target.value)}
          >
            <option value="" disabled>
              Choose a country
            </option>
            {details.countries?.map((option) => (
              <option key={option.code} value={option.code}>
                {option.name}
              </option>
            ))}
          </select>
          <button
            type="submit"
            className="site-btn"
            disabled={!country || starting}
          >
            {starting ? "Starting…" : "Continue to payment"}
          </button>
        </form>
      );
    if (isHosted && !needsCountry)
      return (
        <div className="ck-card ck-step">
          <p className="st-label block">Ready to pay?</p>
          <p className="ct-fine">
            Review your order and apply any discount codes on the right, then
            continue to our secure hosted checkout.
          </p>
          <button
            type="button"
            className="site-btn"
            data-variant="dark"
            disabled={starting}
            onClick={() => void start(null)}
          >
            {starting ? "Starting…" : "Continue to payment"}
          </button>
        </div>
      );
    return <div className="ck-form" data-loading="" aria-busy="true" />;
  };

  const shown = session?.cart ?? data;
  // The preview's notice, over a cart with something in it.
  const notice = preview && Boolean(data?.lines.length);
  return (
    <StoreFrame>
      <div className="ck-page">
        <h1 ref={heading} className="ck-title" tabIndex={-1}>
          Checkout
        </h1>
        {(notice || missing.length > 0) && (
          <div className="ck-preview-top">
            {notice && <PreviewNotice labelId={`${id}-preview`} />}
            {missing.length > 0 && (
              <ConnectStripe missing={missing} provider={details?.provider} />
            )}
          </div>
        )}
        {error && (
          <div className="ck-error" role="alert">
            <p>{error}</p>
            {!chosen && !needsCountry && (
              <button
                type="button"
                className="site-btn ct-small"
                data-variant="dark"
                onClick={() => void start(null)}
              >
                Try again
              </button>
            )}
          </div>
        )}
        <div className="ck-grid">
          <div>
            {session?.notices.map((notice) => (
              <p key={notice} className="ck-notice" role="status">
                {notice}
              </p>
            ))}
            {session?.country && needsCountry && (
              <p className="ck-ship">
                Shipping to{" "}
                {
                  details?.countries?.find((c) => c.code === session.country)
                    ?.name
                }
                {session.rates.length > 0 &&
                  `: from ${formatPrice(session.rates[0]?.amount ?? 0, session.cart.currency)}`}
                .{" "}
                <button
                  type="button"
                  className="ct-link"
                  onClick={() => {
                    setSession(null);
                    setChosen(null);
                  }}
                >
                  Change
                </button>
              </p>
            )}
            {body()}
          </div>
          {shown && shown.lines.length > 0 && (
            <aside className="ck-aside ck-card" aria-label="Your order">
              <details className="ck-summary" open>
                <summary className="ck-summary-toggle">
                  Your order ·{" "}
                  {shown.instalments?.chosen
                    ? `${formatPrice(shown.instalments.price, shown.currency)} today`
                    : formatPrice(shown.subtotal, shown.currency)}
                </summary>
                <ul className="ct-lines">
                  {shown.lines.map((line) => (
                    <li key={line.variantId} className="ct-row">
                      <span>
                        {line.title}
                        {line.variantTitle ? `, ${line.variantTitle}` : ""} ×{" "}
                        {line.quantity}
                      </span>
                      <span>{formatPrice(line.total, shown.currency)}</span>
                    </li>
                  ))}
                </ul>
                <p className="ct-row ck-subtotal">
                  <span>Subtotal</span>
                  <span>{formatPrice(shown.subtotal, shown.currency)}</span>
                </p>
                <DiscountRows cart={shown} />
                <ChargedIn currency={shown.currency} />
              </details>
              {data && (
                <CheckoutBump cart={data} busy={starting} onChange={restart} />
              )}
              {data && !starting && (
                <>
                  <CartInstalments cart={data} onChange={restart} />
                  <CartDiscount cart={data} onChange={restart} />
                </>
              )}
              <CartLink href={cartPath} className="ct-link">
                Edit cart
              </CartLink>
            </aside>
          )}
        </div>
      </div>
    </StoreFrame>
  );
}
