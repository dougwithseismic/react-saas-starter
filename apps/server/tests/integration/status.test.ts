/*
 * The status page (PRD 72): the minute's checks move each component's
 * state and roll up into the 90-day bars; admins post incidents that show
 * on /status and in its feed; agents only draft them, for approval.
 */
import assert from "node:assert/strict";
import test from "node:test";
import type { AdminStatus, Incident, Status } from "@repo/contracts";
import { and, createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import type { Session } from "../../src/lib/context.js";
import type { AgentCaller } from "../../src/modules/agent-tools/registry.js";
import { createAgentTools } from "../../src/modules/agent-tools/service.js";
import type { AgentToolServices } from "../../src/modules/agent-tools/tools.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import {
  type CheckResult,
  createStatus,
  type StatusChecks,
  statusChecksJob,
} from "../../src/modules/status/service.js";

const skip = !process.env.TEST_DATABASE_URL;
const minute = 60_000;

async function clearStatus(db: ReturnType<typeof createDatabase>["db"]) {
  await db.delete(schema.statusIncidents);
  await db.delete(schema.statusChecks);
  await db.delete(schema.statusDaily);
  await db.delete(schema.statusComponents);
  await db
    .delete(schema.jobRuns)
    .where(eq(schema.jobRuns.name, statusChecksJob));
}

test("two failures in a row show a component degraded, one pass brings it back, and the days roll up", {
  skip,
}, async () => {
  const { db, pool } = createDatabase(process.env.TEST_DATABASE_URL ?? "");
  let clock = Date.parse("2026-12-03T23:58:10Z");
  const results: Record<string, CheckResult> = {
    api: { ok: true, latencyMs: 3 },
    database: { ok: true, latencyMs: 1 },
    web: { ok: true, latencyMs: 12 },
    email: { ok: false, off: true },
    billing: { ok: true },
  };
  const checks = Object.fromEntries(
    Object.keys(results).map((id) => [id, async () => results[id]]),
  ) as unknown as StatusChecks;
  let changes = 0;
  const status = createStatus(db, { checks, now: () => new Date(clock) });
  status.onChange(() => {
    changes += 1;
  });
  const state = async (id: string) =>
    (await status.readNow()).components.find((each) => each.id === id);
  try {
    await clearStatus(db);

    // The first run claims the minute; another replica's run in the same
    // minute does nothing.
    assert.equal(await status.tick(), true);
    clock += 20_000;
    assert.equal(await status.tick(), false);
    let now = await status.readNow();
    assert.deepEqual(now.overall, {
      state: "operational",
      text: "All systems operational",
    });
    // Email has no settings: off, and left off the public page.
    assert.deepEqual(
      now.components.map((each) => each.id),
      ["api", "database", "web", "billing"],
    );
    assert.equal(now.components[0]?.days.length, 90);
    assert.equal(now.components[0]?.days.at(-1)?.date, "2026-12-03");
    assert.equal(now.components[0]?.days.at(-1)?.uptime, 1);
    assert.equal(now.components[0]?.days.at(0)?.uptime, null);
    assert.equal(now.components[0]?.uptime, 1);
    assert.equal(now.checkedAt, "2026-12-03T23:58:10.000Z");

    // The web service fails once: a blip, still up.
    results.web = { ok: false, detail: "HTTP 502", latencyMs: 40 };
    clock += minute;
    assert.equal(await status.tick(), true);
    assert.equal((await state("web"))?.state, "up");
    assert.equal(changes, 0);

    // Twice in a row (past midnight, UTC): degraded, and the rendered
    // pages are told.
    clock += minute;
    assert.equal(await status.tick(), true);
    const degraded = await state("web");
    assert.equal(degraded?.state, "degraded");
    assert.equal(degraded?.since, new Date(clock).toISOString());
    assert.equal(changes, 1);
    now = await status.readNow();
    assert.deepEqual(now.overall, {
      state: "degraded",
      text: "One system is degraded",
    });
    // The cached public read is dropped on the change, so it shows at once.
    assert.equal((await status.read()).overall.state, "degraded");
    // Why it failed is for admins only.
    assert.ok(!JSON.stringify(now).includes("HTTP 502"));
    const admin = await status.admin();
    const web = admin.checks.find((each) => each.id === "web");
    assert.equal(web?.detail, "HTTP 502");
    assert.equal(web?.failures, 2);
    assert.equal(
      admin.checks.find((each) => each.id === "email")?.state,
      "off",
    );

    // One pass: up again.
    results.web = { ok: true, latencyMs: 9 };
    clock += minute;
    assert.equal(await status.tick(), true);
    assert.equal((await state("web"))?.state, "up");
    assert.equal(changes, 2);
    assert.equal((await status.read()).overall.state, "operational");

    // The daily rollup: yesterday finished by the run after midnight, and
    // today so far.
    const daily = await db
      .select()
      .from(schema.statusDaily)
      .where(eq(schema.statusDaily.component, "web"));
    const byDay = Object.fromEntries(
      daily.map((row) => [row.day, [row.checks, row.failures]]),
    );
    assert.deepEqual(byDay, {
      "2026-12-03": [2, 1],
      "2026-12-04": [2, 1],
    });
    // Email, off, has no rows to count.
    assert.equal(
      (
        await db
          .select()
          .from(schema.statusChecks)
          .where(eq(schema.statusChecks.component, "email"))
      ).length,
      0,
    );
    now = await status.readNow();
    const bars = now.components.find((each) => each.id === "web");
    assert.equal(bars?.days.at(-1)?.date, "2026-12-04");
    assert.equal(bars?.days.at(-1)?.uptime, 0.5);
    assert.equal(bars?.days.at(-2)?.uptime, 0.5);
    assert.equal(bars?.uptime, 0.5);

    // A check that throws is a failure, not a crash.
    const throwing = createStatus(db, {
      now: () => new Date(clock),
      checks: {
        ...checks,
        api: async () => {
          throw new Error("refused");
        },
      },
    });
    clock += minute;
    assert.equal(await throwing.tick(), true);
    assert.equal(
      (await status.admin()).checks.find((each) => each.id === "api")?.detail,
      "refused",
    );

    // Minute rows go after seven days; the daily counts stay.
    clock += 8 * 24 * 60 * minute;
    await status.prune(new Date(clock));
    assert.equal((await db.select().from(schema.statusChecks)).length, 0);
    assert.ok((await db.select().from(schema.statusDaily)).length > 0);
  } finally {
    await clearStatus(db);
    await pool.end();
  }
});

