import assert from "node:assert/strict";
import test from "node:test";
import {
  type Automation,
  type AutomationList,
  type AutomationRun,
  type AutomationRunList,
  readOnlyMessage,
  siteParts,
  type WeeklyReport,
  webhookHeaders,
} from "@repo/contracts";
import { and, createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import type { TransactionalEmail } from "../../src/modules/auth/email.js";
import { createAutomations } from "../../src/modules/automations/service.js";
import type { BillingTransaction } from "../../src/modules/billing/hooks.js";
import { signatureHeader } from "../../src/modules/webhooks/send.js";

const slackUrl =
  "https://hooks.slack.com/services/T0SECRET/B0SECRET/abcdefSECRETpath1234";
const hour = 60 * 60 * 1000;
const day = 24 * hour;

type Posted = {
  url: string;
  body: Record<string, unknown>;
  raw: string;
  headers: Record<string, string>;
};

test("automations send the weekly report and publish notices, once, to each channel, and log every run", {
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
  // Email is set up for the automations only; the stub below sends it.
  const mailEnv = {
    ...env,
    LOOPS_API_KEY: "loops-test-key",
    LOOPS_NOTICE_TEMPLATE_ID: "notice-template",
  };
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);

  // Everything happens in a week of the past nobody else writes to: the
  // audit log can't be cleaned up, so each run picks its own. 1 January
  // 2001 was a Monday.
  const monday =
    Date.UTC(2001, 0, 1) + Math.floor(Math.random() * 900) * 7 * day;
  let clock = monday + 9 * hour;
  const now = () => new Date(clock);

  const mail: TransactionalEmail[] = [];
  let mailFails = false;
  const posted: Posted[] = [];
  let answer: (url: string) => {
    ok: boolean;
    statusCode: number | null;
    responseSnippet: string | null;
    error: string | null;
  } = () => ({ ok: true, statusCode: 200, responseSnippet: "ok", error: null });
  let slackChannel: string | null = slackUrl;
  const deps = {
    alerts: { channel: async () => slackChannel },
    now,
    sendEmail: async (message: TransactionalEmail) => {
      if (mailFails) throw new Error("Loops is down");
      mail.push(message);
    },
    post: async (request: {
      url: string;
      body: string;
      headers: Record<string, string>;
    }) => {
      posted.push({
        url: request.url,
        raw: request.body,
        body: JSON.parse(request.body),
        headers: request.headers,
      });
      return { ...answer(request.url), durationMs: 1 };
    },
  };
  const automations = createAutomations(db, mailEnv, deps);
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
    automations,
  );

  const users: string[] = [];
  const invoices: string[] = [];
  const pageIds: string[] = [];
  const formId = `form_auto_${suffix}`;
  const endpointId = `whe_auto_${suffix}`;
  // The site header may exist already; its publish time is put back after.
  let headerBefore: { id: string; publishedAt: Date | null } | null = null;
  const reset = async () => {
    await db.delete(schema.automationRuns);
    await db.delete(schema.automations);
    await db
      .delete(schema.jobRuns)
      .where(
        inArray(schema.jobRuns.name, [
          "automations.weekly-report",
          "automations.publish-cursor",
        ]),
      );
  };
  async function account(name: string, role?: "admin" | "viewer") {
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
    return {
      cookie,
      id: result.user.id as string,
      email: `${name}-${suffix}@example.com`,
    };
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
  const runsOf = (recipe: string) =>
    db
      .select()
      .from(schema.automationRuns)
      .where(eq(schema.automationRuns.recipe, recipe));

  try {
    await reset();

    /* Who may see and change it ------------------------------------------ */

    assert.equal((await call("GET", "/api/admin/automations")).status, 401);
    const member = await account("auto-member");
    assert.equal(
      (await call("GET", "/api/admin/automations", member.cookie)).status,
      403,
    );
    assert.equal(
      (
        await call(
          "PATCH",
          "/api/admin/automations/weekly-report",
          member.cookie,
          {
            enabled: true,
          },
        )
      ).status,
      403,
    );
    const admin = await account("auto-admin", "admin");
    const viewer = await account("auto-viewer", "viewer");

    // Viewers read everything but change nothing.
    const listed = await ok<AutomationList>(
      await call("GET", "/api/admin/automations", viewer.cookie),
    );
    assert.deepEqual(
      listed.automations.map((entry) => [entry.id, entry.enabled]),
      [
        ["weekly-report", false],
        ["publish-notification", false],
      ],
    );
    assert.ok(listed.options.admins.some((person) => person.id === admin.id));
    assert.ok(!listed.options.admins.some((person) => person.id === viewer.id));
    assert.deepEqual(listed.options.slack, {
      masked: "hooks.slack.com/…1234",
      kind: "slack",
    });
    assert.ok(
      !JSON.stringify(listed).includes("SECRET"),
      "the Slack URL leaked",
    );
    assert.equal(listed.options.email.ready, true);
    for (const [method, path] of [
      ["PATCH", "/api/admin/automations/weekly-report"],
      ["POST", "/api/admin/automations/weekly-report/test"],
    ] as const) {
      const refused = await call(method, path, viewer.cookie, {
        enabled: true,
      });
      assert.equal(refused.status, 403, path);
      assert.equal((await refused.json()).error.message, readOnlyMessage);
    }
    await ok(
      await call(
        "GET",
        "/api/admin/automations/weekly-report/runs",
        viewer.cookie,
      ),
    );

    // Changes that make no sense are refused.
    for (const [path, body] of [
      ["/api/admin/automations/weekly-report", {}],
      [
        "/api/admin/automations/weekly-report",
        { schedule: { weekday: 1, hour: 24 } },
      ],
      [
        "/api/admin/automations/publish-notification",
        { schedule: { weekday: 1, hour: 8 } },
      ],
      [
        "/api/admin/automations/weekly-report",
        { channels: { webhook: { endpointId: "missing" } } },
      ],
      ["/api/admin/automations/monthly-report", { enabled: true }],
    ] as const)
      assert.equal(
        (await call("PATCH", path, admin.cookie, body)).status,
        400,
        JSON.stringify(body),
      );

    /* The weekly report's numbers ---------------------------------------- */

    const at = (offset: number) => new Date(monday + offset);
    const view = (
      visitor: string,
      path: string,
      when: number,
      source = "client",
    ) => ({
      id: crypto.randomUUID(),
      name: "page_viewed",
      source,
      visitorId: visitor,
      path,
      occurredAt: at(when),
    });
    const v = (n: number) => `auto-${suffix}-v${n}`;
    await db.insert(schema.analyticsEvents).values([
      // This week (the 7 days before Monday).
      view(v(1), "/pricing", -1 * day),
      view(v(1), "/pricing", -2 * day),
      view(v(1), "/admin/pages", -2 * day),
      view(v(2), "/pricing", -3 * day),
      view(v(2), "/features", -7 * day),
      view(v(3), "/", -4 * day),
      // The week before.
      view(v(1), "/pricing", -8 * day),
      view(v(4), "/features", -14 * day),
      // Neither: today, three weeks ago, and the server's own events.
      view(v(5), "/pricing", 1 * hour),
      view(v(6), "/pricing", -15 * day),
      view(v(7), "/pricing", -1 * day, "server"),
    ]);
    await db.insert(schema.forms).values({
      id: formId,
      name: "Contact",
      slug: `auto-contact-${suffix}`,
      draft: {},
    });
    const answer_ = (when: number, extra: Record<string, unknown> = {}) => ({
      id: crypto.randomUUID(),
      formId,
      answers: {},
      context: {},
      createdAt: at(when),
      ...extra,
    });
    await db
      .insert(schema.formSubmissions)
      .values([
        answer_(-1 * day),
        answer_(-2 * day),
        answer_(-2 * day, { status: "spam" }),
        answer_(-3 * day, { source: "import" }),
        answer_(-9 * day),
      ]);
    const seeded = [0, 1].map((n) => ({
      id: `auto-signup-${suffix}-${n}`,
      name: `Signup ${n}`,
      email: `auto-signup-${n}-${suffix}@example.com`,
      createdAt: at(-(n + 1) * day),
      updatedAt: at(-(n + 1) * day),
    }));
    await db.insert(schema.user).values(seeded);
    users.push(...seeded.map((row) => row.id));

    // Revenue comes from billing's invoicePaid listener, once per invoice.
    const paid = (
      id: string,
      amountPaid: number,
      tax: number,
      currency: string,
      when: number,
    ) => {
      invoices.push(id);
      return {
        eventId: `evt_${id}`,
        invoiceId: id,
        organizationId: `org_${suffix}`,
        stripeCustomerId: "cus_test",
        subscriptionId: null,
        plan: "pro",
        amountPaid,
        tax,
        currency,
        billingReason: "subscription_cycle",
        paidAt: at(when),
      };
    };
    const [listener] = automations.hooks.invoicePaid;
    assert.ok(listener);
    for (const event of [
      paid(`in_a_${suffix}`, 12_000, 2_000, "USD", -2 * day),
      paid(`in_b_${suffix}`, 5_000, 0, "gbp", -3 * day),
      paid(`in_c_${suffix}`, 5_000, 0, "usd", -10 * day),
    ])
      for (let time = 0; time < 2; time += 1)
        await db.transaction((tx) =>
          listener(event, tx as unknown as BillingTransaction),
        );

    const report = await ok<WeeklyReport>(
      await call(
        "GET",
        "/api/admin/automations/weekly-report/preview",
        viewer.cookie,
      ),
    );
    const iso = (offset: number) => at(offset).toISOString().slice(0, 10);
    assert.deepEqual(report.period, {
      from: iso(-7 * day),
      to: iso(-1 * day),
      previousFrom: iso(-14 * day),
      previousTo: iso(-8 * day),
    });
    assert.deepEqual(
      report.metrics.map((metric) => [
        metric.key,
        metric.current,
        metric.previous,
        metric.change,
      ]),
      [
        ["visitors", 3, 2, 0.5],
        ["formAnswers", 2, 1, 1],
        ["signUps", 2, 0, null],
      ],
    );
    assert.deepEqual(report.revenue, [
      { currency: "usd", current: 10_000, previous: 5_000, change: 1 },
      { currency: "gbp", current: 5_000, previous: 0, change: null },
    ]);
    // App screens never make the top pages.
    assert.deepEqual(
      report.topPages.map((page) => [
        page.path,
        page.views,
        page.previousViews,
      ]),
      [
        ["/pricing", 3, 1],
        ["/", 1, 0],
        ["/features", 1, 1],
      ],
    );

    /* Turning it on, and the schedule ------------------------------------ */

    await db.insert(schema.webhookEndpoints).values({
      id: endpointId,
      url: "https://receiver.example.com/hooks",
      description: "Reporting",
      events: ["experiment.finished"],
      secret: "whsec_automation_test",
    });
    // Off: nothing is sent.
    assert.equal(await automations.scheduledReport(now()), "off");
    const turnedOn = await ok<Automation>(
      await call(
        "PATCH",
        "/api/admin/automations/weekly-report",
        admin.cookie,
        {
          enabled: true,
          channels: {
            email: { on: true, adminIds: [admin.id, member.id] },
            slack: { on: true },
            webhook: { on: true, endpointId },
          },
        },
      ),
    );
    assert.equal(turnedOn.enabled, true);
    // Only admins can be picked.
    assert.deepEqual(turnedOn.channels.email.adminIds, [admin.id]);
    assert.deepEqual(turnedOn.schedule, { weekday: 1, hour: 8 });
    assert.equal(turnedOn.nextRunAt, at(7 * day + 8 * hour).toISOString());
    const [updated] = await db
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.action, "automation.updated"),
          eq(schema.auditLog.actorId, admin.id),
        ),
      );
    assert.equal(updated?.targetId, "weekly-report");

    // Turned on after this Monday's 08:00: it waits for next week.
    assert.equal(await automations.scheduledReport(now()), "not-due");
    assert.equal(mail.length + posted.length, 0);

    // Next Monday at 08:00 it goes, once, to each channel.
    clock = monday + 7 * day + 8 * hour + 30_000;
    const other = createAutomations(db, mailEnv, deps);
    const [first, second] = await Promise.all([
      automations.scheduledReport(now()),
      other.scheduledReport(now()),
    ]);
    assert.deepEqual([first, second].sort(), ["not-due", "sent"]);
    assert.equal(
      await automations.scheduledReport(new Date(clock + 60_000)),
      "not-due",
    );
    assert.equal(mail.length, 1);
    assert.equal(mail[0]?.kind, "notice");
    assert.equal(mail[0]?.email, admin.email);
    assert.match(mail[0]?.subject ?? "", /your week/);
    assert.match(mail[0]?.body ?? "", /Visitors: /);
    assert.match(mail[0]?.html ?? "", /<table/);
    assert.equal(posted.length, 2);
    const slack = posted.find((entry) => entry.url === slackUrl);
    assert.ok(slack);
    assert.ok(Array.isArray(slack.body.blocks));
    const hook = posted.find((entry) =>
      entry.url.includes("receiver.example.com"),
    );
    assert.ok(hook);
    assert.equal(hook.body.type, "automation.weekly_report");
    assert.equal(
      hook.headers[webhookHeaders.event],
      "automation.weekly_report",
    );
    assert.equal(
      hook.headers[webhookHeaders.signature],
      signatureHeader(
        "whsec_automation_test",
        Math.floor(clock / 1000),
        hook.raw,
      ),
    );
    let runs = await runsOf("weekly-report");
    assert.equal(runs.length, 1);
    assert.equal(runs[0]?.trigger, "schedule");
    assert.equal(runs[0]?.status, "sent");
    assert.deepEqual(
      runs[0]?.channels.map((result) => [result.channel, result.status]),
      [
        ["email", "sent"],
        ["slack", "sent"],
        ["webhook", "sent"],
      ],
    );

    // Moving the day never sends two reports within four days.
    await ok(
      await call(
        "PATCH",
        "/api/admin/automations/weekly-report",
        admin.cookie,
        {
          schedule: { weekday: 2, hour: 8 },
        },
      ),
    );
    clock = monday + 8 * day + 8 * hour + 30_000;
    assert.equal(await automations.scheduledReport(now()), "not-due");
    // A report more than a day late is skipped.
    clock = monday + 16 * day + 9 * hour;
    assert.equal(await automations.scheduledReport(now()), "not-due");
    assert.equal((await runsOf("weekly-report")).length, 1);

    /* A channel that fails ----------------------------------------------- */

    posted.length = 0;
    mail.length = 0;
    answer = (url) =>
      url === slackUrl
        ? {
            ok: false,
            statusCode: 500,
            responseSnippet: "internal  error",
            error: null,
          }
        : { ok: true, statusCode: 200, responseSnippet: "ok", error: null };
    const tested = await ok<AutomationRun>(
      await call(
        "POST",
        "/api/admin/automations/weekly-report/test",
        admin.cookie,
      ),
    );
    assert.equal(tested.trigger, "test");
    assert.equal(tested.status, "partial");
    assert.equal(tested.actorEmail, admin.email);
    assert.deepEqual(
      tested.channels.find((result) => result.channel === "slack"),
      {
        channel: "slack",
        status: "failed",
        target: "hooks.slack.com/…1234",
        detail: "Slack answered 500: internal error",
      },
    );
    assert.match(mail[0]?.subject ?? "", /^Test: /);
    const [testAudit] = await db
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.action, "automation.test_sent"),
          eq(schema.auditLog.actorId, admin.id),
        ),
      );
    assert.equal(testAudit?.targetId, "weekly-report");

    // Email that fails, a Slack channel that's gone and an endpoint turned
    // off: each says why.
    answer = () => ({
      ok: true,
      statusCode: 200,
      responseSnippet: "ok",
      error: null,
    });
    mailFails = true;
    slackChannel = null;
    await db
      .update(schema.webhookEndpoints)
      .set({ enabled: false })
      .where(eq(schema.webhookEndpoints.id, endpointId));
    const broken = await automations.test("weekly-report", {
      id: admin.id,
      email: admin.email,
      name: "auto-admin",
    });
    assert.equal(broken.status, "failed");
    assert.deepEqual(
      broken.channels.map((result) => [
        result.channel,
        result.status,
        result.detail,
      ]),
      [
        ["email", "failed", "Loops didn't accept the email"],
        ["slack", "skipped", "No Slack channel yet: set one in Admin → Alerts"],
        [
          "webhook",
          "skipped",
          "That endpoint is turned off in Admin → Integrations",
        ],
      ],
    );
    mailFails = false;
    slackChannel = slackUrl;

    // Without Loops, email is skipped, and the list says why.
    const unmailed = createAutomations(db, env, deps);
    const skipped = await unmailed.test("weekly-report", {
      id: admin.id,
      email: admin.email,
      name: "auto-admin",
    });
    assert.equal(skipped.channels[0]?.status, "skipped");
    assert.match(skipped.channels[0]?.detail ?? "", /LOOPS_API_KEY/);
    assert.equal((await unmailed.list()).options.email.ready, false);

    /* The publish notification ------------------------------------------- */

    posted.length = 0;
    mail.length = 0;
    const t0 = monday + 20 * day;
    const page = (slug: string, title: string) => {
      const id = crypto.randomUUID();
      pageIds.push(id);
      return {
        id,
        slug,
        title,
        content: {},
        published: { title, description: "", content: {} },
        publishedAt: new Date(t0),
      };
    };
    const pricing = page(`auto-pricing-${suffix}`, "Pricing");
    const about = page(`auto-about-${suffix}`, "About");
    await db.insert(schema.pages).values([pricing, about]);
    const [existingHeader] = await db
      .select({ id: schema.pages.id, publishedAt: schema.pages.publishedAt })
      .from(schema.pages)
      .where(eq(schema.pages.slug, siteParts.header));
    headerBefore = existingHeader ?? null;
    let headerId = existingHeader?.id;
    if (!headerId) {
      const header = page(siteParts.header, "Header");
      await db.insert(schema.pages).values(header);
      headerId = header.id;
    } else {
      await db
        .update(schema.pages)
        .set({ publishedAt: new Date(t0) })
        .where(eq(schema.pages.id, headerId));
    }
    const logged = (
      offset: number,
      action: "page.published" | "page.bulk_changed",
      target: { id: string; slug: string } | null,
      details: Record<string, unknown> = {},
    ) => ({
      id: crypto.randomUUID(),
      createdAt: new Date(t0 + offset),
      actorId: admin.id,
      actorEmail: admin.email,
      action,
      targetType: "page",
      targetId: target?.id ?? null,
      targetLabel: target ? `/${target.slug}` : null,
      details,
    });

    // The first tick starts from now; publishes while it's off are never
    // sent later.
    clock = t0;
    assert.equal(await automations.newPublishes(now()), null);
    await db
      .insert(schema.auditLog)
      .values(logged(10_000, "page.published", pricing));
    clock = t0 + 60_000;
    assert.equal(await automations.newPublishes(now()), null);
    assert.equal(posted.length, 0);

    await ok(
      await call(
        "PATCH",
        "/api/admin/automations/publish-notification",
        admin.cookie,
        {
          enabled: true,
          channels: { slack: { on: true }, webhook: { on: true, endpointId } },
        },
      ),
    );
    await db
      .update(schema.webhookEndpoints)
      .set({ enabled: true })
      .where(eq(schema.webhookEndpoints.id, endpointId));
    await db.insert(schema.auditLog).values([
      logged(70_000, "page.published", pricing),
      logged(80_000, "page.published", pricing),
      logged(90_000, "page.bulk_changed", null, {
        ids: [about.id, headerId],
        action: "publish",
      }),
      // Still settling at the next tick: it waits for the one after.
      logged(118_000, "page.published", about),
      // Not a publish.
      logged(100_000, "page.bulk_changed", null, {
        ids: [about.id],
        action: "unpublish",
      }),
    ]);
    clock = t0 + 120_000;
    const batch = await automations.newPublishes(now());
    assert.ok(batch);
    assert.equal(batch.trigger, "event");
    assert.equal(batch.status, "sent");
    assert.deepEqual(
      batch.output.published?.map((item) => [
        item.kind,
        item.title,
        item.times,
        item.url,
      ]),
      [
        ["page", "Pricing", 2, `http://localhost:4300/${pricing.slug}`],
        ["page", "About", 1, `http://localhost:4300/${about.slug}`],
        [
          "header",
          existingHeader ? batch.output.published?.[2]?.title : "Header",
          1,
          "http://localhost:4300/",
        ],
      ],
    );
    // One message per channel for the whole batch.
    assert.equal(posted.length, 2);
    const notice = posted.find((entry) => entry.url === slackUrl);
    assert.equal(notice?.body.text, "3 pages published");
    const publishHook = posted.find((entry) =>
      entry.url.includes("receiver.example.com"),
    );
    assert.equal(publishHook?.body.type, "automation.pages_published");

    // Two servers ticking together send the next batch once.
    posted.length = 0;
    clock = t0 + 180_000;
    const [a, b] = await Promise.all([
      automations.newPublishes(now()),
      other.newPublishes(now()),
    ]);
    assert.equal([a, b].filter(Boolean).length, 1);
    const late = a ?? b;
    assert.equal(late?.summary, `Published “About” (/${about.slug})`);
    assert.equal(posted.length, 2);
    assert.equal((await runsOf("publish-notification")).length, 2);

    /* The run log and pruning -------------------------------------------- */

    await db.insert(schema.automationRuns).values(
      Array.from({ length: 205 }, (_, index) => ({
        id: `run_old_${suffix}_${index}`,
        recipe: "publish-notification",
        trigger: "event",
        status: "sent",
        summary: `Old run ${index}`,
        createdAt: new Date(t0 - (index + 1) * hour),
      })),
    );
    clock = t0 + 240_000;
    const newest = await ok<AutomationRun>(
      await call(
        "POST",
        "/api/admin/automations/publish-notification/test",
        admin.cookie,
      ),
    );
    assert.equal(newest.trigger, "test");
    assert.match(newest.summary, /^Published /);
    // The log has real publishes, so the test uses the latest, not the sample.
    assert.equal(newest.output.published?.length, 1);
    assert.notEqual(newest.output.published?.[0]?.pageId, "sample");
    runs = await runsOf("publish-notification");
    assert.equal(runs.length, 200);
    assert.ok(runs.some((run) => run.id === newest.id));
    assert.ok(!runs.some((run) => run.id === `run_old_${suffix}_204`));
    // The weekly report's runs are kept apart.
    assert.equal((await runsOf("weekly-report")).length, 4);

    const page1 = await ok<AutomationRunList>(
      await call(
        "GET",
        "/api/admin/automations/publish-notification/runs?limit=5",
        viewer.cookie,
      ),
    );
    assert.equal(page1.total, 200);
    assert.deepEqual(
      page1.runs.map((run) => run.trigger),
      ["test", "event", "event", "event", "event"],
    );
    const after = await ok<AutomationList>(
      await call("GET", "/api/admin/automations", viewer.cookie),
    );
    assert.equal(
      after.automations.find((entry) => entry.id === "publish-notification")
        ?.lastRun?.id,
      newest.id,
    );
  } finally {
    await reset();
    if (headerBefore)
      await db
        .update(schema.pages)
        .set({ publishedAt: headerBefore.publishedAt })
        .where(eq(schema.pages.id, headerBefore.id));
    await db.delete(schema.analyticsEvents).where(
      inArray(
        schema.analyticsEvents.visitorId,
        [1, 2, 3, 4, 5, 6, 7].map((n) => `auto-${suffix}-v${n}`),
      ),
    );
    await db.delete(schema.forms).where(eq(schema.forms.id, formId));
    await db
      .delete(schema.webhookEndpoints)
      .where(eq(schema.webhookEndpoints.id, endpointId));
    if (invoices.length)
      await db
        .delete(schema.paidInvoices)
        .where(inArray(schema.paidInvoices.invoiceId, invoices));
    if (pageIds.length)
      await db.delete(schema.pages).where(inArray(schema.pages.id, pageIds));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
