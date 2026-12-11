import assert from "node:assert/strict";
import test from "node:test";
import { eventMonth } from "@repo/contracts";
import { and, createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import type { SendEmail } from "../../src/modules/auth/email.js";
import { createCommunityEvents } from "../../src/modules/community/events.js";
import { createCommunity } from "../../src/modules/community/service.js";
import { createEvents } from "../../src/modules/events/service.js";
import { eventSources } from "../../src/modules/events/sources.js";
import { testIp } from "./client-ip.js";

/*
 * Events for anyone (PRD 147, part A), against a database: an event for
 * anyone is on /events and has its page, an unlisted one only its page, a
 * space's neither; free registration with a name and an email (no
 * account), its capacity and waitlist, the same email twice making one
 * registration whose link isn't handed back; the registration's signed
 * page with the online link from 15 minutes before, cancelling there and
 * the place passing to the waitlist; a signed-in member matched by email;
 * the confirmation, reminders and a cancellation by email (to a fake
 * sender, never Resend); the calendar file without the link; the sitemap
 * while the system pages are published; and the audience switch refused
 * once someone registered.
 */

// biome-ignore lint/suspicious/noExplicitAny: a test's loose read of JSON
type Json = Record<string, any>;

const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;

test("events for anyone: listing, free registration, waitlist and emails", {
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
  const eventIds: string[] = [];
  const spaceIds: string[] = [];
  const sent: Parameters<SendEmail>[0][] = [];
  let failNext = false;
  const sendEmail: SendEmail = async (message) => {
    if (failNext) {
      failNext = false;
      throw new Error("down");
    }
    sent.push(message);
  };
  let clock = Date.now();
  const subscribed: { email: string; source: string }[] = [];
  const events = createEvents(db, {
    origin: env.APP_ORIGIN,
    siteName: "Test site",
    secret: env.BETTER_AUTH_SECRET,
    sendEmail,
    emailReady: true,
    subscribe: async (input) => {
      subscribed.push({ email: input.email, source: input.source });
    },
    now: () => new Date(clock),
  });
  const community = createCommunityEvents(db, {
    community: createCommunity(db),
    now: () => new Date(clock),
  });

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
        name: `${name} ${suffix}`,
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
      email: result.user.email as string,
    };
  }
  const at = (ms: number) => new Date(clock + ms).toISOString();
  const human = { elapsedMs: 8_000 };
  const register = (slug: string, body: Json, cookie?: string) =>
    call("POST", `/api/events/${slug}/register`, cookie, {
      ...human,
      ...body,
    });
  const emailsTo = (email: string) =>
    sent.filter((message) => message.email === email);

  try {
    const admin = await signup("admin");
    const member = await signup("member");
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, admin.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, admin.id));

    const make = async (more: Json) => {
      const made = await ok(
        await call("POST", "/api/admin/community/events", admin.cookie, {
          title: `Meetup ${suffix}`,
          summary: "Two talks, then drinks.",
          description: "An evening for **operators**.",
          startsAt: at(3 * day),
          endsAt: at(3 * day + 2 * hour),
          timeZone: "Europe/London",
          place: "hybrid",
          venueName: "The Hall",
          address: "1 High Street, London",
          meetingUrl: "https://meet.example.com/secret-room",
          category: `Meetups ${suffix}`,
          ...more,
        }),
        201,
      );
      eventIds.push(made.id);
      return made;
    };

    /* Audiences ----------------------------------------------------------- */

    // A public event needs no space, and a space's event can't be public.
    assert.equal(
      (
        await call("POST", "/api/admin/community/events", admin.cookie, {
          audience: "anyone",
          spaceId: "nope",
          title: "x",
          startsAt: at(day),
          endsAt: at(day + hour),
          timeZone: "UTC",
          place: "online",
          meetingUrl: "https://meet.example.com/x",
        })
      ).status,
      400,
    );
    const meetup = await make({
      audience: "anyone",
      slug: `meetup-${suffix}`,
      capacity: 2,
      hosts: [{ name: "Ada", line: "Founder" }],
      agenda: [{ time: "18:30", title: "Doors" }],
      faqs: [{ question: "Free?", answer: "Yes." }],
    });
    assert.equal(meetup.audience, "anyone");
    assert.equal(meetup.space, null);
    assert.equal(meetup.slug, `meetup-${suffix}`);
    // The address is made from the title when left out, and kept unique.
    const hidden = await make({ audience: "unlisted" });
    assert.match(hidden.slug, new RegExp(`^meetup-${suffix}-2$`));
    // An address another event has is refused.
    assert.equal(
      (
        await call("POST", "/api/admin/community/events", admin.cookie, {
          audience: "anyone",
          slug: `meetup-${suffix}`,
          title: "Dup",
          startsAt: at(day),
          endsAt: at(day + hour),
          timeZone: "UTC",
          place: "online",
          meetingUrl: "https://meet.example.com/x",
        })
      ).status,
      409,
    );
    await make({
      audience: "anyone",
      slug: `draft-${suffix}`,
      published: false,
    });

    // A space's event is today's: in its space, not on /events.
    const space = await ok(
      await call("POST", "/api/admin/community/spaces", admin.cookie, {
        name: "Meetups",
        slug: `meetups-${suffix}`,
        type: "discussion",
        access: { signedIn: true },
      }),
      201,
    );
    spaceIds.push(space.id);
    const spaced = await make({ audience: "space", spaceId: space.id });
    assert.equal(spaced.space.id, space.id);

    /* /events and an event's page ---------------------------------------- */

    const list = await ok(
      await call("GET", `/api/events?category=Meetups%20${suffix}`),
    );
    assert.deepEqual(
      list.upcoming.map((card: Json) => card.slug),
      [`meetup-${suffix}`],
      "only the published event for anyone is listed",
    );
    assert.ok(list.categories.includes(`Meetups ${suffix}`));
    // Filters: in person includes hybrid; another month has none.
    assert.equal(
      (
        await ok(
          await call(
            "GET",
            `/api/events?category=Meetups%20${suffix}&format=in_person`,
          ),
        )
      ).upcoming.length,
      1,
    );
    assert.equal(
      (
        await ok(
          await call(
            "GET",
            `/api/events?category=Meetups%20${suffix}&month=2001-01`,
          ),
        )
      ).upcoming.length,
      0,
    );
    assert.equal(
      (
        await ok(
          await call(
            "GET",
            `/api/events?category=Meetups%20${suffix}&month=${eventMonth(meetup.startsAt, "Europe/London")}`,
          ),
        )
      ).upcoming.length,
      1,
    );
    // Two series with one address: the second's first date takes its own.
    const weekly = {
      audience: "anyone",
      slug: `weekly-${suffix}`,
      category: `Weekly ${suffix}`,
    };
    const repeat = { every: "weekly", until: null };
    const one = await make({ ...weekly, repeat });
    const two = await make({ ...weekly, repeat });
    assert.notEqual(one.slug, two.slug);
    assert.ok(two.slug.startsWith(one.slug));
    const page = await ok(await call("GET", `/api/events/meetup-${suffix}`));
    assert.equal(page.title, `Meetup ${suffix}`);
    assert.equal(page.placesLeft, 2);
    assert.equal(page.registration.open, true);
    assert.deepEqual(page.hosts, [
      { name: "Ada", line: "Founder", photo: null },
    ]);
    assert.equal(page.venue.name, "The Hall");
    assert.ok(page.online, "hybrid is online too");
    assert.equal(page.calendar.ics, `/api/events/meetup-${suffix}/ics`);
    assert.ok(
      !JSON.stringify(page).includes("secret-room"),
      "the online link isn't on the event's page",
    );
    // Unlisted: its page, not the list. A draft: an admin's preview only.
    await ok(await call("GET", `/api/events/${hidden.slug}`));
    assert.equal(
      (await call("GET", `/api/events/draft-${suffix}`)).status,
      404,
    );
    const preview = await call(
      "GET",
      `/api/events/draft-${suffix}`,
      admin.cookie,
    );
    assert.equal(preview.status, 200);
    assert.equal(preview.headers.get("cache-control"), "private, no-store");

    // The page editor previews the Event page's design with any event that
    // has a page (PRD 155), drafts too for an admin; only the admin side
    // can ask.
    const previewPath = "/api/admin/event-pages/preview";
    assert.ok([401, 403].includes((await call("GET", previewPath)).status));
    const drafted = await ok(
      await call("GET", `${previewPath}?event=draft-${suffix}`, admin.cookie),
    );
    assert.equal(drafted.shown.event.slug, `draft-${suffix}`);
    assert.equal(drafted.shown.preview, true);
    const listed = (slug: string) =>
      drafted.events.find((event: { slug: string }) => event.slug === slug);
    assert.equal(listed(`draft-${suffix}`)?.published, false);
    assert.equal(listed(`meetup-${suffix}`)?.published, true);
    assert.equal(listed(`meetup-${suffix}`)?.past, false);
    assert.equal(listed(hidden.slug)?.published, true);
    assert.equal(listed(spaced.slug), undefined, "a space's event has no page");
    assert.ok(!JSON.stringify(drafted).includes("secret-room"));
    // Without a choice, or with one that's gone: a published event.
    for (const path of [previewPath, `${previewPath}?event=gone-${suffix}`]) {
      const fallback = await ok(await call("GET", path, admin.cookie));
      assert.equal(fallback.shown?.preview, false);
    }

    // A space's event has no public page.
    assert.equal((await call("GET", `/api/events/${spaced.slug}`)).status, 404);

    // The calendar file has the venue and the page, never the link.
    const ics = await call("GET", `/api/events/meetup-${suffix}/ics`);
    assert.equal(ics.status, 200);
    const file = await ics.text();
    assert.match(file, /BEGIN:VEVENT/);
    assert.match(file, /The Hall/);
    assert.ok(!file.includes("secret-room"));

    /* Registering --------------------------------------------------------- */

    const slug = `meetup-${suffix}`;
    // Checked: a name and an email.
    assert.equal(
      (await register(slug, { name: "", email: "x@example.com" })).status,
      400,
    );
    // A bot's quick fill is answered like any, and nothing kept.
    const bot = await ok(
      await register(slug, {
        name: "Bot",
        email: `bot-${suffix}@example.com`,
        elapsedMs: 200,
      }),
    );
    assert.deepEqual(bot, { result: "already", registration: null });

    const ana = `ana-${suffix}@example.com`;
    const first = await ok(
      await register(slug, {
        name: "Ana",
        email: ana.toUpperCase(),
        newsletter: true,
        consent: "Send me the newsletter",
      }),
    );
    assert.equal(first.result, "registered");
    assert.equal(first.registration.status, "going");
    assert.equal(first.registration.email, ana, "the email is lowercased");
    assert.equal(
      first.registration.join,
      null,
      "no link until 15 minutes before",
    );
    assert.match(
      first.registration.href,
      new RegExp(`^/events/${slug}\\?registration=`),
    );
    const anaToken = new URL(
      first.registration.href,
      "http://x",
    ).searchParams.get("registration") as string;
    // The newsletter's double opt-in, from the "event" source.
    assert.deepEqual(subscribed, []);
    // Registering through the app's own service (email not set up in the
    // test env) left the confirmation waiting; this one sends it.
    await events.tick();
    const anaMail = emailsTo(ana);
    assert.equal(anaMail.length, 1);
    assert.equal(anaMail[0]?.kind, "event");
    assert.match(anaMail[0]?.subject ?? "", /You're going to Meetup/);
    assert.ok(
      anaMail[0]?.url?.startsWith(
        `${env.APP_ORIGIN}/events/${slug}?registration=`,
      ),
    );
    assert.ok(
      JSON.stringify(anaMail[0]?.blocks).includes(`/api/events/${slug}/ics`),
      "the calendar file is linked",
    );

    // The same email again: no second registration, its link goes to it
    // again (once in ten minutes), and isn't handed back.
    const again = await ok(
      await register(slug, { name: "Someone", email: ana }),
    );
    assert.deepEqual(again, { result: "already", registration: null });
    await events.tick();
    assert.equal(emailsTo(ana).length, 2);
    await ok(await register(slug, { name: "Someone", email: ana }));
    await events.tick();
    assert.equal(emailsTo(ana).length, 2, "at most once in ten minutes");

    // Through the service with a newsletter tick: subscribed.
    const bo = `bo-${suffix}@example.com`;
    const boDone = await events.register(slug, {
      name: "Bo",
      email: bo,
      newsletter: true,
      consent: "Send me the newsletter",
      elapsedMs: 5_000,
    });
    assert.equal(boDone.registration?.status, "going");
    assert.deepEqual(subscribed, [{ email: bo, source: "event" }]);
    assert.equal(emailsTo(bo).length, 1, "the confirmation goes straight away");

    // Full: the next goes on the waitlist.
    const cy = `cy-${suffix}@example.com`;
    const cyDone = await ok(await register(slug, { name: "Cy", email: cy }));
    assert.equal(cyDone.registration.status, "waitlist");
    assert.equal(cyDone.registration.position, 1);
    await events.tick();
    assert.match(emailsTo(cy)[0]?.subject ?? "", /waitlist/);
    const full = await ok(await call("GET", `/api/events/${slug}`));
    assert.equal(full.placesLeft, 0);
    assert.equal(full.full, true);

    // A signed-in member registering with their account's email is linked,
    // once they've verified it: until then the email proves nothing.
    await db
      .update(schema.communityEvents)
      .set({ capacity: 5 })
      .where(eq(schema.communityEvents.id, meetup.id));
    const unverified = await signup("unverified");
    await ok(
      await register(
        slug,
        { name: "Someone", email: unverified.email },
        unverified.cookie,
      ),
    );
    const [unlinked] = await db
      .select()
      .from(schema.eventRegistrations)
      .where(eq(schema.eventRegistrations.email, unverified.email));
    assert.equal(unlinked?.userId, null);
    assert.deepEqual(
      await ok(
        await call("GET", `/api/events/${slug}/mine`, unverified.cookie),
      ),
      { registration: null },
    );
    await db
      .delete(schema.eventRegistrations)
      .where(eq(schema.eventRegistrations.email, unverified.email));
    await db
      .update(schema.user)
      .set({ emailVerified: true })
      .where(eq(schema.user.id, member.id));
    const mine = await ok(
      await register(
        slug,
        { name: "Member", email: member.email },
        member.cookie,
      ),
    );
    assert.equal(mine.registration.status, "going");
    const [linked] = await db
      .select()
      .from(schema.eventRegistrations)
      .where(
        and(
          eq(schema.eventRegistrations.eventId, meetup.id),
          eq(schema.eventRegistrations.email, member.email),
        ),
      );
    assert.equal(linked?.userId, member.id);
    const own = await ok(
      await call("GET", `/api/events/${slug}/mine`, member.cookie),
    );
    assert.equal(own.registration.id, linked?.id);
    assert.deepEqual(await ok(await call("GET", `/api/events/${slug}/mine`)), {
      registration: null,
    });
    await db
      .update(schema.communityEvents)
      .set({ capacity: 3 })
      .where(eq(schema.communityEvents.id, meetup.id));

    /* A registration's page ----------------------------------------------- */

    assert.equal(
      (await call("GET", `/api/event-registrations/${anaToken}x`)).status,
      404,
      "a token whose signature is wrong isn't one",
    );
    const anaPage = await ok(
      await call("GET", `/api/event-registrations/${anaToken}`),
    );
    assert.equal(anaPage.status, "going");
    assert.equal(anaPage.canCancel, true);
    // From 15 minutes before, the online link shows to who's going.
    clock += 3 * day - 10 * minute;
    const soon = await events.registration(anaToken);
    assert.equal(soon?.join, "https://meet.example.com/secret-room");
    assert.equal(
      (
        await events.registration(
          new URL(cyDone.registration.href, "http://x").searchParams.get(
            "registration",
          ) as string,
        )
      )?.join,
      null,
      "not to the waitlist",
    );
    clock -= 3 * day - 10 * minute;

    // Cancelling gives the place to the waitlist, who's told.
    sent.length = 0;
    const cancelled = await ok(
      await call("DELETE", `/api/event-registrations/${anaToken}`),
    );
    assert.equal(cancelled.status, "cancelled");
    assert.equal(cancelled.canCancel, false);
    const [cyRow] = await db
      .select()
      .from(schema.eventRegistrations)
      .where(eq(schema.eventRegistrations.email, cy));
    assert.equal(cyRow?.status, "going");
    await events.tick();
    assert.match(emailsTo(cy)[0]?.subject ?? "", /You're going/);
    assert.equal(emailsTo(ana).length, 0);
    // Cancelling twice is harmless; registering again comes back.
    await ok(await call("DELETE", `/api/event-registrations/${anaToken}`));
    const back = await ok(await register(slug, { name: "Ana", email: ana }));
    assert.equal(back.result, "registered");
    assert.equal(back.registration.status, "waitlist");

    /* Reminders, a failed send, and a cancelled event --------------------- */

    sent.length = 0;
    clock += 3 * day - 20 * hour;
    await community.remind();
    failNext = true;
    const run = await events.tick();
    assert.equal(run.failed, 1, "a failure is put back");
    await events.tick();
    const reminders = sent.filter((message) =>
      message.subject?.startsWith("Reminder:"),
    );
    assert.deepEqual(
      reminders.map((message) => message.email).sort(),
      [bo, cy, member.email].sort(),
      "the day's reminder to who's going, each once",
    );
    await community.remind();
    await events.tick();
    assert.equal(
      sent.filter((message) => message.subject?.startsWith("Reminder:")).length,
      3,
    );
    clock -= 3 * day - 20 * hour;

    // The audience can't switch between a space and public once anyone
    // registered.
    assert.equal(
      (
        await call(
          "PATCH",
          `/api/admin/community/events/${meetup.id}`,
          admin.cookie,
          { audience: "space", spaceId: space.id },
        )
      ).status,
      409,
    );
    // Admins see registrations with the attendees.
    const attendees = await ok(
      await call(
        "GET",
        `/api/admin/community/events/${meetup.id}/attendees`,
        admin.cookie,
      ),
    );
    const emails = attendees.attendees.map((row: Json) => row.email);
    assert.ok(emails.includes(bo));

    sent.length = 0;
    await ok(
      await call(
        "POST",
        `/api/admin/community/events/${meetup.id}/cancel`,
        admin.cookie,
        {},
      ),
    );
    await events.tick();
    assert.ok(
      sent.some(
        (message) =>
          message.email === bo && message.subject?.startsWith("Cancelled:"),
      ),
      "a cancellation is told to who registered",
    );
    assert.equal(
      (
        await register(slug, {
          name: "Late",
          email: `late-${suffix}@example.com`,
        })
      ).status,
      409,
    );

    /* The sitemap --------------------------------------------------------- */

    const [source] = eventSources({
      ...events,
      livePages: async () => ({
        list: {},
        events: new Map(eventIds.map((id) => [id, {}])),
        defaultEvent: true,
      }),
    });
    const entries = (await source?.entries()) ?? [];
    assert.ok(entries.some((entry) => entry.path === "/events"));
    assert.ok(entries.some((entry) => entry.path === `/events/${slug}`));
    assert.ok(
      !entries.some((entry) => entry.path === `/events/${hidden.slug}`),
      "unlisted events aren't in the sitemap",
    );
    assert.ok(
      !entries.some((entry) => entry.path === `/events/draft-${suffix}`),
    );
    const [none] = eventSources({
      ...events,
      livePages: async () => ({
        list: null,
        events: new Map(),
        defaultEvent: false,
      }),
    });
    assert.deepEqual(await none?.entries(), []);
  } finally {
    // A series' dates, made ahead, and the series.
    const series = eventIds.length
      ? await db
          .select({ id: schema.communityEvents.seriesId })
          .from(schema.communityEvents)
          .where(inArray(schema.communityEvents.id, eventIds))
      : [];
    const seriesIds = series.flatMap((row) => (row.id ? [row.id] : []));
    if (seriesIds.length) {
      await db
        .delete(schema.communityEvents)
        .where(inArray(schema.communityEvents.seriesId, seriesIds));
      await db
        .delete(schema.communityEventSeries)
        .where(inArray(schema.communityEventSeries.id, seriesIds));
    }
    if (eventIds.length)
      await db
        .delete(schema.communityEvents)
        .where(inArray(schema.communityEvents.id, eventIds));
    if (spaceIds.length)
      await db
        .delete(schema.communitySpaces)
        .where(inArray(schema.communitySpaces.id, spaceIds));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
