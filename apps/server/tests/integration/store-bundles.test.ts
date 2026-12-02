import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  type AccountOrder,
  type AdminOrder,
  type AdminProduct,
  type BundleCandidates,
  type BundleOwned,
  bundleSaving,
  bundleSeparately,
  type Cart,
  type CartChange,
  type CheckoutSession,
  type MediaAsset,
  type OrderChange,
  type ProductResponse,
  type PublicBundleItem,
} from "@repo/contracts";
import { and, createDatabase, eq, inArray, or, schema, sql } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAffiliates } from "../../src/modules/affiliates/service.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { combineHooks } from "../../src/modules/billing/hooks.js";
import { createBilling } from "../../src/modules/billing/service.js";
import type {
  BillingGateway,
  StoreCheckoutGateway,
  StoreSessionInput,
} from "../../src/modules/billing/stripe.js";
import {
  courseGrants,
  courseOrderGrants,
} from "../../src/modules/courses/service.js";
import { storeOrderHooks } from "../../src/modules/store/orders.js";
import { testIp } from "./client-ip.js";

const webhookSecret = "whsec_starter_bundles_test";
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
) {
  const event = JSON.parse(
    readFileSync(
      new URL(`../fixtures/stripe/${name}.json`, import.meta.url),
      "utf8",
    ),
  );
  event.id = id;
  event.created = Math.floor(Date.now() / 1000);
  Object.assign(event.data.object, object);
  return JSON.stringify(event);
}

