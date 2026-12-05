import assert from "node:assert/strict";
import test from "node:test";
import { communityLimits, mentionMarkdown } from "@repo/contracts";
import { createDatabase, eq, inArray, schema, sql } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { hiddenInDemo } from "../../src/lib/demo-privacy.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { createCommunity } from "../../src/modules/community/service.js";
import { createRealtime } from "../../src/modules/realtime/hub.js";
import { testIp } from "./client-ip.js";

/*
 * Chat spaces (PRD 118, part B), against a database. A chat's messages are
 * top-level posts with no title or link; each one's replies are its thread.
 * Members read the chat a page at a time, newest at the bottom, with what's
 * pinned and where they last read; the overview counts others' messages
 * since then. The space's access rule, slow mode, held first messages and
 * moderators work as they do on posts; mentions and thread replies notify,
 * but followers aren't told of each message, and messages stay out of the
 * home feed, the directory and other spaces. The stream's `space:` topic is
 * granted only for a chat the member can read, and carries ids, not words.
 * A read-only account reads the chat without its text.
 */

// biome-ignore lint/suspicious/noExplicitAny: a test's loose read of JSON
type Json = Record<string, any>;
type Heard = { id?: string; event: string; data: Json };

test("chat spaces: live messages, threads and the space's rules", {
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
  const streams: { close: () => Promise<void> }[] = [];
  const settingsBefore = await db.select().from(schema.communitySettings);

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
    };
  }
  type Who = { cookie: string };

  /** A member's stream on extra topics: what it has heard, and a wait for more. */
  async function listen(who: Who, topics: string[]) {
    const response = await app.request(
      `/api/realtime?topics=${encodeURIComponent(topics.join(","))}`,
      { headers: { cookie: who.cookie, [CLIENT_IP_HEADER]: testIp() } },
    );
    if (response.status !== 200)
      assert.fail(`${response.status}: ${await response.text()}`);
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
      async close() {
        await reader.cancel().catch(() => {});
        await reading;
      },
    };
    streams.push(stream);
    const ready = await until((event) => event.event === "ready", "ready");
    return { ...stream, topics: ready.data.data.topics as string[] };
  }

  try {
    const admin = await signup("admin");
    const ana = await signup("ana");
    const bo = await signup("bo");
    const cy = await signup("cy");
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
    await ok(
      await call("PUT", "/api/admin/community/settings", admin.cookie, {
        holdFirstPosts: false,
      }),
    );

    const spaceInput = (name: string, type: string) => ({
      name: `${name} ${suffix}`,
      slug: `${name.toLowerCase()}-${suffix}`,
      type,
      access: { signedIn: true },
    });
    const lounge = await ok(
      await call(
        "POST",
        "/api/admin/community/spaces",
        admin.cookie,
        spaceInput("Lounge", "chat"),
      ),
      201,
    );
    const board = await ok(
      await call(
        "POST",
        "/api/admin/community/spaces",
        admin.cookie,
        spaceInput("Board", "discussion"),
      ),
      201,
    );
    spaceIds.push(lounge.id, board.id);
    const loungeSlug = `lounge-${suffix}`;
    const boardSlug = `board-${suffix}`;
    const chatPath = `/api/community/spaces/${loungeSlug}/chat`;
    const say = (who: Who, body: string, extra: Json = {}) =>
      call("POST", `/api/community/spaces/${loungeSlug}/posts`, who.cookie, {
        title: "",
        body,
        link: null,
        question: false,
        ...extra,
      });
    const chatOf = async (who: Who | null, query = "") =>
      ok(await call("GET", `${chatPath}${query}`, who?.cookie));
    const overviewOf = async (who: Who) =>
      ok(await call("GET", "/api/community", who.cookie));
    const loungeCard = async (who: Who) =>
      ((await overviewOf(who)).spaces as Json[]).find(
        (space) => space.id === lounge.id,
      ) as Json;

    for (const who of [ana, bo, cy])
      await ok(await call("POST", "/api/community/visit", who.cookie));
    const card = await loungeCard(ana);
    assert.equal(card.type, "chat");
    assert.equal(card.canPost, true);
    assert.equal(card.unread, 0);

    /* The access rule ------------------------------------------------------ */

    assert.notEqual((await call("GET", chatPath)).status, 200);
    assert.equal(
      await refused(
        await call(
          "GET",
          `/api/community/spaces/${boardSlug}/chat`,
          ana.cookie,
        ),
        404,
      ),
      "This space isn't a chat",
    );

    /* Sending ---------------------------------------------------------------- */

    assert.equal(
      await refused(await say(ana, "Hi", { title: "A title" }), 400),
      "A chat message has no title or link preview: put it all in the message",
    );
    assert.equal(
      await refused(await say(ana, "Hi", { link: "https://example.com" }), 400),
      "A chat message has no title or link preview: put it all in the message",
    );
    assert.equal(
      await refused(
        await say(ana, "Hi", {
          poll: {
            question: "Which day?",
            answers: [{ label: "Tuesday" }, { label: "Thursday" }],
            multiple: false,
            closesAt: null,
            results: "voters",
            anonymous: false,
          },
        }),
        400,
      ),
      "A chat message can't have a poll",
    );
    assert.equal(
      await refused(
        await say(ana, "x".repeat(communityLimits.chatMessage + 1)),
        400,
      ),
      "A chat message can be up to 4,000 characters",
    );

    // Bo follows every message in the lounge, and listens to it.
    await ok(
      await call("PUT", "/api/community/preferences", bo.cookie, {
        spaces: [{ id: lounge.id, app: "all", email: "none" }],
      }),
    );
    const boHears = await listen(bo, [
      `space:${lounge.id}`,
      `space:${board.id}`,
    ]);
    // Only the chat: a discussion space has no topic.
    assert.deepEqual(boHears.topics.sort(), [
      `space:${lounge.id}`,
      `user:${bo.id}`,
    ]);

    const hello = await ok(
      await say(ana, `Morning ${mentionMarkdown(bo)}, coffee?`),
      201,
    );
    assert.equal(hello.held, false);
    const changed = await boHears.until(
      (event) =>
        event.event === "chat.changed" && event.data.data.threadId === hello.id,
      "the new message",
    );
    // Ids only: the words are read through the API.
    assert.deepEqual(changed.data, {
      topic: `space:${lounge.id}`,
      data: { spaceId: lounge.id, threadId: hello.id },
    });

    const read = await chatOf(bo);
    assert.equal(read.messages.length, 1);
    assert.equal(read.messages[0].id, hello.id);
    assert.equal(read.messages[0].author.id, ana.id);
    assert.equal(read.messages[0].can.reply, true);
    assert.equal(read.messages[0].can.edit, false);
    assert.equal(read.older, null);
    assert.equal(read.note, null);
    assert.equal(read.names[bo.id], bo.name);

    // The mention notifies; following doesn't announce each message.
    const notes = await ok(
      await call("GET", "/api/community/notifications", bo.cookie),
    );
    assert.deepEqual(
      (notes.notifications as Json[]).map((note) => note.kind),
      ["mention"],
    );

    // Unread for Bo, not for Ana; reading it clears it.
    assert.equal((await loungeCard(bo)).unread, 1);
    assert.equal((await loungeCard(ana)).unread, 0);
    await ok(await call("POST", `${chatPath}/read`, bo.cookie));
    assert.equal((await loungeCard(bo)).unread, 0);
    assert.ok((await chatOf(bo)).readAt);

    // Out of the home feed, the board's feed and the directory.
    const feed = await ok(await call("GET", "/api/community/feed", ana.cookie));
    assert.ok(
      !(feed.posts as Json[]).some((post) => post.id === hello.id),
      "a chat message isn't in the home feed",
    );
    const directory = await ok(
      await call("GET", "/api/community/directory", bo.cookie),
    );
    const anaCard = (directory.members as Json[]).find(
      (member) => member.id === ana.id,
    );
    assert.ok(
      !(anaCard?.posts ?? []).some((post: Json) => post.id === hello.id),
      "a chat message isn't among a member's posts",
    );

    /* Threads and reactions ------------------------------------------------- */

    const reply = await ok(
      await call(
        "POST",
        `/api/community/posts/${hello.id}/replies`,
        bo.cookie,
        { body: "Yes please", quoteId: null },
      ),
      201,
    );
    await boHears.until(
      (event) =>
        event.event === "chat.changed" &&
        event.data.data.threadId === hello.id &&
        event !== changed,
      "the reply",
    );
    const anaNotes = await ok(
      await call("GET", "/api/community/notifications", ana.cookie),
    );
    assert.deepEqual(
      (anaNotes.notifications as Json[]).map((note) => note.kind),
      ["reply"],
    );
    const withReply = (await chatOf(ana)).messages[0];
    assert.equal(withReply.replies, 1);
    assert.ok(withReply.lastReplyAt);
    const thread = await ok(
      await call("GET", `/api/community/posts/${hello.id}`, ana.cookie),
    );
    assert.equal(thread.replies[0].id, reply.id);

    const before = boHears.heard.length;
    await ok(
      await call(
        "PUT",
        `/api/community/posts/${hello.id}/reactions/like`,
        bo.cookie,
      ),
    );
    await boHears.until(
      (event) =>
        event.event === "chat.changed" &&
        boHears.heard.indexOf(event) >= before,
      "the reaction",
    );
    assert.deepEqual((await chatOf(bo)).messages[0].reactions, [
      { key: "like", count: 1, mine: true },
    ]);

    // A message stays in its chat, and a post doesn't go into one.
    const boardPost = await ok(
      await call(
        "POST",
        `/api/community/spaces/${boardSlug}/posts`,
        ana.cookie,
        {
          title: "",
          body: "A board post",
          link: null,
          question: false,
        },
      ),
      201,
    );
    assert.equal(
      await refused(
        await call(
          "POST",
          `/api/community/posts/${hello.id}/move`,
          admin.cookie,
          { spaceId: board.id },
        ),
        400,
      ),
      "A chat message stays in its chat space",
    );
    assert.equal(
      await refused(
        await call(
          "POST",
          `/api/community/posts/${boardPost.id}/move`,
          admin.cookie,
          { spaceId: lounge.id },
        ),
        400,
      ),
      "A post can't move into a chat space",
    );
    await assert.rejects(
      community.createDraft(admin.id, {
        space: loungeSlug,
        title: "",
        body: "Drafted",
        question: false,
      }),
      /A chat space has no drafts/,
    );

    // A space with posts keeps its kind.
    assert.equal(
      await refused(
        await call(
          "PATCH",
          `/api/admin/community/spaces/${lounge.id}`,
          admin.cookie,
          spaceInput("Lounge", "discussion"),
        ),
        409,
      ),
      "This chat has messages, so it stays a chat. Make a new space instead.",
    );
    assert.equal(
      await refused(
        await call(
          "PATCH",
          `/api/admin/community/spaces/${board.id}`,
          admin.cookie,
          spaceInput("Board", "chat"),
        ),
        409,
      ),
      "This space has posts, so it can't become a chat. Make a new chat space instead.",
    );

    /* Pinned, hidden, slow mode and held ------------------------------------- */

    await ok(
      await call("POST", `/api/community/posts/${hello.id}/pin`, admin.cookie),
    );
    assert.deepEqual(
      ((await chatOf(bo)).pinned as Json[]).map((each) => each.id),
      [hello.id],
    );
    await ok(
      await call("POST", `/api/community/posts/${hello.id}/hide`, admin.cookie),
    );
    assert.equal((await chatOf(bo)).messages.length, 0);
    // The moderator still sees it, marked, but not in the pinned strip.
    const asAdmin = await chatOf(admin);
    assert.equal(asAdmin.messages[0].removed.kind, "hidden");
    assert.deepEqual(asAdmin.pinned, []);
    await ok(
      await call(
        "DELETE",
        `/api/community/posts/${hello.id}/hide`,
        admin.cookie,
      ),
    );

    await ok(
      await call(
        "PATCH",
        `/api/admin/community/spaces/${lounge.id}`,
        admin.cookie,
        { ...spaceInput("Lounge", "chat"), slowModeSeconds: 30 },
      ),
    );
    // Ana wrote a moment ago.
    assert.match(await refused(await say(ana, "Again"), 429), /^Slow mode/);
    // Moderators aren't held to it.
    await ok(await say(admin, "Mods can"), 201);
    await ok(await say(admin, "Talk freely"), 201);

    await ok(
      await call("PUT", "/api/admin/community/settings", admin.cookie, {
        holdFirstPosts: true,
      }),
    );
    const first = await ok(await say(cy, "Hello, I'm new"), 201);
    assert.equal(first.held, true);
    const ids = (chat: Json) => (chat.messages as Json[]).map((m) => m.id);
    assert.ok(!ids(await chatOf(bo)).includes(first.id));
    const ownHeld = (await chatOf(cy)).messages.find(
      (m: Json) => m.id === first.id,
    );
    assert.equal(ownHeld?.removed?.kind, "held");
    await ok(
      await call(
        "POST",
        `/api/community/posts/${first.id}/approve`,
        admin.cookie,
      ),
    );
    assert.ok(ids(await chatOf(bo)).includes(first.id));

    /* The demo account ------------------------------------------------------- */

    const demo = await chatOf(viewer);
    assert.ok(demo.messages.length > 0);
    for (const message of demo.messages as Json[]) {
      assert.equal(message.body, hiddenInDemo);
      assert.notEqual(message.author.name, ana.name);
    }
    assert.equal(
      demo.note,
      "This account can read the community but not post in it.",
    );
    assert.equal(
      (await call("POST", `${chatPath}/read`, viewer.cookie)).status,
      403,
    );

    /* Paging ---------------------------------------------------------------- */

    const start = Date.now() - 24 * 60 * 60_000;
    await db.insert(schema.communityPosts).values(
      Array.from({ length: communityLimits.chatPage + 5 }, (_, n) => ({
        id: crypto.randomUUID(),
        spaceId: lounge.id,
        authorId: ana.id,
        title: "",
        body: `Old ${n}`,
        createdAt: new Date(start + n * 1_000),
        activityAt: new Date(start + n * 1_000),
      })),
    );
    const page1 = await chatOf(bo);
    assert.equal(page1.messages.length, communityLimits.chatPage);
    assert.ok(page1.older);
    // Newest at the bottom: Cy's, approved where it was sent.
    assert.equal(page1.messages.at(-1).body, "Hello, I'm new");
    const page2 = await chatOf(
      bo,
      `?before=${encodeURIComponent(page1.older)}`,
    );
    assert.equal(page2.older, null);
    assert.deepEqual(page2.pinned, []);
    assert.equal(page2.messages[0].body, "Old 0");
    const seen = new Set([...ids(page1), ...ids(page2)]);
    assert.equal(seen.size, page1.messages.length + page2.messages.length);
    assert.equal(
      await refused(
        await call("GET", `${chatPath}?before=nonsense`, bo.cookie),
        400,
      ),
      "Those messages can't be found. Reload the page.",
    );
  } finally {
    await Promise.all(streams.map((stream) => stream.close()));
    await realtime.close();
    await db.delete(schema.communitySettings);
    if (settingsBefore.length)
      await db.insert(schema.communitySettings).values(settingsBefore);
    if (spaceIds.length) {
      await db.execute(
        sql`delete from ${schema.realtimeEvents} where topics && array[${sql.join(
          spaceIds.map((id) => sql`${`space:${id}`}`),
          sql`, `,
        )}]::text[]`,
      );
      await db
        .delete(schema.communityPosts)
        .where(inArray(schema.communityPosts.spaceId, spaceIds));
      await db
        .delete(schema.communitySpaces)
        .where(inArray(schema.communitySpaces.id, spaceIds));
    }
    if (users.length) {
      await db.execute(
        sql`delete from ${schema.realtimeEvents} where topics && array[${sql.join(
          users.map((id) => sql`${`user:${id}`}`),
          sql`, `,
        )}]::text[]`,
      );
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    }
    await pool.end();
  }
});
