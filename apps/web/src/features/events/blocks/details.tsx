/*
 * The Event details block (PRD 147, part A), on the Event system page that
 * shows every event at /events/<slug>: its cover, title and summary, when
 * (in its own zone, and the visitor's), where (the venue and its map, or
 * online), the description, hosts, agenda, getting there, questions and
 * refund policy, and beside them free registration and Add to calendar
 * (./register). An event that sells tickets (part B) has its tiers there
 * instead (./tickets). In the editor, with no event to show, it draws a
 * sample event.
 *
 * The template's Event page is built from the event's own blocks now
 * (PRD 155, part B: ./pieces); this one stays for pages that use it.
 */
import {
  eventActionWords,
  eventClock,
  eventsPath,
  type PublicEvent,
} from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { CalendarDays, Clock, MapPin, Repeat } from "lucide-react";
import { CommunityMarkdown } from "../../community/body";
import { cx, PAD_Y, Section, WRAP } from "../../site/blocks/pages/shared";
import { SiteLink, useEditing, useSite } from "../../site/kit/editable";
import { useMediaImage } from "../../site/kit/media";
import { defineBlock } from "../../site/kit/ui";
import { publicEventOptions } from "../queries";
import { AddToCalendar, RegisterBox } from "./register";
import { sampleEvent } from "./sample";
import {
  Agenda,
  EventNote,
  EventWhen,
  Fact,
  Faqs,
  Hosts,
  OnlineFact,
  RefundPolicy,
  VenueFact,
  VenueNotes,
} from "./shared";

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
  const action = eventActionWords(event);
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
              {action && (
                <a href="#register" className="site-btn ev-jump">
                  {action}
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
              <OnlineFact event={event} />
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
            <RegisterBox
              event={event}
              preview={preview}
              newsletterLabel={newsletterLabel}
            />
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
