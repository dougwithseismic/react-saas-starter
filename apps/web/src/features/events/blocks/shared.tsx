/*
 * The event blocks' pieces (PRD 147, part A): the date badge, a card as
 * /events lists it, when an event is in its own zone and the visitor's,
 * the notes the editor shows, and the page parts an event's page and a
 * space's event page share: hosts, agenda, questions, the venue and the
 * refund policy.
 */
import {
  type EventAgendaItem,
  type EventCard,
  type EventFaq,
  type EventHost,
  type EventPlace,
  type EventVenue,
  eventClock,
  eventDay,
  eventPlaceLabels,
  eventWhenWords,
  eventZoneName,
} from "@repo/contracts";
import { MapPin, Plus, TriangleAlert, Video } from "lucide-react";
import type { ReactNode } from "react";
import { useHydrated } from "../../../lib/ssr";
import { SiteLink } from "../../site/kit/editable";
import { useMediaImage } from "../../site/kit/media";
import "./events.css";

/** A note on the canvas for whoever designs the page. */
export function EventNote({
  children,
  warn,
}: {
  children: ReactNode;
  warn?: boolean;
}) {
  return (
    <p className="ev-note t-sm" data-warn={warn ? "" : undefined}>
      {warn && (
        <TriangleAlert
          size={15}
          aria-hidden="true"
          className="mr-1.5 inline align-[-2px]"
        />
      )}
      {children}
    </p>
  );
}

/** The day and month an event starts, on the accent, in its zone. */
export function DateBadge({
  startsAt,
  timeZone,
}: {
  startsAt: string;
  timeZone: string;
}) {
  const at = new Date(startsAt);
  const part = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat("en-GB", { ...options, timeZone }).format(at);
  return (
    <span className="ev-date" aria-hidden="true">
      <span className="ev-date-day">{part({ day: "numeric" })}</span>
      <span className="ev-date-month">{part({ month: "short" })}</span>
    </span>
  );
}

/** "Thu 14 Jan, 18:30 GMT": a card's when, in the event's zone. */
export function cardWhen(event: { startsAt: string; timeZone: string }) {
  const dayText = eventDay(event.startsAt, event.timeZone).replace(
    / \d{4}$/,
    "",
  );
  return `${dayText}, ${eventClock(event.startsAt, event.timeZone)} ${eventZoneName(event.startsAt, event.timeZone)}`;
}

/** Where, in a word or a name: the venue, "Online", or both. */
export function placeWords(event: { place: EventPlace; where: string }) {
  if (event.place === "online") return "Online";
  if (event.place === "hybrid")
    return event.where ? `${event.where} and online` : "In person and online";
  return event.where || eventPlaceLabels.in_person;
}

function TileCover({ event }: { event: EventCard }) {
  const attributes = useMediaImage(
    event.cover?.src ?? "",
    event.cover?.alt ?? "",
    { sizes: "(max-width: 480px) 100vw, (max-width: 810px) 50vw, 400px" },
  );
  return (
    <div className="ev-card-cover">
      {event.cover?.src ? (
        <>
          <img {...attributes} alt={event.cover.alt} />
          <DateBadge startsAt={event.startsAt} timeZone={event.timeZone} />
        </>
      ) : (
        <div className="ev-card-blank">
          <DateBadge startsAt={event.startsAt} timeZone={event.timeZone} />
        </div>
      )}
    </div>
  );
}

/** An event as /events lists it: cover or date, title, when and where. */
export function EventTile({
  event,
  heading: Heading = "h3",
  past = false,
}: {
  event: EventCard;
  heading?: "h2" | "h3" | "h4";
  past?: boolean;
}) {
  const online = event.place !== "in_person";
  return (
    <article className="ev-card" data-past={past ? "" : undefined}>
      <TileCover event={event} />
      <div className="ev-card-text">
        {(event.category ||
          event.status === "live" ||
          event.status === "cancelled" ||
          (event.full && !past)) && (
          <div className="ev-card-flags">
            {event.status === "live" && (
              <span className="ev-chip" data-tone="accent">
                On now
              </span>
            )}
            {event.status === "cancelled" && (
              <span className="ev-chip" data-tone="warn">
                Cancelled
              </span>
            )}
            {event.full && !past && event.status !== "cancelled" && (
              <span className="ev-chip" data-tone="muted">
                Waitlist
              </span>
            )}
            {event.category && (
              <span className="ev-chip">{event.category}</span>
            )}
          </div>
        )}
        <Heading className="t-h5 ev-card-title">
          <SiteLink href={event.href} className="ev-card-link">
            {event.title}
          </SiteLink>
        </Heading>
        {event.summary && (
          <p className="t-sm ev-card-summary">{event.summary}</p>
        )}
        <p className="t-sm ev-card-meta">
          <span>
            <time dateTime={event.startsAt}>{cardWhen(event)}</time>
          </span>
          <span>
            {online ? (
              <Video size={14} aria-hidden="true" />
            ) : (
              <MapPin size={14} aria-hidden="true" />
            )}
            {placeWords(event)}
          </span>
        </p>
      </div>
    </article>
  );
}

/**
 * When it is in the event's zone, and in the visitor's when that's
 * different (only once the browser knows their zone).
 */
