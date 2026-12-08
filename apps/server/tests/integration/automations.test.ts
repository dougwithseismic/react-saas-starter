import assert from "node:assert/strict";
import test from "node:test";
import {
  type Automation,
  type AutomationList,
  type AutomationRun,
  type AutomationRunList,
  localisedAnswerPath,
  readOnlyMessage,
  type SiteAuditStart,
  type SiteAuditState,
  siteAuditLimits,
  siteAuditSkippedText,
  siteParts,
  type WeeklyReport,
  webhookHeaders,
} from "@repo/contracts";
import { and, createDatabase, eq, inArray, schema, sql } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { maskEmail } from "../../src/lib/demo-privacy.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import type { TransactionalEmail } from "../../src/modules/auth/email.js";
import type { LinkCheck } from "../../src/modules/automations/links.js";
import { createAutomations } from "../../src/modules/automations/service.js";
import type { BillingTransaction } from "../../src/modules/billing/hooks.js";
import { signatureHeader } from "../../src/modules/webhooks/send.js";
import { testEmailEnv } from "../fixtures/email.js";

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
    ...testEmailEnv,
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
      if (mailFails) throw new Error("The provider is down");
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
  const eventIds: string[] = [];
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
        ["site-audit", false],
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
    assert.ok(mail[0]?.blocks?.some((block) => block.type === "table"));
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
        ["email", "failed", "The email provider didn't accept the email"],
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

    // Without email set up, email is skipped, and the list says why.
    const unmailed = createAutomations(db, env, deps);
    const skipped = await unmailed.test("weekly-report", {
      id: admin.id,
      email: admin.email,
      name: "auto-admin",
    });
    assert.equal(skipped.channels[0]?.status, "skipped");
    assert.match(
      skipped.channels[0]?.detail ?? "",
      /RESEND_API_KEY and EMAIL_FROM/,
    );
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
    // Each publish raises page.published to the outbox (PRD 105), which
    // the notification reads (part B2): one event per page, a bulk
    // publish's too.
    const raised = (
      offset: number,
      target: { id: string; slug: string; title: string },
    ) => {
      const id = `aev_${crypto.randomUUID().replaceAll("-", "")}`;
      eventIds.push(id);
      const at = new Date(t0 + offset);
      return {
        id,
        name: "page.published",
        payload: {
          page: { ...target, publishedAt: at.toISOString() },
          publishedBy: admin.id,
        },
        occurredAt: at,
      };
    };
    const header = { id: headerId, slug: siteParts.header, title: "Header" };

    // The first tick starts from now; publishes while it's off are never
    // sent later.
    clock = t0;
    assert.equal(await automations.newPublishes(now()), null);
    await db.insert(schema.appEvents).values(raised(10_000, pricing));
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
    const batched = [
      raised(70_000, pricing),
      raised(80_000, pricing),
      // A bulk publish of two pages.
      raised(90_000, about),
      raised(90_001, header),
    ];
    await db.insert(schema.appEvents).values([
      ...batched,
      // Still settling at the next tick: it waits for the one after.
      raised(118_000, about),
      // A test event is never news.
      { ...raised(100_000, about), test: true },
    ]);
    clock = t0 + 120_000;
    const batch = await automations.newPublishes(now());
    assert.ok(batch);
    // Its run lists the events it reacted to, for the delivery log.
    const [batchRun] = await db
      .select({ eventIds: schema.automationRuns.eventIds })
      .from(schema.automationRuns)
      .where(eq(schema.automationRuns.id, batch.id));
    assert.deepEqual(
      batchRun?.eventIds,
      batched.map((event) => event.id),
    );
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
    if (eventIds.length)
      await db
        .delete(schema.appEvents)
        .where(inArray(schema.appEvents.id, eventIds));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});

