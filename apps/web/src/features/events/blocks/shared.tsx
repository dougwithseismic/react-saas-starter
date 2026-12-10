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
  eventFormat,
  eventPlaceLabels,
  eventWhenWords,
  eventZoneName,
  type PublicEvent,
} from "@repo/contracts";
import { MapPin, Plus, TriangleAlert, Video } from "lucide-react";
import { type ReactNode, useId } from "react";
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
  return (
    <span className="ev-date" aria-hidden="true">
      <span className="ev-date-day">
        {eventFormat(timeZone, { day: "numeric" }).format(at)}
      </span>
      <span className="ev-date-month">
        {eventFormat(timeZone, { month: "short" }).format(at)}
      </span>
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

type Timed = { startsAt: string; endsAt: string; timeZone: string };

/**
 * When the event is in the visitor's own zone, when that reads differently
 * from its own: only once the browser knows their zone, else null.
 */
export function useTheirWhen(event: Timed) {
  const hydrated = useHydrated();
  if (!hydrated) return null;
  const own = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (own === event.timeZone) return null;
  const theirs = eventWhenWords({ ...event, timeZone: own });
  return theirs === eventWhenWords(event) ? null : theirs;
}

/**
 * When it is in the event's zone, and in the visitor's when that's
 * different (only once the browser knows their zone).
 */
export function EventWhen({ event }: { event: Timed }) {
  const theirs = useTheirWhen(event);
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

/**
 * A part of an event's page under its heading: the description, hosts,
 * agenda, questions. Its heading's id is its own, so two on a page (an
 * event's blocks) never share one. `heading` may be an editable text.
 */
export function EventSection({
  heading,
  children,
}: {
  /** None: no heading (an event block's, cleared). */
  heading: ReactNode | null;
  children: ReactNode;
}) {
  const id = useId();
  const titled = heading !== null && heading !== undefined;
  return (
    <section className="ev-section" aria-labelledby={titled ? id : undefined}>
      {titled && (
        <h2 id={id} className="t-h4">
          {heading}
        </h2>
      )}
      {children}
    </section>
  );
}

/**
 * A venue's directions and accessibility notes, as Getting there shows
 * them; `titled` gives the directions a "Getting there" heading of their
 * own (the Venue block, headed "Where").
 */
export function VenueNoteText({
  venue,
  titled = false,
}: {
  venue: EventVenue;
  titled?: boolean;
}) {
  return (
    <>
      {venue.directions && titled && (
        <h3 className="t-h5 mt-5 mb-2 text-(--ink)">Getting there</h3>
      )}
      {venue.directions && <p className="ev-plain">{venue.directions}</p>}
      {venue.accessibility && (
        <>
          <h3 className="t-h5 mt-5 mb-2 text-(--ink)">Accessibility</h3>
          <p className="ev-plain">{venue.accessibility}</p>
        </>
      )}
    </>
  );
}

/** Online: how and when who comes gets the link to join. */
export function OnlineFact({ event }: { event: PublicEvent }) {
  if (!event.online) return null;
  return (
    <Fact icon={<Video size={18} aria-hidden="true" />} label="Online">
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
  );
}

/** Getting there and accessibility, under a venue's event. */
export function VenueNotes({ venue }: { venue: EventVenue }) {
  if (!venue.directions && !venue.accessibility) return null;
  return (
    <EventSection heading="Getting there">
      <VenueNoteText venue={venue} />
    </EventSection>
  );
}

function HostPhoto({ host, sizes }: { host: EventHost; sizes: string }) {
  const attributes = useMediaImage(
    host.photo?.src ?? "",
    host.photo?.alt ?? "",
    { sizes },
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

/**
 * The hosts: a photo (or their initials) beside each name and line, two
 * across, or as bigger cards ("cards", a conference's speakers).
 */
export function HostList({
  hosts,
  look = "list",
}: {
  hosts: EventHost[];
  look?: "list" | "cards";
}) {
  return (
    <ul className="ev-hosts" data-look={look === "cards" ? "cards" : undefined}>
      {hosts.map((host, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: hosts have no ids
        <li key={index} className="ev-host">
          <HostPhoto
            host={host}
            sizes={look === "cards" ? "(max-width: 480px) 50vw, 280px" : "56px"}
          />
          <span className="min-w-0">
            <p className="ev-host-name">{host.name}</p>
            {host.line && <p className="ev-host-line">{host.line}</p>}
          </span>
        </li>
      ))}
    </ul>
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
    <EventSection heading={heading}>
      <HostList hosts={hosts} />
    </EventSection>
  );
}

/** The agenda's parts, each at its time, with the zone the times are in. */
export function AgendaList({
  agenda,
  timeZone,
  startsAt,
}: {
  agenda: EventAgendaItem[];
  timeZone: string;
  startsAt: string;
}) {
  return (
    <>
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
    </>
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
    <EventSection heading="Agenda">
      <AgendaList agenda={agenda} timeZone={timeZone} startsAt={startsAt} />
    </EventSection>
  );
}

/** The questions, each opening to its answer. */
export function FaqList({ faqs }: { faqs: EventFaq[] }) {
  return (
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
  );
}

export function Faqs({ faqs }: { faqs: EventFaq[] }) {
  if (!faqs.length) return null;
  return (
    <EventSection heading="Questions">
      <FaqList faqs={faqs} />
    </EventSection>
  );
}

export function RefundPolicy({ text }: { text: string }) {
  if (!text) return null;
  return (
    <EventSection heading="Refund policy">
      <p className="ev-plain">{text}</p>
    </EventSection>
  );
}
