/*
 * The community's events (PRD 102, part B): a title, a time in its own time
 * zone, a place online or in person, a host and a space whose rule decides
 * who sees it. Members answer going, maybe or not; a full event keeps a
 * waitlist. Calendar files, a personal calendar feed, reminders a day and
 * an hour before, and after it ends, its recording as a lesson.
 *
 * Part E: an event can repeat every week, every two weeks or every month.
 * Each date is an event of its own (its answers, reminders and changes),
 * made a few dates ahead; a member answers one date or every date, and an
 * admin changes one date or that date and every one after it.
 *
 * PRD 147, part A: events are their own part of the product. Each event
 * says who it's for (`audience`): anyone (listed on /events), unlisted
 * (only with the link), or the members of a space (the community's
 * events, as before). It has an address, a summary, a venue (with a map
 * link, directions and accessibility notes), hosts, an agenda, questions
 * and answers, a refund policy, a category and tags. A place can be
 * online, in person or both (hybrid). The public side (addresses, what
 * visitors read, registration) is in events.ts.
 */
import { z } from "zod";
import {
  communityBodyProblem,
  communityExcerpt,
  communitySpaceRefSchema,
} from "./community.js";
import { releaseDateWords } from "./course-release.js";
import { courseImageSchema, slugify } from "./courses.js";
import { isLibraryVideo, parseVideoUrl } from "./embeds.js";
import { timeZoneSchema } from "./overlay-rules.js";
import { zonedPickerMoment, zonedPickerValue } from "./site-status.js";

export const communityEventLimits = {
  title: 140,
  description: 20_000,
  address: 300,
  url: 2_000,
  notes: 20_000,
  capacity: 100_000,
  /** The longest an event runs, in days. */
  days: 14,
  /** How many past events the calendar lists. */
  past: 50,
  /** How many upcoming events it lists. */
  upcoming: 200,
  /** How far back a calendar feed reaches, in days. */
  feedDays: 60,
  /** How many of a series' dates still to come are made ahead of time. */
  seriesAhead: 8,
  /* PRD 147, part A */
  slug: 80,
  summary: 300,
  venueName: 140,
  directions: 2_000,
  accessibility: 2_000,
  hosts: 12,
  hostName: 80,
  hostLine: 140,
  agenda: 40,
  agendaTitle: 140,
  agendaDetails: 500,
  faqs: 30,
  question: 200,
  answer: 2_000,
  refundPolicy: 2_000,
  category: 60,
  tags: 12,
  tag: 40,
} as const;

/* Who an event is for (PRD 147, part A) ---------------------------------- */

export const eventAudiences = ["anyone", "unlisted", "space"] as const;
export type EventAudience = (typeof eventAudiences)[number];
export const eventAudienceLabels: Record<EventAudience, string> = {
  anyone: "Anyone",
  unlisted: "Unlisted",
  space: "Members of a space",
};
export const eventAudienceHints: Record<EventAudience, string> = {
  anyone: "Listed on /events. Anyone can register, no account needed.",
  unlisted: "Not listed anywhere. Anyone with the link can register.",
  space:
    "In that space's calendar at /community/events. Its members answer going, maybe or can't go.",
};
/** Whether visitors reach it at /events/<slug> and register there. */
export const isPublicAudience = (audience: string) =>
  audience === "anyone" || audience === "unlisted";

/** Minutes before an online event that its link shows to who's going. */
export const eventJoinMinutes = 15;
/** When the reminders go, in minutes before the start. */
export const eventReminderMinutes = { day: 24 * 60, hour: 60 } as const;

export const eventPlaces = ["online", "in_person", "hybrid"] as const;
export type EventPlace = (typeof eventPlaces)[number];
export const eventPlaceLabels: Record<EventPlace, string> = {
  online: "Online",
  in_person: "In person",
  hybrid: "In person and online",
};
/** It has a venue: in person, or hybrid. */
export const placeHasVenue = (place: string) =>
  place === "in_person" || place === "hybrid";
/** It has an online part (a meeting or a stream): online, or hybrid. */
export const placeIsOnline = (place: string) =>
  place === "online" || place === "hybrid";

/* An event's page parts (PRD 147, part A) -------------------------------- */

/** A host or speaker: a photo, their name and a line about them. */
export const eventHostSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Give each host a name")
    .max(communityEventLimits.hostName),
  line: z.string().trim().max(communityEventLimits.hostLine).default(""),
  photo: courseImageSchema.nullable().default(null),
});
export type EventHost = z.infer<typeof eventHostSchema>;

/** A part of the agenda: when (wall-clock, "18:30"), what, and a few words. */
export const eventAgendaItemSchema = z.object({
  time: z
    .string()
    .trim()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$|^$/, "Use a time like 18:30")
    .default(""),
  title: z
    .string()
    .trim()
    .min(1, "Give each part of the agenda a title")
    .max(communityEventLimits.agendaTitle),
  details: z
    .string()
    .trim()
    .max(communityEventLimits.agendaDetails)
    .default(""),
});
export type EventAgendaItem = z.infer<typeof eventAgendaItemSchema>;

