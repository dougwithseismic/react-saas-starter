import assert from "node:assert/strict";
import test from "node:test";
import {
  calendarFile,
  calendarLinks,
  communityAddress,
  communityEventDraftSchema,
  communityEventEditSchema,
  communityEventInputSchema,
  communityHref,
  communityNotificationSentence,
  eventRecordingSchema,
  eventStatus,
  eventWhen,
  joinOpensAt,
  recordingPlays,
  replayMarkdown,
} from "@repo/contracts";

const id = "0b7c2f4e-1a2b-4c3d-8e9f-000000000001";
const event = {
  id,
  title: "Members' call; Q&A, live",
  description: "What's new, then **your questions**.\nBring one.",
  startsAt: "2026-12-04T19:00:00.000Z",
  endsAt: "2026-12-04T20:00:00.000Z",
  location: "https://example.test/community/events/x",
  url: "https://example.test/community/events/x",
};

test("an event's addresses sit under the community's events", () => {
  assert.deepEqual(communityAddress("/community", "/community/events"), {
    view: "events",
  });
  assert.deepEqual(
    communityAddress("/community", `/community/events/${id}?month=2026-12`),
    { view: "event", event: id },
  );
  // Not an event's id: no page.
  assert.equal(communityAddress("/community", "/community/events/nope"), null);
  assert.equal(communityHref.events("/c"), "/c/events");
  assert.equal(communityHref.event("/c", id), `/c/events/${id}`);
});

test("where an event is in its life, and when its link shows", () => {
  const at = (iso: string) => new Date(iso);
  const shape = { ...event, cancelled: false };
  assert.equal(eventStatus(shape, at("2026-12-04T18:59:00Z")), "upcoming");
  assert.equal(eventStatus(shape, at("2026-12-04T19:00:00Z")), "live");
  assert.equal(eventStatus(shape, at("2026-12-04T20:00:00Z")), "ended");
  assert.equal(
    eventStatus({ ...shape, cancelled: true }, at("2026-12-04T18:00:00Z")),
    "cancelled",
  );
  assert.equal(
    joinOpensAt(event.startsAt).toISOString(),
    "2026-12-04T18:45:00.000Z",
  );
  assert.equal(
    eventWhen(event.startsAt, "Europe/London"),
    "Fri 4 Dec, 19:00 GMT",
  );
});

