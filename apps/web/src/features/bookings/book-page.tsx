/*
 * A booking type's page (PRD 153, part A), /book/<slug>: its length,
 * price and description, the open times in the booker's time zone, and
 * their name and email. A free session is booked at once and opens the
 * booking's page. A paid one holds the time for 15 minutes while Stripe's
 * embedded checkout takes the payment in a dialog; Stripe then sends the
 * booker to the booking's page, which waits for the payment to land.
 * Someone else taking the time first is said plainly, and the times
 * reload. Part B2: a signed-in booker with a package of this session's
 * sessions left books from it (chosen for them, with paying instead as
 * the other choice): no checkout, confirmed at once.
 */
import {
  type BookingCreated,
  type BookingPage as BookingPageData,
  bookingClock,
  bookingCreateInputSchema,
  bookingCreditsLeftWords,
  bookingDayWords,
  bookingLengthWords,
  bookingLimits,
  bookingWhenWords,
  formatPrice,
} from "@repo/contracts";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "@tanstack/react-router";
import { Clock, CreditCard, X } from "lucide-react";
import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import { ApiError } from "../../lib/auth-client";
import { queryClient } from "../../lib/query-client";
import { useHydrated } from "../../lib/ssr";
import { sessionOptions } from "../auth/queries";
import { StoreFrame } from "../store/cart/frame";
import { EmbeddedStripe, isSafeCheckoutUrl } from "../store/cart/stripe-form";
import { bookingPageOptions, createBooking } from "./queries";
import { failureWords, tokenOf } from "./shared";
import { browserZone, SlotPicker, ZoneSelect } from "./slot-picker";
import "./bookings.css";

type Pay = Extract<BookingCreated, { kind: "pay" }>;