export const eventFaqSchema = z.object({
  question: z
    .string()
    .trim()
    .min(1, "Enter a question")
    .max(communityEventLimits.question),
  answer: z
    .string()
    .trim()
    .min(1, "Enter an answer")
    .max(communityEventLimits.answer),
});
export type EventFaq = z.infer<typeof eventFaqSchema>;

/** Where it is: the venue's name, address, map link and how to get in. */
export const eventVenueSchema = z.object({
  name: z.string(),
  address: z.string(),
  mapUrl: z.string(),
  directions: z.string(),
  accessibility: z.string(),
});
export type EventVenue = z.infer<typeof eventVenueSchema>;

/**
 * Addresses no event takes at /events/<slug>: the system pages' own
 * names. An event's address is lowercase words joined by hyphens.
 */
export const reservedEventSlugs = ["event", "list", "rss"];
const eventSlugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const eventSlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, "Enter an address")
  .max(communityEventLimits.slug)
  .regex(eventSlugPattern, "Use lowercase letters, numbers and single hyphens")
  .refine(
    (value) => !reservedEventSlugs.includes(value),
    "The events pages use that address",
  );
/** A title as an event's address: "Founders' breakfast" → "founders-breakfast". */
export const eventSlugFrom = (title: string) =>
  slugify(title, communityEventLimits.slug - 12) || "event";

/** A series date's address: its series' own and its day, "office-hours-2027-01-14". */
export const seriesDateSlug = (base: string, startsAt: Date, zone: string) =>
  `${base}-${zonedPickerValue(startsAt, zone).slice(0, 10)}`;

/** What a member answers. A full event puts "going" on its waitlist. */
export const rsvpChoices = ["going", "maybe", "not"] as const;
export type RsvpChoice = (typeof rsvpChoices)[number];
export const rsvpStates = [...rsvpChoices, "waitlist"] as const;
export type RsvpState = (typeof rsvpStates)[number];
export const rsvpLabels: Record<RsvpChoice, string> = {
  going: "Going",
  maybe: "Maybe",
  not: "Can't go",
};

export const eventStatuses = [
  "upcoming",
  "live",
  "ended",
  "cancelled",
] as const;
export type EventStatus = (typeof eventStatuses)[number];

/** Where an event is in its life at a moment. */
export function eventStatus(
  event: { startsAt: string | Date; endsAt: string | Date; cancelled: boolean },
  now: Date,
): EventStatus {
  if (event.cancelled) return "cancelled";
  const time = now.getTime();
  if (time < new Date(event.startsAt).getTime()) return "upcoming";
  return time < new Date(event.endsAt).getTime() ? "live" : "ended";
}

/** When an online event's link shows to who's going. */
export const joinOpensAt = (startsAt: string | Date) =>
  new Date(new Date(startsAt).getTime() - eventJoinMinutes * 60_000);

/* Repeating events (part E) ---------------------------------------------- */

export const eventRepeats = ["weekly", "fortnightly", "monthly"] as const;
export type EventRepeat = (typeof eventRepeats)[number];
export const eventRepeatLabels: Record<EventRepeat, string> = {
  weekly: "Every week",
  fortnightly: "Every two weeks",
  monthly: "Every month",
};
/** The shortest gap between two dates, in days: a date ends before the next. */
const repeatGapDays: Record<EventRepeat, number> = {
  weekly: 7,
  fortnightly: 14,
  monthly: 28,
};

/** Which dates a change, a cancellation or a deletion is for. */
export const eventChangeScopes = ["this", "following"] as const;
export type EventChangeScope = (typeof eventChangeScopes)[number];
export const eventChangeScopeLabels: Record<EventChangeScope, string> = {
  this: "This date",
  following: "This date and the ones after it",
};

/** How a series repeats, as its form and the server read it. */
export type EventSeriesRule = {
  every: EventRepeat;
  /** The start of date `anchorIndex`; later dates step on from it. */
  anchorAt: string | Date;
  anchorIndex: number;
  timeZone: string;
};

const pad2 = (value: number) => String(value).padStart(2, "0");
const ordinals = ["first", "second", "third", "fourth", "last"] as const;

/** A moment's wall-clock date and time in a zone, as numbers. */
function wallOf(at: string | Date, zone: string) {
  const [date = "", time = "00:00"] = zonedPickerValue(at, zone).split("T");
  const [year = 0, month = 1, day = 1] = date.split("-").map(Number);
  return { year, month, day, time };
}

/** The weekday (0 is Sunday) of a calendar date. */
const weekdayOf = (year: number, month: number, day: number) =>
  new Date(Date.UTC(year, month - 1, day)).getUTCDay();
const daysIn = (year: number, month: number) =>
  new Date(Date.UTC(year, month, 0)).getUTCDate();

