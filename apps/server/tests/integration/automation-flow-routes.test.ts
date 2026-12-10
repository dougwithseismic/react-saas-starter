/*
 * Automations for people (PRD 123, part A) over HTTP: who may read and
 * change them (admins write; read-only accounts read, with people masked),
 * saving, turning on and off, test emails, the public unsubscribe, and the
 * agent tools, which only ever write drafts.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import {
  type Flow,
  type FlowDetail,
  type FlowInput,
  type FlowList,
  type FlowPeople,
  type PeopleSegment,
  type PeopleSegmentCount,
  type PeopleSegmentList,
  readOnlyMessage,
} from "@repo/contracts";
import { and, createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { maskEmail } from "../../src/lib/demo-privacy.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { flowJobs } from "../../src/modules/automations/flow-engine.js";
import {
  flowEmailToken,
  flowOpenToken,
} from "../../src/modules/automations/flow-mail.js";
import { createAutomationFlows } from "../../src/modules/automations/flows.js";
import { fakeTransport } from "../../src/modules/email/transport.js";

const tools = ["draft_automation", "update_automation"];

test("automations for people: admins change them, read-only accounts read them masked, agents only draft, and emails' links unsubscribe", {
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
  const suffix = randomUUID().replaceAll("-", "").slice(0, 10);
  const transport = fakeTransport();
  const flows = createAutomationFlows(db, env, {
    transport: () => transport,
    block: async () => null,
    sendEmail: null,
  });
  const analytics = { capture() {}, identify() {}, async shutdown() {} };
  const auth = createAuth(db, env, analytics);
  const app = createApp(
    db,
    auth,
    env,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    flows,
  );
  const users: string[] = [];
  const emails: string[] = [];
  // This file's own rows only: the database may be shared.
  const reset = async () => {
    if (users.length) {
      await db
        .delete(schema.automationFlows)
        .where(inArray(schema.automationFlows.createdBy, users));
      await db
        .delete(schema.peopleSegments)
        .where(inArray(schema.peopleSegments.createdBy, users));
    }
    if (emails.length)
      await db
        .delete(schema.automationUnsubscribes)
        .where(inArray(schema.automationUnsubscribes.email, emails));
    await db
      .delete(schema.jobRuns)
      .where(inArray(schema.jobRuns.name, Object.values(flowJobs)));
    await db
      .delete(schema.agentToolSettings)
      .where(inArray(schema.agentToolSettings.name, tools));
  };

  async function account(name: string, role?: "admin" | "viewer") {
    const email = `${name}-${suffix}@example.com`;
    const response = await auth.api.signUpEmail({
      body: { email, name, password: "correct-horse-battery-staple" },
      asResponse: true,
    });
    assert.equal(response.status, 200, await response.clone().text());
    const result = await response.json();
    users.push(result.user.id);
    emails.push(email);
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    if (role) {
      await db
        .update(schema.user)
        .set({ role })
        .where(eq(schema.user.id, result.user.id));
      await db
        .update(schema.session)
        .set({ passkeyVerifiedAt: new Date() })
        .where(eq(schema.session.userId, result.user.id));
    }
    return { cookie, id: result.user.id as string, email };
  }
  const call = (
    method: string,
    path: string,
    cookie?: string,
    body?: unknown,
  ) =>
    app.request(path, {
      method,
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        ...(cookie ? { cookie } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  async function ok<T>(response: Response, status = 200): Promise<T> {
    assert.equal(response.status, status, await response.clone().text());
    return response.json() as Promise<T>;
  }
  const base = "/api/admin/automations/flows";
  const input = (fields: Partial<FlowInput> = {}): FlowInput => ({
    name: "Say hello",
    description: "",
    trigger: { type: "signed_up" },
    conditions: [],
    repeat: false,
    steps: [
      {
        id: "hello",
        type: "email",
        subject: "Hello {{first_name}}",
        preheader: "",
        body: "Hi {{first_name}}, welcome.",
      },
    ],
    ...fields,
  });

  try {
    await reset();

    /* Who may see and change them --------------------------------------- */

    assert.equal((await call("GET", base)).status, 401);
    const member = await account("flows-member");
    assert.equal((await call("GET", base, member.cookie)).status, 403);
    assert.equal(
      (await call("POST", base, member.cookie, { starter: "win-back" })).status,
      403,
    );
    const admin = await account("flows-admin", "admin");
    const viewer = await account("flows-viewer", "viewer");

    const empty = await ok<FlowList>(await call("GET", base, viewer.cookie));
    assert.deepEqual(
      empty.starters.map((starter) => [starter.id, starter.usedBy]),
      [
        ["onboarding", null],
        ["welcome-member", null],
        ["welcome-pro", null],
        ["welcome-team", null],
        ["win-back", null],
        ["unfinished-course", null],
        ["failed-payment", null],
        ["abandoned-checkout", null],
      ],
    );
    // This server has no Stripe keys: the starters whose trigger billing
    // sets off say so before they're used, and the welcome for everyone
    // who signs up doesn't. (Courses may exist in a shared database, so
    // the course starter isn't read here: tests/unit/automation-can-fire.)
    const waits = new Map(
      empty.starters.map((starter) => [starter.id, starter.cantFire]),
    );
    assert.equal(waits.get("welcome-member"), null);
    for (const id of [
      "welcome-pro",
      "welcome-team",
      "win-back",
      "abandoned-checkout",
    ])
      assert.match(waits.get(id) ?? "", /^Billing is switched off/, id);
    assert.match(waits.get("failed-payment") ?? "", /no payments are taken/);
    // With billing on, none of them wait on it.
    const billed = await createAutomationFlows(db, env, {
      transport: () => transport,
      block: async () => null,
      sendEmail: null,
      billing: () => true,
    }).list();
    for (const id of [
      "welcome-pro",
      "welcome-team",
      "win-back",
      "abandoned-checkout",
    ])
      assert.equal(
        billed.starters.find((starter) => starter.id === id)?.cantFire,
        null,
        id,
      );
    assert.deepEqual(empty.email, { ready: true, reason: null });
    const refused = await call("POST", base, viewer.cookie, {
      starter: "win-back",
    });
    assert.equal(refused.status, 403);
    assert.equal((await refused.json()).error.message, readOnlyMessage);

    /* Drafts, saving and turning on ------------------------------------- */

    const winBack = await ok<Flow>(
      await call("POST", base, admin.cookie, { starter: "win-back" }),
      201,
    );
    assert.equal(winBack.status, "draft");
    assert.equal(winBack.starter, "win-back");
    // The draft carries the warning too, for the editor's Turn on.
    assert.match(winBack.cantFire ?? "", /nobody has a paid plan to cancel/);
    assert.equal(winBack.createdBy?.agent, false);
    assert.equal(
      (await call("POST", base, admin.cookie, { starter: "nope" })).status,
      400,
    );
    const hello = await ok<Flow>(
      await call("POST", base, admin.cookie, input()),
      201,
    );
    const listed = await ok<FlowList>(await call("GET", base, admin.cookie));
    assert.equal(
      listed.starters.find((starter) => starter.id === "win-back")?.usedBy,
      winBack.id,
    );
    const ours = new Set([winBack.id, hello.id]);
    assert.deepEqual(
      listed.flows
        .filter((flow) => ours.has(flow.id))
        .map((flow) => [flow.name, flow.steps, flow.emails])
        .sort(),
      [
        ["Say hello", 1, 1],
        ["Win back a cancelled customer", 5, 2],
      ].sort(),
    );

    // An email with no words can't be turned on.
    const blank = input({
      steps: [
        { id: "hello", type: "email", subject: "Hi", preheader: "", body: "" },
      ],
    });
    await ok<Flow>(
      await call("PUT", `${base}/${hello.id}`, admin.cookie, blank),
    );
    const problem = await call(
      "POST",
      `${base}/${hello.id}/turn`,
      admin.cookie,
      {
        on: true,
      },
    );
    assert.equal(problem.status, 400);
    assert.match(
      (await problem.json()).error.message,
      /needs a subject and words/,
    );
    // Two steps with one id aren't valid.
    assert.equal(
      (
        await call(
          "PUT",
          `${base}/${hello.id}`,
          admin.cookie,
          input({
            steps: [
              { id: "same", type: "wait", amount: 1, unit: "days" },
              { id: "same", type: "wait", amount: 2, unit: "days" },
            ],
          }),
        )
      ).status,
      400,
    );
    await ok<Flow>(
      await call("PUT", `${base}/${hello.id}`, admin.cookie, input()),
    );
    assert.equal(
      (
        await call("POST", `${base}/${hello.id}/turn`, admin.cookie, {
          on: false,
          people: "finish",
        })
      ).status,
      409,
      "it isn't on",
    );
    const on = await ok<Flow>(
      await call("POST", `${base}/${hello.id}/turn`, admin.cookie, {
        on: true,
      }),
    );
    assert.equal(on.status, "on");
    assert.ok(on.enabledAt);
    assert.equal(on.cantFire, null, "anyone can sign up");
    // One that's on with a trigger nothing can set off says so in the
    // list: turning it on is allowed (billing may come later), not hidden.
    const waiting = await ok<Flow>(
      await call("POST", `${base}/${winBack.id}/turn`, admin.cookie, {
        on: true,
      }),
    );
    assert.equal(waiting.status, "on");
    assert.match(waiting.cantFire ?? "", /^Billing is switched off/);
    const turnedOn = await ok<FlowList>(await call("GET", base, admin.cookie));
    assert.deepEqual(
      turnedOn.flows
        .filter((flow) => ours.has(flow.id))
        .map((flow) => [flow.name, flow.status, Boolean(flow.cantFire)])
        .sort(),
      [
        ["Say hello", "on", false],
        ["Win back a cancelled customer", "on", true],
      ],
    );
    await ok<Flow>(
      await call("POST", `${base}/${winBack.id}/turn`, admin.cookie, {
        on: false,
        people: "finish",
      }),
    );
    // While it's on, a save that couldn't be turned on is refused.
    const liveBlank = await call(
      "PUT",
      `${base}/${hello.id}`,
      admin.cookie,
      blank,
    );
    assert.equal(liveBlank.status, 400);
    assert.match(
      (await liveBlank.json()).error.message,
      /needs a subject and words/,
    );
    assert.equal(
      (await call("DELETE", `${base}/${hello.id}`, admin.cookie)).status,
      409,
    );
    assert.equal(
      (
        await call("POST", `${base}/${hello.id}/turn`, viewer.cookie, {
          on: false,
          people: "leave",
        })
      ).status,
      403,
    );

    // A test of its email goes to the admin asking, marked as a test.
    const sent = await ok<{ sentTo: string }>(
      await call("POST", `${base}/${hello.id}/test`, admin.cookie, {
        stepId: "hello",
      }),
    );
    assert.equal(sent.sentTo, admin.email);
    const [testEmail] = transport.sent();
    assert.equal(testEmail?.to, admin.email);
    assert.equal(testEmail?.subject, "[Test] Hello flows-admin");
    assert.deepEqual(testEmail?.headers, {});
    assert.equal(
      (
        await call("POST", `${base}/${winBack.id}/test`, admin.cookie, {
          stepId: "wait-2-days",
        })
      ).status,
      400,
    );

    /* People, masked for read-only accounts ----------------------------- */

    const runId = randomUUID();
    const stepRowId = randomUUID();
    await db.insert(schema.automationFlowRuns).values({
      id: runId,
      flowId: hello.id,
      email: member.email,
      userId: member.id,
      name: "flows-member",
      entryKey: "once",
      status: "done",
      stepId: "hello",
      finishedAt: new Date(),
    });
    await db.insert(schema.automationFlowSteps).values({
      id: stepRowId,
      runId,
      flowId: hello.id,
      stepId: "hello",
      outcome: "sent",
      detail: "Sent",
      email: member.email,
      tries: 1,
      // A minute ago: an open within seconds of sending is a scanner's.
      sentAt: new Date(Date.now() - 60_000),
    });
    const seen = await ok<FlowPeople>(
      await call("GET", `${base}/${hello.id}/people?status=done`, admin.cookie),
    );
    assert.deepEqual(
      seen.people.map((run) => run.email),
      [member.email],
    );
    const masked = await ok<FlowPeople>(
      await call("GET", `${base}/${hello.id}/people`, viewer.cookie),
    );
    assert.equal(masked.people[0]?.email, maskEmail(member.email));
    assert.notEqual(masked.people[0]?.name, "flows-member");
    const activity = await ok<{ activity: { email: string }[] }>(
      await call("GET", `${base}/${hello.id}/activity`, viewer.cookie),
    );
    assert.equal(activity.activity[0]?.email, maskEmail(member.email));
    const detail = await ok<FlowDetail>(
      await call("GET", `${base}/${hello.id}`, viewer.cookie),
    );
    assert.deepEqual(detail.counts, { active: 0, done: 1, left: 0 });
    assert.equal(detail.stats[0]?.sent, 1);
    assert.equal(
      (await call("GET", `${base}/missing-${suffix}`, admin.cookie)).status,
      404,
    );

    /* The public unsubscribe -------------------------------------------- */

    const token = flowEmailToken(
      env.BETTER_AUTH_SECRET,
      stepRowId,
      member.email,
    );
    assert.equal(
      (
        await call("POST", "/api/automations/unsubscribe", undefined, {
          token: `${token}x`,
        })
      ).status,
      404,
    );
    // The demo's read-only account opening the link is a visitor, not refused.
    const left = await ok<{ email: string }>(
      await call("POST", "/api/automations/unsubscribe", viewer.cookie, {
        token,
      }),
    );
    assert.equal(left.email, maskEmail(member.email));
    assert.deepEqual(
      await ok(
        await call(
          "POST",
          `/api/automations/unsubscribe/one-click?token=${encodeURIComponent(token)}`,
          undefined,
          "List-Unsubscribe=One-Click",
        ),
      ),
      { ok: true },
    );
    const [unsubscribed] = await db
      .select()
      .from(schema.automationUnsubscribes)
      .where(eq(schema.automationUnsubscribes.email, member.email));
    assert.equal(unsubscribed?.stepId, "hello");
    assert.equal(
      (
        await ok<FlowDetail>(
          await call("GET", `${base}/${hello.id}`, admin.cookie),
        )
      ).stats[0]?.unsubscribes,
      1,
    );

    /* Agents draft; admins turn on --------------------------------------- */

    const tool = async (name: string, toolInput: unknown) => {
      const response = await call(
        "POST",
        `/api/agent/tools/${name}`,
        admin.cookie,
        { input: toolInput },
      );
      return { status: response.status, body: await response.json() };
    };
    const read = await tool("list_automations", {});
    assert.equal(read.status, 200, JSON.stringify(read.body));
    assert.equal(
      read.body.result.automations.filter((flow: { id: string }) =>
        ours.has(flow.id),
      ).length,
      2,
    );
    const got = await tool("get_automation", { flowId: hello.id });
    assert.equal(got.status, 200, JSON.stringify(got.body));
    assert.equal(got.body.result.flow.status, "on");
    // Off until an admin turns it on, like every tool that writes.
    assert.equal(
      (await tool("draft_automation", { starter: "unfinished-course" })).status,
      404,
    );
    for (const name of tools)
      await ok(
        await call("PATCH", `/api/admin/agent-tools/${name}`, admin.cookie, {
          mode: "on",
        }),
      );
    const drafted = await tool("draft_automation", {
      starter: "unfinished-course",
    });
    assert.equal(drafted.status, 200, JSON.stringify(drafted.body));
    assert.equal(drafted.body.result.automation.status, "draft");
    assert.equal(drafted.body.result.automation.createdBy.agent, true);
    assert.equal(
      (await tool("draft_automation", {})).status,
      400,
      "a starter or an automation",
    );
    const draftId = drafted.body.result.automation.id as string;
    const edited = await tool("update_automation", {
      flowId: draftId,
      updatedAt: drafted.body.result.automation.updatedAt,
      automation: input({ name: "Nudge, edited" }),
    });
    assert.equal(edited.status, 200, JSON.stringify(edited.body));
    assert.equal(edited.body.result.automation.name, "Nudge, edited");
    // From an old copy: refused.
    const stale = await tool("update_automation", {
      flowId: draftId,
      updatedAt: drafted.body.result.automation.updatedAt,
      automation: input({ name: "Older" }),
    });
    assert.equal(stale.status, 409, JSON.stringify(stale.body));
    // One that's on: only an admin changes it.
    const live = await tool("update_automation", {
      flowId: hello.id,
      updatedAt: on.updatedAt,
      automation: input({ name: "Changed by an agent" }),
    });
    assert.equal(live.status, 409, JSON.stringify(live.body));
    assert.equal((await flows.flow(hello.id)).name, "Say hello");

    /* The open pixel ----------------------------------------------------- */

    const pixel = await call(
      "GET",
      `/api/automations/open/${flowOpenToken(env.BETTER_AUTH_SECRET, stepRowId)}.gif`,
    );
    assert.equal(pixel.status, 200);
    assert.equal(pixel.headers.get("content-type"), "image/gif");
    assert.match(pixel.headers.get("cache-control") ?? "", /no-store/);
    const [openedRow] = await db
      .select({ openedAt: schema.automationFlowSteps.openedAt })
      .from(schema.automationFlowSteps)
      .where(eq(schema.automationFlowSteps.id, stepRowId));
    assert.ok(openedRow?.openedAt);
    // A link that isn't one still gets the picture, and records nothing.
    const notOne = await call(
      "GET",
      "/api/automations/open/aaaaaaaaaaaaaaaa.bbbbbbbb.gif",
    );
    assert.equal(notOne.status, 200);
    assert.equal(notOne.headers.get("content-type"), "image/gif");

    /* Segments of people ------------------------------------------------- */

    const segmentsBase = "/api/admin/automations/segments";
    const vipRules = {
      match: "all" as const,
      conditions: [{ type: "has_tag" as const, tag: "vip" }],
    };
    assert.equal((await call("GET", segmentsBase)).status, 401);
    assert.equal((await call("GET", segmentsBase, member.cookie)).status, 403);
    const noSegments = await ok<PeopleSegmentList>(
      await call("GET", segmentsBase, viewer.cookie),
    );
    assert.ok(noSegments.options.plans.length > 0);
    assert.equal(
      (
        await call("POST", segmentsBase, viewer.cookie, {
          name: "VIPs",
          description: "",
          rules: vipRules,
        })
      ).status,
      403,
    );
    const vips = await ok<PeopleSegment>(
      await call("POST", segmentsBase, admin.cookie, {
        name: "VIPs",
        description: "Tagged by hand",
        rules: vipRules,
      }),
      201,
    );
    assert.equal(vips.updatedBy, "flows-admin");
    assert.equal(
      (
        await call("POST", segmentsBase, admin.cookie, {
          name: "Empty",
          description: "",
          rules: { match: "all", conditions: [] },
        })
      ).status,
      400,
    );
    const counted = await ok<PeopleSegmentCount>(
      await call(
        "GET",
        `${segmentsBase}/count?rules=${encodeURIComponent(JSON.stringify(vipRules))}`,
        viewer.cookie,
      ),
    );
    assert.equal(counted.accountsMatching, 0);
    assert.equal(counted.subscribersMatching, 0);
    assert.equal(
      (
        await call(
          "GET",
          `${segmentsBase}/count?rules=%7Bnope%7D`,
          admin.cookie,
        )
      ).status,
      400,
    );
    const renamed = await ok<PeopleSegment>(
      await call("PUT", `${segmentsBase}/${vips.id}`, admin.cookie, {
        name: "Very important",
        description: "",
        rules: vipRules,
        baseUpdatedAt: vips.updatedAt,
      }),
    );
    assert.equal(renamed.name, "Very important");
    assert.equal(
      (
        await call("PUT", `${segmentsBase}/${vips.id}`, admin.cookie, {
          name: "From an old copy",
          description: "",
          rules: vipRules,
          baseUpdatedAt: vips.updatedAt,
        })
      ).status,
      409,
    );
    // An automation that checks it, on a branch: it can't be deleted.
    const checks = await ok<Flow>(
      await call(
        "POST",
        base,
        admin.cookie,
        input({
          name: "VIP or not",
          steps: [
            {
              id: "vip",
              type: "branch",
              condition: { type: "in_segment", segmentId: vips.id },
              yes: [{ id: "tag-vip", type: "tag", action: "add", tag: "seen" }],
              no: [],
            },
          ],
        }),
      ),
      201,
    );
    const inUse = await ok<PeopleSegment>(
      await call("GET", `${segmentsBase}/${vips.id}`, viewer.cookie),
    );
    assert.deepEqual(inUse.usedBy.automations, [
      { id: checks.id, name: "VIP or not" },
    ]);
    const blocked = await call(
      "DELETE",
      `${segmentsBase}/${vips.id}`,
      admin.cookie,
    );
    assert.equal(blocked.status, 409);
    assert.match((await blocked.json()).error.message, /VIP or not/);
    assert.equal(
      (
        await call(
          "POST",
          base,
          admin.cookie,
          input({
            name: "Nowhere",
            conditions: [{ type: "in_segment", segmentId: "missing" }],
          }),
        )
      ).status,
      400,
    );
    const segmentList = await tool("list_segments", {});
    assert.equal(segmentList.status, 200, JSON.stringify(segmentList.body));
    assert.deepEqual(
      segmentList.body.result.segments
        .filter((segment: PeopleSegment) => segment.id === vips.id)
        .map((segment: PeopleSegment) => segment.name),
      ["Very important"],
    );
    assert.equal(
      (await call("DELETE", `${base}/${checks.id}`, admin.cookie)).status,
      204,
    );
    assert.equal(
      (await call("DELETE", `${segmentsBase}/${vips.id}`, viewer.cookie))
        .status,
      403,
    );
    assert.equal(
      (await call("DELETE", `${segmentsBase}/${vips.id}`, admin.cookie)).status,
      204,
    );
    assert.equal(
      (await call("GET", `${segmentsBase}/${vips.id}`, admin.cookie)).status,
      404,
    );
    // Every write to a segment is in the audit log, against the segment.
    const audited = await db
      .select({
        action: schema.auditLog.action,
        targetId: schema.auditLog.targetId,
      })
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.actorId, admin.id),
          eq(schema.auditLog.targetId, vips.id),
        ),
      );
    assert.deepEqual(audited.map((row) => row.action).sort(), [
      "automation.segment_created",
      "automation.segment_deleted",
      "automation.segment_updated",
    ]);

    // Off, then deleted.
    await ok<Flow>(
      await call("POST", `${base}/${hello.id}/turn`, admin.cookie, {
        on: false,
        people: "leave",
      }),
    );
    assert.equal(
      (await call("DELETE", `${base}/${hello.id}`, admin.cookie)).status,
      204,
    );
    assert.equal(
      (await call("GET", `${base}/${hello.id}`, admin.cookie)).status,
      404,
    );
  } finally {
    await reset();
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