test("a calendar file escapes text, folds long lines and never holds a meeting link", () => {
  const file = calendarFile(
    [{ ...event, description: `${"x".repeat(200)} https://meet.example.test` }],
    {
      name: "Acme, Inc",
      host: "example.test",
      now: new Date("2026-12-01T00:00:00Z"),
    },
  );
  assert.ok(file.startsWith("BEGIN:VCALENDAR\r\n"));
  assert.ok(file.endsWith("END:VCALENDAR\r\n"));
  assert.match(
    file,
    /\r\nUID:0b7c2f4e-1a2b-4c3d-8e9f-000000000001@example\.test\r\n/,
  );
  assert.match(file, /\r\nDTSTART:20261204T190000Z\r\n/);
  assert.match(file, /\r\nSUMMARY:Members' call\\; Q&A\\, live\r\n/);
  assert.match(file, /X-WR-CALNAME:Acme\\, Inc/);
  // No line is longer than 75 octets; long ones carry on after a space.
  for (const line of file.split("\r\n"))
    assert.ok(new TextEncoder().encode(line).length <= 75, line);
  assert.match(file, /\r\n x/);
  const cancelled = calendarFile([{ ...event, cancelled: true }], {
    name: "Acme",
    host: "example.test",
  });
  assert.match(cancelled, /STATUS:CANCELLED/);
});

test("add-to-calendar links carry the event to Google and Outlook", () => {
  const links = calendarLinks(event);
  const google = new URL(links.google);
  assert.equal(google.host, "calendar.google.com");
  assert.equal(google.searchParams.get("text"), event.title);
  assert.equal(
    google.searchParams.get("dates"),
    "20261204T190000Z/20261204T200000Z",
  );
  assert.ok(google.searchParams.get("details")?.endsWith(event.url));
  const outlook = new URL(links.outlook);
  assert.equal(outlook.searchParams.get("subject"), event.title);
  assert.equal(outlook.searchParams.get("startdt"), event.startsAt);
});

test("an event's input: times in order, a place that says where, https links", () => {
  const base = {
    spaceId: "space_1",
    title: "Office hours",
    startsAt: "2026-12-04T19:00:00+01:00",
    endsAt: "2026-12-04T20:00:00+01:00",
    timeZone: "Europe/Berlin",
    place: "online" as const,
    meetingUrl: "https://meet.example.test/oh",
  };
  const parsed = communityEventInputSchema.parse(base);
  assert.equal(parsed.published, true);
  assert.equal(parsed.capacity, null);
  const problem = (input: unknown) =>
    communityEventInputSchema.safeParse(input).error?.issues[0]?.message;
  assert.equal(
    problem({ ...base, endsAt: base.startsAt }),
    "End it after it starts",
  );
  assert.equal(
    problem({ ...base, endsAt: "2026-12-30T20:00:00+01:00" }),
    "An event runs 14 days at most",
  );
  assert.equal(
    problem({ ...base, meetingUrl: "" }),
    "Paste the meeting's link or the stream's",
  );
  assert.equal(
    problem({ ...base, meetingUrl: "http://meet.example.test" }),
    "Paste the meeting's https:// link",
  );
  assert.equal(
    problem({ ...base, place: "in_person", meetingUrl: "" }),
    "Say where it is",
  );
  assert.equal(problem({ ...base, capacity: 0 }), "Allow at least one place");
  assert.equal(problem({ ...base, extra: true })?.includes("extra"), true);
  // A change may be any one field, but not nothing.
  assert.ok(communityEventEditSchema.safeParse({ title: "New" }).success);
  assert.equal(communityEventEditSchema.safeParse({}).success, false);
  // An agent's event names its space by address and has no "published".
  const { spaceId: _, ...agent } = base;
  const draft = (input: object) =>
    communityEventDraftSchema.safeParse(input).success;
  assert.ok(draft({ ...agent, space: "general" }));
  assert.equal(draft({ ...base, space: "general" }), false);
  assert.equal(draft({ ...agent, space: "general", published: true }), false);
});

test("a recording plays from the library or a video site, and the replay's words follow", () => {
  const library = "/media/0123456789abcdef0123456789abcdef/original.mp4";
  assert.ok(eventRecordingSchema.safeParse(library).success);
  assert.ok(eventRecordingSchema.safeParse("").success);
  assert.equal(eventRecordingSchema.safeParse("/etc/passwd").success, false);
  assert.deepEqual(recordingPlays(library), { video: library, link: null });
  assert.deepEqual(recordingPlays("https://youtu.be/dQw4w9WgXcQ"), {
    video: "https://youtu.be/dQw4w9WgXcQ",
    link: null,
  });
  assert.deepEqual(recordingPlays("https://example.test/rec"), {
    video: null,
    link: "https://example.test/rec",
  });
  assert.equal(recordingPlays(""), null);
  assert.equal(
    replayMarkdown({ notes: "We covered X.", chatSummary: "Ask Y." }),
    "We covered X.\n\n## From the chat\n\nAsk Y.",
  );
  assert.equal(replayMarkdown({ notes: "", chatSummary: "" }), "");
});

test("the bell says what happened to an event", () => {
  const sentence = (detail: string) =>
    communityNotificationSentence({
      id: "n",
      kind: "event",
      detail,
      space: "General",
      actors: [],
      count: 1,
      title: "Office hours",
      excerpt: "",
      href: "/community/events/x",
      read: false,
      at: event.startsAt,
    } as Parameters<typeof communityNotificationSentence>[0]);
  for (const detail of ["day", "hour", "moved", "cancelled", "promoted"])
    assert.ok(sentence(detail).length > 0, detail);
  assert.notEqual(sentence("day"), sentence("hour"));
});
