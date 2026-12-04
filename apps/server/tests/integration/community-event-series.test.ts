import assert from "node:assert/strict";
import test from "node:test";
import { and, asc, createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { createCommunityEvents } from "../../src/modules/community/events.js";
import { createCommunity } from "../../src/modules/community/service.js";
import { testIp } from "./client-ip.js";

/*
 * Repeating events (PRD 102, part E), against a database: a weekly series
 * made eight dates ahead, each date its own event; an answer for every
 * date carried to the dates made later, capacity and all; a change to one
 * date or to it and the ones after it (a new time moves the series, a new
 * last day ends it there); cancelling and deleting the following dates;
 * and the calendar feed holding each date.
 */

// biome-ignore lint/suspicious/noExplicitAny: a test's loose read of JSON
type Json = Record<string, any>;

const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;

test("repeating events: series, answers for every date, and changes", {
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
    return { cookie, id: result.user.id as string };
  }
  const datesOf = (seriesId: string) =>
    db
      .select()
      .from(schema.communityEvents)
      .where(eq(schema.communityEvents.seriesId, seriesId))
      .orderBy(asc(schema.communityEvents.seriesIndex));
  const answerOf = async (userId: string, eventId: string) => {
    const [row] = await db
      .select({ status: schema.communityEventRsvps.status })
      .from(schema.communityEventRsvps)
      .where(
        and(
          eq(schema.communityEventRsvps.userId, userId),
          eq(schema.communityEventRsvps.eventId, eventId),
        ),
      );
    return row?.status ?? null;
  };

  try {
    const admin = await signup("admin");
    const ana = await signup("ana");
    const bo = await signup("bo");
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, admin.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, admin.id));
    const space = await ok(
      await call("POST", "/api/admin/community/spaces", admin.cookie, {
        name: "office hours",
        slug: `office-${suffix}`,
        type: "discussion",
        access: { signedIn: true },
      }),
      201,
    );
    spaceIds.push(space.id);

    // A Thursday at 18:00 in London, two weeks out, whole minutes.
    const first = new Date(Date.now() + 14 * day);
    first.setUTCSeconds(0, 0);
    const body = {
      spaceId: space.id,
      title: `Weekly office hours ${suffix}`,
      startsAt: first.toISOString(),
      endsAt: new Date(first.getTime() + hour).toISOString(),
      timeZone: "Europe/London",
      place: "online",
      meetingUrl: "https://meet.example.com/office",
      capacity: 1,
    };

    /* Checked ------------------------------------------------------------- */

    // Each date ends before the next starts; the last day isn't before the first.
    assert.equal(
      (
        await call("POST", "/api/admin/community/events", admin.cookie, {
          ...body,
          endsAt: new Date(first.getTime() + 8 * day).toISOString(),
          repeat: { every: "weekly" },
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await call("POST", "/api/admin/community/events", admin.cookie, {
          ...body,
          repeat: { every: "weekly", until: "2020-01-01" },
        })
      ).status,
      400,
    );

    /* Made ahead ---------------------------------------------------------- */

    const made = await ok(
      await call("POST", "/api/admin/community/events", admin.cookie, {
        ...body,
        repeat: { every: "weekly" },
      }),
      201,
    );
    const seriesId = made.series.id as string;
    assert.equal(made.series.every, "weekly");
    assert.match(made.series.label, /^Every week on [A-Z][a-z]+day$/);
    assert.equal(made.series.until, null);
    let dates = await datesOf(seriesId);
    assert.equal(dates.length, 8, "eight dates still to come");
    assert.deepEqual(
      dates.map((date) => date.seriesIndex),
      [0, 1, 2, 3, 4, 5, 6, 7],
    );
    assert.equal(dates[0]?.id, made.id);
    // Each a week on, at the same time in London (the clocks may change).
    const londonTime = (at: Date) =>
      new Intl.DateTimeFormat("en-GB", {
        timeZone: "Europe/London",
        weekday: "short",
        hour: "2-digit",
        minute: "2-digit",
      }).format(at);
    for (const date of dates) {
      assert.equal(londonTime(date.startsAt), londonTime(first));
      assert.equal(date.endsAt.getTime() - date.startsAt.getTime(), hour);
      assert.equal(date.capacity, 1);
      assert.ok(date.publishedAt);
    }
    const listed = await ok(
      await call("GET", "/api/community/events", ana.cookie),
    );
    assert.equal(
      listed.upcoming.filter((each: Json) => each.series?.id === seriesId)
        .length,
      8,
    );

    /* Answers for one date, or every date --------------------------------- */

    const rsvp = (
      who: { cookie: string },
      id: string,
      choice: string,
      forSeries?: boolean,
    ) =>
      call("PUT", `/api/community/events/${id}/rsvp`, who.cookie, {
        choice,
        ...(forSeries === undefined ? {} : { forSeries }),
      });
    const one = await ok(await rsvp(bo, dates[1]?.id as string, "going"));
    assert.equal(one.rsvp, "going");
    assert.equal(one.series.rsvp, null);
    const every = await ok(
      await rsvp(ana, dates[0]?.id as string, "going", true),
    );
    assert.equal(every.series.rsvp, "going");
    // One place a date: Ana goes to every date but the one Bo took first.
    for (const date of dates)
      assert.equal(
        await answerOf(ana.id, date.id),
        date.seriesIndex === 1 ? "waitlist" : "going",
      );
    // A series answer for an event that doesn't repeat is refused.
    const single = await ok(
      await call("POST", "/api/admin/community/events", admin.cookie, {
        ...body,
        title: "Once",
      }),
      201,
    );
    assert.equal(single.series, null);
    assert.equal((await rsvp(ana, single.id, "going", true)).status, 409);

    // A week later the tick makes the next date, and Ana's going to it.
    const later = createCommunityEvents(db, {
      community: createCommunity(db),
      now: () => new Date(first.getTime() + 7 * day + hour + minute),
    });
    const extended = await later.extendSeries();
    assert.ok(extended.made >= 1);
    dates = await datesOf(seriesId);
    const ninth = dates.find((date) => date.seriesIndex === 8);
    assert.ok(ninth, "the ninth date is made");
    assert.equal(await answerOf(ana.id, ninth.id), "going");
    assert.equal((await later.extendSeries()).made, 0, "made once");

    // Can't go to any of them: every date still to come, and the series.
    await ok(await rsvp(ana, dates[2]?.id as string, "not", true));
    assert.equal(await answerOf(ana.id, dates[3]?.id as string), "not");
    // Bo's place on date 1 stays his; Ana leaving the waitlist changes nothing.
    assert.equal(await answerOf(bo.id, dates[1]?.id as string), "going");

    /* Changes ------------------------------------------------------------- */

    // This date only.
    await ok(
      await call(
        "PATCH",
        `/api/admin/community/events/${dates[2]?.id}`,
        admin.cookie,
        { title: "Special guest", applyTo: "this" },
      ),
    );
    dates = await datesOf(seriesId);
    assert.equal(dates[2]?.title, "Special guest");
    assert.equal(dates[3]?.title, body.title);
    // A series change for an event that doesn't repeat is refused.
    assert.equal(
      (
        await call(
          "PATCH",
          `/api/admin/community/events/${single.id}`,
          admin.cookie,
          { title: "Nope", applyTo: "following" },
        )
      ).status,
      400,
    );
    // The last day only with the following dates.
    assert.equal(
      (
        await call(
          "PATCH",
          `/api/admin/community/events/${dates[3]?.id}`,
          admin.cookie,
          { repeatUntil: "2099-01-01" },
        )
      ).status,
      400,
    );

    // From date 4 on: a new capacity and an hour later. Date 2's own title stays.
    const four = dates[4];
    assert.ok(four);
    const moved = new Date(four.startsAt.getTime() + hour);
    await ok(
      await call(
        "PATCH",
        `/api/admin/community/events/${four.id}`,
        admin.cookie,
        {
          applyTo: "following",
          capacity: 5,
          startsAt: moved.toISOString(),
          endsAt: new Date(moved.getTime() + hour).toISOString(),
        },
      ),
    );
    dates = await datesOf(seriesId);
    for (const date of dates) {
      const after = (date.seriesIndex ?? 0) >= 4;
      assert.equal(
        date.capacity,
        after ? 5 : 1,
        `capacity of ${date.seriesIndex}`,
      );
      assert.equal(
        londonTime(date.startsAt),
        londonTime(after ? moved : first),
        `time of ${date.seriesIndex}`,
      );
    }
    assert.equal(dates[2]?.title, "Special guest");
    const [series] = await db
      .select()
      .from(schema.communityEventSeries)
      .where(eq(schema.communityEventSeries.id, seriesId));
    assert.equal(series?.anchorIndex, 4);
    assert.equal(
      (series?.template as Json | undefined)?.capacity,
      5,
      "new dates start with the change",
    );

    // Ends on date 6's day: dates after it go (nobody answered them now).
    const six = dates.find((date) => date.seriesIndex === 6);
    assert.ok(six);
    const sixDay = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/London",
    }).format(six.startsAt);
    const ended = await ok(
      await call(
        "PATCH",
        `/api/admin/community/events/${six.id}`,
        admin.cookie,
        { applyTo: "following", repeatUntil: sixDay },
      ),
    );
    assert.equal(ended.series.until, sixDay);
    dates = await datesOf(seriesId);
    assert.equal(Math.max(...dates.map((date) => date.seriesIndex ?? 0)), 6);
    assert.equal((await later.extendSeries()).made, 0, "no more after its end");
    // Made longer again: it picks up after date 6.
    await ok(
      await call(
        "PATCH",
        `/api/admin/community/events/${six.id}`,
        admin.cookie,
        { applyTo: "following", repeatUntil: null },
      ),
    );
    dates = await datesOf(seriesId);
    assert.ok(dates.some((date) => date.seriesIndex === 7));

    // A day earlier and ending on that day, in one change: date 6 is judged
    // by its new time, so it stays, and the dates after it go.
    const sixAgain = dates.find((date) => date.seriesIndex === 6);
    assert.ok(sixAgain);
    const length = sixAgain.endsAt.getTime() - sixAgain.startsAt.getTime();
    const earlier = new Date(sixAgain.startsAt.getTime() - 24 * hour);
    await ok(
      await call(
        "PATCH",
        `/api/admin/community/events/${sixAgain.id}`,
        admin.cookie,
        {
          applyTo: "following",
          startsAt: earlier.toISOString(),
          endsAt: new Date(earlier.getTime() + length).toISOString(),
          repeatUntil: new Intl.DateTimeFormat("en-CA", {
            timeZone: "Europe/London",
          }).format(earlier),
        },
      ),
    );
    dates = await datesOf(seriesId);
    assert.equal(Math.max(...dates.map((date) => date.seriesIndex ?? 0)), 6);
    assert.equal(
      dates.find((date) => date.seriesIndex === 6)?.startsAt.getTime(),
      earlier.getTime(),
    );
    // And back to its own time, with no end: the series goes on from it.
    await ok(
      await call(
        "PATCH",
        `/api/admin/community/events/${sixAgain.id}`,
        admin.cookie,
        {
          applyTo: "following",
          startsAt: sixAgain.startsAt.toISOString(),
          endsAt: sixAgain.endsAt.toISOString(),
          repeatUntil: null,
        },
      ),
    );
    dates = await datesOf(seriesId);
    assert.ok(dates.some((date) => date.seriesIndex === 7));

    /* Cancelling and deleting the following dates ------------------------- */

    const five = dates.find((date) => date.seriesIndex === 5);
    assert.ok(five);
    await ok(await rsvp(bo, five.id, "going"));
    // Bo answered date 5: deleting from there would leave him untold.
    assert.equal(
      (
        await call(
          "DELETE",
          `/api/admin/community/events/${five.id}?applyTo=following`,
          admin.cookie,
        )
      ).status,
      409,
    );
    await ok(
      await call(
        "POST",
        `/api/admin/community/events/${five.id}/cancel?applyTo=following`,
        admin.cookie,
      ),
    );
    dates = await datesOf(seriesId);
    for (const date of dates)
      assert.equal(
        !!date.cancelledAt,
        (date.seriesIndex ?? 0) >= 5,
        `cancelled ${date.seriesIndex}`,
      );
    const notices = await db
      .select()
      .from(schema.communityEventNotices)
      .where(
        and(
          eq(schema.communityEventNotices.userId, bo.id),
          eq(schema.communityEventNotices.eventId, five.id),
        ),
      );
    assert.deepEqual(
      notices.map((each) => each.kind),
      ["cancelled"],
    );
    assert.equal((await later.extendSeries()).made, 0, "cancelled: no more");
    // Now nobody's left untold: delete them. The series stays for its earlier dates.
    await ok(
      await call(
        "DELETE",
        `/api/admin/community/events/${five.id}?applyTo=following`,
        admin.cookie,
      ),
    );
    dates = await datesOf(seriesId);
    assert.deepEqual(
      dates.map((date) => date.seriesIndex),
      [0, 1, 2, 3, 4],
    );

    /* The calendar feed --------------------------------------------------- */

    await ok(await rsvp(bo, dates[0]?.id as string, "maybe", true));
    const feed = await ok(
      await call("POST", "/api/community/calendar", bo.cookie, {}),
    );
    const file = await (
      await call("GET", new URL(feed.url).pathname, undefined)
    ).text();
    for (const date of dates)
      assert.ok(file.includes(`UID:${date.id}@`), `the feed holds ${date.id}`);

    // Deleting the first date on: the whole series goes.
    await db.delete(schema.communityEventRsvps).where(
      inArray(
        schema.communityEventRsvps.eventId,
        dates.map((date) => date.id),
      ),
    );
    await ok(
      await call(
        "DELETE",
        `/api/admin/community/events/${dates[0]?.id}?applyTo=following`,
        admin.cookie,
      ),
    );
    assert.equal((await datesOf(seriesId)).length, 0);
    assert.equal(
      (
        await db
          .select()
          .from(schema.communityEventSeries)
          .where(eq(schema.communityEventSeries.id, seriesId))
      ).length,
      0,
    );
  } finally {
    if (spaceIds.length)
      await db
        .delete(schema.communitySpaces)
        .where(inArray(schema.communitySpaces.id, spaceIds));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
