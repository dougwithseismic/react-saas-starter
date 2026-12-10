/*
 * A ticket's own page (PRD 147, part B1), /tickets/<signed token>: the
 * link in its email and on the order. It shows who it's for, the tier, when
 * and where, its QR code and number for the door, the online link from 15
 * minutes before the start, and Add to calendar. No account needed: the
 * link is the ticket. One that's void says why.
 *
 * Part B2a: until the event starts, its holder can put a name on it and
 * answer the event's questions, send it to someone else (this link then
 * stops working), or cancel it while the event's cut-off allows, getting
 * back what they paid for it.
 */
import {
  eventClock,
  eventShortDay,
  eventWhenWords,
  formatPrice,
  type PublicTicket,
  ticketAnswers,
  ticketCutoffWords,
  ticketEditInputSchema,
  ticketLimits,
  ticketTransferInputSchema,
} from "@repo/contracts";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useParams } from "@tanstack/react-router";
import {
  CalendarPlus,
  CircleCheck,
  MapPin,
  PencilLine,
  Send,
  Video,
  X,
} from "lucide-react";
import { type FormEvent, useId, useState } from "react";
import { ApiError } from "../../lib/auth-client";
import { queryClient } from "../../lib/query-client";
import { StoreFrame } from "../store/cart/frame";
import { QuestionField } from "./blocks/tickets";
import {
  cancelTicket,
  editTicket,
  ticketOptions,
  transferTicket,
} from "./queries";
import "./blocks/events.css";

/** What a failed change says: the server's words, or try again. */
const failureWords = (failure: unknown) =>
  failure instanceof ApiError && failure.status < 500
    ? failure.message
    : failure instanceof ApiError && failure.status === 503
      ? failure.message
      : "That didn't go through. Try again in a moment.";

function Where({ ticket }: { ticket: PublicTicket }) {
  const { venue, place } = ticket.event;
  const online = place === "online" || place === "hybrid";
  return (
    <>
      {venue && (venue.name || venue.address) && (
        <span className="block">
          {[venue.name, venue.address].filter(Boolean).join(", ")}
          {venue.mapUrl && (
            <>
              {" "}
              <a
                href={venue.mapUrl}
                className="ev-link"
                target="_blank"
                rel="noreferrer noopener"
              >
                Map
              </a>
            </>
          )}
        </span>
      )}
      {online && (
        <span className="block">{venue ? "Also online" : "Online"}</span>
      )}
    </>
  );
}

/** Its holder puts a name on it and answers the event's questions. */
function EditForm({
  token,
  ticket,
  onDone,
}: {
  token: string;
  ticket: PublicTicket;
  onDone: () => void;
}) {
  const ids = { name: useId(), question: useId() };
  const [name, setName] = useState(ticket.name);
  const [answers, setAnswers] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      ticket.answers
        .filter((answer) => ticket.questions.some((q) => q.id === answer.id))
        .map((answer) => [answer.id, answer.value]),
    ),
  );
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => editTicket(token, { name, answers }),
    onSuccess: (next) => {
      queryClient.setQueryData(ticketOptions(token).queryKey, next);
      onDone();
    },
    onError: (failure) => setError(failureWords(failure)),
  });
  const submit = (submitted: FormEvent) => {
    submitted.preventDefault();
    const checked = ticketEditInputSchema.shape.name.safeParse(name);
    if (!checked.success)
      return setError(checked.error.issues[0]?.message ?? "Enter a name");
    const missing = ticketAnswers(ticket.questions, answers, "ticket").issue;
    if (missing) return setError(missing);
    setError(null);
    save.mutate();
  };
  return (
    <form
      className="ev-form ev-manage"
      noValidate
      onSubmit={submit}
      aria-label="Name and answers"
    >
      <div className="ev-field">
        <label htmlFor={ids.name}>Who it's for</label>
        <input
          id={ids.name}
          value={name}
          maxLength={ticketLimits.attendeeName}
          autoComplete="off"
          onChange={(change) => setName(change.target.value)}
        />
      </div>
      {ticket.questions.map((question) => (
        <QuestionField
          key={question.id}
          id={`${ids.question}-${question.id}`}
          question={question}
          value={answers[question.id] ?? ""}
          onChange={(next) =>
            setAnswers((was) => ({ ...was, [question.id]: next }))
          }
        />
      ))}
      {error && (
        <p className="ev-error" role="alert">
          {error}
        </p>
      )}
      <div className="ev-manage-actions">
        <button type="submit" className="site-btn" disabled={save.isPending}>
          {save.isPending ? "Saving…" : "Save"}
        </button>
        <button
          type="button"
          className="site-btn"
          data-variant="outline-dark"
          onClick={onDone}
        >
          Keep it as it is
        </button>
      </div>
    </form>
  );
}

