/*
 * /gifts (PRD 121): the gifts the signed-in person bought, newest first.
 * Stripe comes back here (?gift=<id>): the page waits for the webhook to
 * mark that gift paid, then thanks them. Each paid gift has its link, to
 * copy and send, which is the whole gift when the site can't send email.
 */
import { type GiftPurchase, giftTitle } from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { useSearch } from "@tanstack/react-router";
import { useEffect, useId, useRef, useState } from "react";
import { formatDate, formatMoney } from "../billing/copy";
import { StoreFrame } from "../store/cart/frame";
import { myGiftsOptions } from "./queries";
import { giftStatus } from "./status";
import "./gifts.css";

const pollFor = 60_000;

function CopyLink({ url, label }: { url: string; label: string }) {
  const id = useId();
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(timer);
  }, [copied]);
  return (
    <div className="gf-link">
      <input
        id={id}
        readOnly
        value={url}
        aria-label={label}
        onFocus={(event) => event.currentTarget.select()}
      />
      <button
        type="button"
        className="site-btn"
        onClick={() =>
          void navigator.clipboard
            .writeText(url)
            .then(() => setCopied(true))
            .catch(() => document.getElementById(id)?.focus())
        }
      >
        <span aria-live="polite">{copied ? "Copied" : "Copy link"}</span>
      </button>
    </div>
  );
}

function GiftItem({ gift, emails }: { gift: GiftPurchase; emails: boolean }) {
  const status = giftStatus(gift, emails);
  const to = gift.recipientName
    ? `${gift.recipientName} (${gift.recipientEmail})`
    : gift.recipientEmail;
  return (
    <li className="ck-card gf-item">
      <div className="gf-item-head">
        <p>
          <strong>{giftTitle(gift.plan, gift.months)}</strong> for {to}
        </p>
        <span className="gf-status" data-state={status.state}>
          {status.label}
        </span>
      </div>
      <p className="ct-fine">
        {gift.amount !== null && gift.currency
          ? `${formatMoney(gift.amount, gift.currency)}, bought ${formatDate(gift.createdAt)}`
          : `Bought ${formatDate(gift.createdAt)}`}
        {gift.status === "refunded" && gift.redeemedAt
          ? ". Its term ended with the refund."
          : ""}
      </p>
      {gift.redeemUrl && !gift.redeemedAt && (
        <CopyLink
          url={gift.redeemUrl}
          label={`The link for ${giftTitle(gift.plan, gift.months)} for ${gift.recipientEmail}`}
        />
      )}
    </li>
  );
}

export default function MyGiftsPage() {
  const search = useSearch({ from: "/gifts" });
  const opened = useRef(Date.now());
  const list = useQuery({
    ...myGiftsOptions,
    // Back from Stripe, the webhook marks the gift paid within a second or
    // two; the page asks again until it has, for a minute at most.
    refetchInterval: (query) => {
      const waiting = query.state.data?.gifts.some(
        (gift) => gift.status === "pending" && gift.id === search.gift,
      );
      return waiting && Date.now() - opened.current < pollFor ? 1500 : false;
    },
  });
  const data = list.data;
  const bought = search.gift
    ? data?.gifts.find((gift) => gift.id === search.gift)
    : undefined;

  const thanks = () => {
    if (!bought) return null;
    if (bought.status === "pending")
      return (
        <div className="ck-notice" role="status">
          Confirming your payment…
        </div>
      );
    if (bought.status !== "paid") return null;
    const when =
      data?.emails && new Date(bought.sendAt) > new Date()
        ? `We'll email ${bought.recipientEmail} on ${formatDate(bought.sendAt)}.`
        : data?.emails
          ? `We're emailing ${bought.recipientEmail} now.`
          : "This site can't send email yet: copy the link below and send it yourself.";
    return (
      <div className="ck-notice" role="status">
        Thank you. Your gift of {giftTitle(bought.plan, bought.months)} is paid.{" "}
        {when}
      </div>
    );
  };

  const body = () => {
    if (list.isPending)
      return (
        <div className="ck-state" role="status">
          <span className="ck-spinner" aria-hidden="true" />
        </div>
      );
    if (list.isError)
      return (
        <div className="ck-state" role="alert">
          <p className="t-lg">We couldn't load your gifts.</p>
          <button
            type="button"
            className="site-btn"
            data-variant="dark"
            onClick={() => void list.refetch()}
          >
            Try again
          </button>
        </div>
      );
    if (!data?.gifts.length)
      return (
        <div className="ck-state">
          <p>You haven't given a membership yet.</p>
          <a href="/gift" className="site-btn" data-variant="dark">
            Give one
          </a>
        </div>
      );
    return (
      <>
        {!data.emails && (
          <p className="gf-hint">
            This site can't send email yet, so recipients aren't emailed. Each
            gift's link is the gift: send it to them yourself.
          </p>
        )}
        <ul className="gf-list" aria-label="Your gifts">
          {data.gifts.map((gift) => (
            <GiftItem key={gift.id} gift={gift} emails={data.emails} />
          ))}
        </ul>
        <div className="gf-actions">
          <a href="/gift" className="site-btn" data-variant="dark">
            Give another
          </a>
        </div>
      </>
    );
  };

  return (
    <StoreFrame>
      <div className="ck-page gf-page">
        <h1 className="ck-title">Your gifts</h1>
        <p className="ck-lede">
          Memberships you've given, and the link each one is redeemed with.
        </p>
        <div className="gf-form">
          {thanks()}
          {body()}
        </div>
      </div>
    </StoreFrame>
  );
}
