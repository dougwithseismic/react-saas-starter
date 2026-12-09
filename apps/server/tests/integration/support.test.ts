import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import {
  supportDefaultGreeting,
  supportHiddenText,
  supportLimits,
  supportOneOpenMessage,
} from "@repo/contracts";
import { createDatabase, eq, inArray, or, schema, sql } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import type { TransactionalEmail } from "../../src/modules/auth/email.js";
import { createRealtime } from "../../src/modules/realtime/hub.js";
import { createSupport } from "../../src/modules/support/service.js";
import { testIp } from "./client-ip.js";

/*
 * Support chat (PRD 140), against a database. A visitor writes from the
 * bubble and gets a signed cookie; the team reads the inbox, replies,
 * writes notes the customer never sees, assigns and resolves. The live
 * stream tells the visitor (by cookie) and the team (on `staff:support`).
 * An unread reply is emailed once, with a single-use link back. Signing in
 * moves a visitor's conversation to the account. Blocked contacts leave
 * the inbox; the demo reads masked and writes as a visitor; content
 * editors and signed-out callers are refused.
 */

// biome-ignore lint/suspicious/noExplicitAny: a test's loose read of JSON
type Json = Record<string, any>;
type Heard = { event: string; data: Json; id?: string };

test("support chat: the bubble, the inbox, the stream and reply emails", {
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
  const streams: { close: () => Promise<void> }[] = [];
  const settingsBefore = await support.settings();

  async function call(
    method: string,
    path: string,
    cookie?: string,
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
  /** The visitor cookie a response set, kept for cleanup. */
  function visitorCookie(response: Response) {
    const found = response.headers
      .getSetCookie()
      .find((line) => line.startsWith("support_vid="));
    if (!found) return null;
    const cookie = found.split(";")[0] as string;
    const value = decodeURIComponent(cookie.slice("support_vid=".length));
    if (value) visitors.push(value.slice(0, value.lastIndexOf(".")));
    return value ? cookie : null;
  }
  /** A visitor's first message: their cookie and conversation. */
  async function arrive(body: string, ip = testIp(), cookie?: string) {
    const response = await call(
      "POST",
      "/api/support/messages",
      cookie,
      { body, surface: "site", path: "/pricing" },
      ip,
    );
    const me = await ok(response);
    const set = visitorCookie(response);
    return { me, cookie: set ?? cookie ?? "" };
  }

  /** A stream: what it has heard so far, and a wait for more. */
  async function listen(
    cookie: string,
    topics: string[],
    lastEventId?: string,
  ) {
    const response = await app.request(
      `/api/realtime?topics=${encodeURIComponent(topics.join(","))}`,
      {
        headers: {
          cookie,
          [CLIENT_IP_HEADER]: testIp(),
          ...(lastEventId ? { "last-event-id": lastEventId } : {}),
        },
      },
    );
    if (response.status !== 200)
      assert.fail(`${response.status}: ${await response.text()}`);
    const reader = (response.body as ReadableStream<Uint8Array>).getReader();
    const decoder = new TextDecoder();
    const heard: Heard[] = [];
    let ended = false;
    const reading = (async () => {
      let buffer = "";
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          for (let cut = buffer.indexOf("\n\n"); cut >= 0; ) {
            const block = buffer.slice(0, cut);
            buffer = buffer.slice(cut + 2);
            const event: Partial<Heard> = { event: "message" };
            for (const line of block.split("\n")) {
              if (!line || line.startsWith(":")) continue;
              const at = line.indexOf(":");
              const field = line.slice(0, at);
              const text = line.slice(at + 1).replace(/^ /, "");
              if (field === "data") event.data = JSON.parse(text);
              else if (field === "event") event.event = text;
              else if (field === "id") event.id = text;
            }
            if (event.data) heard.push(event as Heard);
            cut = buffer.indexOf("\n\n");
          }
        }
      } catch {
        // Cancelled.
      } finally {
        ended = true;
      }
    })();
    async function until(match: (event: Heard) => boolean, what: string) {
      const deadline = Date.now() + 5000;
      for (;;) {
        const found = heard.find(match);
        if (found) return found;
        if (ended) assert.fail(`the stream ended before ${what}`);
        if (Date.now() > deadline) assert.fail(`never heard ${what}`);
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
    }
    const stream = {
      heard,
      until,
      async close() {
        await reader.cancel().catch(() => {});
        await reading;
      },
    };
    streams.push(stream);
    const ready = await until((event) => event.event === "ready", "ready");
    return { ...stream, topics: ready.data.data?.topics as string[] };
  }
  const changed = (conversationId: string, topic?: string) => (event: Heard) =>
    event.event === "support.changed" &&
    event.data.data.conversationId === conversationId &&
    (!topic || event.data.topic === topic);

  try {
    const admin = await signup("admin");
    const second = await signup("second");
    const editor = await signup("editor");
    const viewer = await signup("viewer");
    const ana = await signup("ana");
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
    await support.saveSettings(
      {
        siteChat: true,
        appChat: true,
        greeting: "",
        replyTime: "hours",
        hours: null,
        pages: { mode: "all", paths: [] },
        teamFaces: true,
        suggestions: true,
      },
      admin.id,
    );

    /* Who's in ------------------------------------------------------------ */

    assert.equal(
      (await call("GET", "/api/admin/support/conversations")).status,
      401,
    );
    assert.equal(
      (await call("GET", "/api/admin/support/conversations", editor.cookie))
        .status,
      403,
    );
    assert.equal(
      (await call("GET", "/api/admin/support/conversations", ana.cookie))
        .status,
      403,
    );
    // Signed out, with no cookie: no stream.
    assert.equal((await call("GET", "/api/realtime")).status, 401);

    /* A visitor writes ---------------------------------------------------- */

    const empty = await ok(await call("GET", "/api/support/me"));
    assert.equal(empty.widget.siteChat, true);
    assert.equal(empty.widget.appChat, true);
    assert.equal(empty.contact, null);
    assert.equal(empty.thread, null);
    // A bot fills the field nobody sees: it looks sent, and isn't.
    const bot = await call("POST", "/api/support/messages", undefined, {
      body: "Buy cheap links",
      surface: "site",
      website: "spam.example",
    });
    assert.equal(bot.status, 200);
    assert.equal(visitorCookie(bot), null);
    assert.equal(
      (
        await call("POST", "/api/support/messages", undefined, {
          body: "   ",
          surface: "site",
        })
      ).status,
      400,
    );

    const vic = await arrive(`Hi, can I pay yearly? ${suffix}`);
    assert.ok(vic.cookie, "the first message sets the visitor's cookie");
    assert.equal(vic.me.contact.signedIn, false);
    assert.equal(vic.me.thread.status, "open");
    assert.equal(vic.me.thread.messages.length, 1);
    assert.equal(vic.me.thread.messages[0].kind, "customer");
    const conversationId = vic.me.thread.id as string;
    const again = await ok(await call("GET", "/api/support/me", vic.cookie));
    assert.equal(again.thread.id, conversationId);

    /* The team's inbox ---------------------------------------------------- */

    const inbox = await ok(
      await call(
        "GET",
        `/api/admin/support/conversations?q=${suffix}`,
        admin.cookie,
      ),
    );
    const row = inbox.conversations.find(
      (item: Json) => item.id === conversationId,
    );
    assert.ok(row, "the inbox lists it");
    assert.equal(row.status, "open");
    assert.equal(row.unread, true);
    assert.equal(row.surface, "site");
    assert.equal(row.startedPath, "/pricing");
    assert.equal(row.assignee, null);
    assert.ok(inbox.counts.open >= 1);
    assert.ok(inbox.team.some((person: Json) => person.id === second.id));
    const overview = await ok(
      await call("GET", "/api/admin/overview", admin.cookie),
    );
    assert.ok(overview.supportOpen >= 1);

    // Both sides listen: the visitor by their cookie, the team on staff.
    const visitorStream = await listen(vic.cookie, [
      `support:${conversationId}`,
    ]);
    assert.ok(visitorStream.topics.includes(`support:${conversationId}`));
    const teamStream = await listen(admin.cookie, ["staff:support"]);
    assert.ok(teamStream.topics.includes("staff:support"));
    // Nobody else hears that conversation, or the team's topic.
    const anaStream = await listen(ana.cookie, [
      `support:${conversationId}`,
      "staff:support",
    ]);
    assert.deepEqual(anaStream.topics, [`user:${ana.id}`]);

    await ok(
      await call("POST", "/api/support/messages", vic.cookie, {
        body: "Also: do you have a student discount?",
        surface: "site",
      }),
    );
    await teamStream.until(changed(conversationId), "the visitor's message");

    /* Notes, replies and reads -------------------------------------------- */

    const note = await ok(
      await call(
        "POST",
        `/api/admin/support/conversations/${conversationId}/messages`,
        admin.cookie,
        { body: "Looks like a student. Offer EDU50.", kind: "note" },
      ),
    );
    assert.equal(note.messages.at(-1).kind, "note");
    const afterNote = await ok(
      await call("GET", "/api/support/me", vic.cookie),
    );
    assert.ok(
      afterNote.thread.messages.every(
        (message: Json) => message.kind !== "note",
      ),
      "the customer never sees a note",
    );
    const heardBefore = visitorStream.heard.length;

    const replied = await ok(
      await call(
        "POST",
        `/api/admin/support/conversations/${conversationId}/messages`,
        admin.cookie,
        { body: "Yes! Use EDU50 at checkout.", kind: "team" },
      ),
    );
    assert.equal(replied.conversation.status, "waiting");
    assert.equal(replied.conversation.assignee.id, admin.id);
    assert.ok(
      replied.messages.some((message: Json) => message.event === "assigned"),
    );
    await visitorStream.until(
      (event, index = visitorStream.heard.indexOf(event)) =>
        index >= heardBefore && changed(conversationId)(event),
      "the team's reply",
    );
    const withReply = await ok(
      await call("GET", "/api/support/me", vic.cookie),
    );
    assert.equal(withReply.thread.status, "waiting");
    assert.equal(withReply.thread.unread, 1);
    const reply = withReply.thread.messages.at(-1);
    assert.equal(reply.kind, "team");
    assert.equal(reply.author.name, "Admin", "first name only");
    assert.ok(
      withReply.thread.messages.every(
        (message: Json) => message.event !== "assigned",
      ),
      "the customer doesn't see who has it",
    );

    // The audit log keeps that a reply went, not its words.
    const [audited] = await db
      .select({ details: schema.auditLog.details })
      .from(schema.auditLog)
      .where(eq(schema.auditLog.targetId, conversationId))
      .orderBy(sql`${schema.auditLog.createdAt} desc`)
      .limit(1);
    assert.equal((audited?.details as Json)?.kind, "team");
    assert.ok(!JSON.stringify(audited?.details).includes("EDU50"));

    /* The reply email ----------------------------------------------------- */

    const soon = () => new Date(Date.now() + 6 * 60_000);
    // No address yet: nothing to send.
    assert.equal(await support.emailUnread(soon()), 0);
    await db
      .update(schema.supportConversations)
      .set({ emailedAt: null })
      .where(eq(schema.supportConversations.id, conversationId));
    const withEmail = await ok(
      await call("PUT", "/api/support/contact", vic.cookie, {
        email: `Vic-${suffix}@Example.com`,
        name: "Vic",
      }),
    );
    assert.equal(withEmail.contact.email, `vic-${suffix}@example.com`);
    // Not yet five minutes: nothing.
    assert.equal(await support.emailUnread(new Date()), 0);
    assert.equal(await support.emailUnread(soon()), 1);
    const email = sent.at(-1) as TransactionalEmail;
    assert.equal(email.email, `vic-${suffix}@example.com`);
    assert.match(email.body ?? "", /EDU50/);
    assert.doesNotMatch(email.body ?? "", /Offer EDU50/, "no notes");
    // Once per reply, and not again within the gap.
    assert.equal(await support.emailUnread(soon()), 0);
    const token = new URL(email.url).pathname.split("/").at(-1) as string;
    const followed = await call("GET", `/api/support/link/${token}`);
    assert.equal(followed.status, 302);
    // It opens the bubble on the conversation the email is about.
    assert.equal(
      followed.headers.get("location"),
      `/pricing?support=open&chat=${conversationId}`,
    );
    assert.ok(visitorCookie(followed), "the link signs the visitor back in");
    // A mail scanner may have opened it first: it works again for a while.
    const scanned = await call("GET", `/api/support/link/${token}`);
    assert.equal(
      scanned.headers.get("location"),
      `/pricing?support=open&chat=${conversationId}`,
    );
    assert.ok(visitorCookie(scanned), "followed again within the day");
    await db
      .update(schema.supportEmailLinks)
      .set({ usedAt: new Date(Date.now() - 25 * 3_600_000) })
      .where(eq(schema.supportEmailLinks.conversationId, conversationId));
    const reused = await call("GET", `/api/support/link/${token}`);
    assert.equal(reused.headers.get("location"), "/?support=open");
    assert.equal(
      visitorCookie(reused),
      null,
      "not a day after it was first used",
    );

    await ok(await call("POST", "/api/support/read", vic.cookie), 204);
    const read = await ok(await call("GET", "/api/support/me", vic.cookie));
    assert.equal(read.thread.unread, 0);

    /* Assign, resolve, reopen --------------------------------------------- */

    assert.equal(
      (
        await call(
          "PATCH",
          `/api/admin/support/conversations/${conversationId}`,
          admin.cookie,
          { assigneeId: ana.id },
        )
      ).status,
      400,
      "only admins are assigned",
    );
    const handed = await ok(
      await call(
        "PATCH",
        `/api/admin/support/conversations/${conversationId}`,
        admin.cookie,
        { assigneeId: second.id },
      ),
    );
    assert.equal(handed.conversation.assignee.id, second.id);
    const mine = await ok(
      await call(
        "GET",
        `/api/admin/support/conversations?status=all&assignee=me&q=${suffix}`,
        second.cookie,
      ),
    );
    assert.deepEqual(
      mine.conversations.map((item: Json) => item.id),
      [conversationId],
    );
    const resolved = await ok(
      await call(
        "PATCH",
        `/api/admin/support/conversations/${conversationId}`,
        admin.cookie,
        { status: "resolved" },
      ),
    );
    assert.equal(resolved.conversation.status, "resolved");
    const seenResolved = await ok(
      await call("GET", "/api/support/me", vic.cookie),
    );
    assert.equal(seenResolved.thread.status, "resolved");
    assert.equal(seenResolved.thread.messages.at(-1).event, "resolved");
    // Writing again soon after reopens the same conversation.
    const reopened = await ok(
      await call("POST", "/api/support/messages", vic.cookie, {
        body: "One more thing",
        surface: "site",
      }),
    );
    assert.equal(reopened.thread.id, conversationId);
    assert.equal(reopened.thread.status, "open");
    // Long after, it starts a new one.
    await db
      .update(schema.supportConversations)
      .set({
        status: "resolved",
        resolvedAt: new Date(
          Date.now() - (supportLimits.reopenHours + 1) * 3_600_000,
        ),
      })
      .where(eq(schema.supportConversations.id, conversationId));
    const fresh = await ok(
      await call("POST", "/api/support/messages", vic.cookie, {
        body: `A new question ${suffix}`,
        surface: "app",
      }),
    );
    assert.notEqual(fresh.thread.id, conversationId);
    assert.equal(fresh.thread.messages.length, 1);

    /* The demo ------------------------------------------------------------ */

    const masked = await ok(
      await call(
        "GET",
        `/api/admin/support/conversations/${conversationId}`,
        viewer.cookie,
      ),
    );
    assert.equal(masked.conversation.preview, supportHiddenText);
    assert.ok(
      masked.messages
        .filter((message: Json) => message.kind !== "event")
        .every((message: Json) => message.body === supportHiddenText),
    );
    assert.notEqual(masked.panel.customer.email, `vic-${suffix}@example.com`);
    assert.equal(
      (
        await call(
          "PATCH",
          `/api/admin/support/conversations/${conversationId}`,
          viewer.cookie,
          { status: "open" },
        )
      ).status,
      403,
    );
    // The demo's own bubble writes as a visitor, not as the shared account.
    const demo = await arrive("Is this the demo?", testIp(), viewer.cookie);
    assert.equal(demo.me.contact.signedIn, false);
    assert.ok(demo.cookie.startsWith("support_vid="));
    const [viewerContact] = await db
      .select()
      .from(schema.supportContacts)
      .where(eq(schema.supportContacts.userId, viewer.id));
    assert.equal(viewerContact, undefined);

    /* Signing in takes the visitor's conversation ------------------------- */

    const anon = await arrive(`Before I sign up ${suffix}`);
    const anonConversation = anon.me.thread.id as string;
    const claimed = await call(
      "GET",
      "/api/support/me",
      `${ana.cookie}; ${anon.cookie}`,
    );
    const claimedMe = await ok(claimed);
    assert.equal(claimedMe.contact.signedIn, true);
    assert.equal(claimedMe.thread.id, anonConversation);
    assert.ok(
      claimed.headers
        .getSetCookie()
        .some((line) => /^support_vid=;/.test(line)),
      "the visitor cookie goes",
    );
    const panel = await ok(
      await call(
        "GET",
        `/api/admin/support/conversations/${anonConversation}`,
        admin.cookie,
      ),
    );
    assert.equal(panel.panel.customer.userId, ana.id);
    assert.equal(panel.panel.account.userId, ana.id);
    // The old cookie no longer opens a stream.
    assert.equal((await call("GET", "/api/realtime", anon.cookie)).status, 401);
    // A reply email's link for an account's chat signs nobody in, so it
    // names the chat only where the browser is signed in as them: opened
    // on a phone that isn't, the bubble shows its own instead of a chat it
    // can't load (PRD 143).
    const accountToken = `account-link-${suffix}-${"x".repeat(12)}`;
    await db.insert(schema.supportEmailLinks).values({
      id: crypto.randomUUID(),
      contactId: panel.panel.customer.contactId,
      conversationId: anonConversation,
      tokenHash: createHash("sha256").update(accountToken).digest("hex"),
      expiresAt: new Date(Date.now() + 86_400_000),
    });
    for (const [cookie, opens] of [
      [undefined, false],
      [admin.cookie, false],
      [ana.cookie, true],
    ] as const) {
      const followed = await call(
        "GET",
        `/api/support/link/${accountToken}`,
        cookie,
      );
      assert.equal(followed.status, 302);
      const location = new URL(
        followed.headers.get("location") ?? "",
        "http://here",
      );
      assert.equal(location.searchParams.get("support"), "open");
      assert.equal(
        location.searchParams.get("chat"),
        opens ? anonConversation : null,
        cookie ?? "signed out",
      );
      assert.equal(
        visitorCookie(followed),
        null,
        "an account's never sets one",
      );
    }

    /* Blocking ------------------------------------------------------------ */

    const pest = await arrive(`Spam spam ${suffix}`);
    const pestId = pest.me.thread.id as string;
    const pestRow = await ok(
      await call(
        "GET",
        `/api/admin/support/conversations/${pestId}`,
        admin.cookie,
      ),
    );
    const contactId = pestRow.panel.customer.contactId as string;
    await ok(
      await call(
        "PUT",
        `/api/admin/support/contacts/${contactId}/block`,
        admin.cookie,
      ),
      204,
    );
    const quiet = await ok(
      await call(
        "GET",
        `/api/admin/support/conversations?q=${suffix}`,
        admin.cookie,
      ),
    );
    assert.ok(
      quiet.conversations.every((item: Json) => item.id !== pestId),
      "a blocked contact leaves the inbox",
    );
    // They're told nothing.
    await ok(
      await call("POST", "/api/support/messages", pest.cookie, {
        body: "Hello??",
        surface: "site",
      }),
    );
    await ok(
      await call(
        "DELETE",
        `/api/admin/support/contacts/${contactId}/block`,
        admin.cookie,
      ),
      204,
    );
    const back = await ok(
      await call(
        "GET",
        `/api/admin/support/conversations?q=${suffix}`,
        admin.cookie,
      ),
    );
    assert.ok(back.conversations.some((item: Json) => item.id === pestId));

    /* Limits -------------------------------------------------------------- */

    const ip = testIp();
    for (let n = 0; n < supportLimits.startsPerHour; n++)
      await arrive(`Start ${n} ${suffix}`, ip);
    const over = await call(
      "POST",
      "/api/support/messages",
      undefined,
      { body: "One too many", surface: "site" },
      ip,
    );
    assert.equal(over.status, 429);

    /* Settings ------------------------------------------------------------ */

    const off = await ok(
      await call("PUT", "/api/admin/support/settings", admin.cookie, {
        siteChat: false,
        appChat: true,
      }),
    );
    assert.equal(off.siteChat, false);
    assert.equal(off.appChat, true);
    const meOff = await ok(await call("GET", "/api/support/me"));
    assert.equal(meOff.widget.siteChat, false);
    assert.equal(
      (
        await call("PUT", "/api/admin/support/settings", viewer.cookie, {
          siteChat: true,
          appChat: true,
        })
      ).status,
      403,
    );

    /* Part B1: what the bubble says, office hours and faces --------------- */

    const saved = await ok(
      await call("PUT", "/api/admin/support/settings", admin.cookie, {
        siteChat: true,
        replyTime: "minutes",
        hours: {
          timezone: "Europe/London",
          days: [{ day: "mon", open: "09:00", close: "17:00" }],
        },
        pages: { mode: "except", paths: ["/checkout*"] },
      }),
    );
    // A save changes only what it sends.
    assert.equal(saved.appChat, true);
    assert.equal(saved.replyTime, "minutes");
    assert.equal(saved.greeting, "");
    const shown = (await ok(await call("GET", "/api/support/me"))).widget;
    assert.equal(shown.greeting, supportDefaultGreeting);
    assert.equal(shown.hours.timezone, "Europe/London");
    assert.deepEqual(shown.pages, { mode: "except", paths: ["/checkout*"] });
    assert.ok(shown.team.length >= 1 && shown.team.length <= 3);
    for (const face of shown.team) assert.ok(!face.name.includes(" "));
    for (const wrong of [
      { hours: { timezone: "Mars/Olympus", days: [] } },
      {
        hours: {
          timezone: "UTC",
          days: [{ day: "tue", open: "17:00", close: "09:00" }],
        },
      },
      { pages: { mode: "only", paths: ["pricing"] } },
      { surprise: true },
    ])
      assert.equal(
        (await call("PUT", "/api/admin/support/settings", admin.cookie, wrong))
          .status,
        400,
        JSON.stringify(wrong),
      );
    await ok(
      await call("PUT", "/api/admin/support/settings", admin.cookie, {
        greeting: "Hello from the team",
        teamFaces: false,
      }),
    );
    const plain = (await ok(await call("GET", "/api/support/me"))).widget;
    assert.equal(plain.greeting, "Hello from the team");
    assert.deepEqual(plain.team, []);

    /* Part B1: typing and seen -------------------------------------------- */

    const typingFrom = (who: string) => (event: Heard) =>
      event.event === "support.typing" &&
      event.data.data?.conversationId === conversationId &&
      event.data.data?.who === who;
    await ok(
      await call("POST", "/api/support/typing", vic.cookie, { conversationId }),
      204,
    );
    const customerTyping = await teamStream.until(
      typingFrom("customer"),
      "the customer typing",
    );
    assert.equal(customerTyping.data.data.name, null);
    const beforeTeamTyping = [...visitorStream.heard]
      .reverse()
      .find((event) => event.id)?.id;
    assert.ok(beforeTeamTyping);
    const demoStream = await listen(viewer.cookie, [
      `support:${conversationId}`,
    ]);
    await ok(
      await call(
        "POST",
        `/api/admin/support/conversations/${conversationId}/typing`,
        admin.cookie,
      ),
      204,
    );
    const teamTyping = await visitorStream.until(
      typingFrom("team"),
      "the team typing",
    );
    assert.equal(teamTyping.data.data.name, "Admin");
    // The demo hears that someone is typing, never who.
    const demoTyping = await demoStream.until(
      typingFrom("team"),
      "the team typing, for the demo",
    );
    assert.equal(demoTyping.data.data.name, null);
    await demoStream.close();
    // Someone else's conversation, or the demo.
    assert.equal(
      (
        await call("POST", "/api/support/typing", ana.cookie, {
          conversationId,
        })
      ).status,
      404,
    );
    assert.equal(
      (
        await call(
          "POST",
          `/api/admin/support/conversations/${conversationId}/typing`,
          viewer.cookie,
        )
      ).status,
      403,
    );

    // The team reading a new message is "Seen" on the customer's side.
    // (Their newer one resolved first: one is open at a time, PRD 140 C.)
    await ok(
      await call(
        "PATCH",
        `/api/admin/support/conversations/${fresh.thread.id}`,
        admin.cookie,
        { status: "resolved" },
      ),
    );
    await ok(
      await call("POST", "/api/support/messages", vic.cookie, {
        body: "Are you there?",
        surface: "site",
        conversationId,
      }),
    );
    // A stream that reconnects catches up on the message, never on typing.
    const caughtUp = await listen(
      vic.cookie,
      [`support:${conversationId}`],
      beforeTeamTyping,
    );
    await caughtUp.until((event) => event.event === "ready", "ready");
    assert.ok(
      caughtUp.heard.some((event) => event.event === "support.changed"),
    );
    assert.ok(
      !caughtUp.heard.some((event) => event.event === "support.typing"),
    );
    await caughtUp.close();
    const heardBeforeRead = visitorStream.heard.length;
    await ok(
      await call(
        "POST",
        `/api/admin/support/conversations/${conversationId}/read`,
        admin.cookie,
      ),
      204,
    );
    await visitorStream.until(
      (event) =>
        visitorStream.heard.indexOf(event) >= heardBeforeRead &&
        event.event === "support.changed",
      "seen",
    );
    const seen = (await ok(await call("GET", "/api/support/me", vic.cookie)))
      .thread;
    const lastMine = seen.messages.findLast(
      (message: Json) => message.kind === "customer",
    );
    assert.equal(seen.id, conversationId);
    assert.ok(seen.teamReadAt >= lastMine.createdAt);

    /* Part B1: the app's Support page ------------------------------------- */

    const before = await ok(
      await call("GET", "/api/support/conversations", ana.cookie),
    );
    assert.ok(before.conversations.length >= 1);
    const older = before.conversations[0];
    assert.ok(older.preview);
    assert.notEqual(older.status, "resolved");
    // Part C: one open at a time. A new one waits until it's resolved.
    const waits = await call("POST", "/api/support/messages", ana.cookie, {
      body: `A new question ${suffix}`,
      surface: "app",
      fresh: true,
    });
    assert.equal(waits.status, 409);
    assert.equal((await waits.json()).error.message, supportOneOpenMessage);
    const resolveFor = (id: string, status = "resolved") =>
      call("PATCH", `/api/admin/support/conversations/${id}`, admin.cookie, {
        status,
      }).then((response) => ok(response));
    await resolveFor(older.id);
    // Resolved, the bubble still shows it, with its history.
    const stillShown = await ok(
      await call("GET", "/api/support/me", ana.cookie),
    );
    assert.equal(stillShown.thread.id, older.id);
    assert.equal(stillShown.thread.status, "resolved");
    const newer = await ok(
      await call("POST", "/api/support/messages", ana.cookie, {
        body: `A new question ${suffix}`,
        surface: "app",
        fresh: true,
      }),
    );
    assert.notEqual(newer.thread.id, older.id);
    const after = await ok(
      await call("GET", "/api/support/conversations", ana.cookie),
    );
    assert.equal(after.conversations.length, before.conversations.length + 1);
    assert.equal(after.conversations[0].subject, `A new question ${suffix}`);
    // Reopening the older one waits too, while the new one is open.
    assert.equal(
      (
        await call("POST", "/api/support/messages", ana.cookie, {
          body: "Back to this one",
          surface: "app",
          conversationId: older.id,
        })
      ).status,
      409,
    );
    await resolveFor(newer.thread.id);
    // Into the older one by name: it reopens and comes back to the top.
    await ok(
      await call("POST", "/api/support/messages", ana.cookie, {
        body: "Back to this one",
        surface: "app",
        conversationId: older.id,
      }),
    );
    // An account hears all of its conversations on its own topic: a
    // teammate typing, and the reply.
    const anaOwn = await listen(ana.cookie, []);
    await ok(
      await call(
        "POST",
        `/api/admin/support/conversations/${older.id}/typing`,
        admin.cookie,
      ),
      204,
    );
    await anaOwn.until(
      (event) =>
        event.event === "support.typing" &&
        event.data.topic === `user:${ana.id}` &&
        event.data.data.conversationId === older.id,
      "a teammate typing, on her own topic",
    );
    await ok(
      await call(
        "POST",
        `/api/admin/support/conversations/${older.id}/messages`,
        admin.cookie,
        { body: "On it.", kind: "team" },
      ),
    );
    await anaOwn.until(
      changed(older.id, `user:${ana.id}`),
      "the reply, on her own topic",
    );
    await anaOwn.close();
    const reordered = await ok(
      await call("GET", "/api/support/conversations", ana.cookie),
    );
    assert.equal(reordered.conversations[0].id, older.id);
    assert.equal(reordered.conversations[0].status, "waiting");
    assert.equal(reordered.conversations[0].preview, "On it.");
    const thread = await ok(
      await call("GET", `/api/support/conversations/${older.id}`, ana.cookie),
    );
    assert.equal(thread.messages.at(-2).body, "Back to this one");
    await ok(
      await call("POST", "/api/support/read", ana.cookie, {
        conversationId: older.id,
      }),
      204,
    );
    // The team can reopen any: the bubble shows the open one, even when a
    // resolved one has newer messages.
    await resolveFor(older.id);
    await resolveFor(newer.thread.id, "open");
    const reopenedByTeam = await ok(
      await call("GET", "/api/support/me", ana.cookie),
    );
    assert.equal(reopenedByTeam.thread.id, newer.thread.id);
    // Their list has the open one first too.
    const listed = await ok(
      await call("GET", "/api/support/conversations", ana.cookie),
    );
    assert.equal(listed.conversations[0].id, newer.thread.id);
    // Two new ones sent at once: one starts, the other waits for it.
    await resolveFor(newer.thread.id);
    const atOnce = await Promise.all(
      ["First", "Second"].map((which) =>
        call("POST", "/api/support/messages", ana.cookie, {
          body: `${which} at once ${suffix}`,
          surface: "app",
          fresh: true,
        }),
      ),
    );
    assert.deepEqual(
      atOnce.map((response) => response.status).sort(),
      [200, 409],
    );
    // Not theirs, or both at once.
    assert.equal(
      (await call("GET", `/api/support/conversations/${older.id}`, vic.cookie))
        .status,
      404,
    );
    assert.equal(
      (
        await call("POST", "/api/support/messages", vic.cookie, {
          body: "Sneaky",
          surface: "site",
          conversationId: older.id,
        })
      ).status,
      404,
    );
    assert.equal(
      (
        await call("POST", "/api/support/messages", ana.cookie, {
          body: "Both",
          surface: "app",
          fresh: true,
          conversationId: older.id,
        })
      ).status,
      400,
    );
  } finally {
    await support
      .saveSettings(settingsBefore, users[0] as string)
      .catch(() => {});
    await Promise.all(streams.map((stream) => stream.close()));
    await realtime.close();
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