test("admins open, update and resolve incidents; each write is audited, and /status and its feed show them", {
  skip,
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
  const analytics = { capture() {}, identify() {}, async shutdown() {} };
  const auth = createAuth(db, env, analytics);
  let clock = Date.now();
  const status = createStatus(db, { now: () => new Date(clock) });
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
    status,
  );
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const users: string[] = [];
  async function account(name: string) {
    const response = await auth.api.signUpEmail({
      body: {
        email: `${name}-${suffix}@example.com`,
        name,
        password: "correct-horse-battery-staple",
      },
      asResponse: true,
    });
    assert.equal(response.status, 200, await response.clone().text());
    const result = await response.json();
    users.push(result.user.id);
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    return { cookie, id: result.user.id as string };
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
  async function ok<T>(response: Response, expected = 200): Promise<T> {
    assert.equal(response.status, expected, await response.clone().text());
    return response.json() as Promise<T>;
  }
  const audits = (action: string, actor: string) =>
    db
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.action, action),
          eq(schema.auditLog.actorId, actor),
        ),
      );

  try {
    await clearStatus(db);

    // All up, nothing posted: says so, and caches may keep it.
    const empty = await call("GET", "/api/status");
    assert.equal(empty.headers.get("cache-control"), "public, max-age=30");
    const quiet = await ok<Status>(empty);
    assert.equal(quiet.overall.text, "All systems operational");
    assert.deepEqual(quiet.incidents, { open: [], recent: [] });
    const summary = await call("GET", "/api/status/summary");
    assert.equal(summary.headers.get("cache-control"), "public, max-age=30");
    assert.deepEqual(await summary.json(), {
      state: "operational",
      text: "All systems operational",
    });

    // Only admins: no one signed out, no member, and a viewer only reads.
    const body = {
      title: "Sign-in emails are slow",
      impact: "minor",
      components: ["email"],
      status: "investigating",
      message: "Some sign-in emails are arriving late.",
    };
    assert.equal((await call("GET", "/api/admin/status")).status, 401);
    assert.equal(
      (await call("POST", "/api/admin/status/incidents", undefined, body))
        .status,
      401,
    );
    const member = await account("status-member");
    assert.equal(
      (await call("GET", "/api/admin/status", member.cookie)).status,
      403,
    );
    assert.equal(
      (await call("POST", "/api/admin/status/incidents", member.cookie, body))
        .status,
      403,
    );
    const viewer = await account("status-viewer");
    await db
      .update(schema.user)
      .set({ role: "viewer" })
      .where(eq(schema.user.id, viewer.id));
    await ok<AdminStatus>(
      await call("GET", "/api/admin/status", viewer.cookie),
    );
    assert.equal(
      (await call("POST", "/api/admin/status/incidents", viewer.cookie, body))
        .status,
      403,
    );
    const admin = await account("status-admin");
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, admin.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, admin.id));
    assert.equal((await db.select().from(schema.statusIncidents)).length, 0);

    // Bad input is refused.
    assert.equal(
      (
        await call("POST", "/api/admin/status/incidents", admin.cookie, {
          ...body,
          title: "",
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await call("POST", "/api/admin/status/incidents", admin.cookie, {
          ...body,
          components: ["mainframe"],
        })
      ).status,
      400,
    );

    // Open one: it's on /status at once, and audited.
    const opened = await ok<Incident>(
      await call("POST", "/api/admin/status/incidents", admin.cookie, body),
    );
    assert.equal(opened.status, "investigating");
    assert.equal(opened.updates.length, 1);
    let shown = await ok<Status>(await call("GET", "/api/status"));
    assert.deepEqual(
      shown.incidents.open.map((each) => each.id),
      [opened.id],
    );
    assert.deepEqual(shown.overall, {
      state: "degraded",
      text: "We're looking into an issue",
    });
    const [openedAudit] = await audits("status.incident_opened", admin.id);
    assert.equal(openedAudit?.targetType, "status_incident");
    assert.equal(openedAudit?.targetId, opened.id);
    assert.equal(openedAudit?.targetLabel, body.title);

    // An update moves it on.
    clock += minute;
    const updated = await ok<Incident>(
      await call(
        "POST",
        `/api/admin/status/incidents/${opened.id}/updates`,
        admin.cookie,
        { status: "identified", message: "A provider is queueing mail." },
      ),
    );
    assert.equal(updated.status, "identified");
    assert.deepEqual(
      updated.updates.map((each) => each.status),
      ["identified", "investigating"],
    );
    assert.equal(
      (await audits("status.incident_updated", admin.id))[0]?.targetId,
      opened.id,
    );
    // A viewer and a member can't post one.
    for (const cookie of [viewer.cookie, member.cookie])
      assert.equal(
        (
          await call(
            "POST",
            `/api/admin/status/incidents/${opened.id}/updates`,
            cookie,
            { status: "monitoring", message: "x" },
          )
        ).status,
        403,
      );
    // Resolved isn't an update: it's the resolve route's.
    assert.equal(
      (
        await call(
          "POST",
          `/api/admin/status/incidents/${opened.id}/updates`,
          admin.cookie,
          { status: "resolved", message: "x" },
        )
      ).status,
      400,
    );
    assert.equal(
      (
        await call(
          "POST",
          "/api/admin/status/incidents/nope/updates",
          admin.cookie,
          { status: "monitoring", message: "x" },
        )
      ).status,
      404,
    );

    // Resolve: it moves to recent, and the line says all is well again.
    clock += minute;
    const resolved = await ok<Incident>(
      await call(
        "POST",
        `/api/admin/status/incidents/${opened.id}/resolve`,
        admin.cookie,
        { message: "Emails are arriving on time again." },
      ),
    );
    assert.equal(resolved.status, "resolved");
    assert.ok(resolved.resolvedAt);
    assert.equal(
      (await audits("status.incident_resolved", admin.id))[0]?.targetId,
      opened.id,
    );
    // Once resolved, it takes no more updates.
    assert.equal(
      (
        await call(
          "POST",
          `/api/admin/status/incidents/${opened.id}/resolve`,
          admin.cookie,
          { message: "Again" },
        )
      ).status,
      409,
    );
    shown = await ok<Status>(await call("GET", "/api/status"));
    assert.deepEqual(shown.incidents.open, []);
    assert.deepEqual(
      shown.incidents.recent.map((each) => each.id),
      [opened.id],
    );
    assert.equal(shown.overall.text, "All systems operational");

    // The public read says nothing about who wrote what.
    const text = JSON.stringify(shown);
    for (const secret of [admin.id, `@example.com`, "createdBy", "detail"])
      assert.ok(!text.includes(secret), secret);

    // The feed: one item per update, newest first, linked to the incident.
    const feedResponse = await call("GET", "/status/rss.xml");
    assert.equal(feedResponse.status, 200);
    assert.match(
      feedResponse.headers.get("content-type") ?? "",
      /application\/rss\+xml/,
    );
    const feed = await feedResponse.text();
    const titles = [...feed.matchAll(/<item>\s*<title>([^<]+)<\/title>/g)].map(
      (match) => match[1],
    );
    assert.deepEqual(titles, [
      "Resolved: Sign-in emails are slow",
      "Identified: Sign-in emails are slow",
      "Investigating: Sign-in emails are slow",
    ]);
    assert.ok(feed.includes(`/status#incident-${opened.id}</link>`));
    assert.ok(!feed.includes(admin.id));

    // A major outage says so.
    await ok<Incident>(
      await call("POST", "/api/admin/status/incidents", admin.cookie, {
        ...body,
        title: "Everything is down",
        impact: "major",
      }),
    );
    shown = await ok<Status>(await call("GET", "/api/status"));
    assert.deepEqual(shown.overall, { state: "outage", text: "Major outage" });
  } finally {
    await clearStatus(db);
    await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});

