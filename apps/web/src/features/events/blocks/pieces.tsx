/*
 * An event's page in pieces (PRD 155, part B): Register, Add to calendar,
 * Hosts, Agenda, Venue, Questions, Event text (the description or the
 * refund policy) and Event countdown, each its own block, so the Event
 * page is designed like any other, with its words and pictures as layers
 * bound to the event's fields. Each draws what Event details draws for
 * that part, from the same pieces (./shared, ./register).
 *
 * Each shows the page's event, or the one picked in its panel on any
 * other page (./piece). One whose event lacks what it shows isn't drawn on
 * the site; the editor shows it faded with the reason.
 */
import { countdownLeft, type PublicEvent } from "@repo/contracts";
import { MapPin } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { useHydrated } from "../../../lib/ssr";
import { CommunityMarkdown } from "../../community/body";
import { CountdownFace, useNow } from "../../site/blocks/countdown";
import { EText } from "../../site/kit/editable";
import type { Field } from "../../site/kit/fields";
import { defineBlock } from "../../site/kit/ui";
import { Piece, usePieceEvent, usePieceHeading } from "./piece";
import { AddToCalendar, RegisterBox } from "./register";
import {
  AgendaList,
  cardWhen,
  EventSection,
  FaqList,
  HostList,
  OnlineFact,
  useTheirWhen,
  VenueFact,
  VenueNoteText,
} from "./shared";

/** Every event block's first field: which event it shows. */
const eventField: Field = { type: "event", key: "event", label: "Event" };
const headingField: Field = { type: "text", key: "heading", label: "Heading" };

type Picked = {
  /** An event's address, or empty for the page's own. */
  event?: string;
  heading?: string;
};

/* Register ----------------------------------------------------------------- */

export type EventRegisterProps = Picked & {
  registerHeading?: string;
  registerText?: string;
  newsletterLabel?: string;
  ticketsHeading?: string;
  ticketsText?: string;
};

/**
 * The registration form, or the tickets box for an event that sells them,
 * and the visitor's registration once they have one. Its box is
 * `#register`, where the `{event.register}` field's buttons jump.
 */
function EventRegisterView({
  event: pick,
  newsletterLabel,
}: EventRegisterProps) {
  const found = usePieceEvent(pick, { fresh: true });
  return (
    <Piece found={found} narrow>
      {(event) => (
        <aside aria-label={event.tickets ? "Tickets" : "Registration"}>
          <RegisterBox
            event={event}
            preview={found.preview}
            newsletterLabel={newsletterLabel}
            anchor={found.own}
          />
        </aside>
      )}
    </Piece>
  );
}

export const EventRegister = defineBlock(EventRegisterView, {
  label: "Register",
  fields: [
    eventField,
    { type: "text", key: "registerHeading", label: "Registration heading" },
    {
      type: "text",
      key: "registerText",
      label: "Registration text",
      multiline: true,
    },
    { type: "text", key: "newsletterLabel", label: "Newsletter box" },
    { type: "text", key: "ticketsHeading", label: "Tickets heading" },
    {
      type: "text",
      key: "ticketsText",
      label: "Tickets text",
      multiline: true,
    },
  ],
});

/* Add to calendar ---------------------------------------------------------- */

/** "Your time: …", when the visitor's zone reads differently. */
function TheirTime({ event }: { event: PublicEvent }) {
  const theirs = useTheirWhen(event);
  if (!theirs) return null;
  return <p className="ev-register-text">Your time: {theirs}</p>;
}

/** Nothing to add once it's cancelled or over. */
const calendarHides = (event: PublicEvent) =>
  event.status === "cancelled"
    ? "is cancelled"
    : event.status === "ended"
      ? "has ended"
      : null;

function EventCalendarView({ event: pick, heading }: Picked) {
  const found = usePieceEvent(pick);
  const title = usePieceHeading(heading, "Add to your calendar");
  return (
    <Piece found={found} hides={calendarHides} narrow>
      {(event) => (
        <AddToCalendar event={event} heading={title}>
          <TheirTime event={event} />
        </AddToCalendar>
      )}
    </Piece>
  );
}