/**
 * Which of its month's weekdays a date is: 1 to 4, or 5 for the last (a
 * fifth week reads as the last, which every month has).
 */
const weekOfMonth = (day: number) => Math.min(5, Math.ceil(day / 7));

/**
 * The calendar date `steps` repeats on from a date: 7 or 14 days on, or
 * the same weekday of the month (the second Thursday, the last Friday).
 */
function stepDate(
  from: { year: number; month: number; day: number },
  every: EventRepeat,
  steps: number,
) {
  if (every !== "monthly") {
    const days = steps * repeatGapDays[every];
    const date = new Date(Date.UTC(from.year, from.month - 1, from.day + days));
    return {
      year: date.getUTCFullYear(),
      month: date.getUTCMonth() + 1,
      day: date.getUTCDate(),
    };
  }
  const weekday = weekdayOf(from.year, from.month, from.day);
  const nth = weekOfMonth(from.day);
  const first = new Date(Date.UTC(from.year, from.month - 1 + steps, 1));
  const year = first.getUTCFullYear();
  const month = first.getUTCMonth() + 1;
  const length = daysIn(year, month);
  if (nth === 5) {
    const last = weekdayOf(year, month, length);
    return { year, month, day: length - ((last - weekday + 7) % 7) };
  }
  const opening = 1 + ((weekday - weekdayOf(year, month, 1) + 7) % 7);
  return { year, month, day: opening + 7 * (nth - 1) };
}

/**
 * When date `index` of a series starts: its steps on from the anchor, at
 * the anchor's wall-clock time in the series' zone, so 18:00 stays 18:00
 * when the clocks change.
 */
export function seriesDateAt(rule: EventSeriesRule, index: number): Date {
  const from = wallOf(rule.anchorAt, rule.timeZone);
  const date = stepDate(from, rule.every, index - rule.anchorIndex);
  const value = `${date.year}-${pad2(date.month)}-${pad2(date.day)}T${from.time}`;
  return new Date(
    zonedPickerMoment(value, rule.timeZone) ?? new Date(rule.anchorAt),
  );
}

/** "Every week on Thursday", "Every month on the last Friday". */
export function seriesLabel(rule: Omit<EventSeriesRule, "anchorIndex">) {
  const from = wallOf(rule.anchorAt, rule.timeZone);
  const weekday = new Intl.DateTimeFormat("en-GB", {
    weekday: "long",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(from.year, from.month - 1, from.day)));
  if (rule.every === "monthly")
    return `Every month on the ${ordinals[weekOfMonth(from.day) - 1]} ${weekday}`;
  return `${eventRepeatLabels[rule.every]} on ${weekday}`;
}

/**
 * A series' last day ("2027-03-31") as the last moment a date may start in
 * its zone, and back.
 */
export const seriesUntilAt = (until: string, zone: string) =>
  new Date(zonedPickerMoment(`${until}T23:59`, zone) ?? `${until}T23:59:00Z`);
export const seriesUntilDay = (until: string | Date, zone: string) =>
  zonedPickerValue(until, zone).slice(0, 10);
/** A series' last day as people read it: "31 Mar 2027". */
export const seriesUntilLabel = (until: string) =>
  releaseDateWords(`${until}T12:00:00Z`, "UTC");

/**
 * What a series' new dates start as. PRD 147's fields have defaults, so a
 * template saved before them still reads; `slug` is the series' own
 * address, each date's is it and its day (`seriesDateSlug`), and
 * `doorsMinutes` how long before each start the doors open.
 */
export const eventSeriesTemplateSchema = z.object({
  title: z.string(),
  description: z.string(),
  cover: courseImageSchema.nullable(),
  place: z.enum(eventPlaces),
  meetingUrl: z.string(),
  streamUrl: z.string(),
  address: z.string(),
  capacity: z.number().int().nullable(),
  published: z.boolean(),
  audience: z.enum(eventAudiences).default("space"),
  slug: z.string().nullable().default(null),
  summary: z.string().default(""),
  venueName: z.string().default(""),
  mapUrl: z.string().default(""),
  directions: z.string().default(""),
  accessibility: z.string().default(""),
  hosts: z.array(eventHostSchema).default([]),
  agenda: z.array(eventAgendaItemSchema).default([]),
  faqs: z.array(eventFaqSchema).default([]),
  refundPolicy: z.string().default(""),
  category: z.string().default(""),
  tags: z.array(z.string()).default([]),
  doorsMinutes: z.number().int().nullable().default(null),
});
export type EventSeriesTemplate = z.infer<typeof eventSeriesTemplateSchema>;

/** How a new event repeats, from Admin → Events. */
export const eventRepeatSchema = z.strictObject({
  every: z.enum(eventRepeats),
  /** The last day a date can fall on, in the event's zone; null for no end. */
  until: z.iso.date("Use a date like 2027-03-31").nullable().default(null),
});