export function EventWhen({
  event,
}: {
  event: { startsAt: string; endsAt: string; timeZone: string };
}) {
  const hydrated = useHydrated();
  const own = hydrated
    ? Intl.DateTimeFormat().resolvedOptions().timeZone
    : event.timeZone;
  const theirs =
    own !== event.timeZone &&
    eventWhenWords({ ...event, timeZone: own }) !== eventWhenWords(event)
      ? eventWhenWords({ ...event, timeZone: own })
      : null;
  return (
    <>
      <span className="ev-fact-main">
        <time dateTime={event.startsAt}>{eventWhenWords(event)}</time>
      </span>
      {theirs && <span className="ev-fact-sub">Your time: {theirs}</span>}
    </>
  );
}

/** A row of an event's facts: an icon, then what it says. */
export function Fact({
  icon,
  label,
  children,
}: {
  icon: ReactNode;
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="ev-fact">
      <dt>
        {icon}
        <span className="ev-sr">{label}</span>
      </dt>
      <dd>{children}</dd>
    </div>
  );
}

/** The venue: its name and address, the map, getting there, access. */
export function VenueFact({
  venue,
  icon,
}: {
  venue: EventVenue;
  icon: ReactNode;
}) {
  return (
    <Fact icon={icon} label="Where">
      <span className="ev-fact-main">{venue.name || venue.address}</span>
      {venue.name && venue.address && (
        <span className="ev-fact-sub">{venue.address}</span>
      )}
      {venue.mapUrl && (
        <a
          href={venue.mapUrl}
          target="_blank"
          rel="noreferrer noopener"
          className="ev-link t-sm"
        >
          Open the map
        </a>
      )}
    </Fact>
  );
}

/** Getting there and accessibility, under a venue's event. */
export function VenueNotes({ venue }: { venue: EventVenue }) {
  if (!venue.directions && !venue.accessibility) return null;
  return (
    <section className="ev-section" aria-labelledby="ev-getting-there">
      <h2 id="ev-getting-there" className="t-h4">
        Getting there
      </h2>
      {venue.directions && <p className="ev-plain">{venue.directions}</p>}
      {venue.accessibility && (
        <>
          <h3 className="t-h5 mt-5 mb-2 text-(--ink)">Accessibility</h3>
          <p className="ev-plain">{venue.accessibility}</p>
        </>
      )}
    </section>
  );
}

function HostPhoto({ host }: { host: EventHost }) {
  const attributes = useMediaImage(
    host.photo?.src ?? "",
    host.photo?.alt ?? "",
    { sizes: "56px" },
  );
  return (
    <span className="ev-host-photo">
      {host.photo?.src ? (
        <img {...attributes} alt="" />
      ) : (
        <span aria-hidden="true">
          {host.name
            .split(/\s+/)
            .slice(0, 2)
            .map((word) => word[0]?.toUpperCase())
            .join("")}
        </span>
      )}
    </span>
  );
}

export function Hosts({
  hosts,
  heading = "Hosts and speakers",
}: {
  hosts: EventHost[];
  heading?: string;
}) {
  if (!hosts.length) return null;
  return (
    <section className="ev-section" aria-labelledby="ev-hosts">
      <h2 id="ev-hosts" className="t-h4">
        {heading}
      </h2>
      <ul className="ev-hosts">
        {hosts.map((host, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: hosts have no ids
          <li key={index} className="ev-host">
            <HostPhoto host={host} />
            <span className="min-w-0">
              <p className="ev-host-name">{host.name}</p>
              {host.line && <p className="ev-host-line">{host.line}</p>}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function Agenda({
  agenda,
  timeZone,
  startsAt,
}: {
  agenda: EventAgendaItem[];
  timeZone: string;
  startsAt: string;
}) {
  if (!agenda.length) return null;
  return (
    <section className="ev-section" aria-labelledby="ev-agenda">
      <h2 id="ev-agenda" className="t-h4">
        Agenda
      </h2>
      <p className="t-sm mb-3 text-(--grey)">
        Times are {eventZoneName(startsAt, timeZone)}.
      </p>
      <ol className="ev-agenda">
        {agenda.map((item, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: parts have no ids
          <li key={index}>
            <span className="ev-agenda-time">{item.time}</span>
            <span>
              <p className="ev-agenda-title">{item.title}</p>
              {item.details && (
                <p className="ev-agenda-details">{item.details}</p>
              )}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}

export function Faqs({ faqs }: { faqs: EventFaq[] }) {
  if (!faqs.length) return null;
  return (
    <section className="ev-section" aria-labelledby="ev-faqs">
      <h2 id="ev-faqs" className="t-h4">
        Questions
      </h2>
      <div className="ev-faqs">
        {faqs.map((faq, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: questions have no ids
          <details key={index} className="ev-faq">
            <summary>
              {faq.question}
              <Plus size={16} aria-hidden="true" />
            </summary>
            <p>{faq.answer}</p>
          </details>
        ))}
      </div>
    </section>
  );
}

export function RefundPolicy({ text }: { text: string }) {
  if (!text) return null;
  return (
    <section className="ev-section" aria-labelledby="ev-refunds">
      <h2 id="ev-refunds" className="t-h4">
        Refund policy
      </h2>
      <p className="ev-plain">{text}</p>
    </section>
  );
}
