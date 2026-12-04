import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import type {
  NewsletterImportCheck,
  NewsletterImportDone,
  NewsletterImportList,
} from "@repo/contracts";
import { createDatabase, eq, inArray, like, schema } from "@repo/db";
import { createEmailVerificationToken } from "better-auth/api";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAudience } from "../../src/modules/audience/service.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import type { PlanChanged } from "../../src/modules/billing/hooks.js";
import { createBilling } from "../../src/modules/billing/service.js";
import type {
  BillingGateway,
  StripeCustomerSubscriptions,
} from "../../src/modules/billing/stripe.js";
import { viewersByEmail } from "../../src/modules/newsletter/recipients.js";
import { testIp } from "./client-ip.js";

const stripeSecret = "whsec_starter_newsletter_paid_moves_test";
function signStripe(payload: string) {
  const timestamp = Math.floor(Date.now() / 1000);
  const digest = createHmac("sha256", stripeSecret)
    .update(`${timestamp}.${payload}`)
    .digest("hex");
  return `t=${timestamp},v1=${digest}`;
}

/*
 * Paid subscribers' subscriptions moving with an import (PRD 100, part C3),
 * against a database, a fake Stripe gateway and Stripe's signed fixtures
 * (nothing reaches Stripe). The dry run reads the creator's Stripe for each
 * paying member's customer and says, row by row, whose subscription moves
 * and why the rest can't (another address, a price on no plan, nothing
 * live, not paying, no customer in the file), writing nothing. The import
 * records each that moves; a verified person with a workspace is linked at
 * once by asking Stripe to name it in the subscription's metadata, checkout
 * waits meanwhile so nobody pays twice, and the subscription is written
 * only by the webhook that follows, which gives them the plan with no
 * welcome. Someone who signs up later is linked when their address is verified;
 * a refusal is asked again by the sweep once due; a second import adds
 * nothing.
 */
