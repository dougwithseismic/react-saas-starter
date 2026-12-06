import assert from "node:assert/strict";
import test from "node:test";
import { mentionMarkdown } from "@repo/contracts";
import { and, createDatabase, eq, gt, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import type { Session } from "../../src/lib/context.js";
import type { AgentToolServices } from "../../src/modules/agent-tools/tools.js";
import { startingTools } from "../../src/modules/agent-tools/tools.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import {
  createCommunityMail,
  digestPeriod,
} from "../../src/modules/community/mail.js";
import { createCommunity } from "../../src/modules/community/service.js";
import { fakeTransport } from "../../src/modules/email/transport.js";
import { testIp } from "./client-ip.js";

/*
 * The community, part A2 (PRD 102), against a database: settings per
 * member and per space; instant emails for mentions, replies and followed
 * spaces' new posts, each once and each switchable, with a one-click
 * unsubscribe; the weekly digest (at most one each, never empty); reports,
 * the moderation queue and escalation to admins; mutes, slow mode, first
 * posts held for approval and bans; agents' drafts an admin publishes;
 * community analytics; and the agent tools. Email goes to a fake
 * transport: nothing leaves the machine.
 */

// biome-ignore lint/suspicious/noExplicitAny: a test's loose read of JSON
type Json = Record<string, any>;

const minute = 60_000;
const day = 24 * 60 * minute;

