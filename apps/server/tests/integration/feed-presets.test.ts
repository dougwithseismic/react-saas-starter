import assert from "node:assert/strict";
import test from "node:test";
import type { Feed, FeedDetail } from "@repo/contracts";
import { createDatabase, eq, gte, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { testIp } from "./client-ip.js";

// Feed presets (PRD 103, part C1) against a database, with no platform
// keys and no network: a feed for Google Merchant Center, Pinterest and
// TikTok at its own private address, serving only the files its platform
// reads (Google's XML and TSV, Pinterest's and TikTok's CSV) in that
// platform's fields; digital products never in Google's, a brand Google
// refuses held back with Google's reason; catalogue pushes Meta's alone;
// admins write, viewers read (never the address), signed-out is refused;
// the agent tools take the destination and report per destination; every
// change audited.
test("feed presets: Google, Pinterest and TikTok feeds", {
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
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
  const tag = `preset-${suffix}`;
  const analytics = { capture() {}, identify() {}, async shutdown() {} };
  const auth = createAuth(db, env, analytics);
  // No Meta keys: the feeds serve, nothing is sent anywhere.
  const app = createApp(db, auth, env);

  const users: string[] = [];
  const productIds: string[] = [];
  const feedIds: string[] = [];
  const toolNames = ["create_feed", "update_feed_rules"];
  const toolsBefore = await db
    .select()
    .from(schema.agentToolSettings)
    .where(inArray(schema.agentToolSettings.name, toolNames));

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
        "user-agent": "Mozilla/5.0 (Macintosh) AppleWebKit/605.1.15",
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
  const pathOf = (url: string | undefined) => new URL(url ?? "").pathname;
  const reportOf = (detail: FeedDetail, id: string) =>
    detail.products.find((each) => each.productId === id);

  try {
    // A tee in two sizes, its "was" price above its price; an ebook opted
    // in; a jug under a brand Google refuses.
    await product(
      "tee",
      {
        compareAtPrice: 3000,
        options: [{ name: "Size", values: ["M", "L"] }],
      },
      [
        { options: ["M"], sku: `TEE-M-${suffix}` },
        { options: ["L"], sku: `TEE-L-${suffix}` },
      ],
    );
    const ebook = await product("ebook", { kind: "digital", price: 900 });
    const jug = await product("jug", { price: 1800 }, [
      { sku: `JUG-${suffix}` },
    ]);
    const teeM = `TEE-M-${suffix}`;

    const admin = await signup("presets-admin", "admin");
    const viewer = await signup("presets-viewer", "viewer");
    const member = await signup("presets-member");
    await ok(
      await call("PUT", `/api/admin/store/feed-products/${ebook.id}`, {
        cookie: admin.cookie,
        body: { allowDigital: true },
      }),
    );
    await ok(
      await call("PUT", `/api/admin/store/feed-products/${jug.id}`, {
        cookie: admin.cookie,
        body: { brand: "Generic" },
      }),
    );
    const rules = { tags: [tag], digital: true };

    // --- Admins write, viewers read, signed-out is refused -----------------
    const google = { name: "Google shop", destination: "google", rules };
    assert.equal(
      (await call("POST", "/api/admin/store/feeds", { body: google })).status,
      401,
    );
    for (const cookie of [member.cookie, viewer.cookie])
      assert.equal(
        (await call("POST", "/api/admin/store/feeds", { cookie, body: google }))
          .status,
        403,
      );
    assert.equal(
      (
        await call("POST", "/api/admin/store/feeds", {
          cookie: admin.cookie,
          body: { ...google, destination: "bing" },
        })
      ).status,
      400,
      "only the four destinations",
    );

    // --- Google: XML and TSV, its words, digital never ---------------------
    const googleFeed = await ok<Feed>(
      await call("POST", "/api/admin/store/feeds", {
        cookie: admin.cookie,
        body: google,
      }),
      201,
    );
    feedIds.push(googleFeed.id);
    assert.equal(googleFeed.destination, "google");
    assert.equal(googleFeed.urls.csv, undefined, "Google doesn't read CSV");
    assert.match(
      googleFeed.urls.tsv ?? "",
      new RegExp(`/feeds/${googleFeed.id}/[0-9a-f]{32}\\.tsv$`),
    );
    assert.equal(
      pathOf(googleFeed.urls.xml).replace(".xml", ""),
      pathOf(googleFeed.urls.tsv).replace(".tsv", ""),
      "one token for both files",
    );
    assert.equal(googleFeed.rows, 2, "the tee's two sizes");
    const tsv = await call("GET", pathOf(googleFeed.urls.tsv));
    assert.equal(tsv.status, 200);
    assert.equal(
      tsv.headers.get("content-type"),
      "text/tab-separated-values; charset=utf-8",
    );
    assert.equal(tsv.headers.get("cache-control"), "no-store");
    const tsvText = await tsv.text();
    const [header = "", first = ""] = tsvText.split("\r\n");
    const columns = header.split("\t");
    assert.deepEqual(columns.slice(0, 3), ["id", "item_group_id", "title"]);
    const cells = first.split("\t");
    assert.equal(cells[columns.indexOf("id")], teeM);
    assert.equal(cells[columns.indexOf("availability")], "in_stock");
    assert.match(cells[columns.indexOf("price")] ?? "", /^30\.00 [A-Z]{3}$/);
    assert.match(
      cells[columns.indexOf("sale_price")] ?? "",
      /^25\.00 [A-Z]{3}$/,
    );
    assert.equal(cells[columns.indexOf("identifier_exists")], "no");
    assert.match(
      cells[columns.indexOf("link")] ?? "",
      /utm_source=google&utm_medium=catalog/,
    );
    const xml = await call("GET", pathOf(googleFeed.urls.xml));
    assert.equal(xml.status, 200);
    assert.match(
      await xml.text(),
      /<g:availability>in_stock<\/g:availability>/,
    );
    // Not a file Google reads, a wrong token, a wrong id: the same 404.
    for (const path of [
      pathOf(googleFeed.urls.tsv).replace(".tsv", ".csv"),
      pathOf(googleFeed.urls.tsv).replace(/[0-9a-f]{32}/, "0".repeat(32)),
      pathOf(googleFeed.urls.tsv).replace(googleFeed.id, crypto.randomUUID()),
    ]) {
      const response = await call("GET", path);
      assert.equal(response.status, 404, path);
      assert.equal(await response.text(), "Not found");
    }
    const googleDetail = await ok<FeedDetail>(
      await call("GET", `/api/admin/store/feeds/${googleFeed.id}`, {
        cookie: admin.cookie,
      }),
    );
    assert.equal(reportOf(googleDetail, ebook.id)?.status, "excluded");
    assert.match(
      reportOf(googleDetail, ebook.id)?.reasons.join() ?? "",
      /Google's Shopping policy doesn't allow it/,
    );
    assert.equal(reportOf(googleDetail, jug.id)?.status, "held");
    assert.match(
      reportOf(googleDetail, jug.id)?.reasons.join() ?? "",
      /Google refuses "Generic" as a brand/,
    );
    // The preview is the TSV read back.
    assert.equal(googleDetail.preview[0]?.id, teeM);
    assert.equal(googleDetail.preview[0]?.availability, "in_stock");
    // A viewer reads it, never the address.
    const seen = await ok<FeedDetail>(
      await call("GET", `/api/admin/store/feeds/${googleFeed.id}`, {
        cookie: viewer.cookie,
      }),
    );
    assert.equal(seen.feed.urls.hidden, true);
    assert.doesNotMatch(seen.feed.urls.tsv ?? "", /[0-9a-f]{32}/);
    assert.equal(
      (
        await call("GET", `/api/admin/store/feeds/${googleFeed.id}`, {
          cookie: member.cookie,
        })
      ).status,
      403,
    );

    // --- Pinterest: CSV, every cell quoted; the ebook goes, with a warning --
    const pinterestFeed = await ok<Feed>(
      await call("POST", "/api/admin/store/feeds", {
        cookie: admin.cookie,
        body: { name: "Pins", destination: "pinterest", rules },
      }),
      201,
    );
    feedIds.push(pinterestFeed.id);
    assert.deepEqual(Object.keys(pinterestFeed.urls).sort(), ["csv", "hidden"]);
    const pins = await call("GET", pathOf(pinterestFeed.urls.csv));
    assert.equal(pins.headers.get("content-type"), "text/csv; charset=utf-8");
    const pinsText = await pins.text();
    assert.match(pinsText, /^"id","item_group_id","title",/);
    assert.match(pinsText, /"in stock"/);
    for (const extension of [".xml", ".tsv"])
      assert.equal(
        (
          await call(
            "GET",
            pathOf(pinterestFeed.urls.csv).replace(".csv", extension),
          )
        ).status,
        404,
      );
    // Pinterest takes the brand Google refuses, and the opted-in ebook.
    assert.equal(
      pinterestFeed.rows,
      4,
      "the tee's two sizes, the ebook, the jug",
    );
    const pinsDetail = await ok<FeedDetail>(
      await call("GET", `/api/admin/store/feeds/${pinterestFeed.id}`, {
        cookie: admin.cookie,
      }),
    );
    assert.match(
      reportOf(pinsDetail, ebook.id)?.warnings.join() ?? "",
      /Pinterest doesn't say whether its catalogue takes digital products/,
    );

    // --- TikTok: CSV with sku_id --------------------------------------------
    const tiktokFeed = await ok<Feed>(
      await call("POST", "/api/admin/store/feeds", {
        cookie: admin.cookie,
        body: { name: "TikTok shop", destination: "tiktok", rules },
      }),
      201,
    );
    feedIds.push(tiktokFeed.id);
    const tiktokText = await (
      await call("GET", pathOf(tiktokFeed.urls.csv))
    ).text();
    assert.match(tiktokText, /^sku_id,item_group_id,title,/);
    const tiktokDetail = await ok<FeedDetail>(
      await call("GET", `/api/admin/store/feeds/${tiktokFeed.id}`, {
        cookie: admin.cookie,
      }),
    );
    assert.ok(tiktokDetail.preview.some((row) => row.sku_id === teeM));
    assert.equal(
      (await call("GET", pathOf(tiktokFeed.urls.csv).replace(".csv", ".xml")))
        .status,
      404,
    );

    // --- Only Meta's and Google's feeds send their changes ------------------
    assert.equal(
      (
        await call("POST", "/api/admin/store/feeds", {
          cookie: admin.cookie,
          body: { name: "Pushy", destination: "pinterest", push: true },
        })
      ).status,
      400,
    );
    // Google's can be switched on (it goes once Google's keys are set).
    const googlePushes = await ok<Feed>(
      await call("PUT", `/api/admin/store/feeds/${googleFeed.id}`, {
        cookie: admin.cookie,
        body: { push: true },
      }),
    );
    assert.equal(googlePushes.push, true);
    await ok(
      await call("PUT", `/api/admin/store/feeds/${googleFeed.id}`, {
        cookie: admin.cookie,
        body: { push: false },
      }),
    );
    const metaFeed = await ok<Feed>(
      await call("POST", "/api/admin/store/feeds", {
        cookie: admin.cookie,
        body: { name: "Meta shop", rules, push: true },
      }),
      201,
    );
    feedIds.push(metaFeed.id);
    assert.equal(metaFeed.destination, "meta", "Meta by default");
    assert.ok(metaFeed.urls.xml && metaFeed.urls.csv);
    // What it sent last, as a real push would leave it.
    const pushState = {
      pushedRows: { [teeM]: "hash" },
      pushedAt: new Date(),
      pushStatus: "Meta took all 2 changes",
      pushHold: { kind: "refused", message: "Meta refused it" },
      pushArchiveOk: 3,
      pushFailures: 1,
      pushRetryAt: new Date(),
      pushBatches: [
        { handle: "batch-1", changes: 2, at: new Date().toISOString() },
      ],
    };
    await db
      .update(schema.storeFeeds)
      .set(pushState)
      .where(eq(schema.storeFeeds.id, metaFeed.id));
    // While it sends, it can't go elsewhere: sending goes off first.
    const refused = await call("PUT", `/api/admin/store/feeds/${metaFeed.id}`, {
      cookie: admin.cookie,
      body: { destination: "tiktok" },
    });
    assert.equal(refused.status, 409);
    assert.match(await refused.text(), /Switch sending off first/);
    assert.equal(
      (
        await call("PUT", `/api/admin/store/feeds/${metaFeed.id}`, {
          cookie: admin.cookie,
          body: { destination: "tiktok", push: false },
        })
      ).status,
      409,
      "not even in the same request",
    );
    const stopped = await ok<Feed>(
      await call("PUT", `/api/admin/store/feeds/${metaFeed.id}`, {
        cookie: admin.cookie,
        body: { push: false },
      }),
    );
    assert.equal(stopped.push, false);
    assert.equal(stopped.pushStatus, "Meta took all 2 changes");
    // Moved to TikTok: it keeps its address and none of Meta's push state.
    const moved = await ok<Feed>(
      await call("PUT", `/api/admin/store/feeds/${metaFeed.id}`, {
        cookie: admin.cookie,
        body: { destination: "tiktok" },
      }),
    );
    assert.equal(moved.destination, "tiktok");
    assert.equal(moved.push, false);
    assert.equal(moved.pushStatus, null);
    assert.equal(moved.pushHold, null);
    assert.equal(moved.pushedAt, null);
    assert.equal(moved.pushRetryAt, null);
    const [cleared] = await db
      .select()
      .from(schema.storeFeeds)
      .where(eq(schema.storeFeeds.id, metaFeed.id));
    assert.deepEqual(
      {
        pushedRows: cleared?.pushedRows,
        pushedAt: cleared?.pushedAt,
        pushStatus: cleared?.pushStatus,
        pushHold: cleared?.pushHold,
        pushArchiveOk: cleared?.pushArchiveOk,
        pushFailures: cleared?.pushFailures,
        pushRetryAt: cleared?.pushRetryAt,
        pushBatches: cleared?.pushBatches,
      },
      {
        pushedRows: {},
        pushedAt: null,
        pushStatus: null,
        pushHold: null,
        pushArchiveOk: null,
        pushFailures: 0,
        pushRetryAt: null,
        pushBatches: [],
      },
    );
    assert.equal(moved.urls.csv, metaFeed.urls.csv);
    assert.equal(moved.urls.xml, undefined);
    assert.match(
      await (await call("GET", pathOf(moved.urls.csv))).text(),
      /^sku_id,/,
    );
    // Push state on a feed that doesn't send (left by an older build) is
    // never shown, and it can't be sent again.
    await db
      .update(schema.storeFeeds)
      .set({ ...pushState, push: true })
      .where(eq(schema.storeFeeds.id, pinterestFeed.id));
    const { feed: leftover } = await ok<FeedDetail>(
      await call("GET", `/api/admin/store/feeds/${pinterestFeed.id}`, {
        cookie: admin.cookie,
      }),
    );
    assert.deepEqual(
      [
        leftover.push,
        leftover.pushStatus,
        leftover.pushHold,
        leftover.pushedAt,
        leftover.pushRetryAt,
      ],
      [false, null, null, null, null],
    );
    const listed = await ok<{ feeds: Feed[] }>(
      await call("GET", "/api/admin/store/feeds", { cookie: admin.cookie }),
    );
    assert.equal(
      listed.feeds.find((each) => each.id === pinterestFeed.id)?.pushHold,
      null,
    );
    const resumed = await call(
      "POST",
      `/api/admin/store/feeds/${pinterestFeed.id}/push`,
      { cookie: admin.cookie },
    );
    assert.equal(resumed.status, 400);
    assert.match(await resumed.text(), /Only Meta's and Google's feeds/);
    // Changing anything else keeps the destination.
    const renamed = await ok<Feed>(
      await call("PUT", `/api/admin/store/feeds/${googleFeed.id}`, {
        cookie: admin.cookie,
        body: { name: "Google shop, renamed" },
      }),
    );
    assert.equal(renamed.destination, "google");

    // --- The agent tools take the destination, and report per destination -
    const tool = (name: string, cookie: string, input: unknown = {}) =>
      call("POST", `/api/agent/tools/${name}`, { cookie, body: { input } });
    for (const name of toolNames)
      await ok(
        await call("PATCH", `/api/admin/agent-tools/${name}`, {
          cookie: admin.cookie,
          body: { enabled: true },
        }),
      );
    assert.equal(
      (
        await tool("create_feed", viewer.cookie, {
          name: "Agent's",
          destination: "google",
        })
      ).status,
      403,
    );
    const agentFeed = await ok<{
      result: { id: string; destination: string; urls: Feed["urls"] };
    }>(
      await tool("create_feed", admin.cookie, {
        name: "Agent's Google feed",
        destination: "google",
        rules: { tags: [tag] },
      }),
    );
    feedIds.push(agentFeed.result.id);
    assert.equal(agentFeed.result.destination, "google");
    assert.ok(agentFeed.result.urls.tsv);
    const agentMoved = await ok<{ result: { destination: string } }>(
      await tool("update_feed_rules", admin.cookie, {
        feedId: agentFeed.result.id,
        destination: "pinterest",
      }),
    );
    assert.equal(agentMoved.result.destination, "pinterest");
    const health = await ok<{
      result: {
        feeds: {
          id: string;
          destination: string;
          push: boolean;
          pushStatus: string | null;
        }[];
        byDestination: Record<string, { feeds: number; held: number }>;
      };
    }>(await tool("feed_health", admin.cookie));
    assert.equal(
      health.result.feeds.find((each) => each.id === googleFeed.id)
        ?.destination,
      "google",
    );
    assert.ok((health.result.byDestination.google?.held ?? 0) >= 1);
    assert.ok((health.result.byDestination.pinterest?.feeds ?? 0) >= 2);
    assert.ok((health.result.byDestination.tiktok?.feeds ?? 0) >= 2);
    const one = await ok<{
      result: {
        feed: {
          destination: string;
          pushStatus: string | null;
          pushHold: unknown;
        };
        products: { productId: string; reasons: string[] }[];
      };
    }>(await tool("feed_health", admin.cookie, { feed: googleFeed.id }));
    assert.equal(one.result.feed.destination, "google");
    // The push state left on it isn't reported: pushing is Meta's.
    assert.equal(one.result.feed.pushStatus, null);
    assert.equal(one.result.feed.pushHold, null);
    const listedGoogle = health.result.feeds.find(
      (each) => each.id === googleFeed.id,
    );
    assert.deepEqual(
      [listedGoogle?.push, listedGoogle?.pushStatus],
      [false, null],
    );
    assert.match(
      one.result.products
        .find((each) => each.productId === ebook.id)
        ?.reasons.join() ?? "",
      /Google's Shopping policy/,
    );

    // --- Every change is audited, with the destination ----------------------
    const audited = await db
      .select()
      .from(schema.auditLog)
      .where(gte(schema.auditLog.createdAt, startedAt));
    const about = (id: string, action: string) =>
      audited.filter((row) => row.targetId === id && row.action === action);
    assert.equal(
      about(googleFeed.id, "store.feed_created")[0]?.details?.destination,
      "google",
    );
    assert.ok(
      about(metaFeed.id, "store.feed_updated").some(
        (row) => row.details?.destination === "tiktok",
      ),
    );
    assert.equal(
      about(agentFeed.result.id, "store.feed_created")[0]?.details?.destination,
      "google",
    );
    const agentUpdates = about(agentFeed.result.id, "store.feed_updated");
    assert.equal(agentUpdates.length, 1);
    assert.equal(agentUpdates[0]?.details?.destination, "pinterest");
    // No token in the audit log.
    const token = /([0-9a-f]{32})\.tsv$/.exec(googleFeed.urls.tsv ?? "")?.[1];
    assert.ok(token);
    assert.doesNotMatch(JSON.stringify(audited), new RegExp(token));
  } finally {
    await db
      .delete(schema.agentToolSettings)
      .where(inArray(schema.agentToolSettings.name, toolNames));
    if (toolsBefore.length)
      await db.insert(schema.agentToolSettings).values(toolsBefore);
    if (feedIds.length)
      await db
        .delete(schema.storeFeeds)
        .where(inArray(schema.storeFeeds.id, feedIds));
    if (productIds.length)
      await db
        .delete(schema.storeProducts)
        .where(inArray(schema.storeProducts.id, productIds));
    // The audit log is append-only; its rows stay.
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
