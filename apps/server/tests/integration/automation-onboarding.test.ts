/*
 * The Onboarding starter (PRD 145, part C), through the engine: a welcome,
 * getting started on day 1, a branch on day 3 on the site's key action (an
 * event the product records for their account) with a nudge for anyone who
 * hasn't done it, a check-in on day 7, and, only with billing on, a plan
 * reminder on day 10 that markets something, so it goes only to people who
 * agreed to marketing email. The clock is the test's; mail goes to a fake
 * transport.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { and, createDatabase, eq, inArray, schema } from "@repo/db";
import { readEnvironment } from "../../src/config/env.js";
import { flowJobs } from "../../src/modules/automations/flow-engine.js";
import { createAutomationFlows } from "../../src/modules/automations/flows.js";
import { fakeTransport } from "../../src/modules/email/transport.js";
import { recordingEmail, testEmailEnv } from "../fixtures/email.js";

const minute = 60_000;
const day = 24 * 60 * minute;

test("the Onboarding starter welcomes, nudges anyone who hasn't done the key action, and sends its plan reminder only with billing on and consent", {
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
  const mailEnv = { ...env, ...testEmailEnv };
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const suffix = randomUUID().replaceAll("-", "").slice(0, 10);

  let clock = Date.now();
  const now = () => new Date(clock);
  let billing = false;
  const transport = fakeTransport();
  const flows = createAutomationFlows(db, mailEnv, {
    transport: () => transport,
    block: async () => null,
    sendEmail: recordingEmail(mailEnv).send,
    billing: () => billing,
    now,
  });

  const userIds: string[] = [];
  const eventIds: string[] = [];
  const analyticsIds: string[] = [];
  const subscriberIds: string[] = [];
  const reset = async () => {
    if (userIds.length)
      await db
        .delete(schema.automationFlows)
        .where(inArray(schema.automationFlows.createdBy, userIds));
    await db
      .delete(schema.jobRuns)
      .where(inArray(schema.jobRuns.name, Object.values(flowJobs)));
  };
  async function person(handle: string, role = "user") {
    const id = `u_onb_${handle}_${suffix}`;
    const email = `${handle}-onb-${suffix}@example.com`;
    const name = `${handle[0]?.toUpperCase()}${handle.slice(1)} Tester`;
    await db.insert(schema.user).values({
      id,
      name,
      email,
      role,
      emailVerified: true,
      createdAt: now(),
    });
    userIds.push(id);
    return { id, email, name };
  }
  async function signedUp(who: { id: string; email: string; name: string }) {
    const id = `evt_onb_${randomUUID()}`;
    await db.insert(schema.appEvents).values({
      id,
      name: "user.signed_up",
      payload: { user: { ...who, emailVerified: true } },
      occurredAt: new Date(clock + 1000),
    });
    eventIds.push(id);
  }
  async function subscriber(email: string, status: string) {
    const id = `sub_onb_${randomUUID().slice(0, 8)}`;
    await db.insert(schema.subscribers).values({
      id,
      email,
      status,
      source: "test",
      confirmTokenHash: `c_${id}`,
      unsubscribeTokenHash: `u_${id}`,
    });
    subscriberIds.push(id);
  }
  const later = async (ms: number) => {
    clock += ms + minute;
    await flows.tick();
  };
  const subjects = (email: string) =>
    transport
      .sent()
      .filter((message) => message.to === email)
      .map((message) => message.subject);
  async function stepRow(flowId: string, email: string, stepId: string) {
    const [run] = await db
      .select()
      .from(schema.automationFlowRuns)
      .where(
        and(
          eq(schema.automationFlowRuns.flowId, flowId),
          eq(schema.automationFlowRuns.email, email),
        ),
      );
    assert.ok(run, `${email} is in it`);
    const [row] = await db
      .select()
      .from(schema.automationFlowSteps)
      .where(
        and(
          eq(schema.automationFlowSteps.runId, run.id),
          eq(schema.automationFlowSteps.stepId, stepId),
        ),
      );
    assert.ok(row, `${email} reached ${stepId}`);
    return { run, row };
  }

  try {
    await reset();
    const admin = await person("admin", "admin");
    const actor = { id: admin.id, agent: false };
    await flows.tick();

    // It's offered first, and it can start people on any site.
    const list = await flows.list();
    assert.equal(list.starters[0]?.id, "onboarding");
    assert.equal(list.starters[0]?.cantFire, null);

    // With billing off there's no plan reminder.
    const plain = await flows.create(actor, { starter: "onboarding" });
    assert.equal(plain.steps.at(-1)?.id, "check-in");
    assert.equal(plain.starter, "onboarding");

    // With billing on, it ends with one for anyone still on Free.
    billing = true;
    const onboarding = await flows.create(actor, { starter: "onboarding" });
    assert.deepEqual(
      onboarding.steps.slice(-2).map((step) => step.id),
      ["wait-3-days", "on-free"],
    );
    await flows.turn(actor, onboarding.id, { on: true });

    const amy = await person("amy");
    const bo = await person("bo");
    await subscriber(amy.email, "confirmed");
    const cy = await person("cy");
    await signedUp(amy);
    await signedUp(bo);
    await signedUp(cy);
    await later(0);
    assert.deepEqual(subjects(amy.email), ["Welcome, Amy"]);
    assert.deepEqual(subjects(bo.email), ["Welcome, Bo"]);

    await later(day);
    assert.equal(subjects(bo.email).at(-1), "Getting started");

    // Amy does the key action; Bo doesn't. Cy finishes onboarding having said
    // no to analytics, so only the account knows.
    await db
      .update(schema.user)
      .set({ onboardedAt: now() })
      .where(eq(schema.user.id, cy.id));
    const done = `ae_onb_${suffix}`;
    await db.insert(schema.analyticsEvents).values({
      id: done,
      name: "onboarding_completed",
      source: "client",
      userId: amy.id,
      occurredAt: now(),
    });
    analyticsIds.push(done);
    await later(2 * day);
    const amyBranch = await stepRow(onboarding.id, amy.email, "key-action");
    assert.equal(amyBranch.row.path, "yes");
    assert.equal(amyBranch.row.detail, "Yes: They've finished onboarding.");
    assert.equal(
      (await stepRow(onboarding.id, bo.email, "key-action")).row.path,
      "no",
    );
    assert.equal(
      (await stepRow(onboarding.id, cy.email, "key-action")).row.path,
      "yes",
    );
    assert.ok(
      !subjects(cy.email).includes("You're one step from getting going"),
    );
    assert.deepEqual(subjects(amy.email), ["Welcome, Amy", "Getting started"]);
    assert.equal(
      subjects(bo.email).at(-1),
      "You're one step from getting going",
    );

    await later(4 * day);
    assert.equal(subjects(amy.email).at(-1), "How's your first week going?");
    assert.equal(subjects(bo.email).at(-1), "How's your first week going?");

    // Day 10: both are on Free, but only Amy agreed to marketing email.
    await later(3 * day);
    assert.equal(subjects(amy.email).at(-1), "Try Pro free for 14 days");
    assert.equal(subjects(bo.email).length, 4);
    const boPlans = await stepRow(onboarding.id, bo.email, "plans");
    assert.equal(boPlans.row.outcome, "skipped");
    assert.match(
      boPlans.row.detail ?? "",
      /markets something, and they haven't agreed to marketing email/,
    );
    assert.equal(boPlans.run.status, "done");
    assert.equal(
      (await stepRow(onboarding.id, amy.email, "plans")).row.outcome,
      "sent",
    );
    // The reminder carries one-click unsubscribe like every automation email.
    const reminder = transport
      .sent()
      .find(
        (message) =>
          message.to === amy.email && /Try Pro/.test(message.subject),
      );
    assert.ok(reminder?.headers?.["List-Unsubscribe-Post"]);

    await flows.turn(actor, onboarding.id, { on: false, people: "leave" });
  } finally {
    await reset();
    if (subscriberIds.length)
      await db
        .delete(schema.subscribers)
        .where(inArray(schema.subscribers.id, subscriberIds));
    if (eventIds.length)
      await db
        .delete(schema.appEvents)
        .where(inArray(schema.appEvents.id, eventIds));
    if (analyticsIds.length)
      await db
        .delete(schema.analyticsEvents)
        .where(inArray(schema.analyticsEvents.id, analyticsIds));
    if (userIds.length)
      await db.delete(schema.user).where(inArray(schema.user.id, userIds));
    await pool.end();
  }
});