export const EventCalendar = defineBlock(EventCalendarView, {
  label: "Add to calendar",
  fields: [eventField, headingField],
});

/* Hosts, agenda, venue, questions, text ------------------------------------ */

/** The editor's stand-in for a hidden part's list: why, in grey. */
function HiddenLine({ children }: { children: ReactNode }) {
  return <p className="ev-plain t-sm">{children}</p>;
}

/**
 * A part of the page under its own heading, as Event details draws it:
 * in the editor a hidden one keeps its heading over why it's hidden.
 */
function SectionPiece({
  pick,
  heading,
  placeholder,
  hides,
  children,
}: {
  pick: string | undefined;
  heading: string | undefined;
  placeholder: string;
  hides: (event: PublicEvent) => string | null;
  children: (event: PublicEvent) => ReactNode;
}) {
  const found = usePieceEvent(pick);
  const title = usePieceHeading(heading, placeholder);
  return (
    <Piece found={found} hides={hides}>
      {(event, hidden) => (
        <EventSection heading={title}>
          {hidden ? <HiddenLine>{hidden}</HiddenLine> : children(event)}
        </EventSection>
      )}
    </Piece>
  );
}

export type EventHostsProps = Picked & { look?: "list" | "cards" };

function EventHostsView({ event: pick, heading, look }: EventHostsProps) {
  return (
    <SectionPiece
      pick={pick}
      heading={heading}
      placeholder="Hosts and speakers"
      hides={(event) => (event.hosts.length ? null : "has no hosts")}
    >
      {(event) => <HostList hosts={event.hosts} look={look} />}
    </SectionPiece>
  );
}

export const EventHosts = defineBlock(EventHostsView, {
  label: "Hosts",
  fields: [
    eventField,
    headingField,
    {
      type: "choice",
      key: "look",
      label: "Look",
      options: [
        ["list", "Two across"],
        ["cards", "Cards"],
      ],
    },
  ],
});

function EventAgendaView({ event: pick, heading }: Picked) {
  return (
    <SectionPiece
      pick={pick}
      heading={heading}
      placeholder="Agenda"
      hides={(event) => (event.agenda.length ? null : "has no agenda")}
    >
      {(event) => (
        <AgendaList
          agenda={event.agenda}
          timeZone={event.timeZone}
          startsAt={event.startsAt}
        />
      )}
    </SectionPiece>
  );
}

export const EventAgenda = defineBlock(EventAgendaView, {
  label: "Agenda",
  fields: [eventField, headingField],
});

/**
 * Where: the venue's name and address with its map, how online access
 * works, then getting there and accessibility.
 */
function EventVenueView({ event: pick, heading }: Picked) {
  return (
    <SectionPiece
      pick={pick}
      heading={heading}
      placeholder="Where"
      hides={(event) =>
        event.venue || event.online ? null : "has no venue and isn't online"
      }
    >
      {(event) => (
        <>
          <dl className="ev-facts">
            {event.venue && (
              <VenueFact
                venue={event.venue}
                icon={<MapPin size={18} aria-hidden="true" />}
              />
            )}
            <OnlineFact event={event} />
          </dl>
          {event.venue && <VenueNoteText venue={event.venue} titled />}
        </>
      )}
    </SectionPiece>
  );
}

export const EventVenue = defineBlock(EventVenueView, {
  label: "Venue",
  fields: [eventField, headingField],
});

function EventQuestionsView({ event: pick, heading }: Picked) {
  return (
    <SectionPiece
      pick={pick}
      heading={heading}
      placeholder="Questions"
      hides={(event) => (event.faqs.length ? null : "has no questions")}
    >
      {(event) => <FaqList faqs={event.faqs} />}
    </SectionPiece>
  );
}

export const EventQuestions = defineBlock(EventQuestionsView, {
  label: "Questions",
  fields: [eventField, headingField],
});

export type EventTextProps = Picked & {
  show?: "description" | "refundPolicy";
};

