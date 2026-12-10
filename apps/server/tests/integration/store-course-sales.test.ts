import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  type AccountOrder,
  type AdminCommissionList,
  type AdminCourseSale,
  type AdminOrder,
  type AdminProduct,
  type AffiliateFlag,
  type CartChange,
  type CheckoutSession,
  type CoursePagePreview,
  type CourseProgress,
  coursePageSlugs,
  coursePath,
  type OrderChange,
  type PublicCourseSale,
  type SiteCourse,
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
} from "../../src/modules/billing/stripe.js";
import {
  courseGrants,
  courseOrderGrants,
} from "../../src/modules/courses/service.js";
import { storeOrderHooks } from "../../src/modules/store/orders.js";
import { testIp } from "./client-ip.js";

const webhookSecret = "whsec_starter_course_sales_test";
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
  if (type) event.type = type;
  event.created = Math.floor(Date.now() / 1000);
  Object.assign(event.data.object, object);
  return JSON.stringify(event);
}

// A course sold alone in the store (PRD 99, part C1), against a database,
// with Stripe faked and its webhook fed signed fixtures: putting it on sale
// from its course (admins only, audited, one price on one product), a
// bundle refusing its product, a signed-out checkout asking for an
// account, the paid webhook opening it (once, however often Stripe sends
// it), a partial refund keeping it unless the admin picks it, a full
// refund closing it while a plan or a bundle still opens it, and an
// affiliate's commission on it, through billing's listeners: by the
// buyer's sign-up or the checkout's referral cookie (when the sign-up's
// affiliate can't earn), on the course's share of the order only, never on
// a bundle or the affiliate's own purchase, and taken back with the
// refund. The money review's cases too: a refund of the course alone
// takes all of its commission and one of the rest none, the fraud flags
// and their Reverse, checkout refusing a course the buyer has or has
// twice, a £0 price, a refund racing the payment, a refund before it, a
// bank payment, a lost chargeback, discount and tax, and a course
// unpublished before checkout.
test("store course sales: on sale, paid, refunded, and its commission", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    STRIPE_SECRET_KEY: "sk_test_starter_course_sales",
    STRIPE_WEBHOOK_SECRET: webhookSecret,
    STRIPE_PUBLISHABLE_KEY: "pk_test_starter_course_sales",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);

  // Stripe, faked: the sessions checkout made and the refunds asked for.
  let sessionCount = 0;
  const refunds: number[] = [];
  const storeGateway: StoreCheckoutGateway = {
    async createSession() {
      sessionCount += 1;
      const id = `cs_test_course_${suffix}_${sessionCount}`;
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
        id: `re_course_${suffix}_${refunds.length}`,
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
  // The listeners as the server combines them: the order writer, then the
  // affiliate program's course sale listeners reading what it wrote. The
  // writer can be held after it has read the refunds, for the race below.
  let hold: { reached: () => void; until: Promise<void> } | null = null;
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
        async onPaid() {
          const held = hold;
          hold = null;
          if (!held) return;
          held.reached();
          await held.until;
        },
      }),
      affiliates.orderHooks,
    ),
  });
  const auth = createAuth(db, env);
  const app = createApp(db, auth, env, undefined, billing, affiliates);

  const users: string[] = [];
  const orgs: string[] = [];
  const productIds: string[] = [];
  const courseId = `course-sold-${suffix}`;
  const draftId = `course-draft-${suffix}`;
  const courseIds = [courseId, draftId];
  const groupId = `group-courses-${suffix}`;
  const affiliateId = `aff-courses-${suffix}`;
  const code = `crs${suffix}`;
  // A second affiliate, whose link a checkout comes through, and a third
  // whose sign-ups can't earn.
  const secondId = `aff-courses-2-${suffix}`;
  const secondCode = `crs2${suffix}`;
  const thirdId = `aff-courses-3-${suffix}`;
  const affiliateIds = [affiliateId, secondId, thirdId];
  // The Course page, when this test installs it.
  const systemPages: string[] = [];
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
        "x-forwarded-for": testIp(),
        ...(cookie ? { cookie } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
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
  function cartCookieOf(response: Response) {
    const match = (response.headers.get("set-cookie") ?? "").match(
      /store_cart=([^;]*)/,
    );
    return match?.[1] ? `store_cart=${match[1]}` : null;
  }
  async function signup(
    name: string,
    role?: "admin" | "viewer",
    email = `${name}-${suffix}@example.com`,
  ) {
    const response = await auth.api.signUpEmail({
      body: {
        email,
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
  type Person = Awaited<ReturnType<typeof signup>>;
  /** The courses a person's own grants open (orders, enrolments). */
  const opens = async (person: Person) =>
    courseGrants(db, {
      id: person.id,
      email: person.email,
      emailVerified: false,
    });
  /** What the course's page says about the person. */
  const progressOf = async (person: Person) =>
    ok<CourseProgress>(
      await call("GET", `/api/courses/${courseId}/progress`, person.cookie),
    );
  type CheckoutOptions = { referral?: string; country?: string };
  /** Puts variants in the person's cart and asks for checkout. */
  async function startCheckout(
    person: Person,
    lines: string[],
    { referral, country }: CheckoutOptions = {},
  ) {
    const cookie = referral
      ? `${person.cookie}; affiliate_ref=${referral}`
      : person.cookie;
    for (const variantId of lines)
      await ok<CartChange>(
        await call("POST", "/api/store/cart/items", cookie, {
          variantId,
          quantity: 1,
        }),
      );
    return call(
      "POST",
      "/api/store/checkout",
      cookie,
      country ? { country } : {},
    );
  }
  /** Checks out the variants; the order's id. */
  async function checkout(
    person: Person,
    lines: string[],
    options: CheckoutOptions = {},
  ) {
    const session = await ok<CheckoutSession>(
      await startCheckout(person, lines, options),
    );
    return session.orderId;
  }
  /** Checkout refusing the variants, with its words. */
  async function refused(person: Person, lines: string[], status = 409) {
    const response = await startCheckout(person, lines);
    assert.equal(response.status, status, await response.clone().text());
    const message: string = (await response.json()).error.message;
    // What it refused stays in the cart: emptied for what comes next.
    await db
      .delete(schema.storeCartItems)
      .where(
        inArray(
          schema.storeCartItems.cartId,
          db
            .select({ id: schema.storeCarts.id })
            .from(schema.storeCarts)
            .where(eq(schema.storeCarts.userId, person.id)),
        ),
      );
    return message;
  }
  /** The webhook saying an order's checkout was paid. */
  async function paidEvent(
    orderId: string,
    eventId: string,
    paymentIntent: string,
    amounts: { subtotal: number; total: number } = {
      subtotal: 4900,
      total: 4900,
    },
    // Another type (a bank payment clearing), or more of the session.
    {
      type,
      session,
    }: { type?: string; session?: Record<string, unknown> } = {},
  ) {
    const [order] = await db
      .select()
      .from(schema.storeOrders)
      .where(eq(schema.storeOrders.id, orderId));
    assert.ok(order?.stripeSessionId);
    const shipped = amounts.total > amounts.subtotal;
    return stripeEvent(
      "checkout.session.completed.store",
      `evt_${eventId}_${suffix}`,
      {
        id: order.stripeSessionId,
        amount_subtotal: amounts.subtotal,
        amount_total: amounts.total,
        payment_intent: paymentIntent,
        metadata: { storeOrderId: orderId },
        ...(shipped
          ? {}
          : {
              shipping_cost: null,
              collected_information: null,
              total_details: {
                amount_discount: 0,
                amount_shipping: 0,
                amount_tax: 0,
              },
            }),
        ...session,
      },
      type,
    );
  }
  const refundEvent = (
    eventId: string,
    paymentIntent: string,
    refunded: number,
    total = 4900,
  ) =>
    stripeEvent("charge.refunded.store", `evt_${eventId}_${suffix}`, {
      payment_intent: paymentIntent,
      amount: total,
      amount_captured: total,
      amount_refunded: refunded,
      refunded: refunded >= total,
    });
  const commissionFor = async (invoiceId: string) =>
    db
      .select()
      .from(schema.affiliateCommissions)
      .where(eq(schema.affiliateCommissions.invoiceId, invoiceId));
  const pi = (name: string) => `pi_course_${name}_${suffix}`;
  const orderOf = async (orderId: string) =>
    (
      await db
        .select()
        .from(schema.storeOrders)
        .where(eq(schema.storeOrders.id, orderId))
    )[0];
  /** The flags raised on a course sale, once the checks have run. */
  async function flagsOn(orderId: string) {
    await affiliates.idle();
    return db
      .select()
      .from(schema.affiliateFlags)
      .where(eq(schema.affiliateFlags.storeOrderId, orderId));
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
          rates: [{ name: "Standard", amount: 450, freeOver: 100000 }],
        },
      ],
    });
    const admin = await signup("courses-admin", "admin");
    const viewer = await signup("courses-viewer", "viewer");
    // Came through the affiliate's link when they signed up.
    const buyer = await signup("courses-buyer");
    // On Pro, which opens the course anyway.
    const pro = await signup("courses-pro");
    // Signed up on their own; their checkout came through the link.
    const visitor = await signup("courses-visitor");
    // The affiliate, buying through their own link.
    const partner = await signup("courses-partner");

    // A course on the site that Pro opens, and one still a draft.
    await db.insert(schema.courses).values([
      {
        id: courseId,
        slug: courseId,
        title: `Sold course ${suffix}`,
        summary: "A course to sell alone.",
        status: "published",
        cover: { src: "/media/course.webp", alt: "The course" },
        access: { free: false, email: false, plans: ["pro"], feature: null },
      },
      {
        id: draftId,
        slug: draftId,
        title: `Draft course ${suffix}`,
        status: "draft",
        cover: { src: "/media/draft.webp", alt: "The draft" },
      },
    ]);
    const org = `org-courses-${suffix}`;
    orgs.push(org);
    await db
      .insert(schema.organization)
      .values({ id: org, name: org, slug: org });
    await db.insert(schema.member).values({
      id: `member-courses-${suffix}`,
      organizationId: org,
      userId: pro.id,
      role: "owner",
    });
    await db.insert(schema.subscriptions).values({
      id: `sub_courses_${suffix}`,
      organizationId: org,
      stripeCustomerId: `cus_courses_${suffix}`,
      plan: "pro",
      status: "active",
      stripeEventAt: new Date(),
    });
    // The affiliate, at 20%, with the buyer signed up through them.
    await db.insert(schema.affiliateGroups).values({
      id: groupId,
      slug: groupId,
      name: "Course sellers",
    });
    await db.insert(schema.affiliates).values({
      id: affiliateId,
      userId: partner.id,
      status: "approved",
      code,
      pitch: "",
      groupId,
      payoutMethod: "paypal",
      payoutDetails: "",
    });
    await db.insert(schema.affiliateRateChanges).values({
      id: `rate-courses-${suffix}`,
      affiliateId,
      rate: { commissionPercent: 20, commissionMonths: null },
      changedAt: new Date(Date.now() - 60_000),
    });
    await db.insert(schema.affiliateSignups).values({
      userId: buyer.id,
      affiliateId,
      tag: "launch",
    });
    // The second at 10%; the third at 20% for a month of a sign-up.
    const second = await signup("courses-second");
    const third = await signup("courses-third");
    await db.insert(schema.affiliates).values([
      {
        id: secondId,
        userId: second.id,
        status: "approved",
        code: secondCode,
        pitch: "",
        groupId,
        payoutMethod: "paypal",
        payoutDetails: "",
      },
      {
        id: thirdId,
        userId: third.id,
        status: "approved",
        code: `crs3${suffix}`,
        pitch: "",
        groupId,
        payoutMethod: "paypal",
        payoutDetails: "",
      },
    ]);
    await db.insert(schema.affiliateRateChanges).values([
      {
        id: `rate-courses-2-${suffix}`,
        affiliateId: secondId,
        rate: { commissionPercent: 10, commissionMonths: null },
        changedAt: new Date(Date.now() - 365 * 86_400_000),
      },
      {
        id: `rate-courses-3-${suffix}`,
        affiliateId: thirdId,
        rate: { commissionPercent: 20, commissionMonths: 1 },
        changedAt: new Date(Date.now() - 365 * 86_400_000),
      },
    ]);

    // --- Putting it on sale, from the course -------------------------------
    const salePath = `/api/admin/store/courses/${courseId}/sale`;
    assert.equal((await call("GET", salePath)).status, 401);
    assert.equal((await call("GET", salePath, buyer.cookie)).status, 403);
    const before = await ok<AdminCourseSale>(
      await call("GET", salePath, viewer.cookie),
    );
    assert.deepEqual(before, {
      sale: null,
      currency: "GBP",
      coursePublished: true,
    });
    const onSale = { onSale: true, price: 4900 };
    assert.equal((await call("PUT", salePath, undefined, onSale)).status, 401);
    for (const who of [viewer, buyer])
      assert.equal(
        (await call("PUT", salePath, who.cookie, onSale)).status,
        403,
      );
    const draftSale = await call(
      "PUT",
      `/api/admin/store/courses/${draftId}/sale`,
      admin.cookie,
      onSale,
    );
    assert.equal(draftSale.status, 400);
    assert.match((await draftSale.json()).error.message, /Publish the course/);
    assert.equal(
      (
        await call(
          "PUT",
          `/api/admin/store/courses/missing-${suffix}/sale`,
          admin.cookie,
          onSale,
        )
      ).status,
      404,
    );
    const put = await ok<AdminCourseSale>(
      await call("PUT", salePath, admin.cookie, onSale),
    );
    assert.equal(put.sale?.onSale, true);
    assert.equal(put.sale?.price, 4900);
    const productId = put.sale?.productId ?? "";
    productIds.push(productId);
    // Saving again updates the same product.
    const again = await ok<AdminCourseSale>(
      await call("PUT", salePath, admin.cookie, onSale),
    );
    assert.equal(again.sale?.productId, productId);
    const [made] = await db
      .select()
      .from(schema.storeProducts)
      .where(eq(schema.storeProducts.courseId, courseId));
    assert.equal(made?.id, productId);
    assert.equal(made?.kind, "course");
    assert.equal(made?.status, "active");
    assert.equal(made?.slug, courseId);
    assert.deepEqual(made?.media, [
      { src: "/media/course.webp", alt: "The course" },
    ]);
    const [audit] = await db
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.action, "store.course_sale_updated"),
          eq(schema.auditLog.targetId, courseId),
        ),
      )
      .limit(1);
    assert.equal(audit?.actorId, admin.id);
    assert.deepEqual(audit?.details, { onSale: true, price: 4900, productId });

    // The course's page sells it; the draft's doesn't.
    const publicSale = async (id = courseId) =>
      (
        await ok<{ sale: PublicCourseSale | null }>(
          await call("GET", `/api/store/courses/${id}/sale`),
        )
      ).sale;
    const sale = await publicSale();
    assert.equal(sale?.productId, productId);
    assert.equal(sale?.price, 4900);
    assert.equal(sale?.currency, "GBP");
    assert.equal(await publicSale(draftId), null);
    const variantId = sale?.variantId ?? "";

    // Its page carries the sale for the price fields the server fills in
    // (PRD 156, part C1), and so does the editor's preview of the Course
    // page; the draft's has none.
    const had = new Set(
      (
        await db
          .select({ slug: schema.pages.slug })
          .from(schema.pages)
          .where(inArray(schema.pages.slug, Object.values(coursePageSlugs)))
      ).map((row) => row.slug),
    );
    await ok(await call("POST", "/api/admin/course-pages", admin.cookie));
    for (const slug of Object.values(coursePageSlugs))
      if (!had.has(slug)) systemPages.push(slug);
    const coursePage = await ok<{ course: SiteCourse }>(
      await call("GET", `/api/pages?path=${coursePath(courseId)}`),
    );
    assert.equal(coursePage.course.sale?.price, 4900);
    assert.equal(coursePage.course.sale?.currency, "GBP");
    const designed = await ok<CoursePagePreview>(
      await call(
        "GET",
        `/api/admin/course-pages/preview?course=${courseId}`,
        admin.cookie,
      ),
    );
    assert.equal(designed.shown?.sale?.price, 4900);
    const designedDraft = await ok<CoursePagePreview>(
      await call(
        "GET",
        `/api/admin/course-pages/preview?course=${draftId}`,
        admin.cookie,
      ),
    );
    assert.equal(designedDraft.shown?.preview, true);
    assert.equal(designedDraft.shown?.sale, null);
    // Made free on its Access tab while its product is still on sale: its
    // page and the preview carry no sale, so no price field or Buy uses it.
    const sellsAt = {
      free: false,
      email: false,
      plans: ["pro"],
      feature: null,
    };
    const accessOf = (free: boolean) =>
      db
        .update(schema.courses)
        .set({ access: { ...sellsAt, free, plans: free ? [] : sellsAt.plans } })
        .where(eq(schema.courses.id, courseId));
    await accessOf(true);
    try {
      const freePage = await ok<{ course: SiteCourse }>(
        await call("GET", `/api/pages?path=${coursePath(courseId)}`),
      );
      assert.equal(freePage.course.course?.access.free, true);
      assert.equal(freePage.course.sale, null);
      const designedFree = await ok<CoursePagePreview>(
        await call(
          "GET",
          `/api/admin/course-pages/preview?course=${courseId}`,
          admin.cookie,
        ),
      );
      assert.equal(designedFree.shown?.course?.access.free, true);
      assert.equal(designedFree.shown?.sale, null);
    } finally {
      await accessOf(false);
    }

    // Admin → Store shows the course, and edits the one price there is.
    const productPath = `/api/admin/store/products/${productId}`;
    const product = await ok<AdminProduct>(
      await call("GET", productPath, viewer.cookie),
    );
    assert.deepEqual(product.course, {
      id: courseId,
      title: `Sold course ${suffix}`,
      slug: courseId,
      published: true,
    });
    const { id: _id, createdAt, updatedAt, publishedAt, ...fields } = product;
    await ok<AdminProduct>(
      await call("PUT", productPath, admin.cookie, {
        ...fields,
        price: 5900,
        baseUpdatedAt: updatedAt,
      }),
    );
    assert.equal((await publicSale())?.price, 5900);
    assert.equal(
      (await ok<AdminCourseSale>(await call("GET", salePath, viewer.cookie)))
        .sale?.price,
      5900,
    );
    // £0 isn't a price for a course, from the course or Admin → Store:
    // Free with an account gives it away, with no checkout.
    for (const sold of [true, false]) {
      const free = await call("PUT", salePath, admin.cookie, {
        onSale: sold,
        price: 0,
      });
      assert.equal(free.status, 400);
      assert.match((await free.json()).error.message, /Free with an account/);
    }
    const priced = await ok<AdminProduct>(
      await call("GET", productPath, viewer.cookie),
    );
    const freeProduct = await call("PUT", productPath, admin.cookie, {
      ...fields,
      price: 0,
      baseUpdatedAt: priced.updatedAt,
    });
    assert.equal(freeProduct.status, 400);
    assert.match(
      (await freeProduct.json()).error.message,
      /Free with an account/,
    );
    assert.equal((await publicSale())?.price, 5900);
    // It can't be turned into another kind, nor another product into one.
    const own = await ok<AdminProduct>(
      await call("POST", "/api/admin/store/products", admin.cookie, {
        title: `Mug ${suffix}`,
        slug: `mug-${suffix}`,
      }),
      201,
    );
    productIds.push(own.id);
    const notACourse = await call(
      "PUT",
      `/api/admin/store/products/${own.id}`,
      admin.cookie,
      {
        title: own.title,
        slug: own.slug,
        status: "draft",
        kind: "course",
        media: [],
        price: 1200,
        variants: own.variants.map((each) => ({ id: each.id, options: [] })),
      },
    );
    assert.equal(notACourse.status, 400);
    assert.match((await notACourse.json()).error.message, /Admin → Courses/);
    await ok<AdminCourseSale>(
      await call("PUT", salePath, admin.cookie, onSale),
    );
    assert.equal((await publicSale())?.price, 4900);

    // A bundle holds the course itself, never its product.
    const kit = await ok<AdminProduct>(
      await call("POST", "/api/admin/store/products", admin.cookie, {
        title: `Course kit ${suffix}`,
        slug: `course-kit-${suffix}`,
      }),
      201,
    );
    productIds.push(kit.id);
    const kitInput = (bundleItems: unknown[]) => ({
      title: kit.title,
      slug: kit.slug,
      status: "active",
      kind: "bundle",
      media: [{ src: "/media/kit.webp", alt: "The kit" }],
      price: 3000,
      variants: kit.variants.map((each) => ({ id: each.id, options: [] })),
      bundleItems,
    });
    const kitPath = `/api/admin/store/products/${kit.id}`;
    const holdsProduct = await call(
      "PUT",
      kitPath,
      admin.cookie,
      kitInput([{ productId }]),
    );
    assert.equal(holdsProduct.status, 400);
    assert.match(
      (await holdsProduct.json()).error.message,
      /add the course itself/,
    );
    const kitSaved = await ok<AdminProduct>(
      await call("PUT", kitPath, admin.cookie, kitInput([{ courseId }])),
    );
    // Bought separately, the course costs its price alone.
    assert.equal(kitSaved.bundle?.separately, 4900);
    const kitVariant = kitSaved.variants[0]?.id ?? "";
    // The course's product page offers the bundle that holds it.
    const page = await ok<{ product: { inBundles?: { slug: string }[] } }>(
      await call("GET", `/api/store/products/${courseId}`),
    );
    assert.deepEqual(
      page.product.inBundles?.map((each) => each.slug),
      [kit.slug],
    );

    // --- Signed out: checkout asks for an account ----------------------------
    const guestAdd = await call("POST", "/api/store/cart/items", undefined, {
      variantId,
      quantity: 1,
    });
    assert.equal(guestAdd.status, 200, await guestAdd.clone().text());
    const guest = cartCookieOf(guestAdd) ?? "";
    const signInFirst = await call("POST", "/api/store/checkout", guest, {});
    assert.equal(signInFirst.status, 401);
    assert.match((await signInFirst.json()).error.message, /sign in/);

    // --- Paid: the course opens, once, and earns a commission ---------------
    assert.equal((await progressOf(buyer)).state, "plan");
    const first = await checkout(buyer, [variantId]);
    assert.ok(!(await opens(buyer)).includes(courseId), "not before paying");
    const firstPaid = await paidEvent(first, "first", pi("first"));
    await deliver(firstPaid);
    assert.ok((await opens(buyer)).includes(courseId));
    const opened = await progressOf(buyer);
    assert.equal(opened.state, "open");
    assert.equal(opened.enrolled, true);
    const enrolments = () =>
      db
        .select({
          source: schema.courseEnrolments.source,
          userId: schema.courseEnrolments.userId,
        })
        .from(schema.courseEnrolments)
        .where(eq(schema.courseEnrolments.courseId, courseId));
    assert.deepEqual(await enrolments(), [
      { source: "purchase", userId: buyer.id },
    ]);
    // Account → Orders links to it.
    const mine = await ok<AccountOrder>(
      await call("GET", `/api/account/orders/${first}`, buyer.cookie),
    );
    assert.equal(mine.items[0]?.href, coursePath(courseId));
    assert.equal(mine.items[0]?.revoked, false);
    // The buyer signed up through the affiliate: 20% of what they paid.
    const [earned, ...moreEarned] = await commissionFor(pi("first"));
    assert.equal(moreEarned.length, 0);
    assert.equal(earned?.affiliateId, affiliateId);
    assert.equal(earned?.storeOrderId, first);
    assert.equal(earned?.organizationId, null);
    assert.equal(earned?.tag, "launch");
    assert.equal(earned?.amountPaid, 4900);
    assert.equal(earned?.earned, 980);
    assert.equal(earned?.amount, 980);
    assert.equal(earned?.status, "pending");
    const [referred] = await db
      .select()
      .from(schema.affiliateReferredPayments)
      .where(eq(schema.affiliateReferredPayments.invoiceId, pi("first")));
    assert.equal(referred?.amountPaid, 4900);
    // It's checked as a referral is: the buyer's email shares the
    // affiliate's company domain (example.com), so the sale is flagged.
    const [firstFlag, ...moreFlags] = await flagsOn(first);
    assert.equal(moreFlags.length, 0);
    assert.equal(firstFlag?.kind, "email_match");
    assert.equal(firstFlag?.affiliateId, affiliateId);
    assert.equal(firstFlag?.subject, first);
    assert.equal(firstFlag?.organizationId, null);
    assert.match(firstFlag?.reason ?? "", /shares the affiliate's domain/);
    // Admin → Affiliates → Commissions names the order.
    const listed = await ok<AdminCommissionList>(
      await call(
        "GET",
        `/api/admin/affiliates/commissions?affiliateId=${affiliateId}`,
        admin.cookie,
      ),
    );
    const [row] = await db
      .select({ number: schema.storeOrders.number })
      .from(schema.storeOrders)
      .where(eq(schema.storeOrders.id, first));
    assert.deepEqual(listed.commissions[0]?.order, {
      id: first,
      number: row?.number,
    });
    assert.equal(listed.commissions[0]?.organization, null);

    // Stripe sending it again, or another event for the same payment,
    // changes nothing.
    assert.equal((await deliver(firstPaid)).duplicate, true);
    await deliver(await paidEvent(first, "first_again", pi("first")));
    assert.equal((await enrolments()).length, 1);
    assert.equal((await commissionFor(pi("first"))).length, 1);

    // --- A partial refund keeps it, unless the admin picks it ----------------
    const orderPath = `/api/admin/store/orders/${first}`;
    await ok<OrderChange>(
      await call("POST", `${orderPath}/refund`, admin.cookie, {
        amount: 1000,
        key: `part-${suffix}`,
        revoke: [],
      }),
    );
    await deliver(refundEvent("part", pi("first"), 1000));
    assert.ok((await opens(buyer)).includes(courseId), "a partial keeps it");
    // The commission gives back the refund's share.
    const [partly] = await commissionFor(pi("first"));
    assert.equal(partly?.refunded, 1000);
    assert.equal(partly?.amount, 780);

    // --- A full refund closes it, and reverses the commission ----------------
    const fullRefund = refundEvent("full", pi("first"), 4900);
    await deliver(fullRefund);
    assert.ok(!(await opens(buyer)).includes(courseId), "a full closes it");
    assert.equal((await progressOf(buyer)).state, "plan");
    const closed = await ok<AccountOrder>(
      await call("GET", `/api/account/orders/${first}`, buyer.cookie),
    );
    assert.equal(closed.items[0]?.revoked, true);
    assert.equal(closed.items[0]?.href, null);
    const [reversed] = await commissionFor(pi("first"));
    assert.equal(reversed?.amount, 0);
    assert.equal(reversed?.status, "reversed");
    assert.equal((await deliver(fullRefund)).duplicate, true);
    // The enrolment stays, as a record: the order's line opened it.
    assert.equal((await enrolments()).length, 1);

    // --- Bought again, checkout won't sell it a third time -------------------
    const twice = await checkout(buyer, [variantId]);
    await deliver(await paidEvent(twice, "twice", pi("twice")));
    assert.equal((await commissionFor(pi("twice")))[0]?.amount, 980);
    assert.match(
      await refused(buyer, [variantId]),
      new RegExp(`You have Sold course ${suffix} already`),
    );

    // --- A bundle opens it too, and earns no commission ----------------------
    // A bundle sells as a whole, so having one of its courses doesn't stop it.
    const bundled = await checkout(buyer, [kitVariant]);
    await deliver(
      await paidEvent(bundled, "bundle", pi("bundle"), {
        subtotal: 3000,
        total: 3000,
      }),
    );
    assert.ok((await opens(buyer)).includes(courseId));
    assert.equal((await commissionFor(pi("bundle"))).length, 0);
    // The order of it alone refunded: the bundle still opens it, so it
    // still can't be bought alone.
    await deliver(refundEvent("twice_full", pi("twice"), 4900));
    assert.ok((await opens(buyer)).includes(courseId), "the bundle opens it");
    assert.equal((await commissionFor(pi("twice")))[0]?.status, "reversed");
    assert.match(await refused(buyer, [variantId]), /already/);
    // On its own and in a bundle in one cart: one of them is refused.
    const doubler = await signup("courses-doubler");
    assert.match(
      await refused(doubler, [variantId, kitVariant]),
      /in your cart twice, on its own and in a bundle/,
    );

    // --- A plan opens it whatever happens to the order -----------------------
    // A plan can end, so it doesn't count as having the course: it sells.
    assert.equal((await progressOf(pro)).state, "open");
    const proOrder = await checkout(pro, [variantId]);
    await deliver(await paidEvent(proOrder, "pro", pi("pro")));
    assert.ok((await opens(pro)).includes(courseId));
    // Nobody referred them: no commission.
    assert.equal((await commissionFor(pi("pro"))).length, 0);
    await deliver(refundEvent("pro_full", pi("pro"), 4900));
    assert.ok(!(await opens(pro)).includes(courseId));
    assert.equal((await progressOf(pro)).state, "open", "Pro still opens it");

    // --- The referral cookie, on the course's share of a mixed order ---------
    const mug = `mug-course-${suffix}`;
    productIds.push(mug);
    await db.insert(schema.storeProducts).values({
      id: mug,
      slug: mug,
      title: `Course mug ${suffix}`,
      status: "active",
      media: [{ src: "/media/mug.webp", alt: "A mug" }],
      price: 1200,
    });
    await db
      .insert(schema.storeVariants)
      .values({ id: `${mug}-v0`, productId: mug, position: 0 });
    const mixed = await checkout(visitor, [variantId, `${mug}-v0`], {
      referral: `${code}.spring`,
      country: "GB",
    });
    const [mixedOrder] = await db
      .select({ referral: schema.storeOrders.referral })
      .from(schema.storeOrders)
      .where(eq(schema.storeOrders.id, mixed));
    assert.deepEqual(mixedOrder?.referral, { code, tag: "spring" });
    await deliver(
      await paidEvent(mixed, "mixed", pi("mixed"), {
        subtotal: 6100,
        total: 6550,
      }),
    );
    const [cookieEarned] = await commissionFor(pi("mixed"));
    assert.equal(cookieEarned?.tag, "spring");
    assert.equal(cookieEarned?.amountPaid, 4900, "not the mug or shipping");
    assert.equal(cookieEarned?.amount, 980);
    // A partial refund that picks the course closes it.
    const mixedAdmin = await ok<AdminOrder>(
      await call("GET", `/api/admin/store/orders/${mixed}`, viewer.cookie),
    );
    const courseLine = mixedAdmin.items.find((each) => each.kind === "course");
    const grant = courseLine?.grants?.[0];
    assert.ok(grant && grant.courseId === courseId);
    assert.ok((await opens(visitor)).includes(courseId));
    const picked = await ok<OrderChange>(
      await call(
        "POST",
        `/api/admin/store/orders/${mixed}/refund`,
        admin.cookie,
        {
          amount: 4900,
          key: `picked-${suffix}`,
          revoke: [grant.id],
        },
      ),
    );
    assert.match(picked.message, /Took back/);
    assert.ok(!(await opens(visitor)).includes(courseId), "picked: closed");
    // Stripe's refund of it takes back all of the course's commission,
    // though the mug and the shipping were paid for and kept.
    await deliver(refundEvent("picked", pi("mixed"), 4900, 6550));
    const [pickedBack] = await commissionFor(pi("mixed"));
    assert.equal(pickedBack?.refunded, 4900);
    assert.equal(pickedBack?.amount, 0);
    assert.equal(pickedBack?.status, "reversed");
    // Refunding the mug alone leaves the course, and its commission, be.
    const mugOnly = await checkout(visitor, [variantId, `${mug}-v0`], {
      referral: code,
      country: "GB",
    });
    await deliver(
      await paidEvent(mugOnly, "mug_only", pi("mug_only"), {
        subtotal: 6100,
        total: 6550,
      }),
    );
    await ok<OrderChange>(
      await call(
        "POST",
        `/api/admin/store/orders/${mugOnly}/refund`,
        admin.cookie,
        { amount: 1200, key: `mug-${suffix}`, revoke: [] },
      ),
    );
    await deliver(refundEvent("mug_refund", pi("mug_only"), 1200, 6550));
    assert.equal((await orderOf(mugOnly))?.amountRefunded, 1200);
    assert.ok((await opens(visitor)).includes(courseId), "the mug's refund");
    const [mugBack] = await commissionFor(pi("mug_only"));
    assert.equal(mugBack?.refunded, 0);
    assert.equal(mugBack?.amount, 980);
    assert.equal(mugBack?.status, "pending");

    // --- The affiliate's own purchase earns nothing --------------------------
    const self = await checkout(partner, [variantId], { referral: code });
    await deliver(await paidEvent(self, "self", pi("self")));
    assert.ok((await opens(partner)).includes(courseId));
    assert.equal((await commissionFor(pi("self"))).length, 0);

    // --- Its fraud flag, and Reverse -----------------------------------------
    // The affiliate's own mailbox with a +suffix, through their link: it
    // earns, and is flagged on its order.
    const twin = await signup(
      "courses-twin",
      undefined,
      `courses-partner-${suffix}+twin@example.com`,
    );
    const twinned = await checkout(twin, [variantId], { referral: code });
    await deliver(await paidEvent(twinned, "twin", pi("twin")));
    assert.equal((await commissionFor(pi("twin")))[0]?.amount, 980);
    const [twinFlag] = await flagsOn(twinned);
    assert.ok(twinFlag);
    assert.equal(twinFlag.kind, "email_match");
    assert.equal(twinFlag.subject, twinned);
    assert.match(twinFlag.reason, /own mailbox/);
    // Admin → Affiliates lists it with its order, and Reverse takes its
    // commission back.
    const { flags } = await ok<{ flags: AffiliateFlag[] }>(
      await call(
        "GET",
        `/api/admin/affiliates/flags?affiliateId=${affiliateId}`,
        viewer.cookie,
      ),
    );
    const listedFlag = flags.find((each) => each.id === twinFlag.id);
    assert.deepEqual(listedFlag?.order, {
      id: twinned,
      number: (await orderOf(twinned))?.number,
    });
    assert.equal(listedFlag?.organizationId, null);
    const flagPath = `/api/admin/affiliates/flags/${twinFlag.id}`;
    const reverse = { action: "reverse" };
    assert.equal(
      (await call("POST", flagPath, viewer.cookie, reverse)).status,
      403,
    );
    const reversedFlag = await ok<AffiliateFlag>(
      await call("POST", flagPath, admin.cookie, reverse),
    );
    assert.equal(reversedFlag.status, "reversed");
    const [twinBack] = await commissionFor(pi("twin"));
    assert.equal(twinBack?.amount, 0);
    assert.equal(twinBack?.status, "reversed");
    // Their later purchases through the affiliate earn nothing, though
    // they still count as its referred revenue.
    await deliver(refundEvent("twin_full", pi("twin"), 4900));
    const twinAgain = await checkout(twin, [variantId], { referral: code });
    await deliver(await paidEvent(twinAgain, "twin_again", pi("twin_again")));
    assert.ok((await opens(twin)).includes(courseId));
    assert.equal((await commissionFor(pi("twin_again"))).length, 0);
    const [twinReferred] = await db
      .select()
      .from(schema.affiliateReferredPayments)
      .where(eq(schema.affiliateReferredPayments.invoiceId, pi("twin_again")));
    assert.equal(twinReferred?.affiliateId, affiliateId);

    // --- A sign-up whose affiliate can't earn falls back to the link -------
    // Signed up through the affiliate, whose referral of their organisation
    // an admin reversed: the sign-up earns nothing, so the second
    // affiliate's link, which the checkout came through, earns instead.
    const voided = await signup("courses-voided");
    await db
      .insert(schema.affiliateSignups)
      .values({ userId: voided.id, affiliateId, tag: null });
    const voidedOrg = `org-voided-${suffix}`;
    orgs.push(voidedOrg);
    await db
      .insert(schema.organization)
      .values({ id: voidedOrg, name: voidedOrg, slug: voidedOrg });
    await db.insert(schema.affiliateReferrals).values({
      organizationId: voidedOrg,
      affiliateId,
      referredUserId: voided.id,
      source: "signup",
      voidedAt: new Date(),
    });
    const voidedSale = await checkout(voided, [variantId], {
      referral: secondCode,
    });
    await deliver(await paidEvent(voidedSale, "voided", pi("voided")));
    const [fallback, ...moreFallback] = await commissionFor(pi("voided"));
    assert.equal(moreFallback.length, 0);
    assert.equal(fallback?.affiliateId, secondId);
    assert.equal(fallback?.amount, 490);
    // Signed up through the third, three months ago, whose rate earns for a
    // month of it: the second's link earns. So it does while the third is
    // suspended, inside its month.
    const lapsed = await signup("courses-lapsed");
    await db.insert(schema.affiliateSignups).values({
      userId: lapsed.id,
      affiliateId: thirdId,
      tag: null,
      createdAt: new Date(Date.now() - 90 * 86_400_000),
    });
    const lapsedSale = await checkout(lapsed, [variantId], {
      referral: secondCode,
    });
    await deliver(await paidEvent(lapsedSale, "lapsed", pi("lapsed")));
    assert.equal((await commissionFor(pi("lapsed")))[0]?.affiliateId, secondId);
    await deliver(refundEvent("lapsed_full", pi("lapsed"), 4900));
    await db
      .update(schema.affiliateSignups)
      .set({ createdAt: new Date() })
      .where(eq(schema.affiliateSignups.userId, lapsed.id));
    await db
      .update(schema.affiliates)
      .set({ status: "suspended" })
      .where(eq(schema.affiliates.id, thirdId));
    const suspendedSale = await checkout(lapsed, [variantId], {
      referral: secondCode,
    });
    await deliver(await paidEvent(suspendedSale, "suspended", pi("suspended")));
    assert.equal(
      (await commissionFor(pi("suspended")))[0]?.affiliateId,
      secondId,
    );

    // --- A refund racing the payment is never lost -------------------------
    // The paid event is held after it has read the refunds; the refund that
    // arrives meanwhile waits for it (a lock on the payment intent), and
    // then closes the course.
    const racer = await signup("courses-racer");
    const raced = await checkout(racer, [variantId]);
    let release = () => {};
    const until = new Promise<void>((resolve) => {
      release = resolve;
    });
    const reached = new Promise<void>((resolve) => {
      hold = { reached: resolve, until };
    });
    const paying = deliver(await paidEvent(raced, "raced", pi("raced")));
    await reached;
    const refunding = deliver(refundEvent("raced_full", pi("raced"), 4900));
    const waits = async () => {
      for (let tries = 0; tries < 100; tries++) {
        const { rows } = await db.execute<{ waiting: number }>(
          sql`select count(*)::int as waiting from pg_locks where locktype = 'advisory' and classid = 93 and not granted and database = (select oid from pg_database where datname = current_database())`,
        );
        if (Number(rows[0]?.waiting) > 0) return "the refund waited";
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      return "the refund neither waited nor finished";
    };
    const winner = await Promise.race([
      refunding.then(() => "the refund went first"),
      waits(),
    ]);
    release();
    await Promise.all([paying, refunding]);
    assert.equal((await orderOf(raced))?.status, "refunded");
    assert.ok(!(await opens(racer)).includes(courseId), "the refund closed it");
    assert.equal(winner, "the refund waited");

    // --- Refunded before Stripe said it was paid -----------------------------
    const early = await signup("courses-early");
    const earlySale = await checkout(early, [variantId], { referral: code });
    await deliver(refundEvent("early_full", pi("early"), 4900));
    await deliver(await paidEvent(earlySale, "early", pi("early")));
    assert.equal((await orderOf(earlySale))?.status, "refunded");
    assert.ok(!(await opens(early)).includes(courseId), "it never opened");
    const [earlyBack] = await commissionFor(pi("early"));
    assert.equal(earlyBack?.amount, 0);
    assert.equal(earlyBack?.status, "reversed");

    // --- A bank payment that clears later ------------------------------------
    const bank = await signup("courses-bank");
    const bankSale = await checkout(bank, [variantId], { referral: code });
    await deliver(
      await paidEvent(bankSale, "bank", pi("bank"), undefined, {
        session: { payment_status: "unpaid" },
      }),
    );
    assert.equal((await orderOf(bankSale))?.status, "processing");
    assert.ok(!(await opens(bank)).includes(courseId), "not until it clears");
    assert.equal((await commissionFor(pi("bank"))).length, 0);
    await deliver(
      await paidEvent(bankSale, "bank_cleared", pi("bank"), undefined, {
        type: "checkout.session.async_payment_succeeded",
      }),
    );
    assert.equal((await orderOf(bankSale))?.status, "paid");
    assert.ok((await opens(bank)).includes(courseId));
    assert.equal((await commissionFor(pi("bank")))[0]?.amount, 980);

    // --- A lost chargeback ---------------------------------------------------
    const disputer = await signup("courses-disputer");
    const disputedSale = await checkout(disputer, [variantId], {
      referral: code,
    });
    await deliver(await paidEvent(disputedSale, "disputed", pi("disputed")));
    assert.equal((await commissionFor(pi("disputed")))[0]?.amount, 980);
    await deliver(
      stripeEvent("charge.dispute.closed", `evt_lost_${suffix}`, {
        id: `dp_course_${suffix}`,
        charge: `ch_course_${suffix}`,
        payment_intent: pi("disputed"),
        amount: 4900,
        currency: "gbp",
        status: "lost",
      }),
    );
    assert.equal((await orderOf(disputedSale))?.status, "refunded");
    assert.ok(!(await opens(disputer)).includes(courseId), "it closed");
    const [lost] = await commissionFor(pi("disputed"));
    assert.equal(lost?.disputed, 4900);
    assert.equal(lost?.refunded, 0);
    assert.equal(lost?.amount, 0);
    assert.equal(lost?.status, "reversed");

    // --- A discount, and tax on the course and the shipping ------------------
    const taxed = await signup("courses-taxed");
    const taxedSale = await checkout(taxed, [variantId, `${mug}-v0`], {
      referral: code,
      country: "GB",
    });
    await deliver(
      await paidEvent(
        taxedSale,
        "taxed",
        pi("taxed"),
        { subtotal: 6100, total: 5940 },
        {
          session: {
            shipping_cost: {
              amount_subtotal: 450,
              amount_tax: 75,
              amount_total: 450,
              shipping_rate: "shr_store",
            },
            total_details: {
              amount_discount: 610,
              amount_shipping: 450,
              amount_tax: 990,
            },
          },
        },
      ),
    );
    // The course's share (4900 of 6100) of what was paid less shipping
    // (5490), and of the tax less shipping's (915): 20% of 4410 less 735.
    const [taxedEarned] = await commissionFor(pi("taxed"));
    assert.equal(taxedEarned?.amountPaid, 4410);
    assert.equal(taxedEarned?.tax, 735);
    assert.equal(taxedEarned?.base, 3675);
    assert.equal(taxedEarned?.amount, 735);

    // --- Unpublished between the cart and checkout ---------------------------
    const late = await signup("courses-late");
    await ok<CartChange>(
      await call("POST", "/api/store/cart/items", late.cookie, {
        variantId,
        quantity: 1,
      }),
    );
    await db
      .update(schema.courses)
      .set({ status: "draft" })
      .where(eq(schema.courses.id, courseId));
    assert.match(await refused(late, []), /Something in your cart changed/);
    await db
      .update(schema.courses)
      .set({ status: "published" })
      .where(eq(schema.courses.id, courseId));

    // --- Taking it off sale --------------------------------------------------
    const off = await ok<AdminCourseSale>(
      await call("PUT", salePath, admin.cookie, { onSale: false, price: 4900 }),
    );
    assert.equal(off.sale?.status, "draft");
    assert.equal(off.sale?.onSale, false);
    assert.equal(await publicSale(), null);
    // What was bought stays open.
    assert.ok((await opens(partner)).includes(courseId));
  } finally {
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
    await db
      .delete(schema.affiliateCommissions)
      .where(inArray(schema.affiliateCommissions.affiliateId, affiliateIds));
    await db
      .delete(schema.affiliateReferredPayments)
      .where(
        inArray(schema.affiliateReferredPayments.affiliateId, affiliateIds),
      );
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
    if (systemPages.length)
      await db
        .delete(schema.pages)
        .where(inArray(schema.pages.slug, systemPages));
    await db
      .delete(schema.affiliates)
      .where(inArray(schema.affiliates.id, affiliateIds));
    await db
      .delete(schema.affiliateGroups)
      .where(eq(schema.affiliateGroups.id, groupId));
    await db
      .delete(schema.subscriptions)
      .where(inArray(schema.subscriptions.organizationId, orgs));
    await db
      .delete(schema.organization)
      .where(inArray(schema.organization.id, orgs));
    await db.delete(schema.storeSettings);
    if (settingsBefore)
      await db.insert(schema.storeSettings).values(settingsBefore);
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
