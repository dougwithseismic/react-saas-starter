import assert from "node:assert/strict";
import test from "node:test";
import {
  reviewStructuredData,
  type SitePage,
  storePageSlugs,
  storeStructuredData,
} from "@repo/contracts";
import { and, createDatabase, eq, inArray, type SQL, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { isUniqueViolation } from "../../src/lib/postgres-errors.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import type { TransactionalEmail } from "../../src/modules/auth/email.js";
import {
  createReviewMail,
  reviewAskKey,
  reviewRequestsToken,
} from "../../src/modules/reviews/mail.js";
import { reviewedPages } from "../../src/modules/reviews/routes.js";
import { createReviews } from "../../src/modules/reviews/service.js";
import { testIp } from "./client-ip.js";

/*
 * Verified reviews (PRD 129, part A), against a database: who may review
 * (a buyer, a student who finished, a member for long enough; never by a
 * guessed id, an unconfirmed email or a read-only account), one each under
 * two posts at once, what a refund, a cancel, a ban and hiding do to the
 * list and the average, a moderator's hide (never an edit), the read-only
 * account's initials, members' home's asks and "not now", the ask and the
 * hidden notice by email (once each, honouring opt-outs, one email per
 * person even with two senders at once, a retry as the same email), the
 * one-click unsubscribe, the settings, a product's page (its rating only
 * where a Reviews block shows it, and how it's kept), and what deleting an
 * account or a product does. Email goes to a list in memory: nothing
 * leaves the machine.
 */

// biome-ignore lint/suspicious/noExplicitAny: a test's loose read of JSON
type Json = Record<string, any>;

const day = 24 * 60 * 60 * 1000;
const secret = "test-secret-with-at-least-thirty-two-characters";

test("verified reviews: who writes, what counts, moderation, asks and email", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: secret,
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
  const productIds: string[] = [];
  const orderIds: string[] = [];
  const courseIds: string[] = [];
  const spaceIds: string[] = [];
  const emails: string[] = [];
  // The store's Product page, as it was before this test.
  const storePagesBefore = await db
    .select({
      slug: schema.pages.slug,
      published: schema.pages.published,
    })
    .from(schema.pages)
    .where(inArray(schema.pages.slug, Object.values(storePageSlugs)));
  const [settingsBefore] = await db
    .select()
    .from(schema.reviewSettings)
    .where(eq(schema.reviewSettings.id, "reviews"));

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
    return ((await response.json()) as Json).error?.message as string;
  }
  async function signup(first: string, { verified = true } = {}) {
    const email = `${first}-${suffix}@example.com`;
    const response = await auth.api.signUpEmail({
      body: {
        email,
        name: `${first[0]?.toUpperCase()}${first.slice(1)} Example`,
        password: "correct-horse-battery-staple",
      },
      asResponse: true,
    });
    assert.equal(response.status, 200, await response.clone().text());
    const result = await response.json();
    users.push(result.user.id);
    emails.push(email);
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    if (verified)
      await db
        .update(schema.user)
        .set({ emailVerified: true })
        .where(eq(schema.user.id, result.user.id));
    return {
      cookie,
      id: result.user.id as string,
      name: result.user.name as string,
      email,
    };
  }
  const setRole = (id: string, role: string) =>
    db.update(schema.user).set({ role }).where(eq(schema.user.id, id));
  async function product(name: string, status = "active") {
    const id = `rv-${name}-${suffix}`;
    productIds.push(id);
    await db.insert(schema.storeProducts).values({
      id,
      slug: id,
      title: `The ${name}`,
      kind: "digital",
      status,
      price: 1500,
    });
    await db
      .insert(schema.storeVariants)
      .values({ id: `${id}-v`, productId: id, stock: 0 });
    return id;
  }
  async function order(
    buyer: { id: string | null; email: string },
    products: string[],
    { daysAgo = 8, status = "paid" } = {},
  ) {
    const id = `rv-order-${crypto.randomUUID().slice(0, 8)}-${suffix}`;
    orderIds.push(id);
    await db.insert(schema.storeOrders).values({
      id,
      status,
      userId: buyer.id,
      currency: "GBP",
      subtotal: 1500 * products.length,
      total: 1500 * products.length,
      email: buyer.email,
      name: "A buyer",
      country: "GB",
      paidAt: new Date(Date.now() - daysAgo * day),
    });
    await db.insert(schema.storeOrderItems).values(
      products.map((productId, position) => ({
        id: `${id}-${position}`,
        orderId: id,
        position,
        productId,
        variantId: `${productId}-v`,
        title: "A line",
        kind: "digital",
        unitPrice: 1500,
        quantity: 1,
        tracked: false,
      })),
    );
    return id;
  }
  async function course(name: string, status = "published") {
    const id = `rv-${name}-${suffix}`;
    courseIds.push(id);
    await db.insert(schema.courses).values({
      id,
      slug: id,
      title: `Course ${name}`,
      status,
      access: { free: true },
    });
    return id;
  }
  const enrol = (
    courseId: string,
    userId: string,
    { finished = true, source = "free", daysAgo = 0 } = {},
  ) =>
    db.insert(schema.courseEnrolments).values({
      id: crypto.randomUUID(),
      courseId,
      userId,
      source,
      firstCompletedAt: finished ? new Date(Date.now() - daysAgo * day) : null,
      completedAt: finished ? new Date(Date.now() - daysAgo * day) : null,
    });
  const listOf = async (kind: string, id: string, cookie?: string) =>
    ok(await call("GET", `/api/reviews/on/${kind}/${id}`, cookie));
  const write = (
    kind: string,
    id: string,
    cookie: string | undefined,
    body: Json = { rating: 5, body: "Exactly what I needed." },
  ) => call("POST", `/api/reviews/on/${kind}/${id}`, cookie, body);
  const mine = async (cookie: string) =>
    ok(await call("GET", "/api/reviews/mine", cookie));
  const adminList = async (cookie: string, query = "") =>
    ok(await call("GET", `/api/admin/reviews${query}`, cookie));
  const rows = (where: SQL | undefined) =>
    db.select().from(schema.reviews).where(where);

  try {
    const admin = await signup("admin");
    await setRole(admin.id, "admin");
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, admin.id));
    const alice = await signup("alice");
    const bob = await signup("bob");
    const dave = await signup("dave", { verified: false });
    const erin = await signup("erin");
    const viewer = await signup("viewer");
    await setRole(viewer.id, "viewer");

    const notebook = await product("notebook");
    const draft = await product("draft", "draft");
    const paid = await order(alice, [notebook]);
    await order(dave, [notebook]);
    await order(erin, [notebook]);

    /* Reading with none --------------------------------------------------- */

    const empty = await listOf("product", notebook);
    assert.deepEqual(empty.summary, {
      count: 0,
      average: null,
      stars: [0, 0, 0, 0, 0],
    });
    assert.deepEqual(empty.reviews, []);
    assert.equal(empty.target.title, "The notebook");
    await refused(
      await call("GET", "/api/reviews/on/product/nope-not-here"),
      404,
    );
    // A draft has no public page, so nothing to read or review.
    await refused(await call("GET", `/api/reviews/on/product/${draft}`), 404);
    await refused(await call("GET", "/api/reviews/on/community/else"), 404);
    await refused(await call("GET", `/api/reviews/on/widget/${notebook}`), 400);
    const reviewsService = createReviews(db);
    assert.equal(
      await reviewsService.pageReviews("product", notebook),
      undefined,
    );

    /* Who may write ------------------------------------------------------- */

    assert.equal(
      await refused(await write("product", notebook, undefined), 401),
      "Sign in to continue",
    );
    await refused(await call("GET", "/api/reviews/mine"), 401);
    // Bob never bought it: knowing its id isn't enough.
    assert.match(
      await refused(await write("product", notebook, bob.cookie), 403),
      /Only people who bought this/,
    );
    const bobStanding = await ok(
      await call("GET", `/api/reviews/mine/product/${notebook}`, bob.cookie),
    );
    assert.equal(bobStanding.can, false);
    assert.equal(bobStanding.why, "not-buyer");
    const out = await ok(
      await call("GET", `/api/reviews/mine/product/${notebook}`),
    );
    assert.equal(out.why, "signed-out");
    // Dave bought it, but hasn't confirmed his address.
    assert.match(
      await refused(await write("product", notebook, dave.cookie), 403),
      /Confirm your email/,
    );
    // The demo's read-only account writes nothing.
    await refused(await write("product", notebook, viewer.cookie), 403);
    // A draft product, and one that isn't there.
    await refused(await write("product", draft, alice.cookie), 404);
    await refused(await write("product", "nope", alice.cookie), 404);
    // What's sent is checked.
    for (const bad of [
      { rating: 6, body: "Too many stars" },
      { rating: 0, body: "No stars" },
      { rating: 4.5, body: "Half a star" },
      { rating: 5, body: "  x " },
      { rating: 5, body: "y".repeat(2001) },
      { rating: 5, body: "Fine words", userId: bob.id },
      { rating: 5 },
    ])
      await refused(await write("product", notebook, alice.cookie, bad), 400);
    assert.equal(
      (await rows(eq(schema.reviews.productId, notebook))).length,
      0,
    );

    /* One each, under two posts at once ----------------------------------- */

    const standing = await ok(
      await call("GET", `/api/reviews/mine/product/${notebook}`, alice.cookie),
    );
    assert.equal(standing.can, true);
    assert.equal(standing.review, null);
    const hostile = `<script>alert("x")</script> & </script><img src=x onerror=alert(1)>`;
    const both = await Promise.all([
      write("product", notebook, alice.cookie, { rating: 5, body: hostile }),
      write("product", notebook, alice.cookie, { rating: 1, body: "Second" }),
    ]);
    assert.deepEqual(both.map((each) => each.status).sort(), [201, 409]);
    const [made] = await rows(
      and(
        eq(schema.reviews.productId, notebook),
        eq(schema.reviews.userId, alice.id),
      ),
    );
    assert.ok(made);
    assert.equal(
      (await rows(eq(schema.reviews.userId, alice.id))).length,
      1,
      "the unique index let one in",
    );
    assert.equal(made.verifiedBy, "purchase");
    // The index, not only the check before it.
    await assert.rejects(
      db.insert(schema.reviews).values({
        id: crypto.randomUUID(),
        kind: "product",
        productId: notebook,
        userId: alice.id,
        rating: 3,
        body: "Again",
        verifiedBy: "purchase",
      }),
      (error) => isUniqueViolation(error),
    );
    // Nor a rating outside 1 to 5, whatever writes it.
    await assert.rejects(
      db.insert(schema.reviews).values({
        id: crypto.randomUUID(),
        kind: "product",
        productId: notebook,
        userId: bob.id,
        rating: 9,
        body: "Nine",
        verifiedBy: "purchase",
      }),
    );
    assert.match(
      await refused(await write("product", notebook, alice.cookie), 409),
      /already reviewed/,
    );
    // Whichever of the two got in, make it the one the rest reads.
    await db
      .update(schema.reviews)
      .set({ rating: 5, body: hostile })
      .where(eq(schema.reviews.id, made.id));

    /* Reading: the name, the reason, and nothing more ---------------------- */

    const one = await listOf("product", notebook);
    assert.equal(one.summary.count, 1);
    assert.equal(one.summary.average, 5);
    assert.deepEqual(one.summary.stars, [0, 0, 0, 0, 1]);
    assert.equal(one.reviews.length, 1);
    assert.equal(one.reviews[0].author, "Alice E.");
    assert.equal(one.reviews[0].verified.reason, "Bought this");
    // Plain text, as written: the page and the structured data escape it.
    assert.equal(one.reviews[0].body, hostile);
    const publicText = JSON.stringify(one);
    assert.ok(!publicText.includes(alice.email));
    assert.ok(!publicText.includes("Alice Example"));
    assert.ok(!publicText.includes(alice.id));
    // The page's hook carries the same, for its structured data, where a
    // Reviews block on the page shows it.
    const page = await reviewsService.pageReviews("product", notebook);
    assert.equal(page?.summary.count, 1);
    const rate = reviewedPages(reviewsService, auth);
    const blocks = (...of: string[]) => ({
      ROOT: {
        type: { resolvedName: "Container" },
        props: {},
        nodes: of.map((_, n) => `reviews-${n}`),
      },
      ...Object.fromEntries(
        of.map((each, n) => [
          `reviews-${n}`,
          { type: { resolvedName: "Reviews" }, props: { of: each }, nodes: [] },
        ]),
      ),
    });
    const productPage = (
      product: Json,
      content: unknown = blocks("current"),
      extra: Json = {},
    ) =>
      ({
        page: {
          slug: storePageSlugs.product,
          title: "Product",
          description: "",
          content,
          publishedAt: new Date().toISOString(),
        },
        header: null,
        footer: null,
        store: {
          kind: "product",
          currency: "gbp",
          pricesIncludeTax: true,
          product,
        },
        ...extra,
      }) as SitePage;
    const coursePage = (id: string, kind = "course") =>
      ({
        page: {
          slug: "courses/course",
          title: "Course",
          description: "",
          content: blocks("current"),
          publishedAt: new Date().toISOString(),
        },
        header: null,
        footer: null,
        course: { kind, course: { id, title: "A course", slug: id } },
      }) as unknown as SitePage;
    // A request with no session, and one from the read-only account.
    const signedOut = {
      req: { header: () => undefined },
      get: () => undefined,
      set: () => {},
    } as never;
    const asDemoAccount = {
      req: { header: () => "a=b" },
      get: (key: string) =>
        key === "requestSession"
          ? { user: { id: viewer.id, role: "viewer" } }
          : undefined,
      set: () => {},
    } as never;
    const shop = await rate(productPage({ id: notebook }), signedOut);
    assert.equal(shop?.personal, false);
    assert.equal(shop?.page.store?.reviews?.summary.count, 1);
    assert.equal(shop?.page.store?.reviews?.reviews[0]?.author, "Alice E.");
    assert.ok(!JSON.stringify(shop).includes(alice.id));
    // Asked by the read-only account, the page carries initials, and is
    // that viewer's alone.
    const asDemo = await rate(productPage({ id: notebook }), asDemoAccount);
    assert.equal(asDemo?.page.store?.reviews?.reviews[0]?.author, "A. E.");
    assert.equal(asDemo?.personal, true);
    // A draft's preview carries none.
    assert.equal(
      await rate(
        productPage({ id: notebook }, blocks("current"), {
          store: {
            kind: "product",
            currency: "gbp",
            pricesIncludeTax: true,
            preview: true,
            product: { id: notebook },
          },
        }),
        signedOut,
      ),
      null,
    );
    // Nor a page with no Reviews block, or only one of something else's:
    // no rating in its structured data that the page doesn't show.
    const bare = { ROOT: { type: { resolvedName: "Container" }, nodes: [] } };
    assert.equal(
      await rate(productPage({ id: notebook }, bare), signedOut),
      null,
    );
    assert.equal(
      await rate(
        productPage({ id: notebook }, blocks("community", `product:${draft}`)),
        signedOut,
      ),
      null,
    );
    // A block naming it, or one in the footer, does.
    assert.equal(
      (
        await rate(
          productPage({ id: notebook }, blocks(`product:${notebook}`)),
          signedOut,
        )
      )?.page.store?.reviews?.summary.count,
      1,
    );
    assert.equal(
      (
        await rate(
          productPage({ id: notebook }, bare, {
            footer: {
              slug: "footer",
              title: "Footer",
              description: "",
              content: blocks("current"),
              publishedAt: new Date().toISOString(),
            },
          }),
          signedOut,
        )
      )?.page.store?.reviews?.summary.count,
      1,
    );

    // The product's own address, through the pages API: the template's
    // Product page has a Reviews block.
    if (storePagesBefore.length < Object.values(storePageSlugs).length)
      await ok(await call("POST", "/api/admin/store/pages", admin.cookie));
    const productAddress = `/api/pages?path=/products/${notebook}`;
    const live = await call("GET", productAddress);
    const livePage = await ok(live);
    assert.equal(livePage.store.reviews.summary.count, 1);
    assert.ok(
      "aggregateRating" in
        (storeStructuredData({
          origin: env.APP_ORIGIN,
          store: livePage.store,
        })[0] ?? {}),
    );
    // Kept a minute, by cookie: the read-only account's answer differs.
    assert.match(live.headers.get("vary") ?? "", /Cookie/i);
    assert.equal(live.headers.get("cache-control"), "public, max-age=60");
    const demoLive = await call("GET", productAddress, viewer.cookie);
    assert.equal((await ok(demoLive)).store.reviews.reviews[0].author, "A. E.");
    assert.equal(demoLive.headers.get("cache-control"), "private, no-store");
    // Without the block, the page has no rating, and no rating in its
    // structured data.
    const [productRow] = await db
      .select({ published: schema.pages.published })
      .from(schema.pages)
      .where(eq(schema.pages.slug, storePageSlugs.product));
    assert.ok(productRow?.published);
    const withBlock = productRow.published;
    await db
      .update(schema.pages)
      .set({ published: { ...withBlock, content: bare } })
      .where(eq(schema.pages.slug, storePageSlugs.product));
    const unrated = await call("GET", productAddress);
    const unratedPage = await ok(unrated);
    assert.equal(unratedPage.store.reviews, undefined);
    assert.ok(
      !(
        "aggregateRating" in
        (storeStructuredData({
          origin: env.APP_ORIGIN,
          store: unratedPage.store,
        })[0] ?? {})
      ),
    );
    assert.equal(unrated.headers.get("cache-control"), "public, max-age=60");
    await db
      .update(schema.pages)
      .set({ published: withBlock })
      .where(eq(schema.pages.slug, storePageSlugs.product));

    // The read-only account reads initials, here and in the admin.
    const asViewer = await listOf("product", notebook, viewer.cookie);
    assert.equal(asViewer.reviews[0].author, "A. E.");
    const viewerAdmin = await adminList(viewer.cookie);
    const masked = viewerAdmin.reviews.find(
      (each: Json) => each.id === made.id,
    );
    assert.equal(masked.author.name, "A. E.");
    assert.ok(!JSON.stringify(viewerAdmin).includes(alice.email));
    assert.ok(!JSON.stringify(viewerAdmin).includes("Alice Example"));
    // A viewer's search by a real person's address finds nobody.
    const searched = await adminList(
      viewer.cookie,
      `?q=${encodeURIComponent(alice.email)}`,
    );
    assert.ok(!searched.reviews.some((each: Json) => each.id === made.id));
    // An admin reads who wrote it.
    const full = await adminList(
      admin.cookie,
      `?kind=product&target=${notebook}`,
    );
    assert.equal(full.reviews[0].author.email, alice.email);
    assert.equal(full.reviews[0].author.name, "Alice Example");
    assert.equal(full.reviews[0].state, "visible");
    assert.deepEqual(full.counts, { visible: 1, hidden: 0, unverified: 0 });
    assert.ok(
      full.targets.some(
        (each: Json) => each.id === notebook && each.reviews === 1,
      ),
    );
    // The admin list is the admin's.
    await refused(await call("GET", "/api/admin/reviews"), 401);
    await refused(await call("GET", "/api/admin/reviews", bob.cookie), 403);

    /* The average ---------------------------------------------------------- */

    const second = await ok(
      await write("product", notebook, erin.cookie, {
        rating: 2,
        body: "The paper is thin.\n\n\n\nBut it arrived fast.",
      }),
      201,
    );
    // Runs of blank lines are tidied; line breaks stay.
    assert.equal(second.body, "The paper is thin.\n\nBut it arrived fast.");
    const two = await listOf("product", notebook);
    assert.equal(two.summary.count, 2);
    assert.equal(two.summary.average, 3.5);
    assert.deepEqual(two.summary.stars, [0, 1, 0, 0, 1]);
    assert.equal(two.reviews[0].id, second.id, "newest first");
    assert.equal(
      (await listOf("product", `${notebook}?limit=1`)).reviews.length,
      1,
    );
    // An account banned from the site: its reviews stop counting, and
    // count again once the ban is lifted.
    const banErin = (banned: boolean) =>
      db.update(schema.user).set({ banned }).where(eq(schema.user.id, erin.id));
    await banErin(true);
    const whileBanned = await listOf("product", notebook);
    assert.equal(whileBanned.summary.count, 1);
    assert.equal(whileBanned.summary.average, 5);
    assert.ok(!whileBanned.reviews.some((each: Json) => each.id === second.id));
    assert.equal(
      (await reviewsService.pageReviews("product", notebook))?.summary.count,
      1,
    );
    assert.equal(
      (await adminList(admin.cookie, "?state=unverified")).reviews.some(
        (each: Json) => each.id === second.id,
      ),
      true,
    );
    await banErin(false);
    assert.equal((await listOf("product", notebook)).summary.count, 2);

    /* Hiding: a moderator's, never an edit --------------------------------- */

    const hide = (id: string, cookie?: string, reason?: unknown) =>
      call(
        "POST",
        `/api/admin/reviews/${id}/hide`,
        cookie,
        reason === undefined ? {} : { reason },
      );
    await refused(await hide(second.id, undefined, "Spam"), 401);
    await refused(await hide(second.id, bob.cookie, "Spam"), 403);
    await refused(await hide(second.id, erin.cookie, "Spam"), 403);
    await refused(await hide(second.id, viewer.cookie, "Spam"), 403);
    await refused(await hide(second.id, admin.cookie), 400);
    await refused(await hide(second.id, admin.cookie, " "), 400);
    await refused(await hide("nope", admin.cookie, "Not here"), 404);
    const hidden = await ok(
      await hide(second.id, admin.cookie, "Names a member of staff"),
    );
    assert.equal(hidden.state, "hidden");
    assert.equal(hidden.hidden.reason, "Names a member of staff");
    assert.equal(hidden.hidden.by, "Admin Example");
    assert.equal(hidden.body, second.body, "its words are as written");
    await refused(await hide(second.id, admin.cookie, "Again"), 409);
    // Out of the list, the count and the average at once.
    const afterHide = await listOf("product", notebook);
    assert.equal(afterHide.summary.count, 1);
    assert.equal(afterHide.summary.average, 5);
    assert.ok(!afterHide.reviews.some((each: Json) => each.id === second.id));
    assert.equal(
      (await reviewsService.pageReviews("product", notebook))?.summary.count,
      1,
    );
    // Its reviewer still reads it, with why.
    const erins = await mine(erin.cookie);
    assert.equal(erins.reviews[0].hidden.reason, "Names a member of staff");
    assert.equal(erins.reviews[0].counts, true);
    // She can't write a second in its place.
    await refused(await write("product", notebook, erin.cookie), 409);
    // The audit log says who hid it, not what it said.
    const [audited] = await db
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.targetId, second.id),
          eq(schema.auditLog.action, "review.hidden"),
        ),
      );
    assert.equal(audited?.actorId, admin.id);
    assert.ok(!JSON.stringify(audited).includes("thin"));
    assert.ok(
      !JSON.stringify(audited).includes("Names a member of staff"),
      "nor the reason",
    );
    // Nothing edits or deletes a review.
    for (const method of ["PATCH", "PUT", "DELETE"]) {
      const response = await call(
        method,
        `/api/admin/reviews/${second.id}`,
        admin.cookie,
        { rating: 5, body: "Wonderful" },
      );
      assert.ok(
        [404, 405].includes(response.status),
        `${method} ${response.status}`,
      );
      const mineToo = await call(
        method,
        `/api/reviews/on/product/${notebook}`,
        erin.cookie,
        { rating: 5, body: "Wonderful" },
      );
      assert.ok(
        [404, 405].includes(mineToo.status),
        `${method} ${mineToo.status}`,
      );
    }
    const [unchanged] = await rows(eq(schema.reviews.id, second.id));
    assert.equal(unchanged?.rating, 2);
    const hiddenOnly = await adminList(admin.cookie, "?state=hidden");
    assert.ok(
      hiddenOnly.reviews.every((each: Json) => each.state === "hidden"),
    );
    assert.ok(hiddenOnly.reviews.some((each: Json) => each.id === second.id));
    // The read-only account doesn't read what pages no longer show.
    const viewerHidden = await adminList(viewer.cookie, "?state=hidden");
    const maskedHidden = viewerHidden.reviews.find(
      (each: Json) => each.id === second.id,
    );
    assert.equal(maskedHidden.body, "Hidden in the demo");
    assert.equal(maskedHidden.hidden.reason, "Hidden in the demo");
    // Shown again.
    await refused(
      await call("DELETE", `/api/admin/reviews/${second.id}/hide`, bob.cookie),
      403,
    );
    const back = await ok(
      await call(
        "DELETE",
        `/api/admin/reviews/${second.id}/hide`,
        admin.cookie,
      ),
    );
    assert.equal(back.state, "visible");
    await refused(
      await call(
        "DELETE",
        `/api/admin/reviews/${second.id}/hide`,
        admin.cookie,
      ),
      409,
    );
    assert.equal((await listOf("product", notebook)).summary.average, 3.5);

    /* A refund, a cancel and a line taken back ----------------------------- */

    const setOrder = (
      values: Partial<typeof schema.storeOrders.$inferInsert>,
    ) =>
      db
        .update(schema.storeOrders)
        .set(values)
        .where(eq(schema.storeOrders.id, paid));
    await setOrder({ status: "refunded", refundedAt: new Date() });
    const refunded = await listOf("product", notebook);
    assert.equal(refunded.summary.count, 1);
    assert.equal(refunded.summary.average, 2);
    assert.ok(!refunded.reviews.some((each: Json) => each.id === made.id));
    const alices = await mine(alice.cookie);
    assert.equal(alices.reviews[0].counts, false);
    const gone = await adminList(admin.cookie, "?state=unverified");
    assert.ok(gone.reviews.some((each: Json) => each.id === made.id));
    assert.equal(gone.counts.unverified, 1);
    // She can't review it now, and it isn't "already reviewed" that says so.
    const afterRefund = await ok(
      await call("GET", `/api/reviews/mine/product/${notebook}`, alice.cookie),
    );
    assert.equal(afterRefund.why, "not-buyer");
    // A part refund that leaves her the product keeps the review.
    await setOrder({ status: "partially_refunded" });
    assert.equal((await listOf("product", notebook)).summary.count, 2);
    // Its line taken back doesn't.
    await db
      .update(schema.storeOrderItems)
      .set({ revokedAt: new Date() })
      .where(eq(schema.storeOrderItems.orderId, paid));
    assert.equal((await listOf("product", notebook)).summary.count, 1);
    await db
      .update(schema.storeOrderItems)
      .set({ revokedAt: null })
      .where(eq(schema.storeOrderItems.orderId, paid));
    // Nor a cancelled order, nor a payment plan paused for a missed payment.
    await setOrder({ status: "paid", cancelledAt: new Date() });
    assert.equal((await listOf("product", notebook)).summary.count, 1);
    await setOrder({ cancelledAt: null, suspendedAt: new Date() });
    assert.equal((await listOf("product", notebook)).summary.count, 1);
    await setOrder({ suspendedAt: null, refundedAt: null });
    assert.equal((await listOf("product", notebook)).summary.count, 2);

    // A guest's order counts once an account confirms its address.
    const guide = await product("guide");
    await order({ id: null, email: bob.email.toUpperCase() }, [guide]);
    const guest = await ok(await write("product", guide, bob.cookie), 201);
    assert.equal(guest.verified.reason, "Bought this");
    // Not for an account that only claims the address.
    await order({ id: null, email: dave.email }, [guide]);
    await refused(await write("product", guide, dave.cookie), 403);

    /* A course: whoever finished it ---------------------------------------- */

    const basics = await course("basics");
    // Sold in the store, it's a product of kind course: reviewed as the
    // course by whoever finished it, never as a product by whoever paid.
    const seat = await product("seat");
    await db
      .update(schema.storeProducts)
      .set({ kind: "course", courseId: basics })
      .where(eq(schema.storeProducts.id, seat));
    await order(dave, [seat]);
    await order(bob, [seat]);
    await refused(await write("product", seat, bob.cookie), 404);
    await refused(await call("GET", `/api/reviews/on/product/${seat}`), 404);
    assert.ok(
      !(await mine(bob.cookie)).asks.some(
        (each: Json) => each.target.id === seat,
      ),
    );
    const hiddenCourse = await course("unpublished", "draft");
    await enrol(basics, alice.id);
    await enrol(basics, bob.id, { finished: false });
    await enrol(basics, erin.id, { source: "staff" });
    await enrol(hiddenCourse, alice.id);
    assert.match(
      await refused(await write("course", basics, bob.cookie), 403),
      /Finish the course/,
    );
    // Staff looking at their own course.
    await refused(await write("course", basics, erin.cookie), 403);
    // Never enrolled, by its id.
    await refused(await write("course", basics, dave.cookie), 403);
    await refused(await write("course", hiddenCourse, alice.cookie), 404);
    // A product's id isn't a course's.
    await refused(await write("course", notebook, alice.cookie), 404);
    const lesson = await ok(
      await write("course", basics, alice.cookie, {
        rating: 4,
        body: "Clear and short.",
      }),
      201,
    );
    assert.equal(lesson.verified.reason, "Finished the course");
    assert.equal(lesson.target.path, `/courses/${basics}`);
    const courseList = await listOf("course", basics);
    assert.equal(courseList.summary.average, 4);
    const learn = await rate(coursePage(basics), signedOut);
    assert.equal(learn?.page.course?.reviews?.summary.count, 1);
    // Its product's page carries the course's rating.
    const seatPage = await rate(
      productPage({ id: seat, course: { id: basics } }),
      signedOut,
    );
    assert.equal(seatPage?.page.store?.reviews?.reviews[0]?.id, lesson.id);
    assert.equal(await rate(coursePage(basics, "lesson"), signedOut), null);

    /* A course bought in the store, then refunded ---------------------------- */

    // Its enrolment came from an order: it counts while the order's line
    // still opens the course, as the course itself does.
    const boughtSeat = async (who: { id: string; email: string }) => {
      const id = await order(who, [seat]);
      await db
        .update(schema.storeOrderItems)
        .set({ courseId: basics })
        .where(eq(schema.storeOrderItems.orderId, id));
      await enrol(basics, who.id, { source: "purchase" });
      return (values: Partial<typeof schema.storeOrders.$inferInsert>) =>
        db
          .update(schema.storeOrders)
          .set(values)
          .where(eq(schema.storeOrders.id, id));
    };
    const nina = await signup("nina");
    const setNinas = await boughtSeat(nina);
    const ninas = await ok(
      await write("course", basics, nina.cookie, {
        rating: 2,
        body: "Too short for me.",
      }),
      201,
    );
    assert.equal(ninas.verified.reason, "Finished the course");
    const withNina = await listOf("course", basics);
    assert.equal(withNina.summary.count, 2);
    assert.equal(withNina.summary.average, 3);
    // Refunded in full: out of the list, the average, the page and its
    // structured data.
    await setNinas({ status: "refunded", refundedAt: new Date() });
    const afterNina = await listOf("course", basics);
    assert.equal(afterNina.summary.count, 1);
    assert.equal(afterNina.summary.average, 4);
    assert.ok(!afterNina.reviews.some((each: Json) => each.id === ninas.id));
    const refundedCourse = (await rate(coursePage(basics), signedOut))?.page
      .course;
    // What the course's structured data adds for its rating.
    const courseData = reviewStructuredData(refundedCourse?.reviews);
    assert.equal(
      (courseData.aggregateRating as Json | undefined)?.reviewCount,
      1,
    );
    assert.ok(!JSON.stringify(courseData).includes("Too short for me."));
    assert.equal((await mine(nina.cookie)).reviews[0].counts, false);
    // A part refund that leaves her the course keeps it.
    await setNinas({ status: "partially_refunded" });
    assert.equal((await listOf("course", basics)).summary.count, 2);
    await setNinas({ status: "refunded" });
    // Refunded before writing: she can't, and isn't asked to.
    const otto = await signup("otto");
    const setOttos = await boughtSeat(otto);
    await setOttos({ status: "refunded", refundedAt: new Date() });
    assert.match(
      await refused(await write("course", basics, otto.cookie), 403),
      /Finish the course/,
    );
    assert.ok(
      !(await mine(otto.cookie)).asks.some(
        (each: Json) => each.target.id === basics,
      ),
    );

    /* The community: a member for long enough ------------------------------ */

    const space = await ok(
      await call("POST", "/api/admin/community/spaces", admin.cookie, {
        name: `Reviews ${suffix}`,
        slug: `reviews-${suffix}`,
        type: "discussion",
        access: { signedIn: true },
      }),
      201,
    );
    spaceIds.push(space.id);
    const visited = (userId: string, daysAgo: number) =>
      db
        .insert(schema.communityVisits)
        .values({
          userId,
          firstAt: new Date(Date.now() - daysAgo * day),
          seenAt: new Date(),
        })
        .onConflictDoUpdate({
          target: schema.communityVisits.userId,
          set: { firstAt: new Date(Date.now() - daysAgo * day) },
        });
    // Bob has never been in it.
    assert.match(
      await refused(await write("community", "community", bob.cookie), 403),
      /once you've been a member for 1 month/,
    );
    // Erin has, for 29 days: a day short.
    await visited(erin.id, 29);
    await refused(await write("community", "community", erin.cookie), 403);
    assert.ok(
      !(await mine(erin.cookie)).asks.some(
        (each: Json) => each.target.kind === "community",
      ),
    );
    // Alice for 95 days.
    await visited(alice.id, 95);
    const asked = await mine(alice.cookie);
    const communityAsk = asked.asks.find(
      (each: Json) => each.target.kind === "community",
    );
    assert.equal(communityAsk.verified.reason, "Member for 3 months");
    // Staff run it: they don't review it.
    await visited(admin.id, 400);
    assert.match(
      await refused(await write("community", "community", admin.cookie), 403),
      /Only members/,
    );
    const club = await ok(
      await write("community", "community", alice.cookie, {
        rating: 5,
        body: "Kind people, quick answers.",
      }),
      201,
    );
    assert.equal(club.verified.reason, "Member for 3 months");
    assert.equal(
      (await listOf("community", "community")).reviews[0].id,
      club.id,
    );
    await refused(await write("community", "community", alice.cookie), 409);
    // The days are the site's own: a week is enough once the owner says so.
    await refused(
      await call("PUT", "/api/admin/reviews/settings", bob.cookie, {
        memberDays: 7,
      }),
      403,
    );
    for (const bad of [
      { memberDays: 0 },
      { askAfterDays: -1 },
      { askAfterDays: 2.5 },
      { askByEmail: "yes" },
      { other: 1 },
    ])
      await refused(
        await call("PUT", "/api/admin/reviews/settings", admin.cookie, bad),
        400,
      );
    assert.deepEqual(
      await ok(
        await call("PUT", "/api/admin/reviews/settings", admin.cookie, {
          memberDays: 7,
        }),
      ),
      { askAfterDays: 7, memberDays: 7, askByEmail: true },
    );
    const erinsClub = await ok(
      await write("community", "community", erin.cookie, {
        rating: 3,
        body: "Quiet at weekends.",
      }),
      201,
    );
    assert.equal(erinsClub.verified.reason, "Member for 29 days");
    assert.equal((await listOf("community", "community")).summary.average, 4);
    // A ban takes their review out.
    await db.insert(schema.communityBans).values({ userId: erin.id });
    const afterBan = await listOf("community", "community");
    assert.equal(afterBan.summary.count, 1);
    assert.equal(afterBan.summary.average, 5);
    await db
      .delete(schema.communityBans)
      .where(eq(schema.communityBans.userId, erin.id));

    /* Members' home: asked once, and "not now" ------------------------------ */

    const pen = await product("pen");
    const ink = await product("ink");
    await order(bob, [pen], { daysAgo: 8 });
    await order(bob, [ink], { daysAgo: 2 });
    const asks = async (cookie: string) =>
      ((await mine(cookie)).asks as Json[]).map((each) => each.target.id);
    // The pen is due (7 days); the ink isn't yet; the guide he reviewed.
    assert.deepEqual(await asks(bob.cookie), [pen]);
    await ok(
      await call("PUT", "/api/admin/reviews/settings", admin.cookie, {
        askAfterDays: 2,
      }),
    );
    assert.deepEqual((await asks(bob.cookie)).sort(), [ink, pen].sort());
    await ok(
      await call("PUT", "/api/admin/reviews/settings", admin.cookie, {
        askAfterDays: 7,
      }),
    );
    // Someone unconfirmed, or read-only, isn't asked for what they can't write.
    assert.deepEqual(await asks(dave.cookie), []);
    assert.deepEqual(await asks(viewer.cookie), []);
    // Nobody's asks are anyone else's.
    assert.ok(!(await asks(erin.cookie)).includes(pen));
    await refused(
      await call("POST", `/api/reviews/asks/product/${pen}/dismiss`),
      401,
    );
    await refused(
      await call("POST", "/api/reviews/asks/product/nope/dismiss", bob.cookie),
      404,
    );
    await ok(
      await call(
        "POST",
        `/api/reviews/asks/product/${pen}/dismiss`,
        bob.cookie,
      ),
    );
    await ok(
      await call(
        "POST",
        `/api/reviews/asks/product/${pen}/dismiss`,
        bob.cookie,
      ),
    );
    assert.deepEqual(await asks(bob.cookie), []);
    // "Not now" hides the ask; he can still review it from its page.
    await ok(await write("product", pen, bob.cookie), 201);

    /* Email: the ask once, and the notice ----------------------------------- */

    const sent: { message: TransactionalEmail; key?: string }[] = [];
    // Every post to the provider, sent or not.
    const tried: { message: TransactionalEmail; key?: string }[] = [];
    let failing: Error | null = null;
    const mail = (ready = true) =>
      createReviewMail(db, {
        send: async (message, options) => {
          tried.push({ message, key: options?.idempotencyKey });
          if (failing) throw failing;
          sent.push({ message, key: options?.idempotencyKey });
        },
        ready,
        appOrigin: env.APP_ORIGIN,
        secret,
        settings: () => createReviews(db).settings(),
      });
    const mailTo = (email: string) =>
      sent.filter((each) => each.message.email === email);
    // Frank bought two things eight days ago and finished a course today.
    const frank = await signup("frank");
    const gina = await signup("gina");
    const hal = await signup("hal");
    const ivy = await signup("ivy");
    const lamp = await product("lamp");
    const desk = await product("desk");
    const frankOrder = await order(frank, [lamp, desk], { daysAgo: 8 });
    const writing = await course("writing");
    await enrol(writing, frank.id);
    // Gina turned review requests off; Hal unsubscribed from the newsletter;
    // Ivy's address bounced; Dave never confirmed his.
    await order(gina, [lamp], { daysAgo: 8 });
    await ok(
      await call("PUT", "/api/reviews/email-settings", gina.cookie, {
        emails: false,
      }),
    );
    await order(hal, [lamp], { daysAgo: 8 });
    await db.insert(schema.subscribers).values({
      id: `rv-sub-${suffix}`,
      email: hal.email,
      status: "unsubscribed",
      source: "test",
      confirmTokenHash: `rv-hash-${suffix}`,
      unsubscribeTokenHash: `rv-off-${suffix}`,
    });
    await order(ivy, [lamp], { daysAgo: 8 });
    await db
      .insert(schema.newsletterSuppressions)
      .values({ email: ivy.email, reason: "bounce" });
    await order(dave, [lamp], { daysAgo: 8 });
    // An order too old to ask about now, and one not due yet.
    const jo = await signup("jo");
    await order(jo, [lamp], { daysAgo: 40 });
    await order(jo, [desk], { daysAgo: 3 });
    // Max bought both, and reviews the lamp before the retry; Nell bought
    // the desk, and is refunded before it.
    const max = await signup("max");
    await order(max, [lamp, desk], { daysAgo: 8 });
    const nell = await signup("nell");
    const nellOrder = await order(nell, [desk], { daysAgo: 8 });

    // Email not set up: nothing is claimed, so setting it up later still asks.
    assert.deepEqual(await mail(false).tick(), { sent: 0, failed: 0 });
    assert.equal(sent.length, 0);
    // The setting off: the same.
    await ok(
      await call("PUT", "/api/admin/reviews/settings", admin.cookie, {
        askByEmail: false,
      }),
    );
    await mail().tick();
    assert.equal(mailTo(frank.email).length, 0);
    await ok(
      await call("PUT", "/api/admin/reviews/settings", admin.cookie, {
        askByEmail: true,
      }),
    );
    // A busy provider: tried again later, and sent once.
    const busy = Object.assign(new Error("busy"), { retryable: true });
    failing = busy;
    await mail().tick();
    failing = null;
    assert.equal(sent.length, 0);
    const firstTry = (email: string) =>
      tried.find((each) => each.message.email === email);
    const asksOf = (userId: string) =>
      db
        .select()
        .from(schema.reviewAsks)
        .where(eq(schema.reviewAsks.userId, userId));
    // One email each, its asks made together under its id.
    for (const who of [frank, max, nell]) {
      const made = await asksOf(who.id);
      assert.ok(made.length > 0, who.email);
      assert.equal(new Set(made.map((each) => each.emailGroup)).size, 1);
      assert.equal(
        firstTry(who.email)?.key,
        reviewAskKey(made[0]?.emailGroup ?? ""),
      );
    }
    // Before the retry, Max reviews the lamp and Nell is refunded.
    await ok(await write("product", lamp, max.cookie), 201);
    await db
      .update(schema.storeOrders)
      .set({ status: "refunded", refundedAt: new Date() })
      .where(eq(schema.storeOrders.id, nellOrder));
    await db
      .update(schema.reviewAsks)
      .set({ emailTriedAt: new Date(Date.now() - 10 * 60_000) })
      .where(inArray(schema.reviewAsks.userId, [frank.id, max.id, nell.id]));
    await mail().tick();
    await mail().tick();
    await mail().tick();
    const franks = mailTo(frank.email);
    const frankAsks = await asksOf(frank.id);
    assert.equal(frankAsks.length, 3, "one row per thing");
    assert.ok(frankAsks.every((each) => each.emailStatus === "sent"));
    // The retry is the same email, under the same key: everything due for
    // him in one, each thing once, however often the sender runs.
    assert.equal(franks.length, 1);
    assert.equal(franks[0]?.key, firstTry(frank.email)?.key);
    assert.equal(
      franks[0]?.message.subject,
      firstTry(frank.email)?.message.subject,
    );
    const askedAbout = franks.map((each) => each.message.body ?? "").join("\n");
    for (const title of ["The lamp", "The desk", "Course writing"])
      assert.equal(askedAbout.split(title).length - 1, 1, title);
    // Max's retry asks about the desk alone, under his email's key; the
    // lamp he reviewed is let go.
    const maxes = mailTo(max.email);
    assert.equal(maxes.length, 1);
    assert.equal(maxes[0]?.key, firstTry(max.email)?.key);
    assert.match(maxes[0]?.message.body ?? "", /The desk/);
    assert.doesNotMatch(maxes[0]?.message.body ?? "", /The lamp/);
    assert.deepEqual(
      Object.fromEntries(
        (await asksOf(max.id)).map((each) => [
          each.productId,
          each.emailStatus,
        ]),
      ),
      { [lamp]: "skipped", [desk]: "sent" },
    );
    // Nell's refund lets hers go: nothing is sent.
    assert.equal(mailTo(nell.email).length, 0);
    assert.deepEqual(
      (await asksOf(nell.id)).map((each) => each.emailStatus),
      ["skipped"],
    );
    // Two senders at once: one email for everything of Lena's.
    const lena = await signup("lena");
    await order(lena, [lamp, desk], { daysAgo: 8 });
    await Promise.all([mail().tick(), mail().tick(), mail().tick()]);
    const lenas = mailTo(lena.email);
    assert.equal(lenas.length, 1);
    assert.match(
      lenas[0]?.message.body ?? "",
      /The lamp[\s\S]*The desk|The desk[\s\S]*The lamp/,
    );
    assert.ok(franks.every((each) => each.message.kind === "review"));
    assert.ok(
      franks.every((each) =>
        each.message.url.startsWith("http://localhost:4300/account/reviews"),
      ),
    );
    const sentCount = sent.length;
    await mail().tick();
    assert.equal(sent.length, sentCount, "nothing is asked twice");
    // Who wasn't written to, and why.
    for (const quiet of [gina, hal, ivy, dave, jo, admin, viewer])
      assert.equal(mailTo(quiet.email).length, 0, quiet.email);
    // Bob dismissed the pen and reviewed it; Alice and Erin reviewed theirs.
    for (const done of [bob, alice, erin])
      assert.equal(mailTo(done.email).length, 0, done.email);
    // A refunded order isn't asked about.
    const kim = await signup("kim");
    const kimOrder = await order(kim, [lamp], {
      daysAgo: 8,
      status: "refunded",
    });
    await mail().tick();
    assert.equal(mailTo(kim.email).length, 0);
    assert.ok(kimOrder);

    // The email's own link turns the requests off, with no session.
    const offLink = franks[0]?.message.unsubscribeUrl ?? "";
    assert.match(offLink, /\/email\/review-requests\?token=/);
    const token = new URL(offLink).searchParams.get("token") ?? "";
    assert.equal(token, reviewRequestsToken(secret, frank.id));
    await refused(
      await call("POST", "/api/reviews/requests", undefined, {
        token: `${frank.id}.not-the-signature-at-all`,
      }),
      404,
    );
    // Another person's id with Frank's signature opens nothing.
    await refused(
      await call("POST", "/api/reviews/requests", undefined, {
        token: `${alice.id}.${token.split(".").pop()}`,
      }),
      404,
    );
    assert.deepEqual(
      await ok(
        await call("POST", "/api/reviews/requests", undefined, { token }),
      ),
      { on: false },
    );
    assert.equal((await mine(frank.cookie)).emails, false);
    assert.deepEqual(
      await ok(
        await call("POST", "/api/reviews/requests", undefined, {
          token,
          on: true,
        }),
      ),
      { on: true },
    );
    // RFC 8058: the List-Unsubscribe header's address, posted by a mail
    // client with the token in the query and no session.
    const oneClick = franks[0]?.message.oneClickUrl ?? "";
    assert.match(oneClick, /\/api\/reviews\/requests\/one-click\?token=/);
    const clicked = (address: string, method = "POST") =>
      app.request(address.replace(env.APP_ORIGIN, ""), {
        method,
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          [CLIENT_IP_HEADER]: testIp(),
        },
        ...(method === "POST" ? { body: "List-Unsubscribe=One-Click" } : {}),
      });
    // A link checker's GET changes nothing.
    assert.notEqual((await clicked(oneClick, "GET")).status, 200);
    assert.equal((await mine(frank.cookie)).emails, true);
    await refused(
      await clicked(
        `/api/reviews/requests/one-click?token=${encodeURIComponent(`${frank.id}.not-the-signature-at-all`)}`,
      ),
      404,
    );
    assert.deepEqual(await ok(await clicked(oneClick)), { ok: true });
    assert.equal((await mine(frank.cookie)).emails, false);
    await ok(
      await call("POST", "/api/reviews/requests", undefined, {
        token,
        on: true,
      }),
    );
    assert.ok(frankOrder);

    // Hidden: its reviewer is told once, with the reason.
    const before = sent.length;
    await ok(await hide(club.id, admin.cookie, "Off topic for a review"));
    await mail().tick();
    await mail().tick();
    const notices = sent.slice(before);
    assert.equal(notices.length, 1);
    assert.equal(notices[0]?.message.email, alice.email);
    assert.match(notices[0]?.message.subject ?? "", /was hidden/);
    assert.match(notices[0]?.message.body ?? "", /Off topic for a review/);
    assert.equal(notices[0]?.message.unsubscribeUrl, undefined);
    // Shown and hidden again: told again, with the new reason.
    await ok(
      await call("DELETE", `/api/admin/reviews/${club.id}/hide`, admin.cookie),
    );
    await ok(await hide(club.id, admin.cookie, "Still off topic"));
    await mail().tick();
    assert.equal(sent.length, before + 2);
    assert.match(sent.at(-1)?.message.body ?? "", /Still off topic/);

    /* Too many at once ------------------------------------------------------ */

    const statuses: number[] = [];
    for (let n = 0; n < 12; n++)
      statuses.push((await write("product", desk, gina.cookie)).status);
    assert.ok(statuses.includes(429), statuses.join(","));
    assert.ok(statuses.slice(0, 5).every((status) => status === 403));

    /* Deleting an account, a product or a course ---------------------------- */

    assert.equal((await rows(eq(schema.reviews.userId, erin.id))).length, 2);
    await db.delete(schema.user).where(eq(schema.user.id, erin.id));
    assert.equal((await rows(eq(schema.reviews.userId, erin.id))).length, 0);
    assert.equal((await listOf("product", notebook)).summary.count, 1);
    assert.equal((await rows(eq(schema.reviews.productId, guide))).length, 1);
    await db
      .delete(schema.storeProducts)
      .where(eq(schema.storeProducts.id, guide));
    assert.equal((await rows(eq(schema.reviews.productId, guide))).length, 0);
    assert.equal((await rows(eq(schema.reviews.courseId, basics))).length, 2);
    await db.delete(schema.courses).where(eq(schema.courses.id, basics));
    assert.equal((await rows(eq(schema.reviews.courseId, basics))).length, 0);
    const left = await mine(alice.cookie);
    assert.deepEqual(
      (left.reviews as Json[]).map((each) => each.target.kind).sort(),
      ["community", "product"],
    );
  } finally {
    // The store's pages as they were: gone if this test added them.
    const kept = new Map(
      storePagesBefore.map((row) => [row.slug, row.published]),
    );
    for (const slug of Object.values(storePageSlugs))
      if (kept.has(slug))
        await db
          .update(schema.pages)
          .set({ published: kept.get(slug) })
          .where(eq(schema.pages.slug, slug));
      else await db.delete(schema.pages).where(eq(schema.pages.slug, slug));
    if (orderIds.length)
      await db
        .delete(schema.storeOrders)
        .where(inArray(schema.storeOrders.id, orderIds));
    if (productIds.length)
      await db
        .delete(schema.storeProducts)
        .where(inArray(schema.storeProducts.id, productIds));
    if (courseIds.length)
      await db
        .delete(schema.courses)
        .where(inArray(schema.courses.id, courseIds));
    if (spaceIds.length)
      await db
        .delete(schema.communitySpaces)
        .where(inArray(schema.communitySpaces.id, spaceIds));
    if (emails.length) {
      await db
        .delete(schema.subscribers)
        .where(inArray(schema.subscribers.email, emails));
      await db
        .delete(schema.newsletterSuppressions)
        .where(inArray(schema.newsletterSuppressions.email, emails));
    }
    await db
      .delete(schema.reviewSettings)
      .where(eq(schema.reviewSettings.id, "reviews"));
    if (settingsBefore)
      await db.insert(schema.reviewSettings).values(settingsBefore);
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
