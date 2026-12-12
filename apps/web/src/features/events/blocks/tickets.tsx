/*
 * Tickets on an event's page (PRD 147, part B1), in the Event details
 * aside instead of free registration: each tier with its price, places
 * left and a stepper, a code that reveals hidden tiers, the buyer's name
 * and email, and (for more than one) who each ticket is for. Free tickets
 * are made at once and their pages listed; paid ones are held for 15
 * minutes while Stripe's embedded checkout takes the payment in a dialog,
 * and its return page (/checkout/complete) lists the tickets once paid.
 *
 * Part B2a: the same code box takes a discount code for the event; the
 * order is priced with priceTickets, as the server prices it, so the
 * discount (or the group discount) and any booking fee show before
 * paying. The event's questions are asked once of the buyer and of each
 * attendee named; one left unnamed is named, and answers, from its page.
 *
 * Part B2b: a members' tier says whose it is and sells only to a signed-in
 * member; one that needs the host's yes is requested (a paid one's card
 * only authorised). Sold out, people join the waitlist; its emails' link
 * (?offer=) opens the page with their kept place to buy, or pass on.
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
  priceTickets,
  type TicketCheckout,
  type TicketQuestion,
  ticketAnswers,
  ticketCheckoutInputSchema,
  ticketCutoffWords,
  ticketFeeOf,
  ticketLimits,
  ticketTierStateLabels,
  ticketWaitlistInputSchema,
  yesNoAnswers,
} from "@repo/contracts";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useRouterState } from "@tanstack/react-router";
import { CircleCheck, Clock, Minus, Plus, Ticket, X } from "lucide-react";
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
import {
  buyTickets,
  joinWaitlist,
  leaveWaitlist,
  publicEventOptions,
  ticketsFor,
  visitorTicketsOptions,
} from "../queries";

type Errors = Partial<
  Record<"name" | "email" | "form" | "code" | "answers", string>
>;
type Attendee = {
  name: string;
  email: string;
  answers: Record<string, string>;
};
const blank: Attendee = { name: "", email: "", answers: {} };

/** One of the event's questions, as a field. */
export function QuestionField({
  id,
  question,
  value,
  onChange,
  prefix,
}: {
  id: string;
  question: TicketQuestion;
  value: string;
  onChange: (next: string) => void;
  /** Says whose answer it is, for a screen reader: "Ticket 2". */
  prefix?: string;
}) {
  const label = (
    <label htmlFor={id}>
      {prefix && <span className="ev-sr">{prefix}: </span>}
      {question.label}
      {!question.required && <span className="ev-optional"> (optional)</span>}
    </label>
  );
  const choices =
    question.kind === "choice"
      ? question.options
      : question.kind === "yes_no"
        ? [...yesNoAnswers]
        : null;
  return (
    <div className="ev-field">
      {label}
      {choices ? (
        <select
          id={id}
          className="ev-field-select"
          value={value}
          onChange={(change) => onChange(change.target.value)}
        >
          <option value="">Choose…</option>
          {choices.map((choice) => (
            <option key={choice} value={choice}>
              {choice}
            </option>
          ))}
        </select>
      ) : (
        <input
          id={id}
          value={value}
          maxLength={ticketLimits.answer}
          onChange={(change) => onChange(change.target.value)}
        />
      )}
    </div>
  );
}

/** The most of a tier one order can take: its limit and what's left. */
const mostOf = (tier: PublicTicketTier) =>
  Math.min(tier.maxPerOrder, tier.remaining ?? ticketLimits.perOrder);

function priceWords(tier: PublicTicketTier, sale: EventTickets) {
  const { currency, fee } = sale;
  const words = tier.payWhatYouWant
    ? tier.price > 0
      ? `Pay what you want, from ${formatPrice(tier.price, currency)}`
      : "Pay what you want"
    : tier.price > 0
      ? formatPrice(tier.price, currency)
      : "Free";
  // The booking fee, before checkout (none on a free ticket).
  if (!fee) return words;
  if (tier.payWhatYouWant)
    return fee.percent > 0 || tier.price > 0
      ? `${words}, plus a booking fee`
      : words;
  const own = ticketFeeOf(tier.price, fee);
  return own ? `${words} + ${formatPrice(own, currency)} booking fee` : words;
}

