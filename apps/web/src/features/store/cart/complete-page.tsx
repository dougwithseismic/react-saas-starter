/*
 * After Stripe's form (/checkout/complete?session=…): waits for the webhook
 * to mark the order paid (a second or two, polled), then thanks the buyer
 * with the order's number, items, totals and address. A course or a page
 * bought on its own links to itself (PRD 94, part C), and a purchase made
 * from a paywall offers the way back to the page it was on. A payment plan
 * (PRD 126) says what was paid today and the payments still to come. An
 * event's tickets (PRD 147, part B1) link to each one's page.
 */
import {
  addressLines,
  eventsPath,
  firstPeriodTitle,
  formatPrice,
  minorToMajor,
  orderPaid,
  shopPath,
} from "@repo/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouterState } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { analytics } from "../../../lib/analytics";
import { pushDataLayerEvent } from "../../../lib/analytics-datalayer";
import { trackMetaPurchase } from "../../feeds/pixel";
import { CheckoutLicenses } from "../../licenses/buyer-keys";
import { StoreFrame } from "./frame";
import { markOrdered } from "./hints";
import { CartLink } from "./link";
import { type PaywallReturn, takePaywallReturn } from "./paywall-return";
import { cartKey, orderOptions } from "./queries";

const pollFor = 60_000;

