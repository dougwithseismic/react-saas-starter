import assert from "node:assert/strict";
import test from "node:test";
import { communityBodyProblem } from "@repo/contracts";
import { and, createDatabase, eq, inArray, schema, sql } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { hiddenInDemo } from "../../src/lib/demo-privacy.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { createCommunityEvents } from "../../src/modules/community/events.js";
import { createCommunity } from "../../src/modules/community/service.js";
import { createRealtime } from "../../src/modules/realtime/hub.js";
import { CookieJar } from "../fixtures/passkey.js";
import { testIp } from "./client-ip.js";

/*
 * An event's live room (PRD 118, part C), against a database. Whoever sees
 * an online event reads its room; from 15 minutes before the start until
 * the end, members who can write in its space chat, ask and upvote, under
 * the space's mutes, bans and slow mode. The host and moderators pin one
 * message, hide, delete and mark questions answered. The page's heartbeat
 * says who's in the room, and counts as having come. The `event:` topic
 * goes only to who can see the event, carries ids, and is dropped once
 * they can't. A read-only account reads the room without its words. Once
 * the event ends, the room becomes its chat summary, once, unless an admin
 * wrote one, and a replay made first carries it too.
 */

// biome-ignore lint/suspicious/noExplicitAny: a test's loose read of JSON
type Json = Record<string, any>;
type Heard = { id?: string; event: string; data: Json };

const minute = 60_000;
const hour = 60 * minute;

