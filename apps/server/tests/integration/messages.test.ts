import assert from "node:assert/strict";
import test from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { nobodyText, realtimeReplayMinutes } from "@repo/contracts";
import { and, createDatabase, eq, inArray, schema, sql } from "@repo/db";
import { generateVAPIDKeys } from "web-push";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import type { Session } from "../../src/lib/context.js";
import { hiddenInDemo } from "../../src/lib/demo-privacy.js";
import {
  impersonatingText,
  messageTools,
} from "../../src/modules/agent-tools/message-tools.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { createCommunityMail } from "../../src/modules/community/mail.js";
import {
  createCommunityPush,
  type PushSender,
  pushKeysFrom,
} from "../../src/modules/community/push.js";
import { createCommunity } from "../../src/modules/community/service.js";
import { fakeTransport } from "../../src/modules/email/transport.js";
import { createMessages } from "../../src/modules/messages/service.js";
import {
  createRealtime,
  realtimeLimits,
} from "../../src/modules/realtime/hub.js";
import { CookieJar } from "../fixtures/passkey.js";
import { testIp } from "./client-ip.js";

/*
 * Direct messages and the real-time channel (PRD 118, part A), against a
 * database. Members of the community message each other; the inbox lists
 * conversations newest first with what's unread; "who can message me" and
 * blocks decide who can write, and a blocked person is told nothing (what
 * they send is withheld). A reported message goes to admins with the
 * messages around it. A read-only account sees counts, never text. The
 * stream sends each person their own events, and catches a reconnecting
 * one up from Last-Event-ID. Push and the batched email get fakes.
 */

// biome-ignore lint/suspicious/noExplicitAny: a test's loose read of JSON
type Json = Record<string, any>;
type Heard = { id?: string; retry?: number; event: string; data: Json };

