import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { newsletterSettingsSchema } from "@repo/contracts";
import { and, createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { flowJobs } from "../../src/modules/automations/flow-engine.js";
import { createAutomationFlows } from "../../src/modules/automations/flows.js";
import { createCommunityEvents } from "../../src/modules/community/events.js";
import { createCommunity } from "../../src/modules/community/service.js";
import { fakeTransport } from "../../src/modules/email/transport.js";
import { eventStopToken } from "../../src/modules/events/messages.js";
import { createEvents } from "../../src/modules/events/service.js";
import { sentTodayFromSender } from "../../src/modules/newsletter/service.js";
import { recordingEmail, testEmailEnv } from "../fixtures/email.js";
import { testIp } from "./client-ip.js";

/*
 * How messages to an event's attendees go out (PRD 147, part C2, after
 * review), against a database (never Stripe, never Resend): not while the
 * newsletter is paused, within the warm-up's daily cap they share with
 * broadcasts, sent once when two sends race, a claim cut off mid-send
 * failed rather than sent twice, a batch tried again with others in it
 * under its own key, a draft deleted only while it's a draft, and nothing
 * more once the event is cancelled. Also: "Buys a ticket" trusts only the
 * account that bought the ticket, a ticket refunded before its reminder
 * gets none, and the demo can't test or send. The clock is the test's, on
 * a day of its own so other tests' sends don't count toward the cap.
 */

// biome-ignore lint/suspicious/noExplicitAny: a test's loose read of JSON
type Json = Record<string, any>;

const minute = 60_000;
const hour = 60 * minute;

test("event messages: the pause, the warm-up, races and who counts as a buyer", {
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
  const mailEnv = { ...env, ...testEmailEnv };
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const suffix = randomUUID().replaceAll("-", "").slice(0, 10);
  const secret = env.BETTER_AUTH_SECRET;

  let clock = Date.UTC(2091, 5, 14, 9, 0, 0);
  const now = () => new Date(clock);
  const later = (ms: number) => {
    clock += ms;
  };
  const transport = fakeTransport();
  const account = recordingEmail(mailEnv);
  const events = createEvents(db, {
    origin: env.APP_ORIGIN,
    siteName: env.APP_NAME,
    secret,
    sendEmail: account.send,
    emailReady: true,
    now,
    newsletter: { transport: () => transport, block: async () => null },
  });
  const community = createCommunity(db);
  const communityEvents = createCommunityEvents(db, { community, now });
  const flows = createAutomationFlows(db, mailEnv, {
    transport: () => transport,
    block: async () => null,
    sendEmail: account.send,
    now,
  });
  const auth = createAuth(db, env);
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
    events,
  );

  const users: string[] = [];
  const eventIds: string[] = [];
  const [settingsBefore] = await db
    .select()
    .from(schema.newsletterSettings)
    .where(eq(schema.newsletterSettings.id, "newsletter"));
  const resetFlows = async () => {
    await db.delete(schema.automationFlows);
    await db
      .delete(schema.jobRuns)
      .where(inArray(schema.jobRuns.name, Object.values(flowJobs)));
  };
  /** The newsletter's saved settings, with the warm-up and pause given. */
  const sending = async (values: {
    warmup: boolean;
    paused?: string | null;
    warmupStartedAt?: Date | null;
  }) => {
    const settings = {
      ...newsletterSettingsSchema.parse(settingsBefore?.settings ?? {}),
      warmup: values.warmup,
    };
    const row = {
      settings,
      pausedAt: values.paused ? now() : null,
      pausedReason: values.paused ?? null,
      warmupStartedAt: values.warmupStartedAt ?? null,
      updatedAt: now(),
    };
    await db
      .insert(schema.newsletterSettings)
      .values({ id: "newsletter", ...row })
      .onConflictDoUpdate({ target: schema.newsletterSettings.id, set: row });
  };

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
    await db
      .update(schema.user)
      .set({ emailVerified: true, ...(role ? { role } : {}) })
      .where(eq(schema.user.id, result.user.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, result.user.id));
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    return {
      cookie,
      id: result.user.id as string,
      email: result.user.email as string,
    };
  }
  const address = (handle: string) => `${handle}-${suffix}@example.com`;
  const human = { elapsedMs: 8_000 };
  const runsOf = async (flowId: string) =>
    (
      await db
        .select({ email: schema.automationFlowRuns.email })
        .from(schema.automationFlowRuns)
        .where(eq(schema.automationFlowRuns.flowId, flowId))
    )
      .map((row) => row.email)
      .sort();
  const deliveriesOf = (messageId: string) =>
    db
      .select()
      .from(schema.eventMessageDeliveries)
      .where(eq(schema.eventMessageDeliveries.messageId, messageId))
      .orderBy(schema.eventMessageDeliveries.id);
  const sentTo = (from: number) =>
    transport
      .sent()
      .slice(from)
      .map((message) => message.to)
      .sort();

  try {
    await sending({ warmup: false });
    const admin = await signup("c2s-admin", "admin");
    const viewer = await signup("c2s-viewer", "viewer");
    // Dee has an account with a confirmed address.
    const dee = await signup("dee");
    const stranger = address("stranger");
    const others = ["eve", "fay", "gus", "hal", "ivy", "jo", "kit"].map(
      address,
    );

    await resetFlows();
    await flows.tick();
    const actor = { id: admin.id, agent: false };

    const slug = `c2s-${suffix}`;
    const startsAt = new Date(clock + 20 * hour);
    const event = await ok(
      await call("POST", "/api/admin/community/events", admin.cookie, {
        audience: "anyone",
        slug,
        title: `Supper ${suffix}`,
        summary: "A long table.",
        startsAt: startsAt.toISOString(),
        endsAt: new Date(startsAt.getTime() + 3 * hour).toISOString(),
        timeZone: "Europe/London",
        place: "in_person",
        venueName: "The Hall",
        address: "1 High Street, London",
        capacity: 40,
      }),
      201,
    );
    eventIds.push(event.id);
    const saved = await ok(
      await call("PUT", `/api/admin/events/${event.id}/tickets`, admin.cookie, {
        baseUpdatedAt: null,
        tiers: [{ name: "Seat", price: 0 }],
        settings: {
          groupDiscount: null,
          bookingFee: null,
          transfers: true,
          cancellation: null,
          questions: [],
        },
      }),
    );
    const seat = saved.tiers[0].id as string;
    const bought = await flows.create(actor, {
      name: "Bought",
      description: "",
      trigger: { type: "ticket_bought", eventId: event.id },
      conditions: [],
      repeat: false,
      steps: [
        {
          id: "hello",
          type: "email",
          subject: "Hello {{first_name}}",
          preheader: "",
          body: "Hi",
        },
      ],
    });
    await flows.turn(actor, bought.id, { on: true });

    /* "Buys a ticket" trusts the account that bought it, not any account */

    // A stranger, signed out, takes a free ticket for Dee's address, and
    // another giving Dee's address as their own.
    await ok(
      await call("POST", `/api/events/${slug}/checkout`, undefined, {
        lines: [{ tierId: seat, quantity: 1 }],
        buyer: { name: "Stranger", email: stranger },
        attendees: [{ name: "Dee Dunn", email: dee.email }],
        ...human,
      }),
    );
    await ok(
      await call("POST", `/api/events/${slug}/checkout`, undefined, {
        lines: [{ tierId: seat, quantity: 1 }],
        buyer: { name: "Dee Dunn", email: dee.email },
        attendees: [{ name: "Dee Dunn" }],
        ...human,
      }),
    );
    later(minute);
    await flows.tick();
    assert.deepEqual(await runsOf(bought.id), []);
    // Dee, signed in, takes hers and seven for friends: only she starts.
    await ok(
      await call("POST", `/api/events/${slug}/checkout`, dee.cookie, {
        lines: [{ tierId: seat, quantity: 8 }],
        buyer: { name: "Dee Dunn", email: dee.email },
        attendees: [
          { name: "Dee Dunn" },
          ...others.map((email) => ({ name: email.split("-")[0], email })),
        ],
        ...human,
      }),
    );
    const held = await db
      .select()
      .from(schema.eventTickets)
      .where(eq(schema.eventTickets.eventId, event.id));
    assert.equal(held.length, 10);
    assert.deepEqual(
      held
        .filter((row) => row.buyerUserId)
        .map((row) => row.buyerUserId)
        .sort(),
      Array(8).fill(dee.id),
    );
    later(minute);
    await flows.tick();
    assert.deepEqual(await runsOf(bought.id), [dee.email]);

    /* A ticket refunded before its reminder gets none ------------------- */

    const kit = others.at(-1) as string;
    await communityEvents.remind();
    await db
      .update(schema.eventTickets)
      .set({ status: "void", voidReason: "refunded", voidedAt: now() })
      .where(
        and(
          eq(schema.eventTickets.eventId, event.id),
          eq(schema.eventTickets.email, kit),
        ),
      );
    await events.tick();
    const reminded = account.sent
      .filter((message) => String(message.subject).startsWith("Reminder:"))
      .map((message) => message.email)
      .sort();
    assert.deepEqual(reminded, [dee.email, ...others.slice(0, -1)].sort());
    // Who's left: Dee and six friends.
    const everyone = [dee.email, ...others.slice(0, -1)].sort();

    /* The demo can neither test nor send -------------------------------- */

    const messagesUrl = `/api/admin/events/${event.id}/messages`;
    const draft = async () => {
      const made = await ok(await call("POST", messagesUrl, admin.cookie));
      return { ...made, url: `${messagesUrl}/${made.id}` } as Json;
    };
    const first = await draft();
    assert.equal(
      (await call("POST", `${first.url}/test`, viewer.cookie)).status,
      403,
    );
    assert.equal(
      (
        await call("POST", `${first.url}/send`, viewer.cookie, {
          baseUpdatedAt: first.updatedAt,
        })
      ).status,
      403,
    );

    /* Two sends at once: one goes, each address listed once ------------- */

    const raced = await Promise.all(
      [0, 1].map(() =>
        call("POST", `${first.url}/send`, admin.cookie, {
          baseUpdatedAt: first.updatedAt,
        }),
      ),
    );
    assert.deepEqual(
      raced.map((response) => response.status).sort(),
      [200, 409],
    );
    const listed = await deliveriesOf(first.id);
    assert.deepEqual(listed.map((row) => row.email).sort(), everyone);
    assert.ok(listed.every((row) => row.status === "queued"));

    /* Paused: nothing goes, and it waits -------------------------------- */

    await sending({ warmup: false, paused: "Paused for complaints" });
    let before = transport.sent().length;
    assert.deepEqual(await events.messages.deliver(), { sent: 0, failed: 0 });
    assert.equal(transport.sent().length, before);
    assert.ok(
      (await deliveriesOf(first.id)).every((row) => row.status === "queued"),
    );
    assert.equal(
      (await ok(await call("GET", first.url, admin.cookie))).status,
      "sending",
    );

    /* The warm-up's cap, shared with the newsletter --------------------- */

    // 47 sent today already (an earlier message): day one's cap of 50
    // leaves three.
    const [firstRow] = await db
      .select()
      .from(schema.eventMessages)
      .where(eq(schema.eventMessages.id, first.id));
    assert.ok(firstRow);
    const earlier = randomUUID();
    await db.insert(schema.eventMessages).values({
      ...firstRow,
      id: earlier,
      status: "sent",
    });
    await db.insert(schema.eventMessageDeliveries).values(
      Array.from({ length: 47 }, (_, n) => ({
        id: randomUUID(),
        messageId: earlier,
        email: `earlier-${n}-${suffix}@example.com`,
        name: "",
        status: "sent",
        sentAt: now(),
        dueAt: now(),
        createdAt: now(),
      })),
    );
    await sending({ warmup: true });
    assert.equal(await sentTodayFromSender(db, now()), 47);
    before = transport.sent().length;
    assert.deepEqual(await events.messages.deliver(), { sent: 3, failed: 0 });
    assert.equal(transport.sent().length - before, 3);
    assert.equal(await sentTodayFromSender(db, now()), 50);
    // The first send starts the warm-up's days.
    const [settingsNow] = await db
      .select()
      .from(schema.newsletterSettings)
      .where(eq(schema.newsletterSettings.id, "newsletter"));
    assert.equal(settingsNow?.warmupStartedAt?.getTime(), clock);
    assert.deepEqual(await events.messages.deliver(), { sent: 0, failed: 0 });
    // With the warm-up off, the rest go.
    await sending({ warmup: false });
    assert.deepEqual(await events.messages.deliver(), { sent: 4, failed: 0 });
    assert.deepEqual(
      (await deliveriesOf(first.id)).map((row) => row.status),
      Array(7).fill("sent"),
    );

    /* A claim cut off mid-send is failed, not sent again ---------------- */

    const second = await draft();
    await ok(
      await call("POST", `${second.url}/send`, admin.cookie, {
        baseUpdatedAt: second.updatedAt,
      }),
    );
    const [cut] = await deliveriesOf(second.id);
    assert.ok(cut);
    await db
      .update(schema.eventMessageDeliveries)
      .set({ claimedAt: new Date(clock - 11 * minute) })
      .where(eq(schema.eventMessageDeliveries.id, cut.id));
    before = transport.sent().length;
    assert.deepEqual(await events.messages.deliver(), { sent: 6, failed: 0 });
    assert.deepEqual(
      sentTo(before),
      everyone.filter((email) => email !== cut.email),
    );
    const [wasCut] = (await deliveriesOf(second.id)).filter(
      (row) => row.id === cut.id,
    );
    assert.equal(wasCut?.status, "failed");
    assert.match(wasCut?.detail ?? "", /Cut off while sending/);

    /* A batch tried again with others in it gets its own key ------------ */

    const third = await draft();
    await ok(
      await call("POST", `${third.url}/send`, admin.cookie, {
        baseUpdatedAt: third.updatedAt,
      }),
    );
    transport.refuseWhen(() => ({ ok: false, error: "Busy", retry: true }));
    const calls = transport.calls.length;
    assert.deepEqual(await events.messages.deliver(), { sent: 0, failed: 7 });
    transport.refuseWhen(null);
    // The last of them stops this event's messages before it's tried again.
    const queued = await deliveriesOf(third.id);
    const last = queued.at(-1);
    assert.ok(last);
    await ok(
      await call("POST", "/api/event-messages/stop", undefined, {
        token: eventStopToken(secret, event.id, last.email),
      }),
    );
    later(minute + 1_000);
    assert.deepEqual(await events.messages.deliver(), { sent: 6, failed: 0 });
    const keys = transport.calls.slice(calls).map((each) => each.key);
    assert.equal(keys.length, 2);
    assert.ok(keys.every((key) => /^event-message-[0-9a-f]{64}$/.test(key)));
    assert.notEqual(keys[0], keys[1]);

    /* A draft is deleted only while it's a draft ------------------------ */

    for (let round = 0; round < 3; round++) {
      const racing = await draft();
      const [removed, sent] = await Promise.all([
        call("DELETE", racing.url, admin.cookie),
        call("POST", `${racing.url}/send`, admin.cookie, {
          baseUpdatedAt: racing.updatedAt,
        }),
      ]);
      const statuses = [removed.status, sent.status];
      assert.ok(
        !(removed.status === 200 && sent.status === 200),
        JSON.stringify(statuses),
      );
      const [row] = await db
        .select()
        .from(schema.eventMessages)
        .where(eq(schema.eventMessages.id, racing.id));
      if (sent.status === 200) {
        assert.equal(removed.status, 409);
        assert.equal(row?.status, "sending");
        assert.equal((await deliveriesOf(racing.id)).length, 7);
      } else {
        assert.equal(removed.status, 200);
        assert.equal(row, undefined);
      }
    }

    /* Cancelled mid-send: the rest is left out -------------------------- */

    const fourth = await draft();
    await ok(
      await call("POST", `${fourth.url}/send`, admin.cookie, {
        baseUpdatedAt: fourth.updatedAt,
      }),
    );
    await db
      .update(schema.communityEvents)
      .set({ cancelledAt: now() })
      .where(eq(schema.communityEvents.id, event.id));
    before = transport.sent().length;
    assert.deepEqual(await events.messages.deliver(), { sent: 0, failed: 0 });
    assert.equal(transport.sent().length, before);
    const leftOut = (await deliveriesOf(fourth.id)).filter(
      (row) => row.email !== last.email,
    );
    assert.equal(leftOut.length, 6);
    assert.ok(
      leftOut.every(
        (row) =>
          row.status === "skipped" &&
          row.detail === "Not sent: the event was cancelled.",
      ),
    );
    assert.equal(
      (await ok(await call("GET", fourth.url, admin.cookie))).status,
      "sent",
    );
  } finally {
    transport.refuseWhen(null);
    await resetFlows();
    if (eventIds.length)
      await db
        .delete(schema.communityEvents)
        .where(inArray(schema.communityEvents.id, eventIds));
    if (settingsBefore)
      await db
        .update(schema.newsletterSettings)
        .set(settingsBefore)
        .where(eq(schema.newsletterSettings.id, "newsletter"));
    else
      await db
        .delete(schema.newsletterSettings)
        .where(eq(schema.newsletterSettings.id, "newsletter"));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