// Bundles (PRD 93, part D1) against a database, with Stripe faked and its
// webhook fed signed fixtures: the editor's checks and admin-only writes,
// "if bought separately" worked out (and hidden when it isn't more), stock
// as the fewest any item allows, picks in the cart, granting only on the
// paid webhook (stock taken per item, courses, downloads), taking grants
// back on a partial refund (chosen), a full refund and a cancel without
// touching access from another source, affiliates, and the agents' tools.
test("store bundles: editor, stock, granting on payment and taking back", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const dir = await mkdtemp(join(tmpdir(), "store-bundles-"));
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    MEDIA_DIR: dir,
    STRIPE_SECRET_KEY: "sk_test_starter_bundles",
    STRIPE_WEBHOOK_SECRET: webhookSecret,
    STRIPE_PUBLISHABLE_KEY: "pk_test_starter_bundles",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);

  // Stripe, faked: the sessions checkout made and the refunds asked for.
  const sessions: StoreSessionInput[] = [];
  const refunds: number[] = [];
  const storeGateway: StoreCheckoutGateway = {
    async createSession(input) {
      sessions.push(input);
      const id = `cs_test_bundle_${suffix}_${sessions.length}`;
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
      refunds.push(input.amount);
      return {
        id: `re_bundle_${suffix}_${refunds.length}`,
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
  // The affiliate program's listeners run as in production: an invoice
  // and a course sold alone (PRD 99, part C1) earn a commission, a bundle
  // never does.
  const affiliates = createAffiliates(db, env, {});
  const billing = createBilling(db, env, {
    gateway,
    storeGateway,
    hooks: combineHooks(
      affiliates.hooks,
      storeOrderHooks({
        appOrigin: env.APP_ORIGIN,
        events: { async enqueue() {} },
        emailReady: false,
        db,
        logger: { info() {}, warn() {} },
        downloadSecret: env.BETTER_AUTH_SECRET,
        enrolCourses: courseOrderGrants({ events: { async enqueue() {} } }),
      }),
      affiliates.orderHooks,
    ),
  });
  const auth = createAuth(db, env);
  const app = createApp(db, auth, env, undefined, billing, affiliates);

  const users: string[] = [];
  const productIds: string[] = [];
  const assets: string[] = [];
  const courseIds = [`c1-${suffix}`, `c2-${suffix}`];
  const [c1, c2] = courseIds as [string, string];
  const groupId = `group-bundles-${suffix}`;
  const affiliateId = `aff-bundles-${suffix}`;
  const orgId = `org-bundles-${suffix}`;
  const started = new Date();
  const [settingsBefore] = await db.select().from(schema.storeSettings);
  const [toolBefore] = await db
    .select()
    .from(schema.agentToolSettings)
    .where(eq(schema.agentToolSettings.name, "create_bundle"));

  async function call(
    method: string,
    path: string,
    cookie?: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ) {
    return app.request(path, {
      method,
      headers: {
        ...(body instanceof Uint8Array
          ? {}
          : { "content-type": "application/json" }),
        origin: env.APP_ORIGIN,
        "x-forwarded-for": testIp(),
        ...(cookie ? { cookie } : {}),
        ...headers,
      },
      ...(body === undefined
        ? {}
        : {
            body:
              body instanceof Uint8Array
                ? (body as Uint8Array<ArrayBuffer>)
                : JSON.stringify(body),
          }),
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
  /** The cart cookie a response set, as a request's cookie. */
  function cartCookieOf(response: Response) {
    const match = (response.headers.get("set-cookie") ?? "").match(
      /store_cart=([^;]*)/,
    );
    return match?.[1] ? `store_cart=${match[1]}` : null;
  }
  async function stockOf(variantId: string) {
    const [row] = await db
      .select({ stock: schema.storeVariants.stock })
      .from(schema.storeVariants)
      .where(eq(schema.storeVariants.id, variantId));
    return row?.stock;
  }
  async function linesOf(orderId: string) {
    return db
      .select()
      .from(schema.storeOrderItems)
      .where(eq(schema.storeOrderItems.orderId, orderId))
      .orderBy(schema.storeOrderItems.position);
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
    return {
      cookie,
      id: result.user.id as string,
      email: result.user.email as string,
    };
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
      title: `${name} ${suffix}`,
      status: "active",
      media: [{ src: `/media/${name}.webp`, alt: name }],
      price: 2500,
      ...changes,
    });
    await db.insert(schema.storeVariants).values(
      variants.map((variant, position) => ({
        id: `${id}-v${position}`,
        productId: id,
        position,
        ...variant,
      })),
    );
    return id;
  }
  /** A product's public page, by id or address. */
  const pageOf = async (ref: string) =>
    (await ok<ProductResponse>(await call("GET", `/api/store/products/${ref}`)))
      .product;
  /** What the buyer's courses open, by grant. */
  const opens = async (user: { id: string; email: string }) =>
    courseGrants(db, { id: user.id, email: user.email, emailVerified: false });
  async function mcp(method: string, params: unknown, cookie?: string) {
    const response = await call(
      "POST",
      "/api/mcp",
      cookie,
      { jsonrpc: "2.0", id: 1, method, params },
      {
        accept: "application/json, text/event-stream",
        "mcp-protocol-version": "2025-11-25",
      },
    );
    assert.equal(response.status, 200, await response.clone().text());
    return (await response.json()) as {
      result?: {
        isError?: boolean;
        structuredContent?: Record<string, unknown>;
        tools?: { name: string; annotations?: { readOnlyHint?: boolean } }[];
      };
      error?: { code: number; message: string };
    };
  }
  /** Pays an order through Stripe's webhook, as the session completing. */
  async function pay(orderId: string, total: number, id: string) {
    const [order] = await db
      .select()
      .from(schema.storeOrders)
      .where(eq(schema.storeOrders.id, orderId));
    assert.ok(order?.stripeSessionId);
    await deliver(
      stripeEvent("checkout.session.completed.store", `evt_${id}_${suffix}`, {
        id: order.stripeSessionId,
        amount_subtotal: total - 450,
        amount_total: total,
        payment_intent: `pi_${id}_${suffix}`,
        customer_details: {
          email: `buyer-${suffix}@example.com`,
          name: "Ada Lovelace",
          phone: null,
          address: null,
          tax_exempt: "none",
          tax_ids: [],
        },
        metadata: { storeOrderId: orderId },
      }),
    );
  }

  try {
    await db.delete(schema.storeSettings);
    await db.insert(schema.storeSettings).values({
      id: "store",
      currency: "GBP",
      pricesIncludeTax: true,
      shippingZones: [
        {
          name: "UK",
          countries: ["GB"],
          rates: [{ name: "Standard", amount: 450, freeOver: 10000 }],
        },
      ],
    });
    const admin = await signup("bundles-admin", "admin");
    const viewer = await signup("bundles-viewer", "viewer");
    const buyer = await signup("bundles-buyer");

    // The ebook's file, in the media library.
    const pdfBytes = new TextEncoder().encode(
      "%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF",
    );
    const pdf = await ok<MediaAsset>(
      await call(
        "POST",
        `/api/admin/media?filename=${encodeURIComponent("Bundle guide.pdf")}`,
        admin.cookie,
        pdfBytes,
        {
          "content-type": "application/octet-stream",
          "content-length": String(pdfBytes.length),
        },
      ),
      201,
    );
    assets.push(pdf.id);

    // A tee in S (3 left) and M (1 left); a mug (5 left); an ebook.
    const tee = await product(
      "tee",
      { trackStock: true, options: [{ name: "Size", values: ["S", "M"] }] },
      [
        { options: ["S"], stock: 3 },
        { options: ["M"], stock: 1 },
      ],
    );
    const [teeS, teeM] = [`${tee}-v0`, `${tee}-v1`];
    const mug = await product("mug", { trackStock: true, price: 1200 }, [
      { stock: 5 },
    ]);
    const mugV = `${mug}-v0`;
    const ebook = await product("ebook", {
      kind: "digital",
      price: 900,
      download: pdf.src,
    });
    // Two courses: the buyer has the second already, from an admin.
    await db.insert(schema.courses).values([
      { id: c1, slug: c1, title: `Course one ${suffix}`, status: "published" },
      { id: c2, slug: c2, title: `Course two ${suffix}`, status: "published" },
    ]);
    await db.insert(schema.courseEnrolments).values({
      id: `enrol-${suffix}`,
      courseId: c2,
      userId: buyer.id,
      source: "admin",
    });
    // The buyer's organisation came through an affiliate's link.
    await db.insert(schema.affiliateGroups).values({
      id: groupId,
      slug: groupId,
      name: "Bundlers",
    });
    await db.insert(schema.affiliates).values({
      id: affiliateId,
      userId: admin.id,
      status: "approved",
      code: `bund${suffix}`,
      pitch: "",
      groupId,
      payoutMethod: "paypal",
      payoutDetails: "",
    });
    await db
      .insert(schema.organization)
      .values({ id: orgId, name: orgId, slug: orgId });
    await db.insert(schema.member).values({
      id: `member-${suffix}`,
      organizationId: orgId,
      userId: buyer.id,
      role: "owner",
    });
    await db.insert(schema.affiliateReferrals).values({
      organizationId: orgId,
      affiliateId,
      referredUserId: buyer.id,
      source: "cookie",
    });

    // --- The editor ---------------------------------------------------------
    const bundleOf = async (title: string, slug: string) => {
      const made = await ok<AdminProduct>(
        await call("POST", "/api/admin/store/products", admin.cookie, {
          title,
          slug,
        }),
        201,
      );
      productIds.push(made.id);
      return made;
    };
    const kit = await bundleOf(`Starter kit ${suffix}`, `kit-${suffix}`);
    const kitInput = {
      title: kit.title,
      slug: kit.slug,
      status: "active",
      kind: "bundle",
      media: [{ src: "/media/kit.webp", alt: "The kit" }],
      price: 3000,
      // Typed, but a bundle's "was" is worked out: it's dropped.
      compareAtPrice: 9900,
      variants: kit.variants.map((variant) => ({
        id: variant.id,
        options: [],
      })),
      bundleItems: [
        { productId: tee, quantity: 1 },
        { productId: mug, variantId: mugV, quantity: 2 },
        { productId: ebook },
        { courseId: c1 },
        { courseId: c2 },
      ],
    };
    const kitPath = `/api/admin/store/products/${kit.id}`;
    // Admins only: signed out, a viewer and a member are refused.
    assert.equal((await call("PUT", kitPath, undefined, kitInput)).status, 401);
    assert.equal(
      (await call("PUT", kitPath, viewer.cookie, kitInput)).status,
      403,
    );
    assert.equal(
      (await call("PUT", kitPath, buyer.cookie, kitInput)).status,
      403,
    );
    const saved = await ok<AdminProduct>(
      await call("PUT", kitPath, admin.cookie, kitInput),
    );
    assert.equal(saved.kind, "bundle");
    assert.equal(saved.compareAtPrice, null, "no typed compare-at");
    assert.equal(saved.bundle?.items.length, 5);
    assert.equal(saved.bundle?.separately, 2500 + 1200 * 2 + 900);
    assert.deepEqual(
      saved.bundle?.items.map((item) => [item.kind, item.choice]),
      [
        ["product", true],
        ["product", false],
        ["product", false],
        ["course", false],
        ["course", false],
      ],
    );
    const [savedAudit] = await db
      .select({ details: schema.auditLog.details })
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.actorId, admin.id),
          eq(schema.auditLog.action, "store.product_updated"),
          eq(schema.auditLog.targetId, kit.id),
        ),
      );
    assert.ok(savedAudit, "the save is audited");

    // A bundle can't hold a bundle, nor can a product in one become one.
    const pricey = await bundleOf(`Pricey ${suffix}`, `pricey-${suffix}`);
    const priceyPath = `/api/admin/store/products/${pricey.id}`;
    const priceyInput = {
      title: pricey.title,
      slug: pricey.slug,
      status: "active",
      kind: "bundle",
      media: [{ src: "/media/pricey.webp", alt: "Pricey" }],
      price: 2000,
      variants: pricey.variants.map((variant) => ({
        id: variant.id,
        options: [],
      })),
      bundleItems: [{ productId: ebook }],
    };
    const nested = await call("PUT", priceyPath, admin.cookie, {
      ...priceyInput,
      bundleItems: [{ productId: kit.id }],
    });
    assert.equal(nested.status, 400, await nested.clone().text());
    const [teeRow] = await db
      .select()
      .from(schema.storeProducts)
      .where(eq(schema.storeProducts.id, tee));
    assert.ok(teeRow);
    const teeToBundle = await call(
      "PUT",
      `/api/admin/store/products/${tee}`,
      admin.cookie,
      {
        title: teeRow.title,
        slug: teeRow.slug,
        kind: "bundle",
        bundleItems: [{ productId: mug }],
      },
    );
    assert.equal(teeToBundle.status, 400, await teeToBundle.clone().text());
    await ok(await call("PUT", priceyPath, admin.cookie, priceyInput));

    // A product or course a bundle holds can't be deleted.
    const mugGone = await call(
      "DELETE",
      `/api/admin/store/products/${mug}`,
      admin.cookie,
    );
    assert.equal(mugGone.status, 409, await mugGone.clone().text());
    assert.match(
      (await mugGone.json()).error.message,
      /take it out of the bundle/,
    );
    const courseGone = await call(
      "DELETE",
      `/api/admin/courses/${c1}`,
      admin.cookie,
    );
    assert.equal(courseGone.status, 409, await courseGone.clone().text());

    // The editor's search: products and courses, never a bundle.
    const searchPath = `/api/admin/store/bundle-items?q=${suffix}&exclude=${kit.id}`;
    assert.equal((await call("GET", searchPath)).status, 401);
    assert.equal((await call("GET", searchPath, buyer.cookie)).status, 403);
    const found = await ok<BundleCandidates>(
      await call("GET", searchPath, viewer.cookie),
    );
    assert.deepEqual(
      found.products.map((each) => each.id).sort(),
      [ebook, mug, tee].sort(),
    );
    assert.deepEqual(found.courses.map((each) => each.id).sort(), [c1, c2]);
    assert.equal(
      found.products.find((each) => each.id === tee)?.variants.length,
      2,
    );

    // --- Its page ------------------------------------------------------------
    const page = await pageOf(kit.slug);
    assert.equal(page.kind, "bundle");
    assert.equal(page.bundle?.needsAccount, true);
    assert.deepEqual(
      page.bundle?.items.map((item) => [item.kind, item.quantity]),
      [
        ["product", 1],
        ["product", 2],
        ["product", 1],
        ["course", 1],
        ["course", 1],
      ],
    );
    // The tee is picked by the buyer: both sizes are offered.
    assert.equal(page.bundle?.items[0]?.variants.length, 2);
    // Two bundles fit the shelf: the mug's 5 make two pairs.
    assert.equal(page.variants[0]?.inStock, true);
    assert.equal(page.variants[0]?.left, 2);
    const items = page.bundle?.items ?? [];
    assert.equal(bundleSaving(page.price, bundleSeparately(items)), 5800);
    // With the M picked it's the same: the sizes cost the same.
    assert.equal(bundleSeparately(items, { [items[0]?.id ?? ""]: teeM }), 5800);
    // "If bought separately" hides when it isn't more than the price.
    const priceyPage = await pageOf(pricey.slug);
    assert.equal(priceyPage.bundle?.needsAccount, false);
    assert.equal(
      bundleSaving(
        priceyPage.price,
        bundleSeparately(priceyPage.bundle?.items ?? []),
      ),
      null,
    );
    // The tee's page offers the kit; the ebook's both.
    const teePage = await pageOf(tee);
    assert.deepEqual(
      teePage.inBundles?.map((each) => each.slug),
      [kit.slug],
    );
    const ebookPage = await pageOf(ebook);
    assert.deepEqual(
      ebookPage.inBundles?.map((each) => each.slug).sort(),
      [kit.slug, pricey.slug].sort(),
    );
    // What isn't live is a placeholder: a draft product, an unpublished
    // course. Nothing of theirs shows.
    const shown = (item?: PublicBundleItem) => [
      item?.title,
      item?.image,
      item?.path,
      item?.price,
    ];
    assert.deepEqual(shown(items[2]), [
      `ebook ${suffix}`,
      "/media/ebook.webp",
      `/products/${ebook}`,
      900,
    ]);
    await db
      .update(schema.storeProducts)
      .set({ status: "draft" })
      .where(eq(schema.storeProducts.id, ebook));
    await db
      .update(schema.courses)
      .set({ status: "draft" })
      .where(eq(schema.courses.id, c2));
    const dimmed = (await pageOf(kit.slug)).bundle?.items ?? [];
    assert.deepEqual(
      [shown(dimmed[2]), shown(dimmed[4])],
      [
        ["A product no longer sold", null, null, null],
        ["A course no longer offered", null, null, null],
      ],
    );
    await db
      .update(schema.storeProducts)
      .set({ status: "active" })
      .where(eq(schema.storeProducts.id, ebook));
    await db
      .update(schema.courses)
      .set({ status: "published" })
      .where(eq(schema.courses.id, c2));
    // What the buyer has already: a note, signed in only.
    const ownedPath = `/api/store/products/${kit.slug}/owned`;
    assert.equal((await call("GET", ownedPath)).status, 401);
    const ownedBefore = await ok<BundleOwned>(
      await call("GET", ownedPath, buyer.cookie),
    );
    assert.deepEqual(
      ownedBefore.owned.map((each) => each.title),
      [`Course two ${suffix}`],
    );

    // --- The cart --------------------------------------------------------------
    const kitVariant = page.variants[0]?.id ?? "";
    const teeItem = items[0]?.id ?? "";
    // A guest's cart: the course needs an account, so checkout asks to sign in.
    const guestAdd = await call("POST", "/api/store/cart/items", undefined, {
      variantId: kitVariant,
      choices: { [teeItem]: teeS },
    });
    const guest = cartCookieOf(guestAdd) ?? "";
    assert.equal((await ok<CartChange>(guestAdd)).cart.lines[0]?.issue, null);
    const signInFirst = await call("POST", "/api/store/checkout", guest, {
      country: "GB",
    });
    assert.equal(signInFirst.status, 401);
    assert.match((await signInFirst.json()).error.message, /sign in/);

    // The buyer adds it without a pick: the tee needs its size.
    const added = await ok<CartChange>(
      await call("POST", "/api/store/cart/items", buyer.cookie, {
        variantId: kitVariant,
      }),
    );
    const line = added.cart.lines[0];
    assert.equal(line?.issue, "choose");
    assert.equal(line?.bundle?.needsAccount, true);
    assert.equal(line?.bundle?.items[0]?.choose?.variants.length, 2);
    assert.equal(
      (
        await call("POST", "/api/store/checkout", buyer.cookie, {
          country: "GB",
        })
      ).status,
      409,
      "a bundle without its picks can't check out",
    );
    // Two kits in M: only one M is left.
    const short = await ok<CartChange>(
      await call("PATCH", `/api/store/cart/items/${kitVariant}`, buyer.cookie, {
        quantity: 2,
        choices: { [teeItem]: teeM },
      }),
    );
    assert.equal(short.cart.lines[0]?.quantity, 1, "capped at what's left");
    assert.equal(short.cart.lines[0]?.bundle?.items[0]?.variantId, teeM);
    const cart = await ok<Cart>(
      await call("GET", "/api/store/cart", buyer.cookie),
    );
    assert.equal(cart.lines[0]?.issue, null);
    assert.equal(cart.subtotal, 3000);

    // --- Checkout and payment ------------------------------------------------
    const first = await ok<CheckoutSession>(
      await call("POST", "/api/store/checkout", buyer.cookie, {
        country: "GB",
      }),
    );
    // Stripe charges the bundle as one line.
    const asked = sessions.at(-1);
    assert.equal(asked?.lines.length, 1);
    assert.equal(asked?.lines[0]?.quantity, 1);
    // Nothing is granted before Stripe says it's paid.
    assert.ok(!(await opens(buyer)).includes(c1), "no course before paying");
    assert.equal(await stockOf(teeM), 1);
    assert.equal(await stockOf(mugV), 5);
    const pending = await linesOf(first.orderId);
    assert.equal(pending.length, 6, "the bundle's line and its five items");
    assert.ok(pending.every((each) => each.stockTaken === null));
    assert.equal(
      (
        await db
          .select()
          .from(schema.courseEnrolments)
          .where(
            and(
              eq(schema.courseEnrolments.userId, buyer.id),
              eq(schema.courseEnrolments.source, "bundle"),
            ),
          )
      ).length,
      0,
    );

    await pay(first.orderId, 3450, "first");
    // Paid: stock comes off each physical item, as many as it gives.
    assert.equal(await stockOf(teeM), 0);
    assert.equal(await stockOf(teeS), 3);
    assert.equal(await stockOf(mugV), 3);
    const paidLines = await linesOf(first.orderId);
    const grantLine = (kind: string, variantId?: string) => {
      const found = paidLines.find(
        (each) =>
          each.bundleLineId &&
          each.kind === kind &&
          (!variantId || each.variantId === variantId),
      );
      assert.ok(found, `${kind} ${variantId ?? ""}`);
      return found;
    };
    assert.equal(grantLine("physical", teeM).stockTaken, 1);
    assert.equal(grantLine("physical", mugV).stockTaken, 2);
    // The courses open: the first from the order, the second as before.
    const granted = await opens(buyer);
    assert.ok(granted.includes(c1) && granted.includes(c2));
    const enrolments = await db
      .select({
        courseId: schema.courseEnrolments.courseId,
        source: schema.courseEnrolments.source,
      })
      .from(schema.courseEnrolments)
      .where(eq(schema.courseEnrolments.userId, buyer.id))
      .orderBy(schema.courseEnrolments.courseId);
    assert.deepEqual(
      enrolments.map((each) => [each.courseId, each.source]),
      [
        [c1, "bundle"],
        [c2, "admin"],
      ],
      "an enrolment for the clock, never over the admin's",
    );
    // Account → Orders shows what it granted, with the download's link.
    const mine = await ok<AccountOrder>(
      await call("GET", `/api/account/orders/${first.orderId}`, buyer.cookie),
    );
    assert.equal(mine.items.length, 1, "the bundle is one item");
    assert.deepEqual(
      mine.items[0]?.includes?.map((each) => [each.kind, each.revoked]),
      [
        ["physical", false],
        ["physical", false],
        ["digital", false],
        ["course", false],
        ["course", false],
      ],
    );
    assert.equal(mine.downloads.length, 1);
    const link = new URL(mine.downloads[0]?.url ?? "").pathname;
    assert.equal((await call("GET", link)).status, 200);
    const ownedAfter = await ok<BundleOwned>(
      await call("GET", ownedPath, buyer.cookie),
    );
    assert.equal(ownedAfter.owned.length, 3, "two courses and the download");
    // No commission: a bundle earns none, even one holding courses.
    assert.equal(
      (
        await db
          .select()
          .from(schema.affiliateCommissions)
          .where(eq(schema.affiliateCommissions.affiliateId, affiliateId))
      ).length,
      0,
    );

    // --- A partial refund, taking back the download and the mugs ---------------
    const orderPath = `/api/admin/store/orders/${first.orderId}`;
    const order = await ok<AdminOrder>(
      await call("GET", orderPath, viewer.cookie),
    );
    const grants = order.items[0]?.grants ?? [];
    assert.equal(grants.length, 5);
    const ebookGrant = grants.find((each) => each.kind === "digital");
    const mugGrant = grants.find((each) => each.variantId === mugV);
    assert.ok(ebookGrant?.download && mugGrant);
    const refundPath = `${orderPath}/refund`;
    const partial = {
      amount: 500,
      key: `partial-${suffix}`,
      revoke: [ebookGrant.id, mugGrant.id],
    };
    assert.equal(
      (await call("POST", refundPath, undefined, partial)).status,
      401,
    );
    assert.equal(
      (await call("POST", refundPath, viewer.cookie, partial)).status,
      403,
    );
    // Only this order's grants: anything else is refused before Stripe.
    const wrong = await call("POST", refundPath, admin.cookie, {
      ...partial,
      revoke: [paidLines.find((each) => !each.bundleLineId)?.id],
    });
    assert.equal(wrong.status, 400);
    assert.equal(refunds.length, 0, "Stripe wasn't asked");
    const refunded = await ok<OrderChange>(
      await call("POST", refundPath, admin.cookie, partial),
    );
    assert.match(refunded.message, /Took back/);
    assert.deepEqual(refunds, [500]);
    // Stock stays, as for a plain line: a cancel puts it back.
    assert.equal(await stockOf(mugV), 3, "the mugs stay off the shelf");
    assert.equal(await stockOf(teeM), 0, "the tee stays sold");
    const linkGone = await call("GET", link);
    assert.equal(linkGone.status, 410);
    assert.match((await linkGone.json()).error.message, /taken back/);
    const after = refunded.order.items[0]?.grants ?? [];
    assert.deepEqual(
      after
        .filter((each) => each.revokedAt)
        .map((each) => each.id)
        .sort(),
      [ebookGrant.id, mugGrant.id].sort(),
    );
    assert.ok(refunded.order.timeline.some((each) => each.kind === "revoked"));
    const [refundAudit] = await db
      .select({ details: schema.auditLog.details })
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.action, "store.order_refund_requested"),
          eq(schema.auditLog.targetId, first.orderId),
        ),
      );
    assert.deepEqual(
      ((refundAudit?.details ?? {}) as { revoked?: string[] }).revoked?.sort(),
      [ebookGrant.id, mugGrant.id].sort(),
      "what was taken back is audited",
    );
    // Taking back again changes nothing: the same refund.
    const again = await ok<OrderChange>(
      await call("POST", refundPath, admin.cookie, partial),
    );
    assert.doesNotMatch(again.message, /Took back/);
    assert.equal(await stockOf(mugV), 3);
    assert.ok((await opens(buyer)).includes(c1), "the course stays open");
    const afterPartial = await ok<AccountOrder>(
      await call("GET", `/api/account/orders/${first.orderId}`, buyer.cookie),
    );
    assert.equal(afterPartial.downloads.length, 0, "the download stopped");
    assert.equal(
      afterPartial.items[0]?.includes?.filter((each) => each.revoked).length,
      2,
    );

    // --- A full refund takes back the rest, but not another source's access ---
    await deliver(
      stripeEvent("charge.refunded.store", `evt_full_${suffix}`, {
        payment_intent: `pi_first_${suffix}`,
        amount_refunded: 3450,
        refunded: true,
      }),
    );
    const access = await opens(buyer);
    assert.ok(!access.includes(c1), "the bundle's course closed");
    assert.ok(access.includes(c2), "the admin's enrolment still opens it");
    // Stock stays, as for the order's other lines.
    assert.equal(await stockOf(teeM), 0, "the tee stays off the shelf");
    assert.equal(await stockOf(mugV), 3);
    assert.ok(
      (await linesOf(first.orderId))
        .filter((each) => each.bundleLineId)
        .every((each) => each.revokedAt),
    );
    // A replay is a duplicate: nothing more changes.
    await deliver(
      stripeEvent("charge.refunded.store", `evt_full_${suffix}`, {
        payment_intent: `pi_first_${suffix}`,
        amount_refunded: 3450,
        refunded: true,
      }),
    );
    assert.equal(await stockOf(teeM), 0);

    // --- A cancel takes back everything, stock as paying took it ---------------
    await ok<CartChange>(
      await call("POST", "/api/store/cart/items", buyer.cookie, {
        variantId: kitVariant,
        choices: { [teeItem]: teeS },
      }),
    );
    const second = await ok<CheckoutSession>(
      await call("POST", "/api/store/checkout", buyer.cookie, {
        country: "GB",
      }),
    );
    await pay(second.orderId, 3450, "second");
    assert.equal(await stockOf(teeS), 2);
    assert.equal(await stockOf(mugV), 1);
    assert.ok((await opens(buyer)).includes(c1));
    // The mugs taken back with a refund first: their stock waits for the
    // cancel.
    const secondOrder = await ok<AdminOrder>(
      await call(
        "GET",
        `/api/admin/store/orders/${second.orderId}`,
        viewer.cookie,
      ),
    );
    const secondMug = secondOrder.items[0]?.grants?.find(
      (each) => each.variantId === mugV,
    );
    assert.ok(secondMug);
    await ok<OrderChange>(
      await call(
        "POST",
        `/api/admin/store/orders/${second.orderId}/refund`,
        admin.cookie,
        { amount: 500, key: `second-${suffix}`, revoke: [secondMug.id] },
      ),
    );
    assert.equal(await stockOf(mugV), 1);
    const cancelPath = `/api/admin/store/orders/${second.orderId}/cancel`;
    assert.equal((await call("POST", cancelPath, undefined, {})).status, 401);
    assert.equal(
      (await call("POST", cancelPath, viewer.cookie, {})).status,
      403,
    );
    const cancelled = await ok<OrderChange>(
      await call("POST", cancelPath, admin.cookie, {}),
    );
    assert.ok(cancelled.order.timeline.some((each) => each.kind === "revoked"));
    assert.equal(await stockOf(teeS), 3);
    assert.equal(await stockOf(mugV), 3, "the mugs taken back went back too");
    const closed = await opens(buyer);
    assert.ok(!closed.includes(c1) && closed.includes(c2));

    // --- A failed payment puts the bundle back with its picks ------------------
    // The tee twice: an S, fixed, then one the buyer picks (an M). Back in
    // the cart, the pick is the M, not the fixed S.
    await db
      .update(schema.storeVariants)
      .set({ stock: 1 })
      .where(eq(schema.storeVariants.id, teeM));
    const pair = await bundleOf(`Pair ${suffix}`, `pair-${suffix}`);
    const pairSaved = await ok<AdminProduct>(
      await call("PUT", `/api/admin/store/products/${pair.id}`, admin.cookie, {
        title: pair.title,
        slug: pair.slug,
        status: "active",
        kind: "bundle",
        media: [{ src: "/media/pair.webp", alt: "Pair" }],
        price: 4000,
        variants: pair.variants.map((variant) => ({
          id: variant.id,
          options: [],
        })),
        bundleItems: [{ productId: tee, variantId: teeS }, { productId: tee }],
      }),
    );
    const pickItem = pairSaved.bundle?.items[1]?.id ?? "";
    await ok<CartChange>(
      await call("POST", "/api/store/cart/items", buyer.cookie, {
        variantId: pair.variants[0]?.id,
        choices: { [pickItem]: teeM },
      }),
    );
    const third = await ok<CheckoutSession>(
      await call("POST", "/api/store/checkout", buyer.cookie, {
        country: "GB",
      }),
    );
    const [thirdRow] = await db
      .select({ session: schema.storeOrders.stripeSessionId })
      .from(schema.storeOrders)
      .where(eq(schema.storeOrders.id, third.orderId));
    const debit = {
      id: thirdRow?.session,
      metadata: { storeOrderId: third.orderId },
    };
    await deliver(
      stripeEvent("checkout.session.completed.store", `evt_debit_${suffix}`, {
        ...debit,
        payment_status: "unpaid",
      }),
    );
    const cartNow = async () =>
      ok<Cart>(await call("GET", "/api/store/cart", buyer.cookie));
    assert.equal((await cartNow()).lines.length, 0, "it left the cart");
    const failed = JSON.parse(
      stripeEvent(
        "checkout.session.completed.store",
        `evt_debit_failed_${suffix}`,
        debit,
      ),
    );
    failed.type = "checkout.session.async_payment_failed";
    await deliver(JSON.stringify(failed));
    assert.deepEqual(
      (await cartNow()).lines[0]?.bundle?.items.map((item) => item.variantId),
      [teeS, teeM],
    );

    // --- The agents' tools: a draft bundle, and results that only read --------
    const tools = (await mcp("tools/list", {}, admin.cookie)).result?.tools;
    const results = tools?.find((each) => each.name === "bundle_results");
    assert.equal(results?.annotations?.readOnlyHint, true);
    assert.ok(
      !tools?.some((each) => each.name === "create_bundle"),
      "a writing tool is off until an admin turns it on",
    );
    await ok(
      await call(
        "PATCH",
        "/api/admin/agent-tools/create_bundle",
        admin.cookie,
        {
          enabled: true,
        },
      ),
    );
    const drafted = await mcp(
      "tools/call",
      {
        name: "create_bundle",
        arguments: {
          title: `Agent kit ${suffix}`,
          price: 1500,
          items: [{ productId: mug, quantity: 1 }, { courseId: c1 }],
        },
      },
      admin.cookie,
    );
    assert.equal(drafted.result?.isError, false, JSON.stringify(drafted));
    const draft = drafted.result?.structuredContent as {
      id: string;
      status: string;
      separately: number;
    };
    productIds.push(draft.id);
    assert.equal(draft.status, "draft");
    assert.equal(draft.separately, 1200);
    // It can't publish, nor hold a bundle.
    const publish = await mcp(
      "tools/call",
      {
        name: "create_bundle",
        arguments: {
          title: `Live kit ${suffix}`,
          status: "active",
          items: [{ productId: mug }],
        },
      },
      admin.cookie,
    );
    assert.ok(publish.error || publish.result?.isError, "no status to set");
    const inner = await mcp(
      "tools/call",
      {
        name: "create_bundle",
        arguments: {
          title: `Nested ${suffix}`,
          items: [{ productId: kit.id }],
        },
      },
      admin.cookie,
    );
    assert.equal(inner.result?.isError, true);
    const sold = await mcp(
      "tools/call",
      { name: "bundle_results", arguments: { bundle: kit.slug } },
      admin.cookie,
    );
    assert.equal(sold.result?.isError, false, JSON.stringify(sold));
    const report = sold.result?.structuredContent as {
      bundles: {
        id: string;
        orders: number;
        units: number;
        takenBack: number;
        separately: number;
      }[];
    };
    assert.deepEqual(
      report.bundles.map((each) => [
        each.id,
        each.orders,
        each.units,
        each.takenBack,
        each.separately,
      ]),
      [[kit.id, 2, 2, 2, 5800]],
    );
    // A member can't use either.
    const refused = await mcp(
      "tools/call",
      { name: "bundle_results", arguments: {} },
      buyer.cookie,
    );
    assert.equal(refused.result?.isError, true);
  } finally {
    await db
      .delete(schema.agentToolSettings)
      .where(eq(schema.agentToolSettings.name, "create_bundle"));
    if (toolBefore)
      await db.insert(schema.agentToolSettings).values(toolBefore);
    await db
      .delete(schema.agentToolCalls)
      .where(
        and(
          inArray(schema.agentToolCalls.tool, [
            "create_bundle",
            "bundle_results",
          ]),
          sql`${schema.agentToolCalls.createdAt} >= ${started}`,
        ),
      );
    const items = await db
      .select({ orderId: schema.storeOrderItems.orderId })
      .from(schema.storeOrderItems)
      .where(
        or(
          inArray(schema.storeOrderItems.productId, productIds),
          inArray(schema.storeOrderItems.courseId, courseIds),
        ),
      );
    const orderIds = [...new Set(items.map((item) => item.orderId))];
    if (orderIds.length) {
      await db
        .delete(schema.appEvents)
        .where(
          inArray(
            sql`${schema.appEvents.payload} -> 'order' ->> 'id'`,
            orderIds,
          ),
        );
      await db
        .delete(schema.storeOrders)
        .where(inArray(schema.storeOrders.id, orderIds));
    }
    await db
      .delete(schema.storePaymentRefunds)
      .where(
        sql`${schema.storePaymentRefunds.paymentIntentId} like ${`%_${suffix}`}`,
      );
    const variantIds = (
      await db
        .select({ id: schema.storeVariants.id })
        .from(schema.storeVariants)
        .where(inArray(schema.storeVariants.productId, productIds))
    ).map((row) => row.id);
    if (variantIds.length)
      await db
        .delete(schema.storeCartItems)
        .where(inArray(schema.storeCartItems.variantId, variantIds));
    await db
      .delete(schema.storeBundleItems)
      .where(inArray(schema.storeBundleItems.bundleId, productIds));
    await db
      .delete(schema.storeProducts)
      .where(inArray(schema.storeProducts.id, productIds));
    await db
      .delete(schema.courses)
      .where(inArray(schema.courses.id, courseIds));
    await db
      .delete(schema.affiliateReferrals)
      .where(eq(schema.affiliateReferrals.organizationId, orgId));
    await db
      .delete(schema.affiliates)
      .where(eq(schema.affiliates.id, affiliateId));
    await db
      .delete(schema.affiliateGroups)
      .where(eq(schema.affiliateGroups.id, groupId));
    await db
      .delete(schema.organization)
      .where(eq(schema.organization.id, orgId));
    if (assets.length)
      await db
        .delete(schema.mediaAssets)
        .where(inArray(schema.mediaAssets.id, assets));
    await db.delete(schema.storeSettings);
    if (settingsBefore)
      await db.insert(schema.storeSettings).values(settingsBefore);
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
    await rm(dir, { recursive: true, force: true });
  }
});