const httpsLink = (message: string) =>
  z
    .string()
    .trim()
    .max(communityEventLimits.url)
    .refine((value) => {
      if (!value) return true;
      try {
        return new URL(value).protocol === "https:";
      } catch {
        return false;
      }
    }, message);

/**
 * A recording: a video in the media library (its MP4 or WebM) or an https
 * link (YouTube, Vimeo and Loom play in the lesson; anything else is a
 * link from it).
 */
export const eventRecordingSchema = z
  .string()
  .trim()
  .max(communityEventLimits.url)
  .refine(
    (value) =>
      !value || isLibraryVideo(value) || httpsLink("").safeParse(value).success,
    "Choose a video from the media library or paste an https:// link",
  );

const markdownField = (max: number, what: string) =>
  z
    .string()
    .trim()
    .max(max, `That's longer than ${what} can be`)
    .superRefine((value, ctx) => {
      const problem = value ? communityBodyProblem(value) : null;
      if (problem) ctx.addIssue({ code: "custom", message: problem });
    });

const plainField = (max: number) => z.string().trim().max(max);

const eventFields = {
  /** Who it's for (PRD 147): anyone, unlisted, or a space's members. */
  audience: z.enum(eventAudiences),
  /** A space's event's space; the others have none. */
  spaceId: z.string().min(1, "Choose a space").max(100).nullable(),
  /** Its address at /events/<slug>; made from the title when left out. */
  slug: eventSlugSchema.nullable(),
  title: z
    .string()
    .trim()
    .min(1, "Give the event a title")
    .max(communityEventLimits.title),
  /** A line or two for cards and sharing. */
  summary: plainField(communityEventLimits.summary),
  description: markdownField(communityEventLimits.description, "a description"),
  cover: courseImageSchema.nullable(),
  startsAt: z.string().datetime({ offset: true }),
  endsAt: z.string().datetime({ offset: true }),
  /** When the doors open, before it starts; null when it doesn't say. */
  doorsOpenAt: z.string().datetime({ offset: true }).nullable(),
  timeZone: timeZoneSchema,
  place: z.enum(eventPlaces),
  /** Online: the meeting's link, shown to who's going 15 minutes before. */
  meetingUrl: httpsLink("Paste the meeting's https:// link"),
  /** Online: a live stream anyone who sees the event can open. */
  streamUrl: httpsLink("Paste the stream's https:// link"),
  /** In person: the venue's name, where it is, a map and how to get in. */
  venueName: plainField(communityEventLimits.venueName),
  address: z.string().trim().max(communityEventLimits.address),
  mapUrl: httpsLink("Paste the map's https:// link"),
  directions: plainField(communityEventLimits.directions),
  accessibility: plainField(communityEventLimits.accessibility),
  /** Who runs it: a member, shown by name. */
  hostId: z.string().min(1).max(100).nullable(),
  /** Hosts and speakers shown on its page (anyone, not only members). */
  hosts: z
    .array(eventHostSchema)
    .max(communityEventLimits.hosts, "That's a lot of hosts"),
  agenda: z
    .array(eventAgendaItemSchema)
    .max(communityEventLimits.agenda, "That's a long agenda"),
  faqs: z
    .array(eventFaqSchema)
    .max(communityEventLimits.faqs, "That's a lot of questions"),
  refundPolicy: plainField(communityEventLimits.refundPolicy),
  category: plainField(communityEventLimits.category),
  tags: z
    .array(
      z
        .string()
        .trim()
        .min(1)
        .max(communityEventLimits.tag, "Keep each tag short"),
    )
    .max(communityEventLimits.tags, "That's a lot of tags"),
  /** Places for "going"; null for no limit. */
  capacity: z
    .number()
    .int()
    .min(1, "Allow at least one place")
    .max(communityEventLimits.capacity)
    .nullable(),
  /** Shown on the event page once published. */
  published: z.boolean(),
  /** After it ends: what was covered, and the chat's summary (for the replay). */
  notes: markdownField(communityEventLimits.notes, "the notes"),
  chatSummary: markdownField(communityEventLimits.notes, "the chat's summary"),
  recording: eventRecordingSchema,
};

