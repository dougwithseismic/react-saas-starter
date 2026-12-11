import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { consentCookie, type Feed, type MetaEvents } from "@repo/contracts";
import { createDatabase, eq, gte, inArray, schema } from "@repo/db";
import type Stripe from "stripe";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import {
  createMetaEvents,
  eventPlatformSetup,
} from "../../src/modules/feeds/events.js";
import type {
  MerchantApi,
  ProductInput,
} from "../../src/modules/feeds/google.js";
import { type MetaGraph, metaConfig } from "../../src/modules/feeds/meta.js";
import {
  createPinterest,
  pinterestConfig,
} from "../../src/modules/feeds/pinterest.js";
import { PlatformError } from "../../src/modules/feeds/queue.js";
import { createFeeds } from "../../src/modules/feeds/service.js";
import { createTiktok, tiktokConfig } from "../../src/modules/feeds/tiktok.js";
import { testIp } from "./client-ip.js";

const sha256 = (value: string) =>
  createHash("sha256").update(value).digest("hex");

// Pinterest's Conversions API, TikTok's Events API and Google's Merchant
// API (PRD 103, part C2) against a database, each platform replaced by a
// fake: every event goes to each connected platform under one id with the
// feed's ids and the click ids kept after the yes; a platform's refused
// token pauses that platform alone; Pinterest's per-event refusals; test
// codes per platform, set by an admin; Purchase from the webhook's listener
// to all three; the Google feed's changed rows inserted and the rows that
// left removed, a few hundred a run, a refused row noted, a refused key
// holding the feed, a large removal held for an admin; one pushing feed per
// destination; and the audit log.
test("ad platforms: Pinterest and TikTok events beside Meta's, Google's Merchant API", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const startedAt = new Date();
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    META_DATASET_ID: "1234567890123",
    META_CAPI_ACCESS_TOKEN: "EAAtest-token-that-is-long-enough-1234567890",
    PINTEREST_AD_ACCOUNT_ID: "549755885175",
    PINTEREST_CONVERSIONS_TOKEN: "pina_test-conversions-token-1234567890",
    TIKTOK_PIXEL_CODE: "CTESTPIXEL1234567890",
    TIKTOK_EVENTS_ACCESS_TOKEN: "tiktok-test-events-token-1234567890",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
  const tag = `ads-${suffix}`;

  // Meta, Pinterest and TikTok, faked: what each was sent, and its answer.
  const metaSent: Record<string, unknown>[] = [];
  const graph: MetaGraph = {
    async sendEvents(input) {
      metaSent.push(...structuredClone(input.events));
    },
    async itemsBatch() {
      return [];
    },
    async batchStatus() {
      return { done: true, errors: [], errorCount: 0, warningCount: 0 };
    },
  };
  type Sent = { url: string; body: Record<string, unknown> };
  const pinterestSent: Sent[] = [];
  const tiktokSent: Sent[] = [];
  // Each answer, by the event ids in the request.
  let pinterestAnswer = (ids: string[]) =>
    Response.json({ events: ids.map(() => ({ status: "processed" })) });
  let tiktokAnswer = (_ids: string[]) =>
    Response.json({ code: 0, message: "OK", data: {} });
  const fakeFetch = (sent: Sent[], answer: () => (ids: string[]) => Response) =>
    (async (url: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      sent.push({ url: String(url), body });
      return answer()(
        (body.data as { event_id: string }[]).map((each) => each.event_id),
      );
    }) as typeof fetch;
  const pinterest = pinterestConfig(env);
  const tiktok = tiktokConfig(env);
  const meta = createMetaEvents(db, metaConfig(env), {
    graph,
    platforms: eventPlatformSetup(
      {
        config: pinterest,
        sender: createPinterest(pinterest, {
          fetch: fakeFetch(pinterestSent, () => pinterestAnswer),
        }),
      },
      {
        config: tiktok,
        sender: createTiktok(tiktok, {
          fetch: fakeFetch(tiktokSent, () => tiktokAnswer),
        }),
      },
    ),
  });

  // Google's Merchant API, faked: rows inserted and removed, and a refusal.
  const inserted: ProductInput[] = [];
  const removed: string[] = [];
  let googleRefuses: (offerId: string) => PlatformError | null = () => null;
  const merchant: MerchantApi = {
    async insert(input) {
      const refusal = googleRefuses(input.offerId);
      if (refusal) throw refusal;
      inserted.push(structuredClone(input));
    },
    async remove(offerId) {
      const refusal = googleRefuses(offerId);
      if (refusal) throw refusal;
      removed.push(offerId);
    },
  };
  const feeds = createFeeds(db, {
    siteName: async () => "Starter",
    origin: env.APP_ORIGIN,
    merchant,
    merchantConfig: { feedLabel: "GB", language: "en" },
  });
  const analytics = { capture() {}, identify() {}, async shutdown() {} };
  const auth = createAuth(db, env, analytics);
  // createApp's optional services in order, ending with the events and feeds.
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
    meta,
    feeds,
  );

  const users: string[] = [];
  const productIds: string[] = [];
  const orderIds: string[] = [];
  const [storeBefore] = await db.select().from(schema.storeSettings);
  const siteBefore = await db.select().from(schema.siteSettings);
  const feedsBefore = await db.select().from(schema.storeFeeds);
  const metaBefore = await db.select().from(schema.metaSettings);

  async function call(
    method: string,
    path: string,
    options: { cookie?: string; body?: unknown } = {},
  ) {
    return app.request(path, {
      method,
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        "x-forwarded-for": testIp(),
        "user-agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 Safari/605.1.15",
        ...(options.cookie ? { cookie: options.cookie } : {}),
      },
      ...(options.body === undefined
        ? {}
        : { body: JSON.stringify(options.body) }),
    });
  }
  async function ok<T>(response: Response, status = 200): Promise<T> {
    assert.equal(response.status, status, await response.clone().text());
    return response.json() as Promise<T>;
  }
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
  async function product(
    name: string,
    changes: Partial<typeof schema.storeProducts.$inferInsert>,
    variants: Partial<typeof schema.storeVariants.$inferInsert>[] = [{}],
  ) {
    const id = `${name}-${suffix}`;
    productIds.push(id);
    await db.insert(schema.storeProducts).values({
      id,
      slug: id,
      title: name,
      description: `<p>A ${name} worth having.</p>`,
      status: "active",
      media: [{ src: `/media/${name}.webp`, alt: name }],
      price: 2500,
      tags: [tag],
      ...changes,
    });
    await db.insert(schema.storeVariants).values(
      variants.map((variant, index) => ({
        id: `${id}-v${index}`,
        productId: id,
        position: index,
        ...variant,
      })),
    );
    return { id, variants: variants.map((_, index) => `${id}-v${index}`) };
  }
  const queued = (eventId: string) =>
    db
      .select()
      .from(schema.metaEvents)
      .where(eq(schema.metaEvents.eventId, eventId));
  const byPlatform = async (eventId: string) =>
    Object.fromEntries(
      (await queued(eventId)).map((row) => [row.platform, row]),
    );
  const eventId = () => `e${crypto.randomUUID().replaceAll("-", "")}`;
  /** The event as a platform received it, by its id. */
  const received = (sent: Sent[], id: string) =>
    sent
      .flatMap((each) => each.body.data as Record<string, unknown>[])
      .find((each) => each.event_id === id);
  const stored = async (id: string) => {
    const [row] = await db
      .select()
      .from(schema.storeFeeds)
      .where(eq(schema.storeFeeds.id, id));
    assert.ok(row);
    return row;
  };

  try {
    await db.delete(schema.storeFeeds);
    await db.delete(schema.metaSettings);
    await db
      .delete(schema.jobRuns)
      .where(eq(schema.jobRuns.name, "feeds:build"));
    await db.delete(schema.storeSettings);
    await db.insert(schema.storeSettings).values({
      id: "store",
      currency: "GBP",
      pricesIncludeTax: true,
      shippingZones: [],
    });
    const tee = await product(
      "tee",
      {
        options: [
          { name: "Colour", values: ["Bone"] },
          { name: "Size", values: ["M", "L"] },
        ],
      },
      [
        { options: ["Bone", "M"], sku: `TEE-M-${suffix}` },
        { options: ["Bone", "L"], sku: `TEE-L-${suffix}` },
      ],
    );
    const mug = await product("mug", { price: 1200 }, [
      { sku: `MUG-${suffix}` },
    ]);
    const teeM = `TEE-M-${suffix}`;
    const teeL = `TEE-L-${suffix}`;
    const mugId = `MUG-${suffix}`;

    const admin = await signup("ads-admin", "admin");
    const viewer = await signup("ads-viewer", "viewer");
    await ok(
      await call("PUT", "/api/admin/site/consent", {
        cookie: admin.cookie,
        body: {
          mode: "opt-in",
          regional: false,
          text: "",
          policyUrl: "/privacy",
        },
      }),
    );

    // --- What's connected, never a key ------------------------------------
    const first = await ok<MetaEvents>(
      await call("GET", "/api/admin/store/meta", { cookie: viewer.cookie }),
    );
    assert.deepEqual(
      first.platforms.map((each) => [
        each.platform,
        each.connected,
        each.missing,
      ]),
      [
        ["pinterest", true, []],
        ["tiktok", true, []],
        ["ga4", false, ["GA4_MEASUREMENT_ID", "GA4_API_SECRET"]],
        ["sgtm", false, ["SGTM_ENDPOINT"]],
      ],
    );
    assert.doesNotMatch(JSON.stringify(first), /pina_test|tiktok-test-events/);
    // The browser reports what it sees while the server events are on.
    const pixel = await ok<{ pixelId: string | null; serverEvents: boolean }>(
      await call("GET", "/api/store/meta/pixel"),
    );
    assert.equal(pixel.serverEvents, true);

    // --- One event, every platform, one id ----------------------------------
    const shopper = `exp_vid=${crypto.randomUUID()}; _fbp=fb.1.1793519000.42; _epik=dj0yJnU9epik${suffix}; _ttclid=E.C.P.${suffix}`;
    const consented = `${shopper}; ${consentCookie}=yes`;
    const page = `http://localhost:4300/store/product/${tee.id}`;
    const addOne = (cookie: string, id: string, variantId = tee.variants[0]) =>
      call("POST", "/api/store/meta/events", {
        cookie,
        body: {
          name: "AddToCart",
          eventId: id,
          variantId,
          quantity: 2,
          pageUrl: page,
        },
      });
    // No yes: nothing to any platform.
    const unasked = eventId();
    assert.equal(await ok(await addOne(shopper, unasked)), null);
    assert.equal((await queued(unasked)).length, 0);
    // Staff: never counted.
    const staff = eventId();
    await ok(await addOne(`${admin.cookie}; ${consentCookie}=yes`, staff));
    assert.equal((await queued(staff)).length, 0);

    const added = eventId();
    const pixelEvent = await ok<{
      eventId: string;
      data: { content_ids: string[] };
    }>(await addOne(consented, added));
    assert.deepEqual(pixelEvent.data.content_ids, [teeM]);
    const rows = await byPlatform(added);
    assert.deepEqual(Object.keys(rows).sort(), ["meta", "pinterest", "tiktok"]);
    await meta.kick();
    const pin = received(pinterestSent, added) as unknown as {
      event_name: string;
      user_data: Record<string, unknown>;
      custom_data: Record<string, unknown>;
    };
    assert.equal(pin.event_name, "add_to_cart");
    assert.equal(pin.user_data.click_id, `dj0yJnU9epik${suffix}`);
    assert.deepEqual(pin.custom_data.content_ids, [teeM]);
    assert.equal(pin.custom_data.value, "50");
    const tik = received(tiktokSent, added) as unknown as {
      event: string;
      user: Record<string, unknown>;
      properties: Record<string, unknown>;
      page: { url: string };
    };
    assert.equal(tik.event, "AddToCart");
    assert.equal(tik.user.ttclid, `E.C.P.${suffix}`);
    assert.equal(
      tik.user.external_id,
      sha256(/exp_vid=([^;]+)/.exec(shopper)?.[1] ?? ""),
    );
    assert.deepEqual(tik.properties.content_ids, [teeM]);
    assert.equal(tik.page.url, page);
    // Meta's own copy doesn't carry the others' click ids.
    const metaCopy = metaSent.find((each) => each.event_id === added);
    assert.ok(metaCopy);
    assert.doesNotMatch(JSON.stringify(metaCopy), /epik|E\.C\.P/);

    for (const row of Object.values(await byPlatform(added))) {
      assert.equal(row.status, "sent", row.platform);
      // Sent: the visitor's details go.
      assert.doesNotMatch(JSON.stringify(row.payload), /user_data|"user"/);
    }
    assert.equal(
      pinterestSent.at(-1)?.url,
      "https://api.pinterest.com/v5/ad_accounts/549755885175/events",
    );
    assert.equal(
      tiktokSent.at(-1)?.body.event_source_id,
      "CTESTPIXEL1234567890",
    );
    assert.equal("test_event_code" in (tiktokSent.at(-1)?.body ?? {}), false);
    // The same event again is the same event: nothing new queued.
    await ok(await addOne(consented, added));
    assert.equal((await queued(added)).length, 3);

    // --- Pinterest refuses one event: that one fails, the rest go -----------
    pinterestAnswer = (ids) =>
      Response.json({
        events: ids.map((id) =>
          id === refusedId
            ? { status: "failed", error_message: "Invalid event_source_url" }
            : { status: "processed" },
        ),
      });
    const refusedId = eventId();
    const fineId = eventId();
    // Sent together: the first add's run is still going when the second lands.
    await Promise.all([
      addOne(consented, refusedId),
      addOne(consented, fineId, tee.variants[1]),
    ]);
    await meta.kick();
    const refused = await byPlatform(refusedId);
    assert.equal(refused.pinterest?.status, "failed");
    assert.equal(refused.pinterest?.lastError, "Invalid event_source_url");
    assert.equal(refused.meta?.status, "sent");
    assert.equal(refused.tiktok?.status, "sent");
    assert.equal((await byPlatform(fineId)).pinterest?.status, "sent");
    pinterestAnswer = (ids) =>
      Response.json({ events: ids.map(() => ({ status: "processed" })) });

    // --- TikTok refuses the token: TikTok waits, the others go -------------
    tiktokAnswer = () =>
      Response.json({ code: 40105, message: "Access token is incorrect" });
    const waitingId = eventId();
    await addOne(consented, waitingId);
    await meta.kick();
    const waiting = await byPlatform(waitingId);
    assert.equal(waiting.tiktok?.status, "queued");
    assert.equal(waiting.tiktok?.attempts, 0, "a pause isn't an attempt");
    assert.match(waiting.tiktok?.lastError ?? "", /^Waiting: Access token/);
    assert.equal(waiting.meta?.status, "sent");
    assert.equal(waiting.pinterest?.status, "sent");
    const paused = await ok<MetaEvents>(
      await call("GET", "/api/admin/store/meta", { cookie: viewer.cookie }),
    );
    const tiktokShown = paused.platforms.find(
      (each) => each.platform === "tiktok",
    );
    assert.equal(tiktokShown?.paused?.reason, "Access token is incorrect");
    assert.equal(paused.status.paused, null, "Meta isn't paused");
    assert.equal(
      paused.platforms.find((each) => each.platform === "pinterest")?.paused,
      null,
    );
    // While paused, TikTok isn't tried; the others still are.
    tiktokAnswer = () => Response.json({ code: 0, message: "OK" });
    const triedTiktok = tiktokSent.length;
    const duringPause = eventId();
    await addOne(consented, duringPause);
    await meta.kick();
    assert.equal(tiktokSent.length, triedTiktok);
    assert.equal((await byPlatform(duringPause)).pinterest?.status, "sent");
    // An admin says try again: the waiting events go.
    const resumePath = "/api/admin/store/meta/platforms/tiktok/resume";
    assert.equal((await call("POST", resumePath, {})).status, 401);
    assert.equal(
      (await call("POST", resumePath, { cookie: viewer.cookie })).status,
      403,
    );
    const resumed = await ok<{ paused: unknown }>(
      await call("POST", resumePath, { cookie: admin.cookie }),
    );
    assert.equal(resumed.paused, null);
    await meta.kick();
    assert.equal((await byPlatform(waitingId)).tiktok?.status, "sent");
    assert.equal((await byPlatform(duringPause)).tiktok?.status, "sent");

    // --- Test codes, per platform, an admin's -------------------------------
    const settingsPath = "/api/admin/store/meta/platforms/tiktok";
    assert.equal(
      (
        await call("PUT", settingsPath, {
          cookie: viewer.cookie,
          body: { testEventCode: "TEST123" },
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await call("PUT", "/api/admin/store/meta/platforms/snapchat", {
          cookie: admin.cookie,
          body: { testEventCode: "TEST123" },
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await call("PUT", settingsPath, {
          cookie: admin.cookie,
          body: { testEventCode: "not a code!" },
        })
      ).status,
      400,
    );
    const saved = await ok<{ testEventCode: string; connected: boolean }>(
      await call("PUT", settingsPath, {
        cookie: admin.cookie,
        body: { testEventCode: "TEST123" },
      }),
    );
    assert.equal(saved.testEventCode, "TEST123");
    await ok(
      await call("PUT", "/api/admin/store/meta/platforms/pinterest", {
        cookie: admin.cookie,
        body: { testEventCode: "test" },
      }),
    );
    const tested = eventId();
    await addOne(consented, tested);
    await meta.kick();
    const testedRows = await byPlatform(tested);
    assert.equal(testedRows.tiktok?.testCode, "TEST123");
    assert.equal(
      testedRows.meta?.testCode,
      null,
      "Meta's own code stands apart",
    );
    assert.equal(tiktokSent.at(-1)?.body.test_event_code, "TEST123");
    assert.match(pinterestSent.at(-1)?.url ?? "", /\/events\?test=true$/);
    const listed = await ok<MetaEvents>(
      await call("GET", "/api/admin/store/meta", { cookie: viewer.cookie }),
    );
    const shownTest = listed.events.find(
      (each) => each.eventId === tested && each.platform === "tiktok",
    );
    assert.equal(shownTest?.test, true);
    assert.deepEqual(shownTest?.contentIds, [teeM]);
    assert.equal(shownTest?.value, 50);
    for (const platform of ["pinterest", "tiktok"] as const)
      await ok(
        await call("PUT", `/api/admin/store/meta/platforms/${platform}`, {
          cookie: admin.cookie,
          body: { testEventCode: "" },
        }),
      );

    // --- Purchase, from the webhook's listener, to every platform -----------
    const orderId = `order-${suffix}`;
    orderIds.push(orderId);
    const sessionId = `cs_test_ads_${suffix}`;
    await db.insert(schema.storeOrders).values({
      id: orderId,
      status: "paid",
      stripeSessionId: sessionId,
      currency: "gbp",
      subtotal: 3700,
      total: 3700,
      email: `Buyer-${suffix}@Example.com`,
      phone: "+44 7700 900123",
      country: "GB",
      paidAt: new Date(),
      attribution: {
        fbp: null,
        fbc: null,
        epik: `dj0yJnU9epik${suffix}`,
        ttclid: `E.C.P.${suffix}`,
        ip: "203.0.113.7",
        userAgent: "Mozilla/5.0",
        pageUrl: "http://localhost:4300/checkout",
        consent: "yes",
        tracked: true,
      },
    });
    await db.insert(schema.storeOrderItems).values([
      {
        id: `${orderId}-1`,
        orderId,
        position: 0,
        title: "tee",
        kind: "physical",
        productId: tee.id,
        variantId: tee.variants[0],
        sku: teeM,
        unitPrice: 2500,
        quantity: 1,
      },
      {
        id: `${orderId}-2`,
        orderId,
        position: 1,
        title: "mug",
        kind: "physical",
        productId: mug.id,
        variantId: mug.variants[0],
        sku: mugId,
        unitPrice: 1200,
        quantity: 1,
      },
    ]);
    const after: (() => void)[] = [];
    const listener = meta.hooks.storeSession[0];
    assert.ok(listener);
    await db.transaction(async (tx) =>
      listener(
        {
          eventId: `evt_ads_${suffix}`,
          kind: "completed",
          session: {
            id: sessionId,
            metadata: { storeOrderId: orderId },
            customer_details: null,
          } as unknown as Stripe.Checkout.Session,
          at: new Date(),
          paymentIntentId: null,
        },
        tx as never,
        { afterCommit: (task) => after.push(task) },
      ),
    );
    for (const task of after) task();
    await meta.kick();
    const bought = await byPlatform(`purchase:${sessionId}`);
    assert.deepEqual(Object.keys(bought).sort(), [
      "meta",
      "pinterest",
      "tiktok",
    ]);
    for (const row of Object.values(bought)) {
      assert.equal(row.status, "sent", row.platform);
      assert.equal(row.orderId, orderId);
    }
    const pinPurchase = received(pinterestSent, `purchase:${sessionId}`);
    assert.equal(pinPurchase?.event_name, "checkout");
    const pinUser = pinPurchase?.user_data as Record<string, unknown>;
    assert.deepEqual(pinUser.em, [sha256(`buyer-${suffix}@example.com`)]);
    assert.equal(pinUser.click_id, `dj0yJnU9epik${suffix}`);
    assert.deepEqual(
      (pinPurchase?.custom_data as Record<string, unknown> | undefined)
        ?.content_ids,
      [teeM, mugId],
    );
    const tikPurchase = received(tiktokSent, `purchase:${sessionId}`);
    assert.equal(tikPurchase?.event, "Purchase");
    const tikUser = tikPurchase?.user as Record<string, unknown>;
    assert.equal(tikUser.phone, sha256("+447700900123"));
    assert.equal(tikUser.ttclid, `E.C.P.${suffix}`);
    assert.equal(
      (tikPurchase?.properties as Record<string, unknown> | undefined)?.value,
      37,
    );
    // Once per order and platform, however often Stripe says so.
    await db.transaction(async (tx) =>
      listener(
        {
          eventId: `evt_ads_again_${suffix}`,
          kind: "completed",
          session: {
            id: sessionId,
            metadata: { storeOrderId: orderId },
          } as unknown as Stripe.Checkout.Session,
          at: new Date(),
          paymentIntentId: null,
        },
        tx as never,
        { afterCommit: () => {} },
      ),
    );
    assert.equal((await queued(`purchase:${sessionId}`)).length, 3);

    // --- Google: the feed's changes, through the Merchant API ---------------
    const feedList = await ok<{
      merchant: { connected: boolean; missing: string[] };
    }>(await call("GET", "/api/admin/store/feeds", { cookie: viewer.cookie }));
    assert.deepEqual(feedList.merchant, { connected: true, missing: [] });
    const google = await ok<Feed>(
      await call("POST", "/api/admin/store/feeds", {
        cookie: admin.cookie,
        body: {
          name: "Google shop",
          destination: "google",
          rules: { tags: [tag] },
        },
      }),
      201,
    );
    assert.equal(google.push, false, "a new feed never sends on its own");
    await feeds.idle();
    assert.equal(inserted.length, 0);
    const switched = await ok<Feed>(
      await call("PUT", `/api/admin/store/feeds/${google.id}`, {
        cookie: admin.cookie,
        body: { push: true },
      }),
    );
    assert.equal(switched.push, true);
    await feeds.idle();
    assert.deepEqual(
      inserted.map((each) => each.offerId).sort(),
      [mugId, teeL, teeM].sort(),
    );
    const mugInput = inserted.find((each) => each.offerId === mugId);
    assert.equal(mugInput?.feedLabel, "GB");
    assert.equal(mugInput?.contentLanguage, "en");
    assert.deepEqual(mugInput?.productAttributes.price, {
      amountMicros: "12000000",
      currencyCode: "GBP",
    });
    assert.equal(mugInput?.productAttributes.availability, "IN_STOCK");
    assert.match(
      (await stored(google.id)).pushStatus ?? "",
      /^Sent 3 changes to Google$/,
    );
    const shownFeed = await ok<{ feed: Feed }>(
      await call("GET", `/api/admin/store/feeds/${google.id}`, {
        cookie: viewer.cookie,
      }),
    );
    assert.match(shownFeed.feed.pushedAt ?? "", /^\d{4}-/);

    // Only what changed goes.
    inserted.length = 0;
    await db
      .update(schema.storeProducts)
      .set({ price: 1500, updatedAt: new Date() })
      .where(eq(schema.storeProducts.id, mug.id));
    await feeds.tick();
    assert.deepEqual(
      inserted.map((each) => each.offerId),
      [mugId],
    );
    assert.equal(
      inserted[0]?.productAttributes.price &&
        (inserted[0].productAttributes.price as { amountMicros: string })
          .amountMicros,
      "15000000",
    );

    // A row Google refuses is noted, and not sent again until it changes.
    inserted.length = 0;
    googleRefuses = (offerId) =>
      offerId === teeL
        ? new PlatformError(
            "[price] Price must be positive",
            400,
            "INVALID_PRICE_MUST_BE_POSITIVE",
            "event",
          )
        : null;
    await db
      .update(schema.storeProducts)
      .set({ title: "Heavy tee", updatedAt: new Date() })
      .where(eq(schema.storeProducts.id, tee.id));
    await feeds.tick();
    assert.deepEqual(
      inserted.map((each) => each.offerId),
      [teeM],
    );
    assert.match(
      (await stored(google.id)).pushStatus ?? "",
      new RegExp(
        `^Sent 1 change to Google; Google refused 1: ${teeL}: \\[price\\]`,
      ),
    );
    googleRefuses = () => null;
    inserted.length = 0;
    await feeds.tick();
    assert.equal(inserted.length, 0, "the refused row waits for a change");

    // A row that leaves the feed is removed.
    await db
      .update(schema.storeVariants)
      .set({ available: false })
      .where(eq(schema.storeVariants.id, tee.variants[1] ?? ""));
    await db
      .update(schema.storeProducts)
      .set({ updatedAt: new Date() })
      .where(eq(schema.storeProducts.id, tee.id));
    await feeds.tick();
    assert.deepEqual(removed, [teeL]);

    // The key refused: the feed stops until an admin sends again.
    googleRefuses = () =>
      new PlatformError(
        "The caller does not have permission",
        403,
        "PERMISSION_DENIED",
        "auth",
      );
    await db
      .update(schema.storeProducts)
      .set({ price: 1600, updatedAt: new Date() })
      .where(eq(schema.storeProducts.id, mug.id));
    await feeds.tick();
    const held = await stored(google.id);
    assert.deepEqual(held.pushHold, {
      kind: "refused",
      message: "Google refused the token: The caller does not have permission",
    });
    assert.match(held.pushStatus ?? "", /^Stopped: Google refused the changes/);
    googleRefuses = () => null;
    inserted.length = 0;
    await feeds.tick();
    assert.equal(inserted.length, 0, "held until an admin sends again");
    const sendAgain = `/api/admin/store/feeds/${google.id}/push`;
    assert.equal(
      (await call("POST", sendAgain, { cookie: viewer.cookie })).status,
      403,
    );
    const again = await ok<Feed>(
      await call("POST", sendAgain, { cookie: admin.cookie }),
    );
    assert.equal(again.pushHold, null);
    await feeds.idle();
    assert.deepEqual(
      inserted.map((each) => each.offerId),
      [mugId],
    );

    // A few hundred a run: the rest go on the schedule's next runs.
    const sizes = Array.from({ length: 305 }, (_, index) => `S${index}`);
    const sock = await product(
      "sock",
      { options: [{ name: "Size", values: sizes }], price: 500 },
      sizes.map((size) => ({ options: [size], sku: `SOCK-${size}-${suffix}` })),
    );
    inserted.length = 0;
    await feeds.tick();
    assert.equal(inserted.length, 300);
    const partway = await stored(google.id);
    assert.match(
      partway.pushStatus ?? "",
      /; the other 5 go in the next few minutes$/,
    );
    assert.ok(partway.pushRetryAt);
    await feeds.tick();
    assert.equal(inserted.length, 305);
    assert.equal((await stored(google.id)).pushRetryAt, null);

    // A large removal is held for an admin.
    removed.length = 0;
    await db
      .update(schema.storeProducts)
      .set({ status: "draft", updatedAt: new Date() })
      .where(eq(schema.storeProducts.id, sock.id));
    await feeds.tick();
    assert.equal(removed.length, 0);
    const guarded = await stored(google.id);
    assert.equal(guarded.pushHold?.kind, "archive");
    assert.match(
      guarded.pushStatus ?? "",
      /^Held: this would remove 305 of the 307 rows Google has/,
    );
    await ok(await call("POST", sendAgain, { cookie: admin.cookie }));
    await feeds.idle();
    assert.equal(removed.length, 300);
    await feeds.tick();
    assert.equal(removed.length, 305, "the agreed removal finishes");
    assert.equal((await stored(google.id)).pushHold, null);

    // One pushing feed per destination.
    const second = await ok<Feed>(
      await call("POST", "/api/admin/store/feeds", {
        cookie: admin.cookie,
        body: {
          name: "Google two",
          destination: "google",
          rules: { tags: [tag] },
        },
      }),
      201,
    );
    await ok(
      await call("PUT", `/api/admin/store/feeds/${second.id}`, {
        cookie: admin.cookie,
        body: { push: true },
      }),
    );
    assert.equal((await stored(google.id)).push, false);
    assert.equal((await stored(second.id)).push, true);
    // Pinterest's and TikTok's feeds are fetched: they never send.
    assert.equal(
      (
        await call("POST", "/api/admin/store/feeds", {
          cookie: admin.cookie,
          body: {
            name: "Pins",
            destination: "pinterest",
            rules: { tags: [tag] },
            push: true,
          },
        })
      ).status,
      400,
    );
    await feeds.idle();

    // The audit log.
    const audited = await db
      .select()
      .from(schema.auditLog)
      .where(gte(schema.auditLog.createdAt, startedAt));
    const actions = new Set(audited.map((row) => row.action));
    for (const action of [
      "store.ad_platform_settings_updated",
      "store.ad_platform_resumed",
      "store.feed_push_resumed",
    ])
      assert.ok(actions.has(action), action);
    const resumedRow = audited.find(
      (row) => row.action === "store.ad_platform_resumed",
    );
    assert.equal(resumedRow?.actorId, admin.id);
  } finally {
    await feeds.idle();
    await db.delete(schema.storeFeeds);
    if (feedsBefore.length)
      await db.insert(schema.storeFeeds).values(feedsBefore);
    await db
      .delete(schema.metaEvents)
      .where(gte(schema.metaEvents.createdAt, startedAt));
    await db.delete(schema.metaSettings);
    if (metaBefore.length)
      await db.insert(schema.metaSettings).values(metaBefore);
    await db
      .delete(schema.jobRuns)
      .where(eq(schema.jobRuns.name, "feeds:build"));
    if (orderIds.length)
      await db
        .delete(schema.storeOrders)
        .where(inArray(schema.storeOrders.id, orderIds));
    if (productIds.length)
      await db
        .delete(schema.storeProducts)
        .where(inArray(schema.storeProducts.id, productIds));
    await db.delete(schema.storeSettings);
    if (storeBefore) await db.insert(schema.storeSettings).values(storeBefore);
    await db.delete(schema.siteSettings);
    if (siteBefore.length)
      await db.insert(schema.siteSettings).values(siteBefore);
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
