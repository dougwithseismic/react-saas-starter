/*
 * A booking's own page (PRD 153, part A), /bookings/<signed token>: the
 * link in its emails, and where Stripe sends a booker once they've paid.
 * No account needed: the link is the booking. It says when the session is,
 * in the booker's time zone, with the meeting link, the calendar file and
 * Google's link once it's confirmed. A paid one waits here for Stripe's
 * webhook, checking every few seconds while its time is held.
 *
 * Until the type's cut-off before the start, the booker can move it to
 * another open time or cancel it (a paid one is refunded in full). Moving
 * runs the same checks as booking: a time someone else just took is
 * refused, and the times reload. Part B2: one booked from a package says
 * so, and cancelling it gives the session back to the package.
 */
import {
  bookingClock,
  bookingDayWords,
  bookingLengthWords,
  bookingWhenWords,
  calendarLinks,
  formatPrice,
  type PublicBooking,
} from "@repo/contracts";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useParams } from "@tanstack/react-router";
import {
  CalendarClock,
  CalendarPlus,
  CircleCheck,
  Video,
  X,
} from "lucide-react";
import { useState } from "react";
import { ApiError } from "../../lib/auth-client";
import { queryClient } from "../../lib/query-client";
import { StoreFrame } from "../store/cart/frame";
import {
  bookingMoveSlotsOptions,
  bookingOptions,
  cancelBooking,
  moveBooking,
} from "./queries";
import { failureWords } from "./shared";
import { browserZone, SlotPicker, ZoneSelect } from "./slot-picker";
import "./bookings.css";

/** Moves it: the type's open times, then a yes. */
function MoveForm({
  token,
  booking,
  onDone,
}: {
  token: string;
  booking: PublicBooking;
  onDone: () => void;
}) {
  const [zone, setZone] = useState(booking.timeZone || browserZone());
  const [slot, setSlot] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const slots = useQuery(bookingMoveSlotsOptions(token));
  const move = useMutation({
    mutationFn: (startsAt: string) => moveBooking(token, startsAt),
    onSuccess: (next) => {
      queryClient.setQueryData(bookingOptions(token).queryKey, next);
      void queryClient.invalidateQueries({
        queryKey: bookingMoveSlotsOptions(token).queryKey,
      });
      onDone();
    },
    onError: (failure) => {
      setError(failureWords(failure));
      if (failure instanceof ApiError && failure.status === 409) {
        setSlot(null);
        void slots.refetch();
      }
    },
  });
  const end = (start: string) =>
    new Date(new Date(start).getTime() + booking.minutes * 60_000);
  return (
    <section className="bk-manage" aria-label="Move it">
      <ZoneSelect zone={zone} onZone={setZone} />
      {slots.isPending ? (
        <p className="bk-muted" role="status">
          Finding open times…
        </p>
      ) : !slots.data ? (
        <p className="bk-error" role="alert">
          The times didn't load. Close this and try again.
        </p>
      ) : slots.data.slots.length === 0 ? (
        <p className="bk-muted">No other times are open just now.</p>
      ) : (
        <SlotPicker
          slots={slots.data.slots}
          zone={zone}
          chosen={slot}
          label="Choose a new time"
          onChoose={(next) => {
            setError(null);
            setSlot(next);
          }}
        />
      )}
      {slot && (
        <p className="bk-chosen" role="status">
          {bookingWhenWords({ startsAt: slot, endsAt: end(slot) }, zone)}
        </p>
      )}
      {error && (
        <p className="bk-error" role="alert">
          {error}
        </p>
      )}
      <div className="bk-actions">
        <button
          type="button"
          className="site-btn"
          disabled={!slot || move.isPending}
          onClick={() => slot && move.mutate(slot)}
        >
          {move.isPending ? "Moving…" : "Move it to this time"}
        </button>
        <button
          type="button"
          className="site-btn"
          data-variant="outline-dark"
          onClick={onDone}
        >
          Keep the time I have
        </button>
      </div>
    </section>
  );
}

