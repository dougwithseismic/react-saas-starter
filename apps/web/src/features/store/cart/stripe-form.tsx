/*
 * Stripe's embedded checkout form, for the store's checkout and an event's
 * tickets (PRD 147, part B): mounted from a session's client secret, torn
 * down when it changes or the form goes.
 */
import type { Stripe } from "@stripe/stripe-js";
// The pure entry: Stripe.js loads when checkout asks for it, never on
// import, so the preview (and a shop without Stripe) never fetches it.
import { loadStripe } from "@stripe/stripe-js/pure";
import { useEffect, useRef, useState } from "react";
import "./cart.css";

/**
 * One Stripe instance per key, as Stripe asks: each mounts its own frame.
 * Fetched early, then used by the form and every restart.
 */
const stripes = new Map<string, Promise<Stripe | null>>();
export function stripeFor(key: string) {
  let stripe = stripes.get(key);
  if (!stripe) {
    stripe = loadStripe(key);
    stripes.set(key, stripe);
    // One that didn't load is fetched again next time.
    stripe.catch(() => stripes.delete(key));
  }
  return stripe;
}

/** Validates that an external checkout redirect URL uses HTTPS (or localhost HTTP in dev). */
export function isSafeCheckoutUrl(
  rawUrl: string | null | undefined,
): rawUrl is string {
  if (!rawUrl) return false;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === "https:") return true;
    return (
      parsed.protocol === "http:" &&
      (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")
    );
  } catch {
    return false;
  }
}

export function EmbeddedStripe({
  clientSecret,
  publishableKey,
  checkoutUrl,
}: {
  clientSecret: string;
  publishableKey: string;
  /** Hosted checkout URL for Paddle, Lemon Squeezy, or Whop (PRD 180/181). */
  checkoutUrl?: string;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const safeCheckoutUrl = isSafeCheckoutUrl(checkoutUrl) ? checkoutUrl : null;
  useEffect(() => {
    if (checkoutUrl) {
      setLoading(false);
      if (!safeCheckoutUrl) {
        setFailed(true);
        return;
      }
      window.location.assign(safeCheckoutUrl);
      return;
    }
    if (!publishableKey || !clientSecret) {
      setFailed(true);
      setLoading(false);
      return;
    }
    let destroy: (() => void) | null = null;
    let gone = false;
    setLoading(true);
    setFailed(false);
    stripeFor(publishableKey)
      .then((stripe) => {
        if (!stripe) throw new Error("Stripe.js didn't load");
        return stripe.createEmbeddedCheckoutPage({ clientSecret });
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
  }, [clientSecret, publishableKey, checkoutUrl, safeCheckoutUrl]);
  if (safeCheckoutUrl) {
    return (
      <div className="ck-card ck-step">
        <p>
          Redirecting you to our secure payment provider to finish checkout…
        </p>
        <a
          href={safeCheckoutUrl}
          className="site-btn"
          data-variant="dark"
          rel="noopener noreferrer"
        >
          Continue to payment
        </a>
      </div>
    );
  }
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
