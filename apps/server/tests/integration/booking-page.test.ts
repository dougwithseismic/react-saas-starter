import assert from "node:assert/strict";
import test from "node:test";
import {
  bookingPageSlugs,
  siteTemplate,
  templateContent,
} from "@repo/contracts";
import { createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { testIp } from "./client-ip.js";

/*
 * A booking type's page drawn from the site's Booking type page (PRD 156,
 * part D), against a database: until that page is published, /book/<slug>
 * is the app's own (the pages API has nothing there); once it is, the
 * pages API answers an open type's address with the page and the type, its
 * host named from the account with the hours' notify email and how it
 * meets read from its link, never the link. A hidden type is a preview
 * only an admin sees; an unknown one is not found. The editor's preview
 * is for admins and content editors only: an admin's lists every type,
 * hidden ones too, a content editor's only the open ones, and the demo
 * viewer gets the sample with titles and addresses masked.
 */

// biome-ignore lint/suspicious/noExplicitAny: a test's loose read of JSON
type Json = Record<string, any>;

const everyDay = Object.fromEntries(
  ["1", "2", "3", "4", "5", "6", "7"].map((weekday) => [
    weekday,
    [{ start: "09:00", end: "17:00" }],
  ]),
);

test("booking type page: drawn from its system page, previewed in the editor", {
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
  const auth = createAuth(db, env);
  const app = createApp(db, auth, env);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
  const users: string[] = [];
  let pageId: string | null = null;
  const [storeBefore] = await db.select().from(schema.storeSettings);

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
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    if (role) {
      await db
        .update(schema.user)
        .set({ role })
        .where(eq(schema.user.id, result.user.id));
      await db
        .update(schema.session)
        .set({ passkeyVerifiedAt: new Date() })
        .where(eq(schema.session.userId, result.user.id));
    }
    return { cookie, id: result.user.id as string };
  }
  async function wipe() {
    await db.delete(schema.bookings);
    await db.delete(schema.bookingCredits);
    await db.delete(schema.bookingPackages);
    await db.delete(schema.bookingTypes);
    await db.delete(schema.bookingTimeOff);
    await db.delete(schema.bookingSettings);
  }
  const drawn = (slug: string, cookie?: string) =>
    call("GET", `/api/pages?path=/book/${slug}`, cookie);

  try {
    await wipe();
    await db.delete(schema.storeSettings);
    await db.insert(schema.storeSettings).values({
      id: "store",
      currency: "GBP",
      pricesIncludeTax: true,
      shippingZones: [],
    });
    const admin = await signup("booking-page-admin", "admin");
    const editor = await signup("booking-page-editor", "content-editor");
    const viewer = await signup("booking-page-viewer", "viewer");
    const member = await signup("booking-page-member");

    // The host: the account with the hours' notify email.
    await ok(
      await call("PUT", "/api/admin/bookings/availability", admin.cookie, {
        timeZone: "Europe/London",
        weekly: everyDay,
        notifyEmail: `booking-page-admin-${suffix}@example.com`,
      }),
    );
    const intro = await ok(
      await call("POST", "/api/admin/bookings/types", admin.cookie, {
        title: `Intro call ${suffix}`,
        description: "Thirty minutes to talk it through.",
        minutes: 30,
        price: 0,
        meetingUrl: "https://us02web.zoom.us/j/123456",
      }),
    );
    const secret = await ok(
      await call("POST", "/api/admin/bookings/types", admin.cookie, {
        title: `Secret session ${suffix}`,
        minutes: 60,
        price: 0,
      }),
    );
    await ok(
      await call(
        "PATCH",
        `/api/admin/bookings/types/${secret.id}`,
        admin.cookie,
        { title: secret.title, minutes: 60, price: 0, status: "hidden" },
      ),
    );

    // Until the Booking type page is published, the app draws the page.
    const [had] = await db
      .select({ id: schema.pages.id, publishedAt: schema.pages.publishedAt })
      .from(schema.pages)
      .where(eq(schema.pages.slug, bookingPageSlugs.type));
    if (!had) {
      assert.equal((await drawn(intro.slug)).status, 404);
      const bookingTypePage = siteTemplate.find(
        (page) => page.slug === bookingPageSlugs.type,
      );
      assert.ok(bookingTypePage, "the template has the Booking type page");
      const content = templateContent(bookingTypePage, {
        sampleSections: true,
      });
      pageId = `page_booking_${suffix}`;
      await db.insert(schema.pages).values({
        id: pageId,
        slug: bookingTypePage.slug,
        title: bookingTypePage.title,
        description: bookingTypePage.description ?? "",
        content,
        published: {
          title: bookingTypePage.title,
          description: bookingTypePage.description ?? "",
          content,
        },
        publishedAt: new Date(),
      });
    } else assert.ok(had.publishedAt, "the Booking type page is published");

    /* A visitor ----------------------------------------------------------- */

    const response = await drawn(intro.slug);
    // Booking pages were never indexed.
    assert.equal(response.headers.get("x-robots-tag"), "noindex");
    const shown = await ok(response);
    assert.equal(shown.page.slug, bookingPageSlugs.type);
    assert.equal(shown.path, `/book/${intro.slug}`);
    assert.equal(shown.booking.type.slug, intro.slug);
    assert.equal(shown.booking.type.title, intro.title);
    assert.equal(shown.booking.currency, "GBP");
    assert.equal(shown.booking.meeting, "Zoom");
    assert.equal(shown.booking.host?.name, `booking-page-admin ${suffix}`);
    assert.equal(shown.booking.preview, undefined);
    // The meeting link goes to bookers alone, by email.
    assert.ok(!JSON.stringify(shown).includes("zoom.us"));
    // The same address with a trailing slash or capitals.
    assert.equal(
      (await ok(await drawn(`${intro.slug.toUpperCase()}/`))).booking.type.slug,
      intro.slug,
    );
    // A hidden type or none at all: not found, for visitors and members.
    assert.equal((await drawn(secret.slug)).status, 404);
    assert.equal((await drawn(secret.slug, member.cookie)).status, 404);
    assert.equal((await drawn(`nope-${suffix}`)).status, 404);
    // An admin sees a hidden one as a preview.
    const preview = await ok(await drawn(secret.slug, admin.cookie));
    assert.equal(preview.booking.type.slug, secret.slug);
    assert.equal(preview.booking.preview, true);
    assert.equal(preview.booking.meeting, "");
    // A notify email that's no one's: the host is whoever last saved the
    // hours (asserted below).
    await ok(
      await call("PUT", "/api/admin/bookings/availability", admin.cookie, {
        timeZone: "Europe/London",
        weekly: everyDay,
        notifyEmail: `nobody-${suffix}@example.com`,
      }),
    );
    assert.equal(
      (await ok(await drawn(intro.slug))).booking.host?.name,
      `booking-page-admin ${suffix}`,
    );

    /* The editor's preview ------------------------------------------------ */

    const previewPath = "/api/admin/bookings/page-preview";
    assert.equal((await call("GET", previewPath)).status, 401);
    assert.equal((await call("GET", previewPath, member.cookie)).status, 403);
    const first = await ok(await call("GET", previewPath, admin.cookie));
    const statusOf = (slug: string) =>
      first.items.find((item: Json) => item.slug === slug)?.status;
    assert.equal(statusOf(intro.slug), "active");
    assert.equal(statusOf(secret.slug), "hidden");
    // Without a choice: the first open one.
    assert.equal(first.shown?.type.slug, intro.slug);
    const chosen = await ok(
      await call("GET", `${previewPath}?type=${secret.slug}`, admin.cookie),
    );
    assert.equal(chosen.shown?.type.slug, secret.slug);
    assert.equal(chosen.shown?.preview, true);
    assert.equal(
      (await ok(await call("GET", `${previewPath}?type=nope`, admin.cookie)))
        .shown,
      null,
    );
    // A content editor designs the page too, with the open types only: a
    // hidden one is neither listed nor shown, even asked for.
    const edited = await ok(await call("GET", previewPath, editor.cookie));
    assert.equal(edited.shown?.type.slug, intro.slug);
    assert.ok(edited.items.some((item: Json) => item.slug === intro.slug));
    assert.ok(
      !JSON.stringify(edited).includes(secret.slug),
      "no hidden type listed",
    );
    const asked = await ok(
      await call("GET", `${previewPath}?type=${secret.slug}`, editor.cookie),
    );
    assert.equal(asked.shown, null);
    assert.ok(!JSON.stringify(asked).includes(secret.title));
    // The demo viewer designs with the sample: no real type's name or
    // address.
    const masked = await ok(
      await call("GET", `${previewPath}?type=${intro.slug}`, viewer.cookie),
    );
    assert.equal(masked.shown, null);
    const words = JSON.stringify(masked);
    for (const type of [intro, secret]) {
      assert.ok(!words.includes(type.title), type.title);
      assert.ok(!words.includes(type.slug), type.slug);
    }
    // Listed by id, and the hidden one not at all.
    assert.ok(masked.items.some((item: Json) => item.slug === intro.id));
    assert.ok(!words.includes(secret.id));
  } finally {
    await wipe();
    if (pageId)
      await db.delete(schema.pages).where(eq(schema.pages.id, pageId));
    await db.delete(schema.storeSettings);
    if (storeBefore) await db.insert(schema.storeSettings).values(storeBefore);
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
