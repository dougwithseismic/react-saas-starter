import assert from "node:assert/strict";
import test from "node:test";
import type {
  AgentToolCallLogEntry,
  McpSessionDetail,
  McpSessionList,
  McpToolDetail,
  McpUsage,
} from "@repo/contracts";
import { and, createDatabase, eq, inArray, like, schema, sql } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { hiddenInDemo } from "../../src/lib/demo-privacy.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { forgetMcpCaller } from "../../src/modules/mcp-analytics/forget.js";
import { createMcpAnalytics } from "../../src/modules/mcp-analytics/index.js";
import {
  dayOf,
  rollUp,
  startOfDay,
} from "../../src/modules/mcp-analytics/rollups.js";
import {
  installSampleActivity,
  removeSampleActivity,
  sampleActivityJob,
  sampleActivityRemoved,
  sampleCallsAt,
  sitePatchSampleActivity,
  topUpSampleActivity,
} from "../../src/modules/mcp-analytics/samples.js";
import { sitePatchActor } from "../../src/modules/pages/template-patch.js";

// PRD 113, part A2: sample agent activity. The site patch adds it once; the
// hourly upkeep keeps it a month deep; it counts like any call in every
// range (on rolled-up days too) though nothing is rolled up from it, and a
// range is compared like for like between top-ups; its callers are sample
// people, whom deleting an account doesn't touch; the read-only demo reads
// it whole (PRD 114); and an admin, never a viewer, removes it, with
// nothing left behind and nothing added again, even mid top-up.

const dayMs = 86_400_000;
const hourMs = 3_600_000;
const { agentToolCalls: calls, auditLog, jobRuns } = schema;
const sampleIds = like(calls.id, "sample\\_mcp\\_%");
const sampleJobs = inArray(jobRuns.name, [
  sampleActivityJob,
  sampleActivityRemoved,
]);

