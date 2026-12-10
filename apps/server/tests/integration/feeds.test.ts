import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  type CheckoutSession,
  consentCookie,
  type Feed,
  type FeedDetail,
  type MetaEvents,
  type MetaPixelEvent,
} from "@repo/contracts";
import { createDatabase, eq, gte, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { combineHooks } from "../../src/modules/billing/hooks.js";
import { createBilling } from "../../src/modules/billing/service.js";
import type {
  BillingGateway,
  StoreCheckoutGateway,
} from "../../src/modules/billing/stripe.js";
import { createMetaEvents } from "../../src/modules/feeds/events.js";
import { feedsFor, metaEventsFromEnv } from "../../src/modules/feeds/index.js";
import {
  type CatalogBatchStatus,
  type CatalogRequest,
  type MetaGraph,
  MetaGraphError,
  type MetaServerEvent,
  metaConfig,
} from "../../src/modules/feeds/meta.js";
import { createSiteSettings } from "../../src/modules/seo/settings.js";
import { storeOrderHooks } from "../../src/modules/store/orders.js";
import { testIp } from "./client-ip.js";

const webhookSecret = "whsec_starter_feeds_test";
function sign(payload: string) {
  const timestamp = Math.floor(Date.now() / 1000);
  const digest = createHmac("sha256", webhookSecret)
    .update(`${timestamp}.${payload}`)
    .digest("hex");
  return `t=${timestamp},v1=${digest}`;
}
/** A Stripe event fixture with its event id and object fields replaced. */
function stripeEvent(
  name: string,
  id: string,
  object: Record<string, unknown>,
  type?: string,
) {
  const event = JSON.parse(
    readFileSync(
      new URL(`../fixtures/stripe/${name}.json`, import.meta.url),
      "utf8",
    ),
  );
  event.id = id;
  event.created = Math.floor(Date.now() / 1000);
  if (type) event.type = type;
  Object.assign(event.data.object, object);
  return JSON.stringify(event);
}
const sha256 = (value: string) =>
  createHash("sha256").update(value).digest("hex");

// Product feeds and Meta's events (PRD 103, part A) against a database, with
// Meta and Stripe replaced by fakes: admin roles (a viewer never reads the
// address), the feed at its private address (and a rotated one's 404), rows
// held back with reasons, digital products left out until opted in, stock
// changes on the schedule's build under its lease, catalogue pushes of what
// changed only once an admin switches them on, Meta's batch results read
// back, a busy Meta waited for, a refusal and a large archive held for an
// admin, rows that leave archived, the pixel's events only with a yes the
// opt-in banner asked for and never for staff, Purchase from Stripe's webhook
// alone (once), delivery with a test code, a refused token pausing the queue,
// everything off without Meta's keys, the audit log and the agent tools.
test("product feeds and Meta's events: feeds, consent, Purchase from the webhook", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const startedAt = new Date();
  const base = {
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    STRIPE_SECRET_KEY: "sk_test_starter_feeds",
    STRIPE_WEBHOOK_SECRET: webhookSecret,
    STRIPE_PUBLISHABLE_KEY: "pk_test_starter_feeds",
  };
  const env = readEnvironment({
    ...base,
    META_DATASET_ID: "1234567890123",
    META_CATALOG_ID: "9876543210987",
    META_CAPI_ACCESS_TOKEN: "EAAtest-token-that-is-long-enough-1234567890",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
  const tag = `feed-${suffix}`;

  // Meta, faked: the events sent and the catalogue's changes.
  const sent: { events: MetaServerEvent[]; testEventCode?: string }[] = [];
  const batches: CatalogRequest[][] = [];
  let metaRefuses: MetaGraphError | null = null;
  // The catalogue: every call (refused ones too), a refusal to give, and
  // what Meta made of each batch when it's asked.
  let catalogCalls = 0;
  let catalogRefuses: MetaGraphError | null = null;
  const tookAll = (): CatalogBatchStatus => ({
    done: true,
    errors: [],
    errorCount: 0,
    warningCount: 0,
  });
  let batchResult: (handle: string) => CatalogBatchStatus = tookAll;
  const polled: string[] = [];
  const graph: MetaGraph = {
    async sendEvents(input) {
      if (metaRefuses) throw metaRefuses;
      sent.push(structuredClone(input));
    },
    async itemsBatch(requests) {
      catalogCalls += 1;
      if (catalogRefuses) throw catalogRefuses;
      batches.push(structuredClone(requests));
      return [`h${batches.length}`];
    },
    async batchStatus(handle) {
      polled.push(handle);
      return batchResult(handle);
    },
  };
  const meta = createMetaEvents(db, metaConfig(env), { graph });

  // Stripe, faked.
  let sessions = 0;
  const storeGateway: StoreCheckoutGateway = {
    async createSession() {
      sessions += 1;
      const id = `cs_test_feeds_${suffix}_${sessions}`;
      return { id, clientSecret: `${id}_secret_test` };
    },
    async expireSession() {
      return "expired";
    },
    async createDiscount(input) {
      return { couponId: `coupon_${input.code}` };
    },
    async retirePromotionCode() {},
    async refund(input) {
      return {
        id: `re_feeds_${suffix}`,
        status: "pending",
        amount: input.amount,
      };
    },
  };
  const gateway: BillingGateway = {
    async createCustomer() {
      return "cus_unused";
    },
    async createCheckout() {
      return "https://checkout.stripe.com/unused";
    },
    async createPortal() {
      return "https://billing.stripe.com/unused";
    },
    async listInvoices() {
      return [];
    },
    async findInvoiceForPayment() {
      return null;
    },
    async invoicePromotionCodes() {
      return [];
    },
  };
  const billing = createBilling(db, env, {
    gateway,
    storeGateway,
    hooks: combineHooks(
      storeOrderHooks({
        appOrigin: env.APP_ORIGIN,
        events: { async enqueue() {} },
        sendEmail: async () => {},
        emailReady: false,
      }),
      meta.hooks,
    ),
  });
  const analytics = { capture() {}, identify() {}, async shutdown() {} };
  const auth = createAuth(db, env, analytics);
  // The server's own feeds, as its schedule runs them, shared with the app
  // as the server shares them.
  const siteSettings = createSiteSettings(db);
  const feeds = feedsFor(db, env, meta, {
    siteName: () =>
      siteSettings.current().then((saved) => saved.name || env.APP_NAME),
  });
  // createApp's optional services in order, ending with Meta's events and
  // the feeds.
  const app = createApp(
    db,
    auth,
    env,
    undefined,
    billing,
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
  // The same site without Meta's keys (production today).
  const offEnv = readEnvironment(base);
  const offMeta = metaEventsFromEnv(db, offEnv);
  const offApp = createApp(db, createAuth(db, offEnv, analytics), offEnv);

  const users: string[] = [];
  const productIds: string[] = [];
  const categoryId = `cat-${suffix}`;
  const [storeBefore] = await db.select().from(schema.storeSettings);
  const siteBefore = await db.select().from(schema.siteSettings);
  const feedsBefore = await db.select().from(schema.storeFeeds);
  const metaBefore = await db.select().from(schema.metaSettings);

  async function call(
    method: string,
    path: string,
    options: { cookie?: string; body?: unknown; ua?: string } = {},
    target = app,
  ) {
    return target.request(path, {
      method,
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        "x-forwarded-for": testIp(),
        "user-agent":
          options.ua ??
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
  async function deliver(payload: string) {
    const response = await app.request("/api/billing/webhook", {
      method: "POST",
      headers: { "stripe-signature": sign(payload) },
      body: payload,
    });
    return ok<{ received: boolean; duplicate?: boolean }>(response);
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
  const pathOf = (url: string | undefined) => new URL(url ?? "").pathname;
  async function queued(eventId: string) {
    return db
      .select()
      .from(schema.metaEvents)
      .where(eq(schema.metaEvents.eventId, eventId));
  }
  const eventId = () => `e${crypto.randomUUID().replaceAll("-", "")}`;
  async function stored(id: string) {
    const [row] = await db
      .select()
      .from(schema.storeFeeds)
      .where(eq(schema.storeFeeds.id, id));
    assert.ok(row);
    return row;
  }

  const sentIds = () =>
    sent.flatMap((batch) => batch.events.map((event) => event.event_id));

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
      shippingZones: [
        {
          name: "UK",
          countries: ["GB"],
          rates: [{ name: "Standard", amount: 450, freeOver: null }],
        },
      ],
    });
    // A tee in two sizes; one with no picture; an ebook; a counted mug; a draft.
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
    const bare = await product("bare", { media: [] });
    const ebook = await product("ebook", { kind: "digital", price: 900 });
    const mug = await product("mug", { trackStock: true, price: 1200 }, [
      { stock: 1, sku: `MUG-${suffix}` },
    ]);
    const draft = await product("draft", { status: "draft" });
    const teeM = `TEE-M-${suffix}`;
    const teeL = `TEE-L-${suffix}`;
    const mugId = `MUG-${suffix}`;

    const admin = await signup("feeds-admin", "admin");
    // The cookie banner's mode, as an admin sets it.
    const setConsent = async (mode: "off" | "notice" | "opt-in") =>
      ok(
        await call("PUT", "/api/admin/site/consent", {
          cookie: admin.cookie,
          body: { mode, regional: false, text: "", policyUrl: "/privacy" },
        }),
      );
    const viewer = await signup("feeds-viewer", "viewer");
    const member = await signup("feeds-member");

    // --- Admin only, checked on the server --------------------------------
    assert.equal((await call("GET", "/api/admin/store/feeds")).status, 401);
    assert.equal(
      (await call("GET", "/api/admin/store/feeds", { cookie: member.cookie }))
        .status,
      403,
    );
    const listed = await ok<{ feeds: Feed[]; meta: { pixel: boolean } }>(
      await call("GET", "/api/admin/store/feeds", { cookie: viewer.cookie }),
    );
    assert.equal(listed.feeds.length, 0);
    assert.equal(listed.meta.pixel, true);
    const feedInput = {
      name: "Meta shop",
      rules: { tags: [tag] },
      titleTemplate: "{product}, {colour}, {size}",
      labels: [
        { source: "text", text: "Summer" },
        { source: "price_band", bands: [1000, 2000] },
        { source: "none" },
        { source: "none" },
        { source: "none" },
      ],
    };
    assert.equal(
      (
        await call("POST", "/api/admin/store/feeds", {
          cookie: viewer.cookie,
          body: feedInput,
        })
      ).status,
      403,
      "a viewer reads, and doesn't change",
    );
    assert.equal(
      (
        await call("PUT", "/api/admin/store/meta", {
          cookie: member.cookie,
          body: { testEventCode: "", limitedDataUse: true },
        })
      ).status,
      403,
    );

    // --- A feed, built at once; sending to Meta is the admin's switch -----
    const feed = await ok<Feed>(
      await call("POST", "/api/admin/store/feeds", {
        cookie: admin.cookie,
        body: feedInput,
      }),
      201,
    );
    assert.equal(feed.push, false, "a new feed never sends on its own");
    assert.equal(feed.rows, 3, "the tee's two sizes and the mug");
    assert.match(
      feed.urls.xml ?? "",
      new RegExp(`^http://localhost:4300/feeds/${feed.id}/[0-9a-f]{32}\\.xml$`),
    );
    assert.equal(feed.urls.hidden, false);
    await feeds.idle();
    assert.equal(catalogCalls, 0, "nothing sent before the switch");
    // A viewer sees the feed, never its address.
    const viewed = await ok<{ feeds: Feed[] }>(
      await call("GET", "/api/admin/store/feeds", { cookie: viewer.cookie }),
    );
    assert.equal(viewed.feeds[0]?.urls.hidden, true);
    assert.doesNotMatch(JSON.stringify(viewed), /[0-9a-f]{32}/);
    const switched = await ok<Feed>(
      await call("PUT", `/api/admin/store/feeds/${feed.id}`, {
        cookie: admin.cookie,
        body: { push: true },
      }),
    );
    assert.equal(switched.push, true);
    await feeds.idle();
    assert.equal(batches.length, 1);
    assert.deepEqual(
      batches[0]?.map((request) => [request.method, request.data.id]).sort(),
      [
        ["UPDATE", mugId],
        ["UPDATE", teeL],
        ["UPDATE", teeM],
      ],
    );
    const pushedMug = batches[0]?.find((request) => request.data.id === mugId);
    assert.equal(
      (pushedMug?.data as { price?: string } | undefined)?.price,
      "12.00 GBP",
    );
    // Meta works through a batch later: the schedule reads back how it went.
    assert.match(
      (await stored(feed.id)).pushStatus ?? "",
      /^Sent 3 changes to Meta's catalogue; waiting for Meta's results$/,
    );
    batchResult = () => ({
      done: false,
      errors: [],
      errorCount: 0,
      warningCount: 0,
    });
    await feeds.tick();
    assert.deepEqual(polled, ["h1"]);
    assert.match((await stored(feed.id)).pushStatus ?? "", /waiting/);
    batchResult = () => ({ ...tookAll(), warningCount: 1 });
    await feeds.tick();
    const read = await stored(feed.id);
    assert.equal(read.pushStatus, "Meta took all 3 changes (1 warning)");
    assert.deepEqual(read.pushBatches, []);
    batchResult = tookAll;

    // The file Meta fetches: no session needed, only the address.
    const xml = await call("GET", pathOf(feed.urls.xml));
    assert.equal(xml.status, 200);
    assert.match(xml.headers.get("content-type") ?? "", /^application\/xml/);
    assert.equal(xml.headers.get("x-robots-tag"), "noindex, nofollow");
    assert.equal(xml.headers.get("cache-control"), "no-store");
    const body = await xml.text();
    assert.match(body, /xmlns:g="http:\/\/base\.google\.com\/ns\/1\.0"/);
    assert.match(body, new RegExp(`<g:id>${teeM}</g:id>`));
    assert.match(body, /<g:title>tee, Bone, M<\/g:title>/);
    assert.match(
      body,
      /<g:image_link>http:\/\/localhost:4300\/media\/tee\.webp/,
    );
    assert.match(body, /<g:custom_label_0>Summer<\/g:custom_label_0>/);
    assert.match(body, /<g:brand>[^<]+<\/g:brand>/);
    assert.doesNotMatch(body, new RegExp(`${bare.id}|${ebook.id}|${draft.id}`));
    const csv = await call("GET", pathOf(feed.urls.csv));
    assert.equal(csv.status, 200);
    assert.match(csv.headers.get("content-type") ?? "", /^text\/csv/);
    const csvText = await csv.text();
    assert.match(csvText, /^id,item_group_id,title,description,availability/);
    assert.match(csvText, new RegExp(`${mugId},${mug.id},`));
    // A wrong token, a made-up feed, or a bad name: the same plain 404.
    const wrong = pathOf(feed.urls.xml).replace(/[0-9a-f]{32}/, "0".repeat(32));
    assert.equal((await call("GET", wrong)).status, 404);
    assert.equal(
      (await call("GET", `/feeds/${crypto.randomUUID()}/${"a".repeat(32)}.xml`))
        .status,
      404,
    );
    assert.equal(
      (await call("GET", pathOf(feed.urls.xml).replace(".xml", ".json")))
        .status,
      404,
    );

    // Health: held back with the reason, left out by a rule, the rest in.
    const detail = await ok<FeedDetail>(
      await call("GET", `/api/admin/store/feeds/${feed.id}`, {
        cookie: viewer.cookie,
      }),
    );
    assert.equal(detail.feed.urls.hidden, true, "only admins read the address");
    assert.doesNotMatch(detail.feed.urls.xml ?? "", /[0-9a-f]{32}/);
    const reportOf = (shown: FeedDetail, id: string) =>
      shown.products.find((each) => each.productId === id);
    assert.equal(reportOf(detail, bare.id)?.status, "held");
    assert.deepEqual(reportOf(detail, bare.id)?.reasons, ["No image"]);
    assert.equal(reportOf(detail, ebook.id)?.status, "excluded");
    assert.match(reportOf(detail, ebook.id)?.reasons[0] ?? "", /^Digital/);
    assert.equal(reportOf(detail, draft.id)?.status, "excluded");
    assert.equal(reportOf(detail, tee.id)?.status, "in");
    assert.equal(reportOf(detail, tee.id)?.rows, 2);
    assert.equal(detail.products[0]?.status, "held", "held back comes first");
    assert.deepEqual(
      detail.preview.map((row) => row.id).sort(),
      [mugId, teeL, teeM].sort(),
    );
    assert.equal(detail.fetches.length, 2, "both fetches are logged");
    assert.equal(detail.feed.held, 1);

    // --- A new address: the old one stops at once -------------------------
    const rotated = await ok<Feed>(
      await call("POST", `/api/admin/store/feeds/${feed.id}/token`, {
        cookie: admin.cookie,
      }),
    );
    assert.notEqual(rotated.urls.xml, feed.urls.xml);
    assert.equal((await call("GET", pathOf(feed.urls.xml))).status, 404);
    assert.equal((await call("GET", pathOf(rotated.urls.xml))).status, 200);

    // --- A product's feed details: an ebook opted in, a GTIN, a category ---
    assert.equal(
      (
        await call("PUT", `/api/admin/store/feed-products/${ebook.id}`, {
          cookie: viewer.cookie,
          body: { allowDigital: true },
        })
      ).status,
      403,
    );
    const ebookDetails = await ok<{ details: { allowDigital: boolean } }>(
      await call("PUT", `/api/admin/store/feed-products/${ebook.id}`, {
        cookie: admin.cookie,
        body: { allowDigital: true },
      }),
    );
    assert.equal(ebookDetails.details.allowDigital, true);
    const teeDetails = await ok<{
      variants: { id: string; feedId: string }[];
      details: { identifiers: Record<string, { gtin: string }> };
    }>(
      await call("PUT", `/api/admin/store/feed-products/${tee.id}`, {
        cookie: admin.cookie,
        body: {
          brand: "Acme",
          identifiers: {
            [tee.variants[0] ?? ""]: { gtin: "05012345678900" },
            "someone-elses-variant": { gtin: "12345678" },
          },
        },
      }),
    );
    assert.deepEqual(Object.keys(teeDetails.details.identifiers), [
      tee.variants[0],
    ]);
    assert.equal(teeDetails.variants[0]?.feedId, teeM);
    await db.insert(schema.storeCategories).values({
      id: categoryId,
      slug: categoryId,
      title: "Shirts",
    });
    await db
      .insert(schema.storeProductCategories)
      .values({ productId: tee.id, categoryId });
    await ok(
      await call("PUT", "/api/admin/store/feed-categories", {
        cookie: admin.cookie,
        body: {
          categories: [
            { categoryId, googleCategory: "Apparel & Accessories > Clothing" },
          ],
        },
      }),
    );
    // The ebook needs the feed's own digital rule too.
    const updated = await ok<Feed>(
      await call("PUT", `/api/admin/store/feeds/${feed.id}`, {
        cookie: admin.cookie,
        body: { rules: { tags: [tag], digital: true } },
      }),
    );
    assert.equal(updated.rows, 4);
    const opted = await ok<FeedDetail>(
      await call("GET", `/api/admin/store/feeds/${feed.id}`, {
        cookie: admin.cookie,
      }),
    );
    const previewOf = (id: string) =>
      opted.preview.find((row) => row.id === id) ?? {};
    assert.equal(previewOf(teeM).gtin, "05012345678900");
    assert.equal(previewOf(teeM).brand, "Acme");
    assert.equal(previewOf(teeL).identifier_exists, "no");
    assert.equal(
      previewOf(teeM).google_product_category,
      "Apparel & Accessories > Clothing",
    );
    assert.equal(previewOf(teeM).product_type, "Shirts");
    assert.equal(reportOf(opted, ebook.id)?.status, "in");

    // --- Stock runs out: the schedule's build says so, and pushes the change
    // (once the saves' background build is done).
    await feeds.idle();
    const pushes = batches.length;
    assert.ok(pushes > 1, "the saves' changes went in the background");
    const mugStock = (stock: number) =>
      db
        .update(schema.storeVariants)
        .set({ stock })
        .where(eq(schema.storeVariants.id, mug.variants[0] ?? ""));
    await mugStock(0);
    await feeds.tick();
    const restocked = await ok<FeedDetail>(
      await call("GET", `/api/admin/store/feeds/${feed.id}`, {
        cookie: admin.cookie,
      }),
    );
    assert.equal(
      restocked.preview.find((row) => row.id === mugId)?.availability,
      "out of stock",
    );
    const lastPush = batches.at(-1) ?? [];
    assert.ok(batches.length > pushes);
    assert.deepEqual(
      lastPush.map((request) => request.data.id),
      [mugId],
      "only what changed is sent",
    );
    // Another replica holding the lease: this one's run does nothing.
    const before = batches.length;
    await mugStock(3);
    await db
      .update(schema.jobRuns)
      .set({ lastRunAt: new Date() })
      .where(eq(schema.jobRuns.name, "feeds:build"));
    await feeds.tick();
    assert.equal(batches.length, before);
    // Once it lets go, the next run sends the change.
    await db
      .update(schema.jobRuns)
      .set({ lastRunAt: new Date(0) })
      .where(eq(schema.jobRuns.name, "feeds:build"));
    await feeds.tick();
    assert.equal(batches.length, before + 1);
    // Nothing changed since: no build, nothing sent. Meta's results for the
    // last batch are read back, a refused row by its id.
    batchResult = () => ({
      done: true,
      errors: [{ id: mugId, message: "Invalid availability" }],
      errorCount: 1,
      warningCount: 0,
    });
    const calls = catalogCalls;
    const builtAt = (await stored(feed.id)).builtAt;
    await feeds.tick();
    assert.equal(catalogCalls, calls);
    assert.deepEqual((await stored(feed.id)).builtAt, builtAt);
    assert.equal(
      (await stored(feed.id)).pushStatus,
      `Meta took 0 of 1 change and refused 1: ${mugId}: Invalid availability`,
    );
    batchResult = tookAll;

    // --- Meta busy: the push waits, then goes again ----------------------
    catalogCalls = 0;
    catalogRefuses = new MetaGraphError(
      "Please reduce calls",
      400,
      17,
      "transient",
    );
    // Sold out again: a change Meta would see (a stock count alone isn't).
    await mugStock(0);
    await feeds.tick();
    const busyFeed = await stored(feed.id);
    assert.equal(catalogCalls, 1);
    assert.equal(busyFeed.pushFailures, 1);
    assert.ok((busyFeed.pushRetryAt?.getTime() ?? 0) > Date.now());
    assert.match(
      busyFeed.pushStatus ?? "",
      /^Meta is busy \(Please reduce calls\); trying again in 2 minutes$/,
    );
    assert.equal(busyFeed.pushHold, null);
    // Not yet: the next run leaves it.
    await feeds.tick();
    assert.equal(catalogCalls, 1);
    catalogRefuses = null;
    await db
      .update(schema.storeFeeds)
      .set({ pushRetryAt: new Date(Date.now() - 1000) })
      .where(eq(schema.storeFeeds.id, feed.id));
    const beforeRetry = batches.length;
    await feeds.tick();
    assert.equal(batches.length, beforeRetry + 1);
    assert.deepEqual(
      batches.at(-1)?.map((request) => request.data.id),
      [mugId],
    );
    assert.equal((await stored(feed.id)).pushRetryAt, null);
    assert.equal((await stored(feed.id)).pushFailures, 0);

    // --- Meta refuses: nothing more goes until an admin sends again -------
    catalogRefuses = new MetaGraphError(
      "Invalid catalogue item",
      400,
      100,
      "event",
    );
    // Back in stock.
    await mugStock(5);
    await feeds.tick();
    const refusedFeed = await ok<FeedDetail>(
      await call("GET", `/api/admin/store/feeds/${feed.id}`, {
        cookie: admin.cookie,
      }),
    );
    assert.deepEqual(refusedFeed.feed.pushHold, {
      kind: "refused",
      message: "Invalid catalogue item",
    });
    assert.match(refusedFeed.feed.pushStatus ?? "", /^Stopped: Meta refused/);
    const stoppedAt = catalogCalls;
    await mugStock(6);
    await feeds.tick();
    assert.equal(catalogCalls, stoppedAt, "nothing tried while it's held");
    catalogRefuses = null;
    const sendAgain = `/api/admin/store/feeds/${feed.id}/push`;
    assert.equal(
      (await call("POST", sendAgain, { cookie: viewer.cookie })).status,
      403,
    );
    const resumed = await ok<Feed>(
      await call("POST", sendAgain, { cookie: admin.cookie }),
    );
    assert.equal(resumed.pushHold, null);
    await feeds.idle();
    assert.equal(catalogCalls, stoppedAt + 1);
    assert.deepEqual(
      batches.at(-1)?.map((request) => request.data.id),
      [mugId],
    );
    assert.equal(
      (await call("POST", sendAgain, { cookie: admin.cookie })).status,
      409,
      "nothing waiting",
    );

    // --- A push that would archive much of the catalogue waits ------------
    const bulk: string[] = [];
    for (let i = 0; i < 12; i += 1)
      bulk.push((await product(`bulk${i}`, {})).id);
    await feeds.tick();
    assert.equal(batches.at(-1)?.length, 12, "twelve new rows sent");
    // A bulk change takes them all out of the feed: held, not sent.
    await db
      .update(schema.storeProducts)
      .set({ tags: [], updatedAt: new Date() })
      .where(inArray(schema.storeProducts.id, bulk));
    const beforeArchive = catalogCalls;
    await feeds.tick();
    assert.equal(catalogCalls, beforeArchive);
    const held = await ok<FeedDetail>(
      await call("GET", `/api/admin/store/feeds/${feed.id}`, {
        cookie: admin.cookie,
      }),
    );
    assert.deepEqual(held.feed.pushHold, {
      kind: "archive",
      archive: 12,
      of: 16,
    });
    // The file Meta fetches already leaves them out; only the push waits.
    assert.equal(held.feed.rows, 4);
    assert.equal(
      (await call("POST", sendAgain, { cookie: viewer.cookie })).status,
      403,
    );
    await ok<Feed>(await call("POST", sendAgain, { cookie: admin.cookie }));
    await feeds.idle();
    const archived = batches.at(-1) ?? [];
    assert.equal(archived.length, 12);
    assert.ok(
      archived.every(
        (request) =>
          request.method === "UPDATE" &&
          request.data.status === "archived" &&
          Object.keys(request.data).sort().join() === "id,status",
      ),
      "rows that leave are archived, never deleted",
    );
    const afterArchive = await stored(feed.id);
    assert.equal(afterArchive.pushHold, null);
    assert.equal(
      Object.values(afterArchive.pushedRows as Record<string, string>).filter(
        (mark) => mark === "a:left",
      ).length,
      12,
    );

    // --- Meta's settings: which keys are set, never the token -------------
    const status = await ok<MetaEvents>(
      await call("GET", "/api/admin/store/meta", { cookie: viewer.cookie }),
    );
    assert.deepEqual(
      [status.status.pixel, status.status.events, status.status.catalog],
      [true, true, true],
    );
    assert.deepEqual(status.status.missing, []);
    assert.doesNotMatch(JSON.stringify(status), /EAAtest/);
    assert.equal(
      (
        await call("PUT", "/api/admin/store/meta", {
          cookie: admin.cookie,
          body: { testEventCode: "TEST<script>", limitedDataUse: true },
        })
      ).status,
      400,
    );
    await ok(
      await call("PUT", "/api/admin/store/meta", {
        cookie: admin.cookie,
        body: { testEventCode: "TEST12345", limitedDataUse: true },
      }),
    );
    // The pixel: only once the cookie banner asks for consent.
    const pixelNow = async () =>
      ok<{ pixelId: string | null; limitedDataUse: boolean }>(
        await call("GET", "/api/store/meta/pixel"),
      );
    for (const mode of ["off", "notice"] as const) {
      await setConsent(mode);
      assert.deepEqual(await pixelNow(), {
        pixelId: null,
        limitedDataUse: true,
        serverEvents: false,
      });
      const shownMode = await ok<MetaEvents>(
        await call("GET", "/api/admin/store/meta", { cookie: viewer.cookie }),
      );
      assert.equal(shownMode.status.consentMode, mode);
    }
    await setConsent("opt-in");
    assert.deepEqual(await pixelNow(), {
      pixelId: "1234567890123",
      limitedDataUse: true,
      serverEvents: false,
    });

    // --- Meta needs the banner to ask, and a yes ---------------------------
    const shopper = `_fbp=fb.1.1793519000.42; exp_vid=${crypto.randomUUID()}`;
    const consented = `${shopper}; ${consentCookie}=yes`;
    const page = `http://localhost:4300/store/product/${tee.id}?fbclid=abc123`;
    const addOne = (cookie: string, id: string) =>
      call("POST", "/api/store/meta/events", {
        cookie,
        body: {
          name: "AddToCart",
          eventId: id,
          variantId: tee.variants[0],
          quantity: 1,
          pageUrl: page,
        },
      });
    const cartCookieOf = (response: Response) => {
      const match = (response.headers.get("set-cookie") ?? "").match(
        /store_cart=([^;]*)/,
      );
      return match?.[1] ? `store_cart=${match[1]}` : "";
    };
    async function checkoutAs(cookie: string) {
      const added = await call("POST", "/api/store/cart/items", {
        cookie,
        body: { variantId: tee.variants[0], quantity: 1 },
      });
      assert.equal(added.status, 200, await added.clone().text());
      const visitor = `${cookie}; ${cartCookieOf(added)}`;
      const started = await ok<CheckoutSession>(
        await call("POST", "/api/store/checkout", {
          cookie: visitor,
          body: { country: "GB", pageUrl: "http://localhost:4300/checkout" },
        }),
      );
      const [order] = await db
        .select()
        .from(schema.storeOrders)
        .where(eq(schema.storeOrders.id, started.orderId));
      assert.ok(order?.stripeSessionId);
      return { visitor, order, sessionId: order.stripeSessionId };
    }
    function paid(
      orderId: string,
      sessionId: string,
      id: string,
      type?: string,
    ) {
      return stripeEvent(
        "checkout.session.completed.store",
        id,
        {
          id: sessionId,
          amount_subtotal: 2500,
          amount_total: 2950,
          payment_intent: `pi_feeds_${id}`,
          customer_details: {
            email: `Buyer-${suffix}@Example.com`,
            name: "Ada Lovelace",
            phone: "+44 7700 900123",
            address: null,
            tax_exempt: "none",
            tax_ids: [],
          },
          metadata: { storeOrderId: orderId },
        },
        type,
      );
    }
    // Off, or only a notice: nobody said yes, whatever the cookie holds.
    for (const mode of ["off", "notice"] as const) {
      await setConsent(mode);
      for (const cookie of [
        shopper,
        `${shopper}; ${consentCookie}=seen`,
        consented,
      ]) {
        const id = eventId();
        assert.equal(await ok(await addOne(cookie, id)), null, mode);
        assert.equal((await queued(id)).length, 0, "no server copy either");
      }
      // Nor does a checkout count as tracked, so Purchase never goes.
      const unasked = await checkoutAs(consented);
      assert.equal(unasked.order.attribution?.tracked, false, mode);
      assert.equal(unasked.order.attribution?.fbp, null, mode);
    }
    // Opt-in: not answered, or no, nothing; a yes, the event.
    await setConsent("opt-in");
    for (const cookie of [shopper, `${shopper}; ${consentCookie}=no`]) {
      const id = eventId();
      assert.equal(await ok(await addOne(cookie, id)), null);
      assert.equal((await queued(id)).length, 0, "no server copy either");
    }
    const yesId = eventId();
    const yes = await ok<MetaPixelEvent>(await addOne(consented, yesId));
    assert.equal(yes?.eventId, yesId);

    // --- The browser's events, worked out on the server -------------------
    const viewId = eventId();
    const view = await ok<MetaPixelEvent>(
      await call("POST", "/api/store/meta/events", {
        cookie: consented,
        body: {
          name: "ViewContent",
          eventId: viewId,
          productId: tee.id,
          variantId: tee.variants[0],
          pageUrl: page,
        },
      }),
    );
    assert.equal(view?.eventId, viewId);
    assert.deepEqual(view?.data.content_ids, [teeM], "the feed's own id");
    assert.equal(view?.data.value, 25);
    assert.equal(view?.data.currency, "GBP");
    // A product with several sizes and none chosen: its group.
    const group = await ok<MetaPixelEvent>(
      await call("POST", "/api/store/meta/events", {
        cookie: consented,
        body: {
          name: "ViewContent",
          eventId: eventId(),
          productId: tee.id,
          pageUrl: page,
        },
      }),
    );
    assert.deepEqual(group?.data.content_ids, [tee.id]);
    assert.equal(group?.data.content_type, "product_group");
    const cartId = eventId();
    const added = await ok<MetaPixelEvent>(
      await call("POST", "/api/store/meta/events", {
        cookie: consented,
        body: {
          name: "AddToCart",
          eventId: cartId,
          variantId: tee.variants[1],
          quantity: 2,
          pageUrl: page,
        },
      }),
    );
    assert.deepEqual(added?.data.content_ids, [teeL]);
    assert.equal(added?.data.value, 50);
    // The server's copy, under the same event id, sent in the background
    // with the test code.
    const [viewRow] = await queued(viewId);
    assert.ok(viewRow, "the server's copy is queued");
    assert.equal(viewRow.testCode, "TEST12345");
    await meta.kick();
    assert.ok(sentIds().includes(cartId));
    const viewBatch = sent.find((batch) =>
      batch.events.some((event) => event.event_id === viewId),
    );
    assert.equal(viewBatch?.testEventCode, "TEST12345");
    const viewPayload = viewBatch?.events.find(
      (event) => event.event_id === viewId,
    );
    assert.equal(viewPayload?.event_name, "ViewContent");
    assert.equal(viewPayload?.action_source, "website");
    assert.deepEqual(viewPayload?.custom_data.content_ids, [teeM]);
    assert.equal(viewPayload?.user_data.fbp, "fb.1.1793519000.42");
    assert.match(String(viewPayload?.user_data.fbc), /^fb\.1\.\d+\.abc123$/);
    assert.equal(typeof viewPayload?.user_data.client_user_agent, "string");
    assert.deepEqual(viewPayload?.data_processing_options, ["LDU"]);
    const [viewSent] = await queued(viewId);
    assert.equal(viewSent?.status, "sent");
    assert.equal(
      (viewSent?.payload as { user_data?: unknown } | undefined)?.user_data,
      undefined,
      "the visitor's details go once it's sent",
    );
    // The same event again: queued once.
    await call("POST", "/api/store/meta/events", {
      cookie: consented,
      body: {
        name: "ViewContent",
        eventId: viewId,
        productId: tee.id,
        variantId: tee.variants[0],
        pageUrl: page,
      },
    });
    assert.equal((await queued(viewId)).length, 1);

    // The site's own staff and bots aren't counted.
    const staffId = eventId();
    assert.equal(
      await ok(
        await call("POST", "/api/store/meta/events", {
          cookie: `${admin.cookie}; ${consentCookie}=yes`,
          body: {
            name: "ViewContent",
            eventId: staffId,
            productId: mug.id,
            pageUrl: page,
          },
        }),
      ),
      null,
    );
    const botId = eventId();
    assert.equal(
      await ok(
        await call("POST", "/api/store/meta/events", {
          cookie: consented,
          ua: "Googlebot/2.1 (+http://www.google.com/bot.html)",
          body: {
            name: "ViewContent",
            eventId: botId,
            productId: mug.id,
            pageUrl: page,
          },
        }),
      ),
      null,
    );
    assert.equal(
      (await queued(staffId)).length + (await queued(botId)).length,
      0,
    );
    // A draft, or a variant of another product: nothing.
    assert.equal(
      await ok(
        await call("POST", "/api/store/meta/events", {
          cookie: consented,
          body: {
            name: "ViewContent",
            eventId: eventId(),
            productId: draft.id,
            pageUrl: page,
          },
        }),
      ),
      null,
    );
    assert.equal(
      await ok(
        await call("POST", "/api/store/meta/events", {
          cookie: consented,
          body: {
            name: "ViewContent",
            eventId: eventId(),
            productId: mug.id,
            variantId: tee.variants[0],
            pageUrl: page,
          },
        }),
      ),
      null,
    );
    // A variant that's switched off can't be added.
    await db
      .update(schema.storeVariants)
      .set({ available: false })
      .where(eq(schema.storeVariants.id, tee.variants[1] ?? ""));
    const offVariant = eventId();
    assert.equal(
      await ok(
        await call("POST", "/api/store/meta/events", {
          cookie: consented,
          body: {
            name: "AddToCart",
            eventId: offVariant,
            variantId: tee.variants[1],
            quantity: 1,
            pageUrl: page,
          },
        }),
      ),
      null,
    );
    assert.equal((await queued(offVariant)).length, 0);
    await db
      .update(schema.storeVariants)
      .set({ available: true })
      .where(eq(schema.storeVariants.id, tee.variants[1] ?? ""));
    // A page that isn't the site's: never sent as where it happened, and
    // its click id isn't the visitor's.
    const foreignId = eventId();
    await ok(
      await call("POST", "/api/store/meta/events", {
        cookie: consented,
        body: {
          name: "ViewContent",
          eventId: foreignId,
          productId: tee.id,
          variantId: tee.variants[0],
          pageUrl: "https://elsewhere.example/p?fbclid=planted1",
        },
      }),
    );
    const [foreign] = await queued(foreignId);
    const foreignPayload = foreign?.payload as MetaServerEvent | undefined;
    assert.ok(foreignPayload);
    assert.equal(foreignPayload.event_source_url, undefined);
    assert.equal(foreignPayload.user_data.fbc, undefined);
    // Purchase is never the browser's to ask for.
    assert.equal(
      (
        await call("POST", "/api/store/meta/events", {
          body: { name: "Purchase", eventId: eventId(), pageUrl: page },
        })
      ).status,
      400,
    );

    // --- Checkout and Purchase, from Stripe's webhook alone ---------------

    const bought = await checkoutAs(consented);
    assert.equal(bought.order.attribution?.tracked, true);
    // Meta's cookie, kept for the server's Purchase.
    assert.equal(bought.order.attribution?.fbp, "fb.1.1793519000.42");
    // Checkout opening: the pending order's contents, under its own id.
    const opened = await ok<MetaPixelEvent>(
      await call("POST", "/api/store/meta/events", {
        cookie: bought.visitor,
        body: {
          name: "InitiateCheckout",
          orderId: bought.order.id,
          pageUrl: "http://localhost:4300/checkout",
        },
      }),
    );
    assert.equal(opened?.eventId, `checkout:${bought.order.id}`);
    assert.deepEqual(opened?.data.content_ids, [teeM]);
    // Before Stripe says it's paid, the thank-you page has no Purchase.
    assert.equal(
      await ok(
        await call(
          "GET",
          `/api/store/meta/purchase?session=${bought.sessionId}`,
          { cookie: consented },
        ),
      ),
      null,
    );
    const purchaseId = `purchase:${bought.sessionId}`;
    assert.equal(
      (
        await deliver(
          paid(bought.order.id, bought.sessionId, `evt_feeds_${suffix}`),
        )
      ).duplicate,
      false,
    );
    const [purchase] = await queued(purchaseId);
    assert.ok(purchase, "Purchase is queued from the webhook");
    assert.equal(purchase.orderId, bought.order.id);
    // Sent once the webhook's work is saved, with the test code.
    await meta.kick();
    assert.equal((await queued(purchaseId))[0]?.status, "sent");
    const purchaseBatch = sent.find((batch) =>
      batch.events.some((event) => event.event_id === purchaseId),
    );
    assert.equal(purchaseBatch?.testEventCode, "TEST12345");
    const purchasePayload = purchaseBatch?.events.find(
      (event) => event.event_id === purchaseId,
    );
    assert.equal(purchasePayload?.event_name, "Purchase");
    assert.deepEqual(purchasePayload?.custom_data.content_ids, [teeM]);
    assert.equal(purchasePayload?.custom_data.value, 29.5);
    assert.equal(purchasePayload?.custom_data.currency, "GBP");
    assert.deepEqual(purchasePayload?.user_data.em, [
      sha256(`buyer-${suffix}@example.com`),
    ]);
    assert.deepEqual(purchasePayload?.user_data.ph, [sha256("447700900123")]);
    assert.equal(purchasePayload?.user_data.fbp, "fb.1.1793519000.42");
    assert.doesNotMatch(
      JSON.stringify(purchasePayload),
      /Buyer-|Example\.com|7700 900123/,
    );
    // Replayed, and sent again as a delayed payment's success: still one.
    assert.equal(
      (
        await deliver(
          paid(bought.order.id, bought.sessionId, `evt_feeds_${suffix}`),
        )
      ).duplicate,
      true,
    );
    await deliver(
      paid(
        bought.order.id,
        bought.sessionId,
        `evt_feeds_async_${suffix}`,
        "checkout.session.async_payment_succeeded",
      ),
    );
    assert.equal((await queued(purchaseId)).length, 1);
    // The thank-you page's pixel, under the same id.
    const thanks = await ok<MetaPixelEvent>(
      await call(
        "GET",
        `/api/store/meta/purchase?session=${bought.sessionId}`,
        { cookie: consented },
      ),
    );
    assert.equal(thanks?.eventId, purchaseId);
    assert.deepEqual(thanks?.data.content_ids, [teeM]);
    // Without a yes on this browser, the thank-you page sends nothing.
    assert.equal(
      await ok(
        await call(
          "GET",
          `/api/store/meta/purchase?session=${bought.sessionId}`,
        ),
      ),
      null,
    );
    assert.equal(
      sentIds().filter((id) => id === purchaseId).length,
      1,
      "sent once",
    );

    // A buyer who never said yes: paid, and no Purchase.
    const quiet = await checkoutAs(shopper);
    assert.equal(quiet.order.attribution?.tracked, false);
    await deliver(
      paid(quiet.order.id, quiet.sessionId, `evt_feeds_q_${suffix}`),
    );
    assert.equal((await queued(`purchase:${quiet.sessionId}`)).length, 0);
    // The site's staff buying: no Purchase either.
    const staffBuy = await checkoutAs(`${admin.cookie}; ${consentCookie}=yes`);
    assert.equal(staffBuy.order.attribution?.tracked, false);
    await deliver(
      paid(staffBuy.order.id, staffBuy.sessionId, `evt_feeds_s_${suffix}`),
    );
    assert.equal((await queued(`purchase:${staffBuy.sessionId}`)).length, 0);

    // --- Meta says no: kept with the reason, retried only when it may work
    metaRefuses = new MetaGraphError("Invalid parameter", 400, 100, "event");
    const refusedId = eventId();
    await call("POST", "/api/store/meta/events", {
      cookie: consented,
      body: {
        name: "ViewContent",
        eventId: refusedId,
        productId: mug.id,
        pageUrl: page,
      },
    });
    await meta.kick();
    const [refused] = await queued(refusedId);
    assert.equal(refused?.status, "failed");
    assert.equal(refused?.lastError, "Invalid parameter");
    metaRefuses = new MetaGraphError(
      "Please reduce calls",
      400,
      17,
      "transient",
    );
    const busyId = eventId();
    await call("POST", "/api/store/meta/events", {
      cookie: consented,
      body: {
        name: "ViewContent",
        eventId: busyId,
        productId: mug.id,
        pageUrl: page,
      },
    });
    await meta.kick();
    const [busy] = await queued(busyId);
    assert.equal(busy?.status, "queued");
    assert.equal(busy?.attempts, 1);
    assert.ok((busy?.nextAttemptAt.getTime() ?? 0) > Date.now());
    // One bad event in a batch of two: the batch is split until it's alone,
    // and only it fails.
    metaRefuses = null;
    const goodId = eventId();
    const badId = eventId();
    for (const id of [goodId, badId])
      await call("POST", "/api/store/meta/events", {
        cookie: consented,
        body: {
          name: "ViewContent",
          eventId: id,
          productId: mug.id,
          pageUrl: page,
        },
      });
    await meta.kick();
    // Both waiting again, so they go together.
    await db
      .update(schema.metaEvents)
      .set({
        status: "queued",
        attempts: 0,
        nextAttemptAt: new Date(Date.now() - 1000),
      })
      .where(inArray(schema.metaEvents.eventId, [goodId, badId]));
    const sizes: number[] = [];
    const realSend = graph.sendEvents;
    graph.sendEvents = async (input) => {
      sizes.push(input.events.length);
      if (input.events.some((event) => event.event_id === badId))
        throw new MetaGraphError("Invalid parameter", 400, 100, "event");
      return realSend(input);
    };
    await meta.kick();
    graph.sendEvents = realSend;
    assert.deepEqual(sizes, [2, 1, 1]);
    assert.equal((await queued(goodId))[0]?.status, "sent");
    assert.equal((await queued(badId))[0]?.status, "failed");
    assert.equal((await queued(badId))[0]?.lastError, "Invalid parameter");

    // --- Meta refuses the token: the queue waits, nothing is lost ----------
    metaRefuses = new MetaGraphError(
      "Error validating access token",
      400,
      190,
      "auth",
    );
    const waitingId = eventId();
    await call("POST", "/api/store/meta/events", {
      cookie: consented,
      body: {
        name: "ViewContent",
        eventId: waitingId,
        productId: mug.id,
        pageUrl: page,
      },
    });
    await meta.kick();
    const [waiting] = await queued(waitingId);
    assert.equal(waiting?.status, "queued");
    assert.equal(waiting?.attempts, 0, "a pause isn't an attempt");
    assert.match(waiting?.lastError ?? "", /^Waiting: Error validating/);
    const pausedStatus = await ok<MetaEvents>(
      await call("GET", "/api/admin/store/meta", { cookie: viewer.cookie }),
    );
    assert.equal(
      pausedStatus.status.paused?.reason,
      "Error validating access token",
    );
    assert.ok(
      Date.parse(pausedStatus.status.paused?.until ?? "") >
        Date.now() + 60 * 60_000,
      "a long wait",
    );
    // While paused, nothing is tried.
    const triedPaused = sent.length;
    metaRefuses = null;
    await meta.kick();
    assert.equal(sent.length, triedPaused);
    assert.equal((await queued(waitingId))[0]?.status, "queued");
    // A new token sends at once.
    const renewed = createMetaEvents(
      db,
      {
        ...metaConfig(env),
        accessToken: "EAAanother-token-that-is-long-enough-12345",
      },
      { graph },
    );
    assert.equal((await renewed.status()).paused, null);
    // Or an admin says try again, after fixing the token's permissions.
    assert.equal(
      (
        await call("POST", "/api/admin/store/meta/resume", {
          cookie: viewer.cookie,
        })
      ).status,
      403,
    );
    assert.equal(
      (await call("POST", "/api/admin/store/meta/resume", {})).status,
      401,
    );
    const resumedMeta = await ok<{ paused: unknown }>(
      await call("POST", "/api/admin/store/meta/resume", {
        cookie: admin.cookie,
      }),
    );
    assert.equal(resumedMeta.paused, null);
    await meta.kick();
    assert.equal((await queued(waitingId))[0]?.status, "sent");

    // Admin → Store → Feeds → Events: counts and the last fifty.
    const events = await ok<MetaEvents>(
      await call("GET", "/api/admin/store/meta", { cookie: viewer.cookie }),
    );
    // A viewer never sees a checkout session's id: it opens the order's page.
    assert.match(purchaseId, /cs_\w+/);
    assert.ok(!JSON.stringify(events).includes(purchaseId));
    const shown = events.events.find(
      (each) =>
        each.eventId ===
        purchaseId.replace(/cs_\w+/, (id) => `cs_…${id.slice(-4)}`),
    );
    assert.equal(shown?.eventName, "Purchase");
    assert.deepEqual(shown?.contentIds, [teeM]);
    assert.equal(shown?.test, true);
    assert.ok(events.counts.failed >= 1);

    // --- Without Meta's keys: everything off and quiet, the feed serves ---
    assert.deepEqual(offMeta.configured, {
      pixel: false,
      events: false,
      catalog: false,
    });
    assert.deepEqual((await offMeta.status()).missing.sort(), [
      "META_CAPI_ACCESS_TOKEN",
      "META_CATALOG_ID",
      "META_DATASET_ID",
    ]);
    assert.equal(
      (
        await ok<{ pixelId: string | null }>(
          await call("GET", "/api/store/meta/pixel", {}, offApp),
        )
      ).pixelId,
      null,
    );
    const offId = eventId();
    assert.equal(
      await ok(
        await call(
          "POST",
          "/api/store/meta/events",
          {
            cookie: consented,
            body: {
              name: "ViewContent",
              eventId: offId,
              productId: mug.id,
              pageUrl: page,
            },
          },
          offApp,
        ),
      ),
      null,
    );
    assert.equal((await queued(offId)).length, 0);
    assert.equal(
      (await call("GET", pathOf(rotated.urls.csv), {}, offApp)).status,
      200,
    );
    const offList = await ok<{ feeds: Feed[] }>(
      await call(
        "GET",
        "/api/admin/store/feeds",
        { cookie: admin.cookie },
        offApp,
      ),
    );
    assert.equal(offList.feeds[0]?.id, feed.id);

    // --- The agent tools: reads for admins, writes off until turned on ----
    const tool = (name: string, cookie: string, input: unknown = {}) =>
      call("POST", `/api/agent/tools/${name}`, { cookie, body: { input } });
    assert.equal((await tool("feed_health", member.cookie)).status, 403);
    const health = await ok<{
      result: { feeds: { id: string; rows: number }[] };
    }>(await tool("feed_health", admin.cookie));
    assert.equal(health.result.feeds[0]?.id, feed.id);
    const one = await ok<{
      result: { products: { productId: string; fix: string }[] };
    }>(await tool("feed_health", admin.cookie, { feed: feed.id }));
    assert.equal(
      one.result.products.find((each) => each.productId === bare.id)?.fix,
      `/admin/store/products/${bare.id}`,
    );
    const agentStatus = await ok<{
      result: { status: { missing: string[] } };
    }>(await tool("events_status", admin.cookie));
    assert.deepEqual(agentStatus.result.status.missing, []);
    assert.doesNotMatch(JSON.stringify(agentStatus), /EAAtest/);
    assert.equal(
      (await tool("create_feed", admin.cookie, { name: "Agent's" })).status,
      404,
    );
    for (const name of ["create_feed", "update_feed_rules"])
      await ok(
        await call("PATCH", `/api/admin/agent-tools/${name}`, {
          cookie: admin.cookie,
          body: { enabled: true },
        }),
      );
    // An agent can't switch on catalogue pushes.
    assert.equal(
      (
        await tool("create_feed", admin.cookie, {
          name: "Agent's",
          push: true,
        })
      ).status,
      400,
    );
    const agentFeed = await ok<{ result: { id: string; rows: number } }>(
      await tool("create_feed", admin.cookie, {
        name: "Agent's feed",
        rules: { tags: [tag], inStockOnly: true },
      }),
    );
    const agentChanged = await ok<{ result: { rows: number } }>(
      await tool("update_feed_rules", admin.cookie, {
        feedId: agentFeed.result.id,
        rules: { tags: [tag], maxPrice: 1500, digital: true },
      }),
    );
    assert.equal(agentChanged.result.rows, 2, "the mug and the opted-in ebook");
    const [agentRow] = await db
      .select()
      .from(schema.storeFeeds)
      .where(eq(schema.storeFeeds.id, agentFeed.result.id));
    assert.equal(agentRow?.push, false, "an agent's feed never sends");
    assert.equal(
      (await stored(feed.id)).push,
      true,
      "the admin's feed keeps sending",
    );

    // --- Deleting a feed: its address goes ---------------------------------
    await ok(
      await call("DELETE", `/api/admin/store/feeds/${agentFeed.result.id}`, {
        cookie: admin.cookie,
      }),
    );
    assert.equal(
      (
        await call("GET", `/api/admin/store/feeds/${agentFeed.result.id}`, {
          cookie: admin.cookie,
        })
      ).status,
      404,
    );

    // --- Every change is in the audit log ---------------------------------
    const audited = await db
      .select()
      .from(schema.auditLog)
      .where(gte(schema.auditLog.createdAt, startedAt));
    const actions = new Set(audited.map((row) => row.action));
    for (const action of [
      "store.feed_created",
      "store.feed_updated",
      "store.feed_deleted",
      "store.feed_token_rotated",
      "store.feed_product_updated",
      "store.feed_categories_updated",
      "store.feed_push_resumed",
      "store.meta_settings_updated",
      "store.meta_resumed",
    ])
      assert.ok(actions.has(action), action);
    const created = audited.find(
      (row) => row.action === "store.feed_created" && row.targetId === feed.id,
    );
    assert.equal(created?.targetLabel, "Meta shop");
    assert.equal(created?.actorId, admin.id);
    assert.ok(
      audited.some(
        (row) =>
          row.action === "store.feed_created" &&
          row.targetId === agentFeed.result.id,
      ),
      "the agent's feed is audited as the admin's",
    );
    // The token never lands in the audit log.
    const token =
      /([0-9a-f]{32})\.xml$/.exec(rotated.urls.xml ?? "")?.[1] ?? "";
    assert.doesNotMatch(JSON.stringify(audited), new RegExp(token));
  } finally {
    await db
      .delete(schema.agentToolSettings)
      .where(
        inArray(schema.agentToolSettings.name, [
          "create_feed",
          "update_feed_rules",
        ]),
      );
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
    const variantIds = (
      await db
        .select({ id: schema.storeVariants.id })
        .from(schema.storeVariants)
        .where(inArray(schema.storeVariants.productId, productIds))
    ).map((each) => each.id);
    if (variantIds.length) {
      const items = await db
        .select({ orderId: schema.storeOrderItems.orderId })
        .from(schema.storeOrderItems)
        .where(inArray(schema.storeOrderItems.variantId, variantIds));
      const orderIds = [...new Set(items.map((item) => item.orderId))];
      if (orderIds.length)
        await db
          .delete(schema.storeOrders)
          .where(inArray(schema.storeOrders.id, orderIds));
      await db
        .delete(schema.storeCartItems)
        .where(inArray(schema.storeCartItems.variantId, variantIds));
    }
    await db
      .delete(schema.storeCategories)
      .where(eq(schema.storeCategories.id, categoryId));
    if (productIds.length)
      await db
        .delete(schema.storeProducts)
        .where(inArray(schema.storeProducts.id, productIds));
    await db.delete(schema.storeSettings);
    if (storeBefore) await db.insert(schema.storeSettings).values(storeBefore);
    await db.delete(schema.siteSettings);
    if (siteBefore.length)
      await db.insert(schema.siteSettings).values(siteBefore);
    // The audit log is append-only; its rows stay.
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