function checkEvent(
  value: Partial<{
    audience: EventAudience;
    spaceId: string | null;
    startsAt: string;
    endsAt: string;
    doorsOpenAt: string | null;
    timeZone: string;
    place: EventPlace;
    address: string;
    meetingUrl: string;
    streamUrl: string;
    repeat: { every: EventRepeat; until: string | null } | null;
  }>,
  ctx: z.RefinementCtx,
) {
  checkRepeat(value, ctx);
  if (value.audience !== undefined && value.spaceId !== undefined) {
    if (value.audience === "space" && !value.spaceId)
      ctx.addIssue({
        code: "custom",
        path: ["spaceId"],
        message: "Choose a space",
      });
    if (value.audience !== "space" && value.spaceId)
      ctx.addIssue({
        code: "custom",
        path: ["spaceId"],
        message: "Only a space's event belongs to a space",
      });
  }
  if (value.startsAt && value.endsAt) {
    const start = new Date(value.startsAt).getTime();
    const end = new Date(value.endsAt).getTime();
    if (end <= start)
      ctx.addIssue({
        code: "custom",
        path: ["endsAt"],
        message: "End it after it starts",
      });
    else if (end - start > communityEventLimits.days * 86_400_000)
      ctx.addIssue({
        code: "custom",
        path: ["endsAt"],
        message: `An event runs ${communityEventLimits.days} days at most`,
      });
  }
  if (value.startsAt && value.doorsOpenAt) {
    const start = new Date(value.startsAt).getTime();
    const doors = new Date(value.doorsOpenAt).getTime();
    if (doors > start)
      ctx.addIssue({
        code: "custom",
        path: ["doorsOpenAt"],
        message: "Open the doors before it starts",
      });
    else if (start - doors > 86_400_000)
      ctx.addIssue({
        code: "custom",
        path: ["doorsOpenAt"],
        message: "Open the doors on the day",
      });
  }
  if (
    value.place !== undefined &&
    placeHasVenue(value.place) &&
    value.address !== undefined &&
    !value.address
  )
    ctx.addIssue({
      code: "custom",
      path: ["address"],
      message: "Say where it is",
    });
  if (
    value.place === "online" &&
    value.meetingUrl !== undefined &&
    value.streamUrl !== undefined &&
    !value.meetingUrl &&
    !value.streamUrl
  )
    ctx.addIssue({
      code: "custom",
      path: ["meetingUrl"],
      message: "Paste the meeting's link or the stream's",
    });
}

/**
 * A repeating event ends before its next date starts, and its last day
 * isn't before its first.
 */
function checkRepeat(
  value: {
    startsAt?: string;
    endsAt?: string;
    timeZone?: string;
    repeat?: { every: EventRepeat; until: string | null } | null;
  },
  ctx: z.RefinementCtx,
) {
  const { repeat, startsAt, endsAt, timeZone } = value;
  if (!repeat || !startsAt || !endsAt) return;
  const length = new Date(endsAt).getTime() - new Date(startsAt).getTime();
  if (length >= repeatGapDays[repeat.every] * 86_400_000)
    ctx.addIssue({
      code: "custom",
      path: ["endsAt"],
      message: "End each date before the next one starts",
    });
  if (
    repeat.until &&
    timeZone &&
    repeat.until < seriesUntilDay(startsAt, timeZone)
  )
    ctx.addIssue({
      code: "custom",
      path: ["repeat", "until"],
      message: "End the series on or after its first date",
    });
}

/** What a new event may leave out. */
const { spaceId, published, audience, slug, ...withDefaults } = {
  ...eventFields,
  // Before PRD 147 every event was a space's, so a form that doesn't say
  // still makes one.
  audience: eventFields.audience.default("space"),
  spaceId: eventFields.spaceId.default(null),
  slug: eventFields.slug.default(null),
  summary: eventFields.summary.default(""),
  description: eventFields.description.default(""),
  cover: eventFields.cover.default(null),
  doorsOpenAt: eventFields.doorsOpenAt.default(null),
  meetingUrl: eventFields.meetingUrl.default(""),
  streamUrl: eventFields.streamUrl.default(""),
  venueName: eventFields.venueName.default(""),
  address: eventFields.address.default(""),
  mapUrl: eventFields.mapUrl.default(""),
  directions: eventFields.directions.default(""),
  accessibility: eventFields.accessibility.default(""),
  hostId: eventFields.hostId.default(null),
  hosts: eventFields.hosts.default([]),
  agenda: eventFields.agenda.default([]),
  faqs: eventFields.faqs.default([]),
  refundPolicy: eventFields.refundPolicy.default(""),
  category: eventFields.category.default(""),
  tags: eventFields.tags.default([]),
  capacity: eventFields.capacity.default(null),
  published: eventFields.published.default(true),
  notes: eventFields.notes.default(""),
  chatSummary: eventFields.chatSummary.default(""),
  recording: eventFields.recording.default(""),
};

/** A new event, from Admin → Events; it can repeat. */
export const communityEventInputSchema = z
  .strictObject({
    audience,
    spaceId,
    slug,
    published,
    ...withDefaults,
    repeat: eventRepeatSchema.nullable().default(null),
  })
  .superRefine(checkEvent);
export type CommunityEventInput = z.input<typeof communityEventInputSchema>;

/**
 * An agent's event (`create_community_event`): in a space by its address,
 * and always a draft an admin publishes from Admin → Events.
 */
export const communityEventDraftSchema = z
  .strictObject({
    space: z
      .string()
      .min(1)
      .max(60)
      .describe("The space's address, e.g. general"),
    ...withDefaults,
  })
  .superRefine(checkEvent);
export type CommunityEventDraft = z.input<typeof communityEventDraftSchema>;

/**
 * An event an agent drafts with create_event (PRD 147, part C3): for
 * anyone (the default), unlisted, or a space's members, by the space's
 * address. It stays a draft until an admin, or publish_event, publishes it.
 */
