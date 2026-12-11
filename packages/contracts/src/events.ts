/*
 * Events' public side (PRD 147, part A): the addresses at /events, the two
 * system pages an admin designs in the editor (every event's page and the
 * list), what a visitor reads there, free registration without an account,
 * and the head and structured data (schema.org `Event`).
 *
 * The event itself (its fields, audiences and limits) is in
 * community-events.ts: a space's event and a public one are the same
 * event with a different audience.
 */
import { z } from "zod";
import {
  calendarLinks,
  communityEventLimits,
  eventAgendaItemSchema,
  eventAudiences,
  eventFaqSchema,
  eventHostSchema,
  eventPlaces,
  eventStatuses,
  eventVenueSchema,
} from "./community-events.js";
import { courseImageSchema } from "./courses.js";
import { absoluteUrl, breadcrumbs } from "./seo.js";
import { moneyInput } from "./store.js";
import { eventTicketsSchema } from "./tickets.js";

/* Addresses ------------------------------------------------------------- */

export const eventsPath = "/events";
export const eventPath = (slug: string) => `${eventsPath}/${slug}`;

/**
 * The two system pages (designed in the editor like the store's): how
 * every event's page looks, and the list at /events. Neither has an
 * address of its own.
 */
export const eventPageSlugs = {
  event: "events/event",
  list: "events/list",
} as const;
export type EventPageKind = keyof typeof eventPageSlugs;
export const eventPageSlugList = Object.values(eventPageSlugs);
/**
 * An event design (PRD 155, part C): the Event page, or another design an
 * event can be drawn with, at `events/event/<name>`. None has an address of
 * its own.
 */
export function isEventDesignSlug(slug: string) {
  return (
    slug === eventPageSlugs.event || slug.startsWith(`${eventPageSlugs.event}/`)
  );
}
export function isEventPageSlug(slug: string) {
  return (
    (eventPageSlugList as readonly string[]).includes(slug) ||
    isEventDesignSlug(slug)
  );
}
/** What an events address shows: the list, an event, or null. */
export function eventsAddress(
  path: string,
): { kind: "list" } | { kind: "event"; slug: string } | null {
  const clean =
    path
      .replace(/[?#].*$/, "")
      .replace(/\/+$/, "")
      .toLowerCase() || "/";
  if (clean === eventsPath) return { kind: "list" };
  const match = /^\/events\/([a-z0-9]+(?:-[a-z0-9]+)*)$/.exec(clean);
  return match?.[1] ? { kind: "event", slug: match[1] } : null;
}

/* The list's filters, in the address ------------------------------------ */

/** How it's attended, as the list filters it: hybrid counts as both. */
export const eventFormats = ["online", "in_person"] as const;
export type EventFormat = (typeof eventFormats)[number];
export const eventFormatLabels: Record<EventFormat, string> = {
  online: "Online",
  in_person: "In person",
};

export const eventsQuerySchema = z.object({
  category: z.string().trim().max(communityEventLimits.category).optional(),
  format: z.enum(eventFormats).optional(),
  /** A month in the events' own zones, "2027-01". */
  month: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
    .optional(),
});
export type EventsQuery = z.infer<typeof eventsQuerySchema>;

/** The URL's search params, kept to the ones the list knows. */
export function eventsSearch(raw: Record<string, unknown>): EventsQuery {
  const parsed = eventsQuerySchema.safeParse({
    category: typeof raw.category === "string" ? raw.category : undefined,
    format: typeof raw.format === "string" ? raw.format : undefined,
    month: typeof raw.month === "string" ? raw.month : undefined,
  });
  return parsed.success ? parsed.data : {};
}

/* What visitors read ---------------------------------------------------- */

/** An event as a card shows it. */
export const eventCardSchema = z.object({
  id: z.string(),
  slug: z.string(),
  title: z.string(),
  summary: z.string(),
  cover: courseImageSchema.nullable(),
  startsAt: z.string(),
  endsAt: z.string(),
  timeZone: z.string(),
  status: z.enum(eventStatuses),
  place: z.enum(eventPlaces),
  /** The venue's name, else its address, for an event with a venue. */
  where: z.string(),
  category: z.string(),
  tags: z.array(z.string()),
  /** No places left (registration joins the waitlist). */
  full: z.boolean(),
  href: z.string(),
});
export type EventCard = z.infer<typeof eventCardSchema>;

export const eventsListSchema = z.object({
  /** Soonest first; what's on now comes first. */
  upcoming: z.array(eventCardSchema),
  /** Latest first, never cancelled ones. */
  past: z.array(eventCardSchema),
  /** Every category an upcoming event has, for the filter. */
  categories: z.array(z.string()),
});
export type EventsList = z.infer<typeof eventsListSchema>;

/**
 * An event as a visitor reads it. The online link is never here: it's on
 * the registration's page (and in its email) for who registered.
 */
export const publicEventSchema = eventCardSchema.extend({
  audience: z.enum(eventAudiences),
  /** Markdown, in the community's formatted text. */
  description: z.string(),
  doorsOpenAt: z.string().nullable(),
  venue: eventVenueSchema.nullable(),
  /** Online or hybrid: when the link opens, and whether there's one yet. */
  online: z
    .object({
      opensAt: z.string(),
      link: z.boolean(),
      stream: z.boolean(),
    })
    .nullable(),
  hosts: z.array(eventHostSchema),
  agenda: z.array(eventAgendaItemSchema),
  faqs: z.array(eventFaqSchema),
  refundPolicy: z.string(),
  capacity: z.number().int().nullable(),
  going: z.number().int(),
  /** Places left when there's a limit; null for none. */
  placesLeft: z.number().int().nullable(),
  /** Whether it takes registrations now, and why not. */
  registration: z.object({
    open: z.boolean(),
    reason: z.string().nullable(),
  }),
  /**
   * Its tickets (part B), on an event with tiers: bought instead of the
   * free registration. Null on a free event.
   */
  tickets: eventTicketsSchema.nullable(),
  /** Its replay lesson, once there is one. */
  replay: z.object({ title: z.string(), href: z.string() }).nullable(),
  /** How it repeats ("Every week on Thursday"), when it's a date in a series. */
  repeats: z.string().nullable(),
  calendar: z.object({
    ics: z.string(),
    google: z.string(),
    outlook: z.string(),
  }),
  updatedAt: z.string(),
});
export type PublicEvent = z.infer<typeof publicEventSchema>;

/** What an events system page shows, beside its page. */
export const siteEventsSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("list"), list: eventsListSchema }),
  z.object({
    kind: z.literal("event"),
    event: publicEventSchema,
    /** A draft an admin is looking at. */
    preview: z.boolean(),
  }),
]);
export type SiteEvents = z.infer<typeof siteEventsSchema>;

