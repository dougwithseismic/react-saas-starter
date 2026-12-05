/*
 * Automations that branch (PRD 123, part B), through the engine: an
 * if/otherwise step takes each person down one path once, even when the run
 * is picked up again; opens come from the email's pixel; a change of plan
 * and a failed payment start people, and "payment overdue" reads billing's
 * subscription status (the test writes it, as Stripe's webhook would);
 * saved segments narrow automations and newsletter sends alike; and saving
 * an automation that's on keeps everyone's due times unless their step
 * changed, and a step moved into a branch, between its paths or changed
 * between a branch and a plain step sends its people back to the branch
 * that now decides (or on past it). The clock is the test's; mail goes to
 * fake transports.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { everyoneSegment, type FlowInput } from "@repo/contracts";
import { and, createDatabase, eq, inArray, schema } from "@repo/db";
import { readEnvironment } from "../../src/config/env.js";
import { flowJobs } from "../../src/modules/automations/flow-engine.js";
import { flowOpenToken } from "../../src/modules/automations/flow-mail.js";
import { createAutomationFlows } from "../../src/modules/automations/flows.js";
import { createPeopleSegments } from "../../src/modules/automations/segments.js";
import { fakeTransport } from "../../src/modules/email/transport.js";
import { recipientsOf } from "../../src/modules/newsletter/recipients.js";
import { recordingEmail, testEmailEnv } from "../fixtures/email.js";

const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;

test("automations branch once per person, start on a change of plan or a failed payment, and check saved segments", {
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
  const later = (ms: number) => {
    clock += ms;
  };
  const transport = fakeTransport();
  const account = recordingEmail(mailEnv);
  const flows = createAutomationFlows(db, mailEnv, {
    transport: () => transport,
    block: async () => null,
    sendEmail: account.send,
    now,
  });
  const segments = createPeopleSegments(db, {
    options: () => flows.options(),
    now,
  });

  const userIds: string[] = [];
  const emails: string[] = [];
  const orgIds: string[] = [];
  const eventIds: string[] = [];
  const orderIds: string[] = [];
  const subscriberIds: string[] = [];
  // This file's own rows only: the database may be shared.
  const reset = async () => {
    if (userIds.length) {
      await db
        .delete(schema.automationFlows)
        .where(inArray(schema.automationFlows.createdBy, userIds));
      await db
        .delete(schema.peopleSegments)
        .where(inArray(schema.peopleSegments.createdBy, userIds));
    }
    if (emails.length)
      await db
        .delete(schema.automationTags)
        .where(inArray(schema.automationTags.email, emails));
    await db
      .delete(schema.jobRuns)
      .where(inArray(schema.jobRuns.name, Object.values(flowJobs)));
  };

  async function person(handle: string, role = "user") {
    const id = `u_branch_${handle}_${suffix}`;
    const email = `${handle}-${suffix}@example.com`;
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
    emails.push(email);
    return { id, email, name };
  }
  async function organization(ownerId: string) {
    const id = `org_branch_${randomUUID().slice(0, 8)}`;
    await db
      .insert(schema.organization)
      .values({ id, name: "Branch test", slug: id });
    await db.insert(schema.member).values({
      id: `mem_${id}`,
      organizationId: id,
      userId: ownerId,
      role: "owner",
    });
    orgIds.push(id);
    return id;
  }
  /** Billing's record of a subscription, as Stripe's webhook leaves it. */
  async function subscription(organizationId: string, status: string) {
    await db.insert(schema.subscriptions).values({
      id: `sub_branch_${randomUUID().slice(0, 8)}`,
      organizationId,
      stripeCustomerId: `cus_branch_${suffix}`,
      plan: "pro",
      status,
      stripeEventAt: now(),
    });
  }
  async function happened(name: string, payload: unknown, offset = 1000) {
    const id = `evt_branch_${randomUUID()}`;
    await db.insert(schema.appEvents).values({
      id,
      name,
      payload,
      occurredAt: new Date(clock + offset),
    });
    eventIds.push(id);
  }
  const signedUp = (who: { id: string; email: string; name: string }) =>
    happened("user.signed_up", { user: { ...who, emailVerified: true } });
  const tick = async () => {
    later(minute);
    return flows.tick();
  };
  const runsOf = (flowId: string, email?: string) =>
    db
      .select()
      .from(schema.automationFlowRuns)
      .where(
        and(
          eq(schema.automationFlowRuns.flowId, flowId),
          email ? eq(schema.automationFlowRuns.email, email) : undefined,
        ),
      );
  async function one<T>(rows: Promise<T[]>) {
    const found = await rows;
    assert.equal(found.length, 1, JSON.stringify(found));
    return found[0] as T;
  }
  const stepRow = async (runId: string, stepId: string) =>
    one(
      db
        .select()
        .from(schema.automationFlowSteps)
        .where(
          and(
            eq(schema.automationFlowSteps.runId, runId),
            eq(schema.automationFlowSteps.stepId, stepId),
          ),
        ),
    );
  const tagsOf = async (email: string) =>
    (
      await db
        .select({ tag: schema.automationTags.tag })
        .from(schema.automationTags)
        .where(eq(schema.automationTags.email, email.toLowerCase()))
    )
      .map((row) => row.tag)
      .sort();
  const tag = (email: string, name: string) =>
    db
      .insert(schema.automationTags)
      .values({ email: email.toLowerCase(), tag: name });
  const sentTo = (email: string) =>
    transport.sent().filter((message) => message.to === email);
  const email = (id: string, subject: string) => ({
    id,
    type: "email" as const,
    subject,
    preheader: "",
    body: "Hi {{first_name}}",
  });
  const add = (id: string, name: string) => ({
    id,
    type: "tag" as const,
    action: "add" as const,
    tag: name,
  });
  const automation = (
    name: string,
    fields: Partial<FlowInput> & Pick<FlowInput, "steps">,
  ): FlowInput => ({
    name,
    description: "",
    trigger: { type: "signed_up" },
    conditions: [],
    repeat: false,
    ...fields,
  });

  try {
    await reset();
    const admin = await person("admin", "admin");
    const actor = { id: admin.id, agent: false };
    await flows.tick();

    /* A branch on a tag: one path each, then the step after ------------- */

    const sorted = await flows.create(
      actor,
      automation("Sort by tag", {
        steps: [
          email("hello", "Hello"),
          {
            id: "vip",
            type: "branch",
            condition: { type: "has_tag", tag: "vip" },
            yes: [add("yes-tag", "went-yes")],
            no: [add("no-tag", "went-no"), email("no-mail", "Otherwise")],
          },
          add("after", "after"),
        ],
      }),
    );
    await flows.turn(actor, sorted.id, { on: true });
    const ada = await person("ada");
    const ben = await person("ben");
    await tag(ada.email, "vip");
    await signedUp(ada);
    await signedUp(ben);
    await tick();
    assert.deepEqual(await tagsOf(ada.email), ["after", "vip", "went-yes"]);
    assert.deepEqual(await tagsOf(ben.email), ["after", "went-no"]);
    assert.deepEqual(
      sentTo(ben.email).map((message) => message.subject),
      ["Hello", "Otherwise"],
    );
    assert.deepEqual(
      sentTo(ada.email).map((message) => message.subject),
      ["Hello"],
    );
    const adaRun = await one(runsOf(sorted.id, ada.email));
    assert.equal(adaRun.status, "done");
    const adaBranch = await stepRow(adaRun.id, "vip");
    assert.equal(adaBranch.path, "yes");
    assert.equal(adaBranch.outcome, "done");
    assert.equal(adaBranch.detail, "Yes: They have the tag vip.");
    const benRun = await one(runsOf(sorted.id, ben.email));
    assert.equal((await stepRow(benRun.id, "vip")).path, "no");

    // Picked up on the branch again (a server stopped before moving her
    // on): the path she took stands, though the tag has gone since.
    await db
      .delete(schema.automationTags)
      .where(eq(schema.automationTags.email, ada.email.toLowerCase()));
    await db
      .update(schema.automationFlowRuns)
      .set({ status: "active", stepId: "vip", dueAt: now(), finishedAt: null })
      .where(eq(schema.automationFlowRuns.id, adaRun.id));
    await tick();
    assert.equal((await one(runsOf(sorted.id, ada.email))).status, "done");
    assert.deepEqual(await tagsOf(ada.email), []);
    assert.equal(sentTo(ada.email).length, 1, "not down the other path");

    const detail = await flows.detail(sorted.id);
    const statOf = (stepId: string) =>
      detail.stats.find((stat) => stat.stepId === stepId);
    assert.deepEqual(
      { yes: statOf("vip")?.yes, no: statOf("vip")?.no },
      { yes: 1, no: 1 },
    );
    assert.equal(statOf("no-mail")?.sent, 1);
    await flows.turn(actor, sorted.id, { on: false, people: "leave" });

    /* Opened: the pixel's first load, a hint ---------------------------- */

    const nudge = await flows.create(
      actor,
      automation("Nudge if unopened", {
        steps: [
          email("note", "A note"),
          { id: "wait", type: "wait", amount: 1, unit: "days" },
          {
            id: "seen",
            type: "branch",
            condition: { type: "opened", stepId: "note" },
            yes: [add("read-it", "read-it")],
            no: [email("again", "In case you missed it")],
          },
        ],
      }),
    );
    await flows.turn(actor, nudge.id, { on: true });
    const cy = await person("cy");
    const dee = await person("dee");
    await signedUp(cy);
    await signedUp(dee);
    await tick();
    const [note] = sentTo(cy.email);
    assert.ok(note);
    const pixel = /\/api\/automations\/open\/([A-Za-z0-9_.-]+)\.gif/.exec(
      note.html,
    );
    assert.ok(pixel, "the email carries its open pixel");
    const cyRun = await one(runsOf(nudge.id, cy.email));
    const noteRow = await stepRow(cyRun.id, "note");
    assert.equal(pixel[1], flowOpenToken(env.BETTER_AUTH_SECRET, noteRow.id));
    // A scanner's load, as it's delivered or by its user agent, isn't an open.
    assert.equal(await flows.open(`${pixel[1]}.gif`), false);
    later(minute);
    assert.equal(
      await flows.open(`${pixel[1]}.gif`, { agent: "Barracuda scanner" }),
      false,
    );
    assert.equal((await stepRow(cyRun.id, "note")).openedAt, null);
    assert.equal(await flows.open(`${pixel[1]}.gif`, { agent: "Mail" }), true);
    const firstOpen = (await stepRow(cyRun.id, "note")).openedAt;
    assert.ok(firstOpen);
    later(hour);
    assert.equal(await flows.open(pixel[1] ?? ""), false, "opened before");
    assert.equal(
      (await stepRow(cyRun.id, "note")).openedAt?.getTime(),
      firstOpen.getTime(),
      "the first open is kept",
    );
    assert.equal(await flows.open("not-a-token.at-all"), false);
    assert.equal(await flows.open(`${noteRow.id}.forged`), false);
    later(day);
    await tick();
    assert.deepEqual(await tagsOf(cy.email), ["read-it"]);
    assert.equal(sentTo(cy.email).length, 1);
    assert.deepEqual(
      sentTo(dee.email).map((message) => message.subject),
      ["A note", "In case you missed it"],
    );
    const nudgeStats = (await flows.detail(nudge.id)).stats;
    assert.equal(nudgeStats.find((stat) => stat.stepId === "note")?.opened, 1);
    await flows.turn(actor, nudge.id, { on: false, people: "leave" });

    /* A change of plan ------------------------------------------------- */

    const upgraded = await flows.create(
      actor,
      automation("Pro to Team", {
        trigger: { type: "plan_changed", from: "pro", to: "team" },
        steps: [email("team", "Welcome to Team")],
        repeat: true,
      }),
    );
    const anyChange = await flows.create(
      actor,
      automation("Any change", {
        trigger: { type: "plan_changed", from: null, to: null },
        steps: [add("changed", "changed-plan")],
        repeat: true,
      }),
    );
    for (const flow of [upgraded, anyChange])
      await flows.turn(actor, flow.id, { on: true });
    const eve = await person("eve");
    const eveOrg = await organization(eve.id);
    await happened("subscription.started", {
      organization: { id: eveOrg },
      from: { plan: "free", seats: null },
      to: { plan: "pro", seats: null },
    });
    await tick();
    assert.equal((await runsOf(upgraded.id, eve.email)).length, 0);
    assert.equal((await runsOf(anyChange.id, eve.email)).length, 1);
    await happened("subscription.changed", {
      organization: { id: eveOrg },
      from: { plan: "pro", seats: null },
      to: { plan: "team", seats: null },
    });
    await tick();
    assert.deepEqual(
      sentTo(eve.email).map((message) => message.subject),
      ["Welcome to Team"],
    );
    assert.equal((await runsOf(anyChange.id, eve.email)).length, 2);
    for (const flow of [upgraded, anyChange])
      await flows.turn(actor, flow.id, { on: false, people: "leave" });

    /* A failed payment, and whether it's still overdue ------------------ */

    const recover = await flows.create(actor, { starter: "failed-payment" });
    await flows.turn(actor, recover.id, { on: true });
    const fay = await person("fay");
    const fayOrg = await organization(fay.id);
    await subscription(fayOrg, "past_due");
    const gus = await person("gus");
    const gusOrg = await organization(gus.id);
    await subscription(gusOrg, "past_due");
    const failed = (organizationId: string, offset = 1000) =>
      happened(
        "payment.failed",
        {
          organization: { id: organizationId },
          invoice: {
            id: `in_${randomUUID()}`,
            amountDue: 1200,
            currency: "usd",
          },
        },
        offset,
      );
    await failed(fayOrg);
    await failed(gusOrg);
    // Stripe's retry fails again while she's in it: she's in it once.
    await failed(fayOrg, 2000);
    await tick();
    assert.equal((await runsOf(recover.id, fay.email)).length, 1);
    assert.deepEqual(
      sentTo(fay.email).map((message) => message.subject),
      ["Your payment didn't go through"],
    );
    // Gus pays meanwhile: billing's webhook marks him active again.
    await db
      .update(schema.subscriptions)
      .set({ status: "active" })
      .where(eq(schema.subscriptions.organizationId, gusOrg));
    const notesBefore = account.sent.length;
    later(3 * day);
    await tick();
    assert.deepEqual(
      sentTo(fay.email).map((message) => message.subject),
      ["Your payment didn't go through", "Your plan needs a new card"],
    );
    assert.ok(
      account.sent
        .slice(notesBefore)
        .some((message) => message.email === admin.email),
      "the admins heard Fay's payment is still overdue",
    );
    const fayRun = await one(runsOf(recover.id, fay.email));
    assert.equal(fayRun.status, "done");
    assert.equal(
      (await stepRow(fayRun.id, "still-overdue")).detail,
      "Yes: Their payment is overdue.",
    );
    assert.equal(sentTo(gus.email).length, 1);
    const gusRun = await one(runsOf(recover.id, gus.email));
    assert.equal(gusRun.status, "done");
    assert.equal((await stepRow(gusRun.id, "still-overdue")).path, "no");
    await flows.turn(actor, recover.id, { on: false, people: "leave" });

    // With no organisation on the trigger, it's the ones they own: a member
    // who isn't an owner can't change the card.
    const overdue = await flows.create(
      actor,
      automation("Overdue on sign-up", {
        steps: [
          {
            id: "owes",
            type: "branch",
            condition: { type: "payment_overdue" },
            yes: [add("owes-yes", "owes")],
            no: [add("owes-no", "owes-nothing")],
          },
        ],
      }),
    );
    await flows.turn(actor, overdue.id, { on: true });
    const olga = await person("olga");
    const pat = await person("pat");
    const olgaOrg = await organization(olga.id);
    await subscription(olgaOrg, "past_due");
    await db.insert(schema.member).values({
      id: `mem_${olgaOrg}_pat`,
      organizationId: olgaOrg,
      userId: pat.id,
      role: "member",
    });
    await signedUp(olga);
    await signedUp(pat);
    await tick();
    assert.deepEqual(await tagsOf(olga.email), ["owes"]);
    assert.deepEqual(await tagsOf(pat.email), ["owes-nothing"]);
    await flows.turn(actor, overdue.id, { on: false, people: "leave" });

    /* Saved segments: automations and newsletter sends ------------------ */

    const buyers = await segments.create(admin.id, {
      name: "Bought this month",
      description: "",
      rules: {
        match: "all",
        conditions: [
          { type: "bought", product: null, days: 30 },
          { type: "lacks_tag", tag: "staff" },
        ],
      },
    });
    assert.equal(buyers.updatedBy, "Admin Tester");
    const hal = await person("hal");
    const ivy = await person("ivy");
    const jon = await person("jon");
    const paid = async (address: string, ago: number) => {
      const id = `ord_branch_${randomUUID().slice(0, 8)}`;
      await db.insert(schema.storeOrders).values({
        id,
        status: "paid",
        currency: "usd",
        subtotal: 1000,
        total: 1000,
        email: address.toUpperCase(),
        paidAt: new Date(clock - ago),
      });
      orderIds.push(id);
    };
    await paid(hal.email, 2 * day);
    await paid(ivy.email, 60 * day);
    await paid(jon.email, day);
    await tag(jon.email, "staff");

    const forBuyers = await flows.create(
      actor,
      automation("Buyers only", {
        conditions: [{ type: "in_segment", segmentId: buyers.id }],
        steps: [email("thanks", "Thanks for buying")],
      }),
    );
    await flows.turn(actor, forBuyers.id, { on: true });
    for (const who of [hal, ivy, jon]) await signedUp(who);
    await tick();
    assert.equal(sentTo(hal.email).length, 1);
    assert.equal(sentTo(ivy.email).length, 0, "bought too long ago");
    assert.equal(sentTo(jon.email).length, 0, "staff");
    assert.equal((await runsOf(forBuyers.id)).length, 1);

    // Its count, among accounts and among subscribers.
    const subscriber = async (address: string) => {
      const id = `sub_${randomUUID()}`;
      await db.insert(schema.subscribers).values({
        id,
        email: address,
        status: "confirmed",
        source: "test",
        confirmTokenHash: `c_${id}`,
        unsubscribeTokenHash: `u_${id}`,
      });
      subscriberIds.push(id);
    };
    await subscriber(hal.email);
    await subscriber(ivy.email);
    const counted = await segments.count(buyers.rules);
    assert.ok(counted.accountsMatching >= 1);
    assert.ok(counted.subscribersMatching >= 1);
    assert.ok(counted.subscribers >= 2);

    // A send to the segment goes to Hal, not Ivy; once deleted, to nobody.
    const narrowed = await recipientsOf(
      db,
      {
        ...everyoneSegment,
        segmentId: buyers.id,
      },
      null,
    );
    const to = narrowed.recipients.map((recipient) => recipient.email);
    assert.ok(to.includes(hal.email));
    assert.ok(!to.includes(ivy.email));
    const all = await recipientsOf(db, everyoneSegment, null);
    assert.ok(
      all.recipients.some((recipient) => recipient.email === ivy.email),
    );

    // In use, it can't be deleted; a save from an older copy is refused.
    await assert.rejects(segments.remove(buyers.id), /in use.*Buyers only/);
    await assert.rejects(
      segments.update(admin.id, buyers.id, {
        name: "Renamed",
        description: "",
        rules: buyers.rules,
        baseUpdatedAt: new Date(0).toISOString(),
      }),
      /Someone saved this segment/,
    );
    await flows.turn(actor, forBuyers.id, { on: false, people: "leave" });
    await flows.remove(forBuyers.id);
    // A published post's send that hasn't started yet reads the segment
    // when it starts, so it's still in use.
    const postId = `p_branch_${suffix}`;
    await db.insert(schema.newsletterPosts).values({
      id: postId,
      slug: `to-buyers-${suffix}`,
      title: "To buyers",
      status: "published",
    });
    await db.insert(schema.newsletterSends).values({
      id: `s_branch_${suffix}`,
      postId,
      segment: { ...everyoneSegment, segmentId: buyers.id },
      content: {},
    });
    await assert.rejects(segments.remove(buyers.id), /in use.*To buyers/);
    const sendOf = eq(schema.newsletterSends.postId, postId);
    // Paused before it started (blocked sending, or an admin), it reads
    // the segment when it does start.
    await db
      .update(schema.newsletterSends)
      .set({ status: "paused" })
      .where(sendOf);
    await assert.rejects(segments.remove(buyers.id), /in use.*To buyers/);
    // Once started, it has its recipients.
    await db
      .update(schema.newsletterSends)
      .set({ startedAt: now() })
      .where(sendOf);
    await segments.remove(buyers.id);
    const gone = await recipientsOf(
      db,
      {
        ...everyoneSegment,
        segmentId: buyers.id,
      },
      null,
    );
    assert.equal(gone.recipients.length, 0);

    // An automation can't name a segment that doesn't exist.
    await assert.rejects(
      flows.create(
        actor,
        automation("Nowhere", {
          conditions: [{ type: "in_segment", segmentId: "missing" }],
          steps: [email("x", "X")],
        }),
      ),
      /segment that doesn't exist/,
    );

    /* Saving one that's on keeps due times ------------------------------ */

    const paced: FlowInput = automation("Paced", {
      steps: [
        { id: "first-wait", type: "wait", amount: 2, unit: "days" },
        email("middle", "Middle"),
        { id: "second-wait", type: "wait", amount: 2, unit: "days" },
        email("last", "Last"),
      ],
    });
    const pacedFlow = await flows.create(actor, paced);
    await flows.turn(actor, pacedFlow.id, { on: true });
    const kim = await person("kim");
    await signedUp(kim);
    await tick();
    const reached = await one(runsOf(pacedFlow.id, kim.email));
    assert.equal(reached.stepId, "first-wait");
    const reachedAt = reached.stepStartedAt?.getTime() ?? 0;
    assert.equal(reached.dueAt?.getTime(), reachedAt + 2 * day);
    later(hour);
    // A server is working on her run when the flow is saved.
    const heldAt = new Date(clock);
    await db
      .update(schema.automationFlowRuns)
      .set({ claimedAt: heldAt, claimId: "a-busy-server" })
      .where(eq(schema.automationFlowRuns.id, reached.id));
    // A save that changes another step leaves her due time alone.
    await flows.update(actor, pacedFlow.id, {
      ...paced,
      steps: paced.steps.map((step) =>
        step.id === "middle" ? { ...step, subject: "Middle, again" } : step,
      ),
    });
    const saved = await one(runsOf(pacedFlow.id, kim.email));
    assert.equal(saved.dueAt?.getTime(), reachedAt + 2 * day);
    // That server read the old steps, so its claim no longer holds; the
    // lease keeps running, and the run is picked up again after it.
    assert.notEqual(saved.claimId, "a-busy-server");
    assert.ok(saved.claimId);
    assert.equal(saved.claimedAt?.getTime(), heldAt.getTime());
    await db
      .update(schema.automationFlowRuns)
      .set({ claimedAt: null, claimId: null })
      .where(eq(schema.automationFlowRuns.id, reached.id));
    // A shorter wait is looked at now, and counts from when she reached it.
    const shorter = paced.steps.map((step) =>
      step.id === "first-wait" ? { ...step, amount: 1 } : step,
    );
    await flows.update(actor, pacedFlow.id, { ...paced, steps: shorter });
    assert.equal(
      (await one(runsOf(pacedFlow.id, kim.email))).dueAt?.getTime(),
      clock,
    );
    await tick();
    const reparked = await one(runsOf(pacedFlow.id, kim.email));
    assert.equal(reparked.stepId, "first-wait");
    assert.equal(reparked.dueAt?.getTime(), reachedAt + day);
    // Her step removed: on to the next one that stayed, due now.
    await flows.update(actor, pacedFlow.id, {
      ...paced,
      steps: shorter.filter((step) => step.id !== "first-wait"),
    });
    const moved = await one(runsOf(pacedFlow.id, kim.email));
    assert.equal(moved.stepId, "middle");
    assert.equal(moved.dueAt?.getTime(), clock);
    // While it's on, a save that couldn't be turned on is refused.
    await assert.rejects(
      flows.update(actor, pacedFlow.id, {
        ...paced,
        steps: [{ id: "only-wait", type: "wait", amount: 1, unit: "days" }],
      }),
      /Add a step that does something/,
    );
    await flows.turn(actor, pacedFlow.id, { on: false, people: "leave" });

    /* Steps moved into a branch, or between its paths ------------------- */

    const welcome = email("welcome", "Welcome");
    const waitThree = {
      id: "wait-3d",
      type: "wait" as const,
      amount: 3,
      unit: "days" as const,
    };
    const goPro = email("upsell", "Go Pro");
    const isFree = { type: "has_tag" as const, tag: "free" };
    const upsell = automation("Upsell", {
      steps: [welcome, waitThree, goPro],
    });
    const upsellFlow = await flows.create(actor, upsell);
    await flows.turn(actor, upsellFlow.id, { on: true });
    const fred = await person("fred");
    const pia = await person("pia");
    await tag(fred.email, "free");
    await signedUp(fred);
    await signedUp(pia);
    await tick();
    for (const who of [fred, pia])
      assert.equal(
        (await one(runsOf(upsellFlow.id, who.email))).stepId,
        "wait-3d",
      );
    later(day);
    // The wait and the upsell go on a free plan's path: the branch decides
    // first, for the people waiting too, so Pia never gets the upsell.
    await flows.update(actor, upsellFlow.id, {
      ...upsell,
      steps: [
        welcome,
        {
          id: "is-free",
          type: "branch",
          condition: isFree,
          yes: [waitThree, goPro],
          no: [],
        },
      ],
    });
    for (const who of [fred, pia]) {
      const run = await one(runsOf(upsellFlow.id, who.email));
      assert.equal(run.stepId, "is-free");
      assert.equal(run.dueAt?.getTime(), clock);
    }
    await tick();
    assert.equal((await one(runsOf(upsellFlow.id, pia.email))).status, "done");
    assert.deepEqual(
      sentTo(pia.email).map((message) => message.subject),
      ["Welcome"],
    );
    const fredWaits = await one(runsOf(upsellFlow.id, fred.email));
    assert.equal(fredWaits.stepId, "wait-3d");
    assert.equal(fredWaits.dueAt?.getTime(), clock + 3 * day);
    // The wait moves to the other path: back to the branch, down the path
    // Fred took, and the upsell goes now.
    await flows.update(actor, upsellFlow.id, {
      ...upsell,
      steps: [
        welcome,
        {
          id: "is-free",
          type: "branch",
          condition: isFree,
          yes: [goPro],
          no: [waitThree],
        },
      ],
    });
    const fredBack = await one(runsOf(upsellFlow.id, fred.email));
    assert.equal(fredBack.stepId, "is-free");
    assert.equal(fredBack.dueAt?.getTime(), clock);
    await tick();
    assert.equal((await one(runsOf(upsellFlow.id, fred.email))).status, "done");
    assert.equal((await stepRow(fredBack.id, "is-free")).path, "yes");
    assert.deepEqual(
      sentTo(fred.email).map((message) => message.subject),
      ["Welcome", "Go Pro"],
    );
    await flows.turn(actor, upsellFlow.id, { on: false, people: "leave" });

    /* A step that becomes a branch is a new step ------------------------ */

    const gated = automation("Gated", {
      steps: [
        { id: "gate", type: "wait", amount: 1, unit: "days" },
        email("past-gate", "Past the gate"),
      ],
    });
    const gatedFlow = await flows.create(actor, gated);
    await flows.turn(actor, gatedFlow.id, { on: true });
    const lou = await person("lou");
    await signedUp(lou);
    await tick();
    assert.equal((await one(runsOf(gatedFlow.id, lou.email))).stepId, "gate");
    // Its id stays, but the wait she's on has gone: on past it, now.
    await flows.update(actor, gatedFlow.id, {
      ...gated,
      steps: [
        {
          id: "gate",
          type: "branch",
          condition: { type: "has_tag", tag: "vip" },
          yes: [add("gate-vip", "gate-vip")],
          no: [],
        },
        email("past-gate", "Past the gate"),
      ],
    });
    const louRun = await one(runsOf(gatedFlow.id, lou.email));
    assert.equal(louRun.stepId, "past-gate");
    assert.equal(louRun.dueAt?.getTime(), clock);
    await tick();
    assert.deepEqual(
      sentTo(lou.email).map((message) => message.subject),
      ["Past the gate"],
    );
    assert.deepEqual(await tagsOf(lou.email), []);
    await flows.turn(actor, gatedFlow.id, { on: false, people: "leave" });
  } finally {
    await reset();
    await db
      .delete(schema.newsletterPosts)
      .where(eq(schema.newsletterPosts.id, `p_branch_${suffix}`));
    if (subscriberIds.length)
      await db
        .delete(schema.subscribers)
        .where(inArray(schema.subscribers.id, subscriberIds));
    if (orderIds.length)
      await db
        .delete(schema.storeOrders)
        .where(inArray(schema.storeOrders.id, orderIds));
    if (eventIds.length)
      await db
        .delete(schema.appEvents)
        .where(inArray(schema.appEvents.id, eventIds));
    if (orgIds.length)
      await db
        .delete(schema.organization)
        .where(inArray(schema.organization.id, orgIds));
    if (userIds.length)
      await db.delete(schema.user).where(inArray(schema.user.id, userIds));
    await pool.end();
  }
});