export const eventDraftInputSchema = z
  .strictObject({
    audience: z
      .enum(eventAudiences)
      .default("anyone")
      .describe(
        "anyone (listed on /events), unlisted (only people with the link) or space (one space's members)",
      ),
    space: z
      .string()
      .min(1)
      .max(60)
      .optional()
      .describe("For a space's event: the space's address, e.g. general"),
    slug: eventSlugSchema
      .optional()
      .describe(
        "Its address at /events/<slug>; made from the title if left out",
      ),
    ...withDefaults,
  })
  .superRefine(checkEvent)
  .refine((value) => (value.audience === "space") === !!value.space, {
    path: ["space"],
    message: "Give a space's address for a space's event, and only then",
  });
export type EventDraftInput = z.input<typeof eventDraftInputSchema>;

/**
 * A change to an event: any of its fields. A date in a series changes
 * alone (`this`) or with every date after it (`following`), which can also
 * move the series' last day.
 */
export const communityEventEditSchema = z
  .strictObject({
    ...eventFields,
    applyTo: z.enum(eventChangeScopes),
    repeatUntil: z.iso.date("Use a date like 2027-03-31").nullable(),
  })
  .partial()
  .refine(
    ({ applyTo: _, ...value }) => Object.keys(value).length > 0,
    "Nothing to change",
  )
  .refine(
    (value) => value.repeatUntil === undefined || value.applyTo === "following",
    {
      path: ["repeatUntil"],
      message:
        "Change when the series ends for this date and the ones after it",
    },
  )
  .superRefine(checkEvent);
export type CommunityEventEdit = z.input<typeof communityEventEditSchema>;

/** Which of a series' dates a cancellation or a deletion is for. */
export const eventScopeInputSchema = z.object({
  applyTo: z.enum(eventChangeScopes).default("this"),
});

/**
 * Cancelling: which dates, and whether every paid ticket is refunded
 * through Stripe (PRD 147, part B2b; `refundTickets=true` in the query).
 * Its ticket holders are told either way.
 */
export const eventCancelInputSchema = eventScopeInputSchema.extend({
  refundTickets: z.enum(["true", "false"]).default("false"),
});

/** A member's answer: for this date, or for every date in its series. */
export const rsvpInputSchema = z.strictObject({
  choice: z.enum(rsvpChoices),
  forSeries: z.boolean().default(false),
});

/** Where its replay goes: a course's module. */
export const eventReplayInputSchema = z.strictObject({
  courseId: z.string().min(1).max(200),
  moduleId: z.string().min(1).max(200),
});

/* What members read ------------------------------------------------------ */

export const communityEventSchema = z.object({
  id: z.string(),
  /** Who it's for (PRD 147); a space's event has its space, the others none. */
  audience: z.enum(eventAudiences),
  space: communitySpaceRefSchema.nullable(),
  /** Its address at /events/<slug>; null on a space's event made before it. */
  slug: z.string().nullable(),
  title: z.string(),
  summary: z.string(),
  /** Markdown, in the community's formatted text. */
  description: z.string(),
  cover: courseImageSchema.nullable(),
  startsAt: z.string(),
  endsAt: z.string(),
  doorsOpenAt: z.string().nullable(),
  timeZone: z.string(),
  status: z.enum(eventStatuses),
  place: z.enum(eventPlaces),
  /** In person or hybrid: where. */
  address: z.string().nullable(),
  /** In person or hybrid: the venue, its map and how to get in. */
  venue: eventVenueSchema.nullable(),
  hosts: z.array(eventHostSchema),
  agenda: z.array(eventAgendaItemSchema),
  faqs: z.array(eventFaqSchema),
  refundPolicy: z.string(),
  category: z.string(),
  tags: z.array(z.string()),
  /**
   * Online: when the meeting's link shows, the link itself once it does
   * (to who's going, the host and staff), and a stream anyone here opens.
   */
  online: z
    .object({
      opensAt: z.string(),
      meeting: z.boolean(),
      join: z.string().nullable(),
      stream: z.string().nullable(),
    })
    .nullable(),
  host: z
    .object({ id: z.string(), name: z.string(), image: z.string().nullable() })
    .nullable(),
  capacity: z.number().int().nullable(),
  /** Counted from the answers, never estimated. */
  going: z.number().int(),
  maybe: z.number().int(),
  waitlist: z.number().int(),
  /** This member's answer, and their place on the waitlist (1 is next). */
  rsvp: z.enum(rsvpStates).nullable(),
  position: z.number().int().nullable(),
  /** Whether they can answer now: signed in, not read-only, not over. */
  canRsvp: z.boolean(),
  /** Its replay lesson, once there is one. */
  replay: z.object({ title: z.string(), href: z.string() }).nullable(),
  /** After it ends: what was covered and the chat's summary, if written. */
  recap: z.object({ notes: z.string(), chatSummary: z.string() }).nullable(),
  /**
   * The series it's a date in: how it repeats ("Every week on Thursday"),
   * its last day in its zone (null for no end) and this member's answer
   * for every date.
   */
  series: z
    .object({
      id: z.string(),
      every: z.enum(eventRepeats),
      label: z.string(),
      until: z.string().nullable(),
      rsvp: z.enum(rsvpChoices).nullable(),
    })
    .nullable(),
  /** The event's page in the community. */
  href: z.string(),
});
export type CommunityEvent = z.infer<typeof communityEventSchema>;

