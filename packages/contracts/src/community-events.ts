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
 */
import { z } from "zod";
import {
  communityBodyProblem,
  communityExcerpt,
  communitySpaceRefSchema,
} from "./community.js";
import { releaseDateWords } from "./course-release.js";
import { courseImageSchema } from "./courses.js";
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
} as const;

/** Minutes before an online event that its link shows to who's going. */
export const eventJoinMinutes = 15;
/** When the reminders go, in minutes before the start. */
export const eventReminderMinutes = { day: 24 * 60, hour: 60 } as const;

export const eventPlaces = ["online", "in_person"] as const;
export type EventPlace = (typeof eventPlaces)[number];
export const eventPlaceLabels: Record<EventPlace, string> = {
  online: "Online",
  in_person: "In person",
};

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

/** What a series' new dates start as. */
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
});
export type EventSeriesTemplate = z.infer<typeof eventSeriesTemplateSchema>;

/** How a new event repeats, from Admin → Community → Events. */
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

const eventFields = {
  spaceId: z.string().min(1, "Choose a space").max(100),
  title: z
    .string()
    .trim()
    .min(1, "Give the event a title")
    .max(communityEventLimits.title),
  description: markdownField(communityEventLimits.description, "a description"),
  cover: courseImageSchema.nullable(),
  startsAt: z.string().datetime({ offset: true }),
  endsAt: z.string().datetime({ offset: true }),
  timeZone: timeZoneSchema,
  place: z.enum(eventPlaces),
  /** Online: the meeting's link, shown to who's going 15 minutes before. */
  meetingUrl: httpsLink("Paste the meeting's https:// link"),
  /** Online: a live stream anyone who sees the event can open. */
  streamUrl: httpsLink("Paste the stream's https:// link"),
  /** In person: where. */
  address: z.string().trim().max(communityEventLimits.address),
  /** Who runs it: a member, shown by name. */
  hostId: z.string().min(1).max(100).nullable(),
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
    startsAt: string;
    endsAt: string;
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
  if (
    value.place === "in_person" &&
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
const { spaceId, published, ...withDefaults } = {
  ...eventFields,
  description: eventFields.description.default(""),
  cover: eventFields.cover.default(null),
  meetingUrl: eventFields.meetingUrl.default(""),
  streamUrl: eventFields.streamUrl.default(""),
  address: eventFields.address.default(""),
  hostId: eventFields.hostId.default(null),
  capacity: eventFields.capacity.default(null),
  published: eventFields.published.default(true),
  notes: eventFields.notes.default(""),
  chatSummary: eventFields.chatSummary.default(""),
  recording: eventFields.recording.default(""),
};

/** A new event, from Admin → Community; it can repeat. */
export const communityEventInputSchema = z
  .strictObject({
    spaceId,
    published,
    ...withDefaults,
    repeat: eventRepeatSchema.nullable().default(null),
  })
  .superRefine(checkEvent);
export type CommunityEventInput = z.input<typeof communityEventInputSchema>;

/**
 * An agent's event (`create_community_event`): in a space by its address,
 * and always a draft an admin publishes from Admin → Community.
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
  space: communitySpaceRefSchema,
  title: z.string(),
  /** Markdown, in the community's formatted text. */
  description: z.string(),
  cover: courseImageSchema.nullable(),
  startsAt: z.string(),
  endsAt: z.string(),
  timeZone: z.string(),
  status: z.enum(eventStatuses),
  place: z.enum(eventPlaces),
  /** In person: where. */
  address: z.string().nullable(),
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
  spaceId: z.string(),
  hostId: z.string().nullable(),
  meetingUrl: z.string(),
  streamUrl: z.string(),
  published: z.boolean(),
  cancelledAt: z.string().nullable(),
  notes: z.string(),
  chatSummary: z.string(),
  recording: z.string(),
  replayLessonId: z.string().nullable(),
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
      userId: z.string(),
      name: z.string(),
      email: z.string(),
      /** Their answer, or null for someone who came without one. */
      rsvp: z.enum(rsvpStates).nullable(),
      at: z.string(),
      /**
       * PRD 118, part C: when they first had the live room open, if they
       * did (an online event's attendance).
       */
      came: z.string().nullable(),
    }),
  ),
});
export type CommunityEventAttendees = z.infer<
  typeof communityEventAttendeesSchema
>;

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