/**
 * What the page editor previews an event's design with (PRD 155): every
 * event with a page (drafts too), soonest upcoming first, and the one shown.
 */
export const eventPreviewSchema = z.object({
  events: z.array(
    z.object({
      slug: z.string(),
      title: z.string(),
      startsAt: z.string(),
      timeZone: z.string(),
      published: z.boolean(),
      cancelled: z.boolean(),
      /** Ended, or cancelled. */
      past: z.boolean(),
    }),
  ),
  /** The event asked for, else the soonest upcoming; null with none. */
  shown: z
    .object({ event: publicEventSchema, preview: z.boolean() })
    .nullable(),
  /**
   * True when the asked-for event exists but can't be shown to this caller
   * (a draft for a content editor or the demo viewer, or a real event masked
   * for the demo viewer), so a block pinned to it doesn't say it's gone.
   */
  hidden: z.boolean().optional(),
});
export type EventPreview = z.infer<typeof eventPreviewSchema>;

/** Calendar links for an event's page. */
export function eventCalendar(
  origin: string,
  event: {
    id: string;
    slug: string;
    title: string;
    description: string;
    startsAt: string | Date;
    endsAt: string | Date;
    location: string;
  },
) {
  const url = absoluteUrl(origin, eventPath(event.slug));
  return {
    ics: `/api/events/${event.slug}/ics`,
    ...calendarLinks({ ...event, url }),
  };
}

/* Registration (free events) -------------------------------------------- */

export const eventRegistrationLimits = { name: 100, email: 254 } as const;

/** Who registers: a name and an email, and the newsletter if they tick it. */
export const eventRegistrationInputSchema = z.strictObject({
  name: z
    .string()
    .trim()
    .min(1, "Enter your name")
    .max(eventRegistrationLimits.name),
  email: z
    .email("Enter an email address like you@example.com")
    .trim()
    .toLowerCase()
    .max(eventRegistrationLimits.email),
  newsletter: z.boolean().default(false),
  /** The consent line beside the newsletter's box, kept as proof when ticked. */
  consent: z.string().trim().max(500).optional(),
  /** A field people never see (bots fill it in), and how long the form took. */
  nickname: z.string().max(200).optional(),
  elapsedMs: z.number().int().min(0).max(86_400_000).optional(),
});
export type EventRegistrationInput = z.input<
  typeof eventRegistrationInputSchema
>;

const eventRegistrationStates = ["going", "waitlist", "cancelled"] as const;

/**
 * A registration as its own page shows it, at its signed link: who, their
 * place, the event, and the online link once it opens.
 */
