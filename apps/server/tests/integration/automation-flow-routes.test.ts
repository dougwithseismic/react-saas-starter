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
  readOnlyMessage,
} from "@repo/contracts";
import { createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { maskEmail } from "../../src/lib/demo-privacy.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { flowJobs } from "../../src/modules/automations/flow-engine.js";
import { flowEmailToken } from "../../src/modules/automations/flow-mail.js";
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
  const reset = async () => {
    await db.delete(schema.automationFlows);
    await db.delete(schema.automationUnsubscribes);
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
    assert.deepEqual(empty.flows, []);
    assert.deepEqual(
      empty.starters.map((starter) => [starter.id, starter.usedBy]),
      [
        ["welcome-pro", null],
        ["welcome-team", null],
        ["win-back", null],
        ["unfinished-course", null],
      ],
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
    assert.deepEqual(
      listed.flows.map((flow) => [flow.name, flow.steps, flow.emails]).sort(),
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
      sentAt: new Date(),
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
    assert.equal(read.body.result.automations.length, 2);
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