/** Stripe's form in a dialog, with how long the time is held. */
function PayDialog({
  title,
  pay,
  zone,
  onClose,
}: {
  title: string;
  pay: Pay;
  zone: string;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  // Opened once; leaving the page takes it away. Closing it in a cleanup
  // would fire its close event after a remount (React's strict mode) and
  // shut it at once.
  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="bk-pay"
      aria-labelledby={titleId}
      onClose={onClose}
      onCancel={(cancel) => {
        cancel.preventDefault();
        onClose();
      }}
    >
      <div className="bk-pay-head">
        <div>
          <h2 id={titleId} className="bk-pay-title t-h5">
            {title}
          </h2>
          <p className="bk-muted bk-small">
            {formatPrice(pay.total, pay.currency)} · held for you until{" "}
            {bookingClock(pay.reservedUntil, zone)}
          </p>
        </div>
        <button
          type="button"
          className="bk-pay-close"
          aria-label="Close the payment form"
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

/** Name, email and a note, under the chosen time. */
function DetailsForm({
  slug,
  page,
  slot,
  zone,
  onTaken,
  onPay,
  editing,
}: {
  slug: string;
  page: BookingPageData;
  slot: string;
  zone: string;
  onTaken: (message: string) => void;
  onPay: (pay: Pay) => void;
  /** In the page editor: the form shows, and books nothing. */
  editing?: boolean;
}) {
  const ids = {
    name: useId(),
    email: useId(),
    note: useId(),
    nickname: useId(),
  };
  const navigate = useNavigate();
  const opened = useRef(Date.now());
  const session = useQuery(sessionOptions);
  const user = session.data?.user;
  // Booking from a package needs the account: its name and email to start.
  const [name, setName] = useState(() =>
    page.credits.length ? (user?.name ?? "") : "",
  );
  const [email, setEmail] = useState(() =>
    page.credits.length ? (user?.email ?? "") : "",
  );
  const [creditId, setCreditId] = useState(page.credits[0]?.id ?? "");
  const [note, setNote] = useState("");
  const [nickname, setNickname] = useState("");
  const [problem, setProblem] = useState<{
    field: "name" | "email" | "note" | null;
    message: string;
  } | null>(null);
  const paid = page.type.price > 0 && !creditId;
  const book = useMutation({
    mutationFn: () =>
      createBooking(slug, {
        startsAt: slot,
        name,
        email,
        note,
        timeZone: zone,
        creditId: creditId || undefined,
        nickname: nickname || undefined,
        elapsedMs: Math.min(Date.now() - opened.current, 86_400_000),
      }),
    onSuccess: (made) => {
      if (made.kind === "booked")
        void navigate({
          to: "/bookings/$token",
          params: { token: tokenOf(made.href) },
        });
      else onPay(made);
    },
    onError: (failure) => {
      if (failure instanceof ApiError && failure.status === 409)
        return onTaken(failure.message);
      setProblem({ field: null, message: failureWords(failure) });
    },
  });
  const submit = (submitted: FormEvent) => {
    submitted.preventDefault();
    if (editing) return;
    const checked = bookingCreateInputSchema.safeParse({
      startsAt: slot,
      name,
      email,
      note,
      timeZone: zone,
    });
    if (!checked.success) {
      const issue = checked.error.issues[0];
      const field = issue?.path[0];
      return setProblem({
        field:
          field === "name" || field === "email" || field === "note"
            ? field
            : null,
        message: issue?.message ?? "Check your details",
      });
    }
    setProblem(null);
    book.mutate();
  };
  const end = new Date(
    new Date(slot).getTime() + page.type.minutes * 60_000,
  ).toISOString();
  const invalid = (field: "name" | "email" | "note") =>
    problem?.field === field || undefined;
  return (
    <form
      className="bk-form"
      noValidate
      onSubmit={submit}
      aria-labelledby={`${ids.name}-title`}
    >
      <h2 id={`${ids.name}-title`} className="bk-step-title">
        Your details
      </h2>
      <p className="bk-chosen" role="status">
        {bookingWhenWords({ startsAt: slot, endsAt: end }, zone)}
      </p>
      {page.credits.length > 0 && (
        <fieldset className="bk-credits">
          <legend>How to pay</legend>
          {page.credits.map((credit) => (
            <label key={credit.id} className="bk-credit">
              <input
                type="radio"
                name={`${ids.name}-credit`}
                checked={creditId === credit.id}
                onChange={() => setCreditId(credit.id)}
              />
              <span>
                From your {credit.title}
                <span className="bk-fine">
                  {bookingCreditsLeftWords(credit.left)}
                  {credit.expiresAt &&
                    `, until ${bookingDayWords(credit.expiresAt, zone)}`}
                </span>
              </span>
            </label>
          ))}
          {page.type.price > 0 && (
            <label className="bk-credit">
              <input
                type="radio"
                name={`${ids.name}-credit`}
                checked={!creditId}
                onChange={() => setCreditId("")}
              />
              <span>
                Pay {formatPrice(page.type.price, page.currency)} instead
              </span>
            </label>
          )}
        </fieldset>
      )}
      <div className="bk-field">
        <label htmlFor={ids.name}>Your name</label>
        <input
          id={ids.name}
          value={name}
          maxLength={bookingLimits.name}
          autoComplete="name"
          aria-invalid={invalid("name")}
          onChange={(change) => setName(change.target.value)}
        />
      </div>
      <div className="bk-field">
        <label htmlFor={ids.email}>Your email</label>
        <input
          id={ids.email}
          type="email"
          inputMode="email"
          value={email}
          maxLength={bookingLimits.email}
          autoComplete="email"
          aria-invalid={invalid("email")}
          onChange={(change) => setEmail(change.target.value)}
        />
      </div>
      <div className="bk-field">
        <label htmlFor={ids.note}>
          Anything to share beforehand{" "}
          <span className="bk-optional">(optional)</span>
        </label>
        <textarea
          id={ids.note}
          rows={3}
          value={note}
          maxLength={bookingLimits.note}
          aria-invalid={invalid("note")}
          onChange={(change) => setNote(change.target.value)}
        />
      </div>
      {/* People never see this; a bot fills it in. */}
      <div className="bk-trap" aria-hidden="true">
        <label htmlFor={ids.nickname}>Nickname</label>
        <input
          id={ids.nickname}
          name="nickname"
          tabIndex={-1}
          autoComplete="off"
          value={nickname}
          onChange={(change) => setNickname(change.target.value)}
        />
      </div>
      {problem && (
        <p className="bk-error" role="alert">
          {problem.message}
        </p>
      )}
      <button
        type="submit"
        className="site-btn"
        disabled={editing || book.isPending || (paid && !page.payable)}
      >
        {paid && <CreditCard size={16} aria-hidden="true" />}
        {book.isPending
          ? paid
            ? "Holding your time…"
            : "Booking…"
          : paid
            ? `Pay ${formatPrice(page.type.price, page.currency)} and book`
            : creditId
              ? "Book it from your package"
              : "Book it"}
      </button>
      <p className="bk-fine">
        {paid
          ? `We hold the time for ${bookingLimits.holdMinutes} minutes while you pay. The confirmation and the meeting link come by email.`
          : creditId
            ? "One session comes off your package; cancel in time and it goes back. The confirmation and the meeting link come by email."
            : "The confirmation and the meeting link come by email."}
      </p>
    </form>
  );
}

function Booking({
  slug,
  page,
  about = true,
  editing,
}: {
  slug: string;
  page: BookingPageData;
  /** The length, price and description beside the times. */
  about?: boolean;
  editing?: boolean;
}) {
  const [zone, setZone] = useState(browserZone);
  const [slot, setSlot] = useState<string | null>(null);
  const [taken, setTaken] = useState<string | null>(null);
  const [pay, setPay] = useState<Pay | null>(null);
  const [paying, setPaying] = useState(false);
  const { type } = page;
  const paid = type.price > 0;
  // A chosen time that's gone from the list (someone took it) unchooses.
  useEffect(() => {
    if (slot && !page.slots.includes(slot) && !pay) setSlot(null);
  }, [page.slots, slot, pay]);
  const onTaken = (message: string) => {
    setTaken(message);
    setSlot(null);
    void queryClient.invalidateQueries({
      queryKey: bookingPageOptions(slug).queryKey,
    });
  };
  return (
    <div className="bk-layout" data-bare={about ? undefined : ""}>
      <div className="bk-about">
        {about && (
          <>
            <p className="bk-type-facts">
              <Clock size={16} aria-hidden="true" />
              {bookingLengthWords(type.minutes)}
              <span aria-hidden="true">·</span>
              {paid ? formatPrice(type.price, page.currency) : "Free"}
            </p>
            {type.description && (
              <p className="bk-type-text whitespace-pre-line">
                {type.description}
              </p>
            )}
          </>
        )}
        <ZoneSelect zone={zone} onZone={setZone} />
        {zone !== page.hostTimeZone && (
          <p className="bk-fine">
            Your host is on {page.hostTimeZone.replace(/_/g, " ")} time.
          </p>
        )}
      </div>
      <div className="bk-main">
        {paid && !page.payable && (
          <p className="bk-banner" role="status">
            This session can't be paid for just now. Try again later.
          </p>
        )}
        {page.credits.length > 0 && (
          <p className="bk-note" role="status">
            You have{" "}
            {bookingCreditsLeftWords(
              page.credits.reduce((sum, credit) => sum + credit.left, 0),
            )}{" "}
            from your package: choose a time and book with nothing to pay.
          </p>
        )}
        {taken && (
          <p className="bk-banner" role="alert">
            {taken}
          </p>
        )}
        {pay ? (
          <div className="bk-held" role="status">
            <p className="t-lg">
              Your time is held until {bookingClock(pay.reservedUntil, zone)}.
            </p>
            <p className="bk-muted">
              Pay to confirm it. If you don't, it opens to others again.
            </p>
            <div className="bk-actions">
              <button
                type="button"
                className="site-btn"
                onClick={() => setPaying(true)}
              >
                <CreditCard size={16} aria-hidden="true" />
                Pay {formatPrice(pay.total, pay.currency)}
              </button>
              <Link
                to="/bookings/$token"
                params={{ token: tokenOf(pay.href) }}
                className="site-btn"
                data-variant="outline-dark"
              >
                Your booking's page
              </Link>
            </div>
          </div>
        ) : page.slots.length === 0 ? (
          <div className="ck-state">
            <p className="t-lg">No times are open just now.</p>
            <p className="bk-muted">Check back soon: new times open daily.</p>
          </div>
        ) : (
          <>
            <SlotPicker
              slots={page.slots}
              zone={zone}
              chosen={slot}
              onChoose={(next) => {
                setTaken(null);
                setSlot(next);
              }}
            />
            {slot && (
              <DetailsForm
                key={slot}
                slug={slug}
                page={page}
                slot={slot}
                zone={zone}
                onTaken={onTaken}
                onPay={(next) => {
                  if (next.checkoutUrl && isSafeCheckoutUrl(next.checkoutUrl)) {
                    setPay(next);
                    window.location.assign(next.checkoutUrl);
                    return;
                  }
                  setPay(next);
                  setPaying(true);
                }}
                editing={editing}
              />
            )}
          </>
        )}
      </div>
      {pay && paying && (
        <PayDialog
          title={type.title}
          pay={pay}
          zone={zone}
          onClose={() => setPaying(false)}
        />
      )}
    </div>
  );
}

/** A type's open times, fresh when the tab comes back as others book. */
const timesQuery = (slug: string) => ({
  ...bookingPageOptions(slug),
  enabled: !!slug,
  refetchOnWindowFocus: true,
});

/**
 * A type's open times and the form to book one, or why there are none:
 * what /book/<slug> has always drawn under the type's name, and the Times
 * block draws on the page designed in the editor (PRD 156, part D). In
 * the editor it's `sample`, which books nothing.
 */
export function TypeTimes({
  slug,
  about,
  sample,
}: {
  slug: string;
  about?: boolean;
  sample?: BookingPageData;
}) {
  const page = useQuery({
    ...timesQuery(slug),
    enabled: !!slug && !sample,
  });
  // The times are never in the server's HTML (a designed page is rendered
  // there), so hydration draws what the server did.
  const hydrated = useHydrated();
  // Each type's form is its own: another type's link starts it afresh.
  if (sample)
    return (
      <Booking key={slug} slug={slug} page={sample} about={about} editing />
    );
  return (page.isPending || !hydrated) && slug ? (
    <div className="ck-state" role="status">
      <span className="ck-spinner" aria-hidden="true" />
      <p className="t-lg">Finding open times…</p>
    </div>
  ) : page.error instanceof ApiError && page.error.status === 404 ? (
    <div className="ck-state" role="alert">
      <p className="t-lg">This session isn't open for booking.</p>
      <Link to="/book" className="site-btn" data-variant="outline-dark">
        See the sessions
      </Link>
    </div>
  ) : !page.data ? (
    <div className="ck-state" role="alert">
      <p className="t-lg">The times didn't load.</p>
      <button
        type="button"
        className="site-btn"
        data-variant="outline-dark"
        onClick={() => page.refetch()}
      >
        Try again
      </button>
    </div>
  ) : (
    <Booking key={slug} slug={slug} page={page.data} about={about} />
  );
}

export default function BookPage() {
  const { slug } = useParams({ strict: false }) as { slug?: string };
  const page = useQuery(timesQuery(slug ?? ""));
  return (
    <StoreFrame>
      <div className="ck-page bk-page">
        <p className="bk-crumb">
          <Link to="/book">All sessions</Link>
        </p>
        <h1 className="ck-title">
          {page.data ? page.data.type.title : "Book a session"}
        </h1>
        <TypeTimes slug={slug ?? ""} />
      </div>
    </StoreFrame>
  );
}
