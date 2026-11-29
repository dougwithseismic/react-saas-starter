import assert from "node:assert/strict";
import test from "node:test";
import type { AlertSettings } from "@repo/contracts";
import { and, createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAlerts } from "../../src/modules/alerts/service.js";
import { createAuth } from "../../src/modules/auth/auth.js";

const slack =
  "https://hooks.slack.com/services/T0SECRET/B0SECRET/abcdefSECRETpath1234";

type Posted = { url: string; body: Record<string, unknown> };

test("admin alerts post once, retry with backoff and keep the webhook secret", {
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
  let clock = Date.parse("2026-11-29T09:00:00Z");
  const posted: Posted[] = [];
  let answer: () => Response = () => new Response("ok");
  const alerts = createAlerts(db, {
    appOrigin: env.APP_ORIGIN,
    now: () => new Date(clock),
    fetch: (async (url: string, init: RequestInit) => {
      posted.push({ url, body: JSON.parse(String(init.body)) });
      return answer();
    }) as typeof fetch,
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
    alerts,
  );
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const users: string[] = [];
  const reset = async () => {
    await db.delete(schema.alertDeliveries);
    await db.delete(schema.alertSettings);
  };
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
  const rows = () => db.select().from(schema.alertDeliveries);

  try {
    await reset();

    // No webhook: nothing is queued, so turning alerts on later doesn't
    // flood a channel with old news.
    await alerts.enqueue("experiment.ready", {
      key: "experiment.ready:early",
      title: "Early",
    });
    assert.equal((await rows()).length, 0);

    // Only admins.
    assert.equal((await call("GET", "/api/admin/alerts")).status, 401);
    const member = await account("alerts-member");
    assert.equal(
      (await call("GET", "/api/admin/alerts", member.cookie)).status,
      403,
    );
    assert.equal(
      (
        await call("PUT", "/api/admin/alerts", member.cookie, {
          webhookUrl: slack,
        })
      ).status,
      403,
    );
    const admin = await account("alerts-admin");
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, admin.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, admin.id));

    // Not https, or a private address: refused.
    for (const webhookUrl of [
      "http://hooks.slack.com/services/x",
      "https://127.0.0.1/hook",
      "https://localhost/hook",
    ])
      assert.equal(
        (await call("PUT", "/api/admin/alerts", admin.cookie, { webhookUrl }))
          .status,
        400,
        webhookUrl,
      );

    const saved = await call("PUT", "/api/admin/alerts", admin.cookie, {
      webhookUrl: slack,
    });
    assert.equal(saved.status, 200, await saved.clone().text());
    const savedText = await saved.text();
    assert.ok(!savedText.includes("SECRET"), "the webhook leaked");
    const settings: AlertSettings = JSON.parse(savedText);
    assert.deepEqual(settings.webhook, {
      masked: "hooks.slack.com/…1234",
      kind: "slack",
    });
    assert.ok(settings.events.every((event) => event.on));
    const [audit] = await db
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.actorId, admin.id),
          eq(schema.auditLog.action, "alerts.settings_updated"),
        ),
      );
    assert.ok(audit, "the change is audited");
    assert.ok(
      !JSON.stringify(audit).includes("SECRET"),
      "the audit log kept the webhook",
    );

    // The test message.
    const tested = await call("POST", "/api/admin/alerts/test", admin.cookie);
    assert.deepEqual(await tested.json(), { ok: true, error: null });
    assert.equal(posted.length, 1);
    assert.equal(posted[0]?.url, slack);
    assert.match(String(posted[0]?.body.text), /\*Alerts are working\*/);

    // An alert goes out once, with an escaped title and a full link.
    posted.length = 0;
    for (let i = 0; i < 2; i += 1)
      await alerts.enqueue("experiment.ready", {
        key: "experiment.ready:exp_1",
        title: "“Hero <b>” is ready to call",
        body: "B is ahead by 12%.",
        url: "/admin/experiments/exp_1",
      });
    assert.equal(posted.length, 1);
    assert.equal(
      posted[0]?.body.text,
      "*“Hero &lt;b&gt;” is ready to call*\nB is ahead by 12%.\n<http://localhost:4300/admin/experiments/exp_1|Open it>",
    );
    const [sent] = await rows();
    assert.equal(sent?.status, "sent");
    assert.equal(sent?.attempts, 1);

    // A muted event doesn't go out.
    const muted = await call("PUT", "/api/admin/alerts", admin.cookie, {
      muted: ["affiliate.applied"],
    });
    assert.equal(muted.status, 200);
    posted.length = 0;
    await alerts.enqueue("affiliate.applied", {
      key: "affiliate.applied:a1",
      title: "Ada applied",
    });
    assert.equal(posted.length, 0);

    // A failing webhook: retried with backoff, then given up and shown.
    answer = () => new Response("no_service", { status: 404 });
    await alerts.enqueue("payment.failed", {
      key: "payment.failed:in_1",
      title: "A customer's payment failed",
    });
    const failing = async () =>
      (await rows()).find((row) => row.key === "payment.failed:in_1");
    let row = await failing();
    assert.equal(row?.status, "pending");
    assert.equal(row?.attempts, 1);
    assert.equal(row?.lastError, "The webhook answered 404: no_service");
    assert.equal(row?.nextAttemptAt.getTime(), clock + 60_000);
    // Not due yet: nothing is posted.
    const before = posted.length;
    await alerts.deliver();
    assert.equal(posted.length, before);
    for (let attempt = 2; attempt <= 5; attempt += 1) {
      clock = (await failing())?.nextAttemptAt.getTime() ?? clock;
      await alerts.deliver();
    }
    row = await failing();
    assert.equal(row?.status, "failed");
    assert.equal(row?.attempts, 5);
    const listed: AlertSettings = await (
      await call("GET", "/api/admin/alerts", admin.cookie)
    ).json();
    assert.equal(listed.failed, 1);
    assert.equal(
      listed.deliveries.find((entry) => entry.status === "failed")?.lastError,
      "The webhook answered 404: no_service",
    );

    // Retried from Admin → Alerts once the webhook works again.
    answer = () => new Response("ok");
    const retried = await call(
      "POST",
      `/api/admin/alerts/deliveries/${row?.id}/retry`,
      admin.cookie,
    );
    assert.equal(retried.status, 200, await retried.clone().text());
    assert.equal((await failing())?.status, "sent");
    assert.equal(
      (
        await call(
          "POST",
          `/api/admin/alerts/deliveries/${row?.id}/retry`,
          admin.cookie,
        )
      ).status,
      404,
    );

    // Billing's listener: a failed payment with the amount, after commit.
    posted.length = 0;
    const later: (() => void)[] = [];
    const [listener] = alerts.hooks.invoicePaymentFailed;
    await listener?.(
      {
        eventId: "evt_1",
        invoiceId: "in_2",
        organizationId: "org_1",
        organizationName: "Acme",
        amountDue: 4900,
        currency: "usd",
      },
      undefined as never,
      { afterCommit: (task) => later.push(task) },
    );
    assert.equal(posted.length, 0, "nothing before the commit");
    for (const task of later) task();
    await new Promise((resolve) => setTimeout(resolve, 50));
    await alerts.deliver();
    assert.match(String(posted[0]?.body.text), /Acme owes \$49\.00/);

    // Clearing the webhook stops alerts.
    const cleared = await call("PUT", "/api/admin/alerts", admin.cookie, {
      webhookUrl: "",
    });
    assert.equal(((await cleared.json()) as AlertSettings).webhook, null);
  } finally {
    await reset();
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
