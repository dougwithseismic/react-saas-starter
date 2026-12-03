import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  type AppEventPayload,
  appEvents as catalogue,
  type DevelopersOverview,
  type HookRunDetail,
  type HookRunList,
  type HookTestResult,
  hookLimits,
} from "@repo/contracts";
import { createDatabase, eq, inArray, like, schema, sql } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { createBilling } from "../../src/modules/billing/service.js";
import type { BillingGateway } from "../../src/modules/billing/stripe.js";
import { defineApp } from "../../src/modules/hooks/index.js";
import { createAppEvents } from "../../src/modules/hooks/service.js";

// PRD 105: the buyer's hooks and guards. Hooks run from an outbox after the
// change is saved, retried with backoff; guards run inside Better Auth's
// own sign-up hook and can refuse it. Nothing here calls Stripe or an email provider.

const stripeSecret = "whsec_starter_hooks_test";
function stripeSignature(payload: string) {
  const timestamp = Math.floor(Date.now() / 1000);
  const digest = createHmac("sha256", stripeSecret)
    .update(`${timestamp}.${payload}`)
    .digest("hex");
  return `t=${timestamp},v1=${digest}`;
}

async function waitFor<T>(
  check: () => Promise<T | undefined | null | false> | T | undefined | null,
  what: string,
  ms = 5_000,
): Promise<T> {
  const until = Date.now() + ms;
  for (;;) {
    const value = await check();
    if (value) return value as T;
    if (Date.now() > until) throw new Error(`Timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

test("hooks run after the change, retry, and guards refuse", {
  skip: !process.env.TEST_DATABASE_URL,
  timeout: 120_000,
}, async () => {
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    STRIPE_SECRET_KEY: "sk_test_starter_hooks",
    STRIPE_WEBHOOK_SECRET: stripeSecret,
    STRIPE_PRICE_PRO: "price_pro_test",
    STRIPE_PRICE_TEAM: "price_team_test",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const suffix = randomUUID().replaceAll("-", "").slice(0, 12);

  // What the hooks saw.
  const signUps: {
    payload: AppEventPayload<"user.signed_up">;
    saved: boolean;
    attempt: number;
    test: boolean;
    eventId: string;
  }[] = [];
  const firstPayments: AppEventPayload<"payment.first">[] = [];
  const invoices: AppEventPayload<"invoice.paid">[] = [];
  const organisations: AppEventPayload<"organization.created">[] = [];
  const published: string[] = [];
  let flakyFixed = false;

  const app = defineApp({
    hooks: {
      "user.signed_up": [
        async function recordSignUp(payload, ctx) {
          const [row] = await ctx.db
            .select({ id: schema.user.id })
            .from(schema.user)
            .where(eq(schema.user.id, payload.user.id));
          signUps.push({
            payload,
            saved: Boolean(row),
            attempt: ctx.event.attempt,
            test: ctx.event.test,
            eventId: ctx.event.id,
          });
        },
        {
          name: "flaky",
          timeoutMs: 2_000,
          async run({ user }) {
            if (user.email.startsWith("flaky") && !flakyFixed)
              throw new Error("The provider said no");
          },
        },
      ],
      "payment.first": [
        function firstPayment(payload) {
          firstPayments.push(payload);
        },
      ],
      "invoice.paid": [
        function invoicePaid(payload) {
          invoices.push(payload);
        },
      ],
      "organization.created": [
        function organisationCreated(payload) {
          organisations.push(payload);
        },
      ],
      "page.published": [
        function pagePublished(payload) {
          published.push(payload.page.id);
        },
      ],
    },
    guards: {
      async beforeSignUp({ email }) {
        if (email.startsWith("refused"))
          return { allow: false, message: "Only our team's addresses, sorry." };
        if (email.startsWith("broken")) throw new Error("the guard has a bug");
        if (email.startsWith("slow"))
          await new Promise((resolve) => setTimeout(resolve, 6_000));
        return { allow: true };
      },
      beforeOrganizationCreate: ({ name }) =>
        name.startsWith("Blocked")
          ? { allow: false, message: "Ask us for a workspace." }
          : { allow: true },
    },
  });

  // Real time, until the retries step through the schedule.
  let clock: number | null = null;
  const appEvents = createAppEvents(db, {
    app,
    now: () => new Date(clock ?? Date.now()),
  });
  const analytics = { capture() {}, identify() {}, async shutdown() {} };
  const auth = createAuth(db, env, analytics, undefined, [], { appEvents });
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
  const billing = createBilling(db, env, {
    analytics,
    gateway,
    hooks: appEvents.hooks,
  });
  const server = createApp(
    db,
    auth,
    env,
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

  const users: string[] = [];
  const orgs: string[] = [];
  const stripeEvents: string[] = [];
  const webhookMarkers: string[] = [];
  const email = (name: string) => `${name}-${suffix}@example.com`;
  async function signUp(name: string) {
    return auth.api.signUpEmail({
      body: {
        email: email(name),
        name,
        password: "correct-horse-battery-staple",
      },
      asResponse: true,
    });
  }
  async function account(name: string) {
    const response = await signUp(name);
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
    server.request(path, {
      method,
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        ...(cookie ? { cookie } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  async function json<T>(response: Response, status = 200) {
    assert.equal(response.status, status, await response.clone().text());
    return (await response.json()) as T;
  }
  const runsOf = async (cookie: string, query = "") =>
    (
      await json<HookRunList>(
        await call("GET", `/api/admin/developers/runs${query}`, cookie),
      )
    ).runs;
  const runOf = async (cookie: string, id: string) =>
    json<HookRunDetail>(
      await call("GET", `/api/admin/developers/runs/${id}`, cookie),
    );
  const reset = async () => {
    await db.delete(schema.appEvents);
    await db.delete(schema.guardRuns);
  };

  try {
    await reset();

    // Who may open it: admins, and viewers to read.
    assert.equal(
      (await call("GET", "/api/admin/developers/hooks")).status,
      401,
    );
    const member = await account("hooks-member");
    const viewer = await account("hooks-viewer");
    const admin = await account("hooks-admin");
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
    for (const [method, path, body] of [
      ["GET", "/api/admin/developers/hooks"],
      ["GET", "/api/admin/developers/runs"],
      ["GET", "/api/admin/developers/runs/hkr_missing"],
      ["POST", "/api/admin/developers/runs/hkr_missing/retry"],
      ["POST", "/api/admin/developers/test", { event: "user.signed_up" }],
    ] as const)
      assert.equal(
        (await call(method, path, member.cookie, body)).status,
        403,
        `${method} ${path}`,
      );
    assert.equal(
      (
        await call("POST", "/api/admin/developers/test", viewer.cookie, {
          event: "user.signed_up",
        })
      ).status,
      403,
      "viewers can't send a test",
    );

    // A sign-up runs its hooks once, after the account is saved.
    await appEvents.settled();
    signUps.length = 0;
    const ada = await account("ada");
    await waitFor(() => signUps.length === 1, "the sign-up hook");
    await appEvents.settled();
    const [seen] = signUps;
    assert.ok(seen);
    assert.equal(seen.saved, true, "the account was saved before the hook");
    assert.equal(seen.payload.user.id, ada.id);
    assert.equal(seen.payload.user.email, email("ada"));
    assert.equal(seen.attempt, 1);
    assert.equal(seen.test, false);
    const adaRuns = (
      await runsOf(admin.cookie, "?event=user.signed_up")
    ).filter((run) => run.eventId === seen.eventId);
    assert.deepEqual(
      adaRuns.map((run) => [run.hook, run.status, run.attemptCount]).sort(),
      [
        ["flaky", "succeeded", 1],
        ["recordSignUp", "succeeded", 1],
      ],
    );
    const overview = await json<DevelopersOverview>(
      await call("GET", "/api/admin/developers/hooks", admin.cookie),
    );
    const signedUp = overview.events.find(
      (event) => event.name === "user.signed_up",
    );
    assert.deepEqual(
      signedUp?.hooks.map((hook) => [hook.name, hook.timeoutMs]),
      [
        ["recordSignUp", hookLimits.defaultTimeoutMs],
        ["flaky", 2_000],
      ],
    );
    assert.equal(signedUp?.webhook, true);
    assert.equal(signedUp?.hooks[0]?.lastRun?.status, "succeeded");
    assert.equal(
      overview.events.find((event) => event.name === "enquiry.received")?.hooks
        .length,
      0,
    );

    // A hook that throws keeps the sign-up and is retried on schedule.
    const flaky = await account("flaky");
    const failing = await waitFor(async () => {
      const [run] = (await runsOf(admin.cookie, "?hook=flaky")).filter(
        (each) => each.attemptCount === 1 && each.status === "pending",
      );
      return run && !run.running ? run : null;
    }, "the first failed attempt");
    const [kept] = await db
      .select({ id: schema.user.id })
      .from(schema.user)
      .where(eq(schema.user.id, flaky.id));
    assert.ok(kept, "the sign-up stands");
    for (let tried = 1; tried < hookLimits.attempts; tried++) {
      const current = await runOf(admin.cookie, failing.id);
      const last = current.attempts.at(-1);
      assert.ok(last && current.nextAttemptAt);
      assert.equal(last.outcome, "failed");
      assert.equal(last.error, "The provider said no");
      assert.match(String(last.stack), /The provider said no/);
      assert.equal(
        Date.parse(current.nextAttemptAt) - Date.parse(last.createdAt),
        hookLimits.retryDelaysMs[tried - 1],
        `the wait after attempt ${tried}`,
      );
      // Not due yet: nothing runs.
      clock = Date.parse(current.nextAttemptAt) - 1_000;
      assert.equal((await appEvents.work()).due, 0);
      clock = Date.parse(current.nextAttemptAt);
      assert.equal((await appEvents.work()).due, 1);
    }
    clock = null;
    const gaveUp = await runOf(admin.cookie, failing.id);
    assert.equal(gaveUp.status, "failed");
    assert.equal(gaveUp.nextAttemptAt, null);
    assert.deepEqual(
      gaveUp.attempts.map((attempt) => [attempt.attempt, attempt.manual]),
      [1, 2, 3, 4, 5, 6, 7, 8].map((attempt) => [attempt, false]),
    );
    assert.equal(gaveUp.canRetry, true);
    assert.equal(gaveUp.payload?.user && typeof gaveUp.payload.user, "object");
    // Viewers see the run, but no payload or errors.
    const masked = await runOf(viewer.cookie, failing.id);
    assert.equal(masked.payload, null);
    assert.equal(masked.attempts[0]?.error, null);
    assert.equal(masked.attempts[0]?.stack, null);
    const failures = await json<DevelopersOverview>(
      await call("GET", "/api/admin/developers/hooks", admin.cookie),
    );
    assert.equal(
      failures.events
        .find((event) => event.name === "user.signed_up")
        ?.hooks.find((hook) => hook.name === "flaky")?.failures,
      1,
    );

    // Retry now: one more attempt, marked manual; a success ends the run.
    flakyFixed = true;
    const retried = await json<HookRunDetail>(
      await call(
        "POST",
        `/api/admin/developers/runs/${failing.id}/retry`,
        admin.cookie,
      ),
    );
    assert.equal(retried.running, true);
    await appEvents.settled();
    const fixed = await runOf(admin.cookie, failing.id);
    assert.equal(fixed.status, "succeeded");
    assert.equal(fixed.attempts.length, 9);
    assert.equal(fixed.attempts.at(-1)?.manual, true);
    assert.equal(fixed.attempts.at(-1)?.outcome, "succeeded");
    assert.equal(fixed.canRetry, false);
    assert.equal(
      (
        await call(
          "POST",
          `/api/admin/developers/runs/${failing.id}/retry`,
          admin.cookie,
        )
      ).status,
      409,
      "a run that succeeded isn't retried",
    );
    const [audited] = await db
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.action, "hook.retried"))
      .orderBy(sql`${schema.auditLog.createdAt} desc`)
      .limit(1);
    assert.equal(audited?.targetId, failing.id);
    assert.equal(audited?.targetLabel, "flaky on user.signed_up");

    // Send a test event: the sample, at each hook, marked as a test.
    signUps.length = 0;
    const sent = await json<HookTestResult>(
      await call("POST", "/api/admin/developers/test", admin.cookie, {
        event: "user.signed_up",
      }),
      201,
    );
    assert.equal(sent.runs.length, 2);
    assert.ok(sent.runs.every((run) => run.test));
    await waitFor(() => signUps.length === 1, "the test event");
    await appEvents.settled();
    assert.equal(signUps[0]?.test, true);
    assert.deepEqual(signUps[0]?.payload, catalogue["user.signed_up"].sample);
    const tested = await runsOf(admin.cookie, "?event=user.signed_up");
    assert.ok(
      tested
        .filter((run) => run.eventId === sent.eventId)
        .every((run) => run.test && run.status === "succeeded"),
    );
    assert.equal(
      (
        await call("POST", "/api/admin/developers/test", admin.cookie, {
          event: "enquiry.received",
        })
      ).status,
      400,
      "no hook runs on it",
    );

    // beforeSignUp says no: its message, and no user.
    const refused = await signUp("refused");
    assert.equal(refused.status, 400);
    assert.deepEqual(
      (await refused.json()) as { message: string; code: string },
      { code: "SIGN_UP_REFUSED", message: "Only our team's addresses, sorry." },
    );
    // A guard that throws, or takes over 5 seconds, refuses plainly.
    const broken = await signUp("broken");
    assert.equal(broken.status, 400);
    assert.equal(
      ((await broken.json()) as { message: string }).message,
      "Sign-up is paused, try again shortly",
    );
    const startedSlow = Date.now();
    const slow = await signUp("slow");
    assert.equal(slow.status, 400);
    assert.equal(
      ((await slow.json()) as { message: string }).message,
      "Sign-up is paused, try again shortly",
    );
    assert.ok(Date.now() - startedSlow < 5_900, "it didn't wait for the guard");
    const strays = await db
      .select({ id: schema.user.id })
      .from(schema.user)
      .where(
        inArray(schema.user.email, [
          email("refused"),
          email("broken"),
          email("slow"),
        ]),
      );
    assert.equal(strays.length, 0, "no user for a refused sign-up");
    const guarded = await db
      .select()
      .from(schema.guardRuns)
      .orderBy(schema.guardRuns.createdAt);
    assert.deepEqual(
      guarded.map((row) => [row.guard, row.outcome, row.error]),
      [
        ["beforeSignUp", "refused", null],
        ["beforeSignUp", "failed", "the guard has a bug"],
        ["beforeSignUp", "failed", "Took longer than 5 s, its time limit"],
      ],
    );
    assert.equal(
      (guarded[0]?.input as { email?: string } | undefined)?.email,
      email("refused"),
    );
    assert.equal("ip" in ((guarded[0]?.input ?? {}) as object), false);
    const guards = await json<DevelopersOverview>(
      await call("GET", "/api/admin/developers/hooks", viewer.cookie),
    );
    const signUpGuard = guards.guards.find(
      (guard) => guard.name === "beforeSignUp",
    );
    assert.equal(signUpGuard?.registered, true);
    assert.equal(signUpGuard?.refusals, 1);
    assert.equal(signUpGuard?.failures, 2);
    assert.equal(signUpGuard?.recent[0]?.error, null, "viewers see no error");
    assert.equal(signUpGuard?.recent[0]?.input, null);

    // Organisations: the guard, and the event once one is made.
    const blocked = await call(
      "POST",
      "/api/auth/organization/create",
      ada.cookie,
      { name: "Blocked Co", slug: `blocked-${suffix}` },
    );
    assert.equal(blocked.status, 403);
    assert.match(await blocked.text(), /Ask us for a workspace/);
    const made = await json<{ id: string }>(
      await call("POST", "/api/auth/organization/create", ada.cookie, {
        name: "Ada Ltd",
        slug: `ada-${suffix}`,
      }),
    );
    orgs.push(made.id);
    await waitFor(() => organisations.length === 1, "organization.created");
    assert.equal(organisations[0]?.organization.id, made.id);
    assert.equal(organisations[0]?.createdBy.id, ada.id);

    // Billing, from Stripe's signed webhook only: every paid invoice, and
    // the first payment once per organisation.
    const fixture = readFileSync(
      new URL("../fixtures/stripe/invoice.paid.json", import.meta.url),
      "utf8",
    );
    for (const key of ["first", "second"]) {
      const event = JSON.parse(
        fixture
          .replaceAll("{{suffix}}", `appevents_${key}_${suffix}`)
          .replaceAll("{{organizationId}}", made.id)
          .replaceAll("{{userId}}", ada.id),
      );
      stripeEvents.push(event.id);
      const body = JSON.stringify(event);
      const response = await server.request("/api/billing/webhook", {
        method: "POST",
        headers: { "stripe-signature": stripeSignature(body) },
        body,
      });
      assert.equal(response.status, 200, await response.clone().text());
    }
    await waitFor(() => invoices.length === 2, "both invoices");
    await appEvents.settled();
    assert.equal(firstPayments.length, 1, "the second invoice isn't first");
    assert.deepEqual(firstPayments[0]?.organization, {
      id: made.id,
      name: "Ada Ltd",
    });
    assert.equal(firstPayments[0]?.invoice.amount, 1900);

    // A change that rolls back runs no hook.
    await appEvents.settled();
    const before = await db
      .select({ id: schema.appEvents.id })
      .from(schema.appEvents);
    const pageId = `page-hooks-${suffix}`;
    await assert.rejects(
      db.transaction(async (tx) => {
        await appEvents.pagePublished(
          tx,
          { id: pageId, slug: "rolled", title: "Rolled", publishedAt: null },
          admin.id,
        );
        await appEvents.hooks.invoicePaid[0]?.(
          {
            eventId: `evt_rolled_${suffix}`,
            invoiceId: `in_rolled_${suffix}`,
            organizationId: `org-rolled-${suffix}`,
            stripeCustomerId: "cus_rolled",
            subscriptionId: null,
            plan: "pro",
            amountPaid: 1900,
            tax: 0,
            currency: "usd",
            billingReason: "subscription_create",
            paidAt: new Date(),
          },
          tx,
          { afterCommit() {} },
        );
        throw new Error("the change failed");
      }),
      /the change failed/,
    );
    await new Promise((resolve) => setTimeout(resolve, 1_200));
    await appEvents.work();
    await appEvents.settled();
    const after = await db
      .select({ id: schema.appEvents.id })
      .from(schema.appEvents);
    assert.equal(after.length, before.length, "no event was saved");
    assert.deepEqual(published, []);
    assert.equal(
      (
        await db
          .select()
          .from(schema.appEvents)
          .where(eq(schema.appEvents.key, `payment.first:org-rolled-${suffix}`))
      ).length,
      0,
    );
    // The same change, committed, runs it.
    await db.transaction((tx) =>
      appEvents.pagePublished(
        tx,
        { id: pageId, slug: "kept", title: "Kept", publishedAt: new Date() },
        admin.id,
      ),
    );
    await waitFor(() => published.length === 1, "page.published");
    await appEvents.settled();

    // An organisation webhooks marked as paid on an older server, after
    // the backfill ran, doesn't get payment.first again. Webhooks marking
    // this same invoice, earlier in its transaction, doesn't stop it.
    const paidInvoice = (organizationId: string, invoiceId: string) => ({
      eventId: `evt_${invoiceId}`,
      invoiceId,
      organizationId,
      stripeCustomerId: "cus_marked",
      subscriptionId: null,
      plan: "pro" as const,
      amountPaid: 1900,
      tax: 0,
      currency: "usd",
      billingReason: "subscription_cycle",
      paidAt: new Date(),
    });
    const markPaid = (
      runner: Pick<typeof db, "insert">,
      organizationId: string,
      invoiceId: string,
    ) => {
      webhookMarkers.push(`payment.first:${organizationId}`);
      return runner.insert(schema.webhookEvents).values({
        id: `evt_marker_${invoiceId}`,
        type: "payment.first",
        key: `payment.first:${organizationId}`,
        payload: {
          id: `evt_marker_${invoiceId}`,
          type: "payment.first",
          created: 0,
          data: { invoice: { id: invoiceId } },
        },
      });
    };
    const firstPaymentRaised = async (organizationId: string) =>
      (
        await db
          .select({ id: schema.appEvents.id })
          .from(schema.appEvents)
          .where(eq(schema.appEvents.key, `payment.first:${organizationId}`))
      ).length;
    const paidOnOlder = `org-older-${suffix}`;
    await markPaid(db, paidOnOlder, `in_older_${suffix}`);
    await db.transaction(async (tx) => {
      await appEvents.hooks.invoicePaid[0]?.(
        paidInvoice(paidOnOlder, `in_newer_${suffix}`),
        tx,
        { afterCommit() {} },
      );
    });
    assert.equal(await firstPaymentRaised(paidOnOlder), 0);
    const paidNow = `org-now-${suffix}`;
    await db.transaction(async (tx) => {
      await markPaid(tx, paidNow, `in_now_${suffix}`);
      await appEvents.hooks.invoicePaid[0]?.(
        paidInvoice(paidNow, `in_now_${suffix}`),
        tx,
        { afterCommit() {} },
      );
    });
    assert.equal(await firstPaymentRaised(paidNow), 1);
    await db
      .delete(schema.appEvents)
      .where(eq(schema.appEvents.key, `payment.first:${paidNow}`));

    // Two workers on one database: every run runs once.
    const counted = new Map<string, number>();
    const together = defineApp({
      hooks: {
        "experiment.finished": [
          async function countRuns(_payload, ctx) {
            counted.set(ctx.event.id, (counted.get(ctx.event.id) ?? 0) + 1);
            await new Promise((resolve) => setTimeout(resolve, 30));
          },
        ],
      },
    });
    const first = createAppEvents(db, { app: together });
    const second = createAppEvents(db, { app: together });
    const sample = catalogue["experiment.finished"].sample;
    const raised = await Promise.all(
      Array.from({ length: 25 }, () =>
        first.raiseTest("experiment.finished", sample),
      ),
    );
    for (let round = 0; round < 10; round++) {
      const done = await Promise.all([
        first.work(),
        second.work(),
        first.work(),
        second.work(),
      ]);
      if (done.every((each) => each.due === 0)) break;
    }
    assert.equal(counted.size, raised.length, "every event's hook ran");
    assert.ok(
      [...counted.values()].every((times) => times === 1),
      "no hook ran twice",
    );
    const tries = await db
      .select({ runId: schema.hookAttempts.runId })
      .from(schema.hookAttempts)
      .innerJoin(
        schema.hookRuns,
        eq(schema.hookRuns.id, schema.hookAttempts.runId),
      )
      .where(inArray(schema.hookRuns.eventId, raised));
    assert.equal(tries.length, raised.length, "one attempt each");

    // A slow hook holds one place: the next event's hook still runs.
    let release = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const pooled = createAppEvents(db, {
      app: defineApp({
        hooks: {
          "enquiry.received": [
            async function slowOne() {
              await gate;
            },
          ],
          "affiliate.approved": [async function quickOne() {}],
        },
      }),
    });
    const slowEvent = await pooled.raiseTest(
      "enquiry.received",
      catalogue["enquiry.received"].sample,
    );
    const quickEvent = await pooled.raiseTest(
      "affiliate.approved",
      catalogue["affiliate.approved"].sample,
    );
    pooled.kick();
    const statusOf = async (eventId: string) =>
      (
        await db
          .select({ status: schema.hookRuns.status })
          .from(schema.hookRuns)
          .where(eq(schema.hookRuns.eventId, eventId))
      )[0]?.status;
    for (let wait = 0; wait < 50; wait++) {
      if ((await statusOf(quickEvent)) === "succeeded") break;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    assert.equal(await statusOf(quickEvent), "succeeded");
    assert.equal(await statusOf(slowEvent), "pending", "still running");
    release();
    await pooled.settled();
    assert.equal(await statusOf(slowEvent), "succeeded");

    // pnpm hooks:fire: the runs are claimed as they're written, so no
    // worker takes them first, and each ran once.
    const fired = await pooled.fire(
      "affiliate.approved",
      catalogue["affiliate.approved"].sample,
    );
    assert.equal(await pooled.work().then((done) => done.due), 0);
    assert.deepEqual(
      fired.runs.map((run) => [run.hook, run.status, run.attempts.length]),
      [["quickOne", "succeeded", 1]],
    );

    // A rolling deploy: a server without a newer hook claims its run, and
    // the run waits for the schedule instead of giving up; a server that
    // has the hook runs it when it's due.
    const withNewHook = defineApp({
      hooks: { "enquiry.received": [async function addedLater() {}] },
    });
    const newer = createAppEvents(db, { app: withNewHook });
    await newer.drain(); // Saves runs without running them.
    const deployed = await newer.raise(
      "enquiry.received",
      catalogue["enquiry.received"].sample,
    );
    assert.ok(deployed);
    await createAppEvents(db).work();
    const deployedRun = async () =>
      (
        await db
          .select()
          .from(schema.hookRuns)
          .where(eq(schema.hookRuns.eventId, deployed))
      )[0];
    const waiting = await deployedRun();
    assert.equal(waiting?.status, "pending");
    assert.equal(waiting?.attempts, 1);
    assert.match(waiting?.lastError ?? "", /doesn't have this hook/);
    assert.ok(
      waiting?.nextAttemptAt &&
        waiting.nextAttemptAt.getTime() > Date.now() + 30_000,
      "it waits for the schedule",
    );
    const firstDelay = hookLimits.retryDelaysMs[0] ?? 0;
    await createAppEvents(db, {
      app: withNewHook,
      now: () => new Date(Date.now() + firstDelay + 1_000),
    }).work();
    assert.equal((await deployedRun())?.status, "succeeded");

    // The daily prune: old finished runs go, the first-payment marker stays.
    const later = new Date(
      Date.now() + (hookLimits.retentionDays + 1) * 86_400_000,
    );
    const pruned = await appEvents.prune(later);
    assert.ok(pruned && pruned.runs > 0);
    assert.equal(await appEvents.prune(later), null, "once a day");
    const markers = await db
      .select({ key: schema.appEvents.key })
      .from(schema.appEvents)
      .where(like(schema.appEvents.key, "payment.first:%"));
    assert.equal(markers.length, 1);
  } finally {
    clock = null;
    await appEvents.settled();
    await reset();
    await db
      .delete(schema.jobRuns)
      .where(eq(schema.jobRuns.name, "hooks.prune"));
    if (webhookMarkers.length)
      await db
        .delete(schema.webhookEvents)
        .where(inArray(schema.webhookEvents.key, webhookMarkers));
    if (stripeEvents.length)
      await db
        .delete(schema.billingEvents)
        .where(inArray(schema.billingEvents.id, stripeEvents));
    if (orgs.length)
      await db
        .delete(schema.organization)
        .where(inArray(schema.organization.id, orgs));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
