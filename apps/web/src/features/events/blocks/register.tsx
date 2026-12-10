/*
 * An event's registration box and Add to calendar (PRD 147, part A), shared
 * by Event details and the event's own blocks (PRD 155, part B): the free
 * registration form, or the tickets box for an event that sells them
 * (./tickets), and the visitor's registration once they have one.
 *
 * Registering needs a name and an email, no account. The answer is the
 * registration's own page: this page with its signed link
 * (`?registration=`), which shows their place, the online link once it
 * opens and a way to cancel. A signed-in member who registered with their
 * email sees theirs without the link.
 */
import {
  type EventRegistration,
  eventClock,
  eventRegistrationInputSchema,
  eventsAddress,
  type PublicEvent,
} from "@repo/contracts";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useRouter, useRouterState } from "@tanstack/react-router";
import { CalendarPlus, CircleCheck, Video } from "lucide-react";
import {
  type FormEvent,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { ApiError } from "../../../lib/auth-client";
import { queryClient } from "../../../lib/query-client";
import { Honeypot } from "../../audience/fields";
import { sessionOptions } from "../../auth/queries";
import { EText, SiteLink, useEditing } from "../../site/kit/editable";
import {
  cancelRegistration,
  mineOptions,
  publicEventOptions,
  registerFor,
  registrationOptions,
} from "../queries";
import { TicketSale } from "./tickets";

const defaultNewsletterLabel = "Also send me the newsletter";

/** The token in a registration's address. */
const tokenOf = (href: string) =>
  new URL(href, "https://site.invalid").searchParams.get("registration");

/**
 * Add to calendar: the calendar file, Google and Outlook. `heading` may be
 * an editable text; `children` go under it (the visitor's own time).
 */
export function AddToCalendar({
  event,
  heading = "Add to your calendar",
  children,
}: {
  event: PublicEvent;
  heading?: ReactNode;
  children?: ReactNode;
}) {
  const editing = useEditing();
  const still = editing
    ? (click: { preventDefault: () => void }) => click.preventDefault()
    : undefined;
  return (
    <div className="ev-register">
      {heading != null && (
        <h2 className="t-sm font-semibold text-(--ink)">{heading}</h2>
      )}
      {children}
      <div className="ev-calendar">
        <a
          href={event.calendar.ics}
          className="site-btn"
          data-variant="outline-dark"
          download
          onClick={still}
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
          onClick={still}
        >
          Google
        </a>
        <a
          href={event.calendar.outlook}
          className="site-btn"
          data-variant="outline-dark"
          target="_blank"
          rel="noreferrer noopener"
          onClick={still}
        >
          Outlook
        </a>
      </div>
    </div>
  );
}

/** Their registration: their place, the online link, and cancelling. */
function Ticket({
  event,
  registration,
  onAgain,
}: {
  event: PublicEvent;
  registration: EventRegistration;
  onAgain: () => void;
}) {
  const [asking, setAsking] = useState(false);
  const token = tokenOf(registration.href);
  const cancel = useMutation({
    mutationFn: () => cancelRegistration(token ?? ""),
    onSuccess: (cancelled) => {
      if (token)
        queryClient.setQueryData(
          registrationOptions(token).queryKey,
          cancelled,
        );
      queryClient.setQueryData(mineOptions(event.slug).queryKey, {
        registration: cancelled,
      });
      setAsking(false);
      void queryClient.invalidateQueries({
        queryKey: publicEventOptions(event.slug).queryKey,
      });
    },
  });
  const { status } = registration;
  const opens = event.online
    ? eventClock(event.online.opensAt, event.timeZone)
    : null;
  return (
    <div className="ev-ticket">
      <p className="ev-ticket-state" role="status">
        <CircleCheck size={18} aria-hidden="true" className="ev-ticket-icon" />
        {status === "going"
          ? "You're going"
          : status === "waitlist"
            ? `You're on the waitlist${registration.position ? `, number ${registration.position}` : ""}`
            : "Your registration is cancelled"}
      </p>
      <p className="ev-register-text">
        {status === "cancelled"
          ? `${registration.name}, your place went back to the list.`
          : status === "waitlist"
            ? `${registration.name}, we'll email ${registration.email} if a place frees up.`
            : `${registration.name}, we emailed your confirmation and calendar file to ${registration.email}.`}
      </p>
      {status === "going" &&
        (registration.join ? (
          <a
            href={registration.join}
            className="site-btn"
            target="_blank"
            rel="noreferrer noopener"
          >
            <Video size={16} aria-hidden="true" />
            Join online
          </a>
        ) : event.online && event.status !== "ended" ? (
          <p className="ev-fine">
            The link to join shows here and is emailed from {opens}{" "}
            {event.online.link ? "" : "once the host adds it"}.
          </p>
        ) : null)}
      {status === "going" && registration.stream && (
        <a
          href={registration.stream}
          className="site-btn"
          data-variant="outline-dark"
          target="_blank"
          rel="noreferrer noopener"
        >
          Watch the stream
        </a>
      )}
      {registration.canCancel &&
        (asking ? (
          <div className="grid gap-2">
            <p className="ev-register-text">
              Give your place back? Someone on the waitlist gets it.
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="site-btn"
                data-variant="dark"
                disabled={cancel.isPending}
                onClick={() => cancel.mutate()}
              >
                {cancel.isPending ? "Cancelling…" : "Yes, cancel"}
              </button>
              <button
                type="button"
                className="site-btn"
                data-variant="outline-dark"
                onClick={() => setAsking(false)}
              >
                Keep my place
              </button>
            </div>
            {cancel.isError && (
              <p role="alert" className="ev-error">
                {cancel.error.message}
              </p>
            )}
          </div>
        ) : (
          <button
            type="button"
            className="ev-cancel"
            onClick={() => setAsking(true)}
          >
            Cancel my registration
          </button>
        ))}
      {status === "cancelled" && event.registration.open && (
        <button type="button" className="ev-cancel" onClick={onAgain}>
          Register again
        </button>
      )}
    </div>
  );
}

type Errors = Partial<Record<"name" | "email" | "form", string>>;

function RegisterForm({
  event,
  newsletterLabel,
  onRegistered,
}: {
  event: PublicEvent;
  newsletterLabel: string;
  onRegistered: (registration: EventRegistration) => void;
}) {
  const editing = useEditing();
  const ids = { name: useId(), email: useId(), news: useId() };
  const session = useQuery({ ...sessionOptions, enabled: !editing });
  const user = session.data?.user;
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [newsletter, setNewsletter] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [already, setAlready] = useState(false);
  const started = useRef(Date.now());
  // A signed-in member's name and email, until they type their own.
  useEffect(() => {
    if (!user) return;
    setName((was) => was || user.name || "");
    setEmail((was) => was || user.email || "");
  }, [user]);
  const register = useMutation({
    mutationFn: (nickname: string | undefined) =>
      registerFor(event.slug, {
        name,
        email,
        newsletter,
        consent: newsletter ? newsletterLabel : undefined,
        nickname,
        elapsedMs: Date.now() - started.current,
      }),
    onSuccess: (answer) => {
      void queryClient.invalidateQueries({
        queryKey: publicEventOptions(event.slug).queryKey,
      });
      if (answer.result === "registered" && answer.registration)
        return onRegistered(answer.registration);
      setAlready(true);
    },
    onError: (failure) =>
      setErrors({
        form:
          failure instanceof ApiError && failure.status < 500
            ? failure.message
            : "That didn't go through. Try again in a moment.",
      }),
  });
  const submit = (submitted: FormEvent<HTMLFormElement>) => {
    submitted.preventDefault();
    if (editing) return;
    const checked = eventRegistrationInputSchema.safeParse({ name, email });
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
    setAlready(false);
    const trap = new FormData(submitted.currentTarget).get("nickname");
    register.mutate(typeof trap === "string" && trap ? trap : undefined);
  };
  const full = event.placesLeft === 0;
  if (already)
    return (
      <div className="ev-ticket" role="status">
        <p className="ev-ticket-state">
          <CircleCheck
            size={18}
            aria-hidden="true"
            className="ev-ticket-icon"
          />
          Check your email
        </p>
        <p className="ev-register-text">
          {email} is already registered, so we've sent the link to that
          registration again.
        </p>
        <button
          type="button"
          className="ev-cancel"
          onClick={() => setAlready(false)}
        >
          Use another email
        </button>
      </div>
    );
  return (
    <form className="ev-form" noValidate onSubmit={submit}>
      <div className="ev-field">
        <label htmlFor={ids.name}>Name</label>
        <input
          id={ids.name}
          name="name"
          autoComplete="name"
          value={name}
          maxLength={100}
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
        <label htmlFor={ids.email}>Email</label>
        <input
          id={ids.email}
          name="email"
          type="email"
          autoComplete="email"
          inputMode="email"
          value={email}
          maxLength={254}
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
      <div className="ev-check">
        <input
          id={ids.news}
          type="checkbox"
          checked={newsletter}
          onChange={(change) => setNewsletter(change.target.checked)}
        />
        <label htmlFor={ids.news}>
          <EText path="newsletterLabel" placeholder={defaultNewsletterLabel} />
        </label>
      </div>
      <Honeypot />
      <button type="submit" className="site-btn" disabled={register.isPending}>
        {register.isPending
          ? "Registering…"
          : full
            ? "Join the waitlist"
            : "Register"}
      </button>
      {errors.form && (
        <p role="alert" className="ev-error">
          {errors.form}
        </p>
      )}
      <p className="ev-fine">
        Free. We'll email your confirmation, the calendar file and a link to
        cancel. A newsletter tick asks you to confirm by email first.
      </p>
    </form>
  );
}

/**
 * The registration box, or the tickets box for an event that sells them:
 * its words come from the block's own props (registerHeading, ticketsText
 * …), so Event details and the Register block draw the same box. The box
 * for the page's own event has the id `register`, where the
 * `{event.register}` field's links jump.
 */
export function RegisterBox({
  event,
  preview,
  newsletterLabel: typedLabel,
  anchor = true,
}: {
  event: PublicEvent;
  preview: boolean;
  /** The block's own words beside the newsletter box, if any. */
  newsletterLabel?: string;
  /** Whether `{event.register}`'s links jump here: the page's own event's box. */
  anchor?: boolean;
}) {
  const id = anchor ? "register" : undefined;
  const newsletterLabel = typedLabel?.trim() || defaultNewsletterLabel;
  const editing = useEditing();
  const router = useRouter();
  const search = useRouterState({ select: (s) => s.location.searchStr });
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const linked = editing
    ? null
    : new URLSearchParams(search).get("registration");
  const session = useQuery({ ...sessionOptions, enabled: !editing });
  const signedIn = !!session.data?.user;
  const fromToken = useQuery({
    ...registrationOptions(linked ?? ""),
    enabled: !!linked,
  });
  // The emailed link is one event's: a page that shows other events'
  // boxes too leaves those be. Its event once it's read, else the page's.
  const at = eventsAddress(pathname);
  const token =
    linked &&
    (fromToken.data
      ? fromToken.data.event.slug === event.slug
      : at?.kind !== "event" || at.slug === event.slug)
      ? linked
      : null;
  const mine = useQuery({
    ...mineOptions(event.slug),
    enabled: !editing && !token && signedIn && !preview,
  });
  const [again, setAgain] = useState(false);
  const registration = again
    ? null
    : token
      ? (fromToken.data ?? null)
      : (mine.data?.registration ?? null);
  const onRegistered = (made: EventRegistration) => {
    const next = tokenOf(made.href);
    setAgain(false);
    if (next) {
      queryClient.setQueryData(registrationOptions(next).queryKey, made);
      // The page's own event: its page, with the link. A box for another
      // event (on the home page, say) keeps the visitor where they are,
      // confirmed in place, the link added to this page's address.
      const here = new URLSearchParams(search);
      here.set("registration", next);
      void router.navigate({
        href: anchor ? made.href : `${pathname}?${here}`,
        replace: true,
        resetScroll: false,
        viewTransition: false,
      });
    }
    queryClient.setQueryData(mineOptions(event.slug).queryKey, {
      registration: made,
    });
  };
  // An event that sells tickets (part B) takes no free registrations.
  if (event.tickets)
    return (
      <div className="ev-register" id={id}>
        <EText
          path="ticketsHeading"
          as="h2"
          placeholder="Get your tickets"
          className="t-h4"
        />
        <EText
          path="ticketsText"
          as="p"
          multiline
          placeholder="A line on what a ticket gets them"
          className="ev-register-text"
        />
        {event.status === "cancelled" || event.status === "ended" ? (
          <p className="ev-register-text" role="status">
            {event.registration.reason ?? "Tickets are no longer on sale."}
          </p>
        ) : (
          <TicketSale event={event} tickets={event.tickets} />
        )}
      </div>
    );
  const places =
    event.status === "cancelled" || event.status === "ended"
      ? null
      : event.placesLeft === null
        ? event.going > 0
          ? `${event.going} going`
          : null
        : event.placesLeft === 0
          ? "It's full. Join the waitlist and we'll email you if a place frees up."
          : event.placesLeft === 1
            ? "1 place left"
            : `${event.placesLeft} places left`;
  return (
    <div className="ev-register" id={id}>
      <EText
        path="registerHeading"
        as="h2"
        placeholder="Save your place"
        className="t-h4"
      />
      <EText
        path="registerText"
        as="p"
        multiline
        placeholder="A line on what they get by registering"
        className="ev-register-text"
      />
      {places && <p className="ev-places">{places}</p>}
      {token && fromToken.isPending ? (
        <p className="ev-register-text">Finding your registration…</p>
      ) : token && fromToken.isError ? (
        <div className="grid gap-2">
          <p role="alert" className="ev-error">
            This registration link doesn't work any more. Register again below,
            or use the newest link we emailed you.
          </p>
          <SiteLink href={pathname} className="ev-cancel">
            Back to the event
          </SiteLink>
        </div>
      ) : registration ? (
        <Ticket
          event={event}
          registration={registration}
          onAgain={() => {
            setAgain(true);
            if (token)
              void router.navigate({
                href: pathname,
                replace: true,
                resetScroll: false,
              });
          }}
        />
      ) : event.registration.open || editing ? (
        <RegisterForm
          event={event}
          newsletterLabel={newsletterLabel}
          onRegistered={onRegistered}
        />
      ) : (
        <p className="ev-register-text" role="status">
          {event.registration.reason ?? "Registration is closed."}
        </p>
      )}
    </div>
  );
}