test("an event's live room: chat, questions, the host's tools and the summary", {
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
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const users: string[] = [];
  const spaceIds: string[] = [];
  const courseIds: string[] = [];
  const eventIds: string[] = [];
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
    const host = await signup("host");
    const ana = await signup("ana");
    const bo = await signup("bo");
    const cy = await signup("cy");
    const dee = await signup("dee");
    const eve = await signup("eve");
    const fay = await signup("fay");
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

    const spaceInput = (slug: string, access: Json) => ({
      name: `${slug} ${suffix}`,
      slug: `${slug}-${suffix}`,
      type: "discussion",
      access,
    });
    const space = async (slug: string, access: Json) => {
      const made = await ok(
        await call(
          "POST",
          "/api/admin/community/spaces",
          admin.cookie,
          spaceInput(slug, access),
        ),
        201,
      );
      spaceIds.push(made.id);
      return made.id as string;
    };
    const open = await space("meetups", { signedIn: true });
    const paid = await space("pro", { plans: ["pro"] });
    // The host moderates the meetups space.
    await ok(
      await call("POST", "/api/admin/community/moderators", admin.cookie, {
        email: host.email,
        spaceId: open,
      }),
      201,
    );

    const at = (ms: number) => new Date(Date.now() + ms).toISOString();
    const event = async (more: Json) => {
      const made = await ok(
        await call("POST", "/api/admin/community/events", admin.cookie, {
          spaceId: open,
          title: `Live Q&A ${suffix}`,
          description: "Ask anything.",
          startsAt: at(-10 * minute),
          endsAt: at(50 * minute),
          timeZone: "Europe/London",
          place: "online",
          streamUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
          hostId: host.id,
          ...more,
        }),
        201,
      );
      eventIds.push(made.id);
      return made.id as string;
    };
    const live = await event({});
    const soon = await event({
      startsAt: at(10 * minute),
      endsAt: at(70 * minute),
    });
    const later = await event({
      startsAt: at(2 * 24 * hour),
      endsAt: at(2 * 24 * hour + hour),
    });
    const inPerson = await event({
      place: "in_person",
      address: "1 High Street",
      streamUrl: "",
    });
    const locked = await event({ spaceId: paid });
    const roomPath = (id: string) => `/api/community/events/${id}/room`;
    const messagesPath = (id: string) => `${roomPath(id)}/messages`;
    const roomOf = async (who: Who | undefined, id = live) =>
      ok(await call("GET", roomPath(id), who?.cookie));
    const send = (
      who: Who | undefined,
      kind: string,
      body: string,
      id = live,
    ) => call("POST", messagesPath(id), who?.cookie, { kind, body });
    const moderate = (who: Who, messageId: string, action: string) =>
      call("POST", `${messagesPath(live)}/${messageId}/moderate`, who.cookie, {
        action,
      });
    const vote = (who: Who, messageId: string, on = true) =>
      call(
        on ? "PUT" : "DELETE",
        `${messagesPath(live)}/${messageId}/vote`,
        who.cookie,
      );
    const here = (who: Who | undefined, id = live) =>
      call("POST", `${roomPath(id)}/presence`, who?.cookie);

    /* Who reads it, and when it's open ------------------------------------ */

    const empty = await roomOf(bo);
    assert.equal(empty.status, "live");
    assert.equal(empty.open, true);
    assert.deepEqual(empty.can, { write: true, moderate: false, attend: true });
    assert.equal(empty.note, null);
    assert.deepEqual(
      [empty.pinned, empty.chat, empty.questions, empty.present.count],
      [null, [], [], 0],
    );
    assert.equal((await roomOf(host)).can.moderate, true, "the host moderates");
    assert.equal((await roomOf(admin)).can.moderate, true);
    // The community is for members: no room without signing in.
    await refused(await call("GET", roomPath(live)), 401);
    assert.equal((await roomOf(bo, soon)).open, true, "15 minutes before");
    const notYet = await roomOf(bo, later);
    assert.equal(notYet.open, false);
    assert.equal(notYet.can.write, false);
    assert.match(
      await refused(await send(bo, "chat", "Early", later), 409),
      /opens 15 minutes before/,
    );
    assert.match(
      await refused(await call("GET", roomPath(inPerson), bo.cookie), 404),
      /isn't online/,
    );
    await refused(await call("GET", roomPath(locked), bo.cookie), 403);
    await refused(
      await call("GET", roomPath(crypto.randomUUID()), bo.cookie),
      404,
    );

    /* Live: the event's topic, for who can see it ------------------------- */

    const cyHears = await listen(cy, [
      `event:${live}`,
      `event:${locked}`,
      `event:${inPerson}`,
    ]);
    assert.deepEqual(cyHears.topics, [`user:${cy.id}`, `event:${live}`]);

    /* Chat ---------------------------------------------------------------- */

    const sent = await ok(await send(bo, "chat", "  Hello from Bo  "));
    assert.equal(sent.chat.length, 1);
    const hello = sent.chat[0];
    assert.equal(hello.body, "Hello from Bo");
    assert.equal(hello.kind, "chat");
    assert.equal(hello.author.id, bo.id);
    assert.equal(hello.author.host, false);
    assert.deepEqual(hello.can, { vote: false, delete: true, moderate: false });
    const heard = await cyHears.until(
      (each) => each.event === "room.changed",
      "the room changing",
    );
    assert.deepEqual(heard.data, {
      topic: `event:${live}`,
      data: { eventId: live },
    });
    assert.ok(!JSON.stringify(cyHears.heard).includes("Hello from Bo"));
    const fromHost = await ok(await send(host, "chat", "Welcome, everyone"));
    assert.equal(fromHost.chat.at(-1).author.host, true);
    assert.equal(fromHost.chat.at(-1).author.role, "moderator");
    assert.deepEqual(
      (await roomOf(cy)).chat.map((each: Json) => each.body),
      ["Hello from Bo", "Welcome, everyone"],
    );
    await refused(await send(undefined, "chat", "Hi"), 401);
    await refused(await send(viewer, "chat", "Hi"), 403);
    await refused(await send(bo, "chat", "   "), 400);
    await refused(await send(bo, "chat", "x".repeat(501)), 400);
    await refused(await send(bo, "question", "x".repeat(301)), 400);
    await refused(await send(bo, "poll", "Hi"), 400);
    // Control characters and bidi overrides don't reach the room.
    await refused(await send(bo, "chat", "\u202E\u0007"), 400);

    // New members' first post held: none of theirs is live yet, so the room
    // waits for one to be approved. The host isn't held.
    const holding = (on: boolean) =>
      call("PUT", "/api/admin/community/settings", admin.cookie, {
        holdFirstPosts: on,
      });
    await ok(await holding(true));
    const waits = await roomOf(bo);
    assert.equal(waits.can.write, false);
    assert.match(waits.note, /first post waits for a moderator/);
    assert.match(
      await refused(await send(bo, "chat", "Me again"), 403),
      /first post waits/,
    );
    assert.equal((await roomOf(host)).can.write, true);
    await ok(await holding(false));

    /* Questions and votes ------------------------------------------------- */

    const asked = await ok(
      await send(cy, "question", "Will slides be shared?"),
    );
    const slides = asked.questions[0];
    assert.equal(slides.votes, 0);
    assert.equal(slides.can.vote, false, "not their own");
    await ok(await send(ana, "question", "Is there a replay?"));
    const boSees = await roomOf(bo);
    const replayQ = boSees.questions.find(
      (each: Json) => each.body === "Is there a replay?",
    );
    assert.equal(replayQ.can.vote, true);
    let voted = await ok(await vote(bo, replayQ.id));
    voted = await ok(await vote(bo, replayQ.id));
    assert.equal(voted.questions[0].id, replayQ.id, "most upvoted first");
    assert.equal(voted.questions[0].votes, 1, "one vote each");
    assert.equal(voted.questions[0].voted, true);
    await ok(await vote(host, replayQ.id));
    await ok(await vote(dee, slides.id));
    assert.deepEqual(
      (await roomOf(cy)).questions.map((each: Json) => [
        each.body,
        each.votes,
        each.voted,
      ]),
      [
        ["Is there a replay?", 2, false],
        ["Will slides be shared?", 1, false],
      ],
    );
    assert.match(
      await refused(await vote(cy, slides.id), 409),
      /your own question/,
    );
    await refused(await vote(bo, hello.id), 409);
    const unvoted = await ok(await vote(bo, replayQ.id, false));
    assert.equal(
      unvoted.questions.find((each: Json) => each.id === replayQ.id).votes,
      1,
    );

    /* The host's tools ---------------------------------------------------- */

    await refused(await moderate(bo, hello.id, "pin"), 403);
    let mod = await ok(await moderate(host, hello.id, "pin"));
    assert.equal(mod.pinned.id, hello.id);
    const welcome = mod.chat.find(
      (each: Json) => each.body === "Welcome, everyone",
    );
    mod = await ok(await moderate(host, welcome.id, "pin"));
    assert.equal(mod.pinned.id, welcome.id, "one pinned message at a time");
    assert.equal(mod.chat.filter((each: Json) => each.pinned).length, 1);
    // Two moderators pinning at once leave one pin.
    for (const response of await Promise.all([
      moderate(host, hello.id, "pin"),
      moderate(admin, welcome.id, "pin"),
    ]))
      await ok(response);
    const pins = await db
      .select({ id: schema.communityEventMessages.id })
      .from(schema.communityEventMessages)
      .where(
        and(
          eq(schema.communityEventMessages.eventId, live),
          sql`${schema.communityEventMessages.pinnedAt} is not null`,
        ),
      );
    assert.equal(pins.length, 1);
    mod = await ok(await moderate(host, welcome.id, "pin"));
    mod = await ok(await moderate(host, replayQ.id, "answer"));
    assert.equal(
      mod.questions.find((each: Json) => each.id === replayQ.id).answered,
      true,
    );
    assert.match(
      await refused(await moderate(host, hello.id, "answer"), 409),
      /Only a question/,
    );
    mod = await ok(await moderate(host, welcome.id, "hide"));
    assert.equal(mod.pinned, null, "hiding unpins");
    assert.equal(
      mod.chat.find((each: Json) => each.id === welcome.id).hidden,
      true,
      "moderators see it, marked",
    );
    assert.ok(
      !(await roomOf(bo)).chat.some((each: Json) => each.id === welcome.id),
    );
    await refused(await moderate(host, welcome.id, "pin"), 409);
    await ok(await moderate(admin, welcome.id, "restore"));
    assert.ok(
      (await roomOf(bo)).chat.some((each: Json) => each.id === welcome.id),
    );
    // Deleting: their own, or any for a moderator.
    await refused(
      await call("DELETE", `${messagesPath(live)}/${hello.id}`, cy.cookie),
      403,
    );
    const oops = (await ok(await send(cy, "chat", "Oops, wrong room"))).chat.at(
      -1,
    );
    await ok(
      await call("DELETE", `${messagesPath(live)}/${oops.id}`, cy.cookie),
    );
    const spam = (await ok(await send(ana, "chat", "Buy my course"))).chat.at(
      -1,
    );
    await ok(
      await call("DELETE", `${messagesPath(live)}/${spam.id}`, host.cookie),
    );
    assert.deepEqual(
      (await roomOf(bo)).chat.map((each: Json) => each.body),
      ["Hello from Bo", "Welcome, everyone"],
    );
    await refused(
      await call("DELETE", `${messagesPath(live)}/${spam.id}`, host.cookie),
      404,
    );

    /* Mutes, bans and slow mode ------------------------------------------- */

    await ok(
      await call("POST", "/api/community/mutes", host.cookie, {
        userId: dee.id,
        spaceId: open,
        days: 1,
        reason: "Cool off",
      }),
      201,
    );
    const muted = await roomOf(dee);
    assert.equal(muted.can.write, false);
    assert.ok(muted.note);
    assert.ok(
      muted.questions.every((each: Json) => !each.can.vote),
      "a muted member doesn't vote",
    );
    await refused(await send(dee, "chat", "Let me speak"), 403);

    // The heartbeat checks each topic again: a ban drops it.
    const person = (who: { id: string }) => ({
      id: who.id,
      role: "user",
      readOnly: false,
    });
    assert.deepEqual(await realtime.allowed(person(eve), [`event:${live}`]), [
      `user:${eve.id}`,
      `event:${live}`,
    ]);
    await ok(
      await call("POST", "/api/admin/community/bans", admin.cookie, {
        userId: eve.id,
      }),
      201,
    );
    // Past the two seconds a person's scope is kept for real-time checks.
    await new Promise((resolve) => setTimeout(resolve, 2_100));
    assert.deepEqual(await realtime.allowed(person(eve), [`event:${live}`]), [
      `user:${eve.id}`,
    ]);
    await refused(await call("GET", roomPath(live), eve.cookie), 403);
    await refused(await send(eve, "chat", "Still here?"), 403);

    await ok(
      await call("PATCH", `/api/admin/community/spaces/${open}`, admin.cookie, {
        ...spaceInput("meetups", { signedIn: true }),
        slowModeSeconds: 30,
      }),
    );
    assert.equal((await roomOf(bo)).slowModeSeconds, 30);
    assert.equal((await roomOf(host)).slowModeSeconds, null);
    assert.match(
      await refused(await send(bo, "chat", "Again"), 429),
      /Slow mode is on here: one message every 30 seconds/,
    );
    await ok(await send(host, "chat", "Moderators aren't slowed"));
    // Two at once from someone who hasn't written: one goes, one waits.
    const race = await Promise.all([
      send(fay, "chat", "First"),
      send(fay, "chat", "Second"),
    ]);
    assert.deepEqual(race.map((each) => each.status).sort(), [200, 429]);
    const fays = (await roomOf(fay)).chat.filter(
      (each: Json) => each.author.id === fay.id,
    );
    assert.equal(fays.length, 1);
    await ok(
      await call("DELETE", `${messagesPath(live)}/${fays[0].id}`, fay.cookie),
    );
    await ok(
      await call("PATCH", `/api/admin/community/spaces/${open}`, admin.cookie, {
        ...spaceInput("meetups", { signedIn: true }),
        slowModeSeconds: 0,
      }),
    );

    /* A read-only account ------------------------------------------------- */

    const demo = await roomOf(viewer);
    assert.equal(demo.can.write, false);
    assert.equal(demo.can.attend, false);
    assert.ok(demo.chat.length > 0);
    assert.ok(demo.chat.every((each: Json) => each.body === hiddenInDemo));
    assert.ok(demo.questions.every((each: Json) => each.body === hiddenInDemo));
    assert.ok(!JSON.stringify(demo).includes(suffix), "no real name or words");
    await refused(await here(viewer), 403);

    /* Who's in the room, and who came ------------------------------------- */

    await ok(
      await call("PUT", `/api/community/events/${live}/rsvp`, cy.cookie, {
        choice: "going",
      }),
    );
    // Past any change's trailing `room.changed` (one a second at most).
    await new Promise((resolve) => setTimeout(resolve, 1_100));
    const before = cyHears.heard.length;
    let room = await ok(await here(bo));
    assert.equal(room.present.count, 1);
    assert.deepEqual(
      room.present.people.map((each: Json) => each.id),
      [bo.id],
    );
    // Coming in publishes nothing: others see them on their next read.
    await new Promise((resolve) => setTimeout(resolve, 500));
    assert.ok(
      !cyHears.heard
        .slice(before)
        .some((each) => each.event === "room.changed"),
    );
    // An admin acting as Cy doesn't make Cy come, and leaves no audit row.
    const impersonated = await call(
      "POST",
      "/api/auth/admin/impersonate-user",
      admin.cookie,
      { userId: cy.id },
    );
    assert.equal(impersonated.status, 200, await impersonated.clone().text());
    const acting = new CookieJar(impersonated).header();
    assert.ok(acting);
    assert.equal((await ok(await here({ cookie: acting }))).present.count, 1);
    const cyRows = await db
      .select({ userId: schema.communityEventPresence.userId })
      .from(schema.communityEventPresence)
      .where(
        and(
          eq(schema.communityEventPresence.eventId, live),
          eq(schema.communityEventPresence.userId, cy.id),
        ),
      );
    assert.equal(cyRows.length, 0);
    const audited = await db
      .select({ id: schema.auditLog.id })
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.actorId, admin.id),
          eq(schema.auditLog.impersonatedUserId, cy.id),
          eq(schema.auditLog.action, "impersonation.write"),
        ),
      );
    assert.equal(audited.length, 0);
    room = await ok(await here(cy));
    assert.equal(room.present.count, 2);
    room = await ok(await here(bo));
    assert.equal(room.present.count, 2, "once each");
    assert.equal(room.attended, 2);
    await refused(await here(undefined), 401);
    // Not yet open: nothing counted.
    assert.equal((await ok(await here(bo, later))).present.count, 0);
    // Gone quiet for two minutes: not in the room now, but they came.
    await db
      .update(schema.communityEventPresence)
      .set({ lastSeenAt: new Date(Date.now() - 2 * minute) })
      .where(
        and(
          eq(schema.communityEventPresence.eventId, live),
          eq(schema.communityEventPresence.userId, bo.id),
        ),
      );
    // Past the second the room's shared read is kept for.
    await new Promise((resolve) => setTimeout(resolve, 1_100));
    room = await roomOf(ana);
    assert.equal(room.present.count, 1);
    assert.equal(room.attended, 2);
    const attendees = await ok(
      await call(
        "GET",
        `/api/admin/community/events/${live}/attendees`,
        admin.cookie,
      ),
    );
    const row = (id: string) =>
      attendees.attendees.find((each: Json) => each.userId === id);
    assert.equal(row(cy.id).rsvp, "going");
    assert.ok(row(cy.id).came);
    assert.equal(row(bo.id).rsvp, null, "came without an answer");
    assert.ok(row(bo.id).came);
    assert.equal(row(ana.id), undefined);

    /* After it ends: the room becomes its chat summary -------------------- */

    const events = createCommunityEvents(db, {
      community: createCommunity(db),
    });
    const summariseAll = async () => {
      while ((await events.summariseRooms()).made > 0);
      // Others' ended events may be waiting; once none is left, ours is done.
      for (let n = 0; n < 50; n += 1)
        if (
          (
            await db
              .select({ id: schema.communityEvents.id })
              .from(schema.communityEvents)
              .where(
                and(
                  inArray(schema.communityEvents.id, eventIds),
                  sql`${schema.communityEvents.roomSummarisedAt} is null`,
                  sql`${schema.communityEvents.endsAt} <= now()`,
                ),
              )
          ).length === 0
        )
          return;
        else await events.summariseRooms();
      assert.fail("the rooms were never summarised");
    };
    // The live event ends: its room reads as it was, and takes no more.
    const end = (id: string) =>
      db
        .update(schema.communityEvents)
        .set({
          startsAt: new Date(Date.now() - 2 * hour),
          endsAt: new Date(Date.now() - hour),
        })
        .where(eq(schema.communityEvents.id, id));
    await end(live);
    const over = await roomOf(bo);
    assert.equal(over.status, "ended");
    assert.equal(over.open, false);
    assert.equal(over.can.write, false);
    assert.equal(over.note, null);
    assert.match(
      await refused(await send(bo, "chat", "Late"), 409),
      /the event is over/,
    );
    // Moderators still tidy up afterwards.
    await ok(await moderate(host, welcome.id, "pin"));
    await summariseAll();
    const recap = await ok(
      await call("GET", `/api/community/events/${live}`, bo.cookie),
    );
    const summary = recap.recap.chatSummary as string;
    assert.equal(communityBodyProblem(summary), null);
    assert.match(
      summary,
      /^2 members came to the room: 2 questions and 3 chat messages\./,
    );
    assert.match(summary, /Pinned by the host: Welcome, everyone/);
    assert.match(
      summary,
      new RegExp(
        // A tie goes oldest first.
        `### Top questions\\n\\n1\\. Will slides be shared\\? \\(Cy ${suffix}, 1 vote\\)\\n2\\. Is there a replay\\? \\(Ana ${suffix}, 1 vote, answered\\)`,
      ),
    );
    assert.match(
      summary,
      /### The chat\n\n- \d\d:\d\d Bo [^:]+: Hello from Bo\n/,
    );
    assert.ok(!summary.includes("Buy my course"), "deleted stays out");
    // Once: a later message (an admin's own edit, say) isn't overwritten.
    await db.insert(schema.communityEventMessages).values({
      id: crypto.randomUUID(),
      eventId: live,
      authorId: bo.id,
      kind: "chat",
      body: "Added afterwards",
    });
    await summariseAll();
    const again = await ok(
      await call("GET", `/api/community/events/${live}`, bo.cookie),
    );
    assert.equal(again.recap.chatSummary, summary);

    // An admin's own summary stays.
    await ok(await send(bo, "chat", "On the other event", soon));
    await ok(
      await call("PATCH", `/api/admin/community/events/${soon}`, admin.cookie, {
        chatSummary: "Written by the admin.",
      }),
    );
    await end(soon);
    await summariseAll();
    assert.equal(
      (await ok(await call("GET", `/api/community/events/${soon}`, bo.cookie)))
        .recap.chatSummary,
      "Written by the admin.",
    );

    // A replay made before the tick carries the room too.
    const replayed = await event({
      recording: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    });
    await ok(await send(ana, "question", "What's next?", replayed));
    await end(replayed);
    const course = await ok(
      await call("POST", "/api/admin/courses", admin.cookie, {
        title: "Replays",
        slug: `room-replays-${suffix}`,
      }),
      201,
    );
    courseIds.push(course.id);
    const made = await ok(
      await call(
        "POST",
        `/api/admin/community/events/${replayed}/replay`,
        admin.cookie,
        { courseId: course.id, moduleId: course.modules[0].id },
      ),
    );
    assert.match(made.chatSummary, /1\. What's next\? \(Ana [^,]+, 0 votes\)/);
    const [lesson] = await db
      .select({ pageId: schema.courseLessons.pageId })
      .from(schema.courseLessons)
      .where(eq(schema.courseLessons.id, made.replayLessonId));
    const [page] = await db
      .select()
      .from(schema.pages)
      .where(eq(schema.pages.id, lesson?.pageId ?? ""));
    assert.match(JSON.stringify(page?.content), /What's next\?/);
  } finally {
    await Promise.all(streams.map((stream) => stream.close()));
    await realtime.close();
    if (eventIds.length)
      await db.execute(
        sql`delete from ${schema.realtimeEvents} where topics && array[${sql.join(
          eventIds.map((id) => sql`${`event:${id}`}`),
          sql`, `,
        )}]::text[]`,
      );
    if (spaceIds.length)
      await db
        .delete(schema.communitySpaces)
        .where(inArray(schema.communitySpaces.id, spaceIds));
    if (courseIds.length) {
      const lessonPages = await db
        .select({ id: schema.courseLessons.pageId })
        .from(schema.courseLessons)
        .where(inArray(schema.courseLessons.courseId, courseIds));
      await db
        .delete(schema.courses)
        .where(inArray(schema.courses.id, courseIds));
      if (lessonPages.length)
        await db.delete(schema.pages).where(
          inArray(
            schema.pages.id,
            lessonPages.map((page) => page.id),
          ),
        );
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
