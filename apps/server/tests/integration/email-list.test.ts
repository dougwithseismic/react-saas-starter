/*
 * Admin → Emails as one list (PRD 146, part B), against a database: every
 * email by stream with who it goes to, whether it's on and when it last
 * went, from account mail to templates; each drawn as it sends. The demo
 * login reads it; someone signed out can't.
 */
import assert from "node:assert/strict";
import test from "node:test";
import {
  type EmailList,
  type EmailRendered,
  emailKinds,
  emailListId,
  newsletterPageSlugs,
} from "@repo/contracts";
import { createDatabase, eq, inArray, like, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";

test("every email in one list, each drawn as it sends", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    APP_NAME: "Acme",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const analytics = { capture() {}, identify() {}, async shutdown() {} };
  const auth = createAuth(db, env, analytics);
  const app = createApp(db, auth, env);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const flowId = `flow_list_${suffix}`;
  const users: string[] = [];
  const pagesBefore = await db
    .select({ id: schema.pages.id })
    .from(schema.pages)
    .where(
      inArray(
        schema.pages.slug,
        Object.values(newsletterPageSlugs) as string[],
      ),
    );

  async function account(name: string, role: "admin" | "viewer") {
    const email = `${name}-${suffix}@example.com`;
    const response = await auth.api.signUpEmail({
      body: { email, name, password: "correct-horse-battery-staple" },
      asResponse: true,
    });
    assert.equal(response.status, 200, await response.clone().text());
    const result = await response.json();
    users.push(result.user.id);
    await db
      .update(schema.user)
      .set({ role })
      .where(eq(schema.user.id, result.user.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, result.user.id));
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    return { cookie, email, name };
  }
  const call = (cookie: string, method: string, path: string, body?: unknown) =>
    app.request(`/api${path}`, {
      method,
      headers: {
        cookie,
        origin: env.APP_ORIGIN,
        "content-type": "application/json",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  async function ok<T>(response: Response, status = 200): Promise<T> {
    assert.equal(response.status, status, await response.clone().text());
    return (await response.json()) as T;
  }
  const preview = (cookie: string, id: string) =>
    call(cookie, "GET", `/admin/email/list/${encodeURIComponent(id)}/preview`);

  try {
    const admin = await account("list-admin", "admin");
    const viewer = await account("list-viewer", "viewer");

    assert.equal((await call("", "GET", "/admin/email/list")).status, 401);

    // A newsletter post, a campaign, and an automation with one email
    // that went to someone yesterday.
    const post = await ok<{ id: string }>(
      await call(admin.cookie, "POST", "/admin/newsletter/posts", {
        title: `Spring notes ${suffix}`,
      }),
      201,
    );
    const campaign = await ok<{ id: string }>(
      await call(admin.cookie, "POST", "/admin/newsletter/campaigns", {
        title: `Launch offer ${suffix}`,
        segmentId: null,
        start: {
          subject: "Our launch offer",
          preheader: "Ten percent off",
          body: "Everything is ten percent off this week.",
        },
      }),
      201,
    );
    // A campaign that went yesterday to two people, one of whom opened
    // it and clicked.
    const gone = await ok<{ id: string }>(
      await call(admin.cookie, "POST", "/admin/newsletter/campaigns", {
        title: `Sent offer ${suffix}`,
        segmentId: null,
      }),
      201,
    );
    const startedAt = new Date(Date.now() - 24 * 60 * 60 * 1000);
    await db
      .update(schema.newsletterPosts)
      .set({ status: "published", publishedAt: startedAt })
      .where(eq(schema.newsletterPosts.id, gone.id));
    await db.insert(schema.newsletterSends).values({
      id: `send_${suffix}`,
      postId: gone.id,
      kind: "broadcast",
      status: "sent",
      segment: { audience: "all", topics: [] },
      content: {},
      recipients: 2,
      startedAt,
      finishedAt: startedAt,
    });
    await db.insert(schema.newsletterDeliveries).values([
      {
        id: `delivery_a_${suffix}`,
        sendId: `send_${suffix}`,
        email: `a-${suffix}@example.com`,
        status: "delivered",
        sentAt: startedAt,
        openedAt: startedAt,
        clickedAt: startedAt,
      },
      {
        id: `delivery_b_${suffix}`,
        sendId: `send_${suffix}`,
        email: `b-${suffix}@example.com`,
        status: "delivered",
        sentAt: startedAt,
      },
    ]);
    // A post narrowed to a segment that's since been deleted, and a
    // campaign whose send was cancelled after it reached one person.
    const narrowed = await ok<{ id: string }>(
      await call(admin.cookie, "POST", "/admin/newsletter/posts", {
        title: `Narrowed notes ${suffix}`,
      }),
      201,
    );
    // The column's type leaves out segmentId, which the post editor adds.
    const narrowedTo = {
      audience: "paid",
      topics: [],
      segmentId: `seg_gone_${suffix}`,
    };
    await db
      .update(schema.newsletterPosts)
      .set({ segment: narrowedTo })
      .where(eq(schema.newsletterPosts.id, narrowed.id));
    const stopped = await ok<{ id: string }>(
      await call(admin.cookie, "POST", "/admin/newsletter/campaigns", {
        title: `Stopped offer ${suffix}`,
        segmentId: null,
      }),
      201,
    );
    await db
      .update(schema.newsletterPosts)
      .set({ status: "published", publishedAt: startedAt })
      .where(eq(schema.newsletterPosts.id, stopped.id));
    await db.insert(schema.newsletterSends).values({
      id: `send_stopped_${suffix}`,
      postId: stopped.id,
      kind: "broadcast",
      status: "cancelled",
      segment: { audience: "all", topics: [] },
      content: {},
      recipients: 1,
      startedAt,
    });
    await db.insert(schema.newsletterDeliveries).values({
      id: `delivery_stopped_${suffix}`,
      sendId: `send_stopped_${suffix}`,
      email: `c-${suffix}@example.com`,
      status: "delivered",
      sentAt: startedAt,
      openedAt: startedAt,
    });
    await db.insert(schema.automationFlows).values({
      id: flowId,
      name: `Onboarding ${suffix}`,
      status: "on",
      trigger: { type: "signed_up" },
      steps: [
        {
          id: "hello",
          type: "email",
          subject: "Hello {{first_name}}",
          preheader: "",
          body: "Hi {{first_name}}, welcome.",
        },
      ],
    });
    const sentAt = new Date(Date.now() - 24 * 60 * 60 * 1000);
    await db.insert(schema.automationFlowRuns).values({
      id: `run_${suffix}`,
      flowId,
      email: `someone-${suffix}@example.com`,
      entryKey: "once",
      status: "done",
    });
    await db.insert(schema.automationFlowSteps).values({
      id: `step_${suffix}`,
      runId: `run_${suffix}`,
      flowId,
      stepId: "hello",
      outcome: "sent",
      sentAt,
    });

    // The demo login reads the list.
    const list = await ok<EmailList>(
      await call(viewer.cookie, "GET", "/admin/email/list"),
    );
    const byStream = (stream: string) =>
      list.emails.filter((email) => email.stream === stream);
    assert.equal(byStream("account").length, emailKinds.length);
    for (const email of byStream("account")) {
      assert.equal(email.logged, false);
      assert.equal(email.lastSentAt, null);
      assert.ok(email.to);
    }
    assert.equal(
      new Set(list.emails.map((email) => email.id)).size,
      list.emails.length,
      "ids are unique",
    );

    const postRow = list.emails.find(
      (email) => email.id === emailListId({ kind: "post", postId: post.id }),
    );
    assert.equal(postRow?.id, emailListId({ kind: "post", postId: post.id }));
    assert.equal(postRow?.state, "draft");
    assert.equal(postRow?.to, "All subscribers");
    assert.equal(
      list.emails.find((email) => email.id === `post:${narrowed.id}`)?.to,
      "Paid subscribers in a segment that's gone",
    );

    const campaignRow = byStream("campaigns").find(
      (email) => email.id === `campaign:${campaign.id}`,
    );
    assert.equal(campaignRow?.name, `Launch offer ${suffix}`);
    assert.equal(campaignRow?.subject, "Our launch offer");
    assert.equal(campaignRow?.state, "draft");
    assert.equal(campaignRow?.to, "No segment picked yet");
    assert.equal(campaignRow?.lastSentAt, null);
    assert.equal(campaignRow?.results, null);
    const goneRow = list.emails.find(
      (email) => email.id === `campaign:${gone.id}`,
    );
    assert.equal(goneRow?.state, "sent");
    assert.equal(goneRow?.lastSentAt, startedAt.toISOString());
    assert.deepEqual(goneRow?.results, { recipients: 2, opens: 1, clicks: 1 });
    // Cancelled part way, it still says whom it reached.
    const stoppedRow = list.emails.find(
      (email) => email.id === `campaign:${stopped.id}`,
    );
    assert.equal(stoppedRow?.state, "off");
    assert.equal(stoppedRow?.note, "Its send was cancelled part way");
    assert.deepEqual(stoppedRow?.results, {
      recipients: 1,
      opens: 1,
      clicks: 0,
    });

    const flowRow = byStream("automations").find(
      (email) => email.id === `flow:${flowId}:hello`,
    );
    assert.equal(flowRow?.name, "Hello {{first_name}}");
    assert.equal(flowRow?.context, `Onboarding ${suffix}`);
    assert.equal(flowRow?.to, "People who sign up");
    assert.equal(flowRow?.lastSentAt, sentAt.toISOString());
    // On, but nothing can send without the newsletter's provider: off, and why.
    assert.equal(flowRow?.state, "off");
    assert.ok(flowRow?.note);

    const reports = byStream("automations").filter(
      (email) => email.ref.kind === "report",
    );
    assert.equal(reports.length, 3);
    assert.deepEqual(
      byStream("templates")
        .filter((email) => email.ref.kind === "starter")
        .map((email) => email.id),
      [
        "starter:announcement",
        "starter:product-update",
        "starter:digest",
        "starter:offer",
        "starter:event",
        "starter:letter",
      ],
    );

    // Each is drawn as it sends, with the reader asking.
    const campaignDrawn = await ok<EmailRendered>(
      await preview(viewer.cookie, `campaign:${campaign.id}`),
    );
    assert.match(campaignDrawn.html, /ten percent off this week/);
    assert.equal(campaignDrawn.bytes, Buffer.byteLength(campaignDrawn.html));
    const flowDrawn = await ok<EmailRendered>(
      await preview(viewer.cookie, `flow:${flowId}:hello`),
    );
    assert.match(flowDrawn.subject, /Hello list-viewer/);
    for (const id of [
      `post:${post.id}`,
      "account.magicLink",
      "reports.weekly-report",
      "starter:letter",
    ])
      assert.ok(
        (await ok<EmailRendered>(await preview(viewer.cookie, id))).html,
      );

    // Not one of the list's: not found.
    for (const id of [
      "nope:1",
      `post:${campaign.id}`,
      `flow:${flowId}:missing`,
      "account.nothing",
    ])
      assert.equal((await preview(admin.cookie, id)).status, 404, id);
  } finally {
    await db
      .delete(schema.automationFlows)
      .where(eq(schema.automationFlows.id, flowId));
    await db
      .delete(schema.newsletterPosts)
      .where(like(schema.newsletterPosts.title, `%${suffix}%`));
    if (!pagesBefore.length)
      await db
        .delete(schema.pages)
        .where(
          inArray(
            schema.pages.slug,
            Object.values(newsletterPageSlugs) as string[],
          ),
        );
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
