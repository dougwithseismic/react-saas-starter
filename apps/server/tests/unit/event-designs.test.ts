import assert from "node:assert/strict";
import test from "node:test";
import {
  designSlugFor,
  eventDesignChoiceSchema,
  eventPageSlugs,
  isEventDesignSlug,
  isEventPageSlug,
  pageHasAddress,
} from "@repo/contracts";

// Event designs (PRD 155, part C) are system pages under the Event page's
// slug: no address of their own, drawn at each of their events'.
test("event designs are the Event page and the pages under it", () => {
  assert.ok(isEventDesignSlug(eventPageSlugs.event));
  assert.ok(isEventDesignSlug(`${eventPageSlugs.event}/workshop`));
  assert.ok(!isEventDesignSlug(eventPageSlugs.list));
  assert.ok(!isEventDesignSlug(`${eventPageSlugs.event}-x`));
  assert.ok(!isEventDesignSlug("events"));
  for (const slug of [
    eventPageSlugs.event,
    eventPageSlugs.list,
    `${eventPageSlugs.event}/workshop`,
  ]) {
    assert.ok(isEventPageSlug(slug), slug);
    assert.equal(pageHasAddress(slug), false, slug);
  }
});

test("a design's slug comes from its name and is never taken", () => {
  const base = eventPageSlugs.event;
  assert.equal(
    designSlugFor("event", "Big Date!", new Set()),
    `${base}/big-date`,
  );
  assert.equal(
    designSlugFor(
      "event",
      "Big date",
      new Set([`${base}/big-date`, `${base}/big-date-2`]),
    ),
    `${base}/big-date-3`,
  );
  // A name with no letters still gets an address.
  assert.match(designSlugFor("event", "!!!", new Set()), /^events\/event\/.+/);
});

test("choosing a design: an id or null for the default, this date unless said", () => {
  assert.deepEqual(eventDesignChoiceSchema.parse({ designId: null }), {
    designId: null,
    following: false,
  });
  assert.equal(eventDesignChoiceSchema.safeParse({}).success, false);
});
