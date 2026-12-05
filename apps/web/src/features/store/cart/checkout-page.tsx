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
  shopPath,
} from "@repo/contracts";
import type { Stripe } from "@stripe/stripe-js";
// The pure entry: Stripe.js loads when checkout asks for it, never on
// import, so the preview (and a shop without Stripe) never fetches it.
import { loadStripe } from "@stripe/stripe-js/pure";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState } from "react";
import { ApiError } from "../../../lib/auth-client";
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

/**
 * One Stripe instance per key, as Stripe asks: each mounts its own frame.
 * Fetched early, then used by the form and every restart.
 */
const stripes = new Map<string, Promise<Stripe | null>>();
function stripeFor(key: string) {
  let stripe = stripes.get(key);
  if (!stripe) {
    stripe = loadStripe(key);
    stripes.set(key, stripe);
    // One that didn't load is fetched again next time.
    stripe.catch(() => stripes.delete(key));
  }
  return stripe;
}

function StripeForm({ session }: { session: CheckoutSession }) {
  const host = useRef<HTMLDivElement>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let destroy: (() => void) | null = null;
    let gone = false;
    setLoading(true);
    setFailed(false);
    stripeFor(session.publishableKey)
      .then((stripe) => {
        if (!stripe) throw new Error("Stripe.js didn't load");
        return stripe.createEmbeddedCheckoutPage({
          clientSecret: session.clientSecret,
        });
      })
      .then((form) => {
        if (gone) return form.destroy();
        destroy = () => form.destroy();
        if (host.current) form.mount(host.current);
        setLoading(false);
      })
      .catch(() => !gone && setFailed(true));
    return () => {
      gone = true;
      destroy?.();
    };
  }, [session.clientSecret, session.publishableKey]);
  if (failed)
    return (
      <p className="ck-error" role="alert">
        The payment form didn't load. Check your connection and reload the page.
      </p>
    );
  return (
    <div ref={host} className="ck-form" data-loading={loading || undefined} />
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
  // Checkout takes payments: fetch Stripe.js now, beside the session the
  // form waits for (the preview never does).
  const publishableKey = details?.enabled ? details.publishableKey : null;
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
      });
      settle(next.cart);
      setSession(next);
      // Meta's InitiateCheckout (PRD 103), for the first form this visit.
      if (!initiated.current) {
        initiated.current = true;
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
  // With no country to ask for, the form opens on its own.
  const autoStarted = useRef(false);
  useEffect(() => {
    if (!ready || needsCountry || autoStarted.current) return;
    autoStarted.current = true;
    void start(null);
  });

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
            {missing.length > 0 && <ConnectStripe missing={missing} />}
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
