import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import type {
  AppJobList,
  HookReplayResult,
  HookRunList,
  JobRun,
  JobRunList,
  OutboxEventList,
} from "@repo/contracts";
import { and, createDatabase, eq, inArray, schema } from "@repo/db";
import { z } from "zod";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { createBilling } from "../../src/modules/billing/service.js";
import type { BillingGateway } from "../../src/modules/billing/stripe.js";
import {
  appRoute,
  defineApp,
  json,
  requireAdmin,
  requireEntitlement,
  requireUser,
} from "../../src/modules/hooks/index.js";
import { createAppEvents } from "../../src/modules/hooks/service.js";

// PRD 105, part B: scheduled jobs (once per due time across servers), the
// buyer's own routes under /api/app, and replaying an event from the
// outbox. Nothing here calls Stripe or sends a webhook.

const env = () =>
  readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    STRIPE_SECRET_KEY: "sk_test_starter_jobs",
    STRIPE_WEBHOOK_SECRET: "whsec_starter_jobs_test",
    STRIPE_PRICE_PRO: "price_pro_test",
    STRIPE_PRICE_TEAM: "price_team_test",
  });

const unused = async () => {
  throw new Error("not used");
};
const gateway: BillingGateway = {
  createCustomer: unused,
  createCheckout: unused,
  createPortal: unused,
  async listInvoices() {
    return [];
  },
  async findInvoiceForPayment() {
    return null;
  },
  async invoicePromotionCodes() {
    return [];
  },
};
const analytics = { capture() {}, identify() {}, async shutdown() {} };

/** createApp with only what these tests use: auth, billing and hooks. */
function server(
  db: ReturnType<typeof createDatabase>["db"],
  config: ReturnType<typeof env>,
  appEvents: ReturnType<typeof createAppEvents>,
) {
  const auth = createAuth(db, config, analytics, undefined, [], {
    appEvents,
  });
  const billing = createBilling(db, config, {
    analytics,
    gateway,
    hooks: appEvents.hooks,
  });
  const app = createApp(
    db,
    auth,
    config,
    undefined,
    billing,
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
    appEvents,
  );
  return { auth, app };
}

