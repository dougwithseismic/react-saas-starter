import assert from "node:assert/strict";
import test from "node:test";
import {
  eventActionWords,
  eventFieldValue,
  eventPageSlugs,
  eventPieceBlockNames,
  eventStartingDesigns,
  type PageContent,
  type PublicEvent,
  pageContentSchema,
  primitiveNames,
  siteBlockNames,
  siteTemplate,
  templateContent,
} from "@repo/contracts";

// The event blocks and the Event page's starting designs (PRD 155,
// part B): the template's page is built from the blocks and bound layers,
// the two designs are valid pages of site blocks, and the Register
// button's words follow the event.

const eventPage = siteTemplate.find(
  (page) => page.slug === eventPageSlugs.event,
);

/** The blocks a page uses, its root (the Page) aside. */
const blocksIn = (content: PageContent) =>
  new Set<string>(
    Object.entries(content)
      .filter(([id]) => id !== "ROOT")
      .map(([, node]) => node.type.resolvedName),
  );

test("the template's Event page is built from the event blocks, not Event details", () => {
  assert.ok(eventPage);
  const blocks = blocksIn(templateContent(eventPage));
  assert.ok(!blocks.has("EventDetails"));
  for (const name of [
    "EventRegister",
    "EventCalendar",
    "EventHosts",
    "EventAgenda",
    "EventVenue",
    "EventQuestions",
    "EventText",
  ])
    assert.ok(blocks.has(name), name);
  // Bound layers for the rest: the title, the cover, the button, the On
  // now or Ended chip and the replay.
  const words = JSON.stringify(templateContent(eventPage));
  for (const token of [
    "{event.title}",
    "{event.cover}",
    "{event.action}",
    "{event.status}",
    "{event.replay}",
  ])
    assert.ok(words.includes(token), token);
});

test("each starting design is a valid page of site blocks, and every event block is used somewhere", () => {
  assert.deepEqual(
    eventStartingDesigns.map((design) => design.id),
    ["workshop", "conference"],
  );
  const known = new Set<string>([...siteBlockNames, ...primitiveNames]);
  const used = new Set<string>();
  for (const design of eventStartingDesigns) {
    assert.ok(design.name.trim() && design.description.trim(), design.id);
    const result = pageContentSchema.safeParse(design.content);
    assert.ok(
      result.success,
      `${design.id}: ${result.error?.issues.map((issue) => issue.message).join("; ")}`,
    );
    for (const name of blocksIn(design.content)) {
      assert.ok(known.has(name), `${design.id}: ${name}`);
      used.add(name);
    }
    assert.ok(!used.has("EventDetails"), design.id);
  }
  assert.ok(eventPage);
  for (const name of blocksIn(templateContent(eventPage))) used.add(name);
  for (const name of eventPieceBlockNames) assert.ok(used.has(name), name);
  // The workshop leads with the countdown, the conference with speakers.
  const [workshop, conference] = eventStartingDesigns;
  assert.ok(workshop && blocksIn(workshop.content).has("EventCountdown"));
  assert.ok(
    conference &&
      Object.values(conference.content).some(
        (node) =>
          node.type.resolvedName === "EventHosts" &&
          node.props.look === "cards",
      ),
  );
});

const base = {
  status: "upcoming",
  registration: { open: true, reason: null },
  placesLeft: 12,
  tickets: null,
} as unknown as PublicEvent;
const tickets = (soldOut: boolean) =>
  ({ soldOut }) as unknown as NonNullable<PublicEvent["tickets"]>;

test("the Register button's words follow the event", () => {
  assert.equal(eventActionWords(base), "Register");
  assert.equal(
    eventActionWords({ ...base, placesLeft: 0 }),
    "Join the waitlist",
  );
  assert.equal(eventActionWords({ ...base, placesLeft: null }), "Register");
  // Registration closed (ended, cancelled, started): no button.
  assert.equal(
    eventActionWords({
      ...base,
      registration: { open: false, reason: "ended" },
    } as PublicEvent),
    "",
  );
  assert.equal(
    eventActionWords({ ...base, tickets: tickets(false) }),
    "Get tickets",
  );
  assert.equal(
    eventActionWords({ ...base, tickets: tickets(true) }),
    "Sold out",
  );
  assert.equal(
    eventActionWords({ ...base, status: "ended", tickets: tickets(false) }),
    "",
  );
  assert.equal(
    eventActionWords({ ...base, status: "cancelled", tickets: tickets(false) }),
    "",
  );
});

test("the status chip says On now or Ended, and nothing otherwise", () => {
  const at = (status: PublicEvent["status"]) =>
    eventFieldValue({ ...base, hosts: [], status }, "status");
  assert.equal(at("upcoming"), "");
  assert.equal(at("live"), "On now");
  assert.equal(at("ended"), "Ended");
  assert.equal(at("cancelled"), "");
});