/** Cancels it, once asked to be sure. */
function CancelForm({
  token,
  booking,
  onDone,
}: {
  token: string;
  booking: PublicBooking;
  onDone: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const cancel = useMutation({
    mutationFn: () => cancelBooking(token, ""),
    onSuccess: (next) =>
      queryClient.setQueryData(bookingOptions(token).queryKey, next),
    onError: (failure) => setError(failureWords(failure)),
  });
  return (
    <section className="bk-manage bk-form" aria-label="Cancel it">
      <p className="bk-muted">
        {booking.price > 0
          ? `Cancel your booking and get ${formatPrice(booking.price, booking.currency)} back to the card you paid with. Refunds take 5 to 10 days to arrive.`
          : booking.credit?.returns
            ? `Cancel your booking and the session goes back to your ${booking.credit.title}, to book another time.`
            : booking.credit
              ? `Cancel your booking so the time opens to someone else. The session doesn't go back to your ${booking.credit.title}, which can't be booked from any more.`
              : "Cancel your booking so the time opens to someone else."}{" "}
        This can't be undone.
      </p>
      {error && (
        <p className="bk-error" role="alert">
          {error}
        </p>
      )}
      <div className="bk-actions">
        <button
          type="button"
          className="site-btn bk-danger"
          disabled={cancel.isPending}
          onClick={() => cancel.mutate()}
        >
          {cancel.isPending ? "Cancelling…" : "Yes, cancel my booking"}
        </button>
        <button
          type="button"
          className="site-btn"
          data-variant="outline-dark"
          onClick={onDone}
        >
          Keep it
        </button>
      </div>
    </section>
  );
}

type Panel = "move" | "cancel" | null;

function Manage({ token, booking }: { token: string; booking: PublicBooking }) {
  const [open, setOpen] = useState<Panel>(null);
  const until = booking.changeUntil;
  const zone = booking.timeZone;
  return (
    <section className="bk-section" aria-labelledby="bk-manage-title">
      <h2 id="bk-manage-title" className="bk-step-title">
        Need to change it?
      </h2>
      {open === null ? (
        <div className="bk-actions">
          <button
            type="button"
            className="site-btn"
            data-variant="outline-dark"
            onClick={() => setOpen("move")}
          >
            <CalendarClock size={16} aria-hidden="true" />
            Move it
          </button>
          <button
            type="button"
            className="site-btn"
            data-variant="outline-dark"
            onClick={() => setOpen("cancel")}
          >
            <X size={16} aria-hidden="true" />
            Cancel it
          </button>
        </div>
      ) : open === "move" ? (
        <MoveForm
          token={token}
          booking={booking}
          onDone={() => setOpen(null)}
        />
      ) : (
        <CancelForm
          token={token}
          booking={booking}
          onDone={() => setOpen(null)}
        />
      )}
      {open === null && until && (
        <p className="bk-fine">
          You can move or cancel it here until {bookingClock(until, zone)} on{" "}
          {bookingDayWords(until, zone)}.
        </p>
      )}
    </section>
  );
}

function Details({
  token,
  booking,
}: {
  token: string;
  booking: PublicBooking;
}) {
  const zone = booking.timeZone;
  const confirmed = booking.status === "confirmed";
  const ended = new Date(booking.endsAt).getTime() < Date.now();
  const google = calendarLinks({
    id: token,
    title: booking.title,
    description: booking.meetingUrl ? `Join: ${booking.meetingUrl}` : "",
    startsAt: booking.startsAt,
    endsAt: booking.endsAt,
    location: booking.meetingUrl ?? "",
    url: typeof window === "undefined" ? "" : window.location.href,
  }).google;
  return (
    <div className="bk-booking">
      {booking.status === "held" ? (
        <div className="bk-banner bk-waiting" role="status">
          <span className="ck-spinner" aria-hidden="true" />
          {booking.confirming ? (
            <span>
              Your payment went through and we're confirming it. Your time stays
              held until it's done.
            </span>
          ) : (
            <span>
              Waiting for your payment to go through.
              {booking.reservedUntil &&
                ` Your time is held until ${bookingClock(booking.reservedUntil, zone)}.`}
            </span>
          )}
        </div>
      ) : booking.status === "cancelled" || booking.status === "expired" ? (
        <p className="bk-banner" role="status">
          {booking.cancelReason ?? "This booking is cancelled."}
          {booking.credit?.back &&
            ` The session went back to your ${booking.credit.title}.`}
        </p>
      ) : (
        <p className="bk-state" role="status">
          <CircleCheck size={18} aria-hidden="true" className="bk-icon" />
          {ended
            ? "This session has ended"
            : `You're booked. We've emailed ${booking.email}.`}
        </p>
      )}
      <dl className="bk-facts">
        <div>
          <dt>When</dt>
          <dd>
            {bookingWhenWords(booking, zone)}
            {booking.hostTimeZone !== zone && (
              <span className="bk-muted block">
                {bookingClock(booking.startsAt, booking.hostTimeZone)} for your
                host ({booking.hostTimeZone.replace(/_/g, " ")})
              </span>
            )}
          </dd>
        </div>
        <div>
          <dt>Length</dt>
          <dd>{bookingLengthWords(booking.minutes)}</dd>
        </div>
        <div>
          <dt>Booked by</dt>
          <dd>
            {booking.name}
            <span className="bk-muted block">{booking.email}</span>
          </dd>
        </div>
        <div>
          <dt>Price</dt>
          <dd>
            {booking.price > 0
              ? formatPrice(booking.price, booking.currency)
              : booking.credit
                ? `A session from your ${booking.credit.title}`
                : "Free"}
          </dd>
        </div>
      </dl>
      {confirmed && !ended && (
        <div className="bk-actions">
          {booking.meetingUrl && (
            <a
              href={booking.meetingUrl}
              className="site-btn"
              target="_blank"
              rel="noreferrer noopener"
            >
              <Video size={16} aria-hidden="true" />
              Join the call
            </a>
          )}
          {booking.calendar && (
            <a
              href={booking.calendar}
              className="site-btn"
              data-variant="outline-dark"
              download
            >
              <CalendarPlus size={16} aria-hidden="true" />
              Calendar file
            </a>
          )}
          <a
            href={google}
            className="site-btn"
            data-variant="outline-dark"
            target="_blank"
            rel="noreferrer noopener"
          >
            Google Calendar
          </a>
        </div>
      )}
      {confirmed && !ended && !booking.meetingUrl && (
        <p className="bk-fine">Your host will send where you're meeting.</p>
      )}
      {confirmed && booking.changeUntil ? (
        <Manage token={token} booking={booking} />
      ) : confirmed && !ended ? (
        <p className="bk-fine">
          It's too close to the start to move or cancel here. Reply to your
          confirmation email instead.
        </p>
      ) : null}
      {(booking.status === "cancelled" || booking.status === "expired") &&
        booking.typeHref && (
          <div className="bk-actions">
            <a href={booking.typeHref} className="site-btn">
              Choose a new time
            </a>
          </div>
        )}
    </div>
  );
}

export default function BookingPage() {
  const { token } = useParams({ strict: false }) as { token?: string };
  const booking = useQuery({
    ...bookingOptions(token ?? ""),
    enabled: !!token,
    // A held one waits for Stripe's webhook: ask again every few seconds.
    refetchInterval: (query) =>
      query.state.data?.status === "held" ? 3000 : false,
  });
  return (
    <StoreFrame>
      <div className="ck-page bk-page">
        <h1 className="ck-title">
          {booking.data ? booking.data.title : "Your booking"}
        </h1>
        {booking.isPending && token ? (
          <div className="ck-state" role="status">
            <span className="ck-spinner" aria-hidden="true" />
            <p className="t-lg">Finding your booking…</p>
          </div>
        ) : !booking.data ? (
          <div className="ck-state" role="alert">
            <p className="t-lg">This link isn't a booking.</p>
            <p>
              Use the link in your booking's email. If it still doesn't work,
              reply to that email.
            </p>
            <Link to="/book" className="site-btn" data-variant="outline-dark">
              See the sessions
            </Link>
          </div>
        ) : (
          <Details token={token ?? ""} booking={booking.data} />
        )}
      </div>
    </StoreFrame>
  );
}