export default function CompletePage() {
  const client = useQueryClient();
  const sessionId = useRouterState({
    select: (s) => {
      const value = (s.location.search as { session?: unknown }).session;
      return typeof value === "string" ? value : "";
    },
  });
  const opened = useRef(Date.now());
  // Read once, on the client: the page a paywall sent them from.
  const [back, setBack] = useState<PaywallReturn | null>(null);
  // Development runs effects twice: the second finds it taken, so it only
  // ever sets what it found.
  useEffect(() => {
    const taken = takePaywallReturn();
    if (taken) setBack(taken);
  }, []);
  // Past a minute the page stops asking; it says so instead of spinning on.
  const [late, setLate] = useState(false);
  const [round, setRound] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: Check again restarts the wait
  useEffect(() => {
    const timer = window.setTimeout(() => setLate(true), pollFor);
    return () => window.clearTimeout(timer);
  }, [round]);
  const order = useQuery({
    ...orderOptions(sessionId),
    enabled: Boolean(sessionId),
    refetchInterval: (query) => {
      const status = query.state.data?.status;
      const waiting =
        !status || status === "pending" || status === "processing";
      return waiting && Date.now() - opened.current < pollFor ? 1500 : false;
    },
  });
  const data = order.data;
  const paid = data ? orderPaid(data.status) : false;
  useEffect(() => {
    if (!paid) return;
    void client.invalidateQueries({ queryKey: cartKey });
    // For overlay rules: a first-order offer stops showing (PRD 95, part C).
    markOrdered();
  }, [paid, client]);
  // Meta's Purchase (PRD 103) + GTM dataLayer purchase (PRD 162, deduped per session).
  useEffect(() => {
    if (!paid || !data) return;
    void trackMetaPurchase(sessionId);
    const key = `dl-purchase:${sessionId}`;
    try {
      if (!sessionId || sessionStorage.getItem(key)) return;
      const value = minorToMajor(data.total, data.currency);
      const pushed = pushDataLayerEvent(
        "store.purchased",
        {
          order: data.id,
          amount: data.total,
          currency: data.currency,
          items: data.items.reduce((sum, item) => sum + item.quantity, 0),
        },
        {
          eventId: `purchase:${data.id}`,
          allowed: analytics.sending(),
          ecommerce: {
            transaction_id: data.id,
            currency: data.currency.toUpperCase(),
            ...(value !== undefined ? { value } : {}),
            items: data.items.map((item) => ({
              item_id: item.slug ?? item.title,
              item_name: item.title,
              ...(item.variantTitle ? { item_variant: item.variantTitle } : {}),
              ...(minorToMajor(item.unitPrice, data.currency) !== undefined
                ? { price: minorToMajor(item.unitPrice, data.currency) }
                : {}),
              quantity: item.quantity,
            })),
          },
        },
      );
      if (pushed) sessionStorage.setItem(key, "1");
    } catch {
      /* Tracking never interrupts confirmation. */
    }
  }, [paid, data, sessionId]);

  const body = () => {
    if (!sessionId || order.isError)
      return (
        <div className="ck-state">
          <p className="t-lg">We couldn't find that order.</p>
          <CartLink href={shopPath} className="site-btn" data-variant="dark">
            Back to the shop
          </CartLink>
        </div>
      );
    if (late && (!data || data.status === "pending"))
      return (
        <div className="ck-state" role="status">
          <p className="t-lg">This is taking longer than usual.</p>
          <p>
            If your payment went through, we'll email your receipt. You can
            check again or close this page.
          </p>
          <button
            type="button"
            className="site-btn"
            data-variant="dark"
            onClick={() => {
              setLate(false);
              opened.current = Date.now();
              setRound((count) => count + 1);
              void order.refetch();
            }}
          >
            Check again
          </button>
        </div>
      );
    if (!data || data.status === "pending")
      return (
        <div className="ck-state" role="status">
          <span className="ck-spinner" aria-hidden="true" />
          <p className="t-lg">Confirming your payment…</p>
        </div>
      );
    // Tickets that need the host's yes (part B2b): the card is only
    // authorised until they answer.
    if (
      data.status === "processing" &&
      data.items.some((item) =>
        item.tickets?.some((ticket) => ticket.status === "pending"),
      )
    )
      return (
        <div className="ck-state" role="status">
          <p className="t-lg">Your request is with the host.</p>
          <p>
            Your card is authorised, not charged. If they say yes, it's charged
            and your tickets are emailed to you; if they say no, the hold is
            released. We've emailed you the details. You can close this page.
          </p>
        </div>
      );
    if (data.status === "processing")
      return (
        <div className="ck-state" role="status">
          <p className="t-lg">Your payment is processing.</p>
          <p>We'll email you as soon as it clears. You can close this page.</p>
        </div>
      );
    if (data.status === "failed" || data.status === "expired")
      return (
        <div className="ck-state" role="alert">
          <p className="t-lg">
            {data.status === "failed"
              ? "Your payment didn't go through."
              : "This checkout expired."}
          </p>
          {data.items.every((item) => item.kind === "ticket") ? (
            <>
              <p>You haven't been charged, and the tickets went back.</p>
              <CartLink
                href={eventsPath}
                className="site-btn"
                data-variant="dark"
              >
                Back to the events
              </CartLink>
            </>
          ) : (
            <>
              <p>You haven't been charged. Your cart is still here.</p>
              <CartLink
                href="/checkout"
                className="site-btn"
                data-variant="dark"
              >
                Try again
              </CartLink>
            </>
          )}
        </div>
      );
    return (
      <div className="ck-card">
        <p className="t-lg" role="status">
          Thank you. Order #{data.number} is confirmed.
        </p>
        {data.email && (
          <p className="ct-fine">A receipt is on its way to {data.email}.</p>
        )}
        <ul className="ct-lines" aria-label="Items">
          {data.items.map((item) => (
            <li key={`${item.title}-${item.variantTitle}`} className="ct-row">
              <span>
                {item.title}
                {item.variantTitle ? `, ${item.variantTitle}` : ""} ×{" "}
                {item.quantity}
                {item.bump && (
                  <span className="ct-includes">Added at checkout</span>
                )}
                {item.href && (
                  <span className="ct-includes">
                    <a href={item.href}>
                      {item.kind === "page" ? "Read it now" : "Open the course"}
                    </a>
                  </span>
                )}
                {item.tickets?.length ? (
                  <span className="ct-includes">
                    {item.tickets.some((ticket) => ticket.status === "valid")
                      ? "Emailed to each person with its QR code: "
                      : item.tickets.every((ticket) => ticket.status === "void")
                        ? "These tickets are void: the event sold out first, so your payment is being refunded."
                        : "Your tickets are on their way by email."}
                    {item.tickets
                      .filter((ticket) => ticket.href || ticket.passedOn)
                      .map((ticket, at) => (
                        // biome-ignore lint/suspicious/noArrayIndexKey: fixed order
                        <span key={at}>
                          {at > 0 ? ", " : ""}
                          {ticket.href ? (
                            <a href={ticket.href}>{ticket.name}'s ticket</a>
                          ) : (
                            `a ${ticket.tier} ticket, passed to someone else`
                          )}
                        </span>
                      ))}
                  </span>
                ) : null}
                {item.includes?.length ? (
                  <span className="ct-includes">
                    With{" "}
                    {item.includes
                      .map((part) =>
                        part.kind === "course"
                          ? `${part.title} (on your account)`
                          : part.kind === "plan"
                            ? `${part.title} (on your workspace)`
                            : part.variantTitle
                              ? `${part.title}, ${part.variantTitle}`
                              : part.title,
                      )
                      .join("; ")}
                  </span>
                ) : null}
              </span>
              <span>{formatPrice(item.total, data.currency)}</span>
            </li>
          ))}
        </ul>
        <div className="ct-totals">
          {data.firstPeriod && (
            <p className="ct-row">
              <span>{firstPeriodTitle(data.firstPeriod.plan)}</span>
              <span>{formatPrice(data.firstPeriod.amount, data.currency)}</span>
            </p>
          )}
          <p className="ct-row">
            <span>Subtotal</span>
            <span>{formatPrice(data.subtotal, data.currency)}</span>
          </p>
          {data.discount > 0 && (
            <p className="ct-row">
              <span>Discount</span>
              <span>−{formatPrice(data.discount, data.currency)}</span>
            </p>
          )}
          {data.shippingRate && (
            <p className="ct-row">
              <span>Shipping ({data.shippingRate})</span>
              <span>{formatPrice(data.shipping, data.currency)}</span>
            </p>
          )}
          {data.tax > 0 && (
            <p className="ct-row">
              <span>{data.pricesIncludeTax ? "Tax included" : "Tax"}</span>
              <span>{formatPrice(data.tax, data.currency)}</span>
            </p>
          )}
          <p className="ct-row">
            <strong>{data.plan ? "Paid today" : "Total"}</strong>
            <strong>{formatPrice(data.total, data.currency)}</strong>
          </p>
          {data.plan && data.plan.paid < data.plan.payments && (
            <p className="ct-fine">
              Then {data.plan.payments - data.plan.paid} monthly payment
              {data.plan.payments - data.plan.paid === 1 ? "" : "s"} of{" "}
              {formatPrice(data.plan.amount, data.currency)}, taken from the
              same card. Each one shows in your account, under Orders.
            </p>
          )}
        </div>
        {/* License keys (PRD 150): the ones this order made, with Copy. */}
        {paid && <CheckoutLicenses sessionId={sessionId} />}
        {data.shippingAddress && (
          <address className="ck-address" aria-label="Sent to">
            {addressLines(data.shippingAddress).map((line) => (
              <span key={line}>{line}</span>
            ))}
          </address>
        )}
        <div className="ck-actions">
          {back && paid ? (
            <a href={back.path} className="site-btn" data-variant="dark">
              Back to {back.title}
            </a>
          ) : (
            <CartLink href={shopPath} className="site-btn" data-variant="dark">
              Keep shopping
            </CartLink>
          )}
        </div>
      </div>
    );
  };

  return (
    <StoreFrame>
      <div className="ck-page">
        <h1 className="ck-title">Your order</h1>
        {body()}
      </div>
    </StoreFrame>
  );
}