test("direct messages, the inbox and the real-time channel", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const vapid = generateVAPIDKeys();
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    VAPID_PUBLIC_KEY: vapid.publicKey,
    VAPID_PRIVATE_KEY: vapid.privateKey,
    VAPID_SUBJECT: "mailto:owner@example.com",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const analytics = { capture() {}, identify() {}, async shutdown() {} };
  const auth = createAuth(db, env, analytics);
  const realtime = createRealtime(db, { url: env.DATABASE_URL });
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
  );
  const community = createCommunity(db);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const users: string[] = [];
  const spaceIds: string[] = [];
  const conversations: string[] = [];
  const streams: { close: () => Promise<void> }[] = [];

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
    };
  }
  async function start(from: { cookie: string }, to: { id: string }) {
    const { id } = await ok(
      await call("POST", "/api/community/messages", from.cookie, {
        userId: to.id,
      }),
    );
    if (!conversations.includes(id)) conversations.push(id);
    return id as string;
  }
  const send = async (from: { cookie: string }, id: string, body: string) =>
    ok(
      await call("POST", `/api/community/messages/${id}`, from.cookie, {
        body,
      }),
    );
  const inbox = async (who: { cookie: string }) =>
    ok(await call("GET", "/api/community/messages", who.cookie));
  const open = async (who: { cookie: string }, id: string, query = "") =>
    ok(await call("GET", `/api/community/messages/${id}${query}`, who.cookie));
  const counts = async (who: { cookie: string }) =>
    ok(await call("GET", "/api/community/notifications/count", who.cookie));

  /** A member's stream: what it has heard so far, and a wait for more. */
  async function listen(
    who: { cookie: string },
    { lastEventId }: { lastEventId?: string } = {},
  ) {
    const response = await app.request("/api/realtime", {
      headers: {
        cookie: who.cookie,
        [CLIENT_IP_HEADER]: testIp(),
        ...(lastEventId ? { "last-event-id": lastEventId } : {}),
      },
    });
    // Its body never ends: read only a refusal's.
    if (response.status !== 200)
      assert.fail(`${response.status}: ${await response.text()}`);
    assert.match(response.headers.get("content-type") ?? "", /event-stream/);
    assert.equal(
      response.headers.get("cache-control"),
      "no-cache, no-transform",
    );
    const body = response.body;
    assert.ok(body);
    const reader = body.getReader();
    const decoder = new TextDecoder();
    const heard: Heard[] = [];
    let ended = false;
    let wake = () => {};
    const reading = (async () => {
      let buffer = "";
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          for (
            let cut = buffer.indexOf("\n\n");
            cut >= 0;
            cut = buffer.indexOf("\n\n")
          ) {
            const block = buffer.slice(0, cut);
            buffer = buffer.slice(cut + 2);
            const event: Partial<Heard> = { event: "message" };
            for (const line of block.split("\n")) {
              if (!line || line.startsWith(":")) continue;
              const at = line.indexOf(":");
              const field = line.slice(0, at);
              const value = line.slice(at + 1).replace(/^ /, "");
              if (field === "data") event.data = JSON.parse(value);
              else if (field === "event") event.event = value;
              else if (field === "id") event.id = value;
              else if (field === "retry") event.retry = Number(value);
            }
            if (event.data) heard.push(event as Heard);
            wake();
          }
        }
      } catch {
        // Cancelled.
      } finally {
        ended = true;
        wake();
      }
    })();
    async function until(
      match: (event: Heard) => boolean,
      what: string,
      ms = 5000,
    ) {
      const deadline = Date.now() + ms;
      for (;;) {
        const found = heard.find(match);
        if (found) return found;
        if (ended) assert.fail(`the stream ended before ${what}`);
        if (Date.now() > deadline) assert.fail(`never heard ${what}`);
        await new Promise<void>((resolve) => {
          wake = resolve;
          setTimeout(resolve, 50);
        });
      }
    }
    const stream = {
      heard,
      until,
      ended: () => ended,
      async close() {
        await reader.cancel().catch(() => {});
        await reading;
      },
    };
    streams.push(stream);
    const ready = await until((event) => event.event === "ready", "ready");
    // Tabs a restart drops come back spread over a few seconds.
    assert.ok(
      ready.retry && ready.retry >= 1_000 && ready.retry < 10_000,
      `reconnects after ${ready.retry}ms`,
    );
    return stream;
  }
  const created = (body: string) => (event: Heard) =>
    event.event === "message.created" && event.data.data.message.body === body;

  try {
    const admin = await signup("admin");
    const ana = await signup("ana");
    const bo = await signup("bo");
    const cy = await signup("cy");
    const dee = await signup("dee");
    const viewer = await signup("viewer");
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, admin.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, admin.id));
    await db
      .update(schema.user)
      .set({ role: "viewer" })
      .where(eq(schema.user.id, viewer.id));

    /* Who's in --------------------------------------------------------------- */

    assert.equal(
      await refused(await call("GET", "/api/community/messages"), 401),
      "Sign in to continue",
    );
    assert.equal((await call("GET", "/api/realtime")).status, 401);
    const space = await ok(
      await call("POST", "/api/admin/community/spaces", admin.cookie, {
        name: `Lounge ${suffix}`,
        slug: `lounge-${suffix}`,
        type: "discussion",
        access: { signedIn: true },
      }),
      201,
    );
    spaceIds.push(space.id);

    assert.deepEqual(await inbox(ana), {
      conversations: [],
      unread: 0,
      readOnly: false,
    });
    assert.equal(
      await refused(
        await call("POST", "/api/community/messages", ana.cookie, {
          userId: ana.id,
        }),
        400,
      ),
      "You can't message yourself",
    );
    assert.equal(
      await refused(
        await call("POST", "/api/community/messages", ana.cookie, {
          userId: `nobody-${suffix}`,
        }),
        404,
      ),
      "There's no one to message there",
    );
    // A read-only account can't be messaged, and can't write.
    assert.equal(
      await refused(
        await call("POST", "/api/community/messages", ana.cookie, {
          userId: viewer.id,
        }),
        404,
      ),
      "There's no one to message there",
    );
    assert.equal(
      (
        await call("POST", "/api/community/messages", viewer.cookie, {
          userId: ana.id,
        })
      ).status,
      403,
    );

    /* A conversation, live --------------------------------------------------- */

    const anaHears = await listen(ana);
    const boHears = await listen(bo);
    const anaBo = await start(ana, bo);
    assert.equal(await start(ana, bo), anaBo, "one conversation per pair");
    assert.equal(await start(bo, ana), anaBo, "whoever starts it");
    // Nothing in it yet: not in either inbox.
    assert.deepEqual((await inbox(bo)).conversations, []);

    const hello = await send(ana, anaBo, "  Hello Bo  ");
    assert.equal(hello.body, "Hello Bo");
    assert.equal(hello.senderId, ana.id);
    await boHears.until(created("Hello Bo"), "Ana's message, live");
    await anaHears.until(created("Hello Bo"), "her own message, live");

    let boInbox = await inbox(bo);
    assert.equal(boInbox.unread, 1);
    assert.equal(boInbox.conversations.length, 1);
    assert.equal(boInbox.conversations[0].id, anaBo);
    assert.equal(boInbox.conversations[0].other.id, ana.id);
    assert.equal(boInbox.conversations[0].other.name, ana.name);
    assert.equal(boInbox.conversations[0].last.body, "Hello Bo");
    assert.equal(boInbox.conversations[0].unread, 1);
    assert.equal((await inbox(ana)).unread, 0, "her own message is read");
    assert.equal((await counts(bo)).messages, 1, "the bell counts it");

    const boOpens = await open(bo, anaBo);
    assert.equal(boOpens.canSend, true);
    assert.equal(boOpens.cannotSend, null);
    assert.equal(boOpens.blocked, false);
    assert.deepEqual(
      boOpens.messages.map((message: Json) => message.body),
      ["Hello Bo"],
    );
    // Opening doesn't mark it read; reading does, and says so live.
    assert.equal((await inbox(bo)).unread, 1);
    await ok(
      await call("POST", `/api/community/messages/${anaBo}/read`, bo.cookie),
    );
    await boHears.until(
      (event) =>
        event.event === "conversation.read" &&
        event.data.data.conversationId === anaBo,
      "his read",
    );
    assert.equal((await inbox(bo)).unread, 0);
    assert.equal((await counts(bo)).messages, 0);

    // Nobody else reads or writes in it.
    assert.equal(
      (await call("GET", `/api/community/messages/${anaBo}`, cy.cookie)).status,
      404,
    );
    assert.equal(
      (
        await call("POST", `/api/community/messages/${anaBo}`, cy.cookie, {
          body: "Me too",
        })
      ).status,
      404,
    );
    assert.equal(
      (await call("GET", `/api/community/messages/${anaBo}`, admin.cookie))
        .status,
      404,
      "admins don't read members' messages",
    );
    assert.equal(
      (
        await call("POST", `/api/community/messages/${anaBo}`, ana.cookie, {
          body: " ",
        })
      ).status,
      400,
    );

    // Newest first.
    const anaCy = await start(ana, cy);
    await send(ana, anaCy, "Hi Cy");
    assert.deepEqual(
      (await inbox(ana)).conversations.map((each: Json) => each.id),
      [anaCy, anaBo],
    );
    await send(bo, anaBo, "Hi Ana");
    const anaInbox = await inbox(ana);
    assert.deepEqual(
      anaInbox.conversations.map((each: Json) => each.id),
      [anaBo, anaCy],
    );
    assert.equal(anaInbox.unread, 1);

    /* Pages ------------------------------------------------------------------ */

    const older = Array.from({ length: 55 }, (_, index) => ({
      id: crypto.randomUUID(),
      conversationId: anaCy,
      senderId: index % 2 ? cy.id : ana.id,
      body: `Old ${index}`,
      createdAt: new Date(Date.now() - (60 - index) * 60_000),
    }));
    await db.insert(schema.directMessages).values(older);
    const latest = await open(ana, anaCy);
    assert.equal(latest.messages.length, 50);
    assert.equal(latest.more, true);
    assert.equal(latest.messages.at(-1).body, "Hi Cy");
    const before = await open(ana, anaCy, `?before=${latest.messages[0].id}`);
    assert.equal(before.more, false);
    assert.deepEqual(
      before.messages.map((message: Json) => message.body),
      ["Old 0", "Old 1", "Old 2", "Old 3", "Old 4", "Old 5"],
    );

    /* Who can message me ----------------------------------------------------- */

    assert.deepEqual(
      await ok(
        await call("GET", "/api/community/messages/settings", dee.cookie),
      ),
      { whoCanMessage: "everyone", blocked: [], readOnly: false },
    );
    await ok(
      await call("PUT", "/api/community/messages/settings", dee.cookie, {
        whoCanMessage: "nobody",
      }),
    );
    assert.equal(
      await refused(
        await call("POST", "/api/community/messages", ana.cookie, {
          userId: dee.id,
        }),
        403,
      ),
      `${dee.name} isn't taking messages.`,
    );
    await ok(
      await call("PUT", "/api/community/messages/settings", dee.cookie, {
        whoCanMessage: "messaged",
      }),
    );
    assert.equal(
      await refused(
        await call("POST", "/api/community/messages", ana.cookie, {
          userId: dee.id,
        }),
        403,
      ),
      `${dee.name} only takes messages from people they've messaged.`,
    );
    // Once Dee writes to Ana, Ana can write back.
    const anaDee = await start(dee, ana);
    await send(dee, anaDee, "Hi Ana, it's Dee");
    assert.equal(await start(ana, dee), anaDee);
    await send(ana, anaDee, "Hi Dee");
    // Nobody: a conversation that's there stays to read, not to write.
    await ok(
      await call("PUT", "/api/community/messages/settings", dee.cookie, {
        whoCanMessage: "nobody",
      }),
    );
    const anaSeesDee = await open(ana, anaDee);
    assert.equal(anaSeesDee.canSend, false);
    assert.equal(anaSeesDee.cannotSend, `${dee.name} isn't taking messages.`);
    assert.equal(anaSeesDee.messages.length, 2);
    assert.equal(
      (
        await call("POST", `/api/community/messages/${anaDee}`, ana.cookie, {
          body: "Still there?",
        })
      ).status,
      403,
    );
    // Nobody works both ways: Dee can't write to Ana either, nor start with Cy.
    const deeSeesAna = await open(dee, anaDee);
    assert.equal(deeSeesAna.canSend, false);
    assert.equal(deeSeesAna.cannotSend, nobodyText);
    await refused(
      await call("POST", `/api/community/messages/${anaDee}`, dee.cookie, {
        body: "Only me talking",
      }),
      403,
    );
    assert.equal(
      await refused(
        await call("POST", "/api/community/messages", dee.cookie, {
          userId: cy.id,
        }),
        403,
      ),
      nobodyText,
    );
    await ok(
      await call("PUT", "/api/community/messages/settings", dee.cookie, {
        whoCanMessage: "everyone",
      }),
    );
    assert.equal((await open(dee, anaDee)).canSend, true);

    /* Blocks ----------------------------------------------------------------- */

    await ok(
      await call("POST", "/api/community/messages/blocks", bo.cookie, {
        userId: ana.id,
      }),
    );
    const boSettings = await ok(
      await call("GET", "/api/community/messages/settings", bo.cookie),
    );
    assert.deepEqual(
      boSettings.blocked.map((person: Json) => person.id),
      [ana.id],
    );
    // Ana is told nothing: she still writes, and sees what she wrote.
    const anaSide = await open(ana, anaBo);
    assert.equal(anaSide.canSend, true);
    const boBefore = (await inbox(bo)).conversations[0];
    await send(ana, anaBo, "Are you there?");
    await anaHears.until(created("Are you there?"), "her withheld message");
    assert.equal(
      (await open(ana, anaBo)).messages.at(-1).body,
      "Are you there?",
    );
    // Bo doesn't see it, hear it, count it or have his inbox move.
    await ok(
      await call("POST", `/api/community/messages/${anaBo}/read`, bo.cookie),
    );
    await boHears.until(
      (event) =>
        event.event === "conversation.read" &&
        event.data.data.conversationId === anaBo &&
        Number(event.id) >
          Number(boHears.heard.find(created("Hi Ana"))?.id ?? 0),
      "his second read",
    );
    assert.equal(boHears.heard.some(created("Are you there?")), false);
    const boSide = await open(bo, anaBo);
    assert.equal(
      boSide.messages.some(
        (message: Json) => message.body === "Are you there?",
      ),
      false,
    );
    assert.equal(boSide.canSend, false);
    assert.equal(boSide.blocked, true);
    assert.equal(
      boSide.cannotSend,
      `You blocked ${ana.name}. Unblock them to send a message.`,
    );
    boInbox = await inbox(bo);
    assert.equal(boInbox.unread, 0);
    assert.equal(
      boInbox.conversations[0].lastMessageAt,
      boBefore.lastMessageAt,
    );
    assert.equal(boInbox.conversations[0].last.body, "Hi Ana");
    // Unblocking doesn't bring back what was withheld.
    await ok(
      await call(
        "DELETE",
        `/api/community/messages/blocks/${ana.id}`,
        bo.cookie,
      ),
    );
    const unblocked = await open(bo, anaBo);
    assert.equal(unblocked.canSend, true);
    assert.equal(
      unblocked.messages.some(
        (message: Json) => message.body === "Are you there?",
      ),
      false,
    );

    /* Muted everywhere ------------------------------------------------------- */

    await ok(
      await call("POST", "/api/community/mutes", admin.cookie, {
        userId: cy.id,
        spaceId: null,
        days: 1,
      }),
      201,
    );
    const muted = await refused(
      await call("POST", `/api/community/messages/${anaCy}`, cy.cookie, {
        body: "Hello?",
      }),
      403,
    );
    assert.match(muted, /muted you in this community/);
    assert.equal((await open(cy, anaCy)).canSend, false);

    /* Reports ---------------------------------------------------------------- */

    const rude = await send(ana, anaBo, "Something rude");
    await send(bo, anaBo, "Please don't");
    // Only the other's messages, once each while open.
    assert.equal(
      (
        await call(
          "POST",
          `/api/community/messages/${anaBo}/messages/${rude.id}/report`,
          ana.cookie,
          { reason: "harassment" },
        )
      ).status,
      404,
    );
    for (const already of [false, true])
      assert.deepEqual(
        await ok(
          await call(
            "POST",
            `/api/community/messages/${anaBo}/messages/${rude.id}/report`,
            bo.cookie,
            { reason: "harassment", note: "Not OK" },
          ),
        ),
        { already },
      );
    assert.equal(
      (await call("GET", "/api/community/messages/reports", ana.cookie)).status,
      403,
    );
    let reports = await ok(
      await call("GET", "/api/community/messages/reports", admin.cookie),
    );
    let ours = reports.filter((report: Json) => report.messageId === rude.id);
    assert.equal(ours.length, 1);
    assert.equal(ours[0].sender.id, ana.id);
    assert.equal(ours[0].reporter.id, bo.id);
    assert.equal(ours[0].note, "Not OK");
    // The few around it, as Bo saw them: not the message withheld from him.
    assert.deepEqual(
      ours[0].excerpt.map((each: Json) => [each.body, each.reported]),
      [
        ["Hello Bo", false],
        ["Hi Ana", false],
        ["Something rude", true],
        ["Please don't", false],
      ],
    );
    assert.equal(ours[0].excerpt[1].name, bo.name);
    const overview = await ok(
      await call("GET", "/api/community", admin.cookie),
    );
    assert.ok(overview.queue >= 1, "the moderation queue counts it");
    // Dismissed, then reported again and taken down.
    await ok(
      await call(
        "POST",
        `/api/community/messages/reports/${ours[0].id}`,
        admin.cookie,
        {
          action: "dismiss",
        },
      ),
    );
    reports = await ok(
      await call("GET", "/api/community/messages/reports", admin.cookie),
    );
    assert.equal(
      reports.some((report: Json) => report.messageId === rude.id),
      false,
    );
    await ok(
      await call(
        "POST",
        `/api/community/messages/${anaBo}/messages/${rude.id}/report`,
        bo.cookie,
        { reason: "harassment" },
      ),
    );
    reports = await ok(
      await call("GET", "/api/community/messages/reports", admin.cookie),
    );
    ours = reports.filter((report: Json) => report.messageId === rude.id);
    await ok(
      await call(
        "POST",
        `/api/community/messages/reports/${ours[0].id}`,
        admin.cookie,
        {
          action: "remove",
        },
      ),
    );
    await boHears.until(
      (event) =>
        event.event === "message.removed" &&
        event.data.data.messageId === rude.id,
      "the removal, live",
    );
    const taken = (await open(bo, anaBo)).messages.find(
      (message: Json) => message.id === rude.id,
    );
    assert.deepEqual([taken.body, taken.removed], ["", true]);
    const [stored] = await db
      .select()
      .from(schema.directMessages)
      .where(eq(schema.directMessages.id, rude.id));
    assert.equal(stored?.body, "", "its text is gone");
    const replays = await db
      .select({ data: schema.realtimeEvents.data })
      .from(schema.realtimeEvents)
      .where(
        and(
          eq(schema.realtimeEvents.type, "message.created"),
          sql`${schema.realtimeEvents.data} -> 'message' ->> 'id' = ${rude.id}`,
        ),
      );
    assert.deepEqual(
      replays.map(({ data }) => {
        const { body, removed } = (data as Json).message;
        return [body, removed];
      }),
      [["", true]],
      "nor does a reconnecting tab hear it",
    );
    assert.equal(
      (
        await call(
          "POST",
          `/api/community/messages/reports/${ours[0].id}`,
          admin.cookie,
          { action: "remove" },
        )
      ).status,
      404,
    );

    // Each takes down their own messages, nobody else's.
    const oops = await send(bo, anaBo, "Oops, wrong chat");
    assert.equal(
      (
        await call(
          "DELETE",
          `/api/community/messages/${anaBo}/messages/${oops.id}`,
          ana.cookie,
        )
      ).status,
      404,
    );
    await ok(
      await call(
        "DELETE",
        `/api/community/messages/${anaBo}/messages/${oops.id}`,
        bo.cookie,
      ),
    );
    await anaHears.until(
      (event) =>
        event.event === "message.removed" &&
        event.data.data.messageId === oops.id,
      "Bo's removal",
    );

    /* Read-only -------------------------------------------------------------- */

    // The demo's conversation, made by hand: nobody can message it.
    const demoId = crypto.randomUUID();
    conversations.push(demoId);
    await db.insert(schema.directConversations).values({
      id: demoId,
      pairKey: [ana.id, viewer.id].sort().join(":"),
    });
    await db.insert(schema.directParticipants).values([
      {
        conversationId: demoId,
        userId: viewer.id,
        otherId: ana.id,
        lastMessageAt: new Date(),
      },
      { conversationId: demoId, userId: ana.id, otherId: viewer.id },
    ]);
    await db.insert(schema.directMessages).values({
      id: crypto.randomUUID(),
      conversationId: demoId,
      senderId: ana.id,
      body: "A secret",
    });
    const viewerInbox = await inbox(viewer);
    assert.equal(viewerInbox.readOnly, true);
    assert.equal(viewerInbox.unread, 1, "counts stay");
    assert.equal(viewerInbox.conversations[0].last.body, hiddenInDemo);
    const viewerOpens = await open(viewer, demoId);
    assert.equal(viewerOpens.messages[0].body, hiddenInDemo);
    assert.equal(viewerOpens.canSend, false);
    assert.equal(viewerOpens.cannotSend, "The demo can't send messages.");
    const viewerHears = await listen(viewer);
    await realtime.publish([`user:${viewer.id}`], "message.created", {
      conversationId: demoId,
      message: {
        id: crypto.randomUUID(),
        conversationId: demoId,
        senderId: ana.id,
        body: "Another secret",
        removed: false,
        createdAt: new Date().toISOString(),
      },
    });
    const masked = await viewerHears.until(
      (event) => event.event === "message.created",
      "the masked message",
    );
    assert.equal(masked.data.data.message.body, hiddenInDemo);

    /* The stream ------------------------------------------------------------- */

    // Only its own person's topics, whatever it asks for.
    const asking = await app.request(
      `/api/realtime?topics=user:${bo.id},space:nope`,
      { headers: { cookie: ana.cookie, [CLIENT_IP_HEADER]: testIp() } },
    );
    const askingReader = asking.body?.getReader();
    const first = new TextDecoder().decode((await askingReader?.read())?.value);
    assert.match(first, /event: ready/);
    assert.ok(first.includes(`"topics":["user:${ana.id}"]`), first);
    await askingReader?.cancel();

    // A reconnect with Last-Event-ID hears what it missed, then `ready`.
    const lastSeen = anaHears.heard.at(-1)?.id;
    assert.ok(lastSeen);
    await anaHears.close();
    await send(bo, anaBo, "While you were away");
    const back = await listen(ana, { lastEventId: lastSeen });
    const missed = back.heard.findIndex(created("While you were away"));
    const ready = back.heard.findIndex((event) => event.event === "ready");
    assert.ok(missed >= 0 && missed < ready, "missed events come before ready");
    assert.equal(
      back.heard.some((event) => event.event === "reset"),
      false,
    );
    // Too long ago: `reset`, and the app refetches.
    const [old] = await db
      .insert(schema.realtimeEvents)
      .values({
        topics: [`user:${ana.id}`],
        type: "conversation.read",
        data: { conversationId: anaBo },
        createdAt: new Date(Date.now() - (realtimeReplayMinutes + 1) * 60_000),
      })
      .returning({ id: schema.realtimeEvents.id });
    assert.ok(old);
    await realtime.publish([`user:${ana.id}`], "conversation.read", {
      conversationId: anaBo,
    });
    const stale = await listen(ana, { lastEventId: String(old.id) });
    assert.ok(stale.heard.some((event) => event.event === "reset"));
    // The hub closes every stream when the server shuts down (below).

    // Tabs opened at the same moment can't all get past the limit, even
    // while each waits on a topic check (part B's read the database; this
    // one waits, then says no, as having none did).
    realtime.authorise("space", async () => {
      await wait(20);
      return false;
    });
    const eve = await signup("eve");
    const tabs = await Promise.all(
      Array.from({ length: realtimeLimits.perPerson + 3 }, () =>
        app.request("/api/realtime?topics=space:somewhere", {
          headers: { cookie: eve.cookie, [CLIENT_IP_HEADER]: testIp() },
        }),
      ),
    );
    assert.deepEqual(tabs.map((tab) => tab.status).sort(), [
      ...Array(realtimeLimits.perPerson).fill(200),
      ...Array(3).fill(429),
    ]);
    await Promise.all(tabs.map((tab) => tab.body?.cancel()));

    /* Push and the batched email -------------------------------------------- */

    // Cy has read Ana's old messages: only Bo's are waiting.
    await ok(
      await call("POST", `/api/community/messages/${anaCy}/read`, cy.cookie),
    );
    const pushed: Json[] = [];
    const sender: PushSender = async (target, payload) => {
      if (target.endpoint.includes(suffix)) pushed.push(JSON.parse(payload));
      return { ok: true };
    };
    await db.insert(schema.communityPushSubscriptions).values({
      id: crypto.randomUUID(),
      userId: cy.id,
      endpoint: `https://fcm.googleapis.com/fcm/send/cy-${suffix}`,
      p256dh: generateVAPIDKeys().publicKey,
      auth: "auth-secret-for-tests",
    });
    // Two waiting from Bo, one from Ana: the count, then one message.
    const boCy = await start(bo, cy);
    await send(bo, boCy, "One");
    await send(bo, boCy, "Two");
    const pushAt = (ms: number) =>
      createCommunityPush(db, {
        community,
        keys: pushKeysFrom(env),
        sender,
        now: () => new Date(Date.now() + ms),
      });
    await pushAt(0).messages();
    assert.equal(
      pushed.some((each) => each.tag === `message-${boCy}`),
      false,
      "it waits for the conversation to settle",
    );
    await pushAt(15_000).messages();
    const toCy = pushed.find((each) => each.tag === `message-${boCy}`);
    assert.ok(toCy, JSON.stringify(pushed));
    assert.equal(toCy.title, bo.name);
    assert.equal(toCy.body, "2 new messages");
    pushed.length = 0;
    await pushAt(15_000).messages();
    assert.equal(
      pushed.some((each) => each.tag === `message-${boCy}`),
      false,
      "each message is pushed once",
    );

    const transport = fakeTransport();
    const mailAt = (ms: number) =>
      createCommunityMail(db, {
        community,
        transport: () => transport,
        block: async () => null,
        origin: env.APP_ORIGIN,
        siteName: "Starter",
        secret: env.BETTER_AUTH_SECRET,
        now: () => new Date(Date.now() + ms),
      });
    const mailTo = (email: string) =>
      transport.sent().filter((message) => message.to === email);
    await mailAt(0).tick();
    assert.deepEqual(mailTo(cy.email), [], "the email waits a while");
    // Ana turns message emails off; Cy doesn't.
    await ok(
      await call("PUT", "/api/community/preferences", ana.cookie, {
        email: { messageEmails: false },
      }),
    );
    // Saving another email setting leaves it off.
    const kept = await ok(
      await call("PUT", "/api/community/preferences", ana.cookie, {
        email: { digest: "weekly" },
      }),
    );
    assert.equal(kept.email.messageEmails, false);
    await send(dee, anaDee, "Ana? (an email would go)");
    await mailAt(16 * 60_000).tick();
    const cyMail = mailTo(cy.email);
    assert.equal(cyMail.length, 1);
    assert.match(cyMail[0]?.subject ?? "", /sent you 2 messages/);
    assert.ok(cyMail[0]?.text.includes(bo.name));
    assert.equal(cyMail[0]?.text.includes("Two"), false, "never the text");
    assert.deepEqual(mailTo(ana.email), [], "Ana turned them off");
    await mailAt(16 * 60_000).tick();
    assert.equal(mailTo(cy.email).length, 1, "each message is emailed once");

    /* After a block or a ban -------------------------------------------------- */

    // Messages already delivered stop counting, and aren't pushed or emailed,
    // once Cy blocks their sender or the sender is banned; they come back
    // when that's undone.
    const deeCy = await start(dee, cy);
    await send(dee, deeCy, "Still there?");
    await send(ana, anaCy, "Three");
    const unreadIn = async (id: string) =>
      (await inbox(cy)).conversations.find((each: Json) => each.id === id)
        ?.unread;
    assert.equal(await unreadIn(deeCy), 1);
    assert.equal(await unreadIn(anaCy), 1);
    const countedBefore = (await counts(cy)).messages;
    await ok(
      await call("POST", "/api/community/messages/blocks", cy.cookie, {
        userId: dee.id,
      }),
    );
    await ok(
      await call("POST", "/api/admin/community/bans", admin.cookie, {
        userId: ana.id,
        reason: "Spam",
      }),
      201,
    );
    assert.equal(await unreadIn(deeCy), 0);
    assert.equal(await unreadIn(anaCy), 0);
    assert.equal((await counts(cy)).messages, countedBefore - 2);
    pushed.length = 0;
    await pushAt(15_000).messages();
    assert.deepEqual(
      pushed.filter((each) =>
        [`message-${deeCy}`, `message-${anaCy}`].includes(each.tag),
      ),
      [],
      "no push about them",
    );
    await mailAt(16 * 60_000).tick();
    assert.equal(mailTo(cy.email).length, 1, "no email about them");
    await ok(
      await call(
        "DELETE",
        `/api/community/messages/blocks/${dee.id}`,
        cy.cookie,
      ),
    );
    await ok(
      await call("DELETE", `/api/admin/community/bans/${ana.id}`, admin.cookie),
    );
    assert.equal(await unreadIn(deeCy), 1);
    assert.equal(await unreadIn(anaCy), 1);

    /* Agent tools ------------------------------------------------------------ */

    const tools = messageTools({
      community,
      messages: createMessages(db, { community, realtime }),
    });
    const run = (name: string, input: Json, who: Json) => {
      const tool = tools.find((each) => each.name === name);
      assert.ok(tool);
      return tool.handler(input, {
        session: {
          user: who,
          session: { impersonatedBy: null },
        } as unknown as Session,
        headers: new Headers(),
        auditAlso() {},
      } as never) as Promise<Json>;
    };
    const cyUser = { id: cy.id, name: cy.name, email: cy.email, role: "user" };
    const mine = await run("my_messages", {}, cyUser);
    assert.ok(mine.conversations.some((each: Json) => each.id === boCy));
    assert.ok(
      mine.conversations.every((each: Json) => each.href.includes(each.id)),
    );
    const read = await run(
      "read_my_conversation",
      { conversation: boCy },
      cyUser,
    );
    assert.deepEqual(
      read.messages.map((message: Json) => message.body),
      ["One", "Two"],
    );
    assert.equal(
      (await inbox(cy)).conversations.find((each: Json) => each.id === boCy)
        .unread,
      2,
      "an agent's read doesn't mark it",
    );
    await assert.rejects(
      run("read_my_conversation", { conversation: anaBo }, cyUser),
      /isn't here/,
    );

    /* Banned ------------------------------------------------------------------ */

    await ok(
      await call("POST", "/api/admin/community/bans", admin.cookie, {
        userId: bo.id,
        reason: "Spam",
      }),
      201,
    );
    // Bo can't open his messages; Ana can read hers with him, not write.
    await refused(await call("GET", "/api/community/messages", bo.cookie), 403);
    const withBanned = await open(ana, anaBo);
    assert.equal(withBanned.canSend, false);
    assert.match(withBanned.cannotSend, /isn't in the community any more/);
    await ok(
      await call("DELETE", `/api/admin/community/bans/${bo.id}`, admin.cookie),
    );
    assert.equal((await open(ana, anaBo)).canSend, true);

    /* Impersonating ----------------------------------------------------------- */

    // An admin acting as Cy reads none of Cy's messages: not the inbox, the
    // stream or an agent tool, and leaves no push subscription behind to
    // bring Cy's previews to the admin's device afterwards.
    const impersonated = await call(
      "POST",
      "/api/auth/admin/impersonate-user",
      admin.cookie,
      { userId: cy.id },
    );
    assert.equal(impersonated.status, 200, await impersonated.clone().text());
    const acting = new CookieJar(impersonated).header();
    assert.ok(acting);
    const asCy = await ok(await call("GET", "/api/auth/get-session", acting));
    assert.equal(asCy.user.id, cy.id);
    assert.equal(asCy.session.impersonatedBy, admin.id);
    const impersonating = async (response: Response) => {
      assert.equal(response.status, 403, await response.clone().text());
      return ((await response.json()) as Json).error?.code;
    };
    assert.equal(
      await impersonating(await call("GET", "/api/community/messages", acting)),
      "IMPERSONATING",
    );
    assert.equal(
      await impersonating(
        await call("GET", `/api/community/messages/${boCy}`, acting),
      ),
      "IMPERSONATING",
    );
    assert.equal(
      await impersonating(await call("GET", "/api/realtime", acting)),
      "IMPERSONATING",
    );
    const subscription = {
      endpoint: `https://push.example.com/send/${suffix}`,
      keys: {
        p256dh: "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA",
        auth: "tBHItJI5svbpez7KI4CCXg",
      },
    };
    for (const method of ["POST", "DELETE"])
      assert.equal(
        await impersonating(
          await call(
            method,
            "/api/community/push/subscriptions",
            acting,
            subscription,
          ),
        ),
        "IMPERSONATING",
      );
    for (const [name, input] of [
      ["my_messages", {}],
      ["read_my_conversation", { conversation: boCy }],
    ] as const) {
      const viaTools = await call("POST", `/api/agent/tools/${name}`, acting, {
        input,
      });
      assert.equal(viaTools.status, 403, await viaTools.clone().text());
      assert.deepEqual(
        ((await viaTools.json()) as Json).error.message,
        impersonatingText,
      );
      const viaMcp = await app.request("/api/mcp", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          "mcp-protocol-version": "2025-11-25",
          [CLIENT_IP_HEADER]: testIp(),
          cookie: acting,
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name, arguments: input },
        }),
      });
      assert.equal(viaMcp.status, 200, await viaMcp.clone().text());
      const { result } = (await viaMcp.json()) as Json;
      assert.equal(result.isError, true);
      assert.equal(result.structuredContent.error.code, "FORBIDDEN");
      assert.equal(result.structuredContent.error.message, impersonatingText);
    }
    // Cy's own session still reads them.
    const own = await call("POST", "/api/agent/tools/my_messages", cy.cookie, {
      input: {},
    });
    assert.equal(own.status, 200, await own.clone().text());
  } finally {
    await realtime.close();
    await Promise.all(streams.map((stream) => stream.close()));
    if (conversations.length)
      await db
        .delete(schema.directConversations)
        .where(inArray(schema.directConversations.id, conversations));
    if (users.length)
      await db.execute(
        sql`delete from ${schema.realtimeEvents} where topics && array[${sql.join(
          users.map((id) => sql`${`user:${id}`}`),
          sql`, `,
        )}]::text[]`,
      );
    if (spaceIds.length)
      await db
        .delete(schema.communitySpaces)
        .where(inArray(schema.communitySpaces.id, spaceIds));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
