import assert from "node:assert/strict";
import test from "node:test";
import { experimentCreateSchema } from "@repo/contracts";
import { createDatabase, eq, inArray, schema } from "@repo/db";
import { readEnvironment } from "../../src/config/env.js";
import { createExperiments } from "../../src/modules/experiments/service.js";

// Scheduled starts and stops (PRD 43): drafts start on time, running tests
// pause at their stop, and a start that can't happen shows as late.
test("experiments start and stop on schedule", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const hour = 60 * 60_000;
  const t0 = new Date("2030-03-04T09:00:00Z").getTime();
  let clock = t0;
  const experiments = createExperiments(db, { now: () => new Date(clock) });
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
  const pageId = `page-${suffix}`;
  const userId = `user-${suffix}`;
  const ids: string[] = [];
  const at = (ms: number) => new Date(t0 + ms).toISOString();
  const input = (name: string, schedule: object) =>
    experimentCreateSchema.parse({
      name,
      kind: "page",
      pageId,
      goal: { type: "events", match: "any", events: [{ name: "subscribed" }] },
      ...schedule,
    });
  const status = (code: number) => (error: unknown) =>
    (error as { status?: number }).status === code;
  const flagsOf = async (id: string) =>
    (await experiments.dashboard()).experiments.find((test) => test.id === id)
      ?.flags;

  try {
    await db.insert(schema.user).values({
      id: userId,
      name: "Ada",
      email: `ada-${suffix}@example.test`,
      role: "admin",
    });
    await db.insert(schema.pages).values({
      id: pageId,
      slug: `schedule-${suffix}`,
      title: "Schedule",
      content: {},
      published: { title: "Schedule", description: "", content: {} },
      publishedAt: new Date(t0 - hour),
    });

    // The schedule must be ahead of the clock, the stop after the start.
    await assert.rejects(
      experiments.create(userId, input("Past", { startsAt: at(-hour) })),
      status(400),
    );
    await assert.rejects(
      experiments.create(
        userId,
        input("Backwards", { startsAt: at(2 * hour), endsAt: at(hour) }),
      ),
      status(400),
    );
    const launch = await experiments.create(
      userId,
      input("Launch", { startsAt: at(hour), endsAt: at(3 * hour) }),
    );
    ids.push(launch.id);
    assert.equal(launch.startsAt, at(hour));
    assert.equal(launch.endsAt, at(3 * hour));
    // A second page test on the same page can't start while Launch runs.
    const blocked = await experiments.create(
      userId,
      input("Blocked", { startsAt: at(2 * hour) }),
    );
    ids.push(blocked.id);

    // Nothing is due yet; a scheduled draft isn't idle.
    assert.deepEqual(await experiments.runSchedule(), {
      started: 0,
      stopped: 0,
      stoppedTests: [],
      waiting: 0,
    });
    clock = t0 + 40 * 24 * hour;
    assert.deepEqual(await flagsOf(blocked.id), ["late"]);
    clock = t0;

    // On time, Launch starts by itself.
    clock = t0 + hour + 60_000;
    assert.deepEqual(await experiments.runSchedule(), {
      started: 1,
      stopped: 0,
      stoppedTests: [],
      waiting: 0,
    });
    assert.equal((await experiments.get(launch.id)).status, "running");
    // Started: its start is fixed; the stop can still move, ahead only.
    await assert.rejects(
      experiments.update(launch.id, { startsAt: at(5 * hour) }),
      status(409),
    );
    await assert.rejects(
      experiments.update(launch.id, { endsAt: at(0) }),
      status(400),
    );

    // Blocked's start comes, but the page is taken: it waits, then shows late.
    clock = t0 + 2 * hour + 60_000;
    assert.deepEqual(await experiments.runSchedule(), {
      started: 0,
      stopped: 0,
      stoppedTests: [],
      waiting: 1,
    });
    assert.deepEqual(await flagsOf(blocked.id), []);
    clock = t0 + 2 * hour + 20 * 60_000;
    assert.deepEqual(await flagsOf(blocked.id), ["late"]);

    // At its stop Launch pauses, flagged for a decision.
    clock = t0 + 3 * hour + 60_000;
    const stopped = await experiments.runSchedule();
    assert.equal(stopped.stopped, 1);
    assert.equal((await experiments.get(launch.id)).status, "paused");
    assert.ok((await flagsOf(launch.id))?.includes("ended"));

    // Resuming past the stop runs on with no stop.
    const resumed = await experiments.act(launch.id, { action: "resume" });
    assert.equal(resumed.status, "running");
    assert.equal(resumed.endsAt, null);
    clock = t0 + 4 * hour;
    assert.equal((await experiments.runSchedule()).stopped, 0);
    // Paused by hand before a new stop: when the stop passes, it isn't
    // "stopped on schedule".
    await experiments.update(launch.id, { endsAt: at(5 * hour) });
    await experiments.act(launch.id, { action: "pause" });
    clock = t0 + 6 * hour;
    assert.equal((await experiments.runSchedule()).stopped, 0);
    assert.ok(!(await flagsOf(launch.id))?.includes("ended"));
    // Clearing a draft's start makes it a plain draft again.
    const cleared = await experiments.update(blocked.id, { startsAt: null });
    assert.equal(cleared.startsAt, null);
  } finally {
    if (ids.length)
      await db
        .delete(schema.experiments)
        .where(inArray(schema.experiments.id, ids));
    await db.delete(schema.pages).where(eq(schema.pages.id, pageId));
    await db.delete(schema.user).where(eq(schema.user.id, userId));
    await pool.end();
  }
});