export const eventRegistrationSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string(),
  status: z.enum(eventRegistrationStates),
  /** Their place on the waitlist (1 is next). */
  position: z.number().int().nullable(),
  /** The online link, from 15 minutes before until it ends. */
  join: z.string().nullable(),
  /** A stream to watch, for who registered. */
  stream: z.string().nullable(),
  event: publicEventSchema,
  canCancel: z.boolean(),
  /** The registration's own address, to keep. */
  href: z.string(),
});
export type EventRegistration = z.infer<typeof eventRegistrationSchema>;

/**
 * Registering's answer. `registered`: made now, with its page. `already`:
 * that email had registered, so its link went to that email again (the page
 * is only ever shown to whoever holds the email).
 */
export const eventRegisterResultSchema = z.object({
  result: z.enum(["registered", "already"]),
  registration: eventRegistrationSchema.nullable(),
});
export type EventRegisterResult = z.infer<typeof eventRegisterResultSchema>;

/**
 * Admin → Events: whether the site has the Event and Events pages that
 * show /events/<slug> and /events, published.
 */
export const eventPagesStatusSchema = z.object({
  event: z.boolean(),
  list: z.boolean(),
});
export type EventPagesStatus = z.infer<typeof eventPagesStatusSchema>;

/** A signed-in member's own registration for an event, matched by email. */
export const eventRegisteredSchema = z.object({
  registration: eventRegistrationSchema.nullable(),
});

/** A registration's address: the event's page with its signed token. */
export const registrationHref = (slug: string, token: string) =>
  `${eventPath(slug)}?registration=${encodeURIComponent(token)}`;

/* Head and structured data ---------------------------------------------- */

const placeLabel = (place: string) =>
  place === "online" ? "Online" : place === "hybrid" ? "Hybrid" : "In person";

export function eventsHead(site: SiteEvents): {
  title: string;
  description: string;
  image?: string;
} {
  if (site.kind === "list")
    return {
      title: "Events",
      description:
        "What's coming up: meetups, workshops and talks, online and in person.",
    };
  const { event } = site;
  return {
    title: event.title,
    description: event.summary || `${event.title}: ${placeLabel(event.place)}`,
    image: event.cover?.src || undefined,
  };
}

const attendanceMode = {
  online: "https://schema.org/OnlineEventAttendanceMode",
  in_person: "https://schema.org/OfflineEventAttendanceMode",
  hybrid: "https://schema.org/MixedEventAttendanceMode",
} as const;
const eventStatusOf = {
  upcoming: "https://schema.org/EventScheduled",
  live: "https://schema.org/EventScheduled",
  ended: "https://schema.org/EventScheduled",
  cancelled: "https://schema.org/EventCancelled",
} as const;

/** schema.org `Event` for one event: Google's event results read it. */
export function eventStructuredData({
  origin,
  siteName,
  event,
}: {
  origin: string;
  siteName: string;
  event: PublicEvent;
}): Record<string, unknown> {
  const url = absoluteUrl(origin, eventPath(event.slug));
  const physical = event.venue
    ? {
        "@type": "Place",
        name: event.venue.name || event.venue.address,
        address: event.venue.address,
        ...(event.venue.mapUrl ? { hasMap: event.venue.mapUrl } : {}),
      }
    : null;
  const virtual = event.online ? { "@type": "VirtualLocation", url } : null;
  const location =
    physical && virtual ? [physical, virtual] : (physical ?? virtual);
  return {
    "@context": "https://schema.org",
    "@type": "Event",
    name: event.title,
    description: event.summary || undefined,
    url,
    startDate: event.startsAt,
    endDate: event.endsAt,
    ...(event.doorsOpenAt ? { doorTime: event.doorsOpenAt } : {}),
    eventStatus: eventStatusOf[event.status],
    eventAttendanceMode: attendanceMode[event.place],
    ...(location ? { location } : {}),
    ...(event.cover?.src
      ? { image: [absoluteUrl(origin, event.cover.src)] }
      : {}),
    organizer: {
      "@type": "Organization",
      name: siteName,
      url: absoluteUrl(origin, "/"),
    },
    ...(event.hosts.length
      ? {
          performer: event.hosts.map((host) => ({
            "@type": "Person",
            name: host.name,
          })),
        }
      : {}),
    // Free registration (part A) is one free offer; tickets (part B) are
    // an offer per tier on show, at its price.
    offers: event.tickets
      ? event.tickets.tiers.map((tier) => ({
          "@type": "Offer",
          name: tier.name,
          price: moneyInput(tier.price, event.tickets?.currency ?? "GBP"),
          priceCurrency: event.tickets?.currency.toUpperCase() ?? "GBP",
          url,
          availability:
            tier.state === "sold_out"
              ? "https://schema.org/SoldOut"
              : tier.state === "not_yet"
                ? "https://schema.org/PreOrder"
                : tier.state === "ended"
                  ? "https://schema.org/Discontinued"
                  : "https://schema.org/InStock",
          validFrom: tier.opensAt ?? event.updatedAt,
        }))
      : {
          "@type": "Offer",
          price: "0",
          priceCurrency: "GBP",
          url,
          availability:
            event.placesLeft === 0
              ? "https://schema.org/SoldOut"
              : "https://schema.org/InStock",
          validFrom: event.updatedAt,
        },
    isAccessibleForFree:
      !event.tickets || event.tickets.tiers.every((tier) => tier.price === 0),
    ...(event.capacity ? { maximumAttendeeCapacity: event.capacity } : {}),
  };
}