test("an agent's incident draft always waits for an admin's approval", {
  skip,
}, async () => {
  const { db, pool } = createDatabase(process.env.TEST_DATABASE_URL ?? "");
  const status = createStatus(db);
  const written: { tool: string; actions: string[] }[] = [];
  const agentTools = createAgentTools(db, { status } as AgentToolServices, {
    onWrite: async (entry) => {
      written.push({
        tool: entry.tool,
        actions: entry.also.map((each) => each.action),
      });
    },
  });
  const suffix = crypto.randomUUID().slice(0, 8);
  const ids = { agent: `agent-${suffix}`, admin: `admin-${suffix}` };
  await db.insert(schema.user).values(
    Object.entries(ids).map(([who, id]) => ({
      id,
      name: who,
      email: `${id}@example.com`,
      role: "admin",
    })),
  );
  const caller = (id: string): AgentCaller => ({
    session: {
      user: { id, email: `${id}@example.com`, role: "admin" },
      session: {},
    } as unknown as Session,
    headers: new Headers(),
    ip: "10.9.8.7",
  });
  const tool = "draft_incident_update";
  try {
    await clearStatus(db);
    await db
      .delete(schema.agentToolSettings)
      .where(eq(schema.agentToolSettings.name, tool));

    // Off by default, like every tool that writes; it can't be switched
    // straight on, and switching it on means approval.
    const listed = (await agentTools.adminList()).tools.find(
      (each) => each.name === tool,
    );
    assert.equal(listed?.mode, "off");
    assert.equal(listed?.approvalOnly, true);
    await assert.rejects(
      agentTools.update(tool, { mode: "on" }, ids.admin),
      /always waits for an admin's approval/,
    );
    const enabled = await agentTools.update(tool, { enabled: true }, ids.admin);
    assert.equal(enabled.mode, "approval");

    // Even with the setting's approval flag cleared by hand, it waits.
    await db
      .update(schema.agentToolSettings)
      .set({ requiresApproval: false })
      .where(eq(schema.agentToolSettings.name, tool));

    const outcome = await agentTools.call(
      caller(ids.agent),
      tool,
      {
        title: "Checkout is slow",
        impact: "minor",
        components: ["billing"],
        status: "investigating",
        message: "Some checkouts take longer than usual.",
      },
      "mcp",
    );
    assert.ok(outcome.ok);
    const pending = outcome.result as { status: string; proposalId: string };
    assert.equal(pending.status, "pending");
    // Nothing on /status until it's approved.
    assert.deepEqual((await status.readNow()).incidents.open, []);

    const approved = await agentTools.approve(
      pending.proposalId,
      caller(ids.admin),
    );
    assert.equal(approved.status, "approved");
    const [incident] = (await status.readNow()).incidents.open;
    assert.equal(incident?.title, "Checkout is slow");
    const [row] = await db
      .select()
      .from(schema.statusIncidents)
      .where(eq(schema.statusIncidents.id, incident?.id ?? ""));
    // Posted as the admin who approved it.
    assert.equal(row?.createdBy, ids.admin);
    assert.deepEqual(written, [{ tool, actions: ["status.incident_opened"] }]);

    // An update to it, or to one that doesn't exist, waits the same way;
    // the missing one fails when approved.
    const missing = await agentTools.call(
      caller(ids.agent),
      tool,
      { incidentId: "nope", status: "monitoring", message: "x" },
      "mcp",
    );
    assert.ok(missing.ok);
    const failed = await agentTools.approve(
      (missing.result as { proposalId: string }).proposalId,
      caller(ids.admin),
    );
    assert.equal(failed.status, "failed");
    assert.equal(failed.error?.code, "NOT_FOUND");
  } finally {
    await db
      .delete(schema.agentToolProposals)
      .where(eq(schema.agentToolProposals.tool, tool));
    await db
      .delete(schema.agentToolSettings)
      .where(eq(schema.agentToolSettings.name, tool));
    await db
      .delete(schema.agentToolCalls)
      .where(eq(schema.agentToolCalls.tool, tool));
    await clearStatus(db);
    await db
      .delete(schema.user)
      .where(inArray(schema.user.id, Object.values(ids)));
    await pool.end();
  }
});
