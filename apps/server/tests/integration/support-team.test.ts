import assert from "node:assert/strict";
import test from "node:test";
import { supportHiddenText, supportTeamLimits } from "@repo/contracts";
import { count, createDatabase, eq, inArray, or, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAnswers } from "../../src/modules/answers/service.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import type { TransactionalEmail } from "../../src/modules/auth/email.js";
import { createRealtime } from "../../src/modules/realtime/hub.js";
import { createSupportAgent } from "../../src/modules/support/agent.js";
import { createSupport } from "../../src/modules/support/service.js";
import { testIp } from "./client-ip.js";

/*
 * Running support well (PRD 143, part A), against a database. The team
 * keeps saved replies; round robin shares new conversations among the
 * admins marked available; a customer who waits 10 minutes emails the
 * team once; a snooze takes a conversation out of Open until its time;
 * and a resolved conversation is rated once, in the panel or from the
 * reply email's links. Content editors, the demo and signed-out callers
 * can't write any of it. The agent (PRD 142) keeps the wait and the snooze
 * in step, and round robin leaves conversations to it until the customer
 * asks for a person.
 */

// biome-ignore lint/suspicious/noExplicitAny: a test's loose read of JSON
type Json = Record<string, any>;

test("support: saved replies, round robin, waits, snoozes and ratings", {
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
  const visitors: string[] = [];
  const replyIds: string[] = [];
  const [assignmentBefore] = await db
    .select({ assignment: schema.supportSettings.assignment })
    .from(schema.supportSettings)
    .limit(1);
  const [agentBefore] = await db
    .select({ mode: schema.supportAgentSettings.mode })
    .from(schema.supportAgentSettings)
    .limit(1);
  const agentMode = (mode: string) =>
    db
      .insert(schema.supportAgentSettings)
      .values({ id: "default", mode })
      .onConflictDoUpdate({
        target: schema.supportAgentSettings.id,
        set: { mode },
      });
  const agent = createSupportAgent(db, {
    realtime,
    answers: createAnswers(db),
  });
  const rowOf = async (id: string) => {
    const [row] = await db
      .select()
      .from(schema.supportConversations)
      .where(eq(schema.supportConversations.id, id))
      .limit(1);
    assert.ok(row);
    return row;
  };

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
    return status === 204 ? {} : response.json();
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
  /** A visitor's message: their cookie (set on the first) and bubble. */
  async function write(body: string, cookie?: string) {
    const response = await call("POST", "/api/support/messages", cookie, {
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
  const conversationOf = async (id: string, cookie: string) =>
    ok(await call("GET", `/api/admin/support/conversations/${id}`, cookie));
  const events = (conversation: Json) =>
    conversation.messages
      .filter((message: Json) => message.kind === "event")
      .map((message: Json) => message.event);
  const assignment = (value: "none" | "round_robin") =>
    db
      .update(schema.supportSettings)
      .set({ assignment: value })
      .where(eq(schema.supportSettings.id, "default"));

  try {
    const admin = await signup("admin");
    const second = await signup("second");
    const editor = await signup("editor");
    const viewer = await signup("viewer");
    for (const [id, role] of [
      [admin.id, "admin"],
      [second.id, "admin"],
      [editor.id, "content-editor"],
      [viewer.id, "viewer"],
    ] as const)
      await db.update(schema.user).set({ role }).where(eq(schema.user.id, id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(inArray(schema.session.userId, [admin.id, second.id]));
    // The settings row exists before round robin is chosen on it.
    await support.saveSettings({ siteChat: true, appChat: true }, admin.id);
    await agentMode("off");
    const emailOf = new Map([
      [admin.id, `admin-${suffix}@example.com`],
      [second.id, `second-${suffix}@example.com`],
    ]);

    /* Saved replies ------------------------------------------------------- */

    assert.equal((await call("GET", "/api/admin/support/replies")).status, 401);
    assert.equal(
      (await call("GET", "/api/admin/support/replies", editor.cookie)).status,
      403,
    );
    const refund = await ok(
      await call("POST", "/api/admin/support/replies", admin.cookie, {
        title: `Refunds ${suffix}`,
        body: "Hi {first_name}, refunds take 5 days.",
      }),
      201,
    );
    replyIds.push(refund.id);
    assert.equal(refund.updatedBy.id, admin.id);
    const changed = await ok(
      await call(
        "PATCH",
        `/api/admin/support/replies/${refund.id}`,
        second.cookie,
        { body: "Hi {first_name}, refunds take 3 to 5 days." },
      ),
    );
    assert.equal(changed.title, `Refunds ${suffix}`);
    assert.equal(changed.updatedBy.id, second.id, "shared by the team");
    const listed = await ok(
      await call("GET", "/api/admin/support/replies", viewer.cookie),
    );
    assert.ok(
      listed.replies.some((reply: Json) => reply.id === refund.id),
      "the demo reads them",
    );
    for (const [method, path, body] of [
      ["POST", "/api/admin/support/replies", { title: "x", body: "y" }],
      ["PATCH", `/api/admin/support/replies/${refund.id}`, { title: "x" }],
      ["DELETE", `/api/admin/support/replies/${refund.id}`, undefined],
      ["PUT", "/api/admin/support/team", { assignment: "none" }],
    ] as const) {
      assert.equal(
        (await call(method, path, viewer.cookie, body)).status,
        403,
        `the demo can't ${method} ${path}`,
      );
      assert.equal(
        (await call(method, path, editor.cookie, body)).status,
        403,
        `a content editor can't ${method} ${path}`,
      );
    }
    const [audited] = await db
      .select({ action: schema.auditLog.action })
      .from(schema.auditLog)
      .where(eq(schema.auditLog.targetId, refund.id))
      .limit(1);
    assert.ok(audited?.action.startsWith("support.saved_reply_"));
    // Agents read them too, `{first_name}` left for them to fill; a content
    // editor's agent can't.
    const viaTool = await ok(
      await call(
        "POST",
        "/api/agent/tools/list_support_saved_replies",
        admin.cookie,
        { input: {} },
      ),
    );
    assert.deepEqual(
      viaTool.result.replies.find((reply: Json) => reply.id === refund.id),
      {
        id: refund.id,
        title: `Refunds ${suffix}`,
        body: "Hi {first_name}, refunds take 3 to 5 days.",
      },
    );
    assert.equal(
      (
        await call(
          "POST",
          "/api/agent/tools/list_support_saved_replies",
          editor.cookie,
          { input: {} },
        )
      ).status,
      403,
    );
    await ok(
      await call("POST", "/api/admin/support/replies", admin.cookie, {
        title: "",
        body: "Nothing",
      }),
      400,
    );
    // One place left and two saves at once: only one takes it.
    const [kept] = await db
      .select({ count: count() })
      .from(schema.supportSavedReplies);
    const fill = supportTeamLimits.savedReplies - 1 - (kept?.count ?? 0);
    if (fill >= 0) {
      const fillers = Array.from({ length: fill }, () => crypto.randomUUID());
      replyIds.push(...fillers);
      if (fillers.length)
        await db.insert(schema.supportSavedReplies).values(
          fillers.map((id, index) => ({
            id,
            title: `Filler ${suffix} ${index}`,
            body: "Filler",
            createdBy: admin.id,
            updatedBy: admin.id,
          })),
        );
      const both = await Promise.all(
        [1, 2].map((n) =>
          call("POST", "/api/admin/support/replies", admin.cookie, {
            title: `Last place ${suffix} ${n}`,
            body: "Mine",
          }),
        ),
      );
      assert.deepEqual(
        both.map((response) => response.status).sort(),
        [201, 409],
        "two at once can't both take the last place",
      );
      for (const response of both)
        if (response.status === 201) replyIds.push((await response.json()).id);
      await db
        .delete(schema.supportSavedReplies)
        .where(inArray(schema.supportSavedReplies.id, fillers));
    }

    /* Round robin --------------------------------------------------------- */

    const team = await ok(
      await call("PUT", "/api/admin/support/team", admin.cookie, {
        assignment: "round_robin",
        members: [
          { id: admin.id, available: true },
          { id: second.id, available: true },
        ],
      }),
    );
    assert.equal(team.assignment, "round_robin");
    assert.ok(
      team.members.some(
        (member: Json) => member.id === second.id && member.available,
      ),
    );
    assert.equal(
      (
        await call("PUT", "/api/admin/support/team", admin.cookie, {
          members: [{ id: editor.id, available: true }],
        })
      ).status,
      400,
      "only admins take conversations",
    );
    // Others' availability from earlier runs mustn't take these.
    await db
      .update(schema.supportAvailability)
      .set({ available: false })
      .where(eq(schema.supportAvailability.available, true));
    await db
      .update(schema.supportAvailability)
      .set({ available: true, lastAssignedAt: null })
      .where(inArray(schema.supportAvailability.userId, [admin.id, second.id]));

    const one = await write("First question");
    const two = await write("Second question");
    const firstId = one.me.thread.id as string;
    const secondId = two.me.thread.id as string;
    const [a, b] = await Promise.all([
      conversationOf(firstId, admin.cookie),
      conversationOf(secondId, admin.cookie),
    ]);
    const given = [a.conversation.assignee?.id, b.conversation.assignee?.id];
    assert.deepEqual(
      new Set(given),
      new Set([admin.id, second.id]),
      "one each, in turn",
    );
    assert.ok(events(a).includes("assigned"));
    assert.ok(
      one.me.thread.messages.every((m: Json) => m.event !== "assigned"),
      "the customer doesn't see who has it",
    );
    // Nobody available: nobody gets it.
    await ok(
      await call("PUT", "/api/admin/support/team", admin.cookie, {
        members: [
          { id: admin.id, available: false },
          { id: second.id, available: false },
        ],
      }),
    );
    const three = await write("Third question");
    const thirdId = three.me.thread.id as string;
    assert.equal(
      (await conversationOf(thirdId, admin.cookie)).conversation.assignee,
      null,
    );
    await assignment("none");

    /* The waiting email --------------------------------------------------- */

    const later = (minutes: number) => new Date(Date.now() + minutes * 60_000);
    const aboutThird = () =>
      sent.filter((email) => email.url.endsWith(`/admin/support/${thirdId}`));
    await support.alertUnanswered(later(5));
    assert.equal(aboutThird().length, 0, "not ten minutes yet");
    await support.alertUnanswered(later(11));
    const waiting = aboutThird();
    const told = new Set(waiting.map((email) => email.email));
    assert.ok(
      told.has(`admin-${suffix}@example.com`) &&
        told.has(`second-${suffix}@example.com`),
      "nobody has it: every admin",
    );
    assert.ok(!told.has(`editor-${suffix}@example.com`));
    await support.alertUnanswered(later(30));
    assert.equal(aboutThird().length, waiting.length, "once a wait");
    // A reply ends the wait; the customer's next message starts another,
    // and the assignee alone hears of it.
    await ok(
      await call(
        "POST",
        `/api/admin/support/conversations/${thirdId}/messages`,
        admin.cookie,
        { body: "Looking", kind: "team" },
      ),
    );
    await write("Still there?", three.cookie);
    sent.length = 0;
    await support.alertUnanswered(later(11));
    assert.deepEqual(
      aboutThird().map((email) => email.email),
      [`admin-${suffix}@example.com`],
    );

    /* Snooze -------------------------------------------------------------- */

    const snooze = (id: string, until: Date | string, cookie = admin.cookie) =>
      call("PATCH", `/api/admin/support/conversations/${id}`, cookie, {
        status: "snoozed",
        snoozeUntil: typeof until === "string" ? until : until.toISOString(),
      });
    await ok(await snooze(firstId, later(-1)), 400);
    await ok(await snooze(firstId, later(91 * 24 * 60)), 400);
    await ok(
      await call(
        "PATCH",
        `/api/admin/support/conversations/${firstId}`,
        admin.cookie,
        { status: "snoozed" },
      ),
      400,
    );
    assert.equal((await snooze(firstId, later(60), viewer.cookie)).status, 403);
    const snoozed = await ok(await snooze(firstId, later(60)));
    assert.equal(snoozed.conversation.status, "snoozed");
    assert.ok(snoozed.conversation.snoozedUntil);
    assert.ok(events(snoozed).includes("snoozed"));
    const inbox = (status: string) =>
      call(
        "GET",
        `/api/admin/support/conversations?status=${status}&q=${encodeURIComponent("First question")}`,
        admin.cookie,
      ).then(ok);
    assert.ok(
      (await inbox("snoozed")).conversations.some(
        (row: Json) => row.id === firstId,
      ),
    );
    assert.ok(
      !(await inbox("open")).conversations.some(
        (row: Json) => row.id === firstId,
      ),
    );
    const customer = await ok(await call("GET", "/api/support/me", one.cookie));
    assert.equal(customer.thread.status, "open", "the customer never sees it");
    // Not yet; then its time comes.
    await support.wakeSnoozed(later(30));
    assert.equal(
      (await conversationOf(firstId, admin.cookie)).conversation.status,
      "snoozed",
    );
    await support.wakeSnoozed(later(61));
    const woke = await conversationOf(firstId, admin.cookie);
    assert.equal(woke.conversation.status, "open");
    assert.equal(woke.conversation.snoozedUntil, null);
    assert.ok(events(woke).includes("unsnoozed"));
    // A customer's message ends a snooze at once.
    await ok(await snooze(secondId, later(60)));
    await write("Any news?", two.cookie);
    const back = await conversationOf(secondId, admin.cookie);
    assert.equal(back.conversation.status, "open");
    assert.equal(back.conversation.snoozedUntil, null);
    // A snoozed conversation sends no waiting email.
    await ok(await snooze(secondId, later(60)));
    sent.length = 0;
    await support.alertUnanswered(later(20));
    assert.ok(
      !sent.some((email) => email.url.endsWith(`/admin/support/${secondId}`)),
    );
    // Put back to Open by hand with the customer's message unanswered, the
    // wait starts again.
    const reopened = await ok(
      await call(
        "PATCH",
        `/api/admin/support/conversations/${secondId}`,
        admin.cookie,
        { status: "open" },
      ),
    );
    assert.ok(events(reopened).includes("unsnoozed"));
    await support.alertUnanswered(later(11));
    assert.ok(
      sent.some((email) => email.url.endsWith(`/admin/support/${secondId}`)),
      "still the team's turn",
    );
    // A reply ends a snooze, and says so.
    await ok(await snooze(secondId, later(60)));
    const answered = await ok(
      await call(
        "POST",
        `/api/admin/support/conversations/${secondId}/messages`,
        admin.cookie,
        { body: "On it", kind: "team" },
      ),
    );
    assert.equal(answered.conversation.status, "waiting");
    assert.equal(answered.conversation.snoozedUntil, null);
    const since = events(answered);
    assert.equal(since[since.lastIndexOf("snoozed") + 1], "unsnoozed");

    /* How did we do? ------------------------------------------------------ */

    const rate = (cookie: string, body: Json) =>
      call("POST", "/api/support/rating", cookie, body);
    await ok(
      await rate(one.cookie, { conversationId: firstId, score: "good" }),
      409,
    );
    await ok(
      await call(
        "POST",
        `/api/admin/support/conversations/${firstId}/messages`,
        second.cookie,
        { body: "All sorted", kind: "team", resolve: true },
      ),
    );
    // Someone else's conversation isn't theirs to rate.
    await ok(
      await rate(two.cookie, { conversationId: firstId, score: "bad" }),
      404,
    );
    // Unread, the reply email asks too, each answer a link.
    await db
      .update(schema.supportContacts)
      .set({ email: `rater-${suffix}@example.com` })
      .where(
        eq(
          schema.supportContacts.id,
          (await conversationOf(firstId, admin.cookie)).conversation.customer
            .contactId,
        ),
      );
    sent.length = 0;
    await support.emailUnread(later(6));
    const asked = sent.find(
      (email) => email.email === `rater-${suffix}@example.com`,
    );
    assert.ok(asked?.html, "a resolved conversation's email asks");
    assert.match(asked.html ?? "", /How did we do\?/);
    assert.match(asked.html ?? "", /All sorted/);
    const good = /href="([^"]+\?rate=good)"/.exec(asked.html ?? "")?.[1];
    assert.ok(good);
    const followed = await call(
      "GET",
      new URL(good.replaceAll("&amp;", "&")).pathname +
        new URL(good.replaceAll("&amp;", "&")).search,
    );
    assert.equal(followed.status, 302);
    assert.equal(
      followed.headers.get("location"),
      `/pricing?support=open&chat=${firstId}&rate=good&rateFor=${firstId}`,
      "with the conversation it's for, so the panel can drop it elsewhere",
    );
    const before = await ok(await call("GET", "/api/support/me", one.cookie));
    assert.equal(before.thread.rating, null, "following a link rates nothing");

    const rated = await ok(
      await rate(one.cookie, {
        conversationId: firstId,
        score: "good",
        comment: "Quick and kind",
      }),
    );
    assert.equal(rated.score, "good");
    await ok(
      await rate(one.cookie, { conversationId: firstId, score: "bad" }),
      409,
    );
    const mine = await ok(await call("GET", "/api/support/me", one.cookie));
    assert.equal(mine.thread.rating.score, "good");
    const seen = await conversationOf(firstId, admin.cookie);
    assert.equal(seen.rating.score, "good");
    assert.equal(seen.rating.comment, "Quick and kind");
    assert.equal(
      seen.rating.assignee?.id,
      a.conversation.assignee?.id,
      "who had it then",
    );
    // The demo reads the score but not the customer's words.
    const demoSees = await conversationOf(firstId, viewer.cookie);
    assert.equal(demoSees.rating.score, "good");
    assert.equal(demoSees.rating.comment, supportHiddenText);
    // A resolved conversation can't be snoozed: its customer would see it
    // open again.
    await ok(await snooze(firstId, later(60)), 409);
    assert.equal((await rowOf(firstId)).status, "resolved");
    // Rated: a later reply email doesn't ask again.
    await ok(
      await call(
        "POST",
        `/api/admin/support/conversations/${firstId}/messages`,
        admin.cookie,
        { body: "One more thing", kind: "team", resolve: true },
      ),
    );
    await db
      .update(schema.supportConversations)
      .set({ emailedAt: null })
      .where(eq(schema.supportConversations.id, firstId));
    sent.length = 0;
    await support.emailUnread(later(6));
    const again = sent.find(
      (email) => email.email === `rater-${suffix}@example.com`,
    );
    assert.ok(again);
    assert.equal(again.html, undefined);
    assert.match(again.body ?? "", /One more thing/);

    /* The agent keeps the wait and the snooze in step ---------------------- */

    await agentMode("on");
    const asks = await write("Where's my order?");
    const asksId = asks.me.thread.id as string;
    assert.ok((await rowOf(asksId)).awaitingSince, "their wait starts");
    await agent.reply(asksId, admin.id, { body: "It ships today" });
    let row = await rowOf(asksId);
    assert.equal(row.status, "waiting");
    assert.equal(row.awaitingSince, null, "the agent's reply ends the wait");
    // Their next message starts a new wait, not the old one.
    await write("And the tracking?", asks.cookie);
    assert.ok(
      ((await rowOf(asksId)).awaitingSince?.getTime() ?? 0) >=
        (row.lastTeamAt?.getTime() ?? Infinity),
    );
    // Snoozed, then answered by the agent: no snooze left behind.
    await ok(await snooze(asksId, later(60)));
    await agent.reply(asksId, admin.id, { body: "Tracking: 123" });
    const answeredByAgent = await conversationOf(asksId, admin.cookie);
    assert.equal(answeredByAgent.conversation.status, "waiting");
    assert.equal(answeredByAgent.conversation.snoozedUntil, null);
    assert.equal((await rowOf(asksId)).snoozedUntil, null);
    // The agent resolves: no wait, no snooze.
    await write("Thanks!", asks.cookie);
    await agent.resolve(asksId, admin.id);
    row = await rowOf(asksId);
    assert.equal(row.status, "resolved");
    assert.equal(row.awaitingSince, null);

    /* Round robin leaves it to the agent until they ask for a person ------ */

    await assignment("round_robin");
    await db
      .update(schema.supportAvailability)
      .set({ available: true, lastAssignedAt: null })
      .where(inArray(schema.supportAvailability.userId, [admin.id, second.id]));
    const human = await write("Where do I change my plan?");
    const humanId = human.me.thread.id as string;
    assert.equal(
      (await rowOf(humanId)).assigneeId,
      null,
      "while the agent answers, round robin leaves it to the agent",
    );
    await agent.reply(humanId, admin.id, { body: "I can help with that" });
    await agent.saveDraft(humanId, admin.id, { body: "Anything else?" });
    assert.equal(await agent.askForPerson(humanId), true);
    row = await rowOf(humanId);
    assert.equal(row.status, "open");
    assert.ok(row.awaitingSince, "asking for a person starts a wait");
    const taker = row.assigneeId;
    assert.ok(
      taker && emailOf.has(taker),
      "round robin gives it out once they ask",
    );
    assert.ok(
      events(await conversationOf(humanId, admin.cookie)).includes("assigned"),
    );
    assert.equal(
      (
        await db
          .select()
          .from(schema.supportDrafts)
          .where(eq(schema.supportDrafts.conversationId, humanId))
      ).length,
      0,
      "the agent's draft goes with it",
    );

    /* The waiting email when whoever has it isn't an admin now ------------ */

    await db
      .update(schema.user)
      .set({ role: "content-editor" })
      .where(eq(schema.user.id, taker));
    sent.length = 0;
    try {
      await support.alertUnanswered(later(11));
    } finally {
      await db
        .update(schema.user)
        .set({ role: "admin" })
        .where(eq(schema.user.id, taker));
    }
    const toldNow = sent
      .filter((email) => email.url.endsWith(`/admin/support/${humanId}`))
      .map((email) => email.email);
    const other = taker === admin.id ? second.id : admin.id;
    assert.ok(toldNow.includes(emailOf.get(other) ?? ""), "every admin hears");
    assert.ok(!toldNow.includes(emailOf.get(taker) ?? ""));

    /* Without email, a wait that comes due isn't emailed about later ------ */

    const quiet = createSupport(db, {
      realtime,
      sendEmail: async () => {},
      emailReady: false,
      origin: env.APP_ORIGIN,
      teamName: async () => "Acme",
    });
    const unheard = await write("Hello? Anyone?");
    const unheardId = unheard.me.thread.id as string;
    await quiet.alertUnanswered(later(11));
    sent.length = 0;
    await support.alertUnanswered(later(12));
    assert.ok(
      !sent.some((email) => email.url.endsWith(`/admin/support/${unheardId}`)),
      "no burst of old waits once email is set up",
    );

    /* A slow mail server doesn't hold snoozes up -------------------------- */

    let release = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let mailed = 0;
    const slow = createSupport(db, {
      realtime,
      sendEmail: () => {
        mailed++;
        return gate;
      },
      emailReady: true,
      origin: env.APP_ORIGIN,
      teamName: async () => "Acme",
    });
    // A reply to email about, so the first tick's reply email hangs.
    await db
      .update(schema.supportContacts)
      .set({ email: `unheard-${suffix}@example.com` })
      .where(eq(schema.supportContacts.id, (await rowOf(unheardId)).contactId));
    await ok(
      await call(
        "POST",
        `/api/admin/support/conversations/${unheardId}/messages`,
        admin.cookie,
        { body: "Sorry, here now", kind: "team" },
      ),
    );
    await ok(await snooze(humanId, later(60)));
    const ticks = [slow.tick(later(6))];
    const settle = async (done: () => Promise<boolean>) => {
      for (let tries = 0; tries < 100 && !(await done()); tries++)
        await new Promise((resolve) => setTimeout(resolve, 50));
    };
    await settle(async () => mailed > 0);
    assert.ok(mailed > 0, "the reply email is stuck");
    ticks.push(slow.tick(later(61)));
    await settle(async () => (await rowOf(humanId)).status === "open");
    assert.equal(
      (await rowOf(humanId)).status,
      "open",
      "the snooze still comes back",
    );
    release();
    await Promise.all(ticks);
    await agentMode("off");
    await assignment("none");

    /* A hello from Live (PRD 141 B) isn't an answer ----------------------- */

    const greeted = await write("Is the annual plan cheaper?");
    const greetedId = greeted.me.thread.id as string;
    const greetedWho = { userId: null, visitorId: visitors.at(-1) ?? null };
    const hi = () =>
      support.hello(greetedWho, {
        body: "Hi! Ask me anything.",
        adminId: admin.id,
        path: "/pricing",
        surface: "site",
      });
    const waitBefore = (await rowOf(greetedId)).awaitingSince;
    assert.ok(waitBefore);
    assert.equal((await hi())?.conversationId, greetedId);
    row = await rowOf(greetedId);
    assert.equal(row.status, "open", "their question still waits");
    assert.equal(
      row.awaitingSince?.getTime(),
      waitBefore.getTime(),
      "and so does their wait",
    );
    // Snoozed, a hello brings it back as a reply would.
    await ok(await snooze(greetedId, later(60)));
    await hi();
    row = await rowOf(greetedId);
    assert.equal(row.status, "waiting");
    assert.equal(row.snoozedUntil, null);
    assert.equal(row.awaitingSince, null);
    assert.ok(
      events(await conversationOf(greetedId, admin.cookie)).includes(
        "unsnoozed",
      ),
    );

    /* Saved reply deleted ------------------------------------------------- */

    await ok(
      await call(
        "DELETE",
        `/api/admin/support/replies/${refund.id}`,
        admin.cookie,
      ),
      204,
    );
    await ok(
      await call(
        "DELETE",
        `/api/admin/support/replies/${refund.id}`,
        admin.cookie,
      ),
      404,
    );
  } finally {
    await db
      .update(schema.supportSettings)
      .set({ assignment: assignmentBefore?.assignment ?? "none" })
      .where(eq(schema.supportSettings.id, "default"))
      .catch(() => {});
    await agentMode(agentBefore?.mode ?? "off").catch(() => {});
    await realtime.close();
    if (replyIds.length)
      await db
        .delete(schema.supportSavedReplies)
        .where(inArray(schema.supportSavedReplies.id, replyIds));
    const owned = users.length
      ? await db
          .select({ id: schema.supportContacts.id })
          .from(schema.supportContacts)
          .where(inArray(schema.supportContacts.userId, users))
      : [];
    const contactIds = [...visitors, ...owned.map((row) => row.id)].filter(
      (id) => /^[0-9a-f-]{36}$/.test(id),
    );
    if (contactIds.length)
      await db
        .delete(schema.supportContacts)
        .where(
          or(
            inArray(schema.supportContacts.id, contactIds),
            inArray(schema.supportContacts.mergedIntoId, contactIds),
          ),
        );
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
