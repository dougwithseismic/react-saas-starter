import assert from "node:assert/strict";
import test from "node:test";
import type { EventExperimentGoal } from "@repo/contracts";
import { and, createDatabase, eq, inArray, schema } from "@repo/db";
import { readEnvironment } from "../../src/config/env.js";
import {
  createEventStore,
  type StoredEvent,
} from "../../src/modules/analytics/store.js";
import { createExperiments } from "../../src/modules/experiments/service.js";

// Event goals (PRD 32): a stored event converts the assignments whose goal
// it completes, once, and only for events at or after assignment.
test("experiments with an events goal convert from stored events", {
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
  const store = createEventStore(db);
  const experiments = createExperiments(db);
  store.onRecorded(experiments.recordEvent);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
  const pageId = `page-${suffix}`;
  const userId = `user-${suffix}`;
  const ids: string[] = [];
  const visitorIds: string[] = [];
  const minute = 60_000;
  const start = new Date(Date.now() - 60 * minute);

  async function running(name: string, goal: EventExperimentGoal) {
    const id = `exp-${name}-${suffix}`;
    ids.push(id);
    await db.insert(schema.experiments).values({
      id,
      name,
      // Blocks: a page has one live page test at a time.
      kind: "block",
      status: "running",
      allocation: "split",
      goal,
      pageId,
      startedAt: start,
    });
    await db.insert(schema.experimentVariants).values(
      ["a", "b"].map((key, position) => ({
        id: `${id}-${key}`,
        experimentId: id,
        key,
        name: key,
        weight: 50,
        position,
      })),
    );
    return id;
  }
  async function assign(experimentId: string, visitor: string, at: Date) {
    visitorIds.push(visitor);
    await db.insert(schema.experimentAssignments).values({
      id: crypto.randomUUID(),
      experimentId,
      variantId: `${experimentId}-b`,
      visitorId: visitor,
      assignedAt: at,
    });
  }
  const event = (
    name: string,
    at: Date,
    who: { visitorId?: string; userId?: string },
    extra: Partial<StoredEvent> = {},
  ): StoredEvent => ({
    name,
    source: who.visitorId ? "client" : "server",
    visitorId: who.visitorId ?? null,
    userId: who.userId ?? null,
    sessionId: null,
    path: null,
    referrer: null,
    properties: {},
    occurredAt: at,
    ...extra,
  });
  async function converted(experimentId: string, visitor: string) {
    const [row] = await db
      .select({ convertedAt: schema.experimentAssignments.convertedAt })
      .from(schema.experimentAssignments)
      .where(
        and(
          eq(schema.experimentAssignments.experimentId, experimentId),
          eq(schema.experimentAssignments.visitorId, visitor),
        ),
      );
    return Boolean(row?.convertedAt);
  }
  const at = (minutes: number) => new Date(start.getTime() + minutes * minute);

  try {
    await db.insert(schema.user).values({
      id: userId,
      name: "Events goal",
      email: `events-goal-${suffix}@example.com`,
      emailVerified: true,
    });
    await db.insert(schema.pages).values({
      id: pageId,
      slug: `events-goal-${suffix}`,
      title: "Events goal",
      content: {},
      published: { title: "Events goal", description: "", content: {} },
      publishedAt: start,
    });

    // Tests are made before any event: the service caches running tests.
    const funnel = await running("funnel", {
      type: "events",
      match: "all",
      events: [
        { name: "page_viewed", filter: { op: "equals", value: "/pricing" } },
        { name: "account.created" },
      ],
    });
    const linked = await running("linked", {
      type: "events",
      match: "any",
      events: [{ name: "billing.subscribed" }],
    });
    // any: a click on the pricing link converts; another link doesn't.
    const clicks = await running("clicks", {
      type: "events",
      match: "any",
      events: [
        {
          name: "link_clicked",
          filter: { op: "starts_with", value: "/pricing" },
        },
      ],
    });
    const clicker = `v-click-${suffix}`;
    const other = `v-other-${suffix}`;
    await assign(clicks, clicker, at(1));
    await assign(clicks, other, at(1));
    await store.record([
      event(
        "link_clicked",
        at(2),
        { visitorId: other },
        {
          properties: { href: "/about" },
        },
      ),
      event(
        "link_clicked",
        at(2),
        { visitorId: clicker },
        {
          properties: { href: "/pricing/team" },
        },
      ),
    ]);
    assert.equal(await converted(clicks, clicker), true);
    assert.equal(await converted(clicks, other), false);

    // An event before assignment doesn't count.
    const early = `v-early-${suffix}`;
    await assign(clicks, early, at(10));
    await store.record([
      event(
        "link_clicked",
        at(5),
        { visitorId: early },
        {
          properties: { href: "/pricing" },
        },
      ),
    ]);
    assert.equal(await converted(clicks, early), false);

    // all: viewing /pricing and then signing up (a server event, joined
    // through the visitor's signed-in browser events).
    const buyer = `v-buyer-${suffix}`;
    await assign(funnel, buyer, at(1));
    await store.record([
      event("page_viewed", at(2), { visitorId: buyer }, { path: "/pricing" }),
    ]);
    assert.equal(await converted(funnel, buyer), false, "one step of two");
    await store.record([
      event("page_engaged", at(3), { visitorId: buyer, userId }),
      event("account.created", at(3), { userId }),
    ]);
    assert.equal(await converted(funnel, buyer), true, "both steps");

    // A draft or completed test never converts.
    const done = await running("done", {
      type: "events",
      match: "any",
      events: [{ name: "page_viewed" }],
    });
    await db
      .update(schema.experiments)
      .set({ status: "completed" })
      .where(eq(schema.experiments.id, done));
    const late = `v-late-${suffix}`;
    await assign(done, late, at(1));
    // The service caches running tests for a few seconds; a fresh one sees
    // the change at once, as act() would clear it.
    const fresh = createExperiments(db);
    assert.equal(
      await fresh.recordEvent(
        event("page_viewed", at(2), { visitorId: late }, { path: "/" }),
      ),
      0,
    );

    // An account linked after its events still converts (sign-up lands
    // account.created before the visitor is linked).
    const payer = `v-payer-${suffix}`;
    await assign(linked, payer, at(1));
    await fresh.recordEvent(event("billing.subscribed", at(4), { userId }));
    await db.insert(schema.analyticsEvents).values({
      id: crypto.randomUUID(),
      ...event("billing.subscribed", at(4), { userId }),
    });
    assert.equal(await converted(linked, payer), false, "not linked yet");
    await fresh.linkVisitor(userId, payer);
    assert.equal(await converted(linked, payer), true, "linked");
  } finally {
    await store.flush();
    if (ids.length)
      await db
        .delete(schema.experiments)
        .where(inArray(schema.experiments.id, ids));
    await db
      .delete(schema.analyticsEvents)
      .where(inArray(schema.analyticsEvents.visitorId, visitorIds));
    await db
      .delete(schema.analyticsEvents)
      .where(eq(schema.analyticsEvents.userId, userId));
    await db.delete(schema.pages).where(eq(schema.pages.id, pageId));
    await db.delete(schema.user).where(eq(schema.user.id, userId));
    await pool.end();
  }
});