test("the community's part A2: email, the digest, reports and moderation", {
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
  const app = createApp(db, auth, env);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const users: string[] = [];
  const spaceIds: string[] = [];
  let settingsBefore: (typeof schema.communitySettings.$inferSelect)[] | null =
    null;
  const transport = fakeTransport();
  const mailAt = (now: () => Date) =>
    createCommunityMail(db, {
      community: createCommunity(db),
      transport: () => transport,
      block: async () => null,
      origin: env.APP_ORIGIN,
      siteName: "Starter",
      secret: env.BETTER_AUTH_SECRET,
      now,
    });
  const mail = mailAt(() => new Date());

  async function call(
    method: string,
    path: string,
    cookie?: string,
    body?: unknown,
  ) {
    return app.request(path, {
      method,
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        [CLIENT_IP_HEADER]: testIp(),
        ...(cookie ? { cookie } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }
  async function ok(response: Response, status = 200): Promise<Json> {
    assert.equal(response.status, status, await response.clone().text());
    return response.json();
  }
  async function refused(response: Response, status: number) {
    assert.equal(response.status, status, await response.clone().text());
    return ((await response.json()) as Json).error?.message as string;
  }
  async function signup(name: string) {
    const response = await auth.api.signUpEmail({
      body: {
        email: `${name}-${suffix}@example.com`,
        name: `${name[0]?.toUpperCase()}${name.slice(1)} ${suffix}`,
        password: "correct-horse-battery-staple",
      },
      asResponse: true,
    });
    assert.equal(response.status, 200, await response.clone().text());
    const result = await response.json();
    users.push(result.user.id);
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    return {
      cookie,
      id: result.user.id as string,
      name: result.user.name as string,
      email: result.user.email as string,
      role: "user",
    };
  }
  const to = (email: string) =>
    transport.sent().filter((message) => message.to === email);
  const auditRows = (targetId: string, action: string) =>
    db
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.targetId, targetId),
          eq(schema.auditLog.action, action),
        ),
      );
  const notes = (userId: string, kind: string) =>
    db
      .select()
      .from(schema.communityNotifications)
      .where(
        and(
          eq(schema.communityNotifications.userId, userId),
          eq(schema.communityNotifications.kind, kind),
        ),
      );
  const post = (slug: string, cookie: string, body: string, title = "") =>
    call("POST", `/api/community/spaces/${slug}/posts`, cookie, {
      title,
      body,
      link: null,
      question: false,
    });

  try {
    settingsBefore = await db.select().from(schema.communitySettings);
    const admin = await signup("admin");
    const mod = await signup("mod");
    const ana = await signup("ana");
    const bo = await signup("bo");
    const cy = await signup("cy");
    const dee = await signup("dee");
    const viewer = await signup("viewer");
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, admin.id));
    admin.role = "admin";
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, admin.id));
    await db
      .update(schema.user)
      .set({ role: "viewer" })
      .where(eq(schema.user.id, viewer.id));

    const space = async (slug: string, more: Json = {}) => {
      const made = await ok(
        await call("POST", "/api/admin/community/spaces", admin.cookie, {
          name: slug,
          slug: `${slug}-${suffix}`,
          type: "discussion",
          access: { signedIn: true },
          ...more,
        }),
        201,
      );
      spaceIds.push(made.id);
      return { id: made.id as string, slug: `${slug}-${suffix}` };
    };
    const general = await space("general");
    const other = await space("other");
    const slow = await space("slow", { slowModeSeconds: 60 });
    await ok(
      await call("POST", "/api/admin/community/moderators", admin.cookie, {
        email: mod.email,
        spaceId: general.id,
      }),
      201,
    );

    /* Settings per member and per space ---------------------------------- */

    const defaults = await ok(
      await call("GET", "/api/community/preferences", ana.cookie),
    );
    assert.deepEqual(defaults.email, {
      digest: "weekly",
      mentionEmails: true,
      replyEmails: true,
      eventEmails: true,
      messageEmails: true,
    });
    const generalLevel = defaults.spaces.find(
      (each: Json) => each.id === general.id,
    );
    assert.equal(generalLevel.app, "mentions");
    assert.equal(generalLevel.email, "mentions");
    assert.equal((await call("GET", "/api/community/preferences")).status, 401);
    // Dee follows General, by email too; Cy turns mention emails off.
    await ok(
      await call("PUT", "/api/community/preferences", dee.cookie, {
        spaces: [{ id: general.id, app: "all", email: "all" }],
      }),
    );
    const cyPrefs = await ok(
      await call("PUT", "/api/community/preferences", cy.cookie, {
        email: { mentionEmails: false },
      }),
    );
    assert.equal(cyPrefs.email.mentionEmails, false);
    assert.equal(cyPrefs.email.replyEmails, true);

    /* Instant emails ------------------------------------------------------ */

    const anaPost = await ok(
      await post(
        general.slug,
        ana.cookie,
        `Launch plans, ${mentionMarkdown(bo)} and ${mentionMarkdown(cy)}?`,
        "Launch plans",
      ),
      201,
    );
    assert.equal(anaPost.held, false);
    // One notification each, at once; Dee hears of the new post.
    assert.equal((await notes(bo.id, "mention")).length, 1);
    assert.equal((await notes(cy.id, "mention")).length, 1);
    assert.equal((await notes(dee.id, "post")).length, 1);
    // Bo was mentioned: no second notification for the same post.
    assert.equal((await notes(bo.id, "post")).length, 0);
    await mail.tick();
    assert.equal(to(bo.email).length, 1);
    assert.match(to(bo.email)[0]?.subject ?? "", /mentioned you/);
    assert.equal(to(cy.email).length, 0, "mention emails are off for Cy");
    assert.equal(to(dee.email).length, 1);
    assert.match(to(dee.email)[0]?.subject ?? "", /^New in general/);
    const deeMail = to(dee.email)[0];
    assert.ok(deeMail);
    assert.equal(
      deeMail.headers["List-Unsubscribe-Post"],
      "List-Unsubscribe=One-Click",
    );
    assert.match(deeMail.text, /Turn these off: /);
    // Once each: a second run sends nothing more.
    await mail.tick();
    assert.equal(to(bo.email).length, 1);
    assert.equal(to(dee.email).length, 1);
    // A reply emails the post's author.
    await ok(
      await call(
        "POST",
        `/api/community/posts/${anaPost.id}/replies`,
        bo.cookie,
        { body: "Count me in", quoteId: null },
      ),
      201,
    );
    await mail.tick();
    assert.equal(to(ana.email).length, 1);
    assert.match(to(ana.email)[0]?.subject ?? "", /replied to "Launch plans"/);
    // Nothing waits for sending to work, either.
    const blocked = createCommunityMail(db, {
      community: createCommunity(db),
      transport: () => transport,
      block: async () => "No provider",
      origin: env.APP_ORIGIN,
      siteName: "Starter",
      secret: env.BETTER_AUTH_SECRET,
    });
    assert.deepEqual(await blocked.tick(), { sent: 0, failed: 0, skipped: 0 });

    /* One-click unsubscribe ---------------------------------------------- */

    const oneClick = /<([^>]+)>/.exec(
      deeMail.headers["List-Unsubscribe"] ?? "",
    )?.[1];
    assert.ok(oneClick);
    const oneClickPath = oneClick.replace(env.APP_ORIGIN, "");
    await ok(await call("POST", oneClickPath));
    const [deeGeneral] = await db
      .select()
      .from(schema.communitySpaceSettings)
      .where(
        and(
          eq(schema.communitySpaceSettings.userId, dee.id),
          eq(schema.communitySpaceSettings.spaceId, general.id),
        ),
      );
    assert.equal(deeGeneral?.email, "mentions");
    assert.equal(deeGeneral?.app, "all", "the app setting stays");
    const boToken = new URL(
      /Turn these off: (\S+)/.exec(to(bo.email)[0]?.text ?? "")?.[1] ?? "",
    ).searchParams.get("token");
    assert.ok(boToken);
    const off = await ok(
      await call("POST", "/api/community/email/unsubscribe", undefined, {
        token: boToken,
      }),
    );
    assert.equal(off.turnedOff, "emails when someone mentions you");
    await refused(
      await call("POST", "/api/community/email/unsubscribe", undefined, {
        token: `${boToken.slice(0, -4)}AAAA`,
      }),
      404,
    );
    // The read-only demo can open a link as a visitor would.
    await ok(
      await call("POST", "/api/community/email/unsubscribe", viewer.cookie, {
        token: boToken,
      }),
    );

    /* The digest ---------------------------------------------------------- */

    for (const person of [bo, cy, dee])
      await ok(await call("POST", "/api/community/visit", person.cookie));
    // Bo was last here before the digest's week began; Cy since.
    const realNow = Date.now();
    const weeklyAt = new Date(
      digestPeriod("weekly", new Date(realNow + 7 * day)).due.getTime() +
        30 * minute,
    );
    const week = digestPeriod("weekly", weeklyAt);
    assert.ok(week.since.getTime() < realNow);
    await db
      .update(schema.communityVisits)
      .set({ seenAt: new Date(week.since.getTime() - day) })
      .where(inArray(schema.communityVisits.userId, [bo.id, dee.id]));
    await db
      .update(schema.communityVisits)
      .set({ seenAt: new Date(week.since.getTime() + minute) })
      .where(eq(schema.communityVisits.userId, cy.id));
    // The posts so far were active early in the digest's week: in the
    // weekly one, and before Monday's daily one, whatever day this runs.
    const earlyInWeek = new Date(week.since.getTime() + minute);
    await db
      .update(schema.communityPosts)
      .set({ createdAt: earlyInWeek, activityAt: earlyInWeek })
      .where(gt(schema.communityPosts.activityAt, earlyInWeek));
    // Dee chose daily, so the weekly one isn't hers.
    await ok(
      await call("PUT", "/api/community/preferences", dee.cookie, {
        email: { digest: "daily" },
      }),
    );
    const weekly = mailAt(() => weeklyAt);
    await weekly.tick();
    const digestTo = (email: string) =>
      to(email).filter((message) =>
        /in Starter's community$/.test(message.subject),
      );
    assert.equal(digestTo(bo.email).length, 1);
    assert.match(digestTo(bo.email)[0]?.text ?? "", /Launch plans/);
    assert.equal(digestTo(cy.email).length, 0, "Cy was here since");
    assert.equal(digestTo(dee.email).length, 0, "Dee's is daily");
    await weekly.tick();
    assert.equal(digestTo(bo.email).length, 1, "at most one a week");
    // A day with nothing new sends none, and settles it.
    const quietAt = new Date(
      digestPeriod("daily", new Date(realNow + 3 * day)).due.getTime() +
        30 * minute,
    );
    await mailAt(() => quietAt).tick();
    assert.equal(digestTo(dee.email).length, 0);
    const [skipped] = await db
      .select()
      .from(schema.communityEmails)
      .where(
        and(
          eq(schema.communityEmails.userId, dee.id),
          eq(schema.communityEmails.key, digestPeriod("daily", quietAt).key),
        ),
      );
    assert.equal(skipped?.status, "skipped");

    /* Reports and the queue ----------------------------------------------- */

    const otherPost = await ok(
      await post(other.slug, bo.cookie, "Somewhere quieter", "Quiet"),
      201,
    );
    const first = await ok(
      await call(
        "POST",
        `/api/community/posts/${anaPost.id}/report`,
        cy.cookie,
        { reason: "spam", note: "Looks like an ad" },
      ),
      201,
    );
    assert.equal(first.already, false);
    const again = await ok(
      await call(
        "POST",
        `/api/community/posts/${anaPost.id}/report`,
        cy.cookie,
        { reason: "spam" },
      ),
      201,
    );
    assert.equal(again.already, true);
    await refused(
      await call(
        "POST",
        `/api/community/posts/${anaPost.id}/report`,
        ana.cookie,
        { reason: "spam" },
      ),
      400,
    );
    await refused(
      await call(
        "POST",
        `/api/community/posts/${anaPost.id}/report`,
        viewer.cookie,
        { reason: "spam" },
      ),
      403,
    );
    await ok(
      await call(
        "POST",
        `/api/community/posts/${otherPost.id}/report`,
        cy.cookie,
        { reason: "off_topic" },
      ),
      201,
    );
    const reports = await db
      .select()
      .from(schema.communityReports)
      .where(
        inArray(schema.communityReports.postId, [anaPost.id, otherPost.id]),
      );
    // General has its own moderator; Other has none, so admins see it now.
    assert.equal(
      reports.find((row) => row.postId === anaPost.id)?.escalatedAt,
      null,
    );
    assert.ok(reports.find((row) => row.postId === otherPost.id)?.escalatedAt);

    const modQueue = await ok(
      await call("GET", "/api/community/moderation", mod.cookie),
    );
    const ids = modQueue.items.map((item: Json) => item.post.id);
    assert.ok(ids.includes(anaPost.id));
    assert.equal(ids.includes(otherPost.id), false, "not Mod's space");
    const item = modQueue.items.find(
      (each: Json) => each.post.id === anaPost.id,
    );
    assert.equal(item.reports.count, 1);
    assert.deepEqual(item.reports.reasons, [{ reason: "spam", count: 1 }]);
    assert.deepEqual(item.reports.notes, ["Looks like an ad"]);
    assert.deepEqual(
      Object.keys(item.reports).sort(),
      ["count", "escalated", "firstAt", "notes", "reasons"],
      "never who reported",
    );
    await refused(
      await call("GET", "/api/community/moderation", bo.cookie),
      403,
    );
    const adminQueue = await ok(
      await call("GET", "/api/community/moderation", admin.cookie),
    );
    assert.ok(
      adminQueue.items.some((each: Json) => each.post.id === otherPost.id),
    );
    // A moderator of one space is refused in another, and it's audited.
    await refused(
      await call(
        "POST",
        `/api/community/moderation/${otherPost.id}`,
        mod.cookie,
        { action: "hide" },
      ),
      403,
    );
    assert.equal(
      (await auditRows(otherPost.id, "community.moderation_refused")).length,
      1,
    );
    // Hiding settles the reports: the reporter and the author are told.
    await ok(
      await call(
        "POST",
        `/api/community/moderation/${anaPost.id}`,
        mod.cookie,
        { action: "hide" },
      ),
    );
    const told = await notes(cy.id, "outcome");
    assert.equal(told[0]?.detail, "report_acted");
    assert.equal(told[0]?.actorId, null, "never by whom");
    assert.equal((await notes(ana.id, "outcome"))[0]?.detail, "hidden");
    assert.equal(
      (await auditRows(anaPost.id, "community.report_resolved")).length,
      1,
    );
    const bell = await ok(
      await call("GET", "/api/community/notifications", cy.cookie),
    );
    const outcome = bell.notifications.find(
      (each: Json) => each.kind === "outcome",
    );
    assert.equal(outcome.detail, "report_acted");
    assert.equal(outcome.excerpt, "");
    // The reports that waited go to admins by email, once.
    await mail.tick();
    const alert = to(admin.email).filter((message) =>
      /is waiting$/.test(message.subject),
    );
    assert.equal(alert.length, 1);
    assert.equal(alert[0]?.text.includes(cy.name), false);
    await mail.tick();
    assert.equal(
      to(admin.email).filter((message) => /is waiting$/.test(message.subject))
        .length,
      1,
    );
    // A report older than the wait is escalated by the tick.
    const late = await ok(
      await post(general.slug, bo.cookie, "Another one", "Another"),
      201,
    );
    await ok(
      await call("POST", `/api/community/posts/${late.id}/report`, dee.cookie, {
        reason: "harassment",
      }),
      201,
    );
    await db
      .update(schema.communityReports)
      .set({ createdAt: new Date(Date.now() - 25 * 60 * minute) })
      .where(eq(schema.communityReports.postId, late.id));
    await mail.tick();
    const [lateReport] = await db
      .select()
      .from(schema.communityReports)
      .where(eq(schema.communityReports.postId, late.id));
    assert.ok(lateReport?.escalatedAt);
    // Dismissing tells the reporter nothing came of it.
    await ok(
      await call("POST", `/api/community/moderation/${late.id}`, mod.cookie, {
        action: "dismiss",
      }),
    );
    assert.ok(
      (await notes(dee.id, "outcome")).some(
        (row) => row.detail === "report_dismissed",
      ),
    );
    // Hiding reports another moderator already settled is refused.
    await refused(
      await call("POST", `/api/community/moderation/${late.id}`, mod.cookie, {
        action: "hide",
      }),
      409,
    );
    // Reported again after that, the post alerts admins again.
    const waiting = () =>
      to(admin.email).filter((message) => /is waiting$/.test(message.subject))
        .length;
    const alertsBefore = waiting();
    await ok(
      await call("POST", `/api/community/posts/${late.id}/report`, dee.cookie, {
        reason: "spam",
      }),
      201,
    );
    await db
      .update(schema.communityReports)
      .set({ createdAt: new Date(Date.now() - 25 * 60 * minute) })
      .where(
        and(
          eq(schema.communityReports.postId, late.id),
          eq(schema.communityReports.status, "open"),
        ),
      );
    await mail.tick();
    await mail.tick();
    assert.equal(waiting(), alertsBefore + 1);

    /* Mutes and slow mode ------------------------------------------------- */

    const muted = await ok(
      await call("POST", "/api/community/mutes", mod.cookie, {
        userId: bo.id,
        spaceId: general.id,
        days: 1,
        reason: "Cool off",
      }),
      201,
    );
    assert.equal(muted.userId, bo.id);
    assert.equal((await auditRows(bo.id, "community.member_muted")).length, 1);
    assert.match(
      await refused(await post(general.slug, bo.cookie, "Still here"), 403),
      /muted/i,
    );
    await ok(await post(other.slug, bo.cookie, "Elsewhere is fine"), 201);
    const overview = await ok(await call("GET", "/api/community", bo.cookie));
    assert.ok(
      overview.spaces.some(
        (each: Json) => each.id === general.id && each.postNote,
      ),
    );
    // Everywhere needs a moderator of every space.
    await refused(
      await call("POST", "/api/community/mutes", mod.cookie, {
        userId: ana.id,
        spaceId: null,
        days: null,
        reason: "",
      }),
      403,
    );
    const [refusedMute] = await db
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.targetId, ana.id),
          eq(schema.auditLog.action, "community.moderation_refused"),
        ),
      );
    assert.equal(refusedMute?.targetType, "user");
    await ok(
      await call("DELETE", `/api/community/mutes/${muted.id}`, mod.cookie),
    );
    await ok(await post(general.slug, bo.cookie, "Back again"), 201);
    // Slow mode: one post a minute.
    await ok(await post(slow.slug, cy.cookie, "First"), 201);
    assert.match(
      await refused(await post(slow.slug, cy.cookie, "Second"), 429),
      /Slow mode/,
    );

    /* First posts held for approval -------------------------------------- */

    await ok(
      await call("PUT", "/api/admin/community/settings", admin.cookie, {
        holdFirstPosts: true,
      }),
    );
    const fin = await signup("fin");
    const held = await ok(
      await post(general.slug, fin.cookie, "Hello, I'm new"),
      201,
    );
    assert.equal(held.held, true);
    const boFeed = await ok(
      await call("GET", `/api/community/feed?space=${general.slug}`, bo.cookie),
    );
    assert.equal(
      boFeed.posts.some((each: Json) => each.id === held.id),
      false,
    );
    const finFeed = await ok(
      await call(
        "GET",
        `/api/community/feed?space=${general.slug}`,
        fin.cookie,
      ),
    );
    assert.equal(
      finFeed.posts.find((each: Json) => each.id === held.id)?.removed?.kind,
      "held",
    );
    await refused(
      await call("POST", `/api/community/posts/${held.id}/approve`, bo.cookie),
      403,
    );
    await ok(
      await call("POST", `/api/community/posts/${held.id}/approve`, mod.cookie),
    );
    assert.equal((await notes(fin.id, "outcome"))[0]?.detail, "approved");
    const after = await ok(
      await call("GET", `/api/community/feed?space=${general.slug}`, bo.cookie),
    );
    assert.ok(after.posts.some((each: Json) => each.id === held.id));
    const gus = await signup("gus");
    const declined = await ok(
      await post(general.slug, gus.cookie, "Buy my thing"),
      201,
    );
    await ok(
      await call(
        "POST",
        `/api/community/posts/${declined.id}/decline`,
        mod.cookie,
      ),
    );
    assert.equal((await notes(gus.id, "outcome"))[0]?.detail, "declined");
    await ok(
      await call("PUT", "/api/admin/community/settings", admin.cookie, {
        holdFirstPosts: false,
      }),
    );

    /* Bans ---------------------------------------------------------------- */

    const banned = await ok(
      await call("POST", "/api/admin/community/bans", admin.cookie, {
        email: cy.email,
        reason: "Spam",
      }),
      201,
    );
    assert.equal(banned.userId, cy.id);
    await refused(await post(other.slug, cy.cookie, "Let me in"), 403);
    const cyView = await ok(await call("GET", "/api/community", cy.cookie));
    assert.ok(cyView.spaces.every((each: Json) => each.lock));
    await refused(
      await call("POST", "/api/admin/community/bans", admin.cookie, {
        userId: admin.id,
        reason: "",
      }),
      400,
    );
    await ok(
      await call("DELETE", `/api/admin/community/bans/${cy.id}`, admin.cookie),
    );
    await ok(await post(other.slug, cy.cookie, "Thanks"), 201);

    /* Drafts an admin publishes, settings, analytics ---------------------- */

    const community = createCommunity(db);
    const draft = await community.createDraft(admin.id, {
      space: general.slug,
      title: "This week",
      body: "What we shipped.",
      question: false,
    });
    const listed = await ok(
      await call("GET", "/api/admin/community", admin.cookie),
    );
    assert.ok(listed.drafts.some((each: Json) => each.id === draft.id));
    const published = await ok(
      await call(
        "POST",
        `/api/admin/community/drafts/${draft.id}/publish`,
        admin.cookie,
      ),
      201,
    );
    const [publishedRow] = await db
      .select()
      .from(schema.communityPosts)
      .where(eq(schema.communityPosts.id, published.id));
    assert.equal(publishedRow?.authorId, admin.id);
    assert.equal(
      (
        await call(
          "POST",
          `/api/admin/community/drafts/${draft.id}/publish`,
          admin.cookie,
        )
      ).status,
      404,
    );
    const saved = await ok(
      await call("PUT", "/api/admin/community/settings", admin.cookie, {
        escalateHours: 48,
      }),
    );
    assert.equal(saved.escalateHours, 48);
    await refused(
      await call("PUT", "/api/admin/community/settings", admin.cookie, {
        path: "/home",
      }),
      409,
    );
    const numbers = await ok(
      await call("GET", "/api/admin/community/analytics", admin.cookie),
    );
    assert.equal(numbers.weeks.length, 12);
    assert.ok((numbers.weeks.at(-1)?.posts ?? 0) >= 1);
    assert.equal(numbers.retention.days, 90);
    assert.equal(
      (await call("GET", "/api/admin/community/analytics", bo.cookie)).status,
      403,
    );

    /* Agent tools ---------------------------------------------------------- */

    const tools = startingTools({ community } as unknown as AgentToolServices);
    const tool = (name: string) => {
      const found = tools.find((each) => each.name === name);
      assert.ok(found, name);
      return found;
    };
    const as = (person: {
      id: string;
      name: string;
      email: string;
      role: string;
    }) =>
      ({
        session: { user: person } as unknown as Session,
        headers: new Headers(),
        auditAlso() {},
      }) as never;
    const digest = (await tool("community_digest").handler(
      {},
      as(admin),
    )) as Json;
    assert.ok(digest.posts >= 1);
    const queued = await ok(
      await post(general.slug, ana.cookie, "Report me", "Report me"),
      201,
    );
    await ok(
      await call(
        "POST",
        `/api/community/posts/${queued.id}/report`,
        bo.cookie,
        {
          reason: "other",
        },
      ),
      201,
    );
    const agentQueue = (await tool("community_moderation_queue").handler(
      {},
      as(mod),
    )) as Json;
    assert.ok(
      agentQueue.items.some((each: Json) => each.post.id === queued.id),
    );
    await tool("community_moderate").handler(
      { post: queued.id, action: "dismiss" },
      as(admin),
    );
    const [settled] = await db
      .select()
      .from(schema.communityReports)
      .where(eq(schema.communityReports.postId, queued.id));
    assert.equal(settled?.status, "dismissed");
    const drafted = (await tool("draft_community_post").handler(
      { space: general.slug, title: "Hi", body: "Draft", question: false },
      as(admin),
    )) as Json;
    assert.equal(drafted.status, "draft");
  } finally {
    if (spaceIds.length) {
      await db
        .delete(schema.communityPosts)
        .where(inArray(schema.communityPosts.spaceId, spaceIds));
      await db
        .delete(schema.communitySpaces)
        .where(inArray(schema.communitySpaces.id, spaceIds));
    }
    if (settingsBefore) {
      await db.delete(schema.communitySettings);
      if (settingsBefore.length)
        await db.insert(schema.communitySettings).values(settingsBefore);
    }
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
