/*
 * /gift (PRD 121): give someone a term of a plan. Pick the plan and how
 * long, say who it's for and when it should reach them, then pay once at
 * Stripe. The giver signs in first, so the gift sits on their Gifts page
 * with its link. While billing is off it says so and takes nothing.
 */
import {
  type GiftMonths,
  type GiftOffers,
  giftCheckoutSchema,
  giftMessageMax,
  giftSendAheadDays,
  giftTerm,
  type PaidPlanId,
} from "@repo/contracts";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { type FormEvent, useId, useState } from "react";
import { post } from "../../lib/api";
import { ApiError } from "../../lib/auth-client";
import { sessionOptions } from "../auth/queries";
import { formatMoney } from "../billing/copy";
import { signInHref, signUpHref } from "../site/paywall/actions";
import { StoreFrame } from "../store/cart/frame";
import { giftOffersOptions } from "./queries";
import "./gifts.css";

const day = 86_400_000;
/** A date input's value, in the visitor's own calendar. */
const dateValue = (at: Date) => {
  const local = new Date(at.getTime() - at.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
};

function Dormant() {
  return (
    <div className="ck-state" role="status">
      <p className="t-lg">Gifts aren't on sale yet.</p>
      <p>
        Payments aren't switched on for this site, so nothing can be bought.
        Come back soon.
      </p>
    </div>
  );
}

function GiftForm({
  offers,
  plan,
  months,
}: {
  offers: GiftOffers;
  plan: PaidPlanId;
  months: GiftMonths;
}) {
  const id = useId();
  const navigate = useNavigate({ from: "/gift" });
  const session = useQuery(sessionOptions);
  // While the session loads, the button waits rather than offer sign-in.
  const signedOut = !session.isPending && !session.data?.user;
  const offer = offers.plans.find((each) => each.plan === plan);
  const term = offer?.terms.find((each) => each.months === months);
  const [later, setLater] = useState(false);
  const today = new Date();
  const [date, setDate] = useState(() => dateValue(new Date(Date.now() + day)));
  const back = `/gift?plan=${plan}&months=${months}`;
  const checkout = useMutation({
    mutationFn: (input: Record<string, unknown>) =>
      post("/api/gifts/checkout", giftCheckoutSchema, input),
    onSuccess: ({ url }) => window.location.assign(url),
  });
  const pick = (next: { plan?: PaidPlanId; months?: GiftMonths }) =>
    void navigate({
      search: (prev) => ({ ...prev, ...next }),
      replace: true,
      resetScroll: false,
    });

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => {
      const value = String(form.get(name) ?? "").trim();
      return value || undefined;
    };
    checkout.mutate({
      plan,
      months,
      recipientEmail: text("recipientEmail"),
      recipientName: text("recipientName"),
      fromName: text("fromName"),
      message: text("message"),
      // Nine in the morning where the giver is, on the day they picked.
      sendAt: later ? new Date(`${date}T09:00`).toISOString() : null,
      language: document.documentElement.lang || undefined,
    });
  };

  const error = checkout.error;
  return (
    <form
      className="gf-form"
      onSubmit={submit}
      aria-describedby={`${id}-total`}
    >
      {offers.plans.length > 1 && (
        <fieldset className="gf-field">
          <legend>Plan</legend>
          <div className="gf-choices">
            {offers.plans.map((each) => (
              <label key={each.plan} className="gf-choice">
                <input
                  type="radio"
                  name="plan"
                  value={each.plan}
                  checked={each.plan === plan}
                  onChange={() => pick({ plan: each.plan })}
                />
                <strong>{each.name}</strong>
                <span>{each.description}</span>
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <fieldset className="gf-field">
        <legend>How long</legend>
        <div className="gf-choices">
          {offer?.terms.map((each) => (
            <label key={each.months} className="gf-choice">
              <input
                type="radio"
                name="months"
                value={each.months}
                checked={each.months === months}
                onChange={() => pick({ months: each.months })}
              />
              <strong>{giftTerm(each.months)}</strong>
              <span>{formatMoney(each.amount, each.currency)}</span>
            </label>
          ))}
        </div>
        <p className="gf-hint">
          Paid once. Nothing renews: near the end they're invited to subscribe
          if they'd like to keep it.
        </p>
      </fieldset>
      <div className="gf-pair">
        <div className="gf-field">
          <label htmlFor={`${id}-email`}>Their email</label>
          <input
            id={`${id}-email`}
            name="recipientEmail"
            type="email"
            autoComplete="off"
            required
            maxLength={254}
          />
        </div>
        <div className="gf-field">
          <label htmlFor={`${id}-name`}>Their name (optional)</label>
          <input
            id={`${id}-name`}
            name="recipientName"
            type="text"
            autoComplete="off"
            maxLength={80}
          />
        </div>
      </div>
      <div className="gf-field">
        <label htmlFor={`${id}-from`}>From</label>
        <input
          id={`${id}-from`}
          name="fromName"
          type="text"
          autoComplete="name"
          required
          maxLength={80}
          defaultValue={session.data?.user.name ?? ""}
        />
      </div>
      <div className="gf-field">
        <label htmlFor={`${id}-message`}>A message (optional)</label>
        <textarea
          id={`${id}-message`}
          name="message"
          maxLength={giftMessageMax}
          aria-describedby={`${id}-message-hint`}
        />
        <p id={`${id}-message-hint`} className="gf-hint">
          Up to {giftMessageMax} characters. It's shown on the gift.
        </p>
      </div>
      <fieldset className="gf-field">
        <legend>When should it reach them?</legend>
        <div className="gf-choices">
          <label className="gf-choice">
            <input
              type="radio"
              name="when"
              checked={!later}
              onChange={() => setLater(false)}
            />
            <strong>As soon as it's paid</strong>
          </label>
          <label className="gf-choice">
            <input
              type="radio"
              name="when"
              checked={later}
              onChange={() => setLater(true)}
            />
            <strong>On a date</strong>
          </label>
        </div>
        {later && (
          <input
            type="date"
            aria-label="The day to send it"
            required
            value={date}
            min={dateValue(today)}
            // A day short of the server's limit: nine in the morning on the
            // last day allowed must still fall inside it.
            max={dateValue(
              new Date(today.getTime() + (giftSendAheadDays - 1) * day),
            )}
            onChange={(event) => setDate(event.target.value)}
          />
        )}
        <p className="gf-hint">
          {offers.emails
            ? "We email them the gift that morning. You'll have its link too."
            : "This site can't send email yet, so you'll get the gift's link to pass on yourself."}
        </p>
      </fieldset>
      {error && (
        <p className="ck-error" role="alert">
          {error instanceof ApiError
            ? error.message
            : "Something went wrong. Try again."}
        </p>
      )}
      <div className="gf-total" id={`${id}-total`}>
        <p>
          {offer && term
            ? `${giftTerm(months)} of ${offer.name}: ${formatMoney(term.amount, term.currency)}`
            : "Pick a plan and how long"}
        </p>
        {!signedOut ? (
          <button
            type="submit"
            className="site-btn"
            data-variant="dark"
            disabled={
              !term ||
              session.isPending ||
              checkout.isPending ||
              checkout.isSuccess
            }
          >
            {checkout.isPending || checkout.isSuccess
              ? "Opening checkout…"
              : "Pay and send"}
          </button>
        ) : (
          <div className="gf-actions">
            <a href={signInHref(back)} className="site-btn" data-variant="dark">
              Sign in to give it
            </a>
            <a href={signUpHref(back)} className="site-btn">
              Create an account
            </a>
          </div>
        )}
      </div>
      {signedOut && (
        <p className="gf-hint">
          You sign in first so the gift and its link are kept on your account.
        </p>
      )}
    </form>
  );
}

export default function GiftBuyPage() {
  const search = useSearch({ from: "/gift" });
  const offers = useQuery(giftOffersOptions);
  const data = offers.data;
  const first = data?.plans[0];
  const offer =
    data?.plans.find((each) => each.plan === search.plan) ?? first ?? null;
  const months =
    offer?.terms.find((each) => each.months === search.months)?.months ??
    offer?.terms.find((each) => each.months === 3)?.months ??
    offer?.terms[0]?.months;

  const body = () => {
    if (offers.isPending)
      return (
        <div className="ck-state" role="status">
          <span className="ck-spinner" aria-hidden="true" />
        </div>
      );
    if (offers.isError)
      return (
        <div className="ck-state" role="alert">
          <p className="t-lg">We couldn't load the gifts.</p>
          <button
            type="button"
            className="site-btn"
            data-variant="dark"
            onClick={() => void offers.refetch()}
          >
            Try again
          </button>
        </div>
      );
    if (!data?.enabled || !offer || !months) return <Dormant />;
    return <GiftForm offers={data} plan={offer.plan} months={months} />;
  };

  return (
    <StoreFrame>
      <div className="ck-page gf-page">
        <h1 className="ck-title">Give a membership</h1>
        <p className="ck-lede">
          A term of {offer?.name ?? "a plan"} for someone else, paid once and
          sent when you choose.
        </p>
        {body()}
      </div>
    </StoreFrame>
  );
}