/** The description, formatted as the event's editor wrote it, or the refund policy. */
function EventTextView({
  event: pick,
  heading,
  show = "description",
}: EventTextProps) {
  const refunds = show === "refundPolicy";
  return (
    <SectionPiece
      pick={pick}
      heading={heading}
      placeholder={refunds ? "Refund policy" : "About"}
      hides={(event) =>
        (refunds ? event.refundPolicy : event.description)
          ? null
          : refunds
            ? "has no refund policy"
            : "has no description"
      }
    >
      {(event) =>
        refunds ? (
          <p className="ev-plain">{event.refundPolicy}</p>
        ) : (
          <div className="ev-prose">
            <CommunityMarkdown body={event.description} names={{}} />
          </div>
        )
      }
    </SectionPiece>
  );
}

export const EventText = defineBlock(EventTextView, {
  label: "Event text",
  fields: [
    eventField,
    {
      type: "choice",
      key: "show",
      label: "Shows",
      options: [
        ["description", "Description"],
        ["refundPolicy", "Refund policy"],
      ],
    },
    headingField,
  ],
});

/* Countdown ---------------------------------------------------------------- */

export type EventCountdownProps = Picked & {
  /** Over the digits: "Starts in". */
  label?: string;
  look?: "tiles" | "line";
  align?: "left" | "center";
};

/**
 * The digits to the event's start, ticking once the page has hydrated (the
 * server's HTML has dashes, as the Countdown block's does).
 */
function EventClock({
  event,
  look,
  align,
}: {
  event: PublicEvent;
  look: "tiles" | "line";
  align: "left" | "center";
}) {
  const target = Date.parse(event.startsAt);
  const now = useNow(useHydrated(), target);
  const when = useMemo(() => cardWhen(event), [event]);
  return (
    <div className="ev-countdown" data-look={look} data-align={align}>
      <EText
        path="label"
        as="p"
        placeholder="Starts in"
        className="ev-countdown-label t-sm"
      />
      <CountdownFace
        left={now === null ? null : countdownLeft(target, now)}
        iso={event.startsAt}
        label={when}
        look={look}
        align={align}
      />
    </div>
  );
}

/**
 * Whether `at` has passed, from once the page has hydrated: one timer to
 * that moment, not a tick a second (a timer waits at most about 24.8 days,
 * so a later one checks again then).
 */
function usePassed(on: boolean, at: number) {
  const [passed, setPassed] = useState(false);
  useEffect(() => {
    if (!on) return;
    let timer: number | undefined;
    const check = () => {
      const left = at - Date.now();
      setPassed(left <= 0);
      if (left > 0)
        timer = window.setTimeout(check, Math.min(left, 2 ** 31 - 1));
    };
    check();
    return () => window.clearTimeout(timer);
  }, [on, at]);
  return on && passed;
}

/** Gone from the site once the event starts, box and all. */
function EventCountdownView({
  event: pick,
  look = "tiles",
  align = "left",
}: EventCountdownProps) {
  const found = usePieceEvent(pick);
  const started = usePassed(
    useHydrated() && found.event?.status === "upcoming",
    found.event ? Date.parse(found.event.startsAt) : 0,
  );
  return (
    <Piece
      found={found}
      hides={(event) =>
        event.status === "cancelled"
          ? "is cancelled"
          : event.status !== "upcoming" || started
            ? "has started"
            : null
      }
    >
      {(event) => <EventClock event={event} look={look} align={align} />}
    </Piece>
  );
}

export const EventCountdown = defineBlock(EventCountdownView, {
  label: "Event countdown",
  fields: [
    eventField,
    { type: "text", key: "label", label: "Label" },
    {
      type: "choice",
      key: "look",
      label: "Look",
      options: [
        ["tiles", "Tiles"],
        ["line", "One line"],
      ],
    },
    {
      type: "choice",
      key: "align",
      label: "Align",
      options: [
        ["left", "Left"],
        ["center", "Centre"],
      ],
    },
  ],
});