export const communityEventsSchema = z.object({
  /** Soonest first; what's on now comes first. */
  upcoming: z.array(communityEventSchema),
  /** Latest first. */
  past: z.array(communityEventSchema),
  signedIn: z.boolean(),
  readOnly: z.boolean(),
});
export type CommunityEvents = z.infer<typeof communityEventsSchema>;

/** A member's own calendar feed: a private address calendar apps subscribe to. */
export const communityCalendarFeedSchema = z.object({ url: z.string() });

/* Admin ------------------------------------------------------------------ */

export const adminCommunityEventSchema = communityEventSchema.extend({
  spaceId: z.string().nullable(),
  hostId: z.string().nullable(),
  meetingUrl: z.string(),
  streamUrl: z.string(),
  published: z.boolean(),
  cancelledAt: z.string().nullable(),
  notes: z.string(),
  chatSummary: z.string(),
  recording: z.string(),
  replayLessonId: z.string().nullable(),
  /**
   * The design its page is drawn with (PRD 155, part C): an event design's
   * page id, or null for the default.
   */
  designId: z.string().nullable().default(null),
  createdBy: z.string().nullable(),
  updatedAt: z.string(),
});
export type AdminCommunityEvent = z.infer<typeof adminCommunityEventSchema>;

export const adminCommunityEventsSchema = z.object({
  events: z.array(adminCommunityEventSchema),
  /** Who can host: admins and the community's moderators. */
  hosts: z.array(z.object({ id: z.string(), name: z.string() })),
  /** Where a replay can go. */
  courses: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      modules: z.array(z.object({ id: z.string(), title: z.string() })),
    }),
  ),
  /** The site's time zone, for a new event. */
  timeZone: z.string(),
});
export type AdminCommunityEvents = z.infer<typeof adminCommunityEventsSchema>;

export const communityEventAttendeesSchema = z.object({
  attendees: z.array(
    z.object({
      /** A member's id; null for someone who registered without an account. */
      userId: z.string().nullable(),
      /** A public event's registration (PRD 147); null for a member's answer. */
      registrationId: z.string().nullable(),
      /**
       * A ticket (PRD 147, part B): one row per ticket, with its tier and
       * door code; absent for a registration or a member's answer.
       */
      ticket: z
        .object({
          id: z.string(),
          tier: z.string(),
          code: z.string(),
          /** Their answers to the event's questions (part B2a). */
          answers: z
            .array(z.object({ label: z.string(), value: z.string() }))
            .default([]),
          /** Admitted at the door (part C1): when, and by whom. */
          checkedInAt: z.string().nullable().optional(),
          checkedInBy: z.string().nullable().optional(),
          /** Sold at the door (part C1), paid in cash or by card. */
          door: z.enum(["cash", "card"]).nullable().optional(),
        })
        .nullable()
        .optional(),
      name: z.string(),
      email: z.string(),
      /** They ticked the newsletter box when they registered. */
      newsletter: z.boolean(),
      /** Their answer, or null for someone who came without one. */
      rsvp: z.enum(rsvpStates).nullable(),
      at: z.string(),
      /**
       * PRD 118, part C: when they first had the live room open, if they
       * did (an online event's attendance).
       */
      came: z.string().nullable(),
      /** What they said after it (PRD 147, part C2): a score from 1 to 5. */
      feedback: z
        .object({ score: z.number().int(), comment: z.string() })
        .nullable()
        .optional(),
    }),
  ),
});
export type CommunityEventAttendees = z.infer<
  typeof communityEventAttendeesSchema
>;

/**
 * The attendee list's filters (PRD 147, part C1), on the People tab and
 * its CSV: a name, email or door code; a ticket's tier; and whether
 * they're in.
 */
export const attendeeFiltersSchema = z.object({
  q: z.string().trim().max(200).optional(),
  tier: z.string().trim().max(100).optional(),
  in: z.enum(["yes", "no"]).optional(),
});
export type AttendeeFilters = z.infer<typeof attendeeFiltersSchema>;

type FilteredAttendee = CommunityEventAttendees["attendees"][number];

/** Whether an attendee row passes the filters (the CSV uses the same). */
export function attendeeMatches(
  row: FilteredAttendee,
  filters: AttendeeFilters,
): boolean {
  if (filters.tier && row.ticket?.tier !== filters.tier) return false;
  if (filters.in === "yes" && !row.came) return false;
  if (filters.in === "no" && row.came) return false;
  const q = filters.q?.trim().toLowerCase();
  if (!q) return true;
  return [row.name, row.email, row.ticket?.code ?? ""].some((value) =>
    value.toLowerCase().includes(q),
  );
}