test("jobs run once per due time across servers; routes and replays", {
  skip: !process.env.TEST_DATABASE_URL,
  timeout: 120_000,
}, async () => {
  const config = env();
  const { db, pool } = createDatabase(config.DATABASE_URL);
  const suffix = randomUUID().replaceAll("-", "").slice(0, 12);
  const jobNames = ["tally", "sleepy", "weekly"];

  // What the code saw.
  const tallies: {
    runId: string;
    dueAt: Date;
    manual: boolean;
    signal: boolean;
  }[] = [];
  let tallyBroken = false;
  let slowTally = 0;
  const signUps: { eventId: string; replay: boolean; attempt: number }[] = [];

  const definition = defineApp({
    hooks: {
      "user.signed_up": [
        function recordSignUp(_payload, ctx) {
          signUps.push({
            eventId: ctx.event.id,
            replay: ctx.event.replay,
            attempt: ctx.event.attempt,
          });
        },
      ],
    },
    jobs: {
      tally: {
        cron: "*/5 * * * *",
        async run(ctx) {
          tallies.push({
            runId: ctx.job.runId,
            dueAt: ctx.job.dueAt,
            manual: ctx.job.manual,
            signal: ctx.signal instanceof AbortSignal,
          });
          if (slowTally)
            await new Promise((resolve) => setTimeout(resolve, slowTally));
          if (tallyBroken) throw new Error("The tally broke");
        },
      },
      sleepy: {
        cron: "0 3 * * *",
        timeoutMs: 1_000,
        run: ({ signal }) =>
          new Promise((_resolve, reject) =>
            signal.addEventListener("abort", () => reject(signal.reason)),
          ),
      },
      weekly: { cron: "0 8 * * 1", timeZone: "Europe/London", run() {} },
    },
    routes: [
      (routes) =>
        routes.openapi(
          appRoute({
            method: "post",
            path: "/notes",
            middleware: [requireEntitlement("apiAccess")] as const,
            request: {
              body: {
                required: true,
                content: json(z.object({ title: z.string().min(1).max(40) })),
              },
            },
            responses: {
              200: {
                description: "The note, for the organisation",
                content: json(
                  z.object({ title: z.string(), organizationId: z.string() }),
                ),
              },
            },
          }),
          (c) =>
            c.json(
              {
                title: c.req.valid("json").title.toUpperCase(),
                organizationId: c.var.organizationId,
              },
              200,
            ),
        ),
      (routes) =>
        routes
          .openapi(
            appRoute({
              method: "get",
              path: "/me",
              middleware: [requireUser] as const,
              responses: {
                200: {
                  description: "Who's signed in",
                  content: json(z.object({ email: z.string() })),
                },
              },
            }),
            (c) => c.json({ email: c.var.user.email }, 200),
          )
          .openapi(
            appRoute({
              method: "post",
              path: "/staff",
              middleware: [requireAdmin] as const,
              responses: {
                200: {
                  description: "Admins only",
                  content: json(z.object({ ok: z.boolean() })),
                },
              },
            }),
            (c) => c.json({ ok: true }, 200),
          ),
    ],
  });

  // Two servers on one database, on a clock the test moves. The first
  // serves the API.
  const fiveMinutes = 5 * 60_000;
  const boundary = Math.ceil(Date.now() / fiveMinutes) * fiveMinutes;
  let clock = boundary + fiveMinutes - 60_000;
  const now = () => new Date(clock);
  const first = createAppEvents(db, { app: definition, now });
  const second = createAppEvents(db, { app: definition, now });
  const { auth, app } = server(db, config, first);

  const users: string[] = [];
  const orgs: string[] = [];
  const email = (name: string) => `${name}-${suffix}@example.com`;
  async function account(name: string) {
    const response = await auth.api.signUpEmail({
      body: {
        email: email(name),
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
        origin: config.APP_ORIGIN,
        ...(cookie ? { cookie } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  async function read<T>(response: Response, status = 200) {
    assert.equal(response.status, status, await response.clone().text());
    return (await response.json()) as T;
  }
  const runsOf = async (job: string) =>
    (await first.jobs.runs({ job }, true)).runs;
  const jobRow = async (name: string) =>
    (
      await db
        .select()
        .from(schema.appJobs)
        .where(eq(schema.appJobs.name, name))
    )[0];
  const clean = async () => {
    await db
      .delete(schema.appJobRuns)
      .where(inArray(schema.appJobRuns.job, jobNames));
    await db
      .delete(schema.appJobs)
      .where(inArray(schema.appJobs.name, jobNames));
  };

  try {
    await clean();

    // A new job first falls due at its next time, not at once.
    assert.deepEqual(
      await Promise.all([first.jobs.work(), second.jobs.work()]),
      [{ ran: 0 }, { ran: 0 }],
    );
    assert.equal(
      (await jobRow("tally"))?.nextDueAt.toISOString(),
      new Date(boundary + fiveMinutes).toISOString(),
    );

    // Two servers look at once when it falls due: it runs once, one run
    // logged, for that due time.
    clock = boundary + fiveMinutes + 20_000;
    slowTally = 150;
    const [a, b] = await Promise.all([first.jobs.work(), second.jobs.work()]);
    slowTally = 0;
    assert.equal(a.ran + b.ran, 1, "one server ran it");
    assert.equal(tallies.length, 1);
    assert.equal(
      tallies[0]?.dueAt.toISOString(),
      new Date(boundary + fiveMinutes).toISOString(),
    );
    assert.equal(tallies[0]?.manual, false);
    assert.equal(tallies[0]?.signal, true);
    let runs = await runsOf("tally");
    assert.equal(runs.length, 1);
    assert.equal(runs[0]?.status, "succeeded");
    assert.equal(runs[0]?.manual, false);
    assert.equal(runs[0]?.id, tallies[0]?.runId);
    assert.ok((runs[0]?.durationMs ?? 0) >= 100);
    // Looking again before the next due time runs nothing, on either.
    assert.deepEqual(
      await Promise.all([first.jobs.work(), second.jobs.work()]),
      [{ ran: 0 }, { ran: 0 }],
    );

    // It throws: the error and a trimmed stack are logged, it isn't
    // retried, and it runs again at its next due time.
    tallyBroken = true;
    clock = boundary + 2 * fiveMinutes + 1_000;
    assert.equal((await first.jobs.work()).ran, 1);
    runs = await runsOf("tally");
    assert.equal(runs[0]?.status, "failed");
    assert.equal(runs[0]?.error, "The tally broke");
    assert.match(runs[0]?.stack ?? "", /^Error: The tally broke\n\s+at /);
    assert.ok((runs[0]?.stack?.split("\n").length ?? 0) <= 11);
    for (let i = 0; i < 3; i++) {
      clock += 15_000;
      assert.deepEqual(
        await Promise.all([first.jobs.work(), second.jobs.work()]),
        [{ ran: 0 }, { ran: 0 }],
        "no retry before its next due time",
      );
    }
    assert.equal(tallies.length, 2);
    tallyBroken = false;
    clock = boundary + 3 * fiveMinutes + 1_000;
    assert.equal((await second.jobs.work()).ran, 1);
    assert.equal((await runsOf("tally"))[0]?.status, "succeeded");

    // Every server was down for an hour: one run on start, for the latest
    // due time, not one for each it missed.
    clock = boundary + 15 * fiveMinutes + 30_000;
    const fresh = createAppEvents(db, { app: definition, now });
    assert.equal((await fresh.jobs.work()).ran, 1);
    assert.equal(
      tallies.at(-1)?.dueAt.toISOString(),
      new Date(boundary + 15 * fiveMinutes).toISOString(),
    );
    assert.equal(
      (await jobRow("tally"))?.nextDueAt.toISOString(),
      new Date(boundary + 16 * fiveMinutes).toISOString(),
    );
    assert.equal((await runsOf("tally")).length, 4);

    // A run whose server died (its lease ran out) is marked failed, and
    // the job is free again.
    const [dead] = await db
      .insert(schema.appJobRuns)
      .values({
        id: `jbr_dead_${suffix}`,
        job: "weekly",
        dueAt: new Date(boundary),
        startedAt: new Date(boundary),
        leaseUntil: new Date(Date.now() - 1_000),
      })
      .returning();
    await first.jobs.work();
    const [swept] = await db
      .select()
      .from(schema.appJobRuns)
      .where(eq(schema.appJobRuns.id, dead?.id ?? ""));
    assert.equal(swept?.status, "failed");
    assert.match(swept?.error ?? "", /server stopped/);

    // A job past its time limit is stopped and logged as timed out.
    const timedOut = await first.jobs.runNow("sleepy", { wait: true });
    assert.equal(timedOut.status, "timed_out");
    assert.equal(timedOut.manual, true);
    assert.equal(timedOut.error, "Took longer than 1 s, its time limit");

    // Admin → Developers: who may read and run them.
    assert.equal((await call("GET", "/api/admin/developers/jobs")).status, 401);
    const member = await account("jobs-member");
    const viewer = await account("jobs-viewer");
    const admin = await account("jobs-admin");
    await db
      .update(schema.user)
      .set({ role: "viewer" })
      .where(eq(schema.user.id, viewer.id));
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, admin.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, admin.id));
    for (const [method, path] of [
      ["GET", "/api/admin/developers/jobs"],
      ["GET", "/api/admin/developers/jobs/runs"],
      ["POST", "/api/admin/developers/jobs/tally/run"],
      ["GET", "/api/admin/developers/events"],
      ["POST", "/api/admin/developers/events/aev_missing/replay"],
    ] as const)
      assert.equal(
        (await call(method, path, member.cookie)).status,
        403,
        `${method} ${path}`,
      );
    for (const path of [
      "/api/admin/developers/jobs/tally/run",
      "/api/admin/developers/events/aev_missing/replay",
    ])
      assert.equal(
        (await call("POST", path, viewer.cookie)).status,
        403,
        `viewers can't ${path}`,
      );

    const overview = await read<AppJobList>(
      await call("GET", "/api/admin/developers/jobs", viewer.cookie),
    );
    const tally = overview.jobs.find((job) => job.name === "tally");
    assert.deepEqual(
      overview.jobs.map((job) => job.name),
      jobNames,
    );
    assert.equal(tally?.schedule, "Every 5 minutes (UTC)");
    assert.equal(
      tally?.nextRunAt,
      new Date(boundary + 16 * fiveMinutes).toISOString(),
    );
    assert.equal(tally?.lastRun?.status, "succeeded");
    assert.equal(tally?.failures, 1);
    assert.equal(tally?.running, false);
    const weekly = overview.jobs.find((job) => job.name === "weekly");
    assert.equal(weekly?.timeZone, "Europe/London");
    assert.match(weekly?.schedule ?? "", /08:00.*Monday.*\(Europe\/London\)/);
    // Viewers read the log without errors or stacks; admins get them.
    const viewed = await read<JobRunList>(
      await call(
        "GET",
        "/api/admin/developers/jobs/runs?job=tally&status=failed",
        viewer.cookie,
      ),
    );
    assert.equal(viewed.runs.length, 1);
    assert.equal(viewed.runs[0]?.error, null);
    assert.equal(viewed.runs[0]?.stack, null);
    const full = await read<JobRunList>(
      await call(
        "GET",
        "/api/admin/developers/jobs/runs?job=tally&status=failed",
        admin.cookie,
      ),
    );
    assert.equal(full.runs[0]?.error, "The tally broke");

    // Run now: one run, marked manual, and the schedule doesn't move.
    const before = (await jobRow("tally"))?.nextDueAt.toISOString();
    const started = await read<JobRun>(
      await call("POST", "/api/admin/developers/jobs/tally/run", admin.cookie),
      201,
    );
    assert.equal(started.manual, true);
    assert.equal(started.job, "tally");
    await first.settled();
    const manual = (await runsOf("tally")).find((run) => run.id === started.id);
    assert.equal(manual?.status, "succeeded");
    assert.equal(manual?.manual, true);
    assert.equal(tallies.at(-1)?.manual, true);
    assert.equal((await jobRow("tally"))?.nextDueAt.toISOString(), before);
    assert.equal(
      (await call("POST", "/api/admin/developers/jobs/nope/run", admin.cookie))
        .status,
      404,
    );
    const [audited] = await db
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.action, "job.run_now"),
          eq(schema.auditLog.actorId, admin.id),
        ),
      );
    assert.equal(audited?.targetType, "app_job");
    assert.equal(audited?.targetId, "tally");
    // While it's running, Run now says so instead of running it twice.
    slowTally = 300;
    await read<JobRun>(
      await call("POST", "/api/admin/developers/jobs/tally/run", admin.cookie),
      201,
    );
    assert.equal(
      (await call("POST", "/api/admin/developers/jobs/tally/run", admin.cookie))
        .status,
      409,
    );
    await first.settled();
    slowTally = 0;

    // The buyer's routes: requireEntitlement, by the active organisation's
    // plan as billing reads it, with the body checked by its schema.
    assert.equal(
      (await call("POST", "/api/app/notes", undefined, { title: "x" })).status,
      401,
    );
    assert.equal(
      (await call("POST", "/api/app/notes", member.cookie, { title: "x" }))
        .status,
      403,
      "no active organisation",
    );
    const workspace = await read<{ id: string }>(
      await call("POST", "/api/auth/organization/create", member.cookie, {
        name: "Member's",
        slug: `jobs-member-${suffix}`,
      }),
    );
    orgs.push(workspace.id);
    await read(
      await call("POST", "/api/auth/organization/set-active", member.cookie, {
        organizationId: workspace.id,
      }),
    );
    const refused = await call("POST", "/api/app/notes", member.cookie, {
      title: "first",
    });
    assert.equal(refused.status, 403, "the free plan has no API access");
    assert.equal(
      ((await refused.json()) as { error: { code: string } }).error.code,
      "UPGRADE_REQUIRED",
    );
    await db.insert(schema.subscriptions).values({
      id: `sub_${suffix}`,
      organizationId: workspace.id,
      stripeCustomerId: `cus_${suffix}`,
      plan: "pro",
      status: "active",
      stripeEventAt: new Date(),
    });
    assert.deepEqual(
      await read(
        await call("POST", "/api/app/notes", member.cookie, {
          title: "first",
        }),
      ),
      { title: "FIRST", organizationId: workspace.id },
    );
    assert.equal(
      (await call("POST", "/api/app/notes", member.cookie, { title: "" }))
        .status,
      400,
      "the body is checked before the handler",
    );
    // Someone else's organisation, set active by hand, is refused.
    const stranger = await account("jobs-stranger");
    await db
      .update(schema.session)
      .set({ activeOrganizationId: workspace.id })
      .where(eq(schema.session.userId, stranger.id));
    assert.equal(
      (await call("POST", "/api/app/notes", stranger.cookie, { title: "x" }))
        .status,
      403,
    );
    // requireUser and requireAdmin, the role checked on the server.
    assert.equal((await call("GET", "/api/app/me")).status, 401);
    assert.deepEqual(
      await read(await call("GET", "/api/app/me", member.cookie)),
      { email: email("jobs-member") },
    );
    assert.equal(
      (await call("POST", "/api/app/staff", member.cookie)).status,
      403,
    );
    assert.equal(
      (await call("POST", "/api/app/staff", viewer.cookie)).status,
      403,
    );
    assert.deepEqual(
      await read(await call("POST", "/api/app/staff", admin.cookie)),
      { ok: true },
    );
    assert.equal((await call("GET", "/api/app/nothing-here")).status, 404);
    // In the OpenAPI document under "App", needing a session.
    const document = (await (await call("GET", "/openapi.json")).json()) as {
      paths: Record<
        string,
        Record<string, { tags?: string[]; security?: unknown }>
      >;
    };
    assert.deepEqual(document.paths["/api/app/notes"]?.post?.tags, ["App"]);
    assert.ok(document.paths["/api/app/notes"]?.post?.security);
    assert.deepEqual(document.paths["/api/app/me"]?.get?.tags, ["App"]);

    // Replay an event from the outbox: its hooks run again as new runs,
    // marked replay; the first runs stay as they were; no webhook goes.
    await first.settled();
    const memberEvent = signUps.find((seen) => !seen.replay)?.eventId;
    assert.ok(memberEvent, "the sign-ups raised events");
    const outbox = await read<OutboxEventList>(
      await call(
        "GET",
        "/api/admin/developers/events?event=user.signed_up",
        viewer.cookie,
      ),
    );
    const listed = outbox.events.find((event) => event.id === memberEvent);
    assert.equal(listed?.runs.succeeded, 1);
    assert.equal(listed?.replays, 0);
    const firstRuns = await db
      .select()
      .from(schema.hookRuns)
      .where(eq(schema.hookRuns.eventId, memberEvent));
    const webhooksBefore = await db.$count(schema.webhookEvents);
    const deliveriesBefore = await db.$count(schema.webhookDeliveries);
    const fetched: string[] = [];
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (input: string | URL | Request) => {
      fetched.push(String(input instanceof Request ? input.url : input));
      return new Response("{}");
    }) as typeof fetch;
    let replay: HookReplayResult;
    try {
      replay = await read<HookReplayResult>(
        await call(
          "POST",
          `/api/admin/developers/events/${memberEvent}/replay`,
          admin.cookie,
        ),
        201,
      );
      await first.settled();
    } finally {
      globalThis.fetch = realFetch;
    }
    assert.equal(replay.eventId, memberEvent);
    assert.equal(replay.runs.length, 1);
    assert.equal(replay.runs[0]?.replay, true);
    assert.equal(replay.runs[0]?.hook, "recordSignUp");
    const replayed = signUps.filter(
      (seen) => seen.eventId === memberEvent && seen.replay,
    );
    assert.equal(replayed.length, 1);
    assert.equal(replayed[0]?.attempt, 1);
    const afterRuns = await db
      .select()
      .from(schema.hookRuns)
      .where(eq(schema.hookRuns.eventId, memberEvent));
    assert.equal(afterRuns.length, firstRuns.length + 1);
    for (const run of firstRuns)
      assert.deepEqual(
        afterRuns.find((row) => row.id === run.id),
        run,
        "the first run is untouched",
      );
    assert.equal(afterRuns.find((row) => row.replay)?.status, "succeeded");
    assert.equal(await db.$count(schema.webhookEvents), webhooksBefore);
    assert.equal(await db.$count(schema.webhookDeliveries), deliveriesBefore);
    assert.deepEqual(fetched, [], "nothing was sent anywhere");
    const replayRuns = await read<HookRunList>(
      await call(
        "GET",
        "/api/admin/developers/runs?event=user.signed_up",
        admin.cookie,
      ),
    );
    assert.equal(
      replayRuns.runs.find((run) => run.id === replay.runs[0]?.id)?.replay,
      true,
    );
    // A second replay is another run; the outbox counts them.
    await read<HookReplayResult>(
      await call(
        "POST",
        `/api/admin/developers/events/${memberEvent}/replay`,
        admin.cookie,
      ),
      201,
    );
    await first.settled();
    const recount = await read<OutboxEventList>(
      await call(
        "GET",
        "/api/admin/developers/events?event=user.signed_up",
        admin.cookie,
      ),
    );
    assert.equal(
      recount.events.find((event) => event.id === memberEvent)?.replays,
      2,
    );
    const [replayAudit] = await db
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.action, "hook.replayed"),
          eq(schema.auditLog.targetId, memberEvent),
        ),
      );
    assert.equal(replayAudit?.targetType, "app_event");
    assert.equal(
      (
        await call(
          "POST",
          "/api/admin/developers/events/aev_missing/replay",
          admin.cookie,
        )
      ).status,
      404,
    );

    // Shutdown: a run going is waited for, and nothing more is claimed.
    slowTally = 200;
    await first.jobs.runNow("tally");
    clock = boundary + 16 * fiveMinutes + 1_000;
    await first.drain(5_000);
    slowTally = 0;
    assert.equal((await runsOf("tally"))[0]?.status, "succeeded");
    assert.deepEqual(await first.jobs.work(), { ran: 0 });
    assert.equal(
      await first.jobs.runNow("tally").then(
        () => 0,
        (error: { status?: number }) => error.status,
      ),
      409,
    );
  } finally {
    await Promise.all([first.settled(), second.settled()]);
    await clean();
    if (orgs.length)
      await db
        .delete(schema.organization)
        .where(inArray(schema.organization.id, orgs));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});

test("with no jobs or routes, nothing is scheduled or mounted", {
  skip: !process.env.TEST_DATABASE_URL,
  timeout: 30_000,
}, async () => {
  const config = env();
  const { db, pool } = createDatabase(config.DATABASE_URL);
  try {
    const appEvents = createAppEvents(db, { app: defineApp() });
    const before = await db.$count(schema.appJobs);
    assert.deepEqual(await appEvents.jobs.work(), { ran: 0 });
    assert.deepEqual(await appEvents.jobs.overview(), { jobs: [] });
    assert.equal(await db.$count(schema.appJobs), before);
    const { app } = server(db, config, appEvents);
    assert.equal((await app.request("/api/app/notes")).status, 404);
    const document = (await (await app.request("/openapi.json")).json()) as {
      paths: Record<string, unknown>;
      tags?: { name: string }[];
    };
    assert.equal(
      Object.keys(document.paths).some((path) => path.startsWith("/api/app")),
      false,
    );
    await appEvents.drain(1_000);
  } finally {
    await pool.end();
  }
});
