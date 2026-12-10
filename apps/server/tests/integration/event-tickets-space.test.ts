import assert from "node:assert/strict";
import test from "node:test";
import { createDatabase, eq, inArray, schema, sql } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { createCommunity } from "../../src/modules/community/service.js";
import { createPublicEvents } from "../../src/modules/events/public.js";
import { testIp } from "./client-ip.js";

/*
 * A members' tier for a space's members (PRD 147, part B2b), on the app
 * as the server runs it: index.ts makes the events itself, with the
 * community it ticks, and hands them to the app. Made that way, a member
 * who reads the space buys and one who doesn't is refused. (Made without
 * the community, every member was refused, and the tests that let the app
 * make its own events didn't see it.)
 */

// biome-ignore lint/suspicious/noExplicitAny: JSON from the API
type Json = any;

const hour = 3_600_000;
const day = 24 * hour;

test("event tickets: a space's members' tier on the server's own events", {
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
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
  const auth = createAuth(db, env);
  // As index.ts does: one community with no timers, and the events made
  // from it, given to the app.
  const publicEvents = createPublicEvents(db, env, {
    subscribe: async () => undefined,
    gateway: () => null,
    siteTitle: async () => env.APP_NAME,
    community: createCommunity(db),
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
    undefined,
    undefined,
    undefined,
    publicEvents,
  );

  const users: string[] = [];
  const eventIds: string[] = [];
  const courseId = `course_space_${suffix}`;
  const spaceId = `space_tickets_${suffix}`;
  const [settingsBefore] = await db.select().from(schema.storeSettings);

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
    return { cookie, id: result.user.id as string };
  }

  try {
    await db.delete(schema.storeSettings);
    await db.insert(schema.storeSettings).values({
      id: "store",
      currency: "GBP",
      pricesIncludeTax: true,
      shippingZones: [],
    });
    const admin = await signup("space-admin");
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, admin.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, admin.id));
    const member = await signup("space-member");
    const outsider = await signup("space-outsider");
    // A space for a course's people: the member is on the course.
    await db.insert(schema.courses).values({
      id: courseId,
      slug: `space-course-${suffix}`,
      title: `Course ${suffix}`,
    });
    await db.insert(schema.courseEnrolments).values({
      id: crypto.randomUUID(),
      courseId,
      userId: member.id,
      source: "admin",
    });
    await db.insert(schema.communitySpaces).values({
      id: spaceId,
      slug: `tickets-${suffix}`,
      name: `Ticket holders ${suffix}`,
      type: "discussion",
      access: { course: courseId },
    });

    const slug = `space-tier-${suffix}`;
    const startsAt = new Date(Date.now() + 10 * day);
    const event = await ok(
      await call("POST", "/api/admin/community/events", admin.cookie, {
        audience: "anyone",
        slug,
        title: `Night ${slug}`,
        summary: "An evening of talks.",
        startsAt: startsAt.toISOString(),
        endsAt: new Date(startsAt.getTime() + 3 * hour).toISOString(),
        timeZone: "Europe/London",
        place: "in_person",
        venueName: "The Hall",
        address: "1 High Street, London",
        capacity: 20,
      }),
      201,
    );
    eventIds.push(event.id);
    const saved = await ok(
      await call("PUT", `/api/admin/events/${event.id}/tickets`, admin.cookie, {
        baseUpdatedAt: null,
        tiers: [{ name: "Members", price: 0, members: { space: spaceId } }],
      }),
    );
    const line = {
      lines: [{ tierId: saved.tiers[0].id, quantity: 1 }],
      elapsedMs: 8_000,
    };
    const buy = (cookie: string, name: string) =>
      call("POST", `/api/events/${slug}/checkout`, cookie, {
        ...line,
        buyer: { name, email: `${name.toLowerCase()}-${suffix}@example.com` },
      });

    // Someone who can't read the space is refused.
    assert.equal((await buy(outsider.cookie, "Outsider")).status, 403);
    // Someone who can is sold it.
    const bought = await ok(await buy(member.cookie, "Member"));
    assert.equal(bought.kind, "free");
    const held = await db
      .select({ status: schema.eventTickets.status })
      .from(schema.eventTickets)
      .where(eq(schema.eventTickets.eventId, event.id));
    assert.deepEqual(
      held.map((each) => each.status),
      ["valid"],
    );
  } finally {
    const orderIds = (
      await db
        .select({ id: schema.storeOrders.id })
        .from(schema.storeOrders)
        .where(
          sql`${schema.storeOrders.id} in (select ${schema.eventTickets.orderId} from ${schema.eventTickets} where ${inArray(schema.eventTickets.eventId, eventIds.length ? eventIds : ["-"])})`,
        )
    ).map((row) => row.id);
    if (orderIds.length)
      await db
        .delete(schema.storeOrders)
        .where(inArray(schema.storeOrders.id, orderIds));
    if (eventIds.length)
      await db
        .delete(schema.communityEvents)
        .where(inArray(schema.communityEvents.id, eventIds));
    await db
      .delete(schema.communitySpaces)
      .where(eq(schema.communitySpaces.id, spaceId));
    await db.delete(schema.courses).where(eq(schema.courses.id, courseId));
    await db.delete(schema.storeSettings);
    if (settingsBefore)
      await db.insert(schema.storeSettings).values(settingsBefore);
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