/** A discount in words: "10% off Early bird". */
function discountWords(
  discount: NonNullable<EventTickets["discount"]>,
  sale: EventTickets,
) {
  const off =
    discount.kind === "percent"
      ? `${discount.value}% off`
      : `${formatPrice(discount.value, sale.currency)} off`;
  const names = tierNames(discount.tierIds, sale);
  return names ? `${off} ${names}` : off;
}

function tierNames(ids: string[], sale: EventTickets) {
  const names = ids.flatMap((id) => {
    const tier = sale.tiers.find((each) => each.id === id);
    return tier ? [tier.name] : [];
  });
  if (names.length < 2) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/** A date and time in the event's zone: "Tue 8 Dec, 18:00". */
const whenWords = (iso: string, timeZone: string) =>
  `${eventDay(iso, timeZone)}, ${eventClock(iso, timeZone)}`;

/** Who a members' tier is for, and the approval it needs (part B2b). */
function tierRules(tier: PublicTicketTier, signedIn: boolean) {
  const lines: string[] = [];
  if (tier.members)
    lines.push(
      tier.members.you
        ? `${tier.members.label}: you're one`
        : signedIn
          ? `${tier.members.label}: this account isn't one`
          : tier.members.label,
    );
  if (tier.approval)
    lines.push(
      tier.price > 0 || tier.payWhatYouWant
        ? "Needs the host's yes: you're charged only if they say yes"
        : "Needs the host's yes",
    );
  return lines;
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

/** A request with the host (part B2b): what happens next. */
function Requested({
  made,
  email,
  timeZone,
  onAgain,
}: {
  made: Extract<TicketCheckout, { kind: "requested" }>;
  email: string;
  timeZone: string;
  onAgain: () => void;
}) {
  return (
    <div className="ev-ticket" role="status">
      <p className="ev-ticket-state">
        <Clock size={18} aria-hidden="true" className="ev-ticket-icon" />
        Your request is with the host
      </p>
      <p className="ev-register-text">
        If they say yes, we'll email{" "}
        {made.count === 1 ? "your ticket" : "the tickets"} to {email}. If they
        haven't answered by {whenWords(made.until, timeZone)}, the request
        lapses.
      </p>
      <button type="button" className="ev-cancel" onClick={onAgain}>
        Back to the tickets
      </button>
    </div>
  );
}

/** Sold out: join the line for a freed place (part B2b). */
function WaitlistForm({
  slug,
  name: givenName,
  email: givenEmail,
}: {
  slug: string;
  name: string;
  email: string;
}) {
  const editing = useEditing();
  const ids = { name: useId(), email: useId() };
  const [name, setName] = useState(givenName);
  const [email, setEmail] = useState(givenEmail);
  const [error, setError] = useState<string | null>(null);
  const started = useRef(Date.now());
  useEffect(() => {
    setName((was) => was || givenName);
    setEmail((was) => was || givenEmail);
  }, [givenName, givenEmail]);
  const join = useMutation({
    mutationFn: (nickname: string | undefined) =>
      joinWaitlist(slug, {
        name: name.trim(),
        email: email.trim(),
        nickname,
        elapsedMs: Date.now() - started.current,
      }),
    onError: (failure) =>
      setError(
        failure instanceof ApiError && failure.status !== 500
          ? failure.message
          : "That didn't go through. Try again in a moment.",
      ),
  });
  if (join.data)
    return (
      <div className="ev-ticket" role="status">
        <p className="ev-ticket-state">
          <CircleCheck
            size={18}
            aria-hidden="true"
            className="ev-ticket-icon"
          />
          {join.data.result === "joined"
            ? "You're on the waitlist"
            : "You're on the waitlist already"}
        </p>
        <p className="ev-register-text">
          If a place frees up, we'll email {email} and keep it for you for{" "}
          {ticketLimits.offerHours} hours.
        </p>
      </div>
    );
  return (
    <form
      className="ev-form ev-waitlist"
      noValidate
      onSubmit={(submitted) => {
        submitted.preventDefault();
        if (editing) return;
        const checked = ticketWaitlistInputSchema
          .pick({ name: true, email: true })
          .safeParse({ name, email: email.trim() });
        if (!checked.success)
          return setError(
            checked.error.issues[0]?.message ?? "Add your name and email",
          );
        setError(null);
        const trap = new FormData(submitted.currentTarget).get("nickname");
        join.mutate(typeof trap === "string" && trap ? trap : undefined);
      }}
    >
      <p className="ev-register-text">
        Join the waitlist: if a place frees up, the first in line gets an email
        and {ticketLimits.offerHours} hours to buy it.
      </p>
      <div className="ev-field">
        <label htmlFor={ids.name}>Your name</label>
        <input
          id={ids.name}
          autoComplete="name"
          value={name}
          maxLength={ticketLimits.attendeeName}
          onChange={(change) => setName(change.target.value)}
        />
      </div>
      <div className="ev-field">
        <label htmlFor={ids.email}>Your email</label>
        <input
          id={ids.email}
          type="email"
          autoComplete="email"
          inputMode="email"
          value={email}
          maxLength={ticketLimits.email}
          onChange={(change) => setEmail(change.target.value)}
        />
      </div>
      <Honeypot />
      {error && (
        <p role="alert" className="ev-error">
          {error}
        </p>
      )}
      <button
        type="submit"
        className="site-btn"
        data-variant="outline-dark"
        disabled={join.isPending}
      >
        {join.isPending ? "One moment…" : "Join the waitlist"}
      </button>
    </form>
  );
}

/** A waitlist link's place (part B2b): kept, waiting, or over. */
function OfferBanner({
  offer,
  timeZone,
  leaving,
  onLeave,
}: {
  offer: NonNullable<EventTickets["offer"]>;
  timeZone: string;
  leaving: boolean;
  onLeave: () => void;
}) {
  return (
    <div className="ev-offer" role="status" data-state={offer.state}>
      <p className="ev-offer-words">
        {offer.words}
        {offer.state === "offered" && offer.until
          ? ` It's kept until ${whenWords(offer.until, timeZone)}.`
          : ""}
      </p>
      {offer.state !== "over" && (
        <button
          type="button"
          className="ev-cancel"
          disabled={leaving}
          onClick={onLeave}
        >
          {offer.state === "offered"
            ? "No thanks, pass it on"
            : "Leave the waitlist"}
        </button>
      )}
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
            {pay.approval
              ? `${formatPrice(pay.total, pay.currency)} authorised now, charged only if the host says yes`
              : `${formatPrice(pay.total, pay.currency)} · held for you until ${eventClock(pay.reservedUntil, event.timeZone)}`}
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
        checkoutUrl={pay.checkoutUrl}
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
    question: useId(),
  };
  const session = useQuery({ ...sessionOptions, enabled: !editing });
  const user = session.data?.user;
  // A waitlist email's link (part B2b): its kept place.
  const search = useRouterState({
    select: (state) => state.location.searchStr,
  });
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  });
  const offerToken = editing ? null : new URLSearchParams(search).get("offer");
  // The tickets as this visitor sees them: a members' tier's "you're one"
  // needs who they are, a waitlist link its place.
  const members = tickets.tiers.some((tier) => tier.members);
  const visitor = useQuery({
    ...visitorTicketsOptions(event.slug, offerToken),
    enabled: !editing && (!!offerToken || (members && !!user)),
  });
  // What a code opened (hidden tiers, a discount) replaces the page's
  // until it reloads.
  const [unlocked, setUnlocked] = useState<{
    code: string;
    sale: EventTickets;
  } | null>(null);
  const sale = unlocked?.sale ?? visitor.data?.tickets ?? tickets;
  const offer = sale.offer;
  const offered = offer?.state === "offered" ? offer : null;
  const [codeOpen, setCodeOpen] = useState(false);
  const [code, setCode] = useState("");
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [named, setNamed] = useState(false);
  const [attendees, setAttendees] = useState<Attendee[]>([]);
  const [orderAnswers, setOrderAnswers] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Errors>({});
  const [pay, setPay] = useState<Extract<
    TicketCheckout,
    { kind: "pay" }
  > | null>(null);
  const [issued, setIssued] = useState<Extract<
    TicketCheckout,
    { kind: "free" | "requested" }
  > | null>(null);
  const started = useRef(Date.now());
  useEffect(() => {
    if (!user) return;
    setName((was) => was || user.name || "");
    setEmail((was) => was || user.email || "");
  }, [user]);
  // A kept place is theirs: their name and email, and its one ticket.
  useEffect(() => {
    if (!offered?.tierId) return;
    setName((was) => was || offered.name);
    setEmail((was) => was || offered.email);
    setCounts({ [offered.tierId]: 1 });
  }, [offered?.tierId, offered?.name, offered?.email]);
  const leave = useMutation({
    mutationFn: () => leaveWaitlist(offerToken ?? ""),
    // Their place as it is now: over, with the server's words for it.
    onSuccess: async () => {
      setUnlocked(null);
      setCounts({});
      await visitor.refetch();
    },
    onError: () =>
      setErrors({ form: "That didn't go through. Try again in a moment." }),
  });
  // A members' tier this visitor can't buy, and the tiers on show: a kept
  // place shows only its own.
  const locked = (tier: PublicTicketTier) =>
    !!tier.members && !tier.members.you;
  const shownTiers = useMemo(
    () =>
      offered
        ? sale.tiers.filter((tier) => tier.id === offered.tierId)
        : sale.tiers,
    [sale.tiers, offered],
  );

  const chosen = useMemo(
    () =>
      shownTiers.flatMap((tier) => {
        const quantity = counts[tier.id] ?? 0;
        if (!quantity || tier.state !== "on_sale") return [];
        const typed = amounts[tier.id];
        const amount =
          tier.payWhatYouWant && typed !== undefined
            ? parseMoney(typed, sale.currency)
            : tier.price;
        return [{ tier, quantity, amount }];
      }),
    [shownTiers, sale.currency, counts, amounts],
  );
  const count = chosen.reduce((sum, line) => sum + line.quantity, 0);
  // Tickets that need the host's yes are requested (part B2b).
  const asking = chosen.some((line) => line.tier.approval);
  // Priced as checkout prices it: the discount (a code's or the group's,
  // whichever takes more off) and each paid ticket's booking fee.
  const pricing = priceTickets({
    lines: chosen.map((line) => ({
      tierId: line.tier.id,
      amount: line.amount ?? line.tier.price,
      quantity: line.quantity,
    })),
    fee: sale.fee,
    group: sale.groupDiscount,
    code: sale.discount,
  });
  const total = pricing.total;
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
  const orderQuestions = sale.questions.filter((each) => each.per === "order");
  const ticketQuestions = sale.questions.filter(
    (each) => each.per === "ticket",
  );
  const person = (index: number) => attendees[index] ?? blank;
  // An answer given clears the one asked for, which the next try checks.
  const answered = () =>
    setErrors((was) => (was.answers ? { ...was, answers: undefined } : was));
  const setPerson = (index: number, patch: Partial<Attendee>) => {
    if (patch.answers) answered();
    setAttendees((was) => {
      const next = [...was];
      next[index] = { ...(was[index] ?? blank), ...patch };
      return next;
    });
  };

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
        // The first ticket is the buyer's; the rest are named, or left to
        // be named later.
        attendees: labels.map((_, index) =>
          index === 0
            ? { name: "", email: "", answers: person(0).answers }
            : named
              ? person(index)
              : blank,
        ),
        answers: orderAnswers,
        code: unlocked?.code,
        offer: offered && offerToken ? offerToken : undefined,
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
      if (offered) void visitor.refetch();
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
    mutationFn: (typed: string) =>
      ticketsFor(event.slug, {
        code: typed,
        offer: offerToken ?? undefined,
      }),
    onSuccess: (answer, typed) => {
      const before = sale.tiers.filter((tier) => tier.hidden).length;
      const after =
        answer.tickets?.tiers.filter((tier) => tier.hidden).length ?? 0;
      if (!answer.tickets || (after <= before && !answer.tickets.discount))
        return setErrors({
          code:
            answer.tickets?.codeIssue ?? "That code doesn't open any tickets",
        });
      setErrors({});
      setUnlocked({ code: typed, sale: answer.tickets });
      setCodeOpen(false);
      setCode("");
    },
    onError: () => setErrors({ code: "That didn't go through. Try again." }),
  });

  /** The first answer missing: the order's, then each named ticket's. */
  const missingAnswer = () => {
    const own = ticketAnswers(sale.questions, orderAnswers, "order");
    if (own.issue) return own.issue;
    for (const [index] of labels.entries()) {
      const isNamed = index === 0 || (named && !!person(index).name.trim());
      if (!isNamed) continue;
      const theirs = ticketAnswers(
        sale.questions,
        person(index).answers,
        "ticket",
      );
      if (theirs.issue)
        return count > 1
          ? `Ticket ${index + 1}: ${theirs.issue}`
          : theirs.issue;
    }
    return null;
  };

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
    const missing = missingAnswer();
    if (missing) return setErrors({ answers: missing });
    if (asking && chosen.some((line) => !line.tier.approval))
      return setErrors({
        form: "Tickets that need the host's yes are bought on their own. Buy the others separately.",
      });
    setErrors({});
    const trap = new FormData(submitted.currentTarget).get("nickname");
    buy.mutate(typeof trap === "string" && trap ? trap : undefined);
  };

  if (issued?.kind === "requested")
    return (
      <Requested
        made={issued}
        email={email}
        timeZone={event.timeZone}
        onAgain={() => setIssued(null)}
      />
    );
  if (issued)
    return (
      <Issued
        made={issued.tickets}
        email={email}
        onAgain={() => setIssued(null)}
      />
    );
  const closed = event.status === "cancelled" || event.status === "ended";
  const onSale = shownTiers.some(
    (tier) => tier.state === "on_sale" && !locked(tier),
  );
  const paidOff = total > 0 && sale.checkout === "off";
  const discount = sale.discount;
  // Why the code typed takes nothing off these tickets, if it doesn't.
  const codeNote =
    discount && count > 0
      ? pricing.codeIssue === "not_these_tickets"
        ? `${discount.code} is for ${tierNames(discount.tierIds, sale) || "other"} tickets`
        : pricing.codeIssue === "minimum" && discount.minimum !== null
          ? `Spend ${formatPrice(discount.minimum, sale.currency)} on ${tierNames(discount.tierIds, sale) || "tickets"} to use ${discount.code}`
          : pricing.applied === "group"
            ? `The group discount takes more off, so ${discount.code} isn't used`
            : null
      : null;
  const group = sale.groupDiscount;
  const signIn = `/sign-in?redirect=${encodeURIComponent(`${pathname}${search}`)}`;
  return (
    <>
      {offer && (
        <OfferBanner
          offer={offer}
          timeZone={event.timeZone}
          leaving={leave.isPending}
          onLeave={() => leave.mutate()}
        />
      )}
      <form className="ev-form ev-tickets" noValidate onSubmit={submit}>
        {sale.soldOut && !closed && !offered && (
          <p className="ev-places" role="status">
            Sold out.
          </p>
        )}
        <ul className="ev-tiers" aria-label="Tickets">
          {shownTiers.map((tier) => {
            const quantity = counts[tier.id] ?? 0;
            const note = tierNote(tier, event.timeZone);
            const rules = tierRules(tier, !!user);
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
                    <p className="ev-tier-price">{priceWords(tier, sale)}</p>
                  </div>
                  {offered && tier.state === "on_sale" ? (
                    <span className="ev-chip">Kept for you</span>
                  ) : tier.state === "on_sale" && locked(tier) ? (
                    <span className="ev-chip" data-tone="muted">
                      Members
                    </span>
                  ) : tier.state === "on_sale" ? (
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
                {rules.map((rule) => (
                  <p key={rule} className="ev-fine">
                    {rule}
                  </p>
                ))}
                {locked(tier) && !user && tier.state === "on_sale" && (
                  <p className="ev-fine">
                    <a href={signIn}>Sign in</a> as a member to buy it.
                  </p>
                )}
                {tier.payWhatYouWant && quantity > 0 && (
                  <div className="ev-field">
                    <label htmlFor={`${ids.code}-${tier.id}`}>
                      You pay for each ({sale.currency})
                    </label>
                    <input
                      id={`${ids.code}-${tier.id}`}
                      inputMode="decimal"
                      value={
                        amounts[tier.id] ??
                        moneyInput(tier.price, sale.currency)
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
        {group && onSale && !closed && (
          <p className="ev-fine">
            {group.percentOff}% off every ticket when you buy {group.minTickets}{" "}
            or more.
          </p>
        )}
        {discount && unlocked && (
          <p className="ev-applied" role="status">
            <span>
              <strong>{discount.code}</strong> · {discountWords(discount, sale)}
            </span>
            <button
              type="button"
              className="ev-cancel"
              aria-label={`Take out ${discount.code}`}
              onClick={() => setUnlocked(null)}
            >
              Take out
            </button>
          </p>
        )}
        {sale.takesCodes &&
          !closed &&
          !offered &&
          (codeOpen ? (
            <div className="ev-field">
              <label htmlFor={ids.code}>Code</label>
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
              {unlocked ? "Use another code" : "Have a code?"}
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
            {orderQuestions.map((question) => (
              <QuestionField
                key={question.id}
                id={`${ids.question}-o-${question.id}`}
                question={question}
                value={orderAnswers[question.id] ?? ""}
                onChange={(next) => {
                  answered();
                  setOrderAnswers((was) => ({ ...was, [question.id]: next }));
                }}
              />
            ))}
            {ticketQuestions.length > 0 && (
              <fieldset className="ev-attendees">
                {count > 1 && (
                  <legend className="ev-attendee-label">
                    Ticket 1 · {labels[0]} (yours)
                  </legend>
                )}
                {ticketQuestions.map((question) => (
                  <QuestionField
                    key={question.id}
                    id={`${ids.question}-0-${question.id}`}
                    question={question}
                    prefix={count > 1 ? "Ticket 1" : undefined}
                    value={person(0).answers[question.id] ?? ""}
                    onChange={(next) =>
                      setPerson(0, {
                        answers: { ...person(0).answers, [question.id]: next },
                      })
                    }
                  />
                ))}
              </fieldset>
            )}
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
            {count > 1 && !named && (
              <p className="ev-fine">
                Not sure who's coming? They all come to you, and each ticket's
                page lets you put a name on it
                {sale.transfers ? " or send it on to its holder" : ""}.
              </p>
            )}
            {named && count > 1 && (
              <fieldset className="ev-attendees">
                <legend className="ev-sr">Who each ticket is for</legend>
                {labels.slice(1).map((label, at) => {
                  const index = at + 1;
                  const them = person(index);
                  return (
                    <div key={index} className="ev-attendee">
                      <p className="ev-attendee-label">
                        Ticket {index + 1} · {label}
                      </p>
                      <input
                        aria-label={`Ticket ${index + 1}: name`}
                        placeholder="Name"
                        autoComplete="off"
                        value={them.name}
                        maxLength={ticketLimits.attendeeName}
                        onChange={(change) =>
                          setPerson(index, { name: change.target.value })
                        }
                      />
                      <input
                        aria-label={`Ticket ${index + 1}: email`}
                        placeholder="Email"
                        type="email"
                        autoComplete="off"
                        value={them.email}
                        maxLength={ticketLimits.email}
                        onChange={(change) =>
                          setPerson(index, { email: change.target.value })
                        }
                      />
                      {them.name.trim() &&
                        ticketQuestions.map((question) => (
                          <QuestionField
                            key={question.id}
                            id={`${ids.question}-${index}-${question.id}`}
                            question={question}
                            prefix={`Ticket ${index + 1}`}
                            value={them.answers[question.id] ?? ""}
                            onChange={(next) =>
                              setPerson(index, {
                                answers: {
                                  ...them.answers,
                                  [question.id]: next,
                                },
                              })
                            }
                          />
                        ))}
                    </div>
                  );
                })}
                <p className="ev-fine">
                  One left blank is yours: it comes to you, and you can name it
                  later.
                </p>
              </fieldset>
            )}
            {errors.answers && (
              <p role="alert" className="ev-error">
                {errors.answers}
              </p>
            )}
            <Honeypot />
            {(pricing.discount > 0 || pricing.fees > 0) && (
              <dl className="ev-sum">
                <div>
                  <dt>
                    {count} ticket{count === 1 ? "" : "s"}
                  </dt>
                  <dd>{formatPrice(pricing.subtotal, sale.currency)}</dd>
                </div>
                {pricing.discount > 0 && (
                  <div>
                    <dt>
                      {pricing.applied === "code" && discount
                        ? discount.code
                        : `Group discount, ${group?.percentOff ?? 0}% off`}
                    </dt>
                    <dd>−{formatPrice(pricing.discount, sale.currency)}</dd>
                  </div>
                )}
                {pricing.fees > 0 && (
                  <div>
                    <dt>Booking fee{count === 1 ? "" : "s"}</dt>
                    <dd>{formatPrice(pricing.fees, sale.currency)}</dd>
                  </div>
                )}
              </dl>
            )}
            {codeNote && <p className="ev-fine">{codeNote}.</p>}
            <p className="ev-total">
              <span>
                {pricing.discount > 0 || pricing.fees > 0
                  ? "Total"
                  : `${count} ticket${count === 1 ? "" : "s"}`}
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
                : asking
                  ? count === 1
                    ? "Ask for a ticket"
                    : `Ask for ${count} tickets`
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
            {asking
              ? total > 0
                ? `The host says yes or no within ${ticketLimits.approvalDays} days. Your card is authorised for ${formatPrice(total, sale.currency)} through Stripe now and charged only if they say yes; then each ticket is emailed with its QR code.`
                : `The host says yes or no within ${ticketLimits.approvalDays} days, and we email you either way.`
              : total > 0
                ? `Paid securely online. We hold your tickets for ${ticketLimits.holdMinutes} minutes while you pay, then email each one with its QR code.`
                : "We'll email each ticket with its QR code to show at the door."}
            {sale.cancellation
              ? ` You can cancel a ticket from its page ${ticketCutoffWords(sale.cancellation.hoursBefore)}${total > 0 ? `, and get back what you paid for it${pricing.fees > 0 ? " (not the booking fee)" : ""}` : ""}.`
              : ""}
            {event.refundPolicy ? " See the refund policy below." : ""}
          </p>
        )}
        {pay && (
          <PayDialog event={event} pay={pay} onClose={() => setPay(null)} />
        )}
      </form>
      {sale.waitlist && !closed && !offer && (
        <WaitlistForm slug={event.slug} name={name} email={email} />
      )}
    </>
  );
}
