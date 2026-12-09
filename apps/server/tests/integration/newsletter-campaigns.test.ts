/*
 * Campaigns (PRD 145, part C) against a real database, with a fake
 * transport and DNS table (nothing reaches a provider): admins only; a
 * campaign is created from a template's words, kept out of the posts list
 * and always email only; who it reaches in its segment, with a sample by
 * name and who it leaves out and why (no newsletter subscription, never
 * confirmed, unsubscribed, suppressed); no send without a segment, and a
 * scheduled one keeps its segment; the segment names the campaign that
 * uses it; the send reaches exactly the confirmed subscribers in the
 * segment, with one-click unsubscribe, and the list shows the results.
 */
import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import test from "node:test";
import { and, createDatabase, eq, inArray, like, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { maskEmail } from "../../src/lib/demo-privacy.js";
import { createAudience } from "../../src/modules/audience/service.js";
import { createAudit } from "../../src/modules/audit/service.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { fakeTransport } from "../../src/modules/email/transport.js";
import { reachLimit } from "../../src/modules/newsletter/campaign-routes.js";
import type { DnsResolver } from "../../src/modules/newsletter/dns.js";
import { createNewsletter } from "../../src/modules/newsletter/index.js";
import { testIp } from "./client-ip.js";

test("campaigns: one email to a segment, its reach and its results", {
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
  const analytics = { capture() {}, identify() {}, async shutdown() {} };
  const auth = createAuth(db, env, analytics);
  const logger = { info() {}, warn() {} };
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
  const domain = `news-${suffix}.example.com`;
  const dns: Record<string, string[]> = {};
  const resolver: DnsResolver = {
    txt: async (name) => dns[`TXT ${name}`] ?? [],
    mx: async (name) => dns[`MX ${name}`] ?? [],
    cname: async (name) => dns[`CNAME ${name}`] ?? [],
  };
  const clock = new Date();
  const transport = fakeTransport({ idempotent: true });
  const audience = createAudience(db, env, { logger: logger as never });
  const newsletter = createNewsletter(db, env, {
    logger,
    audience,
    audit: createAudit(db),
    provider: { kind: "resend", transport, problem: null, webhook: true },
    resolver,
    now: () => clock,
  });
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
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    newsletter,
  );
  const tag = `campaign-${suffix}`;
  const users: string[] = [];
  const subscriberIds: string[] = [];
  const emails: string[] = [];
  const segmentIds: string[] = [];
  const [settingsBefore] = await db
    .select()
    .from(schema.newsletterSettings)
    .where(eq(schema.newsletterSettings.id, "newsletter"));

  async function call(
    method: string,
    path: string,
    cookie?: string,
    body?: unknown,
  ) {
    return app.request(path, {
      method,
      redirect: "manual",
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        "x-forwarded-for": testIp(),
        ...(cookie ? { cookie } : {}),
      },
      ...(body === undefined
        ? {}
        : { body: typeof body === "string" ? body : JSON.stringify(body) }),
    });
  }
  async function ok(response: Response, status = 200) {
    assert.equal(response.status, status, await response.clone().text());
    return response.json();
  }
  async function signup(name: string, role?: "admin" | "viewer") {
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
      .set({ emailVerified: true, ...(role ? { role } : {}) })
      .where(eq(schema.user.id, result.user.id));
    if (role)
      await db
        .update(schema.session)
        .set({ passkeyVerifiedAt: new Date() })
        .where(eq(schema.session.userId, result.user.id));
    return { cookie, id: result.user.id as string, email };
  }
  const sha256 = (text: string) =>
    createHash("sha256").update(text).digest("hex");
  const tokenFor = (purpose: string, id: string) =>
    createHmac("sha256", env.BETTER_AUTH_SECRET)
      .update(`audience:${purpose}:${id}`)
      .digest("base64url");
  async function subscriber(
    name: string,
    status: string,
    { consent = true, tagged = true } = {},
  ) {
    const id = crypto.randomUUID();
    const email = `${name}-${suffix}@example.com`;
    await db.insert(schema.subscribers).values({
      id,
      email,
      status,
      source: "test",
      consentAt: consent ? new Date() : null,
      confirmTokenHash: sha256(tokenFor("confirm", id)),
      unsubscribeTokenHash: sha256(tokenFor("unsubscribe", id)),
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    subscriberIds.push(id);
    emails.push(email);
    if (tagged) await db.insert(schema.automationTags).values({ email, tag });
    return { id, email };
  }
  const broadcastTo = (address: string) =>
    transport
      .sent()
      .filter(
        (email) => email.to === address && !email.subject.startsWith("[Test"),
      );

  try {
    const admin = await signup("cmp-admin", "admin");
    const member = await signup("cmp-member");

    // Admins only, on the server.
    for (const [method, path, body] of [
      ["GET", "/api/admin/newsletter/campaigns"],
      ["POST", "/api/admin/newsletter/campaigns", { title: "Nope" }],
      ["GET", "/api/admin/newsletter/campaigns/x/reach"],
    ] as const) {
      assert.equal((await call(method, path, undefined, body)).status, 401);
      assert.equal((await call(method, path, member.cookie, body)).status, 403);
    }

    // Sending settings, and records that pass.
    await ok(
      await call("PUT", "/api/admin/newsletter/settings", admin.cookie, {
        fromName: "Fieldnotes",
        fromLocal: "hello",
        domain,
        replyTo: "",
        postalAddress: "1 Harbour Row, Leith, EH6 6LX",
        testEmails: [],
        warmup: false,
        dkimTokens: [],
      }),
    );
    dns[`MX send.${domain}`] = ["feedback-smtp.us-east-1.amazonses.com"];
    dns[`TXT send.${domain}`] = ["v=spf1 include:amazonses.com ~all"];
    dns[`TXT _dmarc.${domain}`] = ["v=DMARC1; p=quarantine"];
    dns[`TXT resend._domainkey.${domain}`] = [`p=${"Q".repeat(216)}`];
    const checked = await ok(
      await call("POST", "/api/admin/newsletter/dns-check", admin.cookie),
    );
    assert.equal(checked.passes, true);

    // The segment: everyone tagged. In it, two confirmed subscribers (one
    // with an account), and five it can't email, each for a reason.
    await signup("cmp-buyer");
    const buyerSub = await subscriber("cmp-buyer", "confirmed");
    const reader = await subscriber("cmp-reader", "confirmed");
    await subscriber("cmp-pending", "pending");
    await subscriber("cmp-download", "pending", { consent: false });
    const left = await subscriber("cmp-left", "unsubscribed");
    const bounced = await subscriber("cmp-bounced", "confirmed");
    await db.insert(schema.newsletterSuppressions).values({
      email: bounced.email,
      reason: "bounce",
    });
    const accountOnly = await signup("cmp-account");
    await db.insert(schema.automationTags).values({
      email: accountOnly.email,
      tag,
    });
    emails.push(accountOnly.email);
    // Confirmed, but not in the segment.
    const outside = await subscriber("cmp-outside", "confirmed", {
      tagged: false,
    });
    const segment = await ok(
      await call("POST", "/api/admin/automations/segments", admin.cookie, {
        name: `Buyers ${suffix}`,
        rules: { match: "all", conditions: [{ type: "has_tag", tag }] },
      }),
      201,
    );
    segmentIds.push(segment.id);

    // A campaign names a segment that exists, or none yet.
    const missing = await call(
      "POST",
      "/api/admin/newsletter/campaigns",
      admin.cookie,
      { title: `Gone ${suffix}`, segmentId: "no-such-segment" },
    );
    assert.equal(missing.status, 400);
    const draft = await ok(
      await call("POST", "/api/admin/newsletter/campaigns", admin.cookie, {
        title: `Undecided ${suffix}`,
      }),
      201,
    );
    assert.equal(draft.kind, "campaign");
    assert.equal(draft.delivery, "email");
    assert.equal(draft.segment.segmentId, null);

    // From a template's words, to the segment.
    const created = await ok(
      await call("POST", "/api/admin/newsletter/campaigns", admin.cookie, {
        title: `Spring sale ${suffix}`,
        segmentId: segment.id,
        start: {
          subject: `Twenty percent off ${suffix}`,
          preheader: "Until Sunday",
          body: "Everything is twenty percent off until Sunday.",
        },
      }),
      201,
    );
    assert.equal(created.kind, "campaign");
    assert.equal(created.delivery, "email");
    assert.equal(created.comments, false);
    assert.equal(created.subject, `Twenty percent off ${suffix}`);
    assert.equal(created.segment.segmentId, segment.id);
    const postPath = `/api/admin/newsletter/posts/${created.id}`;

    // Campaigns have their own list; the posts list leaves them out.
    const listed = await ok(
      await call("GET", "/api/admin/newsletter/campaigns", admin.cookie),
    );
    const row = listed.campaigns.find(
      (each: { id: string }) => each.id === created.id,
    );
    assert.deepEqual(row?.segment, { id: segment.id, name: segment.name });
    assert.equal(row?.status, "draft");
    assert.equal(row?.send, null);
    const postsList = await ok(
      await call("GET", "/api/admin/newsletter/posts", admin.cookie),
    );
    assert.ok(
      !postsList.posts.some(
        (each: { id: string }) =>
          each.id === created.id || each.id === draft.id,
      ),
    );

    // The reach: the two confirmed subscribers, by name where there's an
    // account, and who's left out and why.
    const reach = await ok(
      await call(
        "GET",
        `/api/admin/newsletter/campaigns/${created.id}/reach`,
        admin.cookie,
      ),
    );
    assert.deepEqual(reach.segment, { id: segment.id, name: segment.name });
    assert.equal(reach.total, 2);
    assert.deepEqual(reach.sample, [
      { email: buyerSub.email, name: "cmp-buyer" },
      { email: reader.email, name: null },
    ]);
    assert.deepEqual(reach.leftOut, [
      { reason: "not_subscribed", count: 2 },
      { reason: "unconfirmed", count: 1 },
      { reason: "unsubscribed", count: 1 },
      { reason: "suppressed", count: 1 },
    ]);
    // The demo login (read-only) sees the few masked (PRD 114).
    const viewer = await signup("cmp-viewer", "viewer");
    const masked = await ok(
      await call(
        "GET",
        `/api/admin/newsletter/campaigns/${created.id}/reach`,
        viewer.cookie,
      ),
    );
    assert.equal(masked.total, 2);
    assert.deepEqual(masked.sample, [
      { email: maskEmail(buyerSub.email), name: "C." },
      { email: maskEmail(reader.email), name: null },
    ]);
    // Counting is rate limited for each person.
    let limited: Response | undefined;
    for (let attempt = 1; attempt <= reachLimit.limit; attempt += 1) {
      const response = await call(
        "GET",
        `/api/admin/newsletter/campaigns/${created.id}/reach`,
        viewer.cookie,
      );
      if (response.status === 429) {
        limited = response;
        break;
      }
      assert.equal(response.status, 200);
    }
    assert.ok(limited, "the reach is rate limited");
    assert.ok(Number(limited.headers.get("retry-after")) >= 1);
    // While a segment is being picked, its reach before it's saved.
    const picking = await ok(
      await call(
        "GET",
        `/api/admin/newsletter/campaigns/${draft.id}/reach?segmentId=${segment.id}`,
        admin.cookie,
      ),
    );
    assert.equal(picking.total, 2);
    const none = await ok(
      await call(
        "GET",
        `/api/admin/newsletter/campaigns/${draft.id}/reach`,
        admin.cookie,
      ),
    );
    assert.deepEqual(none, {
      segment: null,
      total: 0,
      sample: [],
      leftOut: [],
    });
    // A post has no reach here.
    const post = await ok(
      await call("POST", "/api/admin/newsletter/posts", admin.cookie, {
        title: `A post ${suffix}`,
      }),
      201,
    );
    assert.equal(post.kind, "post");
    assert.equal(
      (
        await call(
          "GET",
          `/api/admin/newsletter/campaigns/${post.id}/reach`,
          admin.cookie,
        )
      ).status,
      404,
    );

    // Without a segment, it doesn't send.
    await ok(
      await call(
        "PUT",
        `/api/admin/newsletter/posts/${draft.id}`,
        admin.cookie,
        {
          baseUpdatedAt: draft.updatedAt,
          body: "Words, but nobody to send them to.",
        },
      ),
    );
    const unsent = await call(
      "POST",
      `/api/admin/newsletter/posts/${draft.id}/publish`,
      admin.cookie,
    );
    assert.equal(unsent.status, 400);
    assert.match((await unsent.json()).error.message, /Pick the segment/);

    // Saving keeps it an email to the segment, never on the site.
    const saved = await ok(
      await call("PUT", postPath, admin.cookie, {
        baseUpdatedAt: created.updatedAt,
        delivery: "both",
        comments: true,
        body: `Everything is twenty percent off until Sunday ${suffix}.`,
      }),
    );
    assert.equal(saved.delivery, "email");
    assert.equal(saved.comments, false);
    assert.equal(saved.segment.segmentId, segment.id);
    // The database holds it to that too, whatever writes it.
    await assert.rejects(
      db
        .update(schema.newsletterPosts)
        .set({ delivery: "both" })
        .where(eq(schema.newsletterPosts.id, created.id)),
      (error: Error & { cause?: { constraint?: string } }) =>
        `${error.message} ${error.cause?.constraint}`.includes(
          "newsletter_posts_campaign_email_only",
        ),
    );

    // The segment names the campaign, and can't be deleted from under it.
    const segmentRead = await ok(
      await call(
        "GET",
        `/api/admin/automations/segments/${segment.id}`,
        admin.cookie,
      ),
    );
    assert.deepEqual(
      segmentRead.usedBy.campaigns.map((each: { id: string }) => each.id),
      [created.id],
    );
    assert.deepEqual(segmentRead.usedBy.posts, []);
    const removing = await call(
      "DELETE",
      `/api/admin/automations/segments/${segment.id}`,
      admin.cookie,
    );
    assert.equal(removing.status, 409);
    assert.match(
      (await removing.json()).error.message,
      new RegExp(`the campaign "Spring sale ${suffix}"`),
    );

    // Scheduled, it keeps its segment until it's unscheduled.
    const scheduled = await ok(
      await call("POST", `${postPath}/schedule`, admin.cookie, {
        at: new Date(clock.getTime() + 24 * 60 * 60 * 1000).toISOString(),
      }),
    );
    assert.equal(scheduled.status, "scheduled");
    const widened = await call("PUT", postPath, admin.cookie, {
      baseUpdatedAt: scheduled.updatedAt,
      segment: { audience: "all", topics: [], segmentId: null },
    });
    assert.equal(widened.status, 400);
    assert.match((await widened.json()).error.message, /keeps a segment/);
    const unscheduled = await ok(
      await call("POST", `${postPath}/unschedule`, admin.cookie),
    );
    assert.equal(unscheduled.status, "draft");

    // Emptied after it's scheduled, the schedule doesn't send it: its send
    // waits, saying why, and nobody gets it.
    const rescheduled = await ok(
      await call("POST", `${postPath}/schedule`, admin.cookie, {
        at: new Date(clock.getTime() + 60 * 60 * 1000).toISOString(),
      }),
    );
    const emptied = await ok(
      await call("PUT", postPath, admin.cookie, {
        baseUpdatedAt: rescheduled.updatedAt,
        body: "",
      }),
    );
    assert.equal(emptied.status, "scheduled");
    const started = clock.getTime();
    clock.setTime(started + 2 * 60 * 60 * 1000);
    try {
      for (let run = 0; run < 3; run += 1) await newsletter.sending.tick();
    } finally {
      clock.setTime(started);
    }
    const waiting = await ok(
      await call("GET", `${postPath}/results`, admin.cookie),
    );
    assert.equal(waiting.send?.status, "paused", JSON.stringify(waiting));
    assert.match(waiting.send?.pausedReason ?? "", /isn't ready: Write/);
    assert.equal(broadcastTo(reader.email).length, 0);
    // Resumed before it's fixed, it's refused with what to fix.
    const early = await call("POST", `${postPath}/send/resume`, admin.cookie);
    assert.equal(early.status, 400);

    // Fixed and resumed, it goes as it is now: the two confirmed
    // subscribers in the segment, once each, with one-click unsubscribe;
    // nobody else.
    const published = await ok(await call("GET", postPath, admin.cookie));
    assert.equal(published.status, "published");
    await ok(
      await call("PUT", postPath, admin.cookie, {
        baseUpdatedAt: published.updatedAt,
        body: `Everything is twenty percent off until Sunday ${suffix}.`,
      }),
    );
    await ok(await call("POST", `${postPath}/send/resume`, admin.cookie));
    for (let run = 0; run < 3; run += 1) await newsletter.sending.tick();
    assert.equal(broadcastTo(buyerSub.email).length, 1);
    assert.equal(broadcastTo(reader.email).length, 1);
    for (const address of [
      left.email,
      bounced.email,
      accountOnly.email,
      outside.email,
      `cmp-pending-${suffix}@example.com`,
      `cmp-download-${suffix}@example.com`,
    ])
      assert.equal(broadcastTo(address).length, 0, address);
    const email = broadcastTo(reader.email)[0];
    assert.ok(email);
    assert.equal(email.subject, `Twenty percent off ${suffix}`);
    // Its name is only the admin's: no headline, the words open the email,
    // and its title is the subject.
    assert.ok(!email.html.includes(`Spring sale ${suffix}`), email.html);
    assert.ok(!email.text.includes(`Spring sale ${suffix}`), email.text);
    assert.match(email.html, /<title>Twenty percent off [^<]+<\/title>/);
    assert.match(email.text, new RegExp(`until Sunday ${suffix}`));
    assert.equal(email.from, `"Fieldnotes" <hello@${domain}>`);
    assert.equal(
      email.headers["List-Unsubscribe-Post"],
      "List-Unsubscribe=One-Click",
    );

    // One reader unsubscribes in one click; the list shows it.
    const oneClick = new URL(
      (email.headers["List-Unsubscribe"] ?? "").slice(1, -1),
    );
    await ok(
      await call(
        "POST",
        `${oneClick.pathname}${oneClick.search}`,
        undefined,
        "List-Unsubscribe=One-Click",
      ),
    );
    const after = await ok(
      await call("GET", "/api/admin/newsletter/campaigns", admin.cookie),
    );
    const done = after.campaigns.find(
      (each: { id: string }) => each.id === created.id,
    );
    assert.equal(done?.status, "published");
    assert.equal(done?.send?.recipients, 2);
    assert.equal(done?.unsubscribes, 1);
    // Sent, it no longer holds the segment.
    const freed = await ok(
      await call(
        "GET",
        `/api/admin/automations/segments/${segment.id}`,
        admin.cookie,
      ),
    );
    assert.deepEqual(freed.usedBy.campaigns, []);
    // Its results are a post's.
    const results = await ok(
      await call("GET", `${postPath}/results`, admin.cookie),
    );
    assert.equal(results.unsubscribes, 1);
    // Sent, who it went to can't change.
    const afterSend = await ok(await call("GET", postPath, admin.cookie));
    const moved = await call("PUT", postPath, admin.cookie, {
      baseUpdatedAt: afterSend.updatedAt,
      segment: { audience: "all", topics: [], segmentId: null },
    });
    assert.equal(moved.status, 400);
    assert.match((await moved.json()).error.message, /has been sent/);
    // Its segment deleted since, it still saves (a new name, say).
    const gone = await call(
      "DELETE",
      `/api/admin/automations/segments/${segment.id}`,
      admin.cookie,
    );
    assert.ok(gone.ok, await gone.clone().text());
    const renamed = await ok(
      await call("PUT", postPath, admin.cookie, {
        baseUpdatedAt: afterSend.updatedAt,
        title: `Spring sale, sent ${suffix}`,
        segment: { audience: "all", topics: [], segmentId: segment.id },
      }),
    );
    assert.equal(renamed.title, `Spring sale, sent ${suffix}`);
  } finally {
    await db
      .delete(schema.newsletterPosts)
      .where(like(schema.newsletterPosts.title, `%${suffix}%`));
    if (segmentIds.length)
      await db
        .delete(schema.peopleSegments)
        .where(inArray(schema.peopleSegments.id, segmentIds));
    await db
      .delete(schema.automationTags)
      .where(and(eq(schema.automationTags.tag, tag)));
    if (emails.length)
      await db
        .delete(schema.newsletterSuppressions)
        .where(inArray(schema.newsletterSuppressions.email, emails));
    if (subscriberIds.length)
      await db
        .delete(schema.subscribers)
        .where(inArray(schema.subscribers.id, subscriberIds));
    if (settingsBefore)
      await db
        .update(schema.newsletterSettings)
        .set(settingsBefore)
        .where(eq(schema.newsletterSettings.id, "newsletter"));
    else
      await db
        .delete(schema.newsletterSettings)
        .where(eq(schema.newsletterSettings.id, "newsletter"));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
