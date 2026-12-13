import assert from "node:assert/strict";
import test from "node:test";
import { createDatabase } from "@repo/db";
import {
  applySampleShowcase,
  removeSampleShowcase,
} from "../../src/modules/demo/sample-showcase.js";

test("applySampleShowcase seeds every module idempotently and removeSampleShowcase cleans up", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const { db, pool } = createDatabase(process.env.TEST_DATABASE_URL as string);
  try {
    await removeSampleShowcase(db);
    const first = await applySampleShowcase(db);
    assert.equal(first.bookingTypes, 3);
    assert.equal(first.bookings, 5);
    assert.equal(first.roadmapItems, 7);
    assert.equal(first.flags, 5);
    assert.equal(first.gifts, 4);
    assert.equal(first.paywalls, 1);
    assert.equal(first.videos, 3);
    assert.equal(first.videoViews, 47);
    assert.equal(first.flows, 2);
    assert.equal(first.flowRuns, 6);

    // Re-running inserts zero duplicate rows.
    const second = await applySampleShowcase(db);
    assert.equal(second.bookingTypes, 0);
    assert.equal(second.bookings, 0);
    assert.equal(second.roadmapItems, 0);
    assert.equal(second.flags, 0);
    assert.equal(second.gifts, 0);
    assert.equal(second.paywalls, 0);
    assert.equal(second.videos, 0);
    assert.equal(second.videoViews, 0);
    assert.equal(second.flows, 0);
    assert.equal(second.flowRuns, 0);

    // Removing cleans everything back to zero.
    const removed = await removeSampleShowcase(db);
    assert.equal(removed.bookingTypes, 3);
    assert.equal(removed.bookings, 5);
    assert.equal(removed.roadmapItems, 7);
    assert.equal(removed.flags, 5);
    assert.equal(removed.gifts, 4);
    assert.equal(removed.paywalls, 1);
    assert.equal(removed.videos, 3);
    assert.equal(removed.flows, 2);
  } finally {
    await removeSampleShowcase(db);
    await pool.end();
  }
});
