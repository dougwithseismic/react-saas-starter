import assert from "node:assert/strict";
import { createServer, type IncomingHttpHeaders } from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";
import {
  defaultFormSettings,
  type FormConnect,
  type FormDeliveryList,
  type FormDestination,
  type FormDestinationTest,
  type FormDetail,
  type FormSubmitResult,
  type WebhookDelivery,
  type WebhookEndpointCreated,
} from "@repo/contracts";
import { createDatabase, eq, inArray, schema, sql } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAlerts } from "../../src/modules/alerts/service.js";
import { createAudience } from "../../src/modules/audience/service.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import type { TransactionalEmail } from "../../src/modules/auth/email.js";
import { createDestinations } from "../../src/modules/forms/destinations.js";
import { createWebhooks } from "../../src/modules/webhooks/service.js";
import { testIp } from "./client-ip.js";

// PRD 74: each answer goes to the form's destinations (email, Slack, an
// auto-reply, the newsletter) and webhooks, once, and the inbox says where
// it went. Slack and the webhooks post to a local receiver; email is a fake.

const browser =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15";

type Received = { path: string; headers: IncomingHttpHeaders; body: string };

async function waitFor<T>(
  check: () =>
    | Promise<T | undefined | null | false>
    | T
    | undefined
    | null
    | false,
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

test("answers reach email, Slack, auto-replies, the newsletter and webhooks once", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    LOOPS_API_KEY: "loops_test_key",
    LOOPS_FORM_NOTIFICATION_TEMPLATE_ID: "tpl_form_notice",
    LOOPS_FORM_REPLY_TEMPLATE_ID: "tpl_form_reply",
    LOOPS_CONFIRM_SUBSCRIPTION_TEMPLATE_ID: "tpl_confirm",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);

  // The receiver: Slack posts and webhooks land here.
  const received: Received[] = [];
  const answers: Record<string, number> = {};
  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      const path = request.url ?? "";
      received.push({
        path,
        headers: request.headers,
        body: Buffer.concat(chunks).toString("utf8"),
      });
      response.writeHead(answers[path] ?? 200, {
        "content-type": "text/plain",
      });
      response.end(answers[path] ? "no_service" : "ok");
    });
  });
  await new Promise<void>((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve()),
  );
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const at = (path: string) => received.filter((entry) => entry.path === path);

  const emails: TransactionalEmail[] = [];
  const sendEmail = async (message: TransactionalEmail) => {
    emails.push(message);
  };
  const quiet = { warn() {}, error() {}, info() {} };
  const webhooks = createWebhooks(db, {
    allowLocal: true,
    timeoutMs: 2_000,
    manualCooldownMs: 0,
  });
  const audience = createAudience(db, env, { logger: quiet, sendEmail });
  // What the newsletter's signup was told, the referral code included.
  const signups: Array<{ email: string; referral: string | null }> = [];
  audience.onSubscribed((signup) => {
    signups.push(signup);
  });
  const alerts = createAlerts(db, { appOrigin: env.APP_ORIGIN });
  const destinations = createDestinations(db, env, {
    webhooks,
    audience,
    alerts,
    sendEmail,
    policy: { allowLocal: true },
  });
  const auth = createAuth(db, env);
  const app = createApp(
    db,
    auth,
    env,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    audience,
    undefined,
    alerts,
    webhooks,
    undefined,
    destinations,
  );

  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
  const users: string[] = [];
  const endpointIds: string[] = [];
  let formId = "";
  let draftedFormId = "";
  let toolTurnedOn = false;

  async function call(
    method: string,
    path: string,
    body?: unknown,
    cookie?: string,
  ) {
    return app.request(path, {
      method,
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        "user-agent": browser,
        [CLIENT_IP_HEADER]: testIp(),
        ...(cookie ? { cookie } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }
  async function ok<T>(response: Response, status = 200): Promise<T> {
    assert.equal(response.status, status, await response.clone().text());
    return response.json() as Promise<T>;
  }
  async function account(name: string) {
    const email = `${name}-${suffix}@example.com`;
    const response = await call("POST", "/api/auth/sign-up/email", {
      email,
      name,
      password: "correct-horse-battery-staple",
    });
    const result = await ok<{ user: { id: string } }>(response);
    users.push(result.user.id);
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    return { id: result.user.id, cookie, email };
  }

  try {
    const boss = await account("dest-admin");
    const member = await account("dest-member");
    const viewer = await account("dest-viewer");
    await db
      .update(schema.user)
      .set({ role: "viewer" })
      .where(eq(schema.user.id, viewer.id));
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, boss.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, boss.id));

    const created = await ok<FormDetail>(
      await call(
        "POST",
        "/api/admin/forms",
        { name: `Leads ${suffix}` },
        boss.cookie,
      ),
      201,
    );
    formId = created.id;
    const definition = {
      steps: [
        {
          id: "s1",
          fields: [
            {
              id: "f1",
              key: "name",
              type: "text",
              label: "Your name",
              required: true,
            },
            {
              id: "f2",
              key: "email",
              type: "email",
              label: "Email",
              required: true,
            },
            {
              id: "f3",
              key: "message",
              type: "textarea",
              label: "Message",
              required: true,
            },
            {
              id: "f4",
              key: "size",
              type: "select",
              label: "Team size",
              options: [
                { label: "1 to 10", value: "small" },
                { label: "11 to 50", value: "mid" },
              ],
            },
            {
              id: "f5",
              key: "consent",
              type: "checkbox",
              label: "Email me product news",
            },
          ],
        },
      ],
      settings: { ...defaultFormSettings, dailyCap: 1000 },
    };
    await ok(
      await call(
        "PATCH",
        `/api/admin/forms/${formId}`,
        { draft: definition },
        boss.cookie,
      ),
    );
    await ok(
      await call("POST", `/api/admin/forms/${formId}/publish`, {}, boss.cookie),
    );
    const base = `/api/admin/forms/${formId}`;

    // Admins only.
    assert.equal((await call("GET", `${base}/connect`)).status, 401);
    assert.equal(
      (await call("GET", `${base}/connect`, undefined, member.cookie)).status,
      403,
    );
    const empty = await ok<FormConnect>(
      await call("GET", `${base}/connect`, undefined, boss.cookie),
    );
    assert.deepEqual(empty.destinations, []);
    assert.deepEqual(empty.setup, {
      email: true,
      reply: true,
      newsletter: true,
      download: false,
      alertsChannel: false,
    });

    // Settings are checked against the form.
    const add = (config: unknown) =>
      call("POST", `${base}/destinations`, { config }, boss.cookie);
    assert.equal(
      (await add({ kind: "newsletter", field: "message" })).status,
      400,
    );
    assert.equal((await add({ kind: "slack", channel: "own" })).status, 400);
    assert.equal(
      (await add({ kind: "email", admins: false, to: [], subject: "Hi" }))
        .status,
      400,
    );

    const email = await ok<FormDestination>(
      await add({
        kind: "email",
        admins: true,
        to: ["team@example.com"],
        subject: "New lead: {{name}} ({{size}})",
      }),
      201,
    );
    const slack = await ok<FormDestination>(
      await add({ kind: "slack", channel: "own", url: `${origin}/slack` }),
      201,
    );
    // The address is never returned whole.
    assert.equal(slack.config.kind, "slack");
    assert.ok(
      slack.config.kind === "slack" && slack.config.urlHint?.includes("…"),
    );
    const reply = await ok<FormDestination>(
      await add({
        kind: "reply",
        subject: "Thanks, {{name}}",
        body: "Hi {{name}}, we got your note about {{message}}. {{gone}}",
      }),
      201,
    );
    const newsletter = await ok<FormDestination>(
      await add({ kind: "newsletter", field: "consent" }),
      201,
    );
    const hook = await ok<WebhookEndpointCreated>(
      await call(
        "POST",
        `${base}/webhooks`,
        { url: `${origin}/hook` },
        boss.cookie,
      ),
      201,
    );
    endpointIds.push(hook.id);
    assert.ok(hook.secret.startsWith("whsec_"));
    assert.deepEqual(hook.events, ["form.submitted"]);
    assert.deepEqual(hook.formIds, [formId]);
    const connected = await ok<FormConnect>(
      await call("GET", `${base}/connect`, undefined, boss.cookie),
    );
    assert.equal(connected.destinations.length, 4);
    assert.deepEqual(
      connected.webhooks.map((item) => item.id),
      [hook.id],
    );

    // A visitor's answer goes everywhere once.
    const submit = (answers: Record<string, unknown>, extra = {}) =>
      call("POST", `/api/forms/${created.slug}/submissions`, {
        elapsedMs: 6000,
        nickname: "",
        page: "/pricing",
        answers,
        ...extra,
      });
    const visitorEmail = `ada-${suffix}@example.com`;
    const first = await ok<FormSubmitResult>(
      await submit(
        {
          name: "Ada",
          email: visitorEmail,
          message: "We need SSO for <40> seats & more",
          size: "mid",
          consent: true,
        },
        // A newsletter referral from the landing address (PRD 100, part B).
        { referral: "abc23xyz9k" },
      ),
    );
    assert.ok(first.ok && first.id);
    const firstId = first.ok ? (first.id as string) : "";

    await waitFor(
      () => at("/slack").length === 1 && at("/hook").length === 1,
      "slack and webhook",
    );
    await waitFor(
      () => emails.filter((m) => m.kind === "formNotification").length === 2,
      "notices",
    );
    const notices = emails.filter((m) => m.kind === "formNotification");
    assert.deepEqual(
      notices.map((m) => m.email).sort(),
      [boss.email.toLowerCase(), "team@example.com"].sort(),
    );
    for (const notice of notices) {
      assert.equal(notice.subject, "New lead: Ada (11 to 50)");
      assert.equal(notice.replyTo, visitorEmail);
      assert.match(notice.body ?? "", /Message: We need SSO/);
      assert.match(notice.body ?? "", /Page: \/pricing/);
      assert.equal(
        notice.url,
        `http://localhost:4300/admin/forms/${formId}?tab=submissions&open=${firstId}`,
      );
    }
    const replies = await waitFor(() => {
      const list = emails.filter((m) => m.kind === "formReply");
      return list.length ? list : null;
    }, "auto-reply");
    assert.equal(replies[0]?.email, visitorEmail);
    assert.equal(replies[0]?.subject, "Thanks, Ada");
    assert.equal(replies[0]?.name, "Ada");
    // An unknown merge becomes empty.
    assert.equal(
      replies[0]?.body,
      "Hi Ada, we got your note about We need SSO for <40> seats & more. ",
    );

    const slackText = JSON.parse(at("/slack")[0]?.body ?? "{}").text as string;
    assert.match(slackText, new RegExp(`New answer to Leads ${suffix}`));
    assert.match(slackText, /Ada · ada-/);
    // Slack's control characters are escaped.
    assert.match(
      slackText,
      /\*Message:\* We need SSO for &lt;40&gt; seats &amp; more/,
    );
    assert.match(slackText, /\*Team size:\* 11 to 50/);
    assert.match(slackText, /From \/pricing/);
    assert.match(
      slackText,
      new RegExp(`open=${firstId}\\|Open it in the inbox>`),
    );

    const delivered = at("/hook")[0];
    assert.ok(delivered);
    assert.equal(delivered.headers["x-webhook-event"], "form.submitted");
    assert.equal(delivered.headers["x-form-submission-id"], firstId);
    const payload = JSON.parse(delivered.body);
    assert.equal(payload.type, "form.submitted");
    assert.deepEqual(payload.data.form, {
      id: formId,
      name: `Leads ${suffix}`,
      slug: created.slug,
    });
    assert.equal(payload.data.test, false);
    assert.equal(payload.data.submission.id, firstId);
    assert.equal(payload.data.submission.answers.email, visitorEmail);
    assert.deepEqual(
      payload.data.submission.fields.find(
        (f: { key: string }) => f.key === "size",
      ),
      { key: "size", label: "Team size", type: "select", value: "11 to 50" },
    );
    assert.equal(payload.data.submission.context.page, "/pricing");

    const subscriber = await waitFor(async () => {
      const [row] = await db
        .select()
        .from(schema.subscribers)
        .where(eq(schema.subscribers.email, visitorEmail));
      // The row is made first and its consent written just after.
      return row?.consentAt ? row : undefined;
    }, "subscriber");
    assert.equal(subscriber.status, "pending");
    assert.equal(subscriber.source, `form:${created.slug}`);
    assert.equal(subscriber.consentText, "Email me product news");
    // The referral rides along, so a friend who signs up through a form or
    // an overlay counts like one who used a signup block.
    assert.equal(
      signups.find((signup) => signup.email === visitorEmail)?.referral,
      "abc23xyz9k",
    );

    const firstLog = await waitFor(async () => {
      const list = await ok<FormDeliveryList>(
        await call(
          "GET",
          `${base}/submissions/${firstId}/deliveries`,
          undefined,
          boss.cookie,
        ),
      );
      return list.deliveries.every((d) => d.status === "sent") &&
        list.deliveries.length === 5
        ? list
        : null;
    }, "every delivery sent");
    assert.deepEqual(firstLog.deliveries.map((d) => d.kind).sort(), [
      "email",
      "newsletter",
      "reply",
      "slack",
      "webhook",
    ]);
    const lastSent = await ok<FormConnect>(
      await call("GET", `${base}/connect`, undefined, boss.cookie),
    );
    assert.ok(lastSent.destinations.every((d) => d.lastStatus === "sent"));

    // A viewer sees Connect with webhook addresses masked, and changes nothing.
    const viewed = await call(
      "GET",
      `${base}/connect`,
      undefined,
      viewer.cookie,
    );
    assert.equal(viewed.status, 200);
    const viewedText = await viewed.text();
    assert.ok(!viewedText.includes("/hook"), "no hook path for viewers");
    assert.equal(
      (
        await call(
          "POST",
          `${base}/destinations`,
          { config: { kind: "slack", channel: "alerts" } },
          viewer.cookie,
        )
      ).status,
      403,
    );

    // The same address within the hour gets no second auto-reply, and an
    // unticked box doesn't subscribe anyone.
    const second = await ok<FormSubmitResult>(
      await submit({
        name: "Ada",
        email: visitorEmail,
        message: "One more thing",
        consent: false,
      }),
    );
    const secondId = second.ok ? (second.id as string) : "";
    const secondLog = await waitFor(async () => {
      const list = await ok<FormDeliveryList>(
        await call(
          "GET",
          `${base}/submissions/${secondId}/deliveries`,
          undefined,
          boss.cookie,
        ),
      );
      return list.deliveries.every((d) => d.status !== "pending") ? list : null;
    }, "second deliveries");
    const byKind = Object.fromEntries(
      secondLog.deliveries.map((d) => [d.kind, d]),
    );
    assert.equal(byKind.reply?.status, "skipped");
    assert.equal(
      byKind.reply?.error,
      "Already replied to this address in the last hour",
    );
    assert.equal(byKind.newsletter?.status, "skipped");
    assert.equal(byKind.newsletter?.error, "Didn't tick the box");
    assert.equal(byKind.reply?.retryable, true);

    // Spam goes nowhere; restoring it sends it once.
    const spam = await ok<FormSubmitResult>(
      await submit(
        { name: "Bot", email: `bot-${suffix}@example.com`, message: "Buy now" },
        { nickname: "filled" },
      ),
    );
    assert.ok(spam.ok && spam.id === null);
    const [caught] = await db
      .select({ id: schema.formSubmissions.id })
      .from(schema.formSubmissions)
      .where(eq(schema.formSubmissions.email, `bot-${suffix}@example.com`));
    assert.ok(caught);
    const slackBefore = at("/slack").length;
    const hooksBefore = at("/hook").length;
    const bulk = (action: string) =>
      call(
        "POST",
        `${base}/submissions/bulk`,
        { ids: [caught.id], action },
        boss.cookie,
      );
    await ok(await bulk("restore"));
    await waitFor(
      () =>
        at("/slack").length === slackBefore + 1 &&
        at("/hook").length === hooksBefore + 1,
      "restored answer sent",
    );
    assert.equal(
      at("/hook").at(-1)?.headers["x-form-submission-id"],
      caught.id,
    );
    await ok(await bulk("spam"));
    await ok(await bulk("restore"));
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.equal(at("/slack").length, slackBefore + 1, "restored once");
    assert.equal(at("/hook").length, hooksBefore + 1, "webhook once");
    const [restoredRow] = await db
      .select({ context: schema.formSubmissions.context })
      .from(schema.formSubmissions)
      .where(eq(schema.formSubmissions.id, caught.id));
    assert.ok(
      (restoredRow?.context as { restoredAt?: string } | undefined)?.restoredAt,
    );

    // An answer an admin types in goes nowhere.
    const typed = await ok<{ id: string }>(
      await call(
        "POST",
        `${base}/submissions`,
        {
          answers: {
            name: "Grace",
            email: `grace-${suffix}@example.com`,
            message: "By phone",
          },
        },
        boss.cookie,
      ),
      201,
    );
    await new Promise((resolve) => setTimeout(resolve, 200));
    const typedLog = await ok<FormDeliveryList>(
      await call(
        "GET",
        `${base}/submissions/${typed.id}/deliveries`,
        undefined,
        boss.cookie,
      ),
    );
    assert.deepEqual(typedLog.deliveries, []);

    // A dead Slack address fails at once, says why, and can be sent again.
    answers["/slack"] = 404;
    const third = await ok<FormSubmitResult>(
      await submit({
        name: "Lin",
        email: `lin-${suffix}@example.com`,
        message: "Hello",
      }),
    );
    const thirdId = third.ok ? (third.id as string) : "";
    const failedSlack = await waitFor(async () => {
      const list = await ok<FormDeliveryList>(
        await call(
          "GET",
          `${base}/submissions/${thirdId}/deliveries`,
          undefined,
          boss.cookie,
        ),
      );
      return list.deliveries.find(
        (d) => d.kind === "slack" && d.status === "failed",
      );
    }, "slack failure");
    assert.match(failedSlack.error ?? "", /^Slack answered 404/);
    assert.equal(failedSlack.attempts, 1);
    delete answers["/slack"];
    const retried = await ok<FormDeliveryList>(
      await call(
        "POST",
        `${base}/submissions/${thirdId}/deliveries/${failedSlack.id}/retry`,
        {},
        boss.cookie,
      ),
    );
    assert.equal(
      retried.deliveries.find((d) => d.id === failedSlack.id)?.status,
      "sent",
    );
    assert.equal(
      (
        await call(
          "POST",
          `${base}/submissions/${thirdId}/deliveries/${failedSlack.id}/retry`,
          {},
          boss.cookie,
        )
      ).status,
      409,
    );

    // Tests: an auto-reply's goes to the admin; Slack's says it's a test.
    emails.length = 0;
    const replyTest = await ok<FormDestinationTest>(
      await call(
        "POST",
        `${base}/destinations/${reply.id}/test`,
        {},
        boss.cookie,
      ),
    );
    assert.equal(replyTest.status, "sent");
    assert.equal(emails.at(-1)?.email, boss.email);
    assert.equal(emails.at(-1)?.html, undefined, "plain text has no HTML");

    // Formatted (PRD 97 part B): HTML with the answers as words, a text
    // version with the addresses, and no unsafe links.
    assert.equal(
      (
        await call(
          "PATCH",
          `${base}/destinations/${reply.id}`,
          {
            config: {
              kind: "reply",
              subject: "Thanks, {{name}}",
              body: "Hi [there](javascript:alert(1))",
              format: "markdown",
            },
          },
          boss.cookie,
        )
      ).status,
      400,
    );
    const formatted = await ok<FormDestination>(
      await call(
        "PATCH",
        `${base}/destinations/${reply.id}`,
        {
          config: {
            kind: "reply",
            subject: "Thanks, {{name}}",
            body: "Hi {{name}},\n\nWe got **your note**. Our [pricing](/pricing) has more.\n\n- One\n- Two",
            format: "markdown",
          },
        },
        boss.cookie,
      ),
    );
    assert.ok(
      formatted.config.kind === "reply" &&
        formatted.config.format === "markdown",
    );
    emails.length = 0;
    await ok<FormDestinationTest>(
      await call(
        "POST",
        `${base}/destinations/${reply.id}/test`,
        {},
        boss.cookie,
      ),
    );
    const formattedReply = emails.at(-1);
    assert.match(formattedReply?.html ?? "", /<strong>your note<\/strong>/);
    assert.match(
      formattedReply?.html ?? "",
      /href="http:\/\/localhost:4300\/pricing"/,
    );
    assert.match(formattedReply?.html ?? "", /<ul style="[^"]+"><li/);
    assert.match(
      formattedReply?.body ?? "",
      /We got your note\. Our pricing \(http:\/\/localhost:4300\/pricing\) has more\.\n\n- One\n- Two/,
    );
    const slackTest = await ok<FormDestinationTest>(
      await call(
        "POST",
        `${base}/destinations/${slack.id}/test`,
        {},
        boss.cookie,
      ),
    );
    assert.equal(slackTest.status, "sent");
    assert.match(
      JSON.parse(at("/slack").at(-1)?.body ?? "{}").text,
      /^\*Test: New answer/,
    );
    const newsletterTest = await ok<FormDestinationTest>(
      await call(
        "POST",
        `${base}/destinations/${newsletter.id}/test`,
        {},
        boss.cookie,
      ),
    );
    assert.equal(newsletterTest.status, "sent");

    // A sample webhook, marked as a test, with the form's fields.
    const sample = await ok<WebhookDelivery>(
      await call("POST", `${base}/webhooks/${hook.id}/sample`, {}, boss.cookie),
    );
    assert.equal(sample.status, "delivered");
    const samplePayload = JSON.parse(at("/hook").at(-1)?.body ?? "{}");
    assert.equal(samplePayload.data.test, true);
    assert.equal(samplePayload.data.form.id, formId);

    // Editing keeps the saved Slack address; a turned-off one gets nothing.
    const edited = await ok<FormDestination>(
      await call(
        "PATCH",
        `${base}/destinations/${slack.id}`,
        { config: { kind: "slack", channel: "own" }, enabled: false },
        boss.cookie,
      ),
    );
    assert.equal(edited.enabled, false);
    assert.equal(
      (
        await call(
          "PATCH",
          `${base}/destinations/${slack.id}`,
          { config: { kind: "reply", subject: "x", body: "y" } },
          boss.cookie,
        )
      ).status,
      400,
    );
    const [stored] = await db
      .select({ config: schema.formDestinations.config })
      .from(schema.formDestinations)
      .where(eq(schema.formDestinations.id, slack.id));
    assert.equal(
      (stored?.config as { url?: string } | undefined)?.url,
      `${origin}/slack`,
    );
    const fourth = await ok<FormSubmitResult>(
      await submit({
        name: "Mo",
        email: `mo-${suffix}@example.com`,
        message: "Hi",
      }),
    );
    const fourthId = fourth.ok ? (fourth.id as string) : "";
    const fourthLog = await waitFor(async () => {
      const list = await ok<FormDeliveryList>(
        await call(
          "GET",
          `${base}/submissions/${fourthId}/deliveries`,
          undefined,
          boss.cookie,
        ),
      );
      return list.deliveries.length === 4 ? list : null;
    }, "fourth deliveries");
    assert.ok(!fourthLog.deliveries.some((d) => d.kind === "slack"));

    // Removing one; the form's other destinations stay.
    await ok(
      await call(
        "DELETE",
        `${base}/destinations/${email.id}`,
        undefined,
        boss.cookie,
      ),
    );
    assert.equal(
      (
        await call(
          "DELETE",
          `${base}/destinations/${email.id}`,
          undefined,
          boss.cookie,
        )
      ).status,
      404,
    );
    const after = await ok<FormConnect>(
      await call("GET", `${base}/connect`, undefined, boss.cookie),
    );
    assert.equal(after.destinations.length, 3);

    // Agents read forms and their answers, and draft forms (PRD 74).
    const tool = async (name: string, input: unknown) => {
      const reply = await call(
        "POST",
        `/api/agent/tools/${name}`,
        { input },
        boss.cookie,
      );
      return {
        status: reply.status,
        body: (await reply.json()) as {
          ok: boolean;
          // biome-ignore lint/suspicious/noExplicitAny: each tool answers its own shape
          result: any;
        },
      };
    };
    const listed = await tool("list_forms", {});
    assert.ok(
      listed.body.result.forms.some(
        (form: { id: string }) => form.id === formId,
      ),
    );
    const got = await tool("get_form", { formId });
    assert.ok(
      got.body.result.questions.some(
        (question: { key: string }) => question.key === "email",
      ),
    );
    const inbox = await tool("list_form_submissions", { formId });
    assert.equal(inbox.status, 200);
    assert.ok(inbox.body.result.total >= 1);
    assert.ok(
      inbox.body.result.submissions.every(
        (entry: { status: string }) => entry.status !== "spam",
      ),
    );
    assert.ok(
      inbox.body.result.submissions.some((entry: { answers: string[] }) =>
        entry.answers.some((line) => line.includes(visitorEmail)),
      ),
    );
    // Writing tools start off; once on, a draft never goes live.
    assert.notEqual(
      (await tool("draft_form", { name: "Agent form" })).status,
      200,
    );
    await ok(
      await call(
        "PATCH",
        "/api/admin/agent-tools/draft_form",
        { mode: "on" },
        boss.cookie,
      ),
    );
    toolTurnedOn = true;
    const drafted = await tool("draft_form", {
      name: `Agent form ${suffix}`,
      template: "contact",
    });
    assert.equal(drafted.status, 200, JSON.stringify(drafted.body));
    draftedFormId = drafted.body.result.form.id;
    assert.equal(drafted.body.result.form.status, "draft");
    const stale = await tool("draft_form", {
      name: `Leads ${suffix}`,
      formId,
      updatedAt: "2000-01-01T00:00:00.000Z",
      definition: got.body.result.draft,
    });
    assert.equal(stale.status, 409);

    // Deleting a form turns off the webhooks that heard only it, rather than
    // leaving them to hear every form.
    const orphan = await ok<WebhookEndpointCreated>(
      await call(
        "POST",
        `/api/admin/forms/${draftedFormId}/webhooks`,
        { url: `${origin}/hook` },
        boss.cookie,
      ),
      201,
    );
    endpointIds.push(orphan.id);
    assert.equal(
      (
        await call(
          "DELETE",
          `/api/admin/forms/${draftedFormId}`,
          undefined,
          boss.cookie,
        )
      ).status,
      200,
    );
    draftedFormId = "";
    const [orphaned] = await db
      .select()
      .from(schema.webhookEndpoints)
      .where(eq(schema.webhookEndpoints.id, orphan.id));
    assert.equal(orphaned?.enabled, false);
    assert.equal(orphaned?.disabledReason, "Its form was deleted");

    // Every change is in the audit log.
    const actions = await db
      .select({ action: schema.auditLog.action })
      .from(schema.auditLog)
      .where(eq(schema.auditLog.actorId, boss.id));
    const names = new Set(actions.map((row) => row.action));
    for (const action of [
      "form.destination_added",
      "form.destination_updated",
      "form.destination_removed",
      "form.destination_tested",
      "form.delivery_retried",
      "webhook.created",
      "webhook.test_sent",
    ])
      assert.ok(names.has(action), `audited ${action}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    if (toolTurnedOn)
      await db
        .delete(schema.agentToolSettings)
        .where(eq(schema.agentToolSettings.name, "draft_form"));
    if (draftedFormId)
      await db.delete(schema.forms).where(eq(schema.forms.id, draftedFormId));
    if (formId)
      await db.delete(schema.forms).where(eq(schema.forms.id, formId));
    if (endpointIds.length)
      await db
        .delete(schema.webhookEndpoints)
        .where(inArray(schema.webhookEndpoints.id, endpointIds));
    await db
      .delete(schema.subscribers)
      .where(
        sql`${schema.subscribers.email} like ${`%-${suffix}@example.com`}`,
      );
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
