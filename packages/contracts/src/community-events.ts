/*
 * The community's events (PRD 102, part B): a title, a time in its own time
 * zone, a place online or in person, a host and a space whose rule decides
 * who sees it. Members answer going, maybe or not; a full event keeps a
 * waitlist. Calendar files, a personal calendar feed, reminders a day and
 * an hour before, and after it ends, its recording as a lesson.
 */
import { z } from "zod";
import {
  communityBodyProblem,
  communityExcerpt,
  communitySpaceRefSchema,
} from "./community.js";
import { courseImageSchema } from "./courses.js";
import { isLibraryVideo, parseVideoUrl } from "./embeds.js";
import { timeZoneSchema } from "./overlay-rules.js";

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
    place: EventPlace;
    address: string;
    meetingUrl: string;
    streamUrl: string;
  }>,
  ctx: z.RefinementCtx,
) {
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

/** A new event, from Admin → Community. */
export const communityEventInputSchema = z
  .strictObject({ spaceId, published, ...withDefaults })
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

/** A change to an event: any of its fields. */
export const communityEventEditSchema = z
  .strictObject(eventFields)
  .partial()
  .refine((value) => Object.keys(value).length > 0, "Nothing to change")
  .superRefine(checkEvent);
export type CommunityEventEdit = z.input<typeof communityEventEditSchema>;

/** A member's answer. */
export const rsvpInputSchema = z.strictObject({
  choice: z.enum(rsvpChoices),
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
      rsvp: z.enum(rsvpStates),
      at: z.string(),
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