/** Sends it to someone else: theirs by email, and this link stops. */
function SendForm({
  token,
  onDone,
  onSent,
}: {
  token: string;
  onDone: () => void;
  onSent: (to: string) => void;
}) {
  const ids = { name: useId(), email: useId() };
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const send = useMutation({
    mutationFn: () => transferTicket(token, { name, email }),
    onSuccess: (answer) => onSent(answer.sentTo),
    onError: (failure) => setError(failureWords(failure)),
  });
  const submit = (submitted: FormEvent) => {
    submitted.preventDefault();
    const checked = ticketTransferInputSchema.safeParse({ name, email });
    if (!checked.success)
      return setError(
        checked.error.issues[0]?.message ?? "Check their details",
      );
    setError(null);
    send.mutate();
  };
  return (
    <form
      className="ev-form ev-manage"
      noValidate
      onSubmit={submit}
      aria-label="Send it to someone else"
    >
      <p className="ev-register-text">
        We'll email them the ticket with a new link. This page, and the QR code
        on it, stop working.
      </p>
      <div className="ev-field">
        <label htmlFor={ids.name}>Their name</label>
        <input
          id={ids.name}
          value={name}
          maxLength={ticketLimits.attendeeName}
          autoComplete="off"
          onChange={(change) => setName(change.target.value)}
        />
      </div>
      <div className="ev-field">
        <label htmlFor={ids.email}>Their email</label>
        <input
          id={ids.email}
          type="email"
          inputMode="email"
          value={email}
          maxLength={ticketLimits.email}
          autoComplete="off"
          onChange={(change) => setEmail(change.target.value)}
        />
      </div>
      {error && (
        <p className="ev-error" role="alert">
          {error}
        </p>
      )}
      <div className="ev-manage-actions">
        <button type="submit" className="site-btn" disabled={send.isPending}>
          {send.isPending ? "Sending…" : "Send the ticket"}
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
    </form>
  );
}

