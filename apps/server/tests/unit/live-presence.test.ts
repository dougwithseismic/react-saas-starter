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
