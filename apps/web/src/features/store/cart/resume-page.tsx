/*
 * A cart's resume link (PRD 151): /checkout/resume/<token>, from an
 * abandoned checkout's email. Opening it only reads (mail scanners open
 * links too): it shows what comes back at today's prices and stock, and
 * says what's left out and why. "Return to your cart" takes the link (it
 * works once), fills the cart and goes on to checkout.
 */
import {
  type CheckoutResume,
  checkoutEmailButton,
  checkoutResumedSchema,
  checkoutResumeSchema,
  formatPrice,
  recoveryDate,
  shopPath,
} from "@repo/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useParams } from "@tanstack/react-router";
import { useState } from "react";
import { api, post } from "../../../lib/api";
import { StoreFrame } from "./frame";
import { CartLink } from "./link";
import { cartKey } from "./queries";

const resumeApi = (token: string) =>
  `/api/store/checkout/resume/${encodeURIComponent(token)}`;

const closed: Record<
  Exclude<CheckoutResume["status"], "ready">,
  { title: string; text: string }
> = {
  used: {
    title: "This link has been used.",
    text: "Each link opens a cart once. If you came back already, your cart is still here.",
  },
  expired: {
    title: "This link has expired.",
    text: "Links last 30 days. The shop is still open.",
  },
  missing: {
    title: "We couldn't find that link.",
    text: "Check it's the whole link from the email.",
  },
  bought: {
    title: "You've ordered since.",
    text: "So this link has closed. Your order's confirmation email has the details.",
  },
};

export default function ResumePage() {
  const { token } = useParams({ strict: false }) as { token?: string };
  const navigate = useNavigate();
  const client = useQueryClient();
  const [notices, setNotices] = useState<string[] | null>(null);
  const view = useQuery({
    queryKey: ["store-checkout-resume", token],
    queryFn: ({ signal }) =>
      api(resumeApi(token ?? ""), checkoutResumeSchema, signal),
    enabled: Boolean(token),
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  });
  const claim = useMutation({
    mutationFn: () => post(resumeApi(token ?? ""), checkoutResumedSchema),
    onSuccess: async (taken) => {
      await client.invalidateQueries({ queryKey: cartKey });
      // What didn't come back is shown here before checkout.
      if (taken.notices.length) setNotices(taken.notices);
      else void navigate({ to: "/checkout" });
    },
    // Taken in another tab, or past its time: the page says which.
    onError: () => void view.refetch(),
  });

  const body = () => {
    if (!token || view.isError) return closedState(closed.missing);
    const data = view.data;
    if (!data)
      return (
        <div className="ck-state" role="status">
          <span className="ck-spinner" aria-hidden="true" />
          <p className="t-lg">Finding your cart…</p>
        </div>
      );
    if (data.status !== "ready") return closedState(closed[data.status]);
    if (notices)
      return (
        <div className="ck-state" role="status">
          <p className="t-lg">Your cart is back.</p>
          {notices.map((notice) => (
            <p key={notice} className="ck-notice">
              {notice}
            </p>
          ))}
          <CartLink href="/checkout" className="site-btn" data-variant="dark">
            Go to checkout
          </CartLink>
        </div>
      );
    const kept = data.lines.filter((line) => line.price !== null);
    const total = kept.reduce(
      (sum, line) => sum + (line.price ?? 0) * line.quantity,
      0,
    );
    return (
      <div className="ck-card">
        <p className="t-lg">You left these in your cart.</p>
        <ul className="ct-lines" aria-label="Items">
          {data.lines.map((line, at) => (
            <li
              // biome-ignore lint/suspicious/noArrayIndexKey: the order's own lines
              key={at}
              className="ct-line"
              data-issue={line.price === null ? "unavailable" : undefined}
            >
              <div className="ct-image">
                {line.image && <img src={line.image} alt="" />}
              </div>
              <div className="ct-body">
                <div className="ct-head">
                  <span className="ct-title">{line.title}</span>
                  {line.price !== null && (
                    <p className="ct-total">
                      {formatPrice(line.price * line.quantity, data.currency)}
                    </p>
                  )}
                </div>
                {line.variantTitle && (
                  <p className="ct-variant">{line.variantTitle}</p>
                )}
                <p className="ct-unit">Quantity {line.quantity}</p>
                {line.note && (
                  <p className="ct-issue" data-note="">
                    {line.note}
                  </p>
                )}
              </div>
            </li>
          ))}
        </ul>
        {kept.length > 0 && (
          <div className="ct-totals">
            <p className="ct-row">
              <strong>Subtotal today</strong>
              <strong>{formatPrice(total, data.currency)}</strong>
            </p>
          </div>
        )}
        {data.code && kept.length > 0 && (
          <p className="ck-notice">
            Your code {data.code.code} takes {data.code.percentOff}% off. It's
            added for you, and works once until {recoveryDate(data.expiresAt)}.
          </p>
        )}
        {claim.isError && (
          <p className="ck-error" role="alert">
            {claim.error instanceof Error
              ? claim.error.message
              : "That didn't work. Try again."}
          </p>
        )}
        <div className="ck-actions">
          {kept.length > 0 ? (
            <button
              type="button"
              className="site-btn"
              data-variant="dark"
              disabled={claim.isPending}
              onClick={() => claim.mutate()}
            >
              {claim.isPending ? "Filling your cart…" : checkoutEmailButton}
            </button>
          ) : (
            <>
              <p>None of these can be bought any more.</p>
              <CartLink
                href={shopPath}
                className="site-btn"
                data-variant="dark"
              >
                Back to the shop
              </CartLink>
            </>
          )}
        </div>
      </div>
    );
  };

  return (
    <StoreFrame>
      <div className="ck-page">
        <h1 className="ck-title">Your cart</h1>
        {body()}
      </div>
    </StoreFrame>
  );
}

function closedState({ title, text }: { title: string; text: string }) {
  return (
    <div className="ck-state" role="alert">
      <p className="t-lg">{title}</p>
      <p>{text}</p>
      <CartLink href={shopPath} className="site-btn" data-variant="dark">
        Back to the shop
      </CartLink>
    </div>
  );
}
