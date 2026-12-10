import assert from "node:assert/strict";
import test from "node:test";
import {
  boundField,
  closestField,
  dataSources,
  emptyFieldsIn,
  eventFields,
  eventFieldValue,
  fieldTokensIn,
  hiddenNote,
  type PublicEvent,
  resolveFieldTokens,
} from "@repo/contracts";

const event: PublicEvent = {
  id: "e1",
  slug: "founders-evening",
  title: "Founders' *evening*",
  summary: "Talks, then drinks.",
  cover: { src: "/site/talk.webp", alt: "A talk" },
  startsAt: "2026-12-17T18:00:00.000Z",
  endsAt: "2026-12-17T21:00:00.000Z",
  timeZone: "Europe/London",
  status: "upcoming",
  place: "in_person",
  where: "The Old Library",
  category: "Meetup",
  tags: ["founders", "london"],
  full: false,
  href: "/events/founders-evening",
  audience: "anyone",
  description: "Three **short** talks.\n\nBring a question.",
  doorsOpenAt: null,
  venue: {
    name: "The Old Library",
    address: "12 High Street, London",
    mapUrl: "",
    directions: "",
    accessibility: "Step-free entrance.",
  },
  online: null,
  hosts: [{ name: "Sam Rivera", line: "Host", photo: null }],
  agenda: [],
  faqs: [],
  refundPolicy: "",
  capacity: 60,
  going: 24,
  placesLeft: 36,
  registration: { open: true, reason: null },
  tickets: null,
  replay: null,
  repeats: null,
  calendar: {
    ics: "/api/events/founders-evening.ics",
    google: "https://calendar.google.com/x",
    outlook: "#",
  },
  updatedAt: "2026-12-10T00:00:00.000Z",
};
const data = { event };

test("every event field has a value, and the registry has no duplicate keys", () => {
  const keys = eventFields.map((field) => field.key);
  assert.equal(new Set(keys).size, keys.length);
  assert.equal(dataSources.event.fields, eventFields);
  for (const field of eventFields)
    assert.equal(
      typeof eventFieldValue(event, field.key),
      "string",
      `${field.key} has no value`,
    );
  assert.equal(eventFieldValue(event, "nope"), undefined);
});

test("event fields fill in, escaped where the words are Markdown", () => {
  assert.equal(
    resolveFieldTokens("Join {event.title} in {event.venue}", data),
    "Join Founders' *evening* in The Old Library",
  );
  // A formatted Text escapes the title so it doesn't turn italic.
  assert.equal(
    resolveFieldTokens("{event.title}", data, "inline"),
    "Founders' \\*evening\\*",
  );
  // In an Article, other values are words: no HTML, strike-through or
  // block at a line's start.
  assert.equal(
    resolveFieldTokens(
      "{event.title}",
      { event: { ...event, title: "<Code/> ~x~ | # one\n1. two\n- three" } },
      "markdown",
    ),
    "\\<Code/\\> \\~x\\~ \\| \\# one\n1\\. two\n\\- three",
  );
  // The description keeps its Markdown only in an Article.
  assert.equal(
    resolveFieldTokens("{event.description}", data, "markdown"),
    event.description,
  );
  assert.ok(
    !resolveFieldTokens("{event.description}", data, "plain").includes("**"),
  );
  assert.equal(resolveFieldTokens("{event.place}", data), "{event.place}");
  assert.equal(resolveFieldTokens("{event.title}", undefined), "{event.title}");
  assert.equal(resolveFieldTokens("{event.title}", {}), "{event.title}");
});

test("links and pictures are bound when the whole value is one field", () => {
  assert.equal(boundField("{event.register}")?.field?.kind, "link");
  assert.equal(boundField(" {event.cover} ")?.key, "cover");
  assert.equal(boundField("/events/{event.slug}"), undefined);
  assert.equal(boundField(undefined), undefined);
  assert.equal(boundField("{event.nope}")?.field, undefined);
  assert.equal(eventFieldValue(event, "register"), "#register");
  assert.equal(eventFieldValue(event, "cover"), "/site/talk.webp");
  assert.equal(eventFieldValue(event, "hostPhoto"), "");
});

test("a layer that uses an empty field says why it's hidden", () => {
  const empty = emptyFieldsIn("Doors {event.doors} · {event.title}", data);
  assert.deepEqual(
    empty.map((field) => field.key),
    ["doors"],
  );
  assert.match(hiddenNote(empty), /^Hidden on the site: this event has no /);
  assert.deepEqual(emptyFieldsIn("{event.doors}", undefined), []);
  assert.deepEqual(
    fieldTokensIn("{event.title} and {event.nope}").map((use) => [
      use.key,
      !!use.field,
    ]),
    [
      ["title", true],
      ["nope", false],
    ],
  );
});

test("an unknown field suggests the one meant", () => {
  assert.equal(closestField("event", "name")?.key, "title");
  assert.equal(closestField("event", "location")?.key, "where");
  assert.equal(closestField("event", "titel")?.key, "title");
  assert.equal(closestField("event", "tit")?.key, "title");
  assert.equal(closestField("event", "image")?.key, "cover");
  assert.equal(closestField("event", "zzzzzz"), undefined);
  assert.equal(closestField("event", ""), undefined);
});
