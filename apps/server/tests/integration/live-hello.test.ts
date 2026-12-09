import assert from "node:assert/strict";
import test from "node:test";
import {
  type AdminLive,
  type LiveVisitor,
  liveHelloDefault,
} from "@repo/contracts";
import { and, createDatabase, eq, inArray, or, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { fullView } from "../../src/lib/demo-privacy.js";
import { createAnalytics } from "../../src/modules/analytics/analytics.js";
import { createEventStore } from "../../src/modules/analytics/store.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import type { TransactionalEmail } from "../../src/modules/auth/email.js";
import { createRealtime } from "../../src/modules/realtime/hub.js";
import { createSupport } from "../../src/modules/support/service.js";
import { testIp } from "./client-ip.js";

/*
 * Support from Admin → Live (PRD 141, part B), against a database: an
 * admin says hi to a visitor listed in Live; the visitor's next beat says a
 * hello waits; their bubble takes it into a conversation assigned to that
 * admin, which Live links to and which is never emailed. Admins only, and
 * only where the bubble is on their page. Into a question waiting on the
 * team it leaves that open and unread, and a reply waiting to be emailed
 * still goes. Live shows the chat a visitor already has open; the demo
 * never sees a row's real id. An admin's open admin makes the bubble say
 * "We're here".
 */

const browser =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15";

// biome-ignore lint/suspicious/noExplicitAny: a test's loose read of JSON
type Json = Record<string, any>;

test("Say hi from Admin → Live, and the team's presence in the bubble", {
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
  const store = createEventStore(db);
  const analytics = createAnalytics(env, { warn() {} } as never, store);
  const auth = createAuth(db, env, analytics);
  const app = createApp(
    db,
    auth,
    env,
    undefined,
    undefined,
    undefined,
    undefined,
    store,
  );
  // The reply emails, as the worker sends them.
  const sent: TransactionalEmail[] = [];
  const realtime = createRealtime(db, { url: env.DATABASE_URL });
  const support = createSupport(db, {
    realtime,
    sendEmail: async (message) => {
      sent.push(message);
    },
    emailReady: true,
    origin: env.APP_ORIGIN,
    teamName: async () => "Acme",
  });
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
  const path = (name: string) => `/hello-${suffix}/${name}`;
  const users: string[] = [];
  const visitors: string[] = [];
  const contacts: string[] = [];
  const settingsBefore = await support.settings();

  async function call(
    method: string,
    url: string,
    cookie?: string,
    body?: unknown,
  ) {
    return app.request(url, {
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
  async function ok(response: Response, status = 200): Promise<Json> {
    assert.equal(response.status, status, await response.clone().text());
    return status === 204 ? {} : response.json();
  }
  async function account(name: string, role?: string) {
    const response = await call("POST", "/api/auth/sign-up/email", undefined, {
      email: `${name}-${suffix}@example.com`,
      name: `${name[0]?.toUpperCase()}${name.slice(1)} ${suffix}`,
      password: "correct-horse-battery-staple",
    });
    assert.equal(response.status, 200, await response.clone().text());
    const result = await response.json();
    users.push(result.user.id);
    if (role)
      await db
        .update(schema.user)
        .set({ role })
        .where(eq(schema.user.id, result.user.id));
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    return {
      id: result.user.id as string,
      email: result.user.email as string,
      cookie,
    };
  }
  // A page view, in a visit of its own: the cookie it answers with.
  async function visit(at: string, cookie?: string) {
    const session = `hello-${suffix}-${crypto.randomUUID().slice(0, 8)}`;
    const response = await call("POST", "/api/events", cookie, {
      events: [{ name: "page_viewed", sessionId: session, path: at }],
    });
    assert.equal(response.status, 204);
    await store.flush();
    const exp = response.headers
      .get("set-cookie")
      ?.match(/exp_vid=([^;]+)/)?.[1];
    assert.ok(exp);
    visitors.push(exp);
    return {
      session,
      cookie: [cookie, `exp_vid=${exp}`].filter(Boolean).join("; "),
    };
  }
  const beat = (who: { session: string; cookie: string }, at: string) =>
    call("POST", "/api/events/beat", who.cookie, {
      sessionId: who.session,
      path: at,
    });
  async function live(cookie: string) {
    return (await ok(
      await call("GET", "/api/admin/live", cookie),
    )) as AdminLive;
  }
  const rowOf = (data: AdminLive, session: string) =>
    data.rows.find((row: LiveVisitor) => row.id === session);
  const hello = (cookie: string | undefined, visitor: string, body?: string) =>
    call("POST", "/api/admin/live/hello", cookie, {
      visitor,
      body: body ?? liveHelloDefault,
    });
  /** The visitor's support cookie a response set, kept for cleanup. */
  function supportCookie(response: Response) {
    const found = response.headers
      .getSetCookie()
      .find((line) => line.startsWith("support_vid="));
    if (!found) return null;
    const cookie = found.split(";")[0] as string;
    const id = decodeURIComponent(cookie.slice("support_vid=".length)).split(
      ".",
    )[0];
    if (id) contacts.push(id);
    return cookie;
  }

  try {
    const boss = await account("hello-admin", "admin");
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, boss.id));
    const editor = await account("hello-editor", "content-editor");
    const demo = await account("hello-viewer", "viewer");
    const member = await account("hello-member");
    await support.saveSettings(
      {
        ...settingsBefore,
        siteChat: true,
        appChat: true,
        pages: { mode: "except", paths: [path("no-chat")] },
      },
      boss.id,
    );

    // A visitor reading a page with the bubble on it.
    const visitor = await visit(path("pricing"));
    const listed = rowOf(await live(boss.cookie), visitor.session);
    assert.deepEqual(listed?.hello, {
      can: true,
      said: null,
      conversationId: null,
      openChat: null,
    });
    // Nothing waits for them yet.
    assert.equal((await beat(visitor, path("pricing"))).status, 204);

    // Admins only, and with a passkey.
    assert.equal((await hello(undefined, visitor.session)).status, 401);
    assert.equal((await hello(editor.cookie, visitor.session)).status, 403);
    assert.equal((await hello(member.cookie, visitor.session)).status, 403);
    assert.equal((await hello(demo.cookie, visitor.session)).status, 403);
    // Someone not on the site now.
    assert.equal(
      (await hello(boss.cookie, `gone-${crypto.randomUUID()}`)).status,
      404,
    );

    // Said: it waits for their tab.
    const said = await ok(await hello(boss.cookie, visitor.session), 202);
    assert.deepEqual(said, {
      can: true,
      said: "waiting",
      conversationId: null,
      openChat: null,
    });
    assert.equal((await hello(boss.cookie, visitor.session)).status, 409);
    assert.equal(
      rowOf(await live(boss.cookie), visitor.session)?.hello?.said,
      "waiting",
    );
    const [audited] = await db
      .select({ details: schema.auditLog.details })
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.action, "support.hello_said"),
          eq(schema.auditLog.actorId, boss.id),
        ),
      );
    assert.equal(audited?.details.path, path("pricing"));
    assert.doesNotMatch(JSON.stringify(audited?.details), /anything we can/i);

    // Another browser's beat says nothing; theirs says a hello waits.
    const other = await visit(path("pricing"));
    assert.equal((await beat(other, path("pricing"))).status, 204);
    const heard = await beat(visitor, path("pricing"));
    assert.equal(heard.status, 200);
    assert.deepEqual(await heard.json(), { hello: true });

    // Their bubble takes it: a conversation, a support cookie, the hello.
    const taken = await call("POST", "/api/support/hello", visitor.cookie);
    const answer = await ok(taken);
    assert.equal(taken.headers.get("cache-control"), "private, no-store");
    assert.equal(answer.hello, true);
    const cookie = supportCookie(taken);
    assert.ok(cookie, "a visitor's first gets their support cookie");
    const thread = answer.me.thread;
    assert.ok(thread);
    assert.equal(thread.unread, 1);
    const last = thread.messages.at(-1);
    assert.equal(last.kind, "team");
    assert.equal(last.body, liveHelloDefault);
    assert.equal(last.author?.name, `Hello-admin ${suffix}`.split(" ")[0]);
    // Kept as a hello, so Reports don't count it as an answer (PRD 143).
    const [stored] = await db
      .select({ hello: schema.supportMessages.hello })
      .from(schema.supportMessages)
      .where(eq(schema.supportMessages.id, last.id));
    assert.equal(stored?.hello, true);
    // Once: a second tab gets nothing, and the beat goes quiet.
    assert.equal(
      (await ok(await call("POST", "/api/support/hello", visitor.cookie)))
        .hello,
      false,
    );
    assert.equal((await beat(visitor, path("pricing"))).status, 204);
    // Live links to it.
    assert.deepEqual(rowOf(await live(boss.cookie), visitor.session)?.hello, {
      can: true,
      said: "opened",
      conversationId: thread.id,
      openChat: null,
    });
    // It's theirs on the next page.
    const me = await ok(
      await call(
        "GET",
        "/api/support/me",
        `${visitor.cookie}; ${cookie as string}`,
      ),
    );
    assert.equal(me.thread?.id, thread.id);
    // Waiting on them, assigned to whoever said hi, marked emailed.
    const [made] = await db
      .select()
      .from(schema.supportConversations)
      .where(eq(schema.supportConversations.id, thread.id));
    assert.equal(made?.status, "waiting");
    assert.equal(made?.assigneeId, boss.id);
    assert.equal(made?.startedPath, path("pricing"));
    assert.ok(made?.emailedAt);
    // Their next beat carries their support cookie: Live knows the chat.
    await beat(
      { session: visitor.session, cookie: `${visitor.cookie}; ${cookie}` },
      path("pricing"),
    );
    assert.equal(
      rowOf(await live(boss.cookie), visitor.session)?.hello?.openChat,
      thread.id,
    );

    // The demo sees Live with stand-ins for the rows' ids, which can be a
    // visitor's own analytics cookie: nothing to take their hello with.
    const masked = await live(demo.cookie);
    assert.ok(masked.rows.length > 0);
    for (const row of masked.rows) {
      assert.match(row.id, /^[0-9a-f]{32}$/);
      assert.ok(!visitors.includes(row.id));
    }
    assert.equal(rowOf(masked, visitor.session), undefined);

    // A question waiting on the team: Live shows it on the asker's row, and
    // a hello into it leaves it open and unread, as the inbox counts it.
    const asker = await visit(path("pricing"));
    const asked = await call("POST", "/api/support/messages", asker.cookie, {
      body: "Does Pro include SSO?",
      surface: "site",
      path: path("pricing"),
    });
    const question = (await ok(asked)).thread;
    const askerCookie = supportCookie(asked);
    assert.ok(question && askerCookie);
    const askerBrowser = {
      session: asker.session,
      cookie: `${asker.cookie}; ${askerCookie}`,
    };
    assert.equal((await beat(askerBrowser, path("pricing"))).status, 204);
    assert.equal(
      rowOf(await live(boss.cookie), asker.session)?.hello?.openChat,
      question.id,
    );
    const openBefore = (await live(boss.cookie)).openChats;
    await ok(await hello(boss.cookie, asker.session), 202);
    assert.equal((await beat(askerBrowser, path("pricing"))).status, 200);
    const greeted = await ok(
      await call("POST", "/api/support/hello", askerBrowser.cookie),
    );
    assert.equal(greeted.hello, true);
    assert.equal(greeted.me.thread.id, question.id, "into their question");
    assert.equal(greeted.me.thread.messages.at(-1).body, liveHelloDefault);
    const [stillOpen] = await db
      .select()
      .from(schema.supportConversations)
      .where(eq(schema.supportConversations.id, question.id));
    assert.equal(stillOpen?.status, "open", "still waiting on the team");
    assert.equal(stillOpen?.teamReadAt, null, "still unread by the team");
    assert.equal(stillOpen?.assigneeId, boss.id);
    assert.equal((await live(boss.cookie)).openChats, openBefore);

    // A reply waiting to be emailed still goes after a hello.
    const writer = await account("hello-writer");
    const wrote = await ok(
      await call("POST", "/api/support/messages", writer.cookie, {
        body: "Can I change my plan later?",
        surface: "app",
        path: "/dashboard",
      }),
    );
    await support.reply(
      wrote.thread.id,
      boss.id,
      { kind: "team", body: "Yes, any time.", attachments: [] },
      fullView,
    );
    const writing = await visit("/dashboard", writer.cookie);
    await ok(await hello(boss.cookie, writing.session, "Any luck?"), 202);
    const toWriter = await ok(
      await call("POST", "/api/support/hello", writer.cookie),
    );
    assert.equal(toWriter.me.thread.id, wrote.thread.id);
    const [owed] = await db
      .select({ emailedAt: schema.supportConversations.emailedAt })
      .from(schema.supportConversations)
      .where(eq(schema.supportConversations.id, wrote.thread.id));
    assert.equal(owed?.emailedAt, null, "the reply's email still owed");
    await support.emailUnread(new Date(Date.now() + 6 * 60_000));
    assert.equal(
      sent.filter((message) => message.email === writer.email).length,
      1,
      "the reply's email went",
    );

    // Someone who chatted as a visitor signs in and takes a hello first:
    // their chats are theirs before it goes in, so there's still one open.
    const before = await visit(path("pricing"));
    const visitorChat = await call(
      "POST",
      "/api/support/messages",
      before.cookie,
      {
        body: "Is there a free trial?",
        surface: "site",
        path: path("pricing"),
      },
    );
    const firstChat = (await ok(visitorChat)).thread;
    const visitorCookie = supportCookie(visitorChat);
    assert.ok(firstChat && visitorCookie);
    const joiner = await account("hello-joiner");
    const joined = await visit("/dashboard", joiner.cookie);
    await ok(await hello(boss.cookie, joined.session, "Welcome aboard!"), 202);
    const claimed = await call(
      "POST",
      "/api/support/hello",
      `${joiner.cookie}; ${visitorCookie}`,
    );
    const claimedAnswer = await ok(claimed);
    assert.equal(claimedAnswer.hello, true);
    assert.equal(claimedAnswer.me.thread.id, firstChat.id, "their open one");
    assert.ok(
      claimed.headers
        .getSetCookie()
        .some((line) => /^support_vid=;/.test(line)),
      "the visitor's cookie goes",
    );
    const [joinerContact] = await db
      .select({ id: schema.supportContacts.id })
      .from(schema.supportContacts)
      .where(eq(schema.supportContacts.userId, joiner.id));
    assert.ok(joinerContact);
    const joinerChats = await db
      .select({ id: schema.supportConversations.id })
      .from(schema.supportConversations)
      .where(eq(schema.supportConversations.contactId, joinerContact.id));
    assert.deepEqual(
      joinerChats.map((row) => row.id),
      [firstChat.id],
    );

    // Not where the bubble isn't: a page it's kept off.
    const elsewhere = await visit(path("no-chat"));
    assert.equal(
      rowOf(await live(boss.cookie), elsewhere.session)?.hello?.can,
      false,
    );
    assert.equal((await hello(boss.cookie, elsewhere.session)).status, 409);

    // A signed-in member in the app: the hello's theirs, and never emailed
    // though they have an address and haven't read it.
    const inApp = await visit("/dashboard", member.cookie);
    assert.equal(
      rowOf(await live(boss.cookie), inApp.session)?.hello?.can,
      true,
    );
    await ok(await hello(boss.cookie, inApp.session, "Need a hand?"), 202);
    const theirs = await ok(
      await call("POST", "/api/support/hello", member.cookie),
    );
    assert.equal(theirs.hello, true);
    assert.equal(theirs.me.thread.messages.at(-1).body, "Need a hand?");
    await support.emailUnread(new Date(Date.now() + 6 * 60_000));
    assert.equal(
      sent.filter((message) => message.email === member.email).length,
      0,
      "a hello is never emailed",
    );

    // One chat open at a time (PRD 140 C): another hello goes into the open
    // one, and once that's resolved, starts a new one.
    const chats = schema.supportConversations;
    const theirChats = async () => {
      const [first] = await db
        .select({ contactId: chats.contactId })
        .from(chats)
        .where(eq(chats.id, theirs.me.thread.id));
      assert.ok(first);
      return db
        .select({ id: chats.id, status: chats.status })
        .from(chats)
        .where(eq(chats.contactId, first.contactId));
    };
    await ok(await hello(boss.cookie, inApp.session, "Still there?"), 202);
    const again = await ok(
      await call("POST", "/api/support/hello", member.cookie),
    );
    assert.equal(again.me.thread.id, theirs.me.thread.id, "the open one");
    assert.equal(again.me.thread.messages.at(-1).body, "Still there?");
    assert.deepEqual(
      (await theirChats()).map((row) => row.id),
      [theirs.me.thread.id],
    );
    await db
      .update(chats)
      .set({ status: "resolved", resolvedAt: new Date() })
      .where(eq(chats.id, theirs.me.thread.id));
    await ok(await hello(boss.cookie, inApp.session, "Anything else?"), 202);
    const fresh = await ok(
      await call("POST", "/api/support/hello", member.cookie),
    );
    assert.notEqual(fresh.me.thread.id, theirs.me.thread.id, "a new one");
    const after = await theirChats();
    assert.equal(after.length, 2);
    assert.deepEqual(
      after.filter((row) => row.status !== "resolved").map((row) => row.id),
      [fresh.me.thread.id],
      "only one open",
    );

    // The team's presence: an admin's open admin says so.
    const widget = async () =>
      (await ok(await call("GET", "/api/support/me"))).widget;
    assert.equal((await widget()).here, false);
    assert.equal(
      (await call("POST", "/api/admin/support/here", editor.cookie)).status,
      403,
    );
    assert.equal(
      (await call("POST", "/api/admin/support/here", demo.cookie)).status,
      403,
    );
    assert.equal((await widget()).here, false);
    await ok(await call("POST", "/api/admin/support/here", boss.cookie), 204);
    assert.equal((await widget()).here, true);
  } finally {
    await support
      .saveSettings(settingsBefore, users[0] as string)
      .catch(() => {});
    await realtime.close();
    const owned = users.length
      ? await db
          .select({ id: schema.supportContacts.id })
          .from(schema.supportContacts)
          .where(inArray(schema.supportContacts.userId, users))
      : [];
    const contactIds = [...contacts, ...owned.map((row) => row.id)].filter(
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
    if (visitors.length)
      await db
        .delete(schema.analyticsEvents)
        .where(inArray(schema.analyticsEvents.visitorId, visitors));
    if (users.length) {
      await db
        .delete(schema.analyticsEvents)
        .where(inArray(schema.analyticsEvents.userId, users));
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    }
    await pool.end();
  }
});