test("sample agent activity: added once, kept up, counted, never rolled up, and removed by an admin", {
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
  const at = new Date();
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
  const harness = `Other (samples-${suffix.replace(/\d/g, "x")})`;
  const users: string[] = [];
  const analytics = createMcpAnalytics(db, { now: () => at });
  const auth = createAuth(db, env, {
    capture() {},
    identify() {},
    async shutdown() {},
  });
  // createApp's optional services in order, ending with MCP analytics.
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
    analytics,
  );
  async function account(name: string, role = "user") {
    const response = await auth.api.signUpEmail({
      body: {
        email: `${name}-${suffix}@example.com`,
        name,
        password: "correct-horse-battery-staple",
      },
      asResponse: true,
    });
    assert.equal(response.status, 200, await response.clone().text());
    const id = (await response.json()).user.id as string;
    users.push(id);
    const cookie = response.headers.get("set-cookie")?.split(";")[0] ?? "";
    if (role !== "user") {
      await db.update(schema.user).set({ role }).where(eq(schema.user.id, id));
      // Admin changes need a passkey sign-in in the last 15 minutes.
      await db
        .update(schema.session)
        .set({ passkeyVerifiedAt: new Date() })
        .where(eq(schema.session.userId, id));
    }
    return cookie;
  }
  const get = async <T>(path: string, cookie: string) => {
    const response = await app.request(path, { headers: { cookie } });
    assert.equal(response.status, 200, await response.clone().text());
    return (await response.json()) as T;
  };
  const patch = (apply: boolean) =>
    db.transaction((tx) =>
      sitePatchSampleActivity(tx, { apply, at, actor: sitePatchActor }),
    );
  /** Calls from `from` up to the report's now, samples or all. */
  const counted = async (from: Date | string, only?: "samples") => {
    const [row] = await db
      .select({ calls: sql<number>`count(*)::int` })
      .from(calls)
      .where(
        and(
          sql`${calls.createdAt} >= ${new Date(from)}`,
          sql`${calls.createdAt} < ${at}`,
          only ? sampleIds : undefined,
        ),
      );
    return row?.calls ?? 0;
  };
  /** Calls matching every condition. */
  const howMany = async (...conditions: Parameters<typeof and>) => {
    const [row] = await db
      .select({ calls: sql<number>`count(*)::int` })
      .from(calls)
      .where(and(...conditions));
    return row?.calls ?? 0;
  };
  const marker = () =>
    db.select().from(jobRuns).where(eq(jobRuns.name, sampleActivityJob));
  const removedMarker = () =>
    db.select().from(jobRuns).where(eq(jobRuns.name, sampleActivityRemoved));
  /** A made-up sample call, as the generator's would read. */
  const sampleCall = (id: string, createdAt: Date) => ({
    id,
    tool: "get_page_text",
    audience: "admin",
    source: "mcp",
    ok: true,
    durationMs: 90,
    harness: "Cursor",
    clientVersion: "2.3.1",
    callerKey: "u:sample_user_priya",
    sessionKey: `c:${id}`,
    argKeys: ["path"],
    createdAt,
  });

  try {
    // A clean slate: no samples, never removed. (The audit log keeps
    // earlier runs' entries; it's append-only.)
    await db.delete(jobRuns).where(sampleJobs);
    await db.delete(calls).where(sampleIds);
    const admin = await account("samples-admin", "admin");
    const viewer = await account("samples-viewer", "viewer");
    const member = await account("samples-member");

    // The site patch's dry run says what it would add, and adds nothing.
    assert.match(
      await patch(false),
      /^MCP analytics: adds [\d,]+ sample agent calls over the last 30 days/,
    );
    assert.equal(await counted(new Date(0), "samples"), 0);
    assert.equal((await marker()).length, 0);
    // Applied, it adds a month of them, once, by the site patch.
    const added = await patch(true);
    const total = await counted(new Date(0), "samples");
    assert.ok(total > 1000, `${total} sample calls`);
    assert.equal(
      added,
      `MCP analytics: added ${total.toLocaleString("en")} sample agent calls over the last 30 days, kept up to date every hour. Agents → Analytics can remove them.`,
    );
    const audited = (action: string) =>
      db
        .select()
        .from(auditLog)
        .where(
          and(eq(auditLog.action, action), sql`${auditLog.createdAt} >= ${at}`),
        );
    const [entry] = await audited("mcp_analytics.samples_added");
    assert.equal(entry?.actorEmail, sitePatchActor.actorEmail);
    // The sample's own entry, which the read-only demo reads whole.
    assert.match(entry?.id ?? "", /^sample_audit_mcp_/);
    assert.deepEqual(entry?.details, { calls: total });
    assert.equal(
      await patch(true),
      "MCP analytics: no sample agent activity added, because it's already there.",
    );

    // A real call yesterday, so yesterday is rolled up: from it alone, not
    // the samples.
    const yesterday = dayOf(at.getTime() - dayMs);
    await db.insert(calls).values({
      id: crypto.randomUUID(),
      tool: "app_mcp_probe_samples",
      audience: "admin",
      source: "mcp",
      ok: true,
      durationMs: 80,
      harness,
      clientVersion: "1.0.0",
      callerKey: `n:samples-${suffix}`,
      sessionKey: `d:samples-${suffix}`,
      createdAt: new Date(Date.parse(yesterday) + 12 * hourMs),
    });
    await rollUp(db, at);
    const yesterdayStart = new Date(`${yesterday}T00:00:00Z`);
    const yesterdayEnd = new Date(yesterdayStart.getTime() + dayMs);
    const [rolled] = await db
      .select({ calls: sql<number>`coalesce(sum(calls), 0)::int` })
      .from(schema.mcpUsageDaily)
      .where(eq(schema.mcpUsageDaily.day, yesterday));
    const [real] = await db
      .select({ calls: sql<number>`count(*)::int` })
      .from(calls)
      .where(
        and(
          sql`${calls.createdAt} >= ${yesterdayStart}`,
          sql`${calls.createdAt} < ${yesterdayEnd}`,
          sql`not (${sampleIds})`,
        ),
      );
    assert.ok((real?.calls ?? 0) >= 1);
    assert.equal(rolled?.calls, real?.calls, "rollups hold no samples");

    // A sample call on the day that's left the 30, which the upkeep hasn't
    // deleted yet (it's in the hour after midnight UTC): no range counts it.
    const firstDay = startOfDay(at).getTime() - 29 * dayMs;
    const stale = `sample_mcp_stale_${suffix}`;
    await db
      .insert(calls)
      .values(sampleCall(stale, new Date(firstDay - 12 * hourMs)));

    // Every range counts them like any call: from each call over 7 days,
    // by day over 30 (its comparison too) and 90 (rolled-up days too).
    const week = await get<McpUsage>(
      "/api/admin/mcp-analytics/usage?range=7d",
      viewer,
    );
    assert.equal(week.totals.calls, await counted(week.from));
    assert.equal(week.sampleCalls, await counted(week.from, "samples"));
    for (const name of ["Claude Code", "Cursor", "VS Code", "ChatGPT"]) {
      assert.ok(week.harnesses.includes(name), name);
      // Each sample session lists the tools as its client would.
      const client = week.clients.find((each) => each.harness === name);
      assert.ok(client && client.lists > 0, `${name} lists`);
    }
    const month = await get<McpUsage>(
      "/api/admin/mcp-analytics/usage?range=30d",
      admin,
    );
    assert.equal(month.comparison.current.counted, "daily");
    const [inMonth] = await db
      .select({ calls: sql<number>`count(*)::int` })
      .from(calls)
      .where(
        and(
          sql`${calls.createdAt} >= ${new Date(month.comparison.from)}`,
          sql`${calls.createdAt} < ${new Date(month.comparison.to)}`,
        ),
      );
    assert.equal(month.comparison.current.calls, inMonth?.calls);
    // The 29 whole days before those come before the samples' first day, so
    // they're the rollups alone: no samples (not the stale one either).
    const monthFrom = Date.parse(month.comparison.from);
    assert.equal(monthFrom, firstDay);
    const monthBefore =
      monthFrom - (Date.parse(month.comparison.to) - monthFrom);
    const [rolledBefore] = await db
      .select({ calls: sql<number>`coalesce(sum(calls), 0)::int` })
      .from(schema.mcpUsageDaily)
      .where(
        and(
          sql`${schema.mcpUsageDaily.day} >= ${dayOf(monthBefore)}`,
          sql`${schema.mcpUsageDaily.day} < ${dayOf(monthFrom)}`,
        ),
      );
    assert.equal(month.comparison.previous.counted, "daily");
    assert.equal(month.comparison.previous.calls, rolledBefore?.calls);
    const quarter = await get<McpUsage>(
      "/api/admin/mcp-analytics/usage?range=90d",
      admin,
    );
    assert.equal(quarter.sampleCalls, total);
    // Read through the index that holds only them, never a scan of the log.
    const plan = await db.transaction(async (tx) => {
      await tx.execute(sql`set local enable_seqscan = off`);
      return tx.execute(
        sql`explain select count(*) from ${calls} where ${sampleCallsAt(at)}`,
      );
    });
    assert.match(JSON.stringify(plan.rows), /agent_tool_calls_sample_idx/);
    const [allYesterday] = await db
      .select({ calls: sql<number>`count(*)::int` })
      .from(calls)
      .where(
        and(
          sql`${calls.createdAt} >= ${yesterdayStart}`,
          sql`${calls.createdAt} < ${yesterdayEnd}`,
        ),
      );
    assert.equal(
      quarter.series.find((point) => point.at.startsWith(yesterday))?.calls,
      allYesterday?.calls,
      "a rolled-up day adds its samples",
    );

    // Their callers are sample people, or visitors with no one behind them.
    // Each client's newest sessions, so other calls in the log (a page is
    // the newest 50) don't crowd them out.
    const sessionsOf = async (name: string) =>
      (
        await get<McpSessionList>(
          `/api/admin/mcp-analytics/sessions?range=7d&harness=${encodeURIComponent(name)}`,
          viewer,
        )
      ).sessions;
    const claude = await sessionsOf("Claude Code");
    assert.ok(claude.length > 0);
    assert.ok(
      claude.some(
        (session) => session.user?.email === "priya@northwind.example",
      ),
    );
    const chatGpt = await sessionsOf("ChatGPT");
    assert.ok(chatGpt.some((session) => session.user === null));
    const sessions = [
      ...claude,
      ...(await sessionsOf("Cursor")),
      ...(await sessionsOf("VS Code")),
      ...chatGpt,
    ];
    for (const session of sessions)
      if (session.user?.email.endsWith("@northwind.example"))
        assert.match(session.user.id, /^sample_user_/);

    // The read-only demo (PRD 114) masks real callers, but reads sample
    // rows whole: their sessions, people, tools, versions and calls.
    const samples = sessions.filter((session) =>
      /^[cd]:sample_/.test(session.key),
    );
    assert.ok(samples.length > 10, `${samples.length} sample sessions`);
    const masked = (value: unknown) =>
      JSON.stringify(value).includes(hiddenInDemo);
    assert.ok(!masked(samples), "sample sessions read whole");
    const [first] = samples;
    assert.ok(first);
    const detail = await get<McpSessionDetail>(
      `/api/admin/mcp-analytics/sessions/${encodeURIComponent(first.key)}`,
      viewer,
    );
    const stored = await db
      .select()
      .from(calls)
      .where(eq(calls.sessionKey, first.key));
    assert.deepEqual(
      detail.calls.map((call) => [call.id, call.tool, call.argKeys]).sort(),
      stored.map((call) => [call.id, call.tool, call.argKeys]).sort(),
    );
    assert.ok(!masked(detail));
    // Every sample tool is one the server has, sent only what it takes, so
    // a viewer reads each by name with each key it was sent (the made-up
    // create_page aside: it's no tool, so a viewer's Tools table counts it
    // as one). Other calls in the log may read masked beside them.
    const inWeek = and(
      sampleIds,
      sql`${calls.createdAt} >= ${new Date(week.from)}`,
      sql`${calls.createdAt} < ${at}`,
    );
    const sampleTools = await db
      .selectDistinct({ tool: calls.tool })
      .from(calls)
      .where(inWeek);
    assert.ok(sampleTools.length > 5, `${sampleTools.length} sample tools`);
    const shown = new Set(week.tools.map((row) => row.tool));
    for (const { tool } of sampleTools) {
      if (tool === "create_page") continue;
      assert.ok(shown.has(tool), `${tool} reads whole`);
      const drawer = await get<McpToolDetail>(
        `/api/admin/mcp-analytics/tools/${tool}?range=7d`,
        viewer,
      );
      assert.equal(drawer.tool, tool);
      const sent = await db
        .selectDistinct({ key: sql<string>`unnest(${calls.argKeys})` })
        .from(calls)
        .where(and(inWeek, eq(calls.tool, tool)));
      const keys = drawer.parameters.map(({ key }) => key);
      for (const { key } of sent)
        assert.ok(keys.includes(key), `${tool}: ${key}`);
    }
    // Their clients' names and versions read whole too.
    const sampleClients = await db
      .selectDistinct({ harness: calls.harness, version: calls.clientVersion })
      .from(calls)
      .where(inWeek);
    assert.ok(sampleClients.length >= 4, `${sampleClients.length} clients`);
    for (const { harness, version } of sampleClients)
      assert.ok(
        week.clients.some(
          (client) =>
            client.harness === harness && client.clientVersion === version,
        ),
        `${harness} ${version}`,
      );
    // And Admin → Agents' call log names the sample person behind a call
    // (a tool at a time, so other calls in the log don't crowd them out).
    const people: AgentToolCallLogEntry[] = [];
    for (const tool of ["get_experiments_dashboard", "get_page_text"]) {
      const log = await get<{ calls: AgentToolCallLogEntry[] }>(
        `/api/admin/agent-tools/calls?tool=${tool}&limit=100`,
        viewer,
      );
      people.push(
        ...log.calls.filter(
          (call) => call.id.startsWith("sample_mcp_") && call.user,
        ),
      );
    }
    assert.ok(people.length > 0);
    for (const call of people)
      assert.match(call.user?.email ?? "", /^[a-z]+@northwind\.example$/);
    // Deleting an account forgets its calls' caller, but a sample person's
    // calls aren't the account's, even one with the same id (the demo's).
    const priya = and(sampleIds, eq(calls.callerKey, "u:sample_user_priya"));
    const priyas = await howMany(priya);
    assert.ok(priyas > 0);
    await forgetMcpCaller(db, "sample_user_priya");
    assert.equal(await howMany(priya), priyas);

    // The upkeep adds the calls made since it last reached, and only those.
    const since = new Date(at.getTime() - 6 * hourMs);
    const recent = await counted(since, "samples");
    await db
      .delete(calls)
      .where(and(sampleIds, sql`${calls.createdAt} >= ${since}`));
    await db
      .update(jobRuns)
      .set({ lastRunAt: since })
      .where(eq(jobRuns.name, sampleActivityJob));
    assert.equal(await topUpSampleActivity(db, at), recent);
    assert.equal(await topUpSampleActivity(db, at), 0);
    // It deletes those on the day that's left the 30.
    assert.equal(await howMany(eq(calls.id, stale)), 0);
    assert.equal(await counted(new Date(0), "samples"), total);

    // 50 minutes after a top-up, before the next, the last 24 hours have 50
    // minutes fewer samples than they will, so the 24 hours before count
    // theirs only as far back from their end: not one just past that.
    const later = new Date(at.getTime() + 50 * 60_000);
    const late = `sample_mcp_late_${suffix}`;
    await db
      .insert(calls)
      .values(sampleCall(late, new Date(at.getTime() - dayMs + 10 * 60_000)));
    const day = await createMcpAnalytics(db, {
      now: () => later,
    }).report.usage({ range: "24h" });
    assert.equal(day.comparison.to, later.toISOString());
    const dayBefore = {
      from: new Date(Date.parse(day.comparison.from) - dayMs),
      to: new Date(later.getTime() - dayMs),
    };
    const inDayBefore = and(
      sql`${calls.createdAt} >= ${dayBefore.from}`,
      sql`${calls.createdAt} < ${dayBefore.to}`,
    );
    const realBefore = await howMany(inDayBefore, sql`not (${sampleIds})`);
    const samplesBefore = await howMany(
      inDayBefore,
      sampleIds,
      sql`${calls.createdAt} < ${new Date(at.getTime() - dayMs)}`,
    );
    assert.ok(samplesBefore > 0, `${samplesBefore} samples the day before`);
    assert.equal(day.comparison.previous.calls, realBefore + samplesBefore);
    await db.delete(calls).where(eq(calls.id, late));

    // Signed out, a member and a viewer can't remove them.
    const remove = (cookie?: string) =>
      app.request("/api/admin/mcp-analytics/samples", {
        method: "DELETE",
        headers: cookie ? { cookie } : {},
      });
    assert.equal((await remove()).status, 401);
    assert.equal((await remove(member)).status, 403);
    assert.equal((await remove(viewer)).status, 403);
    assert.equal(await counted(new Date(0), "samples"), total);
    // An admin does: every sample call and the row that adds more, audited.
    const removal = await remove(admin);
    assert.equal(removal.status, 200, await removal.clone().text());
    assert.deepEqual(await removal.json(), { removed: total });
    assert.equal(await counted(new Date(0), "samples"), 0);
    assert.equal((await marker()).length, 0);
    const [removed] = await audited("mcp_analytics.samples_removed");
    assert.ok(removed?.actorId && users.includes(removed.actorId));
    assert.deepEqual(removed?.details, { calls: total });
    // The rollups were never theirs, so they're as they were.
    const [after] = await db
      .select({ calls: sql<number>`coalesce(sum(calls), 0)::int` })
      .from(schema.mcpUsageDaily)
      .where(eq(schema.mcpUsageDaily.day, yesterday));
    assert.equal(after?.calls, rolled?.calls);
    const empty = await get<McpUsage>(
      "/api/admin/mcp-analytics/usage?range=7d",
      admin,
    );
    assert.equal(empty.sampleCalls, 0);
    assert.ok(!empty.harnesses.includes("ChatGPT"));
    // Nothing brings them back: not the upkeep, not the site patch.
    assert.equal(await topUpSampleActivity(db, at), null);
    assert.equal(
      await patch(true),
      "MCP analytics: no sample agent activity added, because it was removed before.",
    );
    assert.equal(await counted(new Date(0), "samples"), 0);

    // A removal while the upkeep tops up: whichever goes first, the other
    // waits for it, and nothing's left either way.
    await db.delete(jobRuns).where(sampleJobs);
    await installSampleActivity(db, { at });
    await db
      .delete(calls)
      .where(and(sampleIds, sql`${calls.createdAt} >= ${since}`));
    await db
      .update(jobRuns)
      .set({ lastRunAt: since })
      .where(eq(jobRuns.name, sampleActivityJob));
    const [topped, gone] = await Promise.all([
      topUpSampleActivity(db, at),
      removeSampleActivity(db, { at, actor: null }),
    ]);
    assert.ok(gone > 0);
    assert.ok(topped === null || topped === recent, `${topped} topped up`);
    assert.equal(await counted(new Date(0), "samples"), 0);
    assert.equal((await marker()).length, 0);
    assert.equal((await removedMarker()).length, 1);

    // With nothing to remove, an admin's removal still notes it, so the
    // site patch won't add them.
    await db.delete(jobRuns).where(sampleJobs);
    const none = await remove(admin);
    assert.equal(none.status, 200, await none.clone().text());
    assert.deepEqual(await none.json(), { removed: 0 });
    assert.equal((await removedMarker()).length, 1);
    assert.equal(
      await patch(true),
      "MCP analytics: no sample agent activity added, because it was removed before.",
    );
  } finally {
    await db.delete(jobRuns).where(sampleJobs);
    await db.delete(calls).where(sampleIds);
    await db.delete(calls).where(eq(calls.harness, harness));
    await db
      .delete(schema.mcpUsageDaily)
      .where(eq(schema.mcpUsageDaily.harness, harness));
    await db
      .delete(schema.mcpCallersDaily)
      .where(eq(schema.mcpCallersDaily.harness, harness));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
