/*
 * Automations for people (PRD 123, part A), through the engine: triggers
 * from the app event outbox start people once (or each time, when an
 * automation repeats), steps run on time across a restart and a second
 * server, turning off lets people finish or takes them out, emails go by
 * the newsletter's sender and respect blocks, suppressions and
 * unsubscribes, access goes through plan grants, tags start the
 * automations waiting for them, and what an email earned is counted. The
 * clock is the test's; mail goes to fake transports.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import type { FlowInput } from "@repo/contracts";
import { and, createDatabase, eq, inArray, schema } from "@repo/db";
import { readEnvironment } from "../../src/config/env.js";
import { maskEmail } from "../../src/lib/demo-privacy.js";
import { flowJobs } from "../../src/modules/automations/flow-engine.js";
import { flowEmailToken } from "../../src/modules/automations/flow-mail.js";
import { createAutomationFlows } from "../../src/modules/automations/flows.js";
import { forgetFlowAccount } from "../../src/modules/automations/forget.js";
import {
  grantPlan,
  revokePlanGrants,
} from "../../src/modules/billing/plan-grants.js";
import {
  fakeTransport,
  TransportError,
} from "../../src/modules/email/transport.js";
import { plansOf } from "../../src/modules/paywalls/access.js";
import { recordingEmail, testEmailEnv } from "../fixtures/email.js";

const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;

test("automations for people start people once, run their steps on time across a restart and a second server, and do what each step says", {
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
  // The newsletter's provider, which automations' emails go through.
  const transport = fakeTransport();
  let sender: ReturnType<typeof fakeTransport> = transport;
  let provider = true;
  let blocked: string | null = null;
  // Account mail, for notes to the admins.
  const account = recordingEmail(mailEnv);
  const deps = {
    transport: () => (provider ? sender : null),
    block: async () => blocked,
    sendEmail: account.send,
    now,
  };
  const flows = createAutomationFlows(db, mailEnv, deps);

  const userIds: string[] = [];
  const orgIds: string[] = [];
  const eventIds: string[] = [];
  const courseIds: string[] = [];
  const orderIds: string[] = [];
  const emails: string[] = [];
  const reset = async () => {
    await db.delete(schema.automationFlows);
    await db.delete(schema.automationTags);
    await db.delete(schema.automationUnsubscribes);
    await db
      .delete(schema.jobRuns)
      .where(inArray(schema.jobRuns.name, Object.values(flowJobs)));
  };

  /** An account made now, its address confirmed unless said otherwise. */
  async function person(handle: string, role = "user", emailVerified = true) {
    const id = `u_flow_${handle}_${suffix}`;
    const email = `${handle}-${suffix}@example.com`;
    const name = `${handle[0]?.toUpperCase()}${handle.slice(1)} Tester`;
    await db.insert(schema.user).values({
      id,
      name,
      email,
      role,
      emailVerified,
      createdAt: now(),
    });
    userIds.push(id);
    emails.push(email);
    return { id, email, name };
  }
  async function organization(ownerId: string) {
    const id = `org_flow_${randomUUID().slice(0, 8)}`;
    await db
      .insert(schema.organization)
      .values({ id, name: "Flow test", slug: id });
    await db.insert(schema.member).values({
      id: `mem_${id}`,
      organizationId: id,
      userId: ownerId,
      role: "owner",
    });
    orgIds.push(id);
    return id;
  }
  /** Something the product recorded in its outbox, a second from now. */
  async function happened(name: string, payload: unknown, offset = 1000) {
    const id = `evt_flow_${randomUUID()}`;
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
  /** A minute on, so the outbox's settle has passed, then a tick. */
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
  const stepsOf = (runId: string) =>
    db
      .select()
      .from(schema.automationFlowSteps)
      .where(eq(schema.automationFlowSteps.runId, runId));
  const sentTo = (email: string) =>
    transport.sent().filter((message) => message.to === email);
  async function one<T>(rows: Promise<T[]>) {
    const found = await rows;
    assert.equal(found.length, 1, JSON.stringify(found));
    return found[0] as T;
  }
  const email = (id: string, subject: string, body = "Hi {{first_name}}") => ({
    id,
    type: "email" as const,
    subject,
    preheader: "",
    body,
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
  const grant = (organizationId: string, plan: "pro" | "team") =>
    db.transaction((tx) =>
      grantPlan(tx, {
        organizationId,
        plan,
        months: 1,
        orderId: `test:${organizationId}`,
        orderItemId: `test:${organizationId}:${plan}`,
        at: now(),
      }),
    );

  try {
    await reset();
    const admin = await person("admin", "admin");
    const actor = { id: admin.id, agent: false };
    // The first tick starts each trigger's cursor: older events start nobody.
    await flows.tick();

    /* Once, on time, across a restart and a second server --------------- */

    const welcome = await flows.create(
      actor,
      automation("Welcome", {
        steps: [
          email("hello", "Welcome, {{first_name}}"),
          { id: "wait", type: "wait", amount: 2, unit: "days" },
          email("tips", "Tips"),
          { id: "tagged", type: "tag", action: "add", tag: "welcomed" },
        ],
      }),
    );
    assert.equal(welcome.status, "draft");
    // While it's a draft, a sign-up starts nobody, now or later.
    const early = await person("early");
    await signedUp(early);
    assert.equal((await tick()).started, 0);
    await flows.turn(actor, welcome.id, { on: true });

    const ann = await person("ann");
    await signedUp(ann);
    // The same sign-up recorded twice still starts her once.
    await happened("user.signed_up", { user: ann }, 2000);
    const first = await tick();
    assert.deepEqual(first, { started: 1, moved: 1 });
    assert.equal((await runsOf(welcome.id, early.email)).length, 0);
    const [hello] = sentTo(ann.email);
    assert.ok(hello);
    assert.equal(sentTo(ann.email).length, 1);
    assert.equal(hello.subject, "Welcome, Ann");
    assert.equal(hello.stream, "newsletter");
    assert.match(
      hello.headers?.["List-Unsubscribe"] ?? "",
      /\/api\/automations\/unsubscribe\/one-click\?token=/,
    );
    assert.equal(
      hello.headers?.["List-Unsubscribe-Post"],
      "List-Unsubscribe=One-Click",
    );
    let annRun = await one(runsOf(welcome.id, ann.email));
    // The email's row id is its idempotency key with the provider.
    const helloRow = (await stepsOf(annRun.id)).find(
      (row) => row.stepId === "hello",
    );
    assert.equal(helloRow?.outcome, "sent");
    assert.ok(transport.calls.some((call) => call.key === helloRow?.id));
    assert.equal(annRun.status, "active");
    assert.equal(annRun.stepId, "wait");
    assert.equal(
      annRun.dueAt?.getTime(),
      (annRun.stepStartedAt?.getTime() ?? 0) + 2 * day,
    );

    // A restart: a new engine over the same database, and a second server.
    const second = createAutomationFlows(db, mailEnv, deps);
    later(day);
    const [quietA, quietB] = await Promise.all([flows.tick(), second.tick()]);
    assert.equal(quietA.moved + quietB.moved, 0);
    later(day + minute);
    const [busyA, busyB] = await Promise.all([flows.tick(), second.tick()]);
    assert.equal(busyA.moved + busyB.moved, 1, "one server moved her");
    assert.deepEqual(
      sentTo(ann.email).map((message) => message.subject),
      ["Welcome, Ann", "Tips"],
    );
    annRun = await one(runsOf(welcome.id, ann.email));
    assert.equal(annRun.status, "done");
    assert.equal(annRun.dueAt, null);
    assert.deepEqual(
      (await stepsOf(annRun.id)).map((row) => [row.stepId, row.outcome]).sort(),
      [
        ["hello", "sent"],
        ["tagged", "done"],
        ["tips", "sent"],
        ["wait", "done"],
      ],
    );
    assert.equal(
      (
        await db
          .select()
          .from(schema.automationTags)
          .where(eq(schema.automationTags.email, ann.email))
      )[0]?.tag,
      "welcomed",
    );
    // Signing up again doesn't start her again: it doesn't repeat.
    await signedUp(ann);
    assert.equal((await tick()).started, 0);
    assert.equal((await runsOf(welcome.id, ann.email)).length, 1);

    // A server that died holding a run: the run waits for its lease to lapse.
    const bea = await person("bea");
    await signedUp(bea);
    await tick();
    const beaRun = await one(runsOf(welcome.id, bea.email));
    await db
      .update(schema.automationFlowRuns)
      .set({ dueAt: now(), claimedAt: now(), claimId: "a-dead-server" })
      .where(eq(schema.automationFlowRuns.id, beaRun.id));
    later(2 * day);
    await db
      .update(schema.automationFlowRuns)
      .set({ claimedAt: new Date(clock - 2 * minute) })
      .where(eq(schema.automationFlowRuns.id, beaRun.id));
    await flows.tick();
    assert.equal((await one(runsOf(welcome.id, bea.email))).status, "active");
    later(4 * minute);
    await flows.tick();
    assert.equal((await one(runsOf(welcome.id, bea.email))).status, "done");
    assert.equal(sentTo(bea.email).length, 2);
    await flows.turn(actor, welcome.id, { on: false, people: "leave" });

    /* Plans: welcome per plan, win-back and repeats -------------------- */

    const welcomePro = await flows.create(actor, { starter: "welcome-pro" });
    const welcomeTeam = await flows.create(actor, { starter: "welcome-team" });
    const winBack = await flows.create(actor, { starter: "win-back" });
    for (const flow of [welcomePro, welcomeTeam, winBack])
      await flows.turn(actor, flow.id, { on: true });
    const olive = await person("olive");
    const oliveOrg = await organization(olive.id);
    await grant(oliveOrg, "pro");
    await happened("subscription.started", {
      organization: { id: oliveOrg },
      from: { plan: "free" },
      to: { plan: "pro" },
    });
    assert.equal((await tick()).started, 1);
    assert.equal(sentTo(olive.email).length, 1, "Pro's welcome");
    assert.equal(
      (await one(runsOf(welcomePro.id, olive.email))).stepId,
      "wait-3-days",
    );
    // A move to Team starts Team's welcome only; Pro's stops matching.
    await grant(oliveOrg, "team");
    await happened("subscription.changed", {
      organization: { id: oliveOrg },
      from: { plan: "pro" },
      to: { plan: "team" },
    });
    assert.equal((await tick()).started, 1);
    const oliveTeam = await one(runsOf(welcomeTeam.id, olive.email));
    assert.equal(oliveTeam.stepId, "wait-5-days");
    const notice = account.sent.find(
      (message) => message.email === admin.email && message.kind === "notice",
    );
    assert.ok(notice, "the admins heard about the Team plan");
    assert.match(
      JSON.stringify(notice),
      new RegExp(`/admin/automations/people/${welcomeTeam.id}`),
    );
    later(3 * day);
    await flows.tick();
    const olivePro = await one(runsOf(welcomePro.id, olive.email));
    assert.equal(olivePro.status, "left");
    assert.match(olivePro.reason ?? "", /^They stopped matching: /);

    // Win-back: a note to the admins, then a wait; coming back leaves it.
    const carl = await person("carl");
    const carlOrg = await organization(carl.id);
    const cancelled = () =>
      happened("subscription.cancelled", {
        organization: { id: carlOrg },
        from: { plan: "pro" },
        to: { plan: "free" },
      });
    const noticesBefore = account.sent.length;
    await cancelled();
    assert.equal((await tick()).started, 1);
    assert.ok(account.sent.length > noticesBefore);
    assert.equal(
      (await one(runsOf(winBack.id, carl.email))).stepId,
      "wait-2-days",
    );
    await grant(carlOrg, "pro");
    later(2 * day);
    await flows.tick();
    const cameBack = await one(runsOf(winBack.id, carl.email));
    assert.equal(cameBack.status, "left");
    assert.match(cameBack.reason ?? "", /^They stopped matching: /);
    // It repeats: the next cancellation starts him again.
    const grants = await db
      .select({ id: schema.planGrants.orderItemId })
      .from(schema.planGrants)
      .where(eq(schema.planGrants.organizationId, carlOrg));
    await db.transaction((tx) =>
      revokePlanGrants(
        tx,
        grants.flatMap((row) => (row.id ? [row.id] : [])),
        now(),
      ),
    );
    await cancelled();
    assert.equal((await tick()).started, 1);
    assert.equal((await runsOf(winBack.id, carl.email)).length, 2);
    // Off, with people leaving: no one new starts, and he's out now.
    await flows.turn(actor, winBack.id, { on: false, people: "leave" });
    const out = (await runsOf(winBack.id, carl.email)).find(
      (run) => run.reason === "The automation was turned off.",
    );
    assert.equal(out?.status, "left");
    await cancelled();
    assert.equal((await tick()).started, 0);
    for (const flow of [welcomePro, welcomeTeam])
      await flows.turn(actor, flow.id, { on: false, people: "leave" });

    /* Unfinished courses ------------------------------------------------ */

    const unfinished = await flows.create(actor, {
      starter: "unfinished-course",
    });
    await flows.turn(actor, unfinished.id, { on: true });
    const courseId = `course_flow_${suffix}`;
    await db.insert(schema.courses).values({
      id: courseId,
      slug: `flow-course-${suffix}`,
      title: "Flow course",
    });
    courseIds.push(courseId);
    const enrolled = async (who: {
      id: string;
      email: string;
      name: string;
    }) => {
      await db.insert(schema.courseEnrolments).values({
        id: `enr_${who.id}`,
        courseId,
        userId: who.id,
        source: "free",
      });
      await happened("course.enrolled", {
        course: { id: courseId },
        user: who,
      });
    };
    const pia = await person("pia");
    const quinn = await person("quinn");
    await enrolled(pia);
    await enrolled(quinn);
    assert.equal((await tick()).started, 2);
    // Quinn finishes; Pia doesn't, and is nudged a week on.
    await db
      .update(schema.courseEnrolments)
      .set({ completedAt: now() })
      .where(eq(schema.courseEnrolments.userId, quinn.id));
    later(7 * day);
    await flows.tick();
    assert.equal(sentTo(pia.email).length, 1);
    assert.equal(sentTo(quinn.email).length, 0);
    assert.equal(
      (await one(runsOf(unfinished.id, quinn.email))).status,
      "left",
    );
    await flows.turn(actor, unfinished.id, { on: false, people: "leave" });

    /* Turning off: people finish ---------------------------------------- */

    const nudge = await flows.create(
      actor,
      automation("Nudge", {
        steps: [
          { id: "wait", type: "wait", amount: 1, unit: "hours" },
          email("later", "Later"),
        ],
      }),
    );
    await flows.turn(actor, nudge.id, { on: true });
    const dana = await person("dana");
    await signedUp(dana);
    await tick();
    await flows.turn(actor, nudge.id, { on: false, people: "finish" });
    const eve = await person("eve");
    await signedUp(eve);
    assert.equal((await tick()).started, 0);
    later(hour);
    await flows.tick();
    assert.deepEqual(
      sentTo(dana.email).map((message) => message.subject),
      ["Later"],
    );
    assert.equal((await one(runsOf(nudge.id, dana.email))).status, "done");
    assert.equal((await runsOf(nudge.id, eve.email)).length, 0);
    // Deleting one that's on is refused.
    await flows.turn(actor, nudge.id, { on: true });
    await assert.rejects(flows.remove(nudge.id), { status: 409 });
    await flows.turn(actor, nudge.id, { on: false, people: "leave" });
    await flows.remove(nudge.id);
    assert.equal((await runsOf(nudge.id)).length, 0);

    /* Emails: blocks, suppressions, retries and unsubscribes ------------- */

    const mail = await flows.create(
      actor,
      automation("Mail", { steps: [email("note", "A note")] }),
    );
    await flows.turn(actor, mail.id, { on: true });
    const skipped = async (
      who: { id: string; email: string; name: string },
      detail: RegExp,
    ) => {
      await signedUp(who);
      await tick();
      const run = await one(runsOf(mail.id, who.email));
      assert.equal(run.status, "done", "an email that can't go isn't held");
      const [row] = await stepsOf(run.id);
      assert.equal(row?.outcome, "skipped");
      assert.match(row?.detail ?? "", detail);
      assert.equal(sentTo(who.email).length, 0);
    };
    blocked = "Sending is paused while the domain is checked.";
    await skipped(await person("fay"), /^Not sent: Sending is paused/);
    blocked = null;
    provider = false;
    await skipped(await person("gus"), /No sending provider is set up/);
    provider = true;
    const hal = await person("hal");
    await db
      .insert(schema.newsletterSuppressions)
      .values({ email: hal.email, reason: "bounce" });
    await skipped(hal, /bounced, complained or was suppressed/);

    // The provider is busy: tried again five minutes on.
    const jo = await person("jo");
    transport.failNext(new TransportError("The provider is busy", true));
    await signedUp(jo);
    await tick();
    let joRun = await one(runsOf(mail.id, jo.email));
    let [joRow] = await stepsOf(joRun.id);
    assert.equal(joRow?.outcome, "retry");
    assert.equal(joRun.status, "active");
    assert.equal(joRun.dueAt?.getTime(), clock + 5 * minute);
    later(5 * minute);
    await flows.tick();
    joRun = await one(runsOf(mail.id, jo.email));
    [joRow] = await stepsOf(joRun.id);
    assert.equal(joRow?.outcome, "sent");
    assert.equal(joRow?.tries, 2);
    assert.equal(joRun.status, "done");
    assert.equal(sentTo(jo.email).length, 1);

    // Refused for good: they leave, with why.
    const kim = await person("kim");
    transport.refuseWhen((message) =>
      message.to === kim.email
        ? { ok: false, error: "Mailbox doesn't exist", retry: false }
        : null,
    );
    await signedUp(kim);
    await tick();
    const kimRun = await one(runsOf(mail.id, kim.email));
    assert.equal(kimRun.status, "left");
    assert.equal(
      kimRun.reason,
      "Step 1 failed: The provider refused it: Mailbox doesn't exist.",
    );
    transport.refuseWhen(null);

    // Jo unsubscribes from her email's link: no more automation emails.
    assert.equal(await flows.unsubscribe("bad.token"), null);
    const token = flowEmailToken(
      env.BETTER_AUTH_SECRET,
      joRow?.id ?? "",
      jo.email,
    );
    assert.equal(await flows.unsubscribe(`${token}x`), null);
    assert.deepEqual(await flows.unsubscribe(token), {
      email: maskEmail(jo.email),
    });
    // (A course, since her account is older than this automation: an older
    // account's sign-up doesn't start it.)
    const mailToo = await flows.create(
      actor,
      automation("Mail too", {
        trigger: { type: "course_enrolled", courseId: null },
        steps: [email("again", "Again")],
      }),
    );
    await flows.turn(actor, mailToo.id, { on: true });
    await enrolled(jo);
    await tick();
    const joAgain = await one(runsOf(mailToo.id, jo.email));
    assert.match(
      (await stepsOf(joAgain.id))[0]?.detail ?? "",
      /they unsubscribed from these emails/,
    );
    assert.equal(sentTo(jo.email).length, 1);
    await flows.turn(actor, mailToo.id, { on: false, people: "leave" });

    // What the email earned: Jo's order two days on, not the one ten days on.
    for (const [offset, total] of [
      [2 * day, 4900],
      [10 * day, 9900],
    ] as const) {
      const id = `ord_flow_${randomUUID()}`;
      await db.insert(schema.storeOrders).values({
        id,
        status: "paid",
        currency: "usd",
        subtotal: total,
        total,
        email: jo.email,
        paidAt: new Date((joRow?.sentAt?.getTime() ?? 0) + offset),
      });
      orderIds.push(id);
    }
    const detail = await flows.detail(mail.id);
    const [noteStats] = detail.stats;
    assert.deepEqual(
      {
        sent: noteStats?.sent,
        skipped: noteStats?.skipped,
        failed: noteStats?.failed,
        unsubscribes: noteStats?.unsubscribes,
        earned: noteStats?.earned,
        buyers: noteStats?.buyers,
      },
      {
        sent: 1,
        skipped: 3,
        failed: 1,
        unsubscribes: 1,
        earned: [{ currency: "usd", amount: 4900 }],
        buyers: 1,
      },
    );
    assert.deepEqual(detail.counts, { active: 0, done: 4, left: 1 });
    const people = await flows.people(mail.id, { status: "left", offset: 0 });
    assert.deepEqual(
      people.people.map((run) => run.email),
      [kim.email],
    );
    await flows.turn(actor, mail.id, { on: false, people: "leave" });

    /* Access through plan grants ----------------------------------------- */

    const trial = await flows.create(
      actor,
      automation("Trial", {
        steps: [
          {
            id: "give",
            type: "access",
            action: "give",
            plan: "pro",
            months: 1,
          },
          { id: "wait", type: "wait", amount: 1, unit: "hours" },
          {
            id: "take",
            type: "access",
            action: "take",
            plan: "pro",
            months: 1,
          },
        ],
      }),
    );
    await flows.turn(actor, trial.id, { on: true });
    const leo = await person("leo");
    const leoOrg = await organization(leo.id);
    const mia = await person("mia");
    await signedUp(leo);
    await signedUp(mia);
    await tick();
    assert.deepEqual(await plansOf(db, leo.id, now()), ["pro"]);
    const [given] = await db
      .select()
      .from(schema.planGrants)
      .where(eq(schema.planGrants.organizationId, leoOrg));
    assert.equal(given?.orderId, `automation:${trial.id}`);
    const miaRun = await one(runsOf(trial.id, mia.email));
    assert.match(
      (await stepsOf(miaRun.id)).find((row) => row.stepId === "give")?.detail ??
        "",
      /no organisation/,
    );
    later(hour);
    await flows.tick();
    assert.deepEqual(await plansOf(db, leo.id, now()), ["free"]);
    assert.equal((await one(runsOf(trial.id, leo.email))).status, "done");
    await flows.turn(actor, trial.id, { on: false, people: "leave" });

    /* Tags start the automations waiting for them ------------------------ */

    const tagger = await flows.create(
      actor,
      automation("Tagger", {
        steps: [{ id: "vip", type: "tag", action: "add", tag: "vip" }],
      }),
    );
    const vip = await flows.create(
      actor,
      automation("VIP", {
        trigger: { type: "tag_added", tag: "vip" },
        conditions: [{ type: "has_tag", tag: "vip" }],
        steps: [email("hello", "You're in")],
      }),
    );
    await flows.turn(actor, tagger.id, { on: true });
    await flows.turn(actor, vip.id, { on: true });
    const ned = await person("ned");
    await signedUp(ned);
    await tick();
    assert.equal((await one(runsOf(tagger.id, ned.email))).status, "done");
    assert.equal((await one(runsOf(vip.id, ned.email))).status, "active");
    await tick();
    assert.deepEqual(
      sentTo(ned.email).map((message) => message.subject),
      ["You're in"],
    );
    for (const flow of [tagger, vip])
      await flows.turn(actor, flow.id, { on: false, people: "leave" });

    /* Only confirmed addresses start ------------------------------------- */

    const greet = await flows.create(
      actor,
      automation("Hello", { steps: [email("hi", "Hi {{first_name}}")] }),
    );
    await flows.turn(actor, greet.id, { on: true });
    // An unconfirmed sign-up starts nobody: anyone can type any address.
    const ola = await person("ola", "user", false);
    await happened("user.signed_up", {
      user: { ...ola, emailVerified: false },
    });
    assert.equal((await tick()).started, 0);
    assert.equal(sentTo(ola.email).length, 0);
    // The account is what counts, not what the event said.
    const pat = await person("pat", "user", false);
    await happened("user.signed_up", { user: { ...pat, emailVerified: true } });
    assert.equal((await tick()).started, 0);
    // Confirming it starts them, once.
    await db
      .update(schema.user)
      .set({ emailVerified: true })
      .where(eq(schema.user.id, ola.id));
    await happened("user.email_verified", { user: ola });
    assert.equal((await tick()).started, 1);
    assert.equal(sentTo(ola.email).length, 1);
    // Confirming a changed address doesn't start them again.
    const olaNew = `ola-new-${suffix}@example.com`;
    emails.push(olaNew);
    await db
      .update(schema.user)
      .set({ email: olaNew })
      .where(eq(schema.user.id, ola.id));
    await happened("user.email_verified", { user: { ...ola, email: olaNew } });
    assert.equal((await tick()).started, 0);
    assert.equal(sentTo(olaNew).length, 0);
    // An account made before it was on doesn't start when it's confirmed.
    const old = await person("old", "user", false);
    later(minute);
    await flows.turn(actor, greet.id, { on: false, people: "leave" });
    await flows.turn(actor, greet.id, { on: true });
    await db
      .update(schema.user)
      .set({ emailVerified: true })
      .where(eq(schema.user.id, old.id));
    await happened("user.email_verified", { user: old });
    assert.equal((await tick()).started, 0);

    // A name is only letters in an email: a link typed as one stays text.
    const pwn = await person("pwn");
    await db
      .update(schema.user)
      .set({ name: "[Verify-account](https://evil.example) now" })
      .where(eq(schema.user.id, pwn.id));
    await signedUp(pwn);
    await tick();
    const [pwned] = sentTo(pwn.email);
    assert.ok(pwned);
    assert.equal(pwned.subject, "Hi Verify-accounthttpsevilexample");
    assert.doesNotMatch(pwned.html ?? "", /evil\.example/);
    assert.doesNotMatch(pwned.html ?? "", /href="https:\/\/evil/);
    await flows.turn(actor, greet.id, { on: false, people: "leave" });

    /* An agent changes nothing people are going through ------------------ */

    const drip = await flows.create(
      actor,
      automation("Drip", {
        steps: [
          { id: "wait", type: "wait", amount: 1, unit: "hours" },
          email("later", "Later"),
        ],
      }),
    );
    await flows.turn(actor, drip.id, { on: true });
    const rae = await person("rae");
    await signedUp(rae);
    await tick();
    await flows.turn(actor, drip.id, { on: false, people: "finish" });
    const agent = { id: admin.id, agent: true };
    const changed = automation("Drip", { steps: [email("later", "Sooner")] });
    // Off, but Rae is still going through it: her next step mustn't change.
    await assert.rejects(flows.update(agent, drip.id, changed), {
      status: 409,
      message: /People are still going through this automation/,
    });
    later(hour);
    await flows.tick();
    assert.equal((await one(runsOf(drip.id, rae.email))).status, "done");
    assert.deepEqual(
      sentTo(rae.email).map((message) => message.subject),
      ["Later"],
    );
    // Once she's finished, it's the agent's to change.
    const saved = await flows.update(agent, drip.id, changed);
    // Turning it on from a copy older than that save is refused.
    const opened = (await flows.detail(drip.id)).flow.updatedAt;
    later(minute);
    await flows.update(
      actor,
      drip.id,
      automation("Drip", {
        steps: [email("later", "Soonest")],
      }),
    );
    await assert.rejects(
      flows.turn(actor, drip.id, { on: true, updatedAt: opened }),
      { status: 409, message: /saved this automation since you opened it/ },
    );
    assert.equal(saved.status, "off");
    const fresh = (await flows.detail(drip.id)).flow;
    assert.equal(
      (
        await flows.turn(actor, drip.id, {
          on: true,
          updatedAt: fresh.updatedAt,
        })
      ).status,
      "on",
    );
    await flows.turn(actor, drip.id, { on: false, people: "leave" });

    /* An email cut off mid-send ----------------------------------------- */

    const once = await flows.create(
      actor,
      automation("Once", { steps: [email("only", "Only once")] }),
    );
    await flows.turn(actor, once.id, { on: true });
    /** A run whose server died while its email was with the provider. */
    async function cutOff(handle: string) {
      const who = await person(handle);
      const [run] = await db
        .insert(schema.automationFlowRuns)
        .values({
          id: randomUUID(),
          flowId: once.id,
          email: who.email,
          userId: who.id,
          name: who.name,
          context: { trigger: "signed_up" },
          entryKey: "once",
          status: "active",
          stepId: "only",
          stepStartedAt: now(),
          dueAt: now(),
          startedAt: now(),
          claimedAt: new Date(clock - 6 * minute),
          claimId: "a-dead-server",
        })
        .returning();
      const [row] = await db
        .insert(schema.automationFlowSteps)
        .values({
          id: randomUUID(),
          runId: run?.id ?? "",
          flowId: once.id,
          stepId: "only",
          outcome: "sending",
          email: who.email,
        })
        .returning();
      return { who, run, row };
    }
    // A provider without idempotency keys may have taken it: not sent again.
    const careless = fakeTransport({ idempotent: false });
    sender = careless;
    const sam = await cutOff("sam");
    await flows.tick();
    const samRow = await one(stepsOf(sam.run?.id ?? ""));
    assert.equal(samRow.outcome, "skipped");
    assert.match(
      samRow.detail ?? "",
      /^Not sent again: sending it was cut off/,
    );
    assert.equal(careless.sent().length, 0);
    assert.equal((await one(runsOf(once.id, sam.who.email))).status, "done");
    // One with them sends it again under the same key, which it ignores
    // if it had it.
    sender = transport;
    const tia = await cutOff("tia");
    await flows.tick();
    assert.equal((await one(stepsOf(tia.run?.id ?? ""))).outcome, "sent");
    assert.deepEqual(
      transport.calls
        .filter((call) => call.emails.some((each) => each.to === tia.who.email))
        .map((call) => call.key),
      [tia.row?.id],
    );
    await flows.turn(actor, once.id, { on: false, people: "leave" });

    /* Tags starting tags stop after three ------------------------------- */

    const ping = await flows.create(
      actor,
      automation("Ping", {
        trigger: { type: "tag_added", tag: "ping" },
        repeat: true,
        steps: [
          { id: "unping", type: "tag", action: "remove", tag: "ping" },
          { id: "pong", type: "tag", action: "add", tag: "pong" },
        ],
      }),
    );
    const pong = await flows.create(
      actor,
      automation("Pong", {
        trigger: { type: "tag_added", tag: "pong" },
        repeat: true,
        steps: [
          { id: "unpong", type: "tag", action: "remove", tag: "pong" },
          { id: "ping", type: "tag", action: "add", tag: "ping" },
        ],
      }),
    );
    const kick = await flows.create(
      actor,
      automation("Kick", {
        steps: [{ id: "ping", type: "tag", action: "add", tag: "ping" }],
      }),
    );
    for (const flow of [ping, pong, kick])
      await flows.turn(actor, flow.id, { on: true });
    const uma = await person("uma");
    await signedUp(uma);
    for (let i = 0; i < 6; i++) await tick();
    // Each takes its tag off and adds the other's, which would go round for
    // ever: Kick → Ping → Pong → Ping, then no more.
    assert.equal((await runsOf(kick.id, uma.email)).length, 1);
    assert.equal((await runsOf(ping.id, uma.email)).length, 2);
    assert.equal((await runsOf(pong.id, uma.email)).length, 1);
    const [lastPing] = (await runsOf(ping.id, uma.email)).sort(
      (a, b) => b.startedAt.getTime() - a.startedAt.getTime(),
    );
    const held = (await stepsOf(lastPing?.id ?? "")).find(
      (row) => row.stepId === "pong",
    );
    assert.match(
      held?.detail ?? "",
      /It started no automations: tags had already started 3 in a row\./,
    );
    for (const flow of [ping, pong, kick])
      await flows.turn(actor, flow.id, { on: false, people: "leave" });

    /* Five automation emails a day at most -------------------------------- */

    const busy = await flows.create(
      actor,
      automation("Busy", {
        steps: [1, 2, 3, 4, 5, 6].map((n) => email(`e${n}`, `Email ${n}`)),
      }),
    );
    await flows.turn(actor, busy.id, { on: true });
    const vic = await person("vic");
    await signedUp(vic);
    await tick();
    assert.equal(sentTo(vic.email).length, 5);
    const vicRun = await one(runsOf(busy.id, vic.email));
    const firstSent = Math.min(
      ...(await stepsOf(vicRun.id)).flatMap((row) =>
        row.sentAt ? [row.sentAt.getTime()] : [],
      ),
    );
    assert.equal(vicRun.stepId, "e6");
    assert.equal(vicRun.dueAt?.getTime(), firstSent + day + minute);
    const waiting = (await stepsOf(vicRun.id)).find(
      (row) => row.stepId === "e6",
    );
    assert.equal(waiting?.outcome, "retry");
    assert.match(waiting?.detail ?? "", /^Waiting: they've had 5 automation/);
    later(day + minute);
    await flows.tick();
    assert.equal(sentTo(vic.email).length, 6);
    assert.equal((await one(runsOf(busy.id, vic.email))).status, "done");

    /* Unsubscribing after it's deleted, and deleted accounts ------------- */

    const [vicRow] = await stepsOf(vicRun.id);
    await flows.turn(actor, busy.id, { on: false, people: "leave" });
    await flows.remove(busy.id);
    const late = flowEmailToken(
      env.BETTER_AUTH_SECRET,
      vicRow?.id ?? "",
      vic.email,
    );
    assert.deepEqual(await flows.unsubscribe(late), {
      email: maskEmail(vic.email),
    });
    const [left] = await db
      .select()
      .from(schema.automationUnsubscribes)
      .where(eq(schema.automationUnsubscribes.email, vic.email));
    assert.equal(left?.flowId, null);

    // An account deleted: its runs, their steps and its tags go.
    assert.ok((await runsOf(tagger.id, ned.email)).length);
    await forgetFlowAccount(db, ned.id);
    assert.equal((await runsOf(tagger.id, ned.email)).length, 0);
    assert.equal((await runsOf(vip.id, ned.email)).length, 0);
    assert.equal(
      (
        await db
          .select()
          .from(schema.automationFlowSteps)
          .where(eq(schema.automationFlowSteps.email, ned.email))
      ).length,
      0,
    );
    assert.equal(
      (
        await db
          .select()
          .from(schema.automationTags)
          .where(eq(schema.automationTags.email, ned.email))
      ).length,
      0,
    );

    /* Events that committed late, behind the cursor ----------------------- */

    const catchUp = await flows.create(
      actor,
      automation("Catch up", { steps: [email("hi", "Caught")] }),
    );
    await flows.turn(actor, catchUp.id, { on: true });
    later(30 * minute);
    await tick();
    const [cursor] = await db
      .select({ at: schema.jobRuns.lastRunAt })
      .from(schema.jobRuns)
      .where(eq(schema.jobRuns.name, flowJobs.outbox));
    const behind = cursor?.at.getTime() ?? 0;
    // Recorded three minutes behind where the last tick read to: read again.
    const wes = await person("wes");
    await happened(
      "user.signed_up",
      { user: { ...wes, emailVerified: true } },
      behind - 3 * minute - clock,
    );
    // Fifteen minutes behind: past the overlap.
    const xia = await person("xia");
    await happened(
      "user.signed_up",
      { user: { ...xia, emailVerified: true } },
      behind - 15 * minute - clock,
    );
    await tick();
    assert.equal(sentTo(wes.email).length, 1);
    assert.equal(sentTo(xia.email).length, 0);
  } finally {
    await reset();
    if (orderIds.length)
      await db
        .delete(schema.storeOrders)
        .where(inArray(schema.storeOrders.id, orderIds));
    if (courseIds.length)
      await db
        .delete(schema.courses)
        .where(inArray(schema.courses.id, courseIds));
    if (emails.length)
      await db
        .delete(schema.newsletterSuppressions)
        .where(inArray(schema.newsletterSuppressions.email, emails));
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
