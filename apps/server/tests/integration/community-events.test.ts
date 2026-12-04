import assert from "node:assert/strict";
import test from "node:test";
import { and, createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import type { Session } from "../../src/lib/context.js";
import type { AgentToolServices } from "../../src/modules/agent-tools/tools.js";
import { startingTools } from "../../src/modules/agent-tools/tools.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { createCommunityEvents } from "../../src/modules/community/events.js";
import { createCommunityMail } from "../../src/modules/community/mail.js";
import { createCommunity } from "../../src/modules/community/service.js";
import { fakeTransport } from "../../src/modules/email/transport.js";
import { testIp } from "./client-ip.js";

/*
 * The community's events (PRD 102, part B), against a database: a space's
 * rule decides who sees an event; answers, the capacity and the waitlist
 * (a place that opens goes to the next in line, who's told); the meeting's
 * link only for who's going, from 15 minutes before; calendar files and a
 * private feed; reminders a day and an hour before, each once, and again
 * for a new time; a cancellation told to everyone who answered, in the bell
 * and by email; the replay as a published lesson the event links to;
 * admin-only writes, each audited; the read-only demo masked and refused;
 * and the agent's draft. Email goes to a fake transport.
 */

// biome-ignore lint/suspicious/noExplicitAny: a test's loose read of JSON
type Json = Record<string, any>;

const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;

test("the community's events: answers, reminders, calendars and replays", {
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
  const courseIds: string[] = [];
  const transport = fakeTransport();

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
  const noticesOf = (userId: string, eventId: string) =>
    db
      .select()
      .from(schema.communityEventNotices)
      .where(
        and(
          eq(schema.communityEventNotices.userId, userId),
          eq(schema.communityEventNotices.eventId, eventId),
        ),
      );
  const audited = (targetId: string, action: string) =>
    db
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.targetId, targetId),
          eq(schema.auditLog.action, action),
        ),
      );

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
    admin.role = "admin";
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, admin.id));
    await db
      .update(schema.user)
      .set({ role: "viewer" })
      .where(eq(schema.user.id, viewer.id));

    const space = async (slug: string, access: Json) => {
      const made = await ok(
        await call("POST", "/api/admin/community/spaces", admin.cookie, {
          name: slug,
          slug: `${slug}-${suffix}`,
          type: "discussion",
          access,
        }),
        201,
      );
      spaceIds.push(made.id);
      return { id: made.id as string, slug: `${slug}-${suffix}` };
    };
    const open = await space("meetups", { signedIn: true });
    const staff = await space("pro", { plans: ["pro"] });

    const at = (ms: number) => new Date(Date.now() + ms).toISOString();
    const event = async (more: Json) =>
      ok(
        await call("POST", "/api/admin/community/events", admin.cookie, {
          spaceId: open.id,
          title: `Office hours ${suffix}`,
          description: "Bring **questions**.",
          startsAt: at(2 * day),
          endsAt: at(2 * day + hour),
          timeZone: "Europe/London",
          place: "online",
          meetingUrl: "https://meet.example.com/room-1",
          ...more,
        }),
        201,
      );

    /* Admin only, and checked --------------------------------------------- */

    const draftBody = {
      spaceId: open.id,
      title: "Nope",
      startsAt: at(day),
      endsAt: at(day + hour),
      timeZone: "Europe/London",
      place: "online",
      meetingUrl: "https://meet.example.com/x",
    };
    assert.equal(
      (await call("POST", "/api/admin/community/events", ana.cookie, draftBody))
        .status,
      403,
    );
    assert.equal(
      (await call("POST", "/api/admin/community/events", undefined, draftBody))
        .status,
      401,
    );
    // In person needs an address; an end after the start; a real space.
    assert.equal(
      (
        await call("POST", "/api/admin/community/events", admin.cookie, {
          ...draftBody,
          place: "in_person",
          meetingUrl: "",
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await call("POST", "/api/admin/community/events", admin.cookie, {
          ...draftBody,
          endsAt: draftBody.startsAt,
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await call("POST", "/api/admin/community/events", admin.cookie, {
          ...draftBody,
          spaceId: crypto.randomUUID(),
        })
      ).status,
      400,
    );

    const main = await event({ capacity: 2, hostId: admin.id });
    assert.equal(main.going, 0);
    assert.equal(main.published, true);
    assert.equal((await audited(main.id, "community.event_created")).length, 1);
    const hidden = await event({ spaceId: staff.id, title: "Staff only" });
    const draft = await event({ title: "Not yet", published: false });

    /* Who sees what ------------------------------------------------------- */

    const listed = await ok(
      await call("GET", "/api/community/events", ana.cookie),
    );
    const ids = listed.upcoming.map((each: Json) => each.id);
    assert.ok(ids.includes(main.id));
    assert.ok(!ids.includes(hidden.id), "a staff space's event stays hidden");
    assert.ok(!ids.includes(draft.id), "a draft isn't listed");
    assert.equal(
      (await call("GET", `/api/community/events/${hidden.id}`, ana.cookie))
        .status,
      403,
    );
    assert.equal(
      (await call("GET", `/api/community/events/${draft.id}`, ana.cookie))
        .status,
      404,
    );
    assert.equal(
      (await call("GET", `/api/community/events/${main.id}`)).status,
      401,
    );
    const signedOut = await ok(await call("GET", "/api/community/events"));
    assert.equal(signedOut.upcoming.length, 0);
    assert.equal(signedOut.signedIn, false);

    /* Answers, the capacity and the waitlist ------------------------------ */

    const rsvp = (who: { cookie: string }, id: string, choice: string) =>
      call("PUT", `/api/community/events/${id}/rsvp`, who.cookie, { choice });
    const anaGoing = await ok(await rsvp(ana, main.id, "going"));
    assert.equal(anaGoing.rsvp, "going");
    assert.equal(anaGoing.going, 1);
    // Two days out, the link isn't shown yet even to who's going.
    assert.equal(anaGoing.online.join, null);
    assert.equal(anaGoing.online.meeting, true);
    await ok(await rsvp(bo, main.id, "going"));
    const cyWaits = await ok(await rsvp(cy, main.id, "going"));
    assert.equal(cyWaits.rsvp, "waitlist");
    assert.equal(cyWaits.position, 1);
    assert.equal(cyWaits.going, 2);
    assert.equal(cyWaits.waitlist, 1);
    // Asking again keeps their place.
    assert.equal((await ok(await rsvp(cy, main.id, "going"))).rsvp, "waitlist");
    // A place opens: the next in line goes, and is told.
    await ok(await rsvp(ana, main.id, "not"));
    const cyNow = await ok(
      await call("GET", `/api/community/events/${main.id}`, cy.cookie),
    );
    assert.equal(cyNow.rsvp, "going");
    assert.equal(cyNow.going, 2);
    assert.equal(cyNow.waitlist, 0);
    assert.deepEqual(
      (await noticesOf(cy.id, main.id)).map((each) => each.kind),
      ["promoted"],
    );
    // Full again: Ana joins the waitlist; more places let her in.
    assert.equal(
      (await ok(await rsvp(ana, main.id, "going"))).rsvp,
      "waitlist",
    );
    await ok(
      await call(
        "PATCH",
        `/api/admin/community/events/${main.id}`,
        admin.cookie,
        { capacity: 3 },
      ),
    );
    assert.equal(
      (
        await ok(
          await call("GET", `/api/community/events/${main.id}`, ana.cookie),
        )
      ).rsvp,
      "going",
    );
    assert.equal((await audited(main.id, "community.event_updated")).length, 1);
    // Two asking at once for the last place: one gets it, one waits.
    const one = await event({ title: "One place", capacity: 1 });
    const both = await Promise.all([
      rsvp(ana, one.id, "going").then(ok),
      rsvp(bo, one.id, "going").then(ok),
    ]);
    assert.deepEqual(both.map((each) => each.rsvp).sort(), [
      "going",
      "waitlist",
    ]);
    // Deleting it would leave them untold: cancel it first.
    assert.equal(
      (
        await call(
          "DELETE",
          `/api/admin/community/events/${one.id}`,
          admin.cookie,
        )
      ).status,
      409,
    );
    await ok(
      await call(
        "POST",
        `/api/admin/community/events/${one.id}/cancel`,
        admin.cookie,
      ),
    );
    await ok(
      await call(
        "DELETE",
        `/api/admin/community/events/${one.id}`,
        admin.cookie,
      ),
    );
    // Members can't answer a staff space's event, or a draft.
    assert.equal((await rsvp(ana, hidden.id, "going")).status, 403);
    assert.equal((await rsvp(ana, draft.id, "going")).status, 404);
    assert.equal(
      (
        await call("PUT", `/api/community/events/${main.id}/rsvp`, ana.cookie, {
          choice: "definitely",
        })
      ).status,
      400,
    );

    /* The meeting's link, from 15 minutes before ------------------------- */

    const soon = await event({
      title: "Starting soon",
      startsAt: at(10 * minute),
      endsAt: at(70 * minute),
      streamUrl: "https://stream.example.com/live",
    });
    await ok(await rsvp(ana, soon.id, "going"));
    await ok(await rsvp(bo, soon.id, "maybe"));
    const anaSoon = await ok(
      await call("GET", `/api/community/events/${soon.id}`, ana.cookie),
    );
    assert.equal(anaSoon.online.join, "https://meet.example.com/room-1");
    const boSoon = await ok(
      await call("GET", `/api/community/events/${soon.id}`, bo.cookie),
    );
    assert.equal(boSoon.online.join, null, "maybe doesn't get the link");
    assert.equal(boSoon.online.stream, "https://stream.example.com/live");

    /* Calendar files and the feed ----------------------------------------- */

    const ics = await call(
      "GET",
      `/api/community/events/${soon.id}/ics`,
      ana.cookie,
    );
    assert.equal(ics.status, 200);
    assert.match(ics.headers.get("content-type") ?? "", /text\/calendar/);
    const icsText = await ics.text();
    assert.match(icsText, /BEGIN:VEVENT/);
    assert.match(icsText, /SUMMARY:Starting soon/);
    assert.doesNotMatch(
      icsText,
      /meet\.example\.com/,
      "never the meeting link",
    );
    const feed = await ok(
      await call("POST", "/api/community/calendar", ana.cookie, {}),
    );
    assert.match(feed.url, /\/api\/community\/calendar\/.+\.ics$/);
    const again = await ok(
      await call("POST", "/api/community/calendar", ana.cookie, {}),
    );
    assert.equal(again.url, feed.url, "the same address each time");
    const feedPath = new URL(feed.url).pathname;
    const feedText = await (await call("GET", feedPath)).text();
    assert.match(feedText, new RegExp(`UID:${main.id}@`));
    assert.match(feedText, new RegExp(`UID:${soon.id}@`));
    assert.doesNotMatch(feedText, /Staff only/);
    // A tampered address is nobody's.
    assert.equal(
      (await call("GET", feedPath.replace(/.(\.ics)$/, "x$1"))).status,
      404,
    );
    const reset = await ok(
      await call("POST", "/api/community/calendar", ana.cookie, {
        reset: true,
      }),
    );
    assert.notEqual(reset.url, feed.url);
    assert.equal((await call("GET", feedPath)).status, 404, "reset stops it");

    /* Reminders, each once, and again for a new time ---------------------- */

    const community = createCommunity(db);
    const remindAt = (time: number) =>
      createCommunityEvents(db, { community, now: () => new Date(time) });
    const mainStart = new Date(main.startsAt).getTime();
    await remindAt(mainStart - 20 * hour).remind();
    await remindAt(mainStart - 19 * hour).remind();
    const anaMain = () =>
      noticesOf(ana.id, main.id).then((rows) =>
        // Her place from the waitlist aside: what the times bring.
        rows
          .map((each) => each.kind)
          .filter((kind) => kind !== "promoted")
          .sort(),
      );
    assert.deepEqual(await anaMain(), ["day"]);
    await remindAt(mainStart - 30 * minute).remind();
    await remindAt(mainStart - 20 * minute).remind();
    assert.deepEqual(await anaMain(), ["day", "hour"]);
    // Bo said maybe to the soon one: reminded too. Who said not isn't.
    await remindAt(new Date(soon.startsAt).getTime() - 5 * minute).remind();
    assert.deepEqual(
      (await noticesOf(bo.id, soon.id)).map((each) => each.kind),
      ["hour"],
    );
    // A new time tells everyone who answered, and they're reminded again.
    const moved = mainStart + day;
    await ok(
      await call(
        "PATCH",
        `/api/admin/community/events/${main.id}`,
        admin.cookie,
        {
          startsAt: new Date(moved).toISOString(),
          endsAt: new Date(moved + hour).toISOString(),
        },
      ),
    );
    assert.deepEqual(await anaMain(), ["day", "hour", "moved"]);
    await remindAt(moved - 20 * hour).remind();
    assert.deepEqual(await anaMain(), ["day", "day", "hour", "moved"]);
    // Seconds aren't a new time (the form holds minutes): nobody's told.
    for (const shift of [30_000, 0])
      await ok(
        await call(
          "PATCH",
          `/api/admin/community/events/${main.id}`,
          admin.cookie,
          {
            startsAt: new Date(moved + shift).toISOString(),
            endsAt: new Date(moved + hour + shift).toISOString(),
          },
        ),
      );
    assert.deepEqual(await anaMain(), ["day", "day", "hour", "moved"]);

    /* The bell and email -------------------------------------------------- */

    const bell = await ok(
      await call("GET", "/api/community/notifications", ana.cookie),
    );
    const eventBells = bell.notifications.filter(
      (each: Json) => each.kind === "event",
    );
    assert.ok(eventBells.length >= 4);
    assert.ok(
      eventBells.every((each: Json) =>
        each.href.endsWith(`/events/${each.href.split("/").pop()}`),
      ),
    );
    assert.ok(eventBells.some((each: Json) => each.detail === "moved"));
    const count = await ok(
      await call("GET", "/api/community/notifications/count", ana.cookie),
    );
    assert.ok(count.unread >= eventBells.length);
    await ok(
      await call("POST", "/api/community/notifications/read", ana.cookie, {}),
    );
    assert.equal(
      (
        await ok(
          await call("GET", "/api/community/notifications/count", ana.cookie),
        )
      ).unread,
      0,
    );

    // Cancelling tells everyone who answered; the email never has the link.
    await ok(
      await call(
        "POST",
        `/api/admin/community/events/${soon.id}/cancel`,
        admin.cookie,
      ),
    );
    assert.equal(
      (await audited(soon.id, "community.event_cancelled")).length,
      1,
    );
    assert.equal(
      (await rsvp(ana, soon.id, "going")).status,
      409,
      "a cancelled event takes no answers",
    );
    const mail = createCommunityMail(db, {
      community,
      events: createCommunityEvents(db, { community }),
      transport: () => transport,
      block: async () => null,
      origin: env.APP_ORIGIN,
      siteName: "Starter",
      secret: env.BETTER_AUTH_SECRET,
    });
    await mail.tick();
    await mail.tick();
    const toAna = transport.sent().filter((each) => each.to === ana.email);
    const cancelled = toAna.filter((each) =>
      each.subject.startsWith("Cancelled: Starting soon"),
    );
    assert.equal(cancelled.length, 1, "once");
    assert.ok(toAna.every((each) => !each.text.includes("meet.example.com")));
    assert.ok(cancelled[0]?.headers?.["List-Unsubscribe"]);
    // Bo turns event emails off: no more.
    await ok(
      await call("PUT", "/api/community/preferences", bo.cookie, {
        email: { eventEmails: false },
      }),
    );
    const boBefore = transport.sent().filter((m) => m.to === bo.email).length;
    await ok(
      await call(
        "PATCH",
        `/api/admin/community/events/${main.id}`,
        admin.cookie,
        { startsAt: new Date(moved + hour).toISOString() },
      ),
      400,
    );
    await ok(
      await call(
        "PATCH",
        `/api/admin/community/events/${main.id}`,
        admin.cookie,
        {
          startsAt: new Date(moved + hour).toISOString(),
          endsAt: new Date(moved + 2 * hour).toISOString(),
        },
      ),
    );
    await mail.tick();
    assert.equal(
      transport.sent().filter((m) => m.to === bo.email).length,
      boBefore,
    );

    /* The replay ---------------------------------------------------------- */

    const past = await event({
      title: "Last week's workshop",
      startsAt: at(-2 * day),
      endsAt: at(-2 * day + hour),
      notes: "We covered **pricing**.",
      chatSummary: "Questions about trials.",
    });
    const course = await ok(
      await call("POST", "/api/admin/courses", admin.cookie, {
        title: "Replays",
        slug: `replays-${suffix}`,
      }),
      201,
    );
    courseIds.push(course.id);
    const moduleId = course.modules[0].id as string;
    const replay = (body: Json) =>
      call(
        "POST",
        `/api/admin/community/events/${past.id}/replay`,
        admin.cookie,
        body,
      );
    // No recording yet; not ended; a module of another course.
    assert.equal((await replay({ courseId: course.id, moduleId })).status, 409);
    assert.equal(
      (
        await call(
          "POST",
          `/api/admin/community/events/${main.id}/replay`,
          admin.cookie,
          { courseId: course.id, moduleId },
        )
      ).status,
      409,
    );
    await ok(
      await call(
        "PATCH",
        `/api/admin/community/events/${past.id}`,
        admin.cookie,
        { recording: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" },
      ),
    );
    assert.equal(
      (await replay({ courseId: course.id, moduleId: crypto.randomUUID() }))
        .status,
      404,
    );
    const replayed = await ok(await replay({ courseId: course.id, moduleId }));
    assert.ok(replayed.replayLessonId);
    assert.match(replayed.replay.href, new RegExp(`replays-${suffix}/`));
    assert.equal(
      (await audited(past.id, "community.event_replayed")).length,
      1,
    );
    const [lesson] = await db
      .select({ pageId: schema.courseLessons.pageId })
      .from(schema.courseLessons)
      .where(eq(schema.courseLessons.id, replayed.replayLessonId));
    const [page] = await db
      .select()
      .from(schema.pages)
      .where(eq(schema.pages.id, lesson?.pageId ?? ""));
    assert.ok(page?.publishedAt, "the lesson is published");
    const content = JSON.stringify(page?.content);
    assert.match(content, /VideoEmbed/);
    assert.match(content, /youtube\.com/);
    assert.match(content, /We covered \*\*pricing\*\*/);
    assert.match(content, /From the chat/);
    assert.equal((await replay({ courseId: course.id, moduleId })).status, 409);
    const memberPast = await ok(
      await call("GET", `/api/community/events/${past.id}`, ana.cookie),
    );
    assert.equal(memberPast.status, "ended");
    assert.equal(memberPast.replay.href, replayed.replay.href);

    /* Attendees and the read-only demo ------------------------------------ */

    const attendees = await ok(
      await call(
        "GET",
        `/api/admin/community/events/${main.id}/attendees`,
        admin.cookie,
      ),
    );
    assert.equal(attendees.attendees[0].rsvp, "going");
    assert.ok(
      attendees.attendees.some((each: Json) => each.email === cy.email),
    );
    assert.equal(
      (
        await call(
          "GET",
          `/api/admin/community/events/${main.id}/attendees`,
          ana.cookie,
        )
      ).status,
      403,
    );
    const demo = await ok(
      await call("GET", `/api/community/events/${main.id}`, viewer.cookie),
    );
    assert.equal(demo.title, "Hidden in the demo");
    assert.equal(demo.online.join, null);
    assert.notEqual(demo.host.name, admin.name);
    // Its calendar file hides the words too.
    const demoFile = await (
      await call("GET", `/api/community/events/${main.id}/ics`, viewer.cookie)
    ).text();
    assert.match(demoFile, /SUMMARY:Hidden in the demo/);
    assert.doesNotMatch(demoFile, new RegExp(main.title));
    assert.equal(
      (await rsvp(viewer, main.id, "going")).status,
      403,
      "the demo can't answer",
    );
    assert.equal(
      (await call("POST", "/api/community/calendar", viewer.cookie, {})).status,
      403,
    );

    /* The agent's draft --------------------------------------------------- */

    const tools = startingTools({
      community: createCommunity(db),
      communityEvents: createCommunityEvents(db, { community }),
    } as unknown as AgentToolServices);
    const tool = tools.find((each) => each.name === "create_community_event");
    const alsoAudited: string[] = [];
    assert.ok(tool);
    const drafted = (await tool.handler(
      {
        space: open.slug,
        title: "Agent's AMA",
        startsAt: at(5 * day),
        endsAt: at(5 * day + hour),
        timeZone: "Europe/London",
        place: "in_person",
        address: "1 High Street",
      },
      {
        session: { user: admin } as unknown as Session,
        headers: new Headers(),
        auditAlso(entry: { action: string }) {
          alsoAudited.push(entry.action);
        },
      } as never,
    )) as Json;
    assert.equal(drafted.status, "draft");
    assert.deepEqual(alsoAudited, ["community.event_created"]);
    const [row] = await db
      .select()
      .from(schema.communityEvents)
      .where(eq(schema.communityEvents.id, drafted.id));
    assert.equal(row?.publishedAt, null, "an agent's event waits for an admin");

    /* Deleting ------------------------------------------------------------ */

    await ok(
      await call(
        "DELETE",
        `/api/admin/community/events/${draft.id}`,
        admin.cookie,
      ),
    );
    assert.equal(
      (
        await call(
          "DELETE",
          `/api/admin/community/events/${draft.id}`,
          admin.cookie,
        )
      ).status,
      404,
    );
  } finally {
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
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
