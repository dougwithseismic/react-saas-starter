/*
 * Tickets on an event's page (PRD 147, part B1), in the Event details
 * aside instead of free registration: each tier with its price, places
 * left and a stepper, a code that reveals hidden tiers, the buyer's name
 * and email, and (for more than one) who each ticket is for. Free tickets
 * are made at once and their pages listed; paid ones are held for 15
 * minutes while Stripe's embedded checkout takes the payment in a dialog,
 * and its return page (/checkout/complete) lists the tickets once paid.
 */
import {
  type EventTickets,
  eventClock,
  eventDay,
  formatPrice,
  moneyInput,
  moneyProblem,
  type PublicEvent,
  type PublicTicketTier,
  parseMoney,
  type TicketCheckout,
  ticketCheckoutInputSchema,
  ticketLimits,
  ticketTierStateLabels,
} from "@repo/contracts";
import { useMutation, useQuery } from "@tanstack/react-query";
import { CircleCheck, Minus, Plus, Ticket, X } from "lucide-react";
import {
  type FormEvent,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { ApiError } from "../../../lib/auth-client";
import { queryClient } from "../../../lib/query-client";
import { Honeypot } from "../../audience/fields";
import { sessionOptions } from "../../auth/queries";
import { useEditing } from "../../site/kit/editable";
import { EmbeddedStripe } from "../../store/cart/stripe-form";
import { buyTickets, publicEventOptions, ticketsWithCode } from "../queries";

type Errors = Partial<Record<"name" | "email" | "form" | "code", string>>;
type Attendee = { name: string; email: string };

/** The most of a tier one order can take: its limit and what's left. */
const mostOf = (tier: PublicTicketTier) =>
  Math.min(tier.maxPerOrder, tier.remaining ?? ticketLimits.perOrder);

function priceWords(tier: PublicTicketTier, currency: string) {
  if (tier.payWhatYouWant)
    return tier.price > 0
      ? `Pay what you want, from ${formatPrice(tier.price, currency)}`
      : "Pay what you want";
  return tier.price > 0 ? formatPrice(tier.price, currency) : "Free";
}

/** A line under a tier: why it can't be bought, or that few are left. */
function tierNote(tier: PublicTicketTier, timeZone: string) {
  if (tier.state === "not_yet" && tier.opensAt)
    return `On sale from ${eventDay(tier.opensAt, timeZone)}, ${eventClock(tier.opensAt, timeZone)}`;
  if (tier.state !== "on_sale") return null;
  if (tier.remaining !== null && tier.remaining <= 10)
    return tier.remaining === 1 ? "1 left" : `${tier.remaining} left`;
  if (tier.closesAt)
    return `On sale until ${eventDay(tier.closesAt, timeZone)}, ${eventClock(tier.closesAt, timeZone)}`;
  return null;
}

function Stepper({
  tier,
  count,
  onChange,
}: {
  tier: PublicTicketTier;
  count: number;
  onChange: (next: number) => void;
}) {
  const most = mostOf(tier);
  return (
    <div className="ev-stepper">
      <button
        type="button"
        aria-label={`One fewer ${tier.name}`}
        disabled={count === 0}
        onClick={() => onChange(count <= tier.minPerOrder ? 0 : count - 1)}
      >
        <Minus size={16} aria-hidden="true" />
      </button>
      <output aria-live="polite" aria-label={`${tier.name} chosen`}>
        {count}
      </output>
      <button
        type="button"
        aria-label={`One more ${tier.name}`}
        disabled={count >= most}
        onClick={() =>
          onChange(count === 0 ? Math.min(tier.minPerOrder, most) : count + 1)
        }
      >
        <Plus size={16} aria-hidden="true" />
      </button>
    </div>
  );
}

/** The tickets just made, free: each one's page. */
function Issued({
  made,
  email,
  onAgain,
}: {
  made: Extract<TicketCheckout, { kind: "free" }>["tickets"];
  email: string;
  onAgain: () => void;
}) {
  return (
    <div className="ev-ticket" role="status">
      <p className="ev-ticket-state">
        <CircleCheck size={18} aria-hidden="true" className="ev-ticket-icon" />
        {made.length === 1 ? "You have your ticket" : "You have your tickets"}
      </p>
      <p className="ev-register-text">
        We've emailed {made.length === 1 ? "it" : "them"}, with the QR code to
        show at the door. Each person named gets theirs. A copy went to {email}.
      </p>
      <ul className="ev-issued">
        {made.map((ticket) => (
          <li key={ticket.href}>
            <a href={ticket.href} className="ev-issued-link">
              <Ticket size={16} aria-hidden="true" />
              <span>
                {ticket.tier} · {ticket.name}
              </span>
            </a>
          </li>
        ))}
      </ul>
      <button type="button" className="ev-cancel" onClick={onAgain}>
        Get more tickets
      </button>
    </div>
  );
}

/** Stripe's form in a dialog, with how long the tickets are held. */
function PayDialog({
  event,
  pay,
  onClose,
}: {
  event: PublicEvent;
  pay: Extract<TicketCheckout, { kind: "pay" }>;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    return () => element?.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="ev-pay"
      aria-labelledby={titleId}
      onClose={onClose}
      onCancel={(cancel) => {
        cancel.preventDefault();
        onClose();
      }}
    >
      <div className="ev-pay-head">
        <div>
          <h2 id={titleId} className="ev-pay-title t-h5">
            {event.title}
          </h2>
          <p className="ev-register-text">
            {formatPrice(pay.total, pay.currency)} · held for you until{" "}
            {eventClock(pay.reservedUntil, event.timeZone)}
          </p>
        </div>
        <button
          type="button"
          className="ev-pay-close"
          aria-label="Change your tickets"
          onClick={onClose}
        >
          <X size={20} aria-hidden="true" />
        </button>
      </div>
      <EmbeddedStripe
        clientSecret={pay.clientSecret}
        publishableKey={pay.publishableKey}
      />
    </dialog>
  );
}

export function TicketSale({
  event,
  tickets,
}: {
  event: PublicEvent;
  tickets: EventTickets;
}) {
  const editing = useEditing();
  const ids = {
    name: useId(),
    email: useId(),
    code: useId(),
    named: useId(),
  };
  const session = useQuery({ ...sessionOptions, enabled: !editing });
  const user = session.data?.user;
  // The tiers a code revealed replace the page's until it reloads.
  const [unlocked, setUnlocked] = useState<{
    code: string;
    sale: EventTickets;
  } | null>(null);
  const sale = unlocked?.sale ?? tickets;
  const [codeOpen, setCodeOpen] = useState(false);
  const [code, setCode] = useState("");
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [named, setNamed] = useState(false);
  const [attendees, setAttendees] = useState<Attendee[]>([]);
  const [errors, setErrors] = useState<Errors>({});
  const [pay, setPay] = useState<Extract<
    TicketCheckout,
    { kind: "pay" }
  > | null>(null);
  const [issued, setIssued] = useState<Extract<
    TicketCheckout,
    { kind: "free" }
  > | null>(null);
  const started = useRef(Date.now());
  useEffect(() => {
    if (!user) return;
    setName((was) => was || user.name || "");
    setEmail((was) => was || user.email || "");
  }, [user]);

  const chosen = useMemo(
    () =>
      sale.tiers.flatMap((tier) => {
        const quantity = counts[tier.id] ?? 0;
        if (!quantity || tier.state !== "on_sale") return [];
        const typed = amounts[tier.id];
        const amount =
          tier.payWhatYouWant && typed !== undefined
            ? parseMoney(typed, sale.currency)
            : tier.price;
        return [{ tier, quantity, amount }];
      }),
    [sale, counts, amounts],
  );
  const count = chosen.reduce((sum, line) => sum + line.quantity, 0);
  const total = chosen.reduce(
    (sum, line) => sum + (line.amount ?? line.tier.price) * line.quantity,
    0,
  );
  const badAmount = chosen.find(
    (line) =>
      line.tier.payWhatYouWant &&
      (line.amount === undefined ||
        line.amount === null ||
        line.amount < line.tier.price),
  );
  // Who each ticket is for, in the lines' order: the first is the buyer.
  const labels = chosen.flatMap((line) =>
    Array.from({ length: line.quantity }, () => line.tier.name),
  );

  const buy = useMutation({
    mutationFn: (nickname: string | undefined) =>
      buyTickets(event.slug, {
        lines: chosen.map((line) => ({
          tierId: line.tier.id,
          quantity: line.quantity,
          ...(line.tier.payWhatYouWant
            ? { amount: line.amount ?? line.tier.price }
            : {}),
        })),
        buyer: { name, email },
        attendees: named
          ? labels.map((_, index) =>
              index === 0
                ? { name: "", email: "" }
                : (attendees[index] ?? { name: "", email: "" }),
            )
          : [],
        code: unlocked?.code,
        nickname,
        elapsedMs: Date.now() - started.current,
      }),
    onSuccess: (answer) => {
      void queryClient.invalidateQueries({
        queryKey: publicEventOptions(event.slug).queryKey,
      });
      if (answer.kind === "pay") return setPay(answer);
      setIssued(answer);
      setCounts({});
    },
    onError: (failure) => {
      setErrors({
        form:
          failure instanceof ApiError && failure.status < 500
            ? failure.message
            : failure instanceof ApiError && failure.status === 503
              ? failure.message
              : "That didn't go through. Try again in a moment.",
      });
      // Places may have gone: show what's left now.
      void queryClient.invalidateQueries({
        queryKey: publicEventOptions(event.slug).queryKey,
      });
    },
  });
  const unlock = useMutation({
    mutationFn: (typed: string) => ticketsWithCode(event.slug, typed),
    onSuccess: (answer, typed) => {
      const before = sale.tiers.filter((tier) => tier.hidden).length;
      const after = answer.tickets?.tiers.filter((tier) => tier.hidden).length;
      if (!answer.tickets || !after || after <= before)
        return setErrors({ code: "That code doesn't open any tickets" });
      setErrors({});
      setUnlocked({ code: typed, sale: answer.tickets });
      setCodeOpen(false);
    },
    onError: () => setErrors({ code: "That didn't go through. Try again." }),
  });

  const submit = (submitted: FormEvent<HTMLFormElement>) => {
    submitted.preventDefault();
    if (editing || !count) return;
    if (badAmount) {
      const typed = amounts[badAmount.tier.id] ?? "";
      return setErrors({
        form:
          badAmount.amount === undefined
            ? moneyProblem(typed, sale.currency)
            : `Pay ${formatPrice(badAmount.tier.price, sale.currency)} at least for ${badAmount.tier.name}`,
      });
    }
    const checked = ticketCheckoutInputSchema.shape.buyer.safeParse({
      name,
      email,
    });
    if (!checked.success) {
      const next: Errors = {};
      for (const issue of checked.error.issues) {
        const key = issue.path[0];
        if ((key === "name" || key === "email") && !next[key])
          next[key] = issue.message;
      }
      return setErrors(next);
    }
    setErrors({});
    const trap = new FormData(submitted.currentTarget).get("nickname");
    buy.mutate(typeof trap === "string" && trap ? trap : undefined);
  };

  if (issued)
    return (
      <Issued
        made={issued.tickets}
        email={email}
        onAgain={() => setIssued(null)}
      />
    );
  const closed = event.status === "cancelled" || event.status === "ended";
  const onSale = sale.tiers.some((tier) => tier.state === "on_sale");
  const paidOff = total > 0 && sale.checkout === "off";
  return (
    <form className="ev-form ev-tickets" noValidate onSubmit={submit}>
      {sale.soldOut && !closed && (
        <p className="ev-places" role="status">
          Sold out.
        </p>
      )}
      <ul className="ev-tiers" aria-label="Tickets">
        {sale.tiers.map((tier) => {
          const quantity = counts[tier.id] ?? 0;
          const note = tierNote(tier, event.timeZone);
          return (
            <li
              key={tier.id}
              className="ev-tier"
              data-state={tier.state}
              data-chosen={quantity > 0 || undefined}
            >
              <div className="ev-tier-head">
                <div className="min-w-0">
                  <p className="ev-tier-name">{tier.name}</p>
                  <p className="ev-tier-price">
                    {priceWords(tier, sale.currency)}
                  </p>
                </div>
                {tier.state === "on_sale" ? (
                  <Stepper
                    tier={tier}
                    count={quantity}
                    onChange={(next) =>
                      setCounts((was) => ({ ...was, [tier.id]: next }))
                    }
                  />
                ) : (
                  <span className="ev-chip" data-tone="muted">
                    {ticketTierStateLabels[tier.state]}
                  </span>
                )}
              </div>
              {tier.description && (
                <p className="ev-tier-text">{tier.description}</p>
              )}
              {note && <p className="ev-fine">{note}</p>}
              {tier.payWhatYouWant && quantity > 0 && (
                <div className="ev-field">
                  <label htmlFor={`${ids.code}-${tier.id}`}>
                    You pay for each ({sale.currency})
                  </label>
                  <input
                    id={`${ids.code}-${tier.id}`}
                    inputMode="decimal"
                    value={
                      amounts[tier.id] ?? moneyInput(tier.price, sale.currency)
                    }
                    onChange={(change) =>
                      setAmounts((was) => ({
                        ...was,
                        [tier.id]: change.target.value,
                      }))
                    }
                  />
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {sale.hiddenTiers &&
        !closed &&
        (codeOpen ? (
          <div className="ev-field">
            <label htmlFor={ids.code}>Access code</label>
            <div className="ev-code">
              <input
                id={ids.code}
                value={code}
                maxLength={ticketLimits.code}
                autoCapitalize="characters"
                aria-invalid={errors.code ? true : undefined}
                aria-describedby={errors.code ? `${ids.code}-e` : undefined}
                onChange={(change) => setCode(change.target.value)}
                onKeyDown={(key) => {
                  if (key.key !== "Enter") return;
                  key.preventDefault();
                  if (code.trim() && !editing) unlock.mutate(code.trim());
                }}
              />
              <button
                type="button"
                className="site-btn"
                data-variant="outline-dark"
                disabled={!code.trim() || unlock.isPending || editing}
                onClick={() => unlock.mutate(code.trim())}
              >
                {unlock.isPending ? "Checking…" : "Apply"}
              </button>
            </div>
            {errors.code && (
              <p id={`${ids.code}-e`} className="ev-error" role="alert">
                {errors.code}
              </p>
            )}
          </div>
        ) : (
          <button
            type="button"
            className="ev-cancel"
            onClick={() => setCodeOpen(true)}
          >
            {unlocked ? "Use another code" : "Have an access code?"}
          </button>
        ))}
      {count > 0 && (
        <>
          <div className="ev-field">
            <label htmlFor={ids.name}>Your name</label>
            <input
              id={ids.name}
              name="name"
              autoComplete="name"
              value={name}
              maxLength={ticketLimits.attendeeName}
              aria-invalid={errors.name ? true : undefined}
              aria-describedby={errors.name ? `${ids.name}-e` : undefined}
              onChange={(change) => setName(change.target.value)}
            />
            {errors.name && (
              <p id={`${ids.name}-e`} className="ev-error">
                {errors.name}
              </p>
            )}
          </div>
          <div className="ev-field">
            <label htmlFor={ids.email}>Your email</label>
            <input
              id={ids.email}
              name="email"
              type="email"
              autoComplete="email"
              inputMode="email"
              value={email}
              maxLength={ticketLimits.email}
              aria-invalid={errors.email ? true : undefined}
              aria-describedby={errors.email ? `${ids.email}-e` : undefined}
              onChange={(change) => setEmail(change.target.value)}
            />
            {errors.email && (
              <p id={`${ids.email}-e`} className="ev-error">
                {errors.email}
              </p>
            )}
          </div>
          {count > 1 && (
            <div className="ev-check">
              <input
                id={ids.named}
                type="checkbox"
                checked={named}
                onChange={(change) => setNamed(change.target.checked)}
              />
              <label htmlFor={ids.named}>
                Name who each ticket is for (each gets theirs by email)
              </label>
            </div>
          )}
          {named && count > 1 && (
            <fieldset className="ev-attendees">
              <legend className="ev-sr">Who each ticket is for</legend>
              {labels.slice(1).map((label, at) => {
                const index = at + 1;
                const person = attendees[index] ?? { name: "", email: "" };
                const set = (patch: Partial<Attendee>) =>
                  setAttendees((was) => {
                    const next = [...was];
                    next[index] = { ...person, ...patch };
                    return next;
                  });
                return (
                  <div key={index} className="ev-attendee">
                    <p className="ev-attendee-label">
                      Ticket {index + 1} · {label}
                    </p>
                    <input
                      aria-label={`Ticket ${index + 1}: name`}
                      placeholder="Name"
                      autoComplete="off"
                      value={person.name}
                      maxLength={ticketLimits.attendeeName}
                      onChange={(change) => set({ name: change.target.value })}
                    />
                    <input
                      aria-label={`Ticket ${index + 1}: email`}
                      placeholder="Email"
                      type="email"
                      autoComplete="off"
                      value={person.email}
                      maxLength={ticketLimits.email}
                      onChange={(change) => set({ email: change.target.value })}
                    />
                  </div>
                );
              })}
              <p className="ev-fine">
                One left blank is yours: it comes to you.
              </p>
            </fieldset>
          )}
          <Honeypot />
          <p className="ev-total">
            <span>
              {count} ticket{count === 1 ? "" : "s"}
            </span>
            <strong>
              {total > 0 ? formatPrice(total, sale.currency) : "Free"}
            </strong>
          </p>
        </>
      )}
      {!closed && (onSale || editing) && (
        <button
          type="submit"
          className="site-btn"
          disabled={!count || buy.isPending || paidOff}
        >
          {buy.isPending
            ? "One moment…"
            : !count
              ? "Choose your tickets"
              : total > 0
                ? `Pay ${formatPrice(total, sale.currency)}`
                : count === 1
                  ? "Get your ticket"
                  : "Get your tickets"}
        </button>
      )}
      {paidOff && (
        <p className="ev-error" role="status">
          Paid tickets can't be bought here yet. Try again later.
        </p>
      )}
      {errors.form && (
        <p role="alert" className="ev-error">
          {errors.form}
        </p>
      )}
      {count > 0 && (
        <p className="ev-fine">
          {total > 0
            ? `Paid securely by card through Stripe. We hold your tickets for ${ticketLimits.holdMinutes} minutes while you pay, then email each one with its QR code.`
            : "We'll email each ticket with its QR code to show at the door."}
          {event.refundPolicy ? " See the refund policy below." : ""}
        </p>
      )}
      {pay && (
        <PayDialog event={event} pay={pay} onClose={() => setPay(null)} />
      )}
    </form>
  );
}