test("the site audit lists each broken link and missing alt text with its page, and the pages to refresh", {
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
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  // A Monday in a past week nobody else writes speed data to, so the slow
  // page is this test's own (1 January 2001 was a Monday).
  const monday =
    Date.UTC(2001, 0, 1) + Math.floor(Math.random() * 900) * 7 * day;
  let clock = monday + 9 * hour;
  const now = () => new Date(clock);
  const posted: Posted[] = [];
  // Links to other sites are answered here, never over the network: each
  // address it's asked about, how many at once, and a hold to keep a run
  // waiting on them.
  const probed: string[] = [];
  const answersFor: Record<string, LinkCheck> = {
    "https://gone.example.org/page": { status: "broken", code: 404 },
    "https://down.example.org/": {
      status: "unreachable",
      reason: "the site refused the connection",
    },
  };
  let inFlight = 0;
  let mostAtOnce = 0;
  let hold: Promise<void> | null = null;
  const automations = createAutomations(db, env, {
    alerts: { channel: async () => slackUrl },
    now,
    probe: async (url) => {
      probed.push(url);
      inFlight++;
      mostAtOnce = Math.max(mostAtOnce, inFlight);
      try {
        await (hold ?? new Promise((resolve) => setImmediate(resolve)));
        return answersFor[url] ?? { status: "ok" };
      } finally {
        inFlight--;
      }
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
      return {
        ok: true,
        statusCode: 200,
        responseSnippet: "ok",
        error: null,
        durationMs: 1,
      };
    },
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
    automations,
  );
  const users: string[] = [];
  const pageIds: string[] = [];
  const slug = (name: string) => `audit-${suffix}-${name}`;
  const path = (name: string) => `/${slug(name)}`;
  // Library files, as the editor links them: /media/<32 hex>/<file>.
  const media = {
    hero: crypto.randomUUID().replaceAll("-", ""),
    lib: crypto.randomUUID().replaceAll("-", ""),
    blank: crypto.randomUUID().replaceAll("-", ""),
    // Linked to: one that was deleted, one that's private.
    gone: crypto.randomUUID().replaceAll("-", ""),
    secret: crypto.randomUUID().replaceAll("-", ""),
  };
  // Referral links (PRD 86): an approved affiliate's code and short link,
  // a suspended one's code, and a code nobody has.
  const referral = {
    code: `ac${suffix}`,
    link: `al${suffix}`,
    paused: `ap${suffix}`,
    nobody: `an${suffix}`,
  };
  const affiliateGroupId = crypto.randomUUID();
  const affiliateIds = [crypto.randomUUID(), crypto.randomUUID()];
  const answerId = crypto.randomUUID();
  const redirectId = crypto.randomUUID();
  const settingsBefore = await db.select().from(schema.siteSettings);
  let headerId: string | null = null;
  let headerWasUnpublished = false;
  let headerFrenchBefore: (typeof schema.pageTranslations.$inferSelect)[] = [];
  const reset = async () => {
    await db
      .delete(schema.automationRuns)
      .where(eq(schema.automationRuns.recipe, "site-audit"));
    await db
      .delete(schema.automations)
      .where(eq(schema.automations.id, "site-audit"));
    await db
      .delete(schema.jobRuns)
      .where(eq(schema.jobRuns.name, "automations.site-audit"));
  };
  async function account(name: string, role: "admin" | "viewer") {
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
    await db
      .update(schema.user)
      .set({ role })
      .where(eq(schema.user.id, result.user.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, result.user.id));
    return { cookie, id: result.user.id as string, email };
  }
  const call = (method: string, url: string, cookie?: string, body?: unknown) =>
    app.request(url, {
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
  const node = (
    type: string,
    props: Record<string, unknown>,
    extra: Record<string, unknown> = {},
  ) => ({
    type: { resolvedName: type },
    props,
    nodes: [],
    linkedNodes: {},
    ...extra,
  });

  try {
    await reset();
    const admin = await account("audit-admin", "admin");
    const viewer = await account("audit-viewer", "viewer");

    // The home page: every kind of problem, and the links that are fine.
    const home = {
      ROOT: node(
        "Page",
        {},
        {
          nodes: [
            "hero",
            "rich",
            "draft",
            "anchor",
            "faqLink",
            "skip",
            "team",
            "nope",
            "img",
            "dog",
            "box",
            "faq",
            "article",
            "hidden",
            "away",
            "mail",
            "sunset",
            "blank",
            "overlayOk",
            "overlayGone",
            "moved",
            "movedCase",
            "awayAgain",
            "awayBare",
            "dead",
            "down",
            "file",
            "oldFile",
            "secretFile",
            "code",
            "short",
            "paused",
            "nobody",
            "doc",
            "noDoc",
            "system",
            "news",
          ],
        },
      ),
      hero: node("Button", { label: "See plans", href: path("gone") }),
      // A formatted Text's links (PRD 97 part B).
      rich: node("Text", {
        text: `Read **the** [old plan](${path("rich-gone")}).`,
        format: "markdown",
      }),
      draft: node("Button", { label: "Draft", href: path("draft") }),
      anchor: node("Button", { label: "Jump", href: "#missing" }),
      faqLink: node("Button", { label: "FAQ", href: "#faq-0" }),
      skip: node("Button", { label: "Skip", href: "#main-content" }),
      team: node("Button", { label: "Team", href: `${path("about")}#team` }),
      nope: node("Button", { label: "Nope", href: `${path("about")}#nope` }),
      img: node(
        "Image",
        { src: `/media/${media.hero}/hero.webp`, alt: "" },
        { custom: { displayName: "Hero image" } },
      ),
      dog: node("Image", {
        src: `/media/${media.hero}/dog.webp`,
        alt: "A dog asleep",
      }),
      // No alt of its own, but the library's: the site shows that.
      sunset: node("Image", {
        src: `/media/${media.lib}/sunset.webp`,
        alt: "",
      }),
      // In the library, but with no alt there either.
      blank: node(
        "Image",
        { src: `/media/${media.blank}/blank.webp`, alt: "" },
        { custom: { displayName: "Blank photo" } },
      ),
      // A box's background is decoration: no alt needed.
      box: node("Section", {
        image: { src: `/media/${media.lib}/texture.webp` },
      }),
      faq: node("FaqList", {
        items: [{ question: "Why?", answer: "Because." }],
      }),
      article: node("Article", {
        markdown:
          // Markdown images show their own alt only, not the library's.
          `## Getting started\n\n[Start](#getting-started) and [lost](#nowhere).\n\n![](/media/${media.lib}/chart.png)`,
      }),
      // Hidden blocks aren't on the live page.
      hidden: node(
        "Button",
        { label: "Hidden", href: path("hidden-gone") },
        { hidden: true },
      ),
      away: node("Button", {
        label: "Elsewhere",
        href: "https://example.org/somewhere",
      }),
      mail: node("Button", { label: "Mail", href: "mailto:hello@example.com" }),
      // Another page's address with an overlay's anchor opens it there.
      overlayOk: node("Button", {
        label: "News",
        href: `${path("about")}#overlay-${slug("news")}`,
      }),
      overlayGone: node("Button", {
        label: "Gone",
        href: `${path("about")}#overlay-${slug("gone")}`,
      }),
      // Redirects match the address as typed, capitals and all.
      moved: node("Button", { label: "Moved", href: `/Audit-${suffix}-Old` }),
      movedCase: node("Button", {
        label: "Moved?",
        href: `/audit-${suffix}-old`,
      }),
      // The same address on another site, as typed three ways: one check.
      awayAgain: node("Button", {
        label: "Elsewhere again",
        href: "https://example.org/somewhere#pricing",
      }),
      awayBare: node("Button", {
        label: "Elsewhere, bare",
        href: "//example.org/somewhere",
      }),
      dead: node("Button", {
        label: "Dead",
        href: "https://gone.example.org/page",
      }),
      down: node("Button", {
        label: "Down",
        href: "https://down.example.org/",
      }),
      // Library files: one there, one deleted, one private.
      file: node("Button", {
        label: "File",
        href: `/media/${media.lib}/sunset.webp`,
      }),
      oldFile: node("Button", {
        label: "Old file",
        href: `/media/${media.gone}/old.pdf`,
      }),
      secretFile: node("Button", {
        label: "Secret file",
        href: `/media/${media.secret}/plan.pdf`,
      }),
      code: node("Button", { label: "Code", href: `/r/${referral.code}` }),
      short: node("Button", { label: "Short", href: `/r/${referral.link}` }),
      paused: node("Button", {
        label: "Paused",
        href: `/r/${referral.paused}`,
      }),
      nobody: node("Button", {
        label: "Nobody",
        href: `/r/${referral.nobody}`,
      }),
      doc: node("Button", { label: "Docs", href: "/docs/automations" }),
      noDoc: node("Button", { label: "No doc", href: `/docs/nope-${suffix}` }),
      system: node("Button", { label: "System", href: "/design-system" }),
      // Opens the news overlay on this page.
      news: node("Button", {
        label: "News",
        href: `#overlay-${slug("news")}`,
      }),
    };
    const about = {
      ROOT: node("Page", {}, { nodes: ["faq", "crew", "news", "promo"] }),
      faq: node("FaqList", { anchor: "team", items: [] }),
      crew: node("FaqList", { anchor: `crew-${suffix}`, items: [] }),
      // The news overlay opens here too; the promo overlay only here.
      news: node("Button", {
        label: "News",
        href: `#overlay-${slug("news")}`,
      }),
      promo: node("Button", {
        label: "Promo",
        href: `#overlay-${slug("promo")}`,
      }),
    };
    const rows = [
      {
        name: "home",
        title: "Audit home",
        description: "",
        content: home,
        publishedAt: new Date(clock - 2 * day),
      },
      {
        name: "about",
        title: "Audit about",
        description: "A".repeat(200),
        content: about,
        // Unchanged for over a year: a page to refresh.
        publishedAt: new Date(clock - 400 * day),
      },
    ];
    const ids: Record<string, string> = {};
    for (const row of rows) {
      const id = crypto.randomUUID();
      ids[row.name] = id;
      pageIds.push(id);
      await db.insert(schema.pages).values({
        id,
        slug: slug(row.name),
        title: row.title,
        content: row.content,
        published: {
          title: row.title,
          description: row.description,
          content: row.content,
        },
        publishedAt: row.publishedAt,
      });
    }
    // A draft that was never published.
    const draftId = crypto.randomUUID();
    pageIds.push(draftId);
    await db.insert(schema.pages).values({
      id: draftId,
      slug: slug("draft"),
      title: "Audit draft",
      content: {},
    });
    const extra = (
      name: string,
      values: Partial<typeof schema.pages.$inferInsert>,
    ) => {
      const id = crypto.randomUUID();
      ids[name] = id;
      pageIds.push(id);
      return {
        id,
        slug: slug(name),
        title: `Audit ${name}`,
        content: {},
        publishedAt: new Date(clock - 2 * day),
        ...values,
      };
    };
    await db.insert(schema.pages).values([
      // A copy that can't be read: listed as couldn't check, and the rest
      // of the audit carries on.
      extra("broken", {
        published: {
          title: "Audit broken",
          description: "A page whose copy is damaged",
          content: null as unknown as Record<string, unknown>,
        },
      }),
      // Behind a password, so search engines never read its description.
      extra("locked", {
        passwordHash: "not-a-real-hash",
        published: { title: "Audit locked", description: "", content: {} },
      }),
      // Live overlays, opened from the pages above. Their #anchors land on
      // the pages they're shown on: #crew on the about page only.
      extra("news", {
        slug: `overlays/${slug("news")}`,
        published: {
          title: "Audit news",
          description: "",
          content: {
            ROOT: node("Page", {}, { nodes: ["crew"] }),
            crew: node("Button", { label: "Crew", href: `#crew-${suffix}` }),
          },
        },
      }),
      extra("promo", {
        slug: `overlays/${slug("promo")}`,
        published: {
          title: "Audit promo",
          description: "",
          content: {
            ROOT: node("Page", {}, { nodes: ["lost"] }),
            lost: node("Button", { label: "Lost", href: `#missing-${suffix}` }),
          },
        },
      }),
    ]);
    await db.insert(schema.mediaAssets).values(
      [
        [media.lib, "A sunset over the bay"],
        [media.blank, ""],
      ].map(([id, alt]) => ({
        id: id as string,
        kind: "image",
        filename: "photo.webp",
        mime: "image/webp",
        bytes: 1,
        revision: "1",
        alt: alt as string,
      })),
    );
    await db.insert(schema.mediaAssets).values({
      id: media.secret,
      kind: "document",
      filename: "plan.pdf",
      mime: "application/pdf",
      bytes: 1,
      revision: "1",
      alt: "",
      visibility: "private",
    });
    await db.insert(schema.affiliateGroups).values({
      id: affiliateGroupId,
      slug: `audit-${suffix}`,
      name: "Audit",
    });
    const affiliate = (id: string, status: string, code: string) => ({
      id,
      status,
      code,
      pitch: "",
      groupId: affiliateGroupId,
      payoutMethod: "paypal",
      payoutDetails: "",
    });
    await db
      .insert(schema.affiliates)
      .values([
        affiliate(affiliateIds[0] as string, "approved", referral.code),
        affiliate(affiliateIds[1] as string, "suspended", referral.paused),
      ]);
    await db.insert(schema.affiliateLinks).values({
      id: crypto.randomUUID(),
      affiliateId: affiliateIds[0] as string,
      key: referral.link,
      destination: "/",
    });
    // An answer and its French copy, whose words are checked on their own.
    await db.insert(schema.answers).values({
      id: answerId,
      slug: slug("answer"),
      question: "Audit answer?",
      body: "## Getting started\n\n[Start](#getting-started).",
      status: "published",
      publishedAt: new Date(clock - 2 * day),
    });
    const frenchAnswer = {
      question: "Réponse ?",
      shortAnswer: "",
      body: `## Pour commencer\n\n[Perdu](#nowhere) et [parti](${path("fr-answer-gone")}).`,
    };
    await db.insert(schema.answerTranslations).values({
      answerId,
      language: "fr",
      ...frenchAnswer,
      published: frenchAnswer,
      publishedAt: new Date(clock - 2 * day),
      source: {
        question: "Audit answer?",
        shortAnswer: "",
        body: "## Getting started",
      },
    });
    await db.insert(schema.siteRedirects).values({
      id: redirectId,
      fromPath: `/Audit-${suffix}-Old`,
      toPath: path("about"),
      status: 301,
    });
    // The site offers French: the header's French copy is checked too.
    await db.delete(schema.siteSettings);
    await db
      .insert(schema.siteSettings)
      .values({ ...(settingsBefore[0] ?? { id: "site" }), languages: ["fr"] });
    const [existingHeader] = await db
      .select({ id: schema.pages.id, published: schema.pages.published })
      .from(schema.pages)
      .where(eq(schema.pages.slug, siteParts.header));
    const live = { title: "Header", description: "", content: {} };
    if (existingHeader) {
      headerId = existingHeader.id;
      if (!existingHeader.published) {
        headerWasUnpublished = true;
        await db
          .update(schema.pages)
          .set({ published: live })
          .where(eq(schema.pages.id, headerId));
      }
    } else {
      const header = extra("header", {
        slug: siteParts.header,
        title: "Header",
        published: live,
      });
      await db.insert(schema.pages).values(header);
      headerId = header.id;
    }
    const french = and(
      eq(schema.pageTranslations.pageId, headerId),
      eq(schema.pageTranslations.language, "fr"),
    );
    headerFrenchBefore = await db
      .select()
      .from(schema.pageTranslations)
      .where(french);
    await db.delete(schema.pageTranslations).where(french);
    const headerFrench = {
      ROOT: node("Page", {}, { nodes: ["link", "crew"] }),
      link: node("Button", { label: "Tarifs", href: path("fr-gone") }),
      // On every French page; only the French about page has it.
      crew: node("Button", { label: "Équipe", href: `#crew-${suffix}` }),
    };
    await db.insert(schema.pageTranslations).values({
      pageId: headerId,
      language: "fr",
      title: "En-tête",
      content: headerFrench,
      published: { title: "En-tête", description: "", content: headerFrench },
      publishedAt: new Date(clock - 2 * day),
    });
    const frenchPages = {
      home: { ROOT: node("Page", {}, { nodes: [] }) },
      about: {
        ROOT: node("Page", {}, { nodes: ["crew"] }),
        crew: node("FaqList", { anchor: `crew-${suffix}`, items: [] }),
      },
    };
    await db.insert(schema.pageTranslations).values(
      (["home", "about"] as const).map((name) => ({
        pageId: ids[name] as string,
        language: "fr",
        title: `Audit ${name} (FR)`,
        content: frenchPages[name],
        published: {
          title: `Audit ${name} (FR)`,
          description: "Une page",
          content: frenchPages[name],
        },
        publishedAt: new Date(clock - 2 * day),
      })),
    );
    // Real visitors wait 5 s for the home page's main content.
    await db.insert(schema.webVitals).values(
      Array.from({ length: 60 }, (_, index) => ({
        id: `audit-${suffix}-${index}`,
        metric: "LCP",
        value: 5000 + index,
        path: path("home"),
        device: "mobile",
        occurredAt: new Date(clock - 2 * day),
      })),
    );
    // And the page jumps around; "/home/" is the same page, with fewer
    // readings, so its fast reading doesn't win.
    await db.insert(schema.webVitals).values([
      ...Array.from({ length: 60 }, (_, index) => ({
        id: `audit-${suffix}-cls-${index}`,
        metric: "CLS",
        value: 0.4,
        path: path("home"),
        device: "mobile",
        occurredAt: new Date(clock - 2 * day),
      })),
      ...Array.from({ length: 55 }, (_, index) => ({
        id: `audit-${suffix}-slash-${index}`,
        metric: "LCP",
        value: 1000,
        path: `${path("home")}/`,
        device: "mobile",
        occurredAt: new Date(clock - 2 * day),
      })),
    ]);

    /* Who may run it ------------------------------------------------------ */

    assert.equal(
      (await call("GET", "/api/admin/automations/site-audit/latest")).status,
      401,
    );
    const before = await ok<SiteAuditState>(
      await call(
        "GET",
        "/api/admin/automations/site-audit/latest",
        viewer.cookie,
      ),
    );
    assert.deepEqual(before, {
      audit: null,
      run: null,
      running: null,
      failed: null,
    });
    for (const [method, url, body] of [
      ["POST", "/api/admin/automations/site-audit/run", undefined],
      ["PATCH", "/api/admin/automations/site-audit", { staleDays: 365 }],
    ] as const) {
      const refused = await call(method, url, viewer.cookie, body);
      assert.equal(refused.status, 403, url);
      assert.equal((await refused.json()).error.message, readOnlyMessage);
    }
    for (const [recipe, body] of [
      ["weekly-report", { staleDays: 90 }],
      ["site-audit", { staleDays: 3 }],
      ["site-audit", { staleDays: 5000 }],
    ] as const)
      assert.equal(
        (
          await call(
            "PATCH",
            `/api/admin/automations/${recipe}`,
            admin.cookie,
            body,
          )
        ).status,
        400,
        JSON.stringify(body),
      );
    const saved = await ok<Automation>(
      await call("PATCH", "/api/admin/automations/site-audit", admin.cookie, {
        staleDays: 365,
        channels: { slack: { on: true } },
      }),
    );
    assert.equal(saved.staleDays, 365);
    assert.deepEqual(saved.schedule, { weekday: 1, hour: 8 });
    assert.equal(saved.enabled, false);
    // It has no test send: Run now runs it for real.
    const noTest = await call(
      "POST",
      "/api/admin/automations/site-audit/test",
      admin.cookie,
    );
    assert.equal(noTest.status, 400);
    assert.match((await noTest.json()).error.message, /Run now/);

    /* Another server's run ------------------------------------------------- */

    const elsewhere = crypto.randomUUID();
    await db.insert(schema.automationRuns).values({
      id: elsewhere,
      recipe: "site-audit",
      trigger: "manual",
      status: "running",
      summary: "",
      output: {
        progress: {
          startedAt: now().toISOString(),
          checked: 3,
          total: 10,
          startedBy: "ada@example.com",
          trigger: "manual",
        },
      },
      actorEmail: "ada@example.com",
      createdAt: now(),
    });
    // Run now says it's already running, and who started it.
    const busy = await ok<SiteAuditStart>(
      await call("POST", "/api/admin/automations/site-audit/run", admin.cookie),
    );
    assert.equal(busy.alreadyRunning, true);
    assert.equal(busy.running?.startedBy, "ada@example.com");
    assert.equal(busy.running?.checked, 3);
    // The run log shows runs that ended, not this one.
    const during = await ok<AutomationRunList>(
      await call(
        "GET",
        "/api/admin/automations/site-audit/runs",
        viewer.cookie,
      ),
    );
    assert.equal(during.total, 0);
    // Nothing heard from it in 15 minutes: given up, and said so.
    clock += 16 * 60_000;
    await automations.expireAudits(now());
    const gaveUp = await ok<SiteAuditState>(
      await call(
        "GET",
        "/api/admin/automations/site-audit/latest",
        viewer.cookie,
      ),
    );
    assert.equal(gaveUp.running, null);
    assert.match(gaveUp.failed?.message ?? "", /stopped answering/);
    clock += 60_000;

    /* Run now -------------------------------------------------------------- */

    const started = await ok<SiteAuditStart>(
      await call("POST", "/api/admin/automations/site-audit/run", admin.cookie),
    );
    assert.equal(started.alreadyRunning, false);
    assert.ok(started.running, "the run reports its progress");
    assert.equal(started.running.startedBy, admin.email);
    await automations.auditSettled();
    const [entry] = await db
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.action, "automation.audit_run"),
          eq(schema.auditLog.actorId, admin.id),
        ),
      );
    assert.equal(entry?.targetId, "site-audit");

    const state = await ok<SiteAuditState>(
      await call(
        "GET",
        "/api/admin/automations/site-audit/latest",
        viewer.cookie,
      ),
    );
    assert.equal(state.running, null);
    assert.equal(state.failed, null);
    const audit = state.audit;
    assert.ok(audit);
    assert.equal(audit.staleDays, 365);
    const homePage = audit.pages.find((page) => page.pageId === ids.home);
    assert.ok(homePage, "the home page has problems");
    assert.equal(homePage.path, path("home"));
    assert.equal(homePage.editPath, `/admin/pages/${ids.home}/edit`);
    const found = homePage.issues.map((issue) => [issue.kind, issue.message]);
    // Each anchor problem says how to fix it, with the editor's controls.
    const pageFix =
      "To fix it, link to a heading in an Article block (“## Getting started” is #getting-started) or to an FAQ list's Anchor id, set in its Style panel.";
    const answerFix =
      "To fix it, link to one of the answer's headings: “## Getting started” is #getting-started.";
    for (const expected of [
      ["broken-link", `The link to ${path("gone")} goes nowhere`],
      ["broken-link", `The link to ${path("rich-gone")} goes nowhere`],
      [
        "unpublished-link",
        `The link to ${path("draft")} goes to a page that isn't published`,
      ],
      [
        "broken-anchor",
        `The link to #missing doesn't match anything on this page. ${pageFix}`,
      ],
      [
        "broken-anchor",
        `The link to #nowhere doesn't match anything on this page. ${pageFix}`,
      ],
      [
        "broken-anchor",
        `The link to ${path("about")}#nope lands on ${path("about")}, but nothing there is called “nope”. ${pageFix}`,
      ],
      [
        "broken-link",
        `The link to ${path("about")}#overlay-${slug("gone")} opens an overlay that doesn't exist`,
      ],
      ["broken-link", `The link to /audit-${suffix}-old goes nowhere`],
      // Links to other sites: one that isn't there, one that didn't answer.
      [
        "broken-link",
        "The link to https://gone.example.org/page answers 404: there's no page there",
      ],
      [
        "unreachable-link",
        "The link to https://down.example.org/ couldn't be reached: the site refused the connection",
      ],
      // Library files, deleted and private.
      [
        "broken-link",
        `The link to /media/${media.gone}/old.pdf goes to a file that isn't in the media library any more`,
      ],
      [
        "broken-link",
        `The link to /media/${media.secret}/plan.pdf goes to a private file in the media library, which visitors can't open`,
      ],
      // Referral links no approved affiliate has.
      [
        "broken-link",
        `The link to /r/${referral.paused} is a referral link no approved affiliate has, so it lands on the home page`,
      ],
      [
        "broken-link",
        `The link to /r/${referral.nobody} is a referral link no approved affiliate has, so it lands on the home page`,
      ],
      ["broken-link", `The link to /docs/nope-${suffix} goes nowhere`],
      ["missing-alt", "This image has no alt text"],
      ["missing-description", "This page has no meta description"],
    ])
      assert.ok(
        found.some(
          ([kind, message]) => kind === expected[0] && message === expected[1],
        ),
        `${expected[1]} in ${JSON.stringify(found)}`,
      );
    // Each problem says where it is, by the Layers name.
    const gone = homePage.issues.find((issue) => issue.target === path("gone"));
    assert.deepEqual(gone?.block, {
      id: "hero",
      name: "Button",
      text: "See plans",
    });
    assert.deepEqual(
      homePage.issues.find((issue) => issue.target === path("rich-gone"))
        ?.block,
      { id: "rich", name: "Text", text: "Read the old plan." },
    );
    const images = homePage.issues.filter(
      (issue) => issue.kind === "missing-alt",
    );
    assert.deepEqual(
      images.map((issue) => [issue.block?.name, issue.target]).sort(),
      [
        ["Article", `/media/${media.lib}/chart.png`],
        ["Blank photo", `/media/${media.blank}/blank.webp`],
        ["Hero image", `/media/${media.hero}/hero.webp`],
      ],
    );
    // One slow-page problem per page, with each number that's poor.
    const slow = homePage.issues.filter((issue) => issue.kind === "slow-page");
    assert.equal(slow.length, 1);
    assert.deepEqual(
      slow[0]?.metrics?.map((reading) => [reading.metric, reading.samples]),
      [
        ["LCP", 60],
        ["CLS", 60],
      ],
    );
    assert.match(
      slow[0]?.message ?? "",
      /main content .*; a quarter of visits see the page jump around/,
    );
    assert.equal(audit.counts.speed, 1);
    // The links that land, hidden blocks and decoration aren't problems.
    const all = JSON.stringify(homePage.issues.map((issue) => issue.target));
    for (const fine of [
      "#faq-0",
      "#main-content",
      "#getting-started",
      `${path("about")}#team`,
      "hidden-gone",
      "texture.webp",
      "dog.webp",
      "sunset.webp",
      "mailto",
      `overlay-${slug("news")}`,
      `/Audit-${suffix}-Old`,
      "example.org/somewhere",
      `/media/${media.lib}/sunset.webp`,
      `/r/${referral.code}`,
      `/r/${referral.link}`,
      "/docs/automations",
      "/design-system",
    ])
      assert.ok(!all.includes(fine), fine);
    // Each address on another site is checked once, a few at a time, with
    // the fragment dropped: the browser never sends it.
    assert.equal(
      probed.filter((url) => url === "https://example.org/somewhere").length,
      1,
    );
    assert.equal(probed.length, new Set(probed).size);
    assert.ok(mostAtOnce <= siteAuditLimits.externalAtOnce);
    assert.ok(audit.externalLinks >= 5);
    assert.equal(audit.externalChecked, probed.length);
    assert.equal(audit.externalSkipped, 0);
    assert.ok(audit.counts.unreachable >= 1);

    const aboutPage = audit.pages.find((page) => page.pageId === ids.about);
    assert.deepEqual(
      aboutPage?.issues.map((issue) => [issue.kind, issue.length]),
      [["long-description", 200]],
    );
    // The page nobody changed in a year, and not the one from this week.
    const stale = audit.stale.find((page) => page.pageId === ids.about);
    assert.ok(stale);
    assert.ok(stale.days >= 400);
    assert.ok(!audit.stale.some((page) => page.pageId === ids.home));
    assert.ok(audit.counts.links >= 7 && audit.counts.alt >= 3);
    assert.ok(audit.counts.stale >= 1);

    // A page whose copy can't be read is listed, and the rest still checked.
    const broken = audit.pages.find((page) => page.pageId === ids.broken);
    assert.deepEqual(
      broken?.issues.map((issue) => issue.kind),
      ["unchecked-page"],
    );
    assert.ok(audit.counts.unchecked >= 1);
    // A page behind a password needs no description.
    assert.ok(!audit.pages.some((page) => page.pageId === ids.locked));
    // The header's French copy, checked for the languages the site offers.
    const frenchHeader = audit.pages.find(
      (page) => page.kind === "header" && page.language === "fr",
    );
    assert.deepEqual(
      frenchHeader?.issues.map((issue) => issue.kind),
      ["broken-link", "broken-anchor"],
    );
    assert.equal(
      frenchHeader?.issues[0]?.message,
      `The link to ${path("fr-gone")} goes nowhere`,
    );
    // Its #anchor, judged on the French pages it's shown on: only the
    // French about page has it, so the fix names that page.
    assert.match(
      frenchHeader?.issues[1]?.message ?? "",
      new RegExp(
        `^The link to #crew-${suffix} doesn't match anything on \\d+ of the \\d+ pages it's shown on, like /fr/\\S+\\. To fix it, put the page in the link, like /fr/${slug("about")}#crew-${suffix}, so it opens the page that has it\\.$`,
      ),
    );
    assert.equal(
      frenchHeader?.editPath,
      `/admin/pages/${headerId}/edit?language=fr`,
    );
    // Overlays' #anchors, judged on the pages that open them.
    const overlayIssues = (name: string) =>
      audit.pages
        .find((page) => page.pageId === ids[name])
        ?.issues.map((issue) => [issue.kind, issue.message]);
    assert.deepEqual(overlayIssues("news"), [
      [
        "broken-anchor",
        `The link to #crew-${suffix} doesn't match anything on 1 of the 2 pages it's shown on, like ${path("home")}. To fix it, put the page in the link, like ${path("about")}#crew-${suffix}, so it opens the page that has it.`,
      ],
    ]);
    assert.deepEqual(overlayIssues("promo"), [
      [
        "broken-anchor",
        `The link to #missing-${suffix} doesn't match anything on the page it's shown on, ${path("about")}. ${pageFix}`,
      ],
    ]);
    // The answer's French copy is checked in its own words, and opens in
    // its translation editor.
    const frenchAnswerPage = audit.pages.find(
      (page) => page.pageId === answerId && page.language === "fr",
    );
    assert.equal(frenchAnswerPage?.kind, "answer");
    assert.equal(
      frenchAnswerPage?.path,
      localisedAnswerPath("fr", slug("answer")),
    );
    assert.equal(
      frenchAnswerPage?.editPath,
      `/admin/answers/${answerId}/translations/fr`,
    );
    assert.deepEqual(
      frenchAnswerPage?.issues.map((issue) => [issue.kind, issue.message]),
      [
        ["broken-link", `The link to ${path("fr-answer-gone")} goes nowhere`],
        [
          "broken-anchor",
          `The link to #nowhere doesn't match anything on this page. ${answerFix}`,
        ],
      ],
    );
    // The original lands: its link is to its own heading.
    assert.ok(
      !audit.pages.some((page) => page.pageId === answerId && !page.language),
    );

    // The run is logged with its counts; the problems stay on the server.
    // The viewer reads who ran it masked (PRD 114).
    assert.equal(state.run?.trigger, "manual");
    assert.equal(state.run?.actorEmail, maskEmail(admin.email));
    assert.equal(state.run?.status, "sent");
    assert.deepEqual(state.run?.output.audit?.counts, audit.counts);
    assert.equal("pages" in (state.run?.output.audit ?? {}), false);
    // Slack got the summary and the worst pages, with a link to the rest.
    const slack = posted.find((entry) => entry.url === slackUrl);
    assert.ok(slack);
    assert.match(String(slack.body.text), /site audit/);
    assert.match(slack.raw, /See every problem/);
    assert.match(slack.raw, /recipe=site-audit/);

    // Agents read the same audit, read-only.
    const tool = await call(
      "POST",
      "/api/agent/tools/get_site_audit",
      admin.cookie,
      { input: {} },
    );
    const answered = (
      await ok<{
        result: {
          audit: { pages: { pageId: string }[]; pagesLeftOut: number };
        };
      }>(tool)
    ).result;
    assert.ok(answered.audit.pages.some((page) => page.pageId === ids.home));
    assert.ok(answered.audit.pages.length <= 25);
    assert.equal(typeof answered.audit.pagesLeftOut, "number");

    /* Links to other sites, up to the limit ------------------------------- */

    // A page with more addresses on other sites than a run checks: the
    // first ones are checked, four at a time, and the rest are counted.
    const manyLinks = Array.from(
      { length: siteAuditLimits.externalLinks + 4 },
      (_, index) => `https://site-${index}.example.net/`,
    );
    const manyTree = {
      ROOT: node(
        "Page",
        {},
        { nodes: manyLinks.map((_, index) => `l${index}`) },
      ),
      ...Object.fromEntries(
        manyLinks.map((href, index) => [
          `l${index}`,
          node("Button", { label: `Link ${index}`, href }),
        ]),
      ),
    };
    await db.insert(schema.pages).values(
      extra("many", {
        published: {
          title: "Audit many",
          description: "A page of links",
          content: manyTree,
        },
      }),
    );
    probed.length = 0;
    mostAtOnce = 0;
    await ok<SiteAuditStart>(
      await call("POST", "/api/admin/automations/site-audit/run", admin.cookie),
    );
    await automations.auditSettled();
    const capped = (
      await ok<SiteAuditState>(
        await call(
          "GET",
          "/api/admin/automations/site-audit/latest",
          viewer.cookie,
        ),
      )
    ).audit;
    assert.ok(capped);
    assert.equal(probed.length, siteAuditLimits.externalLinks);
    assert.equal(new Set(probed).size, probed.length);
    assert.equal(mostAtOnce, siteAuditLimits.externalAtOnce);
    assert.equal(capped.externalChecked, siteAuditLimits.externalLinks);
    assert.ok(capped.externalSkipped >= 4, String(capped.externalSkipped));
    assert.match(
      siteAuditSkippedText(capped) ?? "",
      /addresses on other sites weren't checked: a run checks the first 300\.$/,
    );
    await db
      .delete(schema.pages)
      .where(eq(schema.pages.id, ids.many as string));

    /* On its schedule, once ------------------------------------------------ */

    posted.length = 0;
    await ok(
      await call("PATCH", "/api/admin/automations/site-audit", admin.cookie, {
        enabled: true,
      }),
    );
    // Turned on after this Monday's 08:00: it waits for next week.
    assert.equal(await automations.scheduledAudit(now()), "not-due");
    clock += 7 * day;
    // The tick starts it and doesn't wait for it: held at its links to
    // other sites, the audit is still running when the tick is back.
    let release = () => {};
    hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    let timer: NodeJS.Timeout | undefined;
    const tooLong = new Promise<"waited">((resolve) => {
      timer = setTimeout(() => resolve("waited"), 10_000);
    });
    const ticked = await Promise.race([
      automations.tick().then(() => "returned" as const),
      tooLong,
    ]);
    clearTimeout(timer);
    assert.equal(ticked, "returned");
    for (let tries = 0; inFlight === 0 && tries < 500; tries++)
      await new Promise((resolve) => setTimeout(resolve, 10));
    assert.ok(inFlight > 0, "the run reached the links to other sites");
    const midway = await ok<SiteAuditState>(
      await call(
        "GET",
        "/api/admin/automations/site-audit/latest",
        viewer.cookie,
      ),
    );
    assert.equal(midway.running?.trigger, "schedule");
    assert.equal(midway.running?.links?.checked, 0);
    assert.ok((midway.running?.links?.total ?? 0) >= 3);
    release();
    hold = null;
    await automations.auditSettled();
    assert.equal(await automations.scheduledAudit(now()), "not-due");
    const scheduled = await db
      .select()
      .from(schema.automationRuns)
      .where(
        and(
          eq(schema.automationRuns.recipe, "site-audit"),
          eq(schema.automationRuns.trigger, "schedule"),
        ),
      );
    assert.equal(scheduled.length, 1);
    assert.equal(scheduled[0]?.status, "sent");
    assert.equal(posted.length, 1);
    // Only the newest run keeps its problems by page; older ones keep counts.
    const withPages = await db
      .select({ trigger: schema.automationRuns.trigger })
      .from(schema.automationRuns)
      .where(
        and(
          eq(schema.automationRuns.recipe, "site-audit"),
          sql`${schema.automationRuns.output}->'audit' ? 'pages'`,
        ),
      );
    assert.deepEqual(withPages, [{ trigger: "schedule" }]);
  } finally {
    await reset();
    await db
      .delete(schema.webVitals)
      .where(
        inArray(schema.webVitals.path, [path("home"), `${path("home")}/`]),
      );
    await db
      .delete(schema.mediaAssets)
      .where(inArray(schema.mediaAssets.id, Object.values(media)));
    await db
      .delete(schema.siteRedirects)
      .where(eq(schema.siteRedirects.id, redirectId));
    await db.delete(schema.answers).where(eq(schema.answers.id, answerId));
    await db
      .delete(schema.affiliates)
      .where(inArray(schema.affiliates.id, affiliateIds));
    await db
      .delete(schema.affiliateGroups)
      .where(eq(schema.affiliateGroups.id, affiliateGroupId));
    if (headerId) {
      await db
        .delete(schema.pageTranslations)
        .where(
          and(
            eq(schema.pageTranslations.pageId, headerId),
            eq(schema.pageTranslations.language, "fr"),
          ),
        );
      if (headerFrenchBefore.length)
        await db.insert(schema.pageTranslations).values(headerFrenchBefore);
      if (headerWasUnpublished)
        await db
          .update(schema.pages)
          .set({ published: null })
          .where(eq(schema.pages.id, headerId));
    }
    await db.delete(schema.siteSettings);
    if (settingsBefore.length)
      await db.insert(schema.siteSettings).values(settingsBefore);
    if (pageIds.length)
      await db.delete(schema.pages).where(inArray(schema.pages.id, pageIds));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