/** An events address's structured data: the event and its trail, or the list's. */
export function eventsSiteStructuredData({
  origin,
  siteName,
  site,
}: {
  origin: string;
  siteName: string;
  site: SiteEvents;
}): Record<string, unknown>[] {
  const trail = [
    { name: "Home", path: "/" },
    { name: "Events", path: eventsPath },
  ];
  if (site.kind === "list")
    return [
      breadcrumbs(origin, trail),
      {
        "@context": "https://schema.org",
        "@type": "ItemList",
        name: `${siteName} events`,
        url: absoluteUrl(origin, eventsPath),
        itemListElement: site.list.upcoming.map((event, index) => ({
          "@type": "ListItem",
          position: index + 1,
          url: absoluteUrl(origin, eventPath(event.slug)),
          name: event.title,
        })),
      },
    ];
  return [
    eventStructuredData({ origin, siteName, event: site.event }),
    breadcrumbs(origin, [
      ...trail,
      { name: site.event.title, path: eventPath(site.event.slug) },
    ]),
  ];
}

/* Words ----------------------------------------------------------------- */

const formatters = new Map<string, Intl.DateTimeFormat>();
/**
 * A formatter per zone and options, made once: making one is the slow
 * part, and lists, feeds and emails format many events in few zones.
 */
export function eventFormat(
  timeZone: string,
  options: Intl.DateTimeFormatOptions,
  locale = "en-GB",
) {
  const key = `${locale}|${timeZone}|${JSON.stringify(options)}`;
  let made = formatters.get(key);
  if (!made) {
    made = new Intl.DateTimeFormat(locale, { ...options, timeZone });
    formatters.set(key, made);
  }
  return made;
}

/** "Thu 14 Jan 2027" in the event's zone. */
export function eventDay(at: string | Date, timeZone: string) {
  return eventFormat(timeZone, {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(at));
}

/** "Thu 14 Jan" in the event's zone: a deadline's day, close enough to need no year. */
export function eventShortDay(at: string | Date, timeZone: string) {
  return eventFormat(timeZone, {
    weekday: "short",
    day: "numeric",
    month: "short",
  }).format(new Date(at));
}

/** "18:30" in the event's zone. */
export function eventClock(at: string | Date, timeZone: string) {
  return eventFormat(timeZone, {
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(at));
}

/** "GMT", "CET": the zone's short name on that day. */
export function eventZoneName(at: string | Date, timeZone: string) {
  return (
    eventFormat(timeZone, { timeZoneName: "short" })
      .formatToParts(new Date(at))
      .find((part) => part.type === "timeZoneName")?.value ?? timeZone
  );
}

/**
 * When an event is, in its own zone: "Thu 14 Jan 2027, 18:30 – 21:00 GMT",
 * or across days "Thu 14 Jan 2027, 18:30 – Fri 15 Jan 2027, 02:00 GMT".
 */
export function eventWhenWords(event: {
  startsAt: string | Date;
  endsAt: string | Date;
  timeZone: string;
}) {
  const { startsAt, endsAt, timeZone } = event;
  const startDay = eventDay(startsAt, timeZone);
  const endDay = eventDay(endsAt, timeZone);
  const zone = eventZoneName(startsAt, timeZone);
  const end =
    startDay === endDay
      ? eventClock(endsAt, timeZone)
      : `${endDay}, ${eventClock(endsAt, timeZone)}`;
  return `${startDay}, ${eventClock(startsAt, timeZone)} – ${end} ${zone}`;
}

/** The month an event starts in, in its zone: "2027-01". */
export const eventMonth = (at: string | Date, timeZone: string) =>
  eventFormat(timeZone, { year: "numeric", month: "2-digit" }, "en-CA")
    .format(new Date(at))
    .slice(0, 7);

/** "January 2027". */
export function monthWords(month: string) {
  const [year = "2027", number = "01"] = month.split("-");
  return new Intl.DateTimeFormat("en-GB", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(Number(year), Number(number) - 1, 1)));
}