/* Calendars -------------------------------------------------------------- */

/** An event as a calendar holds it. */
export type CalendarEvent = {
  id: string;
  title: string;
  /** Markdown; written as plain text. */
  description: string;
  startsAt: string | Date;
  endsAt: string | Date;
  /** The address in person, else the event's page. */
  location: string;
  url: string;
  cancelled?: boolean;
  updatedAt?: string | Date;
};

/** 20261204T190000Z */
export const calendarStamp = (value: string | Date) =>
  new Date(value)
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");

/** What a calendar's description says: the words, then the page. */
const calendarDetails = (event: CalendarEvent) =>
  [communityExcerpt(event.description, 1500), event.url]
    .filter(Boolean)
    .join("\n\n");

/** RFC 5545 text: backslashes, semicolons, commas and newlines escaped. */
function icsText(value: string) {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

/** Lines longer than 75 octets fold onto the next with a space. */
function icsFold(line: string) {
  const bytes = new TextEncoder();
  if (bytes.encode(line).length <= 75) return line;
  const out: string[] = [];
  let current = "";
  for (const char of line) {
    const limit = out.length ? 74 : 75;
    if (bytes.encode(current + char).length > limit) {
      out.push(current);
      current = char;
    } else current += char;
  }
  out.push(current);
  return out.join("\r\n ");
}

/**
 * A calendar file: one event (a download) or a member's feed. Never the
 * meeting's link, which shows on the event's page shortly before.
 */
export function calendarFile(
  events: readonly CalendarEvent[],
  { name, host, now = new Date() }: { name: string; host: string; now?: Date },
): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    `PRODID:-//${icsText(name)}//Community events//EN`,
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${icsText(name)}`,
  ];
  for (const event of events)
    lines.push(
      "BEGIN:VEVENT",
      `UID:${event.id}@${host}`,
      `DTSTAMP:${calendarStamp(now)}`,
      `DTSTART:${calendarStamp(event.startsAt)}`,
      `DTEND:${calendarStamp(event.endsAt)}`,
      `SUMMARY:${icsText(event.title)}`,
      `DESCRIPTION:${icsText(calendarDetails(event))}`,
      `LOCATION:${icsText(event.location)}`,
      `URL:${event.url}`,
      `STATUS:${event.cancelled ? "CANCELLED" : "CONFIRMED"}`,
      `SEQUENCE:${event.updatedAt ? Math.floor(new Date(event.updatedAt).getTime() / 1000) % 2_000_000_000 : 0}`,
      "END:VEVENT",
    );
  lines.push("END:VCALENDAR");
  return `${lines.map(icsFold).join("\r\n")}\r\n`;
}

/** Add-to-calendar links for Google Calendar and Outlook. */
export function calendarLinks(event: CalendarEvent) {
  const details = calendarDetails(event);
  const google = new URL("https://calendar.google.com/calendar/render");
  google.searchParams.set("action", "TEMPLATE");
  google.searchParams.set("text", event.title);
  google.searchParams.set(
    "dates",
    `${calendarStamp(event.startsAt)}/${calendarStamp(event.endsAt)}`,
  );
  google.searchParams.set("details", details);
  google.searchParams.set("location", event.location);
  const outlook = new URL(
    "https://outlook.live.com/calendar/0/deeplink/compose",
  );
  outlook.searchParams.set("path", "/calendar/action/compose");
  outlook.searchParams.set("rru", "addevent");
  outlook.searchParams.set("subject", event.title);
  outlook.searchParams.set("startdt", new Date(event.startsAt).toISOString());
  outlook.searchParams.set("enddt", new Date(event.endsAt).toISOString());
  outlook.searchParams.set("body", details);
  outlook.searchParams.set("location", event.location);
  return { google: google.toString(), outlook: outlook.toString() };
}

/* Replays ---------------------------------------------------------------- */

/**
 * How a recording plays in its lesson: as its video (from the media
 * library or a video site), or as a link to wherever it is.
 */
export function recordingPlays(
  recording: string,
): { video: string; link: null } | { video: null; link: string } | null {
  if (!recording) return null;
  return isLibraryVideo(recording) || parseVideoUrl(recording)
    ? { video: recording, link: null }
    : { video: null, link: recording };
}

/** A replay lesson's words: the notes, then the chat's summary. */
export function replayMarkdown(event: { notes: string; chatSummary: string }) {
  return [
    event.notes,
    event.chatSummary ? `## From the chat\n\n${event.chatSummary}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** "Thu 4 Dec, 19:00 GMT" in a time zone, for emails and the bell. */
export function eventWhen(startsAt: string | Date, timeZone: string) {
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone,
    timeZoneName: "short",
  }).format(new Date(startsAt));
}