test("newsletter import: paid subscribers' Stripe subscriptions move with them", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    STRIPE_SECRET_KEY: "sk_test_starter_newsletter_paid_moves",
    STRIPE_WEBHOOK_SECRET: stripeSecret,
    // Pro's own price, then the newsletter's old price on the platform.
    STRIPE_PRICE_PRO: "price_pro_test,price_substack_pro",
    STRIPE_PRICE_TEAM: "price_team_test",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const analytics = { capture() {}, identify() {}, async shutdown() {} };
  const logger = { info() {}, warn() {} };
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
  const address = (name: string) => `${name}-${suffix}@example.com`;
  const customer = (name: string) => `cus_${name}${suffix}`;
  const subscription = (name: string) => `sub_moved_${name}${suffix}`;

  // The creator's Stripe account, as the gateway reads it.
  const live = new Map<string, StripeCustomerSubscriptions>();
  const paying = (
    name: string,
    priceId: string,
    status = "active",
    email = address(name),
  ) =>
    live.set(customer(name), {
      email,
      subscriptions: [
        {
          id: subscription(name),
          status,
          items: [{ priceId, amount: 500, currency: "gbp", interval: "month" }],
        },
      ],
    });
  paying("ana", "price_substack_pro");
  paying("bea", "price_substack_pro");
  paying("cy", "price_substack_pro");
  paying("bo", "price_substack_pro", "active", "someone-else@example.com");
  paying("di", "price_substack_founding");
  paying("gus", "price_substack_pro", "canceled");
  const lookups: string[][] = [];
  const asked: Parameters<
    NonNullable<BillingGateway["claimSubscription"]>
  >[0][] = [];
  const refuse = new Set<string>([subscription("cy")]);
  const unused = async () => {
    throw new Error("Stripe isn't called in tests");
  };
  const gateway: BillingGateway = {
    createCustomer: unused,
    createCheckout: unused,
    createPortal: unused,
    async listInvoices() {
      return [];
    },
    async findInvoiceForPayment() {
      return null;
    },
    async invoicePromotionCodes() {
      return [];
    },
    async liveSubscriptions(ids) {
      lookups.push([...ids]);
      return new Map([...live].filter(([id]) => ids.includes(id)));
    },
    async claimSubscription(input) {
      if (refuse.has(input.subscriptionId))
        throw new Error("Stripe is having a moment");
      asked.push(input);
    },
  };
  const changes: PlanChanged[] = [];
  const billing = createBilling(db, env, {
    analytics,
    gateway,
    hooks: {
      planChanged: [
        async (event) => {
          changes.push(event);
        },
      ],
    },
  });
  const audience = createAudience(db, env, { logger: logger as never });
  const auth = createAuth(db, env, analytics, logger, [], {
    claims: billing.claims,
  });
  const app = createApp(
    db,
    auth,
    env,
    undefined,
    billing,
    undefined,
    undefined,
    undefined,
    audience,
  );
  const users: string[] = [];
  const orgs: string[] = [];
  const stripeEvents: string[] = [];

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
  async function signup(name: string, verified = true) {
    const response = await auth.api.signUpEmail({
      body: {
        email: address(name),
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
    if (verified)
      await db
        .update(schema.user)
        .set({ emailVerified: true })
        .where(eq(schema.user.id, result.user.id));
    return { cookie, id: result.user.id as string, email: address(name) };
  }
  async function workspace(name: string, cookie: string) {
    const org = await ok<{ id: string }>(
      await call("POST", "/api/auth/organization/create", cookie, {
        name,
        slug: `${name.toLowerCase()}-${suffix}`,
      }),
    );
    orgs.push(org.id);
    return org.id;
  }
  const claimsOfRun = () =>
    db
      .select()
      .from(schema.subscriptionClaims)
      .where(like(schema.subscriptionClaims.email, `%-${suffix}@example.com`));
  const claimOf = async (name: string) =>
    (await claimsOfRun()).find((row) => row.id === subscription(name));
  /** Whether Stripe was asked to name a workspace on this subscription. */
  const askedFor = (name: string) =>
    asked.filter((one) => one.subscriptionId === subscription(name));
  async function until(test: () => Promise<boolean> | boolean) {
    for (let wait = 0; wait < 60; wait += 1) {
      if (await test()) return;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    assert.fail("It didn't happen in time");
  }

  // Ghost's members export: a paid tier with a Stripe customer, a comped
  // member with none, and a free member.
  const header =
    "id,email,name,note,subscribed_to_emails,complimentary_plan,stripe_customer_id,created_at,deleted_at,labels,tiers";
  const member = (name: string, tier: string, id = customer(name), comp = "") =>
    `m-${name},${address(name)},${name},,true,${comp},${id},2024-05-24T10:11:12.000Z,,,${tier}`;
  const members = [
    header,
    member("ana", "Supporter"), // line 2: moves, linked at once
    member("bea", "Supporter"), // 3: moves, no account yet
    member("cy", "Supporter"), // 4: moves, Stripe refuses once
    member("bo", "Supporter"), // 5: another address on the customer
    member("di", "Supporter"), // 6: a price on no plan
    member("ed", "Supporter"), // 7: nothing in Stripe
    member("fy", "", "", "true"), // 8: comped, no customer
    member("gus", "Supporter"), // 9: canceled
    member("hal", "", ""), // 10: free
  ].join("\n");
  const input = (consent: boolean) => ({
    platform: "ghost",
    kind: "subscribers",
    consent,
    files: [{ name: "members.csv", text: members }],
  });

  try {
    const admin = await signup("moves-admin");
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, admin.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, admin.id));
    // Ana and Cy are here already, each with a workspace.
    const ana = await signup("ana");
    const anaOrg = await workspace("Ana", ana.cookie);
    const cy = await signup("cy");
    const cyOrg = await workspace("Cy", cy.cookie);

    // --- The dry run: Stripe read, each paying member's fate said ----------
    const check = await ok<NewsletterImportCheck>(
      await call(
        "POST",
        "/api/admin/newsletter/imports/check",
        admin.cookie,
        input(false),
      ),
    );
    assert.equal(check.counts.subscribers, 9);
    assert.equal(check.counts.paid, 8);
    assert.equal(check.counts.subscriptions, 3);
    assert.equal(check.counts.unmatched, 5);
    assert.deepEqual(lookups.at(-1)?.sort(), [
      customer("ana"),
      customer("bea"),
      customer("bo"),
      customer("cy"),
      customer("di"),
      customer("ed"),
      customer("gus"),
    ]);
    const anaRow = check.sample.find((row) => row.line === 2);
    assert.match(
      anaRow?.detail ?? "",
      /pays £5\.00 a month on Pro: moves when they sign in with this address/,
    );
    const problem = (line: number) =>
      check.problems.find((one) => one.line === line)?.message ?? "";
    assert.match(problem(5), /has another address in Stripe/);
    assert.match(
      problem(6),
      /pays on price_substack_founding, which is on no plan: add it to the plan's STRIPE_PRICE_ setting/,
    );
    assert.match(problem(7), /Stripe has no live subscription/);
    assert.match(problem(9), /isn't paying \(canceled\)/);
    assert.ok(check.problems.every((one) => !one.skipped));
    assert.deepEqual(check.notes, [
      "1 paying subscriber has no Stripe customer in the file, so their subscription can't move: they join with the free copy. Comped and gifted subscribers never had one.",
    ]);
    // Nothing written, nothing asked of Stripe but a read.
    assert.deepEqual(await claimsOfRun(), []);
    assert.deepEqual(asked, []);

    // --- The import: claims kept, Ana linked at once -----------------------
    const done = await ok<NewsletterImportDone>(
      await call(
        "POST",
        "/api/admin/newsletter/imports",
        admin.cookie,
        input(true),
      ),
    );
    assert.equal(done.counts.subscriptions, 3);
    assert.equal(done.counts.unmatched, 5);
    const recorded = await claimsOfRun();
    assert.deepEqual(recorded.map((row) => row.id).sort(), [
      subscription("ana"),
      subscription("bea"),
      subscription("cy"),
    ]);
    assert.ok(
      recorded.every(
        (row) =>
          row.source === "newsletter-import:ghost" &&
          row.sourceId === done.id &&
          row.plan === "pro" &&
          row.createdBy === admin.id,
      ),
    );
    assert.deepEqual(askedFor("ana"), [
      {
        subscriptionId: subscription("ana"),
        metadata: {
          organizationId: anaOrg,
          userId: ana.id,
          movedFrom: "newsletter-import:ghost",
        },
        idempotencyKey: `claim-${subscription("ana")}-${anaOrg}`,
      },
    ]);
    assert.equal((await claimOf("ana"))?.state, "requested");
    // Cy's refusal waits for the sweep; Bea has no account.
    const cyClaim = await claimOf("cy");
    assert.equal(cyClaim?.state, "failed");
    assert.equal(cyClaim?.organizationId, cyOrg);
    assert.equal(cyClaim?.lastError, "Stripe is having a moment");
    assert.ok(cyClaim?.nextAttemptAt && cyClaim.nextAttemptAt > new Date());
    assert.equal((await claimOf("bea"))?.state, "waiting");
    // Nothing writes a subscription before Stripe's webhook.
    assert.deepEqual(
      await db
        .select()
        .from(schema.subscriptions)
        .where(eq(schema.subscriptions.organizationId, anaOrg)),
      [],
    );

    // --- Checkout waits while it moves, so nobody pays twice ---------------
    const twice = await call(
      "POST",
      `/api/organizations/${anaOrg}/billing/checkout`,
      ana.cookie,
      { plan: "pro" },
    );
    assert.equal(twice.status, 409, await twice.clone().text());
    const refusal = (await twice.json()).error;
    assert.equal(refusal.code, "MOVING");
    assert.match(refusal.message, /already pay for is moving to Ana/);

    // --- Stripe's webhook writes it: Pro, at the old price, no welcome -----
    const moved = JSON.parse(
      readFileSync(
        new URL(
          "../fixtures/stripe/customer.subscription.updated.moved.json",
          import.meta.url,
        ),
        "utf8",
      )
        .replaceAll("sub_moved_{{suffix}}", subscription("ana"))
        .replaceAll("cus_{{suffix}}", customer("ana"))
        .replaceAll("{{suffix}}", `ana${suffix}`)
        .replaceAll("{{organizationId}}", anaOrg)
        .replaceAll("{{userId}}", ana.id),
    );
    stripeEvents.push(moved.id);
    const payload = JSON.stringify(moved);
    const delivered = await app.request("/api/billing/webhook", {
      method: "POST",
      headers: { "stripe-signature": signStripe(payload) },
      body: payload,
    });
    assert.equal(delivered.status, 200, await delivered.clone().text());
    const [written] = await db
      .select()
      .from(schema.subscriptions)
      .where(eq(schema.subscriptions.organizationId, anaOrg));
    assert.equal(written?.id, subscription("ana"));
    assert.equal(written?.plan, "pro");
    assert.equal(written?.stripePriceId, "price_substack_pro");
    assert.equal(written?.status, "active");
    const [linkedCustomer] = await db
      .select()
      .from(schema.billingCustomers)
      .where(eq(schema.billingCustomers.organizationId, anaOrg));
    assert.equal(linkedCustomer?.stripeCustomerId, customer("ana"));
    const change = changes.find((one) => one.organizationId === anaOrg);
    assert.equal(change?.moved, true);
    assert.equal(change?.to.plan, "pro");
    // Ana reads paid posts now.
    const viewer = (await viewersByEmail(db, [ana.email])).get(ana.email);
    assert.ok(viewer?.plans.includes("pro"), JSON.stringify(viewer));
    // Checkout is open again, and says it's subscribed already.
    const after = await call(
      "POST",
      `/api/organizations/${anaOrg}/billing/checkout`,
      ana.cookie,
      { plan: "pro" },
    );
    assert.equal(after.status, 409);
    assert.notEqual((await after.json()).error.code, "MOVING");

    // --- The admin's counts, and a second import adds nothing --------------
    const list = await ok<NewsletterImportList>(
      await call("GET", "/api/admin/newsletter/imports", admin.cookie),
    );
    assert.deepEqual(list.subscriptions, {
      linked: 1,
      requested: 0,
      waiting: 1,
      failed: 1,
    });
    const again = await ok<NewsletterImportCheck>(
      await call(
        "POST",
        "/api/admin/newsletter/imports/check",
        admin.cookie,
        input(false),
      ),
    );
    assert.equal(again.counts.subscriptions, 0);
    assert.match(
      again.sample.find((row) => row.line === 2)?.detail ?? "",
      /Already a customer of a workspace here/,
    );
    assert.match(
      again.sample.find((row) => row.line === 3)?.detail ?? "",
      /Imported before: links when they sign in/,
    );
    const repeat = await ok<NewsletterImportDone>(
      await call(
        "POST",
        "/api/admin/newsletter/imports",
        admin.cookie,
        input(true),
      ),
    );
    assert.equal(repeat.counts.subscriptions, 0);
    assert.equal((await claimsOfRun()).length, 3);
    assert.equal(askedFor("ana").length, 1);

    // --- A refusal is asked again by the sweep, once due -------------------
    refuse.delete(subscription("cy"));
    await billing.claims.sweep();
    assert.equal(askedFor("cy").length, 0, "not due yet");
    await db
      .update(schema.subscriptionClaims)
      .set({ nextAttemptAt: new Date(Date.now() - 1000) })
      .where(eq(schema.subscriptionClaims.id, subscription("cy")));
    // A prepaid term of Pro on Cy's workspace already gives it: not twice.
    const grantId = crypto.randomUUID();
    await db.insert(schema.planGrants).values({
      id: grantId,
      organizationId: cyOrg,
      plan: "pro",
      startsAt: new Date(Date.now() - 60_000),
      endsAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      orderId: `order_${suffix}`,
      orderItemId: `item_${suffix}`,
    });
    await billing.claims.sweep();
    assert.equal(askedFor("cy").length, 0, "the term gives Pro");
    await db
      .update(schema.planGrants)
      .set({ revokedAt: new Date() })
      .where(eq(schema.planGrants.id, grantId));
    await billing.claims.sweep();
    assert.equal(askedFor("cy").length, 1);
    const cyAgain = await claimOf("cy");
    assert.equal(cyAgain?.state, "requested");
    assert.equal(cyAgain?.attempts, 2);

    // --- Bea signs up later: linked when her address is verified ----------
    const bea = await signup("bea", false);
    const beaOrg = await workspace("Bea", bea.cookie);
    await billing.claims.sweep();
    assert.equal((await claimOf("bea"))?.state, "waiting", "not verified");
    assert.equal(askedFor("bea").length, 0);
    const token = await createEmailVerificationToken(
      env.BETTER_AUTH_SECRET,
      bea.email,
      undefined,
      3600,
      { userId: bea.id },
    );
    const verified = await call(
      "GET",
      `/api/auth/verify-email?token=${encodeURIComponent(token)}`,
    );
    assert.ok(verified.status < 400, await verified.clone().text());
    await until(() => askedFor("bea").length === 1);
    assert.equal(askedFor("bea")[0]?.metadata.organizationId, beaOrg);
    assert.equal((await claimOf("bea"))?.organizationId, beaOrg);
  } finally {
    await db
      .delete(schema.subscriptionClaims)
      .where(like(schema.subscriptionClaims.email, `%-${suffix}@example.com`));
    await db
      .delete(schema.subscribers)
      .where(like(schema.subscribers.email, `%-${suffix}@example.com`));
    if (orgs.length)
      await db
        .delete(schema.organization)
        .where(inArray(schema.organization.id, orgs));
    if (stripeEvents.length)
      await db
        .delete(schema.billingEvents)
        .where(inArray(schema.billingEvents.id, stripeEvents));
    if (users.length) {
      await db
        .delete(schema.newsletterImports)
        .where(inArray(schema.newsletterImports.createdBy, users));
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    }
    await pool.end();
  }
});
