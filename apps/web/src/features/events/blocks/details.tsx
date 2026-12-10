/*
 * The Event details block (PRD 147, part A), on the Event system page that
 * shows every event at /events/<slug>: its cover, title and summary, when
 * (in its own zone, and the visitor's), where (the venue and its map, or
 * online), the description, hosts, agenda, getting there, questions and
 * refund policy, and beside them free registration and Add to calendar.
 * An event that sells tickets (part B) has its tiers there instead
 * (./tickets).
 *
 * Registering needs a name and an email, no account. The answer is the
 * registration's own page: this page with its signed link
 * (`?registration=`), which shows their place, the online link once it
 * opens and a way to cancel. A signed-in member who registered with their
 * email sees theirs without the link. In the editor, with no event to show,
 * it draws a sample event.
 */
import {
  type EventRegistration,
  eventClock,
  eventRegistrationInputSchema,
  eventsPath,
  type PublicEvent,
} from "@repo/contracts";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useRouter, useRouterState } from "@tanstack/react-router";
import {
  CalendarDays,
  CalendarPlus,
  CircleCheck,
  Clock,
  MapPin,
  Repeat,
  Video,
} from "lucide-react";
import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import { ApiError } from "../../../lib/auth-client";
import { queryClient } from "../../../lib/query-client";
import { Honeypot } from "../../audience/fields";
import { sessionOptions } from "../../auth/queries";
import { CommunityMarkdown } from "../../community/body";
import { cx, PAD_Y, Section, WRAP } from "../../site/blocks/pages/shared";
import { EText, SiteLink, useEditing, useSite } from "../../site/kit/editable";
import { useMediaImage } from "../../site/kit/media";
import { defineBlock } from "../../site/kit/ui";
import {
  cancelRegistration,
  mineOptions,
  publicEventOptions,
  registerFor,
  registrationOptions,
} from "../queries";
import { sampleEvent } from "./sample";
import {
  Agenda,
  EventNote,
  EventWhen,
  Fact,
  Faqs,
  Hosts,
  RefundPolicy,
  VenueFact,
  VenueNotes,
} from "./shared";
import { TicketSale } from "./tickets";

export type EventDetailsProps = {
  showCover?: boolean;
  showHosts?: boolean;
  showAgenda?: boolean;
  showFaqs?: boolean;
  registerHeading?: string;
  registerText?: string;
  /** For an event that sells tickets (part B), in place of registering. */
  ticketsHeading?: string;
  ticketsText?: string;
  /** The newsletter box's words, kept with each tick as its consent. */
  newsletterLabel?: string;
};

const defaultNewsletterLabel = "Also send me the newsletter";

/** The token in a registration's address. */
const tokenOf = (href: string) =>
  new URL(href, "https://site.invalid").searchParams.get("registration");

function Cover({ cover }: { cover: NonNullable<PublicEvent["cover"]> }) {
  const attributes = useMediaImage(cover.src, cover.alt, {
    sizes: "(max-width: 810px) 100vw, 760px",
    eager: true,
  });
  return (
    <div className="ev-cover">
      <img {...attributes} alt={cover.alt} />
    </div>
  );
}

