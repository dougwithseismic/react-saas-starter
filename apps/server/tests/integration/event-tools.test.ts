import assert from "node:assert/strict";
import test from "node:test";
import { and, createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { recordingEmail } from "../fixtures/email.js";
import { testIp } from "./client-ip.js";

// biome-ignore lint/suspicious/noExplicitAny: a test's loose read of JSON
type Json = Record<string, any>;
const day = 86_400_000;

// Event tools for agents (PRD 147, part C3), against a database: the
// writers are off until an admin turns them on; create_event makes a
// draft nobody sees; publish_event, set to wait for approval, publishes
// only once an admin approves; and the readers give the report and the
// attendees, masked for the demo viewer, who can't write. A member can't
// call any of them.
test("event tools: create, publish through approval, report and attendees", {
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
  const auth = createAuth(db, env, undefined, undefined, undefined, {
    sendEmail: recordingEmail(env).send,
  });
  const app = createApp(db, auth, env);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
  const users: string[] = [];
  const eventIds: string[] = [];
  const productId = `tools-product-${suffix}`;
  const tools = ["create_event", "publish_event"];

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
        "x-forwarded-for": testIp(),
        ...(cookie ? { cookie } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }
  async function ok(response: Response): Promise<Json> {
    assert.equal(response.status, 200, await response.clone().text());
    return response.json() as Promise<Json>;
  }
  const tool = (name: string, cookie: string, input: unknown = {}) =>
    call("POST", `/api/agent/tools/${name}`, cookie, { input });
  const mode = async (name: string, cookie: string, value: string) =>
    ok(
      await call("PATCH", `/api/admin/agent-tools/${name}`, cookie, {
        mode: value,
      }),
    );
  async function signup(name: string, role?: "admin" | "viewer") {
    const response = await auth.api.signUpEmail({
      body: {
        email: `${name}-${suffix}@example.com`,
        name,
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
  const later = (days: number) => new Date(Date.now() + days * day);

  try {
    const admin = await signup("tools-admin", "admin");
    const viewer = await signup("tools-viewer", "viewer");
    const member = await signup("tools-member");
    const draft = {
      title: `Agents' night ${suffix}`,
      startsAt: later(20).toISOString(),
      endsAt: later(20.1).toISOString(),
      timeZone: "Europe/London",
      place: "in_person",
      venueName: "The Hall",
      address: "1 High Street, Leeds",
    };

    // Off until an admin turns it on; never for a member or the viewer.
    assert.equal((await tool("create_event", admin.cookie, draft)).status, 404);
    await mode("create_event", admin.cookie, "on");
    assert.equal(
      (await tool("create_event", member.cookie, draft)).status,
      403,
    );
    assert.equal(
      (await tool("create_event", viewer.cookie, draft)).status,
      403,
    );
    assert.equal(
      (
        await tool("create_event", admin.cookie, {
          ...draft,
          audience: "space",
        })
      ).status,
      400,
      "a space's event names its space",
    );
    assert.equal(
      (
        await tool("create_event", admin.cookie, {
          ...draft,
          audience: "space",
          space: `nowhere-${suffix}`,
        })
      ).status,
      404,
    );

    // A draft, for anyone by default, that nobody sees yet.
    const made = (await ok(await tool("create_event", admin.cookie, draft)))
      .result;
    eventIds.push(made.id);
    assert.equal(made.status, "draft");
    assert.equal(made.audience, "anyone");
    assert.match(made.address, /^\/events\/agents-night-/);
    assert.equal(made.review, `/admin/events/${made.id}`);
    const [row] = await db
      .select()
      .from(schema.communityEvents)
      .where(eq(schema.communityEvents.id, made.id));
    assert.equal(row?.publishedAt, null);
    assert.equal(row?.createdBy, admin.id);
    const audited = await db
      .select({ action: schema.auditLog.action })
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.actorId, admin.id),
          eq(schema.auditLog.targetId, made.id),
        ),
      );
    assert.deepEqual(
      audited.map((entry) => entry.action),
      ["community.event_created"],
    );
    assert.equal(
      (await call("GET", `/api/events/${row?.slug}`)).status,
      404,
      "a draft isn't public",
    );

    // Publishing waits for an admin's approval when set to.
    await mode("publish_event", admin.cookie, "approval");
    const queued = (
      await ok(await tool("publish_event", admin.cookie, { event: made.id }))
    ).result;
    assert.equal(queued.status, "pending");
    const [still] = await db
      .select({ publishedAt: schema.communityEvents.publishedAt })
      .from(schema.communityEvents)
      .where(eq(schema.communityEvents.id, made.id));
    assert.equal(still?.publishedAt, null, "nothing before approval");
    await ok(
      await call(
        "POST",
        `/api/admin/agent-tools/proposals/${queued.proposalId}/approve`,
        admin.cookie,
      ),
    );
    const [published] = await db
      .select({ publishedAt: schema.communityEvents.publishedAt })
      .from(schema.communityEvents)
      .where(eq(schema.communityEvents.id, made.id));
    assert.ok(published?.publishedAt, "published once approved");
    assert.equal((await call("GET", `/api/events/${row?.slug}`)).status, 200);
    // On, publishing again changes nothing.
    await mode("publish_event", admin.cookie, "on");
    const again = (
      await ok(await tool("publish_event", admin.cookie, { event: made.id }))
    ).result;
    assert.equal(again.status, "published");
    assert.equal(again.address, made.address);
    assert.equal(
      (
        await tool("publish_event", admin.cookie, {
          event: `missing-${suffix}`,
        })
      ).status,
      404,
    );
    assert.equal(
      (await tool("publish_event", viewer.cookie, { event: made.id })).status,
      403,
    );

    // A ticket for it, so there's someone to list and something to report.
    await db.insert(schema.storeProducts).values({
      id: productId,
      slug: productId,
      title: "Agents' night",
      status: "active",
      price: 0,
    });
    await db
      .insert(schema.storeVariants)
      .values({ id: `${productId}-free`, productId, stock: 50 });
    await db.insert(schema.eventTicketTiers).values({
      id: `${productId}-free`,
      eventId: made.id,
      name: "Free",
      position: 0,
    });
    const holder = `holder-${suffix}@example.com`;
    await db.insert(schema.eventTickets).values({
      id: `tools-ticket-${suffix}`,
      eventId: made.id,
      tierId: `${productId}-free`,
      tierName: "Free",
      buyerEmail: holder,
      name: "Ada Holder",
      email: holder,
      status: "valid",
      code: `T${suffix.slice(0, 7)}`.toUpperCase(),
      price: 0,
      issuedAt: new Date(),
    });

    // The report: the same numbers for the viewer; across events too.
    const report = (
      await ok(await tool("get_event_report", admin.cookie, { event: made.id }))
    ).result;
    assert.equal(report.event.id, made.id);
    assert.deepEqual(
      [report.totals.tickets, report.totals.free, report.checkIn.valid],
      [1, 1, 1],
    );
    assert.equal(report.checkIn.noShows, null, "not over yet");
    assert.deepEqual(
      (
        await ok(
          await tool("get_event_report", viewer.cookie, { event: made.id }),
        )
      ).result,
      report,
    );
    const across = (
      await ok(await tool("get_event_report", admin.cookie, { days: 7 }))
    ).result;
    assert.equal(across.window, 7);
    assert.ok(
      across.events.some((each: Json) => each.id === made.id && each.tickets),
    );
    assert.equal(
      (
        await tool("get_event_report", admin.cookie, {
          event: `missing-${suffix}`,
        })
      ).status,
      404,
    );
    assert.equal(
      (await tool("get_event_report", member.cookie, { event: made.id }))
        .status,
      403,
    );

    // Attendees: the admin sees who; the viewer sees them masked.
    const listed = (
      await ok(
        await tool("list_event_attendees", admin.cookie, { event: made.id }),
      )
    ).result;
    assert.equal(listed.total, 1);
    assert.equal(listed.attendees[0].email, holder);
    assert.equal(listed.attendees[0].ticket.tier, "Free");
    const masked = (
      await ok(
        await tool("list_event_attendees", viewer.cookie, { event: made.id }),
      )
    ).result;
    assert.equal(masked.total, 1);
    assert.notEqual(masked.attendees[0].email, holder);
    assert.notEqual(masked.attendees[0].name, "Ada Holder");
    assert.equal(masked.attendees[0].ticket.code, "····-····");
    assert.doesNotMatch(JSON.stringify(masked), new RegExp(holder));
    // Filtered by whether they're in.
    assert.equal(
      (
        await ok(
          await tool("list_event_attendees", admin.cookie, {
            event: made.id,
            in: "yes",
          }),
        )
      ).result.total,
      0,
    );
    assert.equal(
      (await tool("list_event_attendees", member.cookie, { event: made.id }))
        .status,
      403,
    );
  } finally {
    for (const name of tools)
      await db
        .delete(schema.agentToolSettings)
        .where(eq(schema.agentToolSettings.name, name));
    if (eventIds.length)
      await db
        .delete(schema.communityEvents)
        .where(inArray(schema.communityEvents.id, eventIds));
    await db
      .delete(schema.storeProducts)
      .where(eq(schema.storeProducts.id, productId));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