/** Cancels it, once asked to be sure: what comes back, and until when. */
function CancelForm({
  token,
  ticket,
  onDone,
}: {
  token: string;
  ticket: PublicTicket;
  onDone: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const cancel = useMutation({
    mutationFn: () => cancelTicket(token),
    onSuccess: () =>
      queryClient.invalidateQueries({
        queryKey: ticketOptions(token).queryKey,
      }),
    onError: (failure) => setError(failureWords(failure)),
  });
  const refund = ticket.cancellation?.refund ?? 0;
  return (
    <fieldset className="ev-form ev-manage">
      <legend className="ev-sr">Cancel it</legend>
      <p className="ev-register-text">
        {refund > 0
          ? `Cancel your ticket and get ${formatPrice(refund, ticket.currency)} back to the card you paid with${ticket.fee > 0 ? ` (the ${formatPrice(ticket.fee, ticket.currency)} booking fee isn't refunded)` : ""}. Refunds take 5 to 10 days to arrive.`
          : "Cancel your ticket so someone else can have the place."}{" "}
        This can't be undone.
      </p>
      {error && (
        <p className="ev-error" role="alert">
          {error}
        </p>
      )}
      <div className="ev-manage-actions">
        <button
          type="button"
          className="site-btn ev-danger"
          disabled={cancel.isPending}
          onClick={() => cancel.mutate()}
        >
          {cancel.isPending ? "Cancelling…" : "Yes, cancel my ticket"}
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
    </fieldset>
  );
}

type Panel = "edit" | "send" | "cancel" | null;

/** What its holder can do with it before the event: change, send, cancel. */
function Manage({ token, ticket }: { token: string; ticket: PublicTicket }) {
  const [open, setOpen] = useState<Panel>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  if (sentTo)
    return (
      <p className="ev-ticket-state" role="status">
        <Send size={18} aria-hidden="true" className="ev-ticket-icon" />
        Sent to {sentTo}. This link doesn't open the ticket any more.
      </p>
    );
  const zone = ticket.event.timeZone;
  const until = ticket.cancellation?.until;
  return (
    <section className="grid gap-3" aria-labelledby="ev-manage-title">
      <h2 id="ev-manage-title" className="t-sm font-semibold">
        Your ticket
      </h2>
      {open === null ? (
        <div className="ev-pass-actions">
          {ticket.editable && (
            <button
              type="button"
              className="site-btn"
              data-variant="outline-dark"
              onClick={() => setOpen("edit")}
            >
              <PencilLine size={16} aria-hidden="true" />
              {ticket.questions.length
                ? "Change the name or answers"
                : "Change the name"}
            </button>
          )}
          {ticket.transferable && (
            <button
              type="button"
              className="site-btn"
              data-variant="outline-dark"
              onClick={() => setOpen("send")}
            >
              <Send size={16} aria-hidden="true" />
              Send to someone else
            </button>
          )}
          {ticket.cancellation && (
            <button
              type="button"
              className="site-btn"
              data-variant="outline-dark"
              onClick={() => setOpen("cancel")}
            >
              <X size={16} aria-hidden="true" />
              Cancel it
            </button>
          )}
        </div>
      ) : open === "edit" ? (
        <EditForm token={token} ticket={ticket} onDone={() => setOpen(null)} />
      ) : open === "send" ? (
        <SendForm
          token={token}
          onDone={() => setOpen(null)}
          onSent={setSentTo}
        />
      ) : (
        <CancelForm
          token={token}
          ticket={ticket}
          onDone={() => setOpen(null)}
        />
      )}
      {open === null && (
        <p className="ev-fine">
          {until
            ? `You can cancel it until ${eventClock(until, zone)} on ${eventShortDay(until, zone)}.`
            : ticket.cancelHours !== null
              ? `Tickets could be cancelled here ${ticketCutoffWords(ticket.cancelHours)}.`
              : "Tickets to this event can't be cancelled here."}
        </p>
      )}
    </section>
  );
}

function Pass({ token, ticket }: { token: string; ticket: PublicTicket }) {
  const { event } = ticket;
  const live = ticket.status === "valid" && event.status !== "cancelled";
  const online = event.place === "online" || event.place === "hybrid";
  return (
    <div className="grid gap-6">
      {ticket.status === "void" ? (
        <p className="ev-banner" role="status">
          {ticket.voidReason}
        </p>
      ) : event.status === "cancelled" ? (
        <p className="ev-banner" role="status">
          This event is cancelled. Everyone with a ticket has been emailed.
        </p>
      ) : ticket.status === "held" ? (
        <p className="ev-banner" role="status">
          This ticket is waiting for its payment to go through.
        </p>
      ) : ticket.status === "pending" ? (
        <p className="ev-banner" role="status">
          {ticket.approvalUntil
            ? `This ticket is waiting for the host's yes, by ${eventClock(ticket.approvalUntil, event.timeZone)} on ${eventShortDay(ticket.approvalUntil, event.timeZone)}. We'll email you either way.`
            : "The host said yes: this ticket is valid once its payment goes through."}
        </p>
      ) : (
        <p className="ev-ticket-state" role="status">
          <CircleCheck
            size={18}
            aria-hidden="true"
            className="ev-ticket-icon"
          />
          {event.status === "ended"
            ? "This event has ended"
            : "Show this at the door"}
        </p>
      )}
      <article
        className="ev-pass"
        data-status={live ? "valid" : "void"}
        aria-label={`Ticket ${ticket.code}`}
      >
        <dl className="ev-pass-facts">
          <div>
            <dt>Name</dt>
            <dd>{ticket.name}</dd>
          </div>
          <div>
            <dt>Ticket</dt>
            <dd>
              {ticket.tier}
              {ticket.price > 0
                ? `, ${formatPrice(ticket.price, ticket.currency)}`
                : ", free"}
            </dd>
          </div>
          {ticket.answers.map((answer) => (
            <div key={answer.id}>
              <dt>{answer.label}</dt>
              <dd>{answer.value}</dd>
            </div>
          ))}
          <div>
            <dt>When</dt>
            <dd>
              {eventWhenWords(event)}
              {event.doorsOpenAt && (
                <span className="block text-(--muted)">
                  Doors open at {eventClock(event.doorsOpenAt, event.timeZone)}
                </span>
              )}
            </dd>
          </div>
          <div>
            <dt>Where</dt>
            <dd>
              <Where ticket={ticket} />
            </dd>
          </div>
        </dl>
        <div className="ev-pass-code">
          <img
            className="ev-pass-qr"
            src={`data:image/svg+xml;utf8,${encodeURIComponent(ticket.qr)}`}
            alt={`QR code for ticket ${ticket.code}`}
            width={248}
            height={248}
          />
          <p className="ev-pass-number">{ticket.code}</p>
        </div>
      </article>
      <div className="ev-pass-actions">
        {ticket.join ? (
          <a
            href={ticket.join}
            className="site-btn"
            target="_blank"
            rel="noreferrer noopener"
          >
            <Video size={16} aria-hidden="true" />
            Join online
          </a>
        ) : null}
        {live && event.status !== "ended" && (
          <>
            <a
              href={event.calendar.ics}
              className="site-btn"
              data-variant="outline-dark"
              download
            >
              <CalendarPlus size={16} aria-hidden="true" />
              Calendar file
            </a>
            <a
              href={event.calendar.google}
              className="site-btn"
              data-variant="outline-dark"
              target="_blank"
              rel="noreferrer noopener"
            >
              Google
            </a>
          </>
        )}
        <a href={event.href} className="site-btn" data-variant="outline-dark">
          <MapPin size={16} aria-hidden="true" />
          The event's page
        </a>
      </div>
      {live && online && !ticket.join && event.status !== "ended" && (
        <p className="ev-fine">
          The link to join shows here from 15 minutes before it starts.
        </p>
      )}
      {live &&
        event.status !== "ended" &&
        (ticket.editable || ticket.transferable || ticket.cancellation) && (
          <Manage token={token} ticket={ticket} />
        )}
      {event.refundPolicy && (
        <section className="grid gap-1" aria-labelledby="ev-pass-refunds">
          <h2 id="ev-pass-refunds" className="t-sm font-semibold">
            Refund policy
          </h2>
          <p className="ev-register-text whitespace-pre-line">
            {event.refundPolicy}
          </p>
        </section>
      )}
    </div>
  );
}

export default function TicketPage() {
  const { token } = useParams({ strict: false }) as { token?: string };
  const ticket = useQuery({
    ...ticketOptions(token ?? ""),
    enabled: !!token,
  });
  return (
    <StoreFrame>
      <div className="ck-page">
        <h1 className="ck-title">
          {ticket.data ? ticket.data.event.title : "Your ticket"}
        </h1>
        {ticket.isPending && token ? (
          <div className="ck-state" role="status">
            <span className="ck-spinner" aria-hidden="true" />
            <p className="t-lg">Finding your ticket…</p>
          </div>
        ) : ticket.error instanceof ApiError && ticket.error.status === 410 ? (
          <div className="ck-state" role="alert">
            <p className="t-lg">{ticket.error.message}</p>
            <p>Its new holder has it now, with a link of their own.</p>
          </div>
        ) : !ticket.data ? (
          <div className="ck-state" role="alert">
            <p className="t-lg">This link isn't a ticket.</p>
            <p>
              Use the link in your ticket's email. If it still doesn't work,
              reply to that email.
            </p>
          </div>
        ) : (
          <Pass token={token ?? ""} ticket={ticket.data} />
        )}
      </div>
    </StoreFrame>
  );
}