function AddToCalendar({ event }: { event: PublicEvent }) {
  const editing = useEditing();
  const still = editing
    ? (click: { preventDefault: () => void }) => click.preventDefault()
    : undefined;
  return (
    <div className="ev-register">
      <p className="t-sm font-semibold text-(--ink)">Add to your calendar</p>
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

function Register({
  event,
  preview,
  newsletterLabel,
}: {
  event: PublicEvent;
  preview: boolean;
  newsletterLabel: string;
}) {
  const editing = useEditing();
  const router = useRouter();
  const search = useRouterState({ select: (s) => s.location.searchStr });
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const token = editing
    ? null
    : new URLSearchParams(search).get("registration");
  const session = useQuery({ ...sessionOptions, enabled: !editing });
  const signedIn = !!session.data?.user;
  const fromToken = useQuery({
    ...registrationOptions(token ?? ""),
    enabled: !!token,
  });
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
      void router.navigate({
        href: made.href,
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
      <div className="ev-register" id="ev-register">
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
    <div className="ev-register" id="ev-register">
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

function EventDetailsView({
  showCover = true,
  showHosts = true,
  showAgenda = true,
  showFaqs = true,
  newsletterLabel,
}: EventDetailsProps) {
  const editing = useEditing();
  const { events } = useSite();
  const own = events?.kind === "event" ? events : null;
  const preview = own?.preview ?? false;
  // The page's event, kept fresh after registering (places left, going).
  const fresh = useQuery({
    ...publicEventOptions(own?.event.slug ?? ""),
    enabled: !!own && !preview && !editing,
    initialData: own?.event,
  });
  if (!own && !editing) return null;
  const event = (own ? fresh.data : null) ?? own?.event ?? sampleEvent;
  // The editor's Previewing can choose the made-up event (PRD 155).
  const sample = !own || own.event.id === sampleEvent.id;
  const label = newsletterLabel?.trim() || defaultNewsletterLabel;
  return (
    <Section className="bg-white">
      <div className={cx(WRAP, PAD_Y)}>
        {sample && (
          <EventNote>
            This shows a sample event. Every event for anyone, at
            /events/&lt;its address&gt;, is drawn with this design; add them in
            Admin → Events.
          </EventNote>
        )}
        {preview && (
          <EventNote warn>
            A draft: only admins see this page until the event is published.
          </EventNote>
        )}
        {event.audience === "anyone" && (
          <nav className="ev-crumbs" aria-label="Breadcrumb">
            <SiteLink href={eventsPath}>Events</SiteLink>
            <span aria-hidden="true">/</span>
            <span aria-current="page">{event.title}</span>
          </nav>
        )}
        <div className="ev-page">
          <div className="min-w-0">
            {showCover && event.cover?.src && <Cover cover={event.cover} />}
            <header className="ev-head">
              {(event.category ||
                event.status === "live" ||
                event.status === "ended") && (
                <div className="ev-card-flags">
                  {event.status === "live" && (
                    <span className="ev-chip" data-tone="accent">
                      On now
                    </span>
                  )}
                  {event.status === "ended" && (
                    <span className="ev-chip" data-tone="muted">
                      Ended
                    </span>
                  )}
                  {event.category && (
                    <span className="ev-chip">{event.category}</span>
                  )}
                </div>
              )}
              <h1 className="t-h2 ev-title">{event.title}</h1>
              {event.summary && (
                <p className="t-lg ev-summary">{event.summary}</p>
              )}
              {event.tickets
                ? event.status !== "cancelled" &&
                  event.status !== "ended" && (
                    <a href="#ev-register" className="site-btn ev-jump">
                      {event.tickets.soldOut ? "Sold out" : "Get tickets"}
                    </a>
                  )
                : event.registration.open && (
                    <a href="#ev-register" className="site-btn ev-jump">
                      {event.placesLeft === 0
                        ? "Join the waitlist"
                        : "Register"}
                    </a>
                  )}
            </header>
            {event.status === "cancelled" && (
              <p className="ev-banner" role="status">
                This event is cancelled. Everyone registered has been emailed.
              </p>
            )}
            <dl className="ev-facts">
              <Fact
                icon={<CalendarDays size={18} aria-hidden="true" />}
                label="When"
              >
                <EventWhen event={event} />
                {event.doorsOpenAt && (
                  <span className="ev-fact-sub">
                    Doors open at{" "}
                    {eventClock(event.doorsOpenAt, event.timeZone)}
                  </span>
                )}
              </Fact>
              {event.repeats && (
                <Fact
                  icon={<Repeat size={18} aria-hidden="true" />}
                  label="Repeats"
                >
                  <span className="ev-fact-main">{event.repeats}</span>
                </Fact>
              )}
              {event.venue && (
                <VenueFact
                  venue={event.venue}
                  icon={<MapPin size={18} aria-hidden="true" />}
                />
              )}
              {event.online && (
                <Fact
                  icon={<Video size={18} aria-hidden="true" />}
                  label="Online"
                >
                  <span className="ev-fact-main">
                    {event.venue ? "Also online" : "Online"}
                  </span>
                  <span className="ev-fact-sub">
                    {event.tickets
                      ? "Each ticket's page has the link from "
                      : "Who registers gets the link by email, and on their registration from "}
                    {eventClock(event.online.opensAt, event.timeZone)}.
                  </span>
                </Fact>
              )}
              {event.replay && (
                <Fact
                  icon={<Clock size={18} aria-hidden="true" />}
                  label="Replay"
                >
                  <SiteLink href={event.replay.href} className="ev-link">
                    Watch the replay
                  </SiteLink>
                </Fact>
              )}
            </dl>
            {event.description && (
              <section className="ev-section" aria-labelledby="ev-about">
                <h2 id="ev-about" className="t-h4">
                  About
                </h2>
                <div className="ev-prose">
                  <CommunityMarkdown body={event.description} names={{}} />
                </div>
              </section>
            )}
            {showHosts && <Hosts hosts={event.hosts} />}
            {showAgenda && (
              <Agenda
                agenda={event.agenda}
                timeZone={event.timeZone}
                startsAt={event.startsAt}
              />
            )}
            {event.venue && <VenueNotes venue={event.venue} />}
            {showFaqs && <Faqs faqs={event.faqs} />}
            <RefundPolicy text={event.refundPolicy} />
          </div>
          <aside
            className="ev-aside"
            aria-label={event.tickets ? "Tickets" : "Registration"}
          >
            <Register event={event} preview={preview} newsletterLabel={label} />
            {event.status !== "cancelled" && event.status !== "ended" && (
              <AddToCalendar event={event} />
            )}
          </aside>
        </div>
      </div>
    </Section>
  );
}

export const EventDetails = defineBlock(EventDetailsView, {
  label: "Event details",
  fields: [
    { type: "toggle", key: "showCover", label: "Cover", fallback: true },
    {
      type: "toggle",
      key: "showHosts",
      label: "Hosts and speakers",
      fallback: true,
    },
    { type: "toggle", key: "showAgenda", label: "Agenda", fallback: true },
    { type: "toggle", key: "showFaqs", label: "Questions", fallback: true },
    {
      type: "text",
      key: "registerHeading",
      label: "Registration heading",
    },
    {
      type: "text",
      key: "registerText",
      label: "Registration text",
      multiline: true,
    },
    {
      type: "text",
      key: "newsletterLabel",
      label: "Newsletter box",
    },
    { type: "text", key: "ticketsHeading", label: "Tickets heading" },
    {
      type: "text",
      key: "ticketsText",
      label: "Tickets text",
      multiline: true,
    },
  ],
});
