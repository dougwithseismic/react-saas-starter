import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer, type IncomingHttpHeaders } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  appEvents as appEventCatalogue,
  type HookReplayResult,
  hookLimits,
  type OutboxEventDetail,
  type OutboxEventList,
  type WebhookDeliveryList,
  type WebhookEndpointCreated,
} from "@repo/contracts";
import { and, createDatabase, eq, gte, inArray, schema, sql } from "@repo/db";
import { migrateDatabase } from "@repo/db/migrate";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAudience } from "../../src/modules/audience/service.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { createAutomations } from "../../src/modules/automations/service.js";
import type { BillingTransaction } from "../../src/modules/billing/hooks.js";
import { defineApp } from "../../src/modules/hooks/index.js";
import { createAppEvents } from "../../src/modules/hooks/service.js";
import {
  createWebhooks,
  webhookBackoff,
} from "../../src/modules/webhooks/service.js";

// PRD 105, part B2: the buyer's hooks, outbound webhooks and the publish
// notification read one outbox, and Admin → Developers shows what each did
// with every event. A local HTTP server stands in for Zapier and Make;
// nothing here reaches a real address.

type Received = { path: string; headers: IncomingHttpHeaders; body: string };

async function waitFor<T>(
  check: () => Promise<T | undefined | null | false> | T | undefined | null,
  what: string,
  ms = 5_000,
): Promise<T> {
  const until = Date.now() + ms;
  for (;;) {
    const value = await check();
    if (value) return value as T;
    if (Date.now() > until) throw new Error(`Timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

async function receiver() {
  const received: Received[] = [];
  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      received.push({
        path: request.url ?? "",
        headers: request.headers,
        body: Buffer.concat(chunks).toString("utf8"),
      });
      response.writeHead(200, { "content-type": "text/plain" }).end("ok");
    });
  });
  await new Promise<void>((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve()),
  );
  const port = (server.address() as AddressInfo).port;
  return {
    received,
    url: (path: string) => `http://127.0.0.1:${port}${path}`,
    at: (path: string) => received.filter((entry) => entry.path === path),
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

test("one delivery log: an event's hooks, webhooks and automations, and Replay to integrations within its limits", {
  skip: !process.env.TEST_DATABASE_URL,
  timeout: 60_000,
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
  const suffix = randomUUID().replaceAll("-", "").slice(0, 12);
  const hooks = await receiver();
  // The app's clock, moved by hand for the publish notification's cursor.
  const started = Date.now();
  let clock = started;
  const now = () => new Date(clock);

  const enquiries: string[] = [];
  const published: string[] = [];
  const app = defineApp({
    hooks: {
      "enquiry.received": [
        function noteEnquiry(payload) {
          enquiries.push(payload.enquiry.id);
        },
      ],
      "page.published": [
        function notePublish(payload) {
          published.push(payload.page.id);
        },
      ],
    },
  });
  const appEvents = createAppEvents(db, { app, now });
  const webhooks = createWebhooks(db, {
    allowLocal: true,
    now,
    timeoutMs: 2_000,
    manualCooldownMs: 0,
  });
  const slackUrl = "https://hooks.slack.com/services/T000/B000/outbox";
  const posted: string[] = [];
  const automations = createAutomations(db, env, {
    alerts: { channel: async () => slackUrl },
    now,
    post: async (request: { url: string }) => {
      posted.push(request.url);
      return {
        ok: true,
        statusCode: 200,
        responseSnippet: "ok",
        error: null,
        durationMs: 1,
      };
    },
  });
  const quiet = { warn() {}, error() {}, info() {} };
  const analytics = { capture() {}, identify() {}, async shutdown() {} };
  const auth = createAuth(db, env, analytics, undefined, [], { appEvents });
  const audience = createAudience(db, env, {
    logger: quiet,
    sendEmail: async () => {},
  });
  // createApp adds webhooks to the outbox's readers.
  const server = createApp(
    db,
    auth,
    env,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    audience,
    undefined,
    undefined,
    webhooks,
    undefined,
    undefined,
    automations,
    undefined,
    undefined,
    undefined,
    undefined,
    appEvents,
  );

  const users: string[] = [];
  const cursor = eq(schema.jobRuns.name, "automations.publish-cursor");
  const reset = async () => {
    await db.delete(schema.webhookEndpoints);
    await db.delete(schema.jobRuns).where(cursor);
    await db
      .delete(schema.automationRuns)
      .where(eq(schema.automationRuns.recipe, "publish-notification"));
    await db
      .delete(schema.automations)
      .where(eq(schema.automations.id, "publish-notification"));
  };
  async function account(name: string, role?: "admin" | "viewer") {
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
    if (role)
      await db
        .update(schema.user)
        .set({ role })
        .where(eq(schema.user.id, result.user.id));
    if (role === "admin")
      await db
        .update(schema.session)
        .set({ passkeyVerifiedAt: new Date() })
        .where(eq(schema.session.userId, result.user.id));
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    return { cookie, id: result.user.id as string };
  }
  const call = (
    method: string,
    path: string,
    cookie?: string,
    body?: unknown,
  ) =>
    server.request(path, {
      method,
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        ...(cookie ? { cookie } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  async function read<T>(response: Response, status = 200) {
    const text = await response.text();
    assert.equal(response.status, status, text);
    return JSON.parse(text) as T;
  }
  const detailOf = (eventId: string, cookie: string) =>
    call("GET", `/api/admin/developers/events/${eventId}`, cookie);
  const replayOf = (
    eventId: string,
    cookie: string,
    confirmed: { hooks: string[]; endpoints: string[] },
  ) =>
    call(
      "POST",
      `/api/admin/developers/events/${eventId}/replay`,
      cookie,
      confirmed,
    );
  const receiverHost = new URL(hooks.url("/")).host;

  try {
    await reset();
    const member = await account("outbox-member");
    const viewer = await account("outbox-viewer", "viewer");
    const admin = await account("outbox-admin", "admin");

    // Two integrations hear enquiries; a third only payments.
    const zapier = await read<WebhookEndpointCreated>(
      await call("POST", "/api/admin/webhooks", admin.cookie, {
        url: hooks.url("/zapier/catch/abcdef"),
        description: "Zapier",
        events: ["enquiry.received"],
      }),
      201,
    );
    const make = await read<WebhookEndpointCreated>(
      await call("POST", "/api/admin/webhooks", admin.cookie, {
        url: hooks.url("/make/catch/abcdef"),
        events: ["enquiry.received", "affiliate.approved"],
      }),
      201,
    );
    await read<WebhookEndpointCreated>(
      await call("POST", "/api/admin/webhooks", admin.cookie, {
        url: hooks.url("/payments"),
        description: "Payments",
        events: ["payment.first"],
      }),
      201,
    );

    // One enquiry: its hook runs and both integrations get it, once each.
    await audience.contact({
      name: "Ada",
      email: `ada-${suffix}@example.com`,
      message: "Do you integrate with Zapier?",
      elapsedMs: 10_000,
    });
    await waitFor(
      () =>
        hooks.at("/zapier/catch/abcdef").length === 1 &&
        hooks.at("/make/catch/abcdef").length === 1 &&
        enquiries.length === 1,
      "the enquiry's hook and webhooks",
    );
    const [enquiryEvent] = await db
      .select()
      .from(schema.appEvents)
      .where(
        and(
          eq(schema.appEvents.name, "enquiry.received"),
          gte(schema.appEvents.occurredAt, new Date(started)),
        ),
      );
    assert.ok(enquiryEvent);
    const first = hooks.at("/zapier/catch/abcdef")[0] as Received;
    // Receivers see the event's own id, as evt_.
    assert.equal(
      first.headers["x-webhook-id"],
      enquiryEvent.id.replace(/^aev_/, "evt_"),
    );
    assert.equal(hooks.at("/payments").length, 0);

    // One publish: its hook runs and the publish notification reacts.
    await read(
      await call(
        "PATCH",
        "/api/admin/automations/publish-notification",
        admin.cookie,
        { enabled: true, channels: { slack: { on: true } } },
      ),
    );
    assert.equal(await automations.newPublishes(now()), null, "the cursor");
    clock += 1_000;
    const pageId = `page_outbox_${suffix}`;
    await db.transaction((tx) =>
      appEvents.pagePublished(
        tx,
        {
          id: pageId,
          slug: `outbox-${suffix}`,
          title: "Outbox",
          publishedAt: now(),
        },
        admin.id,
      ),
    );
    await appEvents.kick();
    await waitFor(() => published.includes(pageId), "the publish's hook");
    clock += 10_000;
    const notified = await automations.newPublishes(now());
    assert.ok(notified);
    assert.deepEqual(posted, [slackUrl]);
    const [publishEvent] = await db
      .select()
      .from(schema.appEvents)
      .where(sql`${schema.appEvents.payload} -> 'page' ->> 'id' = ${pageId}`);
    assert.ok(publishEvent);

    // The log: every event once, with what each consumer did.
    await appEvents.settled();
    for (const cookie of [member.cookie, undefined])
      assert.equal(
        (await detailOf(enquiryEvent.id, cookie as string)).status,
        cookie ? 403 : 401,
      );
    const log = await read<OutboxEventList>(
      await call("GET", "/api/admin/developers/events", viewer.cookie),
    );
    const listed = (id: string) => log.events.find((event) => event.id === id);
    assert.deepEqual(
      [
        listed(enquiryEvent.id)?.runs,
        listed(enquiryEvent.id)?.deliveries,
        listed(enquiryEvent.id)?.automations,
      ],
      [
        { pending: 0, succeeded: 1, failed: 0 },
        { pending: 0, delivered: 2, failed: 0 },
        0,
      ],
    );
    assert.deepEqual(
      [
        listed(publishEvent.id)?.runs.succeeded,
        listed(publishEvent.id)?.deliveries,
        listed(publishEvent.id)?.automations,
      ],
      [1, { pending: 0, delivered: 0, failed: 0 }, 1],
    );

    // One event in full, for an admin: the payload, each run and delivery
    // with its attempts, and who Replay would send it to.
    const detail = await read<OutboxEventDetail>(
      await detailOf(enquiryEvent.id, admin.cookie),
    );
    assert.equal(
      (detail.payload as { enquiry: { message: string } }).enquiry.message,
      "Do you integrate with Zapier?",
    );
    assert.deepEqual(
      detail.hooks.map((run) => [run.hook, run.status, run.attempts.length]),
      [["noteEnquiry", "succeeded", 1]],
    );
    assert.deepEqual(
      detail.webhooks
        .map((delivery) => [
          delivery.endpoint,
          delivery.status,
          delivery.replay,
          delivery.attempts.map((each) => [
            each.statusCode,
            each.responseSnippet,
          ]),
        ])
        .sort(),
      [
        [receiverHost, "delivered", false, [[200, "ok"]]],
        ["Zapier", "delivered", false, [[200, "ok"]]],
      ].sort(),
    );
    assert.ok(
      !JSON.stringify(detail).includes("/make/catch"),
      "admins see an integration's host, not its whole address",
    );
    assert.deepEqual(detail.replay.hooks, ["noteEnquiry"]);
    assert.deepEqual(
      detail.replay.webhooks.map((each) => each.id).sort(),
      [make.id, zapier.id].sort(),
    );
    assert.equal(detail.replay.refusal, null);
    // An integration added since never got it, so a replay doesn't reach it.
    const late = await read<WebhookEndpointCreated>(
      await call("POST", "/api/admin/webhooks", admin.cookie, {
        url: hooks.url("/late"),
        description: "Late",
        events: ["enquiry.received"],
      }),
      201,
    );
    assert.deepEqual(
      (
        await read<OutboxEventDetail>(
          await detailOf(enquiryEvent.id, admin.cookie),
        )
      ).replay.webhooks
        .map((each) => each.id)
        .sort(),
      [make.id, zapier.id].sort(),
      "not an integration created after the event",
    );
    // A viewer sees no payload, answers or whole addresses.
    const viewed = await detailOf(enquiryEvent.id, viewer.cookie);
    const viewedText = await viewed.text();
    assert.equal(viewed.status, 200);
    assert.ok(!viewedText.includes("/make/catch"), "no hook path");
    assert.ok(!viewedText.includes("Do you integrate"), "no payload");
    const asViewer = JSON.parse(viewedText) as OutboxEventDetail;
    assert.equal(asViewer.payload, null);
    assert.ok(
      asViewer.webhooks.every((delivery) =>
        delivery.attempts.every((each) => each.responseSnippet === null),
      ),
    );
    // The publish's automation run is in its log; no integration hears it.
    const publishDetail = await read<OutboxEventDetail>(
      await detailOf(publishEvent.id, admin.cookie),
    );
    assert.deepEqual(
      publishDetail.automations.map((run) => [run.recipe, run.id]),
      [["publish-notification", notified.id]],
    );
    assert.deepEqual(publishDetail.replay.webhooks, []);
    assert.equal(
      (await detailOf("aev_missing", admin.cookie)).status,
      404,
      "an event that's gone",
    );

    // Replay: a new run for the hook and a new delivery to each
    // integration that got it, the same event byte for byte; the first
    // ones stay. It names what the confirmation showed; a list that isn't
    // what the server would send to now (here, with the late integration)
    // is refused, and nothing goes.
    const confirmed = {
      hooks: ["noteEnquiry"],
      endpoints: [zapier.id, make.id],
    };
    const stale = await replayOf(enquiryEvent.id, admin.cookie, {
      ...confirmed,
      endpoints: [...confirmed.endpoints, late.id],
    });
    assert.equal(stale.status, 409);
    assert.match(await stale.text(), /changed since you opened Replay/);
    const replayed = await read<HookReplayResult>(
      await replayOf(enquiryEvent.id, admin.cookie, confirmed),
      201,
    );
    assert.equal(replayed.runs.length, 1);
    assert.equal(replayed.deliveries, 2);
    await waitFor(
      () =>
        hooks.at("/zapier/catch/abcdef").length === 2 &&
        hooks.at("/make/catch/abcdef").length === 2 &&
        enquiries.length === 2,
      "the replay",
    );
    const again = hooks.at("/zapier/catch/abcdef")[1] as Received;
    assert.equal(again.body, first.body);
    assert.equal(again.headers["x-webhook-id"], first.headers["x-webhook-id"]);
    assert.equal(hooks.at("/late").length, 0, "the late integration");
    // The audit entry says who got it again: each integration by its id
    // and host only, never its whole address.
    const replayAudits = await db
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.action, "hook.replayed"),
          eq(schema.auditLog.targetId, enquiryEvent.id),
        ),
      );
    assert.equal(replayAudits.length, 1, "the refused replay isn't recorded");
    const audited = replayAudits[0]?.details as {
      hooks: string[];
      endpoints: { id: string; host: string | null }[];
      deliveries: number;
    };
    assert.deepEqual(
      {
        ...audited,
        endpoints: [...audited.endpoints].sort((a, b) =>
          a.id.localeCompare(b.id),
        ),
      },
      {
        hooks: ["noteEnquiry"],
        endpoints: [
          { id: make.id, host: receiverHost },
          { id: zapier.id, host: receiverHost },
        ].sort((a, b) => a.id.localeCompare(b.id)),
        deliveries: 2,
      },
    );
    assert.ok(!JSON.stringify(audited).includes("/catch/"));
    const zapierLog = await read<WebhookDeliveryList>(
      await call(
        "GET",
        `/api/admin/webhooks/${zapier.id}/deliveries`,
        admin.cookie,
      ),
    );
    assert.deepEqual(
      zapierLog.deliveries.map((delivery) => [
        delivery.eventType,
        delivery.status,
        delivery.replay,
      ]),
      [
        ["enquiry.received", "delivered", true],
        ["enquiry.received", "delivered", false],
      ],
    );
    const afterReplay = await read<OutboxEventDetail>(
      await detailOf(enquiryEvent.id, admin.cookie),
    );
    assert.equal(afterReplay.replays, 3);
    assert.equal(afterReplay.webhooks.length, 4);

    // Replay names what it reaches now: an integration turned off doesn't
    // get it again.
    await read(
      await call("PATCH", `/api/admin/webhooks/${make.id}`, admin.cookie, {
        enabled: false,
      }),
    );
    const offNow = await read<OutboxEventDetail>(
      await detailOf(enquiryEvent.id, admin.cookie),
    );
    assert.deepEqual(offNow.replay.webhooks, [
      { id: zapier.id, endpoint: "Zapier" },
    ]);
    // Nor one whose first delivery is still waiting or retrying: it gets
    // the event then.
    const [zapierFirst] = await db
      .select()
      .from(schema.webhookDeliveries)
      .where(
        and(
          eq(schema.webhookDeliveries.appEventId, enquiryEvent.id),
          eq(schema.webhookDeliveries.endpointId, zapier.id),
          eq(schema.webhookDeliveries.replay, false),
        ),
      );
    assert.ok(zapierFirst);
    await db
      .update(schema.webhookDeliveries)
      .set({ status: "pending", nextAttemptAt: new Date(clock + 3_600_000) })
      .where(eq(schema.webhookDeliveries.id, zapierFirst.id));
    const waiting = await read<OutboxEventDetail>(
      await detailOf(enquiryEvent.id, admin.cookie),
    );
    assert.deepEqual(
      [waiting.replay.hooks, waiting.replay.webhooks],
      [["noteEnquiry"], []],
    );
    await db
      .update(schema.webhookDeliveries)
      .set({ status: "delivered", nextAttemptAt: null })
      .where(eq(schema.webhookDeliveries.id, zapierFirst.id));
    const nowConfirmed = { hooks: ["noteEnquiry"], endpoints: [zapier.id] };

    // Not while a replay's delivery is still retrying.
    const [replayDelivery] = await db
      .select()
      .from(schema.webhookDeliveries)
      .where(
        and(
          eq(schema.webhookDeliveries.appEventId, enquiryEvent.id),
          eq(schema.webhookDeliveries.endpointId, zapier.id),
          eq(schema.webhookDeliveries.replay, true),
        ),
      );
    assert.ok(replayDelivery);
    await db
      .update(schema.webhookDeliveries)
      .set({ status: "pending", nextAttemptAt: new Date(clock + 3_600_000) })
      .where(eq(schema.webhookDeliveries.id, replayDelivery.id));
    const retrying = await replayOf(
      enquiryEvent.id,
      admin.cookie,
      nowConfirmed,
    );
    assert.equal(retrying.status, 409);
    assert.match(await retrying.text(), /still running or retrying/);
    assert.match(
      (
        await read<OutboxEventDetail>(
          await detailOf(enquiryEvent.id, admin.cookie),
        )
      ).replay.refusal ?? "",
      /still running or retrying/,
    );
    await db
      .update(schema.webhookDeliveries)
      .set({ status: "delivered", nextAttemptAt: null })
      .where(eq(schema.webhookDeliveries.id, replayDelivery.id));
    // And 20 times at most to an integration, as for a hook.
    await db.insert(schema.webhookDeliveries).values(
      Array.from({ length: hookLimits.replaysPerEvent - 1 }, (_, index) => ({
        id: `whd_cap_${suffix}_${index}`,
        endpointId: zapier.id,
        appEventId: enquiryEvent.id,
        replay: true,
        status: "delivered",
      })),
    );
    const capped = await replayOf(enquiryEvent.id, admin.cookie, nowConfirmed);
    assert.equal(capped.status, 409);
    assert.match(await capped.text(), /replayed 20 times/);
    // Viewers can't replay.
    assert.equal(
      (await replayOf(enquiryEvent.id, viewer.cookie, nowConfirmed)).status,
      403,
    );

    // A test event is for hooks only: no integration hears it, now or on
    // Replay.
    const tested = await read<{ eventId: string }>(
      await call("POST", "/api/admin/developers/test", admin.cookie, {
        event: "enquiry.received",
      }),
      201,
    );
    const testDetail = await read<OutboxEventDetail>(
      await detailOf(tested.eventId, admin.cookie),
    );
    assert.deepEqual(
      [testDetail.test, testDetail.webhooks, testDetail.replay.webhooks],
      [true, [], []],
    );

    // An event nothing hears now can't be replayed, and says why.
    clock += 1_000;
    const lonely = await appEvents.raise("affiliate.approved", {
      affiliate: {
        id: `aff_${suffix}`,
        userId: null,
        name: null,
        email: null,
        code: null,
        groupId: null,
        approvedAt: now().toISOString(),
      },
    });
    assert.ok(lonely);
    const nobody = await replayOf(lonely, admin.cookie, {
      hooks: [],
      endpoints: [],
    });
    assert.equal(nobody.status, 400);
    assert.match(
      await nobody.text(),
      /Nothing would get affiliate\.approved again/,
    );

    // Events from before the outbox reached integrations through webhooks'
    // own tables: those deliveries aren't the event's, so a replay reaches
    // hooks only. Here an enquiry from then that Zapier got.
    const b1Event = `aev_b1_${suffix}`;
    const legacyEvent = `whe_b1_${suffix}`;
    await db.insert(schema.appEvents).values({
      id: b1Event,
      name: "enquiry.received",
      payload: appEventCatalogue["enquiry.received"].sample,
      occurredAt: new Date(started - 30_000),
    });
    await db.insert(schema.webhookEvents).values({
      id: legacyEvent,
      type: "enquiry.received",
      payload: {},
    });
    await db.insert(schema.webhookDeliveries).values({
      id: `whd_b1_${suffix}`,
      endpointId: zapier.id,
      eventId: legacyEvent,
      status: "delivered",
    });
    const b1 = await read<OutboxEventDetail>(
      await detailOf(b1Event, admin.cookie),
    );
    assert.deepEqual(
      [b1.replay.hooks, b1.replay.webhooks, b1.replay.refusal],
      [["noteEnquiry"], [], null],
    );

    // A first payment backfilled from webhooks' markers (migration 0075)
    // never went anywhere as an event: no integration gets it on Replay,
    // and with no hook for it, there's nothing to replay it to.
    const marker = `aev_marker_${suffix}`;
    await db.insert(schema.appEvents).values({
      id: marker,
      name: "payment.first",
      key: `payment.first:org_marker_${suffix}`,
      payload: {
        organization: { id: `org_marker_${suffix}`, name: "Marker" },
        backfilled: true,
      },
      occurredAt: new Date(started - 30_000),
    });
    const backfilled = await read<OutboxEventDetail>(
      await detailOf(marker, admin.cookie),
    );
    assert.deepEqual(backfilled.replay.webhooks, []);
    assert.match(
      backfilled.replay.refusal ?? "",
      /Nothing would get payment\.first again/,
    );
    const toPayments = await replayOf(marker, admin.cookie, {
      hooks: [],
      endpoints: [],
    });
    assert.equal(toPayments.status, 400);
    assert.equal(hooks.at("/payments").length, 0);

    // A form answer that's been deleted isn't sent anywhere again.
    const answered = `aev_form_${suffix}`;
    const sample = appEventCatalogue["form.submitted"].sample;
    await db.insert(schema.appEvents).values({
      id: answered,
      name: "form.submitted",
      payload: {
        ...sample,
        submission: { ...sample.submission, id: `fsub_gone_${suffix}` },
      },
      occurredAt: new Date(clock),
    });
    assert.match(
      (await read<OutboxEventDetail>(await detailOf(answered, admin.cookie)))
        .replay.refusal ?? "",
      /form answer has been deleted/,
    );
    const deletedAnswer = await replayOf(answered, admin.cookie, {
      hooks: [],
      endpoints: [],
    });
    assert.equal(deletedAnswer.status, 409);
    assert.match(await deletedAnswer.text(), /form answer has been deleted/);
  } finally {
    await reset();
    await db
      .delete(schema.webhookEvents)
      .where(eq(schema.webhookEvents.id, `whe_b1_${suffix}`));
    await db
      .delete(schema.appEvents)
      .where(gte(schema.appEvents.occurredAt, new Date(started - 60_000)));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await hooks.close();
    await pool.end();
  }
});

/**
 * The migrations folder as it was before `migration` (this part's): the
 * journal cut just before it, whatever later migrations main has since.
 */
function foldersAround(migration: string) {
  const source = fileURLToPath(
    new URL("../../../../packages/db/drizzle", import.meta.url),
  );
  const before = mkdtempSync(join(tmpdir(), "outbox-migrations-"));
  cpSync(source, before, { recursive: true });
  const journalPath = join(before, "meta", "_journal.json");
  const journal = JSON.parse(readFileSync(journalPath, "utf8")) as {
    entries: { tag: string }[];
  };
  const at = journal.entries.findIndex((entry) =>
    entry.tag.endsWith(migration),
  );
  assert.ok(at > 0, `the journal has ${migration}`);
  journal.entries = journal.entries.slice(0, at);
  writeFileSync(journalPath, JSON.stringify(journal));
  return {
    before,
    after: source,
    remove: () => rmSync(before, { recursive: true }),
  };
}

// Deliveries queued or retrying when the new server starts were written by
// the old one, in webhooks' own tables. They're drained where they are, by
// the same worker: each is sent once, never moved or copied. While the old
// server is still running (a minute or two), what it writes is sent once
// too, and what it claims of the new server's is only held until its lease
// runs out.
test("deliveries queued before the outbox are sent once after the migration, alongside an older server", {
  skip: !process.env.TEST_DATABASE_URL,
  timeout: 60_000,
}, async (t) => {
  const base = process.env.TEST_DATABASE_URL ?? "";
  const suffix = randomUUID().replaceAll("-", "").slice(0, 12);
  const name = `outbox_drain_${suffix}`;
  const url = new URL(base);
  url.pathname = `/${name}`;
  const admin = createDatabase(base);
  try {
    await admin.pool.query(`CREATE DATABASE "${name}"`);
  } catch (error) {
    await admin.pool.end();
    if ((error as { code?: string }).code === "42501")
      return t.skip("the test database's user can't create databases");
    throw error;
  }
  const folders = foldersAround("_deliveries-on-outbox");
  const hooks = await receiver();
  const { db, pool } = createDatabase(url.toString());
  try {
    // The schema as the old server left it, with its queue: one delivery
    // retrying after a failed attempt, one not tried yet.
    await migrateDatabase(url.toString(), folders.before);
    const legacy = (id: string, data: Record<string, unknown>) => ({
      id,
      type: "user.signed_up",
      created: 1796000000,
      data,
    });
    await pool.query(
      `insert into webhook_endpoints (id, url, description, events, secret)
       values ('we_drain', $1, 'Drain', '{user.signed_up}', 'whsec_drain_0123456789abcdefghijklmnop')`,
      [hooks.url("/drain")],
    );
    for (const [event, delivery, attempts] of [
      ["evt_old_retrying", "whd_old_retrying", 1],
      ["evt_old_queued", "whd_old_queued", 0],
    ] as const) {
      await pool.query(
        "insert into webhook_events (id, type, payload) values ($1, 'user.signed_up', $2)",
        [event, JSON.stringify(legacy(event, { user: { id: event } }))],
      );
      await pool.query(
        `insert into webhook_deliveries (id, endpoint_id, event_id, attempts, next_attempt_at)
         values ($1, 'we_drain', $2, $3, now() - interval '1 second')`,
        [delivery, event, attempts],
      );
    }
    await pool.query(
      "insert into webhook_attempts (id, delivery_id, attempt, status_code, duration_ms) values ('wha_old', 'whd_old_retrying', 1, 500, 5)",
    );

    // The new server's migration: the old rows keep their shape.
    await migrateDatabase(url.toString(), folders.after);
    const webhooks = createWebhooks(db, {
      allowLocal: true,
      timeoutMs: 2_000,
      manualCooldownMs: 0,
    });
    const sent = await webhooks.deliver();
    assert.deepEqual(sent, { due: 2, sent: 2 });
    assert.deepEqual(
      hooks
        .at("/drain")
        .map((entry) => entry.headers["x-webhook-id"])
        .sort(),
      ["evt_old_queued", "evt_old_retrying"],
    );
    // The body is the stored event, as the old server would have sent it.
    const [{ payload } = { payload: null }] = (
      await pool.query(
        "select payload from webhook_events where id = 'evt_old_queued'",
      )
    ).rows as { payload: unknown }[];
    assert.equal(
      hooks
        .at("/drain")
        .find((entry) => entry.headers["x-webhook-id"] === "evt_old_queued")
        ?.body,
      JSON.stringify(payload),
    );
    assert.deepEqual(await webhooks.deliver(), { due: 0, sent: 0 });
    assert.equal(hooks.at("/drain").length, 2, "each was sent once");
    const drained = await db
      .select()
      .from(schema.webhookDeliveries)
      .where(
        inArray(schema.webhookDeliveries.id, [
          "whd_old_retrying",
          "whd_old_queued",
        ]),
      );
    assert.deepEqual(
      drained
        .map((row) => [row.id, row.status, row.attempts, row.appEventId])
        .sort(),
      [
        ["whd_old_queued", "delivered", 1, null],
        ["whd_old_retrying", "delivered", 2, null],
      ],
    );
    assert.equal(
      (
        await db
          .select()
          .from(schema.webhookAttempts)
          .where(eq(schema.webhookAttempts.deliveryId, "whd_old_retrying"))
      ).length,
      2,
      "its earlier attempt is kept, and one more",
    );

    // The old server, still running, queues one the old way: sent once.
    await pool.query(
      "insert into webhook_events (id, type, payload) values ('evt_old_late', 'user.signed_up', $1)",
      [JSON.stringify(legacy("evt_old_late", { user: { id: "late" } }))],
    );
    // Due a second ago on the database's clock, so the app's clock (which
    // decides what's due) can't be a little behind it.
    await pool.query(
      `insert into webhook_deliveries (id, endpoint_id, event_id, next_attempt_at, created_at)
       values ('whd_old_late', 'we_drain', 'evt_old_late', now() - interval '1 second', now())`,
    );
    assert.deepEqual(await webhooks.deliver(), { due: 1, sent: 1 });
    assert.deepEqual(await webhooks.deliver(), { due: 0, sent: 0 });

    // The new server queues from the outbox; the old server's worker
    // claims it, finds no event of its own and lets it be: it's sent once
    // its lease is over, not lost and not twice.
    const appEvents = createAppEvents(db, { worker: false });
    appEvents.addConsumer(webhooks.outbox);
    const eventId = await appEvents.userSignedUp({
      id: "user_new",
      email: "new@example.com",
      name: "New",
      emailVerified: false,
      createdAt: new Date(),
    });
    assert.ok(eventId);
    await pool.query(
      `update webhook_deliveries set claim_token = 'old-server', lease_until = now() + interval '2 minutes'
       where app_event_id = $1`,
      [eventId],
    );
    assert.deepEqual(await webhooks.deliver(), { due: 0, sent: 0 });
    await pool.query(
      "update webhook_deliveries set lease_until = now() - interval '1 second' where app_event_id = $1",
      [eventId],
    );
    assert.deepEqual(await webhooks.deliver(), { due: 1, sent: 1 });
    assert.deepEqual(await webhooks.deliver(), { due: 0, sent: 0 });
    assert.equal(
      hooks
        .at("/drain")
        .filter(
          (entry) =>
            entry.headers["x-webhook-id"] === eventId.replace(/^aev_/, "evt_"),
        ).length,
      1,
    );

    // An organisation's first payment from the outbox also leaves the
    // marker the old server checks, with nothing to send, so an old server
    // seeing a later invoice doesn't send payment.first again.
    await db
      .insert(schema.organization)
      .values({ id: "org_drain", name: "Drain Co", slug: "drain-co" });
    await db.transaction(async (tx) => {
      for (const listener of appEvents.hooks.invoicePaid)
        await listener(
          {
            eventId: "evt_stripe_drain",
            invoiceId: "in_drain",
            organizationId: "org_drain",
            stripeCustomerId: "cus_drain",
            subscriptionId: "sub_drain",
            plan: "pro",
            amountPaid: 2900,
            tax: 0,
            currency: "usd",
            billingReason: "subscription_create",
            paidAt: new Date(),
          },
          tx as unknown as BillingTransaction,
          { afterCommit: () => {} },
        );
    });
    const [marker] = await db
      .select()
      .from(schema.webhookEvents)
      .where(eq(schema.webhookEvents.key, "payment.first:org_drain"));
    assert.ok(marker);
    assert.equal(
      (marker.payload as { data: { invoice: { id: string } } }).data.invoice.id,
      "in_drain",
    );
    assert.equal(
      (
        await db
          .select()
          .from(schema.webhookDeliveries)
          .where(eq(schema.webhookDeliveries.eventId, marker.id))
      ).length,
      0,
    );
    // What the old server's queue() does with the key: nothing.
    const { rowCount } = await pool.query(
      "insert into webhook_events (id, type, key, payload) values ('evt_old_first', 'payment.first', 'payment.first:org_drain', '{}') on conflict (key) do nothing",
    );
    assert.equal(rowCount, 0);

    // The retry schedule is the one it always was: eight attempts over
    // about a day.
    assert.deepEqual(
      webhookBackoff.map((wait) => wait / 60_000),
      [1, 5, 30, 120, 300, 480, 600],
    );
    assert.equal(
      webhookBackoff.reduce((sum, wait) => sum + wait, 0) / 3_600_000,
      25.6,
    );
  } finally {
    await pool.end();
    await hooks.close();
    folders.remove();
    for (let tries = 0; tries < 100; tries++) {
      const { rows } = await admin.pool.query<{ open: number }>(
        "select count(*)::int as open from pg_stat_activity where datname = $1",
        [name],
      );
      if (!rows[0]?.open) break;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    await admin.pool.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await admin.pool.end();
  }
});
