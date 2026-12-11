import assert from "node:assert/strict";
import test from "node:test";
import {
  eventDesignStarters,
  eventPageSlugs,
  type PageContent,
} from "@repo/contracts";
import { and, asc, createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { extendSeriesIn } from "../../src/modules/community/events.js";
import { createEventDesigns } from "../../src/modules/events/designs.js";
import { testIp } from "./client-ip.js";

/*
 * Event designs (PRD 155, part C), against a database: the Event page is
 * the first design and the default; a new design starts as a copy of the
 * default's draft (or a starting design), published; an event that chose
 * one is drawn with it at /events/<slug>, the rest with the default; a
 * draft design or a deleted one falls back to the default. Renaming,
 * duplicating, setting the default (never a draft) and deleting (never the
 * default, naming the events that move); a series' date choosing for the
 * dates after it and the ones the series adds; Admin → Pages refusing to
 * delete or duplicate a design; the demo viewer reading only, a content
 * editor and a member not at all; and each change in the audit log.
 */

// biome-ignore lint/suspicious/noExplicitAny: a test's loose read of JSON
type Json = Record<string, any>;

const hour = 60 * 60_000;
const day = 24 * hour;

test("event designs: made, chosen per event, default, deleted", {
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
  const pageIds: string[] = [];
  const installed: string[] = [];
  // The site's settings before this test, put back as they were after it:
  // no row if there was none, as later tests may count on.
  const settingsBefore = await db.select().from(schema.siteSettings);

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
    return ((await response.json()) as Json).error?.message ?? "";
  }
  async function signup(name: string, role?: string) {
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
    if (role)
      await db
        .update(schema.user)
        .set({ role })
        .where(eq(schema.user.id, result.user.id));
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    return { cookie, id: result.user.id as string };
  }
  /** The design page /events/<slug> is drawn with, as visitors get it. */
  async function drawnWith(slug: string) {
    const shown = await ok(
      await call("GET", `/api/pages?path=/events/${slug}`),
    );
    assert.equal(shown.events?.event?.slug, slug);
    return shown.page.slug as string;
  }
  const designsPath = "/api/admin/event-designs";
  /**
   * Holds a series' row, as its own "and following" change or a date it
   * adds does, until the answer's `release` is called.
   */
  async function holdSeries(id: string) {
    let release = () => {};
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    let held = () => {};
    const holding = new Promise<void>((resolve) => {
      held = resolve;
    });
    const done = db.transaction(async (tx) => {
      await tx
        .select({ id: schema.communityEventSeries.id })
        .from(schema.communityEventSeries)
        .where(eq(schema.communityEventSeries.id, id))
        .for("update");
      held();
      await released;
    });
    await holding;
    return async () => {
      release();
      await done;
    };
  }
  /** Until a statement in this database waits on a lock. */
  async function someoneWaits() {
    for (let tries = 0; tries < 250; tries++) {
      const { rows } = await pool.query<{ n: number }>(
        "select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'",
      );
      if ((rows[0]?.n ?? 0) > 0) return;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw new Error("Nothing waited on a lock");
  }

  try {
    const admin = await signup("admin", "admin");
    const viewer = await signup("viewer", "viewer");
    const editor = await signup("editor", "content-editor");
    const member = await signup("member");
    // Admin changes need a passkey sign-in in the last 15 minutes.
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(inArray(schema.session.userId, [admin.id, viewer.id]));
    await db
      .insert(schema.siteSettings)
      .values({ id: "site", designDefaults: {} })
      .onConflictDoUpdate({
        target: schema.siteSettings.id,
        set: { designDefaults: {} },
      });

    // The Event page, from the template when this database hasn't one.
    const [had] = await db
      .select({ id: schema.pages.id })
      .from(schema.pages)
      .where(eq(schema.pages.slug, eventPageSlugs.event));
    if (!had) {
      const before = await db
        .select({ id: schema.pages.id })
        .from(schema.pages)
        .where(
          inArray(schema.pages.slug, [
            eventPageSlugs.event,
            eventPageSlugs.list,
          ]),
        );
      await ok(await call("POST", "/api/admin/event-pages", admin.cookie));
      const after = await db
        .select({ id: schema.pages.id })
        .from(schema.pages)
        .where(
          inArray(schema.pages.slug, [
            eventPageSlugs.event,
            eventPageSlugs.list,
          ]),
        );
      installed.push(
        ...after
          .map((row) => row.id)
          .filter((id) => !before.some((row) => row.id === id)),
      );
    }
    const [eventPage] = await db
      .select()
      .from(schema.pages)
      .where(eq(schema.pages.slug, eventPageSlugs.event));
    assert.ok(eventPage?.publishedAt, "the Event page is published");

    const make = async (more: Json) => {
      const made = await ok(
        await call("POST", "/api/admin/community/events", admin.cookie, {
          audience: "anyone",
          title: `Night ${suffix}`,
          startsAt: new Date(Date.now() + 3 * day).toISOString(),
          endsAt: new Date(Date.now() + 3 * day + 2 * hour).toISOString(),
          timeZone: "Europe/London",
          place: "online",
          meetingUrl: "https://meet.example.com/room",
          ...more,
        }),
        201,
      );
      eventIds.push(made.id);
      return made;
    };
    const workshop = await make({ slug: `workshop-${suffix}` });
    const meetup = await make({ slug: `meetup-${suffix}` });
    const draft = await make({ slug: `draft-${suffix}`, published: false });
    assert.equal(workshop.designId, null, "an event starts on the default");

    /* Who can ------------------------------------------------------------- */

    assert.equal((await call("GET", designsPath)).status, 401);
    assert.equal((await call("GET", designsPath, member.cookie)).status, 403);
    assert.equal((await call("GET", designsPath, editor.cookie)).status, 403);
    assert.equal(
      (await call("POST", designsPath, editor.cookie, { title: "x" })).status,
      403,
    );
    // The demo viewer reads; it changes nothing.
    const viewed = await ok(await call("GET", designsPath, viewer.cookie));
    assert.ok(viewed.designs.length >= 1);
    for (const [method, path, body] of [
      ["POST", designsPath, { title: "x" }],
      ["POST", `${designsPath}/${eventPage.id}/duplicate`, undefined],
      ["PATCH", `${designsPath}/${eventPage.id}`, { title: "x" }],
      ["PUT", `${designsPath}/${eventPage.id}/default`, undefined],
      ["DELETE", `${designsPath}/${eventPage.id}`, undefined],
      [
        "PUT",
        `/api/admin/events/${workshop.id}/design`,
        { designId: eventPage.id },
      ],
    ] as const)
      assert.equal(
        (await call(method, path, viewer.cookie, body)).status,
        403,
        `${method} ${path}`,
      );

    /* The list ------------------------------------------------------------ */

    let list = await ok(await call("GET", designsPath, admin.cookie));
    const first = list.designs[0];
    assert.equal(first.id, eventPage.id, "the Event page is first");
    assert.equal(first.isDefault, true, "and the default");
    assert.ok(list.following >= 3, "events without a design follow it");
    assert.ok(Array.isArray(list.starters));
    assert.equal(await drawnWith(workshop.slug), eventPageSlugs.event);

    /* Made, chosen, drawn ------------------------------------------------- */

    const big = await ok(
      await call("POST", designsPath, admin.cookie, {
        title: `Big date ${suffix}`,
      }),
    );
    pageIds.push(big.id);
    assert.equal(big.slug, `events/event/big-date-${suffix}`);
    const [bigRow] = await db
      .select()
      .from(schema.pages)
      .where(eq(schema.pages.id, big.id));
    assert.ok(bigRow?.publishedAt, "a new design is published");
    assert.deepEqual(
      bigRow?.content,
      eventPage.content,
      "it starts as the default's draft",
    );
    // A starting design that isn't offered.
    assert.equal(
      (
        await call("POST", designsPath, admin.cookie, {
          title: "x",
          starter: `nope-${suffix}`,
        })
      ).status,
      400,
    );
    // The same name again gets its own address.
    const again = await ok(
      await call("POST", designsPath, admin.cookie, {
        title: `Big date ${suffix}`,
      }),
    );
    pageIds.push(again.id);
    assert.equal(again.slug, `events/event/big-date-${suffix}-2`);

    const chosen = await ok(
      await call(
        "PUT",
        `/api/admin/events/${workshop.id}/design`,
        admin.cookie,
        {
          designId: big.id,
        },
      ),
    );
    assert.deepEqual(chosen, { designId: big.id, dates: 1 });
    assert.equal(await drawnWith(workshop.slug), big.slug);
    assert.equal(
      await drawnWith(meetup.slug),
      eventPageSlugs.event,
      "the others show the default",
    );
    // A draft event's preview is drawn with its design too.
    await ok(
      await call("PUT", `/api/admin/events/${draft.id}/design`, admin.cookie, {
        designId: big.id,
      }),
    );
    const preview = await ok(
      await call("GET", `/api/pages?path=/events/${draft.slug}`, admin.cookie),
    );
    assert.equal(preview.page.slug, big.slug);
    assert.equal(
      (await call("GET", `/api/pages?path=/events/${draft.slug}`)).status,
      404,
      "and nobody else's",
    );
    // The admin's view of the event says which.
    const admins = await ok(
      await call("GET", "/api/admin/community/events", admin.cookie),
    );
    assert.equal(
      admins.events.find((event: Json) => event.id === workshop.id)?.designId,
      big.id,
    );
    list = await ok(await call("GET", designsPath, admin.cookie));
    const listed = (id: string) =>
      list.designs.find((design: Json) => design.id === id);
    assert.deepEqual(
      listed(big.id).events.map((event: Json) => event.id),
      [workshop.id, draft.id],
    );
    // The demo viewer reads the list without the events' words, and
    // previews designs with the sample event.
    const masked = await ok(await call("GET", designsPath, viewer.cookie));
    const maskedBig = masked.designs.find(
      (design: Json) => design.id === big.id,
    );
    assert.deepEqual(
      maskedBig.events.map((event: Json) => event.id),
      [workshop.id, draft.id],
    );
    assert.ok(!JSON.stringify(masked).includes(workshop.title));
    const viewerPreview = await ok(
      await call(
        "GET",
        `/api/admin/event-pages/preview?event=${workshop.slug}`,
        viewer.cookie,
      ),
    );
    assert.equal(viewerPreview.shown, null);
    assert.equal(viewerPreview.hidden, true);
    assert.ok(!JSON.stringify(viewerPreview).includes(workshop.title));
    // An empty id is no design: refused, not a database error.
    assert.equal(
      (
        await call(
          "PUT",
          `/api/admin/events/${meetup.id}/design`,
          admin.cookie,
          { designId: "" },
        )
      ).status,
      400,
    );
    // Only pages that are designs can be chosen, and only for an event.
    const [other] = await db
      .select({ id: schema.pages.id })
      .from(schema.pages)
      .where(eq(schema.pages.slug, eventPageSlugs.list));
    if (other)
      assert.equal(
        (
          await call(
            "PUT",
            `/api/admin/events/${meetup.id}/design`,
            admin.cookie,
            { designId: other.id },
          )
        ).status,
        400,
      );
    assert.equal(
      (
        await call(
          "PUT",
          `/api/admin/events/nope-${suffix}/design`,
          admin.cookie,
          {
            designId: null,
          },
        )
      ).status,
      404,
    );

    /* The sitemap, search and design SEO/access flags --------------------- */

    const foundPaths = async (q: string) =>
      (
        await ok(
          await call("GET", `/api/site/search?q=${encodeURIComponent(q)}`),
        )
      ).results.map((result: Json) => result.path) as string[];
    const sitemap = async () => (await call("GET", "/sitemap.xml")).text();
    // Base Event page unpublished with no named default: an event on its own
    // published design is still listed in the sitemap and found by search;
    // one on the unpublished default answers 404 and stays out.
    await ok(
      await call(
        "POST",
        `/api/admin/pages/${eventPage.id}/unpublish`,
        admin.cookie,
      ),
    );
    try {
      assert.equal(
        (await call("GET", `/api/pages?path=/events/${meetup.slug}`)).status,
        404,
      );
      assert.equal(await drawnWith(workshop.slug), big.slug);
      const xml = await sitemap();
      assert.match(xml, new RegExp(`/events/${workshop.slug}<`));
      assert.doesNotMatch(xml, new RegExp(`/events/${meetup.slug}<`));
      const hits = await foundPaths(workshop.title);
      assert.ok(
        hits.includes(`/events/${workshop.slug}`),
        "event on its own published design is found by search",
      );
      assert.ok(
        !hits.includes(`/events/${meetup.slug}`),
        "event on the unpublished default isn't found by search",
      );
    } finally {
      await ok(
        await call(
          "POST",
          `/api/admin/pages/${eventPage.id}/publish`,
          admin.cookie,
        ),
      );
    }

    // Design page flags (noindex, leave out of site search, password) apply
    // to events drawn with that design, not to events on another design.
    const updateDesign = async (body: Json) => {
      await ok(
        await call("PATCH", `/api/admin/pages/${big.id}`, admin.cookie, body),
      );
      await ok(
        await call("POST", `/api/admin/pages/${big.id}/publish`, admin.cookie),
      );
    };
    await updateDesign({ noindex: true });
    try {
      const xml = await sitemap();
      assert.doesNotMatch(xml, new RegExp(`/events/${workshop.slug}<`));
      assert.match(xml, new RegExp(`/events/${meetup.slug}<`));
      const served = await ok(
        await call("GET", `/api/pages?path=/events/${workshop.slug}`),
      );
      assert.equal(served.page.noindex, true);
      assert.ok(
        (await foundPaths(workshop.title)).includes(`/events/${workshop.slug}`),
        "noindex alone keeps site search working",
      );

      await updateDesign({ noindex: false, inSiteSearch: false });
      assert.match(await sitemap(), new RegExp(`/events/${workshop.slug}<`));
      const afterUnsearched = await foundPaths(workshop.title);
      assert.ok(
        !afterUnsearched.includes(`/events/${workshop.slug}`),
        "leave-out-of-search design hides its events from site search",
      );
      assert.ok(
        afterUnsearched.includes(`/events/${meetup.slug}`),
        "events on another design stay searchable",
      );

      await updateDesign({ noindex: false, inSiteSearch: true });
      const password = `vip-pass-${suffix}`;
      await ok(
        await call("PUT", `/api/admin/pages/${big.id}/password`, admin.cookie, {
          password,
        }),
      );
      try {
        assert.doesNotMatch(
          await sitemap(),
          new RegExp(`/events/${workshop.slug}<`),
          "password-protected design keeps its events out of the sitemap",
        );
        assert.ok(
          !(await foundPaths(workshop.title)).includes(
            `/events/${workshop.slug}`,
          ),
          "password-protected design keeps its events out of site search",
        );
        const lockedRes = await call(
          "GET",
          `/api/pages?path=/events/${workshop.slug}`,
        );
        assert.equal(
          lockedRes.headers.get("cache-control"),
          "private, no-store",
        );
        const locked = await ok(lockedRes);
        assert.equal(locked.locked, true);
        assert.equal(locked.page.noindex, true);
        assert.equal(
          locked.events,
          undefined,
          "locked event design doesn't leak event data before unlock",
        );
        // Wrong password refused; right password sets the cookie and opens it.
        assert.equal(
          (
            await call("POST", "/api/pages/unlock", undefined, {
              path: `/events/${workshop.slug}`,
              password: "wrong-password",
            })
          ).status,
          400,
        );
        const unlocked = await call("POST", "/api/pages/unlock", undefined, {
          path: `/events/${workshop.slug}`,
          password,
        });
        assert.equal(unlocked.status, 204);
        const passCookie = unlocked.headers.get("set-cookie")?.split(";")[0];
        assert.ok(passCookie, "unlock sets the design's pass cookie");
        const opened = await ok(
          await call(
            "GET",
            `/api/pages?path=/events/${workshop.slug}`,
            passCookie,
          ),
        );
        assert.equal(opened.locked, undefined);
        assert.equal(opened.events?.event?.slug, workshop.slug);
        assert.equal(opened.page.noindex, true);
      } finally {
        await ok(
          await call(
            "PUT",
            `/api/admin/pages/${big.id}/password`,
            admin.cookie,
            { password: null },
          ),
        );
      }
    } finally {
      await updateDesign({ noindex: false, inSiteSearch: true });
    }

    /* A draft design ------------------------------------------------------ */

    await ok(
      await call("POST", `/api/admin/pages/${big.id}/unpublish`, admin.cookie),
    );
    assert.equal(
      await drawnWith(workshop.slug),
      eventPageSlugs.event,
      "a draft design's events show the default",
    );
    assert.match(
      await refused(
        await call("PUT", `${designsPath}/${big.id}/default`, admin.cookie),
        400,
      ),
      /draft/,
    );
    await ok(
      await call(
        "POST",
        `/api/admin/pages/${big.id}/publish`,
        admin.cookie,
        {},
      ),
    );
    assert.equal(await drawnWith(workshop.slug), big.slug);

    /* Renamed, duplicated, default ---------------------------------------- */

    list = await ok(
      await call("PATCH", `${designsPath}/${big.id}`, admin.cookie, {
        title: `Workshop look ${suffix}`,
      }),
    );
    assert.equal(listed(big.id).title, `Workshop look ${suffix}`);
    const [renamed] = await db
      .select({ published: schema.pages.published })
      .from(schema.pages)
      .where(eq(schema.pages.id, big.id));
    assert.equal(
      (renamed?.published as Json | null)?.title,
      `Workshop look ${suffix}`,
      "the live copy's name too",
    );
    const copy = await ok(
      await call("POST", `${designsPath}/${big.id}/duplicate`, admin.cookie),
    );
    pageIds.push(copy.id);
    assert.equal(copy.title, `Workshop look ${suffix} (copy)`);
    assert.match(copy.slug, /^events\/event\//);

    list = await ok(
      await call("PUT", `${designsPath}/${again.id}/default`, admin.cookie),
    );
    assert.equal(list.designs[0].id, again.id, "the default is first");
    assert.equal(listed(eventPage.id).isDefault, false);
    assert.equal(
      await drawnWith(meetup.slug),
      again.slug,
      "events on Default follow the new default",
    );
    assert.equal(await drawnWith(workshop.slug), big.slug, "a choice holds");
    assert.match(
      await refused(
        await call("DELETE", `${designsPath}/${again.id}`, admin.cookie),
        400,
      ),
      /default/,
    );
    // The Event page stays, the default or not: events fall back to it.
    assert.match(
      await refused(
        await call("DELETE", `${designsPath}/${eventPage.id}`, admin.cookie),
        400,
      ),
      /Event page/,
    );
    // A default unpublished stops being it: the Event page is, in the
    // admin as on the site, and the draft can go.
    await ok(
      await call(
        "POST",
        `/api/admin/pages/${again.id}/unpublish`,
        admin.cookie,
      ),
    );
    list = await ok(await call("GET", designsPath, admin.cookie));
    assert.equal(listed(eventPage.id).isDefault, true);
    assert.equal(listed(again.id).isDefault, false);
    assert.equal(await drawnWith(meetup.slug), eventPageSlugs.event);
    await ok(await call("DELETE", `${designsPath}/${again.id}`, admin.cookie));
    const [settings] = await db
      .select({ defaults: schema.siteSettings.designDefaults })
      .from(schema.siteSettings)
      .where(eq(schema.siteSettings.id, "site"));
    assert.equal(settings?.defaults.event, undefined, "its name goes too");
    await ok(
      await call("PUT", `${designsPath}/${eventPage.id}/default`, admin.cookie),
    );

    /* Admin → Pages sends you to Designs ---------------------------------- */

    assert.match(
      await refused(
        await call("DELETE", `/api/admin/pages/${big.id}`, admin.cookie),
        400,
      ),
      /Designs/,
    );
    assert.match(
      await refused(
        await call(
          "POST",
          `/api/admin/pages/${big.id}/duplicate`,
          admin.cookie,
        ),
        400,
      ),
      /Designs/,
    );

    /* A series ------------------------------------------------------------ */

    const weekly = await make({
      slug: `weekly-${suffix}`,
      repeat: { every: "weekly" },
    });
    const seriesId = weekly.series.id as string;
    const datesOf = () =>
      db
        .select({
          id: schema.communityEvents.id,
          designId: schema.communityEvents.designId,
          startsAt: schema.communityEvents.startsAt,
        })
        .from(schema.communityEvents)
        .where(eq(schema.communityEvents.seriesId, seriesId))
        .orderBy(asc(schema.communityEvents.seriesIndex));
    let dates = await datesOf();
    eventIds.push(...dates.map((date) => date.id));
    assert.ok(dates.length >= 3);
    const third = dates[2];
    assert.ok(third);
    const series = await ok(
      await call("PUT", `/api/admin/events/${third.id}/design`, admin.cookie, {
        designId: copy.id,
        following: true,
      }),
    );
    assert.equal(series.dates, dates.length - 2);
    dates = await datesOf();
    assert.deepEqual(
      dates.map((date) => date.designId),
      dates.map((_, index) => (index < 2 ? null : copy.id)),
      "this date and the ones after it",
    );
    const [seriesRow] = await db
      .select({ designId: schema.communityEventSeries.designId })
      .from(schema.communityEventSeries)
      .where(eq(schema.communityEventSeries.id, seriesId));
    assert.equal(seriesRow?.designId, copy.id);
    // The dates the series adds later take it too.
    const last = dates.at(-1);
    assert.ok(last);
    await db.transaction((tx) =>
      extendSeriesIn(tx, seriesId, new Date(last.startsAt.getTime() - hour)),
    );
    const added = (await datesOf()).filter(
      (date) => !dates.some((known) => known.id === date.id),
    );
    eventIds.push(...added.map((date) => date.id));
    assert.ok(added.length > 0, "the series added dates");
    for (const date of added) assert.equal(date.designId, copy.id);
    // One date on its own leaves the rest.
    await ok(
      await call("PUT", `/api/admin/events/${third.id}/design`, admin.cookie, {
        designId: null,
      }),
    );
    const [thirdNow] = (await datesOf()).filter((date) => date.id === third.id);
    assert.equal(thirdNow?.designId, null);
    // The series before its dates, as its own "and following" change and
    // the dates it adds take them: waiting on the series, a choice holds
    // none of its dates.
    {
      const release = await holdSeries(seriesId);
      try {
        const choosing = call(
          "PUT",
          `/api/admin/events/${third.id}/design`,
          admin.cookie,
          { designId: copy.id, following: true },
        );
        await someoneWaits();
        await db.transaction((tx) =>
          tx
            .select({ id: schema.communityEvents.id })
            .from(schema.communityEvents)
            .where(eq(schema.communityEvents.id, third.id))
            .for("update", { noWait: true }),
        );
        await release();
        await ok(await choosing);
      } finally {
        await release();
      }
    }
    // Dates already past stay as they were: "and following" is this date
    // and the ones still to come.
    const [pastFirst, pastSecond] = await datesOf();
    assert.ok(pastFirst && pastSecond);
    for (const [date, ago] of [
      [pastFirst, 2 * day],
      [pastSecond, day],
    ] as const)
      await db
        .update(schema.communityEvents)
        .set({
          startsAt: new Date(Date.now() - ago),
          endsAt: new Date(Date.now() - ago + hour),
        })
        .where(eq(schema.communityEvents.id, date.id));
    const fromPast = await ok(
      await call(
        "PUT",
        `/api/admin/events/${pastFirst.id}/design`,
        admin.cookie,
        { designId: copy.id, following: true },
      ),
    );
    dates = await datesOf();
    assert.equal(fromPast.dates, dates.length - 1);
    assert.deepEqual(
      dates.map((date) => date.designId),
      dates.map((_, index) => (index === 1 ? null : copy.id)),
      "this past date and the ones to come, not the past one after it",
    );

    /* Deleted ------------------------------------------------------------- */

    const deleted = await ok(
      await call("DELETE", `${designsPath}/${big.id}`, admin.cookie),
    );
    assert.deepEqual(
      deleted.moved.map((event: Json) => event.id),
      [workshop.id, draft.id],
      "it names the events that move",
    );
    assert.equal(deleted.moved[0].title, workshop.title);
    const [moved] = await db
      .select({ designId: schema.communityEvents.designId })
      .from(schema.communityEvents)
      .where(eq(schema.communityEvents.id, workshop.id));
    assert.equal(moved?.designId, null, "they're on Default now");
    assert.equal(await drawnWith(workshop.slug), eventPageSlugs.event);
    assert.equal(
      (await call("DELETE", `${designsPath}/${big.id}`, admin.cookie)).status,
      404,
    );
    // Gone: choosing it is refused.
    assert.equal(
      (
        await call(
          "PUT",
          `/api/admin/events/${meetup.id}/design`,
          admin.cookie,
          {
            designId: big.id,
          },
        )
      ).status,
      400,
    );
    // The series' design goes with its page. The delete holds the series
    // before the page: a series adding a date with it holds the series and
    // then needs the page, so the other way round they'd wait in a circle.
    const onCopy = (await datesOf()).filter(
      (date) => date.designId === copy.id,
    );
    assert.ok(onCopy.length > 0);
    let copyDeleted: Json = {};
    {
      const release = await holdSeries(seriesId);
      try {
        const deleting = call(
          "DELETE",
          `${designsPath}/${copy.id}`,
          admin.cookie,
        );
        await someoneWaits();
        await db.transaction((tx) =>
          tx
            .select({ id: schema.pages.id })
            .from(schema.pages)
            .where(eq(schema.pages.id, copy.id))
            .for("key share", { noWait: true }),
        );
        await release();
        copyDeleted = await ok(await deleting);
      } finally {
        await release();
      }
    }
    assert.deepEqual(
      copyDeleted.moved.map((event: Json) => event.id),
      [...onCopy]
        .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())
        .map((date) => date.id),
      "the dates it moved, soonest first",
    );
    const [seriesAfter] = await db
      .select({ designId: schema.communityEventSeries.designId })
      .from(schema.communityEventSeries)
      .where(eq(schema.communityEventSeries.id, seriesId));
    assert.equal(seriesAfter?.designId, null);

    /* The audit log ------------------------------------------------------- */

    const logged = await db
      .select({
        action: schema.auditLog.action,
        targetId: schema.auditLog.targetId,
      })
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.actorId, admin.id),
          inArray(schema.auditLog.action, [
            "events.design_created",
            "events.design_duplicated",
            "events.design_renamed",
            "events.design_default_set",
            "events.design_deleted",
            "events.design_chosen",
          ]),
        ),
      );
    const actions = new Set(logged.map((row) => row.action));
    assert.equal(actions.size, 6, [...actions].join(", "));
    assert.ok(
      logged.some(
        (row) =>
          row.action === "events.design_deleted" && row.targetId === big.id,
      ),
    );
    assert.ok(
      logged.some(
        (row) =>
          row.action === "events.design_chosen" && row.targetId === workshop.id,
      ),
    );

    /* A copy keeps its page settings -------------------------------------- */

    const settingsOf = async (id: string) => {
      const [row] = await db
        .select({
          headCode: schema.pages.headCode,
          shareImage: schema.pages.shareImage,
          noindex: schema.pages.noindex,
          inSiteSearch: schema.pages.inSiteSearch,
          passwordHash: schema.pages.passwordHash,
          access: schema.pages.access,
        })
        .from(schema.pages)
        .where(eq(schema.pages.id, id));
      assert.ok(row);
      return row;
    };
    const eventPageSettings = await settingsOf(eventPage.id);
    const gated = {
      headCode: `<meta name="x-${suffix}" content="1">`,
      shareImage: `https://example.com/${suffix}.png`,
      noindex: true,
      inSiteSearch: false,
      passwordHash: `hash-${suffix}`,
      access: { rule: null, paywall: null, visible: 2 },
    };
    try {
      await db
        .update(schema.pages)
        .set(gated)
        .where(eq(schema.pages.id, eventPage.id));
      const fromDefault = await ok(
        await call("POST", designsPath, admin.cookie, {
          title: `Gated ${suffix}`,
        }),
      );
      pageIds.push(fromDefault.id);
      assert.deepEqual(
        await settingsOf(fromDefault.id),
        gated,
        "a new design keeps the default's",
      );
      const gatedCopy = await ok(
        await call(
          "POST",
          `${designsPath}/${fromDefault.id}/duplicate`,
          admin.cookie,
        ),
      );
      pageIds.push(gatedCopy.id);
      assert.deepEqual(
        await settingsOf(gatedCopy.id),
        gated,
        "a copy keeps its design's",
      );
      // A starting design brings its own layers, and the default's settings:
      // events moved onto it stay behind the password, out of search.
      const fromStarter = await ok(
        await call("POST", designsPath, admin.cookie, {
          title: `Workshop ${suffix}`,
          starter: "workshop",
        }),
      );
      pageIds.push(fromStarter.id);
      assert.deepEqual(
        await settingsOf(fromStarter.id),
        gated,
        "a starting design takes the default's",
      );
      const [starterPage] = await db
        .select({ description: schema.pages.description })
        .from(schema.pages)
        .where(eq(schema.pages.id, fromStarter.id));
      assert.equal(
        starterPage?.description,
        eventDesignStarters.find((each) => each.id === "workshop")?.description,
        "with the workshop's own layers and description",
      );
    } finally {
      await db
        .update(schema.pages)
        .set(eventPageSettings)
        .where(eq(schema.pages.id, eventPage.id));
    }

    /* A starting design --------------------------------------------------- */

    const content = {
      ROOT: {
        type: { resolvedName: "Container" },
        isCanvas: true,
        props: {},
        displayName: "Page",
        custom: {},
        hidden: false,
        nodes: [],
        linkedNodes: {},
        parent: null,
      },
    } as unknown as PageContent;
    const made: Json[] = [];
    const designs = createEventDesigns(db, {
      starters: [
        { id: "plain", name: "Plain", description: "Nothing yet", content },
      ],
    });
    assert.deepEqual((await designs.list()).starters, [
      { id: "plain", name: "Plain", description: "Nothing yet" },
    ]);
    const fake = {
      async create(_actor: string, input: Json, draftOf: Json) {
        made.push({ ...input, ...draftOf });
        return { id: "x", slug: input.slug, title: input.title };
      },
      async publish() {},
      async remove() {},
    } as unknown as Parameters<typeof designs.create>[0];
    await designs.create(fake, admin.id, {
      title: `Plain ${suffix}`,
      starter: "plain",
    });
    assert.equal(made[0]?.slug, `events/event/plain-${suffix}`);
    assert.equal(made[0]?.content, content);
    assert.equal(made[0]?.description, "Nothing yet");
    // A publish that fails takes its draft with it, so a retry gets the name.
    const removed: string[] = [];
    const failing = {
      ...fake,
      async publish() {
        throw new Error("not approved");
      },
      async remove(id: string) {
        removed.push(id);
      },
    } as unknown as Parameters<typeof designs.create>[0];
    await assert.rejects(
      designs.create(failing, admin.id, {
        title: `Plain ${suffix}`,
        starter: "plain",
      }),
      /not approved/,
    );
    assert.deepEqual(removed, ["x"]);
  } finally {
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
    const created = [...pageIds, ...installed];
    if (created.length)
      await db.delete(schema.pages).where(inArray(schema.pages.id, created));
    await db.delete(schema.siteSettings);
    if (settingsBefore.length)
      await db.insert(schema.siteSettings).values(settingsBefore);
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
