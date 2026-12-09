import assert from "node:assert/strict";
import test from "node:test";
import {
  type SupportHours,
  supportPagePath,
  supportTeamLimits,
  supportTranscriptConfirm,
  supportTranscriptSignIn,
  templateSupport,
} from "@repo/contracts";
import { createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { fullView } from "../../src/lib/demo-privacy.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import type { TransactionalEmail } from "../../src/modules/auth/email.js";
import { createRealtime } from "../../src/modules/realtime/hub.js";
import {
  supportReport,
  supportReportCsv,
} from "../../src/modules/support/reports.js";
import { createSupport } from "../../src/modules/support/service.js";
import { testIp } from "./client-ip.js";

/*
 * Support's Reports (PRD 143, part B1), against a database: a week worked
 * by hand, in London's office hours and then counting every minute; the
 * CSV says what the JSON says; and only admins and the read-only demo can
 * read either. The week is in 2031, away from other tests' rows. Then
 * "Email me this chat": the customer's own conversation, to their own
 * address, without notes, three an hour, never for the demo.
 */

// biome-ignore lint/suspicious/noExplicitAny: a test's loose read of JSON
type Json = Record<string, any>;

// Weekdays 09:00 to 17:00 in London (BST in June: UTC+1).
const weekdays: SupportHours = {
  timezone: "Europe/London",
  days: (["mon", "tue", "wed", "thu", "fri"] as const).map((day) => ({
    day,
    open: "09:00",
    close: "17:00",
  })),
};

test("support: reports over a week worked by hand, and transcripts", {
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
  const realtime = createRealtime(db, { url: env.DATABASE_URL });
  const sent: TransactionalEmail[] = [];
  const support = createSupport(db, {
    realtime,
    sendEmail: async (message) => {
      sent.push(message);
    },
    emailReady: true,
    origin: env.APP_ORIGIN,
    teamName: async () => "Acme",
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
    undefined,
    undefined,
    undefined,
    undefined,
    realtime,
    undefined,
    support,
  );
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const users: string[] = [];
  const contactId = crypto.randomUUID();
  const visitors: string[] = [];
  const conversationIds: string[] = [];
  let sampleAdded = false;

  async function call(
    path: string,
    cookie?: string,
    method = "GET",
    body?: unknown,
    ip = testIp(),
  ) {
    return app.request(path, {
      method,
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        [CLIENT_IP_HEADER]: ip,
        ...(cookie ? { cookie } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }
  async function ok(response: Response): Promise<Json> {
    assert.equal(response.status, 200, await response.clone().text());
    return response.json();
  }
  /** A visitor's message: their cookie (set on the first) and bubble. */
  async function write(body: string, cookie?: string) {
    const response = await call("/api/support/messages", cookie, "POST", {
      body,
      surface: "site",
      path: "/pricing",
    });
    const me = await ok(response);
    const found = response.headers
      .getSetCookie()
      .find((line) => line.startsWith("support_vid="));
    if (!found) return { me, cookie: cookie ?? "" };
    const set = found.split(";")[0] as string;
    const value = decodeURIComponent(set.slice("support_vid=".length));
    visitors.push(value.slice(0, value.lastIndexOf(".")));
    return { me, cookie: set };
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
    return { cookie, id: result.user.id as string };
  }
  const at = (iso: string) => new Date(iso);
  /** A conversation started by the customer's first message. */
  async function conversation(
    startedAt: string,
    assigneeId: string | null,
    id: string = crypto.randomUUID(),
  ) {
    await db.insert(schema.supportConversations).values({
      id,
      contactId,
      assigneeId,
      surface: "site",
      subject: "Report test",
      createdAt: at(startedAt),
      lastMessageAt: at(startedAt),
    });
    if (id !== templateSupport.conversation.id) conversationIds.push(id);
    await message(id, "customer", startedAt);
    return id;
  }
  async function message(
    conversationId: string,
    kind: "customer" | "team" | "note" | "event",
    createdAt: string,
    extra: {
      authorId?: string;
      agentName?: string;
      event?: string;
      hello?: boolean;
    } = {},
  ) {
    await db.insert(schema.supportMessages).values({
      id: crypto.randomUUID(),
      conversationId,
      kind,
      body: kind === "event" ? "" : "Hello",
      createdAt: at(createdAt),
      authorId: extra.authorId ?? null,
      agentName: extra.agentName ?? null,
      event: extra.event ?? null,
      hello: extra.hello ?? false,
    });
  }
  async function rating(
    conversationId: string,
    score: "good" | "okay" | "bad",
    assigneeId: string | null,
    createdAt: string,
  ) {
    await db.insert(schema.supportRatings).values({
      conversationId,
      score,
      assigneeId,
      createdAt: at(createdAt),
    });
  }

  try {
    const admin = await signup("admin");
    const second = await signup("second");
    const editor = await signup("editor");
    const viewer = await signup("viewer");
    const member = await signup("member");
    for (const [id, role] of [
      [admin.id, "admin"],
      [second.id, "admin"],
      [editor.id, "content-editor"],
      [viewer.id, "viewer"],
    ] as const)
      await db.update(schema.user).set({ role }).where(eq(schema.user.id, id));
    await db.insert(schema.supportContacts).values({
      id: contactId,
      email: `customer-${suffix}@example.com`,
      name: "Report customer",
    });

    // Monday 2 June 2031 09:00 BST: the admin answers in 30 minutes and
    // resolves it at 10:00. A note doesn't count as a reply. Rated good.
    const a = await conversation("2031-06-02T08:00:00Z", admin.id);
    await message(a, "note", "2031-06-02T08:10:00Z", { authorId: admin.id });
    await message(a, "team", "2031-06-02T08:30:00Z", { authorId: admin.id });
    await message(a, "event", "2031-06-02T09:00:00Z", { event: "resolved" });
    await rating(a, "good", admin.id, "2031-06-02T10:00:00Z");
    // Monday 16:30: the second admin answers Tuesday at 09:15, so 30 open
    // minutes Monday and 15 Tuesday; resolved Tuesday 10:00 (90). Bad.
    const b = await conversation("2031-06-02T15:30:00Z", second.id);
    await message(b, "team", "2031-06-03T08:15:00Z", { authorId: second.id });
    await message(b, "event", "2031-06-03T09:00:00Z", { event: "resolved" });
    await rating(b, "bad", second.id, "2031-06-03T10:00:00Z");
    // Friday 16:00: the agent answers in a minute. Nobody has it: its okay
    // rating is the agent's.
    const c = await conversation("2031-06-06T15:00:00Z", null);
    await message(c, "team", "2031-06-06T15:01:00Z", { agentName: "Ada" });
    await rating(c, "okay", null, "2031-06-06T16:00:00Z");
    // Wednesday 12:00: a hello from Live into the open chat isn't an
    // answer, nor a reply that day; resolved at 12:30 without a word
    // (spam, say), so it isn't waiting either. 30 minutes to resolve.
    const d = await conversation("2031-06-04T11:00:00Z", null);
    await message(d, "team", "2031-06-04T11:05:00Z", {
      authorId: admin.id,
      hello: true,
    });
    await message(d, "event", "2031-06-04T11:30:00Z", { event: "resolved" });
    await db
      .update(schema.supportConversations)
      .set({ status: "resolved" })
      .where(eq(schema.supportConversations.id, d));
    // Thursday: a hello nobody answered isn't a conversation at all.
    const unanswered = crypto.randomUUID();
    await db.insert(schema.supportConversations).values({
      id: unanswered,
      contactId,
      assigneeId: admin.id,
      status: "waiting",
      surface: "site",
      subject: "Hello",
      createdAt: at("2031-06-05T10:00:00Z"),
      lastMessageAt: at("2031-06-05T10:00:00Z"),
    });
    conversationIds.push(unanswered);
    await message(unanswered, "team", "2031-06-05T10:00:00Z", {
      authorId: admin.id,
      hello: true,
    });
    // Saturday: nobody has answered yet.
    await conversation("2031-06-07T10:00:00Z", null);
    // Started before the week: its Monday reply is a reply that day.
    const old = await conversation("2031-05-20T10:00:00Z", second.id);
    await message(old, "team", "2031-06-02T09:30:00Z", {
      authorId: second.id,
    });
    // The sample conversation stays out, where this database lacks it.
    const [sample] = await db
      .select({ id: schema.supportConversations.id })
      .from(schema.supportConversations)
      .where(
        eq(schema.supportConversations.id, templateSupport.conversation.id),
      );
    if (!sample) {
      await conversation(
        "2031-06-04T10:00:00Z",
        admin.id,
        templateSupport.conversation.id,
      );
      sampleAdded = true;
    }

    const now = at("2031-06-08T12:00:00Z");
    const report = await supportReport(db, {
      days: 7,
      hours: weekdays,
      privacy: fullView,
      now,
    });
    assert.equal(report.from, "2031-06-02");
    assert.equal(report.to, "2031-06-08");
    assert.equal(report.timezone, "Europe/London");
    assert.equal(report.officeHours, true);
    assert.equal(report.conversations, 5);
    assert.equal(report.notAnswered, 1);
    assert.deepEqual(report.firstResponse, { count: 3, median: 30, p90: 45 });
    assert.deepEqual(report.resolve, { count: 3, median: 60, p90: 90 });
    assert.deepEqual(report.ratings, {
      good: 1,
      okay: 1,
      bad: 1,
      goodShare: 1 / 3,
    });
    assert.deepEqual(
      report.byDay.map((day) => [
        day.date,
        day.started,
        day.replies,
        day.resolved,
      ]),
      [
        ["2031-06-02", 2, 2, 1],
        ["2031-06-03", 0, 1, 1],
        ["2031-06-04", 1, 0, 1],
        ["2031-06-05", 0, 0, 0],
        ["2031-06-06", 1, 1, 0],
        ["2031-06-07", 1, 0, 0],
        ["2031-06-08", 0, 0, 0],
      ],
    );
    const person = (id: string | null) => {
      const found = report.people.find((each) =>
        id ? each.id === id : each.agent,
      );
      assert.ok(found, `a row for ${id ?? "the agent"}`);
      return found;
    };
    assert.deepEqual(
      { ...person(admin.id), id: undefined, name: undefined },
      {
        id: undefined,
        name: undefined,
        agent: false,
        conversations: 1,
        replies: 1,
        firstResponseMedian: 30,
        ratings: { good: 1, okay: 0, bad: 0, goodShare: 1 },
      },
    );
    assert.equal(person(admin.id).name, `Admin ${suffix}`);
    assert.deepEqual(
      [
        person(second.id).conversations,
        person(second.id).replies,
        person(second.id).firstResponseMedian,
        person(second.id).ratings.bad,
      ],
      [1, 2, 45, 1],
    );
    assert.deepEqual(
      [
        person(null).id,
        person(null).conversations,
        person(null).replies,
        person(null).firstResponseMedian,
        person(null).ratings.okay,
      ],
      [null, 1, 1, 1, 1],
    );
    // People who don't run support stay off unless they did something.
    assert.ok(!report.people.some((each) => each.id === member.id));

    // No office hours: every minute counts, and days are UTC's.
    const everyMinute = await supportReport(db, {
      days: 7,
      hours: null,
      privacy: fullView,
      now,
    });
    assert.equal(everyMinute.officeHours, false);
    assert.equal(everyMinute.timezone, "UTC");
    // Monday 15:30 to Tuesday 08:15 is 16 hours 45.
    assert.deepEqual(everyMinute.firstResponse, {
      count: 3,
      median: 30,
      p90: 1005,
    });

    // The CSV says what the JSON says.
    const csv = supportReportCsv(report);
    const rows = csv.trimEnd().split("\r\n");
    assert.ok(rows.includes("Support report,2031-06-02 to 2031-06-08"));
    assert.ok(rows.includes("Times counted,Office hours (Europe/London)"));
    assert.ok(rows.includes("Conversations,5"));
    assert.ok(rows.includes('"First response, median (minutes)",30'));
    assert.ok(rows.includes('"First response, 90th percentile (minutes)",45'));
    assert.ok(rows.includes('"Time to resolve, median (minutes)",60'));
    assert.ok(rows.includes("Good share (%),33.3"));
    assert.ok(rows.includes("2031-06-02,2,2,1"));
    assert.ok(rows.includes(`Admin ${suffix},no,1,1,30,1,0,0`));
    assert.ok(rows.some((row) => /,yes,1,1,1,0,1,0$/.test(row)));
    assert.equal(
      rows.filter((row) => /^\d{4}-\d{2}-\d{2},/.test(row)).length,
      7,
    );

    /* The routes ------------------------------------------------------- */

    for (const path of [
      "/api/admin/support/reports",
      "/api/admin/support/reports.csv",
    ]) {
      assert.equal((await call(path)).status, 401, path);
      assert.equal((await call(path, member.cookie)).status, 403, path);
      assert.equal((await call(path, editor.cookie)).status, 403, path);
      assert.equal((await call(`${path}?days=7`, viewer.cookie)).status, 200);
    }
    const json = await call("/api/admin/support/reports?days=90", admin.cookie);
    assert.equal(json.status, 200, await json.clone().text());
    const live = (await json.json()) as Json;
    assert.equal(live.days, 90);
    assert.equal(live.byDay.length, 90);
    // 7, 30 or 90 only; none at all is 30.
    assert.equal(
      (await call("/api/admin/support/reports?days=12", admin.cookie)).status,
      400,
    );
    const fallback = (await (
      await call("/api/admin/support/reports", admin.cookie)
    ).json()) as Json;
    assert.equal(fallback.days, 30);
    const download = await call(
      "/api/admin/support/reports.csv?days=7",
      admin.cookie,
    );
    assert.equal(download.status, 200);
    assert.match(download.headers.get("content-type") ?? "", /^text\/csv/);
    assert.match(
      download.headers.get("content-disposition") ?? "",
      /^attachment; filename="support-report-\d{4}-\d{2}-\d{2}-\d{4}-\d{2}-\d{2}\.csv"$/,
    );
    assert.match(download.headers.get("cache-control") ?? "", /no-store/);
    assert.match(await download.text(), /^Support report,/);
    // Each reads a range's every message: twenty a minute between them,
    // for one person on one IP address. Another address is its own.
    const from = testIp();
    for (let asks = 0; asks < supportTeamLimits.reportsPerMinute; asks++)
      assert.equal(
        (
          await call(
            asks % 2
              ? "/api/admin/support/reports.csv?days=7"
              : "/api/admin/support/reports?days=7",
            viewer.cookie,
            "GET",
            undefined,
            from,
          )
        ).status,
        200,
      );
    for (const path of [
      "/api/admin/support/reports?days=7",
      "/api/admin/support/reports.csv?days=7",
    ]) {
      const refused = await call(path, viewer.cookie, "GET", undefined, from);
      assert.equal(refused.status, 429, path);
      assert.ok(refused.headers.get("retry-after"));
    }
    assert.equal(
      (await call("/api/admin/support/reports?days=7", viewer.cookie)).status,
      200,
    );

    /* Email me this chat ------------------------------------------------ */

    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, admin.id));
    const transcript = (cookie: string | undefined, id: string, ip?: string) =>
      call(
        "/api/support/transcript",
        cookie,
        "POST",
        { conversationId: id },
        ip,
      );
    const refusal = async (response: Response) => {
      assert.equal(response.status, 409);
      return (await response.json()).error.message as string;
    };
    // A visitor's address is whatever they typed: never mailed, so nobody
    // can send a chat they wrote to a stranger.
    const first = await write(`Where is my invoice? ${suffix}`);
    const vic = first.cookie;
    conversationIds.push(first.me.thread.id);
    await ok(
      await call("/api/support/contact", vic, "PUT", {
        email: `stranger-${suffix}@example.com`,
        name: "Vic Report",
      }),
    );
    sent.length = 0;
    assert.equal(
      await refusal(await transcript(vic, first.me.thread.id)),
      supportTranscriptSignIn,
    );
    // A customer signed in, before and after their address is confirmed.
    const customer = await signup("customer");
    const asked = await write(
      `Where is my invoice? ${suffix}`,
      customer.cookie,
    );
    const chat = asked.me.thread.id as string;
    conversationIds.push(chat);
    assert.equal(
      await refusal(await transcript(customer.cookie, chat)),
      supportTranscriptConfirm,
    );
    assert.equal(sent.length, 0);
    await db
      .update(schema.user)
      .set({ emailVerified: true })
      .where(eq(schema.user.id, customer.id));
    await ok(
      await call(
        `/api/admin/support/conversations/${chat}/messages`,
        admin.cookie,
        "POST",
        { body: `Secret note ${suffix}`, kind: "note" },
      ),
    );
    await ok(
      await call(
        `/api/admin/support/conversations/${chat}/messages`,
        admin.cookie,
        "POST",
        { body: "It's under Billing.", kind: "team" },
      ),
    );
    const mailed = await ok(await transcript(customer.cookie, chat));
    assert.equal(mailed.email, `customer-${suffix}@example.com`);
    assert.equal(sent.length, 1);
    const email = sent[0] as Json;
    assert.equal(email.email, `customer-${suffix}@example.com`);
    assert.equal(email.subject, "Your chat with Acme");
    assert.match(
      email.body,
      new RegExp(`You: Where is my invoice\\? ${suffix}`),
    );
    assert.match(email.body, /Admin: It's under Billing\./);
    assert.ok(!email.body.includes("Secret note"), "no notes");
    assert.ok(!/resolved|assigned|long chat/i.test(email.body), "no events");
    // The chat's page, which signs nobody in: never a link that sets a
    // cookie in whoever opens it.
    assert.equal(email.url, `${env.APP_ORIGIN}${supportPagePath}/${chat}`);
    // Someone else's conversation, and nobody's.
    assert.equal((await transcript(vic, chat)).status, 404);
    assert.equal((await transcript(undefined, chat)).status, 404);
    // Three an hour: the third is the last.
    assert.equal((await transcript(customer.cookie, chat)).status, 200);
    assert.equal((await transcript(customer.cookie, chat)).status, 200);
    const fourth = await transcript(customer.cookie, chat);
    assert.equal(fourth.status, 429);
    assert.match(
      (await fourth.json()).error.message,
      /3 times in the last hour/,
    );
    assert.equal(sent.length, 3);

    // A long chat: the newest messages, and the email says it's cut short.
    const long = await signup("long");
    await db
      .update(schema.user)
      .set({ emailVerified: true })
      .where(eq(schema.user.id, long.id));
    const longChat = (await write(`Line 0 ${suffix}`, long.cookie)).me.thread
      .id as string;
    conversationIds.push(longChat);
    const most = supportTeamLimits.transcriptMessages;
    const startedAt = Date.now() - 86_400_000;
    await db.insert(schema.supportMessages).values(
      Array.from({ length: most }, (_, index) => ({
        id: crypto.randomUUID(),
        conversationId: longChat,
        kind: "customer" as const,
        body: `Line ${index + 1} ${suffix}`,
        createdAt: new Date(startedAt + (index + 1) * 1000),
      })),
    );
    // Its first message was sent just now: make it the oldest.
    await db
      .update(schema.supportMessages)
      .set({ createdAt: new Date(startedAt) })
      .where(eq(schema.supportMessages.body, `Line 0 ${suffix}`));
    sent.length = 0;
    await ok(await transcript(long.cookie, longChat));
    const longEmail = sent[0] as Json;
    assert.match(longEmail.body, /here are its last 500 messages/);
    assert.ok(!longEmail.body.includes(`You: Line 0 ${suffix}`), "oldest cut");
    assert.match(longEmail.body, new RegExp(`You: Line 1 ${suffix}\n`));
    assert.match(longEmail.body, new RegExp(`You: Line ${most} ${suffix}\n`));

    // And ten an hour from one IP address, whoever asks: the customer's
    // refused asks count, so the next person from there is refused too.
    const ip = testIp();
    for (
      let tries = 0;
      tries < supportTeamLimits.transcriptsPerIpPerHour;
      tries++
    )
      assert.equal((await transcript(customer.cookie, chat, ip)).status, 429);
    const fromThere = await transcript(long.cookie, longChat, ip);
    assert.equal(fromThere.status, 429);
    assert.doesNotMatch(
      (await fromThere.json()).error.message,
      /3 times in the last hour/,
    );
    assert.equal((await transcript(long.cookie, longChat)).status, 200);
    // The read-only demo writes nothing, this included.
    assert.equal((await transcript(viewer.cookie, chat)).status, 403);
  } finally {
    await realtime.close();
    if (sampleAdded)
      await db
        .delete(schema.supportConversations)
        .where(
          eq(schema.supportConversations.id, templateSupport.conversation.id),
        );
    if (conversationIds.length)
      await db
        .delete(schema.supportConversations)
        .where(inArray(schema.supportConversations.id, conversationIds));
    const ids = [contactId, ...visitors].filter((id) =>
      /^[0-9a-f-]{36}$/.test(id),
    );
    await db
      .delete(schema.supportConversations)
      .where(inArray(schema.supportConversations.contactId, ids));
    await db
      .delete(schema.supportContacts)
      .where(inArray(schema.supportContacts.id, ids));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
