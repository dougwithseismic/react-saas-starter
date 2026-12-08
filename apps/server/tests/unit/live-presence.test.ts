import assert from "node:assert/strict";
import test from "node:test";
import { liveLimits } from "@repo/contracts";
import { createPresence } from "../../src/modules/analytics/live.js";

// The in-memory count of unlisted tabs behind Admin → Live (PRD 141).
const minute = 60_000;

test("an unlisted tab counts once while heard from in the last 5 minutes", () => {
  let now = 0;
  const presence = createPresence(() => now);
  presence.here("a");
  presence.here("a");
  presence.here("b");
  assert.equal(presence.unlisted(), 2);
  now += liveLimits.nowMinutes * minute - 1;
  presence.here("b");
  assert.equal(presence.unlisted(), 2);
  now += 2;
  assert.equal(presence.unlisted(), 1, "a went quiet");
  presence.left("b");
  assert.equal(presence.unlisted(), 0, "b closed");
});

test("past the limit the longest unheard go first", () => {
  let now = 0;
  const presence = createPresence(() => now, 3);
  for (const tab of ["a", "b", "c"]) {
    presence.here(tab);
    now += 1;
  }
  presence.here("a");
  presence.here("d");
  assert.equal(presence.unlisted(), 3);
  presence.left("b");
  assert.equal(presence.unlisted(), 3, "b had already gone");
});

test("a visitor's country and device are kept for 5 minutes", () => {
  let now = 0;
  const presence = createPresence(() => now);
  presence.seen("v", { country: "DE", device: "phone" });
  // A request without the country header keeps the country.
  presence.seen("v", { country: null, device: "phone" });
  assert.deepEqual(presence.facts("v"), { country: "DE", device: "phone" });
  now += liveLimits.nowMinutes * minute + 1;
  assert.equal(presence.facts("v"), null);
  assert.equal(presence.facts("never"), null);
});

test("the half-hour chart counts unlisted tabs a minute at a time", () => {
  let now = 40 * minute;
  const presence = createPresence(() => now);
  presence.here("a"); // from 40 min
  now += 2 * minute;
  presence.here("b"); // from 42 min
  now += 2 * minute;
  presence.here("a");
  presence.left("b"); // closed at 44 min
  now += minute; // 45 min
  assert.deepEqual(
    presence.unlistedAt([39, 41, 43, 45].map((at) => at * minute)),
    [0, 1, 2, 1],
  );
  // Quiet for more than 5 minutes: gone, and back as a new stay from now.
  now = 50 * minute;
  assert.equal(presence.unlisted(), 0);
  presence.here("a");
  assert.deepEqual(presence.unlistedAt([45 * minute, 50 * minute]), [0, 1]);
  // Kept for the half hour, then forgotten.
  now = (50 + liveLimits.nowMinutes + liveLimits.trendMinutes) * minute + 1;
  assert.deepEqual(presence.unlistedAt([now - minute]), [0]);
});

test("one address block holds at most 20 tabs; past that its oldest go", () => {
  let now = 0;
  const presence = createPresence(() => now);
  presence.here("elsewhere", "198.51.100.0");
  for (let tab = 0; tab < liveLimits.tabsPerBlock + 5; tab += 1) {
    presence.here(`flood-${tab}`, "2001:db8:1:2::");
    now += 1;
  }
  assert.equal(presence.unlisted(), liveLimits.tabsPerBlock + 1);
  // The block's newest stay; its first five went, and the other block kept
  // its tab.
  presence.left("flood-0");
  presence.left("flood-4");
  assert.equal(presence.unlisted(), liveLimits.tabsPerBlock + 1);
  presence.left("elsewhere");
  presence.left(`flood-${liveLimits.tabsPerBlock + 4}`);
  assert.equal(presence.unlisted(), liveLimits.tabsPerBlock - 1);
  // A closed tab gives up its place before an open one.
  presence.here("flood-new", "2001:db8:1:2::");
  assert.equal(presence.unlisted(), liveLimits.tabsPerBlock);
});
