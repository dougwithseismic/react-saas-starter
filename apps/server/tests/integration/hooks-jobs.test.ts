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
import { hookLimits } from "@repo/contracts";
import { and, createDatabase, eq, inArray, like, schema } from "@repo/db";
import { z } from "zod";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { createBilling } from "../../src/modules/billing/service.js";
import type { BillingGateway } from "../../src/modules/billing/stripe.js";
import {
  type AppRoutes,
  appRoute,
  defineApp,
  json,
  rateLimit,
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

/** Waits for `check` to hold, a few seconds at most. */
async function until(what: string, check: () => Promise<boolean>) {
  for (let i = 0; i < 200; i++) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.fail(`Timed out waiting for ${what}`);
}

/** The OpenAPI document as the server answers it, byte for byte. */
async function openApiText(app: {
  request: (path: string) => Response | Promise<Response>;
}) {
  const response = await app.request("/openapi.json");
  assert.equal(response.status, 200);
  return response.text();
}

test("jobs run once per due time across servers; routes and replays", {
  skip: !process.env.TEST_DATABASE_URL,
  timeout: 120_000,
}, async () => {
  const config = env();
  const { db, pool } = createDatabase(config.DATABASE_URL);
  const suffix = randomUUID().replaceAll("-", "").slice(0, 12);
  const jobNames = ["tally", "sleepy", "stubborn", "weekly"];

  // What the code saw.
  const tallies: {
    runId: string;
    dueAt: Date;
    manual: boolean;
    signal: boolean;
  }[] = [];
  let tallyBroken = false;
  let slowTally = 0;
  let blockTally: Promise<void> | null = null;
  // The stubborn job ignores its signal and ends when this does.
  let stubbornEnd: Promise<void> = Promise.resolve();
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
          if (blockTally) await blockTally;
          if (tallyBroken) throw new Error("The tally broke");
        },
      },
      // New Year's Day only, so neither falls due while the test runs.
      sleepy: {
        cron: "0 3 1 1 *",
        timeoutMs: 1_000,
        run: ({ signal }) =>
          new Promise((_resolve, reject) =>
            signal.addEventListener("abort", () => reject(signal.reason)),
          ),
      },
      stubborn: {
        cron: "0 3 1 1 *",
        timeoutMs: 1_000,
        run: () => stubbornEnd,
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
      (routes) =>
        routes.openapi(
          appRoute({
            method: "get",
            path: "/ping",
            middleware: [rateLimit({ limit: 2, windowMs: 60_000 })] as const,
            responses: {
              200: {
                description: "Anyone, twice a minute",
                content: json(z.object({ pong: z.boolean() })),
              },
            },
          }),
          (c) => c.json({ pong: true }, 200),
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

    // Two servers whose clocks disagree. One that's behind put the due time
    // back (as its first look or its schedule would), so a server ahead
    // claims a due time that already has its run: the run's insert
    // conflicts, and that server releases the lease it just took, so the
    // job isn't held for nothing. Still one run.
    await db
      .update(schema.appJobs)
      .set({ nextDueAt: new Date(boundary + 15 * fiveMinutes) })
      .where(eq(schema.appJobs.name, "tally"));
    const ahead = createAppEvents(db, {
      app: definition,
      now: () => new Date(clock + 60_000),
    });
    assert.deepEqual(await ahead.jobs.work(), { ran: 0 });
    const released = await jobRow("tally");
    assert.equal(released?.claimToken, null);
    assert.equal(released?.leaseUntil, null);
    assert.equal(
      released?.nextDueAt.toISOString(),
      new Date(boundary + 16 * fiveMinutes).toISOString(),
    );
    assert.equal((await runsOf("tally")).length, 4);
    assert.equal(tallies.length, 4);

    // Still going when it falls due again: nothing starts a second copy
    // beside it, and once it ends it runs once, late, for the due time it
    // missed.
    let endTally = () => {};
    blockTally = new Promise<void>((resolve) => {
      endTally = resolve;
    });
    clock = boundary + 16 * fiveMinutes + 1_000;
    const long = first.jobs.work();
    await until(
      "the tally to start",
      async () => (await runsOf("tally"))[0]?.status === "running",
    );
    clock = boundary + 17 * fiveMinutes + 1_000;
    assert.deepEqual(
      await Promise.all([first.jobs.work(), second.jobs.work()]),
      [{ ran: 0 }, { ran: 0 }],
      "held while it's still going",
    );
    blockTally = null;
    endTally();
    assert.deepEqual(await long, { ran: 1 });
    clock += 15_000;
    assert.equal((await second.jobs.work()).ran, 1);
    assert.equal(
      tallies.at(-1)?.dueAt.toISOString(),
      new Date(boundary + 17 * fiveMinutes).toISOString(),
    );
    assert.equal((await runsOf("tally")).length, 6);
    assert.equal(
      (await jobRow("tally"))?.nextDueAt.toISOString(),
      new Date(boundary + 18 * fiveMinutes).toISOString(),
    );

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

    // A deploy that changes a schedule. Servers with only `weekly`, on a
    // clock of their own: the old code's and the new code's.
    let deployClock = clock;
    const deployNow = () => new Date(deployClock);
    const weeklyJob = definition.job("weekly");
    assert.ok(weeklyJob);
    let movedRuns = 0;
    const older = createAppEvents(db, {
      app: defineApp({
        jobs: {
          weekly: { cron: "0 8 * * 1", timeZone: "Europe/London", run() {} },
        },
      }),
      now: deployNow,
    });
    const movedDefinition = defineApp({
      jobs: {
        weekly: {
          cron: "30 9 * * 1",
          timeZone: "Europe/London",
          run() {
            movedRuns++;
          },
        },
      },
    });
    const newer = createAppEvents(db, { app: movedDefinition, now: deployNow });
    // The row was written before the new server started: it writes its
    // own schedule at once, starting from its next due time.
    assert.deepEqual(await newer.jobs.work(), { ran: 0 });
    let weeklyRow = await jobRow("weekly");
    assert.equal(weeklyRow?.cron, "30 9 * * 1");
    assert.equal(weeklyRow?.updatedAt.toISOString(), deployNow().toISOString());
    assert.equal(
      weeklyRow?.nextDueAt.toISOString(),
      movedDefinition.job("weekly")?.nextAfter(deployNow())?.toISOString(),
    );
    // The old server, still running, leaves it alone while it's fresh and
    // says so instead of promising a next run.
    assert.deepEqual(await older.jobs.work(), { ran: 0 });
    const mismatched = (await older.jobs.overview()).jobs[0];
    assert.deepEqual(mismatched?.scheduleMismatch, {
      cron: "30 9 * * 1",
      timeZone: "Europe/London",
    });
    assert.equal(mismatched?.nextRunAt, null);
    assert.equal((await jobRow("weekly"))?.cron, "30 9 * * 1");
    // Run now (and pnpm jobs:run) runs the code, never rewrites the row.
    assert.equal(
      (await older.jobs.runNow("weekly", { wait: true })).status,
      "succeeded",
    );
    assert.equal((await jobRow("weekly"))?.cron, "30 9 * * 1");
    // 5 minutes on, the old server takes it back, so one restarted during
    // a deploy can't stop the job for good; the new one now waits.
    deployClock += 5 * 60_000;
    assert.deepEqual(await older.jobs.work(), { ran: 0 });
    weeklyRow = await jobRow("weekly");
    assert.equal(weeklyRow?.cron, "0 8 * * 1");
    assert.equal(weeklyRow?.updatedAt.toISOString(), deployNow().toISOString());
    assert.equal(
      weeklyRow?.nextDueAt.toISOString(),
      weeklyJob.nextAfter(deployNow())?.toISOString(),
    );
    assert.deepEqual(await newer.jobs.work(), { ran: 0 });
    assert.equal((await jobRow("weekly"))?.cron, "0 8 * * 1");
    assert.equal(
      (await newer.jobs.overview()).jobs[0]?.scheduleMismatch?.cron,
      "0 8 * * 1",
    );
    assert.equal(movedRuns, 0, "a mismatched job never ran on its schedule");
    assert.equal(
      (await runsOf("weekly")).filter((run) => !run.manual).length,
      1,
      "only the dead run from before",
    );

    // A job past its time limit that ignores its signal is logged as timed
    // out at once, but the job stays held until its code really ends, so
    // nothing starts a second copy meanwhile.
    let endStubborn = () => {};
    stubbornEnd = new Promise<void>((resolve) => {
      endStubborn = resolve;
    });
    const stubborn = await first.jobs.runNow("stubborn");
    assert.equal(stubborn.status, "running");
    await until(
      "the stubborn job to time out",
      async () => (await runsOf("stubborn"))[0]?.status === "timed_out",
    );
    let held = (await runsOf("stubborn"))[0];
    assert.equal(held?.stillGoing, true);
    assert.equal(held?.error, "Took longer than 1 s, its time limit");
    assert.equal(
      (await first.jobs.overview()).jobs.find((job) => job.name === "stubborn")
        ?.running,
      true,
    );
    assert.equal(
      await first.jobs.runNow("stubborn").then(
        () => 0,
        (error: { status?: number }) => error.status,
      ),
      409,
    );
    endStubborn();
    await first.settled();
    held = (await runsOf("stubborn"))[0];
    assert.equal(held?.status, "timed_out");
    assert.equal(held?.stillGoing, false);
    const freed = await jobRow("stubborn");
    assert.equal(freed?.claimToken, null);
    assert.equal(freed?.leaseUntil, null);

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
      ["GET", "/api/admin/developers/events/aev_missing"],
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
      new Date(boundary + 18 * fiveMinutes).toISOString(),
    );
    assert.equal(tally?.scheduleMismatch, null);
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
    // requireUser and requireAdmin, the role checked on the server; an
    // admin's change needs a recent passkey sign-in, as on the admin
    // routes, and is in the audit log.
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
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: null })
      .where(eq(schema.session.userId, admin.id));
    const notSteppedUp = await call("POST", "/api/app/staff", admin.cookie, {
      label: "spring sale",
    });
    assert.equal(notSteppedUp.status, 403);
    assert.equal(
      ((await notSteppedUp.json()) as { error: { code: string } }).error.code,
      "PASSKEY_SETUP_REQUIRED",
    );
    const staffAudits = () =>
      db
        .select()
        .from(schema.auditLog)
        .where(
          and(
            eq(schema.auditLog.action, "admin.request"),
            eq(schema.auditLog.actorId, admin.id),
          ),
        );
    assert.equal((await staffAudits()).length, 0, "a refusal isn't recorded");
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, admin.id));
    assert.deepEqual(
      await read(
        await call("POST", "/api/app/staff", admin.cookie, {
          label: "spring sale",
        }),
      ),
      { ok: true },
    );
    const [staffAudit] = await staffAudits();
    assert.equal(staffAudit?.targetType, "request");
    assert.deepEqual(staffAudit?.details, {
      method: "POST",
      path: "/api/app/staff",
      label: "spring sale",
    });
    // A route without requireAdmin isn't an admin request, even an
    // admin's.
    await call("POST", "/api/app/notes", admin.cookie, { title: "x" });
    assert.equal((await staffAudits()).length, 1);
    // rateLimit: twice a minute per address, then 429.
    for (let i = 0; i < 2; i++)
      assert.deepEqual(await read(await call("GET", "/api/app/ping")), {
        pong: true,
      });
    const limited = await call("GET", "/api/app/ping");
    assert.equal(limited.status, 429);
    assert.ok(Number(limited.headers.get("retry-after")) > 0);
    assert.equal((await call("GET", "/api/app/nothing-here")).status, 404);
    // In the OpenAPI document under "App", needing a session.
    const document = (await (await call("GET", "/openapi.json")).json()) as {
      paths: Record<
        string,
        Record<
          string,
          {
            tags?: string[];
            security?: unknown;
            responses?: Record<string, unknown>;
          }
        >
      >;
    };
    assert.deepEqual(document.paths["/api/app/notes"]?.post?.tags, ["App"]);
    assert.ok(document.paths["/api/app/notes"]?.post?.security);
    assert.deepEqual(document.paths["/api/app/me"]?.get?.tags, ["App"]);
    const ping = document.paths["/api/app/ping"]?.get;
    assert.ok(ping?.responses?.["429"]);
    assert.equal(ping?.security, undefined);
    assert.equal(ping?.responses?.["401"], undefined);

    // Replay an event from the outbox: its hooks run again as new runs,
    // marked replay; the first runs stay as they were. No integration hears
    // it here, so nothing else goes (outbox-deliveries.test.ts replays to
    // webhooks).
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
    // A replay names what its confirmation showed (the event's `replay`);
    // a list that isn't what the server would send to now is refused.
    const confirmed = { hooks: ["recordSignUp"], endpoints: [] };
    const changed = await call(
      "POST",
      `/api/admin/developers/events/${memberEvent}/replay`,
      admin.cookie,
      { hooks: [], endpoints: [] },
    );
    assert.equal(changed.status, 409);
    assert.match(
      ((await changed.json()) as { error: { message: string } }).error.message,
      /changed since you opened Replay/,
    );
    let replay: HookReplayResult;
    try {
      replay = await read<HookReplayResult>(
        await call(
          "POST",
          `/api/admin/developers/events/${memberEvent}/replay`,
          admin.cookie,
          confirmed,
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
        confirmed,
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
    // One replay at a time: refused while the last one's run is retrying.
    const lastReplay = (
      await db
        .select()
        .from(schema.hookRuns)
        .where(
          and(
            eq(schema.hookRuns.eventId, memberEvent),
            eq(schema.hookRuns.replay, true),
          ),
        )
    )[0];
    assert.ok(lastReplay);
    await db
      .update(schema.hookRuns)
      .set({
        status: "pending",
        nextAttemptAt: new Date(Date.now() + 60 * 60_000),
      })
      .where(eq(schema.hookRuns.id, lastReplay.id));
    const pending = await call(
      "POST",
      `/api/admin/developers/events/${memberEvent}/replay`,
      admin.cookie,
      confirmed,
    );
    assert.equal(pending.status, 409);
    assert.match(
      ((await pending.json()) as { error: { message: string } }).error.message,
      /still running or retrying/,
    );
    await db
      .update(schema.hookRuns)
      .set({ status: "succeeded" })
      .where(eq(schema.hookRuns.id, lastReplay.id));
    // And 20 at most: 2 so far, 18 more, then no more.
    await db.insert(schema.hookRuns).values(
      Array.from({ length: hookLimits.replaysPerEvent - 2 }, (_, index) => ({
        id: `hkr_cap_${suffix}_${index}`,
        eventId: memberEvent,
        eventName: "user.signed_up",
        hook: "recordSignUp",
        status: "succeeded",
        replay: true,
      })),
    );
    const capped = await call(
      "POST",
      `/api/admin/developers/events/${memberEvent}/replay`,
      admin.cookie,
      confirmed,
    );
    assert.equal(capped.status, 409);
    assert.match(
      ((await capped.json()) as { error: { message: string } }).error.message,
      /replayed 20 times/,
    );
    await db
      .delete(schema.hookRuns)
      .where(like(schema.hookRuns.id, `hkr_cap_${suffix}_%`));
    // Each replay's entry says who got it: the hooks, the integrations
    // (none here) and how many deliveries.
    const replayAudits = await db
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.action, "hook.replayed"),
          eq(schema.auditLog.targetId, memberEvent),
        ),
      );
    assert.equal(replayAudits.length, 2);
    for (const entry of replayAudits) {
      assert.equal(entry.targetType, "app_event");
      assert.deepEqual(entry.details, {
        hooks: ["recordSignUp"],
        endpoints: [],
        deliveries: 0,
      });
    }
    assert.equal(
      (
        await call(
          "POST",
          "/api/admin/developers/events/aev_missing/replay",
          admin.cookie,
          confirmed,
        )
      ).status,
      404,
    );

    // Shutdown: a run going is waited for, and nothing more is claimed.
    slowTally = 200;
    await first.jobs.runNow("tally");
    clock = boundary + 18 * fiveMinutes + 1_000;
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
    // One still going when the wait ends is told to stop and recorded as
    // failed; its due time isn't run again.
    const sleepyDue = (await jobRow("sleepy"))?.nextDueAt.toISOString();
    const cut = await second.jobs.runNow("sleepy");
    await second.drain(200);
    const cutRun = (await runsOf("sleepy")).find((run) => run.id === cut.id);
    assert.equal(cutRun?.status, "failed");
    assert.equal(cutRun?.error, "The server shut down before the job finished");
    assert.equal((await jobRow("sleepy"))?.nextDueAt.toISOString(), sleepyDue);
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
    const bare = await openApiText(app);
    const document = JSON.parse(bare) as {
      paths: Record<string, unknown>;
    };
    assert.equal(
      Object.keys(document.paths).some((path) => path.startsWith("/api/app")),
      false,
    );
    assert.equal(bare.includes('"App"'), false);
    // Routes add their own paths and nothing else: without them, the
    // document is the same byte for byte.
    const hello: AppRoutes = (routes) =>
      routes.openapi(
        appRoute({
          method: "get",
          path: "/hello",
          middleware: [requireUser] as const,
          responses: {
            200: {
              description: "Hello",
              content: json(z.object({ message: z.string() })),
            },
          },
        }),
        (c) => c.json({ message: "hello" }, 200),
      );
    const routed = createAppEvents(db, { app: defineApp({ routes: [hello] }) });
    const withRoutes = JSON.parse(
      await openApiText(server(db, config, routed).app),
    ) as { paths: Record<string, unknown> };
    assert.ok(withRoutes.paths["/api/app/hello"]);
    for (const path of Object.keys(withRoutes.paths))
      if (path.startsWith("/api/app/")) delete withRoutes.paths[path];
    assert.equal(JSON.stringify(withRoutes), JSON.stringify(document));
    assert.equal(JSON.stringify(document), bare);
    await routed.drain(1_000);
    await appEvents.drain(1_000);
  } finally {
    await pool.end();
  }
});
