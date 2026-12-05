import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  type AdminGiftList,
  type BillingSummary,
  type GiftOffers,
  type GiftRedeemed,
  type GiftView,
  planTermEnd,
} from "@repo/contracts";
import { createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import type { SendEmail } from "../../src/modules/auth/email.js";
import { createBilling } from "../../src/modules/billing/service.js";
import type { BillingGateway } from "../../src/modules/billing/stripe.js";
import { testIp } from "./client-ip.js";

const webhookSecret = "whsec_starter_gifts_test";
function sign(payload: string) {
  const timestamp = Math.floor(Date.now() / 1000);
  const digest = createHmac("sha256", webhookSecret)
    .update(`${timestamp}.${payload}`)
    .digest("hex");
  return `t=${timestamp},v1=${digest}`;
}
/**
 * A Stripe event fixture with its placeholders filled and fields replaced,
 * made `later` seconds from now: Stripe's times are whole seconds, so a
 * refund made in the same second as a redemption would read as before it.
 */
function stripeEvent(
  name: string,
  id: string,
  object: Record<string, unknown>,
  fill: Record<string, string> = {},
  later = 0,
) {
  let text = readFileSync(
    new URL(`../fixtures/stripe/${name}.json`, import.meta.url),
    "utf8",
  );
  for (const [key, value] of Object.entries(fill))
    text = text.replaceAll(`{{${key}}}`, value);
  const event = JSON.parse(text);
  event.id = id;
  event.created = Math.floor(Date.now() / 1000) + later;
  Object.assign(event.data.object, object);
  return JSON.stringify(event);
}
const day = 24 * 60 * 60 * 1000;
/** Waits up to two seconds for work the webhook left running. */
async function waitFor(check: () => Promise<boolean>) {
  for (let tries = 0; tries < 100; tries += 1) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.fail("waited for it and it didn't happen");
}

// Gift memberships (PRD 121, part A) against a database, with Stripe
// faked and its webhook fed signed fixtures, and email faked. Offers are
// priced from the plan's Stripe price; checkout is one payment and the
// gift is paid only when the webhook says; its email goes on its day, once,
// retried when the provider fails; its link works without email, redeems
// once for a workspace the recipient manages and gives the plan for the
// term, stacked after a running one; a full refund takes it back and ends
// its term; a week before the end the recipient is invited, and a
// subscription bought then is first paid when the gift ends. Admin → Gifts
// counts them. With billing off it's all dormant.
test("gifts: buying, sending, redeeming and ending a gift membership", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const dir = await mkdtemp(join(tmpdir(), "gifts-"));
  const base = {
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    MEDIA_DIR: dir,
  };
  const stripeEnv = {
    STRIPE_SECRET_KEY: "sk_test_starter_gifts",
    STRIPE_WEBHOOK_SECRET: webhookSecret,
    STRIPE_PUBLISHABLE_KEY: "pk_test_starter_gifts",
    STRIPE_PRICE_PRO: "price_pro_test",
    STRIPE_PRICE_TEAM: "price_team_test",
  };
  const env = readEnvironment({ ...base, ...stripeEnv });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);

  // Stripe, faked: the gift checkouts and plan checkouts it was asked for.
  const giftCheckouts: Parameters<
    NonNullable<BillingGateway["createGiftCheckout"]>
  >[0][] = [];
  const planCheckouts: Parameters<BillingGateway["createCheckout"]>[0][] = [];
  const gateway: BillingGateway = {
    async createCustomer() {
      return `cus_gifts_${suffix}`;
    },
    async createCheckout(input) {
      planCheckouts.push(input);
      return "https://checkout.stripe.com/plan";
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
    async findPaymentForInvoice() {
      return null;
    },
    async invoicePromotionCodes() {
      return [];
    },
    async planPrice(priceId) {
      return priceId === "price_pro_test"
        ? { unitAmount: 1200, currency: "gbp", interval: "month", count: 1 }
        : { unitAmount: 900, currency: "gbp", interval: "month", count: 1 };
    },
    async createGiftCheckout(input) {
      giftCheckouts.push(input);
      return {
        id: `cs_test_gift_${input.giftId}`,
        url: `https://checkout.stripe.com/gift/${input.giftId}`,
      };
    },
  };
  // Email, faked: what went, and a switch to make the provider fail.
  const sent: {
    message: Parameters<SendEmail>[0];
    key: string | undefined;
  }[] = [];
  let failing = false;
  const sendEmail: SendEmail = async (message, options) => {
    if (failing) throw new Error("provider down");
    sent.push({ message, key: options?.idempotencyKey });
  };
  const billing = createBilling(db, env, { gateway, sendEmail });
  const auth = createAuth(db, env);
  const app = createApp(db, auth, env, undefined, billing);

  const users: string[] = [];
  const orgs: string[] = [];
  const giftIds: string[] = [];
  const eventIds: string[] = [];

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
  async function refused(response: Response, status: number) {
    assert.equal(response.status, status, await response.clone().text());
    return (await response.json()).error as { code: string; message: string };
  }
  async function deliver(payload: string) {
    eventIds.push(JSON.parse(payload).id);
    const response = await app.request("/api/billing/webhook", {
      method: "POST",
      headers: { "stripe-signature": sign(payload) },
      body: payload,
    });
    return ok<{ received: boolean; duplicate?: boolean }>(response);
  }
  async function signup(name: string, role?: "admin") {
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
  async function workspace(id: string, userId: string) {
    orgs.push(id);
    await db.insert(schema.organization).values({ id, name: id, slug: id });
    await db.insert(schema.member).values({
      id: `member-${id}`,
      organizationId: id,
      userId,
      role: "owner",
    });
  }
  const giftOf = async (id: string) => {
    const [row] = await db
      .select()
      .from(schema.gifts)
      .where(eq(schema.gifts.id, id));
    assert.ok(row);
    return row;
  };
  const tokenOf = (id: string) =>
    billing.gifts.redeemUrl(id).split("/gift/")[1] ?? "";
  /** Buys a gift of Pro as `giver`, paid through the webhook. */
  async function buy(
    giver: { cookie: string },
    input: Record<string, unknown>,
    paymentIntent: string,
  ) {
    await ok(
      await call("POST", "/api/gifts/checkout", giver.cookie, {
        plan: "pro",
        months: 3,
        fromName: "Ada",
        ...input,
      }),
    );
    const giftId = giftCheckouts.at(-1)?.giftId ?? "";
    giftIds.push(giftId);
    await deliver(
      stripeEvent(
        "checkout.session.completed.gift",
        `evt_gift_paid_${giftId}`,
        { id: `cs_test_gift_${giftId}`, payment_intent: paymentIntent },
        { giftId },
      ),
    );
    return giftId;
  }

  try {
    // Offers: Pro at its monthly price times the months; Team is per seat,
    // so it isn't given.
    const offers = await ok<GiftOffers>(await call("GET", "/api/gifts/offers"));
    assert.equal(offers.enabled, true);
    assert.equal(offers.emails, true);
    assert.deepEqual(
      offers.plans.map((each) => each.plan),
      ["pro"],
    );
    assert.deepEqual(
      offers.plans[0]?.terms.map((term) => [term.months, term.amount]),
      [
        [1, 1200],
        [3, 3600],
        [6, 7200],
        [12, 14400],
      ],
    );

    // Buying needs an account; Team and a day over a year away are refused.
    const giver = await signup("giver");
    const recipientEmail = `friend-${suffix}@example.com`;
    await refused(
      await call("POST", "/api/gifts/checkout", undefined, {
        plan: "pro",
        months: 3,
        recipientEmail,
        fromName: "Ada",
      }),
      401,
    );
    await refused(
      await call("POST", "/api/gifts/checkout", giver.cookie, {
        plan: "team",
        months: 3,
        recipientEmail,
        fromName: "Ada",
      }),
      400,
    );
    await refused(
      await call("POST", "/api/gifts/checkout", giver.cookie, {
        plan: "pro",
        months: 3,
        recipientEmail,
        fromName: "Ada",
        sendAt: new Date(Date.now() + 400 * day).toISOString(),
      }),
      400,
    );

    // One payment: the gift waits as pending, with no link, until Stripe's
    // webhook says it's paid.
    const sendAt = new Date(Date.now() + 2 * day).toISOString();
    const checkout = await ok<{ url: string }>(
      await call("POST", "/api/gifts/checkout", giver.cookie, {
        plan: "pro",
        months: 3,
        recipientEmail: recipientEmail.toUpperCase(),
        recipientName: "Sam",
        fromName: "Ada",
        message: "Happy birthday!",
        sendAt,
      }),
    );
    const first = giftCheckouts.at(-1);
    assert.ok(first);
    giftIds.push(first.giftId);
    assert.equal(
      checkout.url,
      `https://checkout.stripe.com/gift/${first.giftId}`,
    );
    assert.equal(first.amount, 3600);
    assert.equal(first.currency, "gbp");
    assert.equal(first.name, "Gift: 3 months of Pro");
    assert.equal(first.email, giver.email);
    let row = await giftOf(first.giftId);
    assert.equal(row.status, "pending");
    assert.equal(row.recipientEmail, recipientEmail);
    assert.equal(row.checkoutSessionId, `cs_test_gift_${first.giftId}`);
    let mine = await ok<{ gifts: { id: string; redeemUrl: string | null }[] }>(
      await call("GET", "/api/gifts/mine", giver.cookie),
    );
    assert.equal(mine.gifts[0]?.id, first.giftId);
    assert.equal(mine.gifts[0]?.redeemUrl, null);
    await refused(
      await call("GET", `/api/gifts/redeem/${tokenOf(first.giftId)}`),
      404,
    );

    // Paid by the webhook, once; not emailed before its day.
    const paid = stripeEvent(
      "checkout.session.completed.gift",
      `evt_gift_paid_${suffix}`,
      {
        id: `cs_test_gift_${first.giftId}`,
        payment_intent: `pi_gift_${suffix}_1`,
      },
      { giftId: first.giftId },
    );
    assert.equal((await deliver(paid)).duplicate, false);
    assert.equal((await deliver(paid)).duplicate, true);
    row = await giftOf(first.giftId);
    assert.equal(row.status, "paid");
    assert.equal(row.amount, 3600);
    assert.equal(row.paymentIntentId, `pi_gift_${suffix}_1`);
    assert.equal(row.buyerEmail, "giver@example.com");
    assert.equal(await billing.gifts.sendDue(), 0);
    assert.equal(sent.length, 0);
    mine = await ok(await call("GET", "/api/gifts/mine", giver.cookie));
    assert.equal(
      mine.gifts[0]?.redeemUrl,
      billing.gifts.redeemUrl(first.giftId),
    );

    // Its day comes: emailed once, under the gift's own idempotency key.
    await db
      .update(schema.gifts)
      .set({ sendAt: new Date(Date.now() - 1000) })
      .where(eq(schema.gifts.id, first.giftId));
    assert.equal(await billing.gifts.sendDue(), 1);
    assert.equal(await billing.gifts.sendDue(), 0);
    assert.equal(sent.length, 1);
    assert.equal(sent[0]?.message.kind, "gift");
    assert.equal(sent[0]?.message.email, recipientEmail);
    assert.equal(sent[0]?.message.url, billing.gifts.redeemUrl(first.giftId));
    assert.equal(sent[0]?.key, `gift-email-${first.giftId}`);
    assert.match(sent[0]?.message.body ?? "", /Happy birthday!/);
    assert.ok((await giftOf(first.giftId)).sentAt);

    // With no day chosen it goes as soon as it's paid; a provider that
    // fails is tried again later, not at once.
    failing = true;
    const second = await buy(
      giver,
      { recipientEmail, months: 1 },
      `pi_gift_${suffix}_2`,
    );
    await waitFor(async () => {
      const tried = await giftOf(second);
      return tried.sendAttempts === 1 && tried.nextSendAt !== null;
    });
    // Its claim is let go with a wait of a minute, not the claim's ten.
    await new Promise((resolve) => setTimeout(resolve, 100));
    row = await giftOf(second);
    assert.equal(row.sentAt, null);
    assert.equal(row.sendAttempts, 1);
    assert.ok(row.nextSendAt && row.nextSendAt.getTime() > Date.now());
    assert.equal(await billing.gifts.sendDue(), 0);
    failing = false;
    await db
      .update(schema.gifts)
      .set({ nextSendAt: new Date(Date.now() - 1000) })
      .where(eq(schema.gifts.id, second));
    assert.equal(await billing.gifts.sendDue(), 1);
    assert.equal(sent.at(-1)?.key, `gift-email-${second}`);

    // The link, without email: who it's from and their message, never an
    // address. A changed signature doesn't hold.
    const token = tokenOf(first.giftId);
    const viewed = await call("GET", `/api/gifts/redeem/${token}`);
    const viewText = await viewed.clone().text();
    const view = await ok<GiftView>(viewed);
    assert.equal(view.state, "ready");
    assert.equal(view.fromName, "Ada");
    assert.equal(view.message, "Happy birthday!");
    assert.equal(viewText.includes("@"), false);
    await refused(
      await call("GET", `/api/gifts/redeem/${token.slice(0, -2)}xx`),
      404,
    );
    await refused(
      await call("GET", `/api/gifts/redeem/${crypto.randomUUID()}.abc`),
      404,
    );

    // Redeeming: signed in, for a workspace they manage.
    const recipient = await signup("recipient");
    await refused(
      await call("POST", "/api/gifts/redeem", undefined, { token }),
      401,
    );
    const noWorkspace = await refused(
      await call("POST", "/api/gifts/redeem", recipient.cookie, { token }),
      409,
    );
    assert.equal(noWorkspace.code, "NO_WORKSPACE");
    const org = `org-gifts-${suffix}`;
    await workspace(org, recipient.id);
    const before = Date.now();
    const redeemed = await ok<GiftRedeemed>(
      await call("POST", "/api/gifts/redeem", recipient.cookie, { token }),
    );
    assert.equal(redeemed.workspace.id, org);
    assert.equal(redeemed.plan, "pro");
    const firstEnd = new Date(redeemed.endsAt);
    assert.ok(
      Math.abs(
        firstEnd.getTime() - planTermEnd(new Date(before), 3).getTime(),
      ) < 60_000,
    );
    let summary = await ok<BillingSummary>(
      await call("GET", `/api/organizations/${org}/billing`, recipient.cookie),
    );
    assert.equal(summary.plan, "pro");
    assert.equal(summary.prepaid?.plan, "pro");
    assert.equal(summary.prepaid?.renewable, false);
    // Again by them: where it went. By anyone else: refused.
    const again = await ok<GiftRedeemed>(
      await call("POST", "/api/gifts/redeem", recipient.cookie, { token }),
    );
    assert.equal(again.endsAt, redeemed.endsAt);
    const stranger = await signup("stranger");
    await workspace(`org-gifts-stranger-${suffix}`, stranger.id);
    const taken = await refused(
      await call("POST", "/api/gifts/redeem", stranger.cookie, { token }),
      409,
    );
    assert.equal(taken.code, "GIFT_REDEEMED");
    const asRecipient = await ok<GiftView>(
      await call("GET", `/api/gifts/redeem/${token}`, recipient.cookie),
    );
    assert.equal(asRecipient.state, "redeemed");
    assert.equal(asRecipient.endsAt, redeemed.endsAt);
    const asStranger = await ok<GiftView>(
      await call("GET", `/api/gifts/redeem/${token}`, stranger.cookie),
    );
    assert.equal(asStranger.endsAt, null);

    // A second gift stacks after the first; a full refund takes it back
    // and ends its term, and a partial one changes nothing.
    const stacked = await ok<GiftRedeemed>(
      await call("POST", "/api/gifts/redeem", recipient.cookie, {
        token: tokenOf(second),
      }),
    );
    assert.equal(stacked.endsAt, planTermEnd(firstEnd, 1).toISOString());
    await deliver(
      stripeEvent("charge.refunded.store", `evt_gift_partial_${suffix}`, {
        id: `ch_gift_${suffix}_1`,
        payment_intent: `pi_gift_${suffix}_1`,
        amount: 3600,
        amount_refunded: 600,
        refunded: false,
      }),
    );
    assert.equal((await giftOf(first.giftId)).status, "paid");
    await deliver(
      stripeEvent(
        "charge.refunded.store",
        `evt_gift_refund_${suffix}`,
        {
          id: `ch_gift_${suffix}_2`,
          payment_intent: `pi_gift_${suffix}_2`,
          amount: 1200,
          amount_refunded: 1200,
          refunded: true,
        },
        {},
        2,
      ),
    );
    assert.equal((await giftOf(second)).status, "refunded");
    const [revoked] = await db
      .select()
      .from(schema.planGrants)
      .where(eq(schema.planGrants.giftId, second));
    assert.ok(revoked?.revokedAt);
    const refundedView = await ok<GiftView>(
      await call("GET", `/api/gifts/redeem/${tokenOf(second)}`),
    );
    assert.equal(refundedView.state, "refunded");
    const refundedRedeem = await refused(
      await call("POST", "/api/gifts/redeem", stranger.cookie, {
        token: tokenOf(second),
      }),
      409,
    );
    assert.equal(refundedRedeem.code, "GIFT_REFUNDED");
    summary = await ok(
      await call("GET", `/api/organizations/${org}/billing`, recipient.cookie),
    );
    assert.equal(summary.prepaid?.endsAt, redeemed.endsAt);

    // Before its last week a subscription to Pro is refused: it's paid for.
    const prepaid = await refused(
      await call(
        "POST",
        `/api/organizations/${org}/billing/checkout`,
        recipient.cookie,
        {
          plan: "pro",
        },
      ),
      409,
    );
    assert.equal(prepaid.code, "PREPAID");

    // Its last week: the recipient is invited once, and a subscription
    // bought now is first paid when the gift ends, with no trial.
    const endsSoon = new Date(Date.now() + 3 * day);
    await db
      .update(schema.planGrants)
      .set({ startsAt: new Date(Date.now() - 80 * day), endsAt: endsSoon })
      .where(eq(schema.planGrants.giftId, first.giftId));
    assert.equal(await billing.gifts.remindEnding(), 1);
    assert.equal(await billing.gifts.remindEnding(), 0);
    const invite = sent.at(-1);
    assert.equal(invite?.message.kind, "notice");
    assert.equal(invite?.message.email, recipient.email);
    assert.match(invite?.message.url ?? "", /organisation\/billing/);
    assert.equal(invite?.key, `gift-reminder-${first.giftId}`);
    summary = await ok(
      await call("GET", `/api/organizations/${org}/billing`, recipient.cookie),
    );
    assert.equal(summary.prepaid?.renewable, true);
    await ok(
      await call(
        "POST",
        `/api/organizations/${org}/billing/checkout`,
        recipient.cookie,
        {
          plan: "pro",
        },
      ),
    );
    const renewal = planCheckouts.at(-1);
    assert.equal(renewal?.trialDays, 0);
    assert.equal(renewal?.billingStartsAt?.getTime(), endsSoon.getTime());
    // A higher plan's term that ends first doesn't bring the first payment
    // forward: it's taken when the last term covering the plan ends.
    const teamGift = `gift_team_${suffix}`;
    giftIds.push(teamGift);
    await db.insert(schema.gifts).values({
      id: teamGift,
      plan: "team",
      months: 1,
      status: "paid",
      fromName: "Ada",
      recipientEmail: recipient.email,
      sendAt: new Date(),
    });
    await db.insert(schema.planGrants).values({
      id: `grant_team_${suffix}`,
      organizationId: org,
      plan: "team",
      startsAt: new Date(Date.now() - day),
      endsAt: new Date(Date.now() + day),
      giftId: teamGift,
    });
    await ok(
      await call(
        "POST",
        `/api/organizations/${org}/billing/checkout`,
        recipient.cookie,
        { plan: "pro" },
      ),
    );
    assert.equal(
      planCheckouts.at(-1)?.billingStartsAt?.getTime(),
      endsSoon.getTime(),
    );
    await db
      .delete(schema.planGrants)
      .where(eq(schema.planGrants.giftId, teamGift));
    // Every term has a source: an order line or a gift.
    await assert.rejects(
      db.insert(schema.planGrants).values({
        id: `grant_nothing_${suffix}`,
        organizationId: org,
        plan: "pro",
        startsAt: new Date(),
        endsAt: new Date(Date.now() + day),
      }),
      (error: { cause?: { constraint?: string } }) =>
        error.cause?.constraint === "plan_grants_has_source",
    );

    // Abandoned: an expired checkout leaves the gift expired and off the
    // giver's list.
    await ok(
      await call("POST", "/api/gifts/checkout", giver.cookie, {
        plan: "pro",
        months: 6,
        recipientEmail,
        fromName: "Ada",
      }),
    );
    const abandoned = giftCheckouts.at(-1)?.giftId ?? "";
    giftIds.push(abandoned);
    await deliver(
      stripeEvent(
        "checkout.session.expired.store",
        `evt_gift_expired_${suffix}`,
        {
          id: `cs_test_gift_${abandoned}`,
          metadata: { giftId: abandoned },
        },
      ),
    );
    assert.equal((await giftOf(abandoned)).status, "expired");
    mine = await ok(await call("GET", "/api/gifts/mine", giver.cookie));
    assert.equal(
      mine.gifts.some((gift) => gift.id === abandoned),
      false,
    );
    // A payment still processing (a bank debit takes days) stays on the
    // list for a fortnight.
    await ok(
      await call("POST", "/api/gifts/checkout", giver.cookie, {
        plan: "pro",
        months: 1,
        recipientEmail,
        fromName: "Ada",
      }),
    );
    const processing = giftCheckouts.at(-1)?.giftId ?? "";
    giftIds.push(processing);
    const listed = async (daysAgo: number) => {
      await db
        .update(schema.gifts)
        .set({ createdAt: new Date(Date.now() - daysAgo * day) })
        .where(eq(schema.gifts.id, processing));
      const list = await ok<{ gifts: { id: string }[] }>(
        await call("GET", "/api/gifts/mine", giver.cookie),
      );
      return list.gifts.some((gift) => gift.id === processing);
    };
    assert.equal(await listed(3), true);
    assert.equal(await listed(15), false);

    // Admin → Gifts: sold, redeemed, waiting and refunded. Admins only.
    const unredeemed = await buy(
      giver,
      { recipientEmail: `other-${suffix}@example.com`, months: 12 },
      `pi_gift_${suffix}_3`,
    );
    const admin = await signup("admin", "admin");
    await refused(await call("GET", "/api/admin/gifts", giver.cookie), 403);
    const list = await ok<AdminGiftList>(
      await call("GET", `/api/admin/gifts?q=${suffix}`, admin.cookie),
    );
    const ours = list.gifts.filter((gift) => giftIds.includes(gift.id));
    assert.deepEqual(
      ours.map((gift) => gift.id).sort(),
      [first.giftId, second, unredeemed].sort(),
    );
    const firstRow = ours.find((gift) => gift.id === first.giftId);
    assert.equal(firstRow?.workspace?.id, org);
    assert.equal(firstRow?.endsAt, endsSoon.toISOString());
    assert.equal(ours.find((gift) => gift.id === second)?.endsAt, null);
    assert.ok(list.counts.sold >= 3);
    assert.ok(list.counts.redeemed >= 1);
    assert.ok(list.counts.unredeemed >= 1);
    assert.ok(list.counts.refunded >= 1);
    // The read-only demo sees them masked, and can't search for people.
    const viewer = await signup("viewer");
    await db
      .update(schema.user)
      .set({ role: "viewer" })
      .where(eq(schema.user.id, viewer.id));
    const masked = await ok<AdminGiftList>(
      await call("GET", "/api/admin/gifts", viewer.cookie),
    );
    const maskedFirst = masked.gifts.find((gift) => gift.id === first.giftId);
    assert.ok(maskedFirst);
    assert.notEqual(maskedFirst.recipientEmail, recipientEmail);
    assert.notEqual(maskedFirst.workspace?.name, org);
    for (const gift of masked.gifts.filter((each) => giftIds.includes(each.id)))
      assert.equal(
        [gift.recipientEmail, gift.buyerEmail, gift.workspace?.name]
          .join(" ")
          .includes(suffix),
        false,
      );
    const searched = await ok<AdminGiftList>(
      await call("GET", `/api/admin/gifts?q=${suffix}`, viewer.cookie),
    );
    assert.equal(searched.total, 0);

    // A delayed payment that fails leaves the gift failed, never paid.
    await ok(
      await call("POST", "/api/gifts/checkout", giver.cookie, {
        plan: "pro",
        months: 1,
        recipientEmail,
        fromName: "Ada",
      }),
    );
    const unpaid = giftCheckouts.at(-1)?.giftId ?? "";
    giftIds.push(unpaid);
    const failed = JSON.parse(
      stripeEvent(
        "checkout.session.expired.store",
        `evt_gift_failed_${suffix}`,
        {
          id: `cs_test_gift_${unpaid}`,
          status: "complete",
          metadata: { giftId: unpaid },
        },
      ),
    );
    failed.type = "checkout.session.async_payment_failed";
    await deliver(JSON.stringify(failed));
    assert.equal((await giftOf(unpaid)).status, "failed");
    await refused(
      await call("GET", `/api/gifts/redeem/${tokenOf(unpaid)}`),
      404,
    );

    // A delayed payment: completed unpaid leaves it pending, and
    // async_payment_succeeded marks it paid, once.
    await ok(
      await call("POST", "/api/gifts/checkout", giver.cookie, {
        plan: "pro",
        months: 1,
        recipientEmail,
        fromName: "Ada",
      }),
    );
    const delayed = giftCheckouts.at(-1)?.giftId ?? "";
    giftIds.push(delayed);
    await deliver(
      stripeEvent(
        "checkout.session.completed.gift",
        `evt_gift_delayed_${suffix}`,
        {
          id: `cs_test_gift_${delayed}`,
          payment_status: "unpaid",
          payment_intent: `pi_gift_${suffix}_delayed`,
        },
        { giftId: delayed },
      ),
    );
    assert.equal((await giftOf(delayed)).status, "pending");
    const succeeded = JSON.parse(
      stripeEvent(
        "checkout.session.completed.gift",
        `evt_gift_succeeded_${suffix}`,
        {
          id: `cs_test_gift_${delayed}`,
          payment_intent: `pi_gift_${suffix}_delayed`,
        },
        { giftId: delayed },
      ),
    );
    succeeded.type = "checkout.session.async_payment_succeeded";
    await deliver(JSON.stringify(succeeded));
    row = await giftOf(delayed);
    assert.equal(row.status, "paid");
    assert.equal(row.paymentIntentId, `pi_gift_${suffix}_delayed`);
    await waitFor(async () => (await giftOf(delayed)).sentAt !== null);

    // A refund Stripe sends before the payment's completed event: the
    // charge names the gift, so it's refunded, and the late completed
    // event neither marks it paid nor sends its email.
    await ok(
      await call("POST", "/api/gifts/checkout", giver.cookie, {
        plan: "pro",
        months: 1,
        recipientEmail,
        fromName: "Ada",
      }),
    );
    const early = giftCheckouts.at(-1)?.giftId ?? "";
    giftIds.push(early);
    const emailsBefore = sent.length;
    await deliver(
      stripeEvent("charge.refunded.store", `evt_gift_early_${suffix}`, {
        id: `ch_gift_${suffix}_early`,
        payment_intent: `pi_gift_${suffix}_early`,
        amount: 1200,
        amount_refunded: 1200,
        refunded: true,
        metadata: { giftId: early },
      }),
    );
    row = await giftOf(early);
    assert.equal(row.status, "refunded");
    assert.equal(row.paymentIntentId, `pi_gift_${suffix}_early`);
    await deliver(
      stripeEvent(
        "checkout.session.completed.gift",
        `evt_gift_late_${suffix}`,
        {
          id: `cs_test_gift_${early}`,
          payment_intent: `pi_gift_${suffix}_early`,
        },
        { giftId: early },
      ),
    );
    assert.equal((await giftOf(early)).status, "refunded");
    assert.equal(await billing.gifts.sendDue(), 0);
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(sent.length, emailsBefore);
    assert.equal(
      (
        await refused(
          await call("POST", "/api/gifts/redeem", stranger.cookie, {
            token: tokenOf(early),
          }),
          409,
        )
      ).code,
      "GIFT_REFUNDED",
    );

    // Two people redeeming one link at once: one gets it, the other is
    // told it's taken, and there's one term.
    const raced = await buy(
      giver,
      { recipientEmail: `raced-${suffix}@example.com`, months: 1 },
      `pi_gift_${suffix}_raced`,
    );
    const racers = [await signup("racer-a"), await signup("racer-b")];
    for (const [index, racer] of racers.entries())
      await workspace(`org-gifts-racer-${index}-${suffix}`, racer.id);
    const results = await Promise.all(
      racers.map((racer) =>
        call("POST", "/api/gifts/redeem", racer.cookie, {
          token: tokenOf(raced),
        }),
      ),
    );
    assert.deepEqual(
      results.map((response) => response.status).sort(),
      [200, 409],
    );
    const loser = results.find((response) => response.status === 409);
    assert.ok(loser);
    assert.equal((await refused(loser, 409)).code, "GIFT_REDEEMED");
    const racedGrants = await db
      .select()
      .from(schema.planGrants)
      .where(eq(schema.planGrants.giftId, raced));
    assert.equal(racedGrants.length, 1);

    // Someone who runs two workspaces is shown both and chooses; the
    // server checks the choice again. Without one it's refused, and so is
    // a workspace they don't run or one that already pays.
    const chooser = await signup("chooser");
    const [home, side] = [
      `org-gifts-home-${suffix}`,
      `org-gifts-side-${suffix}`,
    ];
    await workspace(home, chooser.id);
    await workspace(side, chooser.id);
    const choosing = await buy(
      giver,
      { recipientEmail: chooser.email, months: 1 },
      `pi_gift_${suffix}_choose`,
    );
    const shown = await ok<GiftView>(
      await call(
        "GET",
        `/api/gifts/redeem/${tokenOf(choosing)}`,
        chooser.cookie,
      ),
    );
    assert.deepEqual(
      shown.workspaces.map((each) => [each.id, each.subscribed]).sort(),
      [
        [home, false],
        [side, false],
      ],
    );
    assert.deepEqual(
      (
        await ok<GiftView>(
          await call("GET", `/api/gifts/redeem/${tokenOf(choosing)}`),
        )
      ).workspaces,
      [],
    );
    const unchosen = await refused(
      await call("POST", "/api/gifts/redeem", chooser.cookie, {
        token: tokenOf(choosing),
      }),
      409,
    );
    assert.equal(unchosen.code, "CHOOSE_WORKSPACE");
    await refused(
      await call("POST", "/api/gifts/redeem", chooser.cookie, {
        token: tokenOf(choosing),
        organizationId: org,
      }),
      403,
    );
    await db.insert(schema.subscriptions).values({
      id: `sub_gift_side_${suffix}`,
      organizationId: side,
      stripeCustomerId: `cus_gift_side_${suffix}`,
      plan: "pro",
      status: "active",
      stripeEventAt: new Date(),
    });
    const sidePays = await refused(
      await call("POST", "/api/gifts/redeem", chooser.cookie, {
        token: tokenOf(choosing),
        organizationId: side,
      }),
      409,
    );
    assert.equal(sidePays.code, "ALREADY_SUBSCRIBED");
    const toHome = await ok<GiftRedeemed>(
      await call("POST", "/api/gifts/redeem", chooser.cookie, {
        token: tokenOf(choosing),
        organizationId: home,
      }),
    );
    assert.equal(toHome.workspace.id, home);
    assert.equal((await giftOf(choosing)).organizationId, home);

    // Every workspace they manage already pays: refused, so a gift never
    // pays for what's paid for. Without the subscription it goes through.
    const disputed = await buy(
      giver,
      { recipientEmail: `disputed-${suffix}@example.com`, months: 1 },
      `pi_gift_${suffix}_4`,
    );
    const strangerOrg = `org-gifts-stranger-${suffix}`;
    await db.insert(schema.subscriptions).values({
      id: `sub_gift_${suffix}`,
      organizationId: strangerOrg,
      stripeCustomerId: `cus_gift_${suffix}`,
      plan: "pro",
      status: "active",
      stripeEventAt: new Date(),
    });
    const subscribed = await refused(
      await call("POST", "/api/gifts/redeem", stranger.cookie, {
        token: tokenOf(disputed),
      }),
      409,
    );
    assert.equal(subscribed.code, "ALREADY_SUBSCRIBED");
    await db
      .delete(schema.subscriptions)
      .where(eq(schema.subscriptions.id, `sub_gift_${suffix}`));
    await ok(
      await call("POST", "/api/gifts/redeem", stranger.cookie, {
        token: tokenOf(disputed),
      }),
    );

    // A chargeback it wins changes nothing; one it loses takes the gift
    // back and ends its term.
    const dispute = (status: string, id: string) =>
      stripeEvent(
        "charge.dispute.closed",
        id,
        {
          charge: `ch_gift_${suffix}_4`,
          payment_intent: `pi_gift_${suffix}_4`,
          amount: 1200,
          status,
        },
        { suffix },
        2,
      );
    await deliver(dispute("won", `evt_gift_dispute_won_${suffix}`));
    assert.equal((await giftOf(disputed)).status, "paid");
    await deliver(dispute("lost", `evt_gift_dispute_lost_${suffix}`));
    assert.equal((await giftOf(disputed)).status, "refunded");
    const [chargedBack] = await db
      .select()
      .from(schema.planGrants)
      .where(eq(schema.planGrants.giftId, disputed));
    assert.ok(chargedBack?.revokedAt);

    // A yearly first price isn't divided down: gifts are priced from the
    // plan's monthly price, and a plan with none isn't given.
    const priced = (STRIPE_PRICE_PRO: string, STRIPE_PRICE_PRO_YEARLY = "") =>
      createBilling(
        db,
        readEnvironment({
          ...base,
          ...stripeEnv,
          STRIPE_PRICE_PRO,
          STRIPE_PRICE_PRO_YEARLY,
        }),
        {
          gateway: {
            ...gateway,
            async planPrice(priceId) {
              return priceId === "price_pro_year"
                ? {
                    unitAmount: 9999,
                    currency: "gbp",
                    interval: "year",
                    count: 1,
                  }
                : {
                    unitAmount: 1200,
                    currency: "gbp",
                    interval: "month",
                    count: 1,
                  };
            },
          },
          sendEmail,
        },
      );
    const yearlyFirst = await priced(
      "price_pro_year,price_pro_test",
    ).gifts.offers();
    assert.deepEqual(
      yearlyFirst.plans[0]?.terms.map((term) => term.amount),
      [1200, 3600, 7200, 14400],
    );
    // A yearly price of its own (PRD 125) changes nothing: still monthly's.
    const withYearly = await priced(
      "price_pro_test",
      "price_pro_year",
    ).gifts.offers();
    assert.deepEqual(
      withYearly.plans[0]?.terms.map((term) => term.amount),
      [1200, 3600, 7200, 14400],
    );
    const yearlyOnly = priced("price_pro_year");
    assert.deepEqual((await yearlyOnly.gifts.offers()).plans, []);
    await assert.rejects(
      yearlyOnly.gifts.checkout(
        { id: giver.id, email: giver.email },
        { plan: "pro", months: 1, recipientEmail, fromName: "Ada" },
      ),
      (error: { status?: number }) => error.status === 409,
    );

    // Billing off: no offers, and buying says why.
    const off = createBilling(db, readEnvironment(base), {
      gateway,
      sendEmail: null,
    });
    assert.deepEqual(await off.gifts.offers(), {
      enabled: false,
      plans: [],
      emails: false,
    });
    await assert.rejects(
      off.gifts.checkout(
        { id: giver.id, email: giver.email },
        { plan: "pro", months: 1, recipientEmail, fromName: "Ada" },
      ),
      (error: { status?: number; message?: string }) =>
        error.status === 503 && /switched off/.test(error.message ?? ""),
    );
    // Email off: nothing is sent, and the giver's list says so.
    assert.equal(await off.gifts.sendDue(), 0);
    assert.equal((await off.gifts.mine(giver.id)).emails, false);
  } finally {
    await db
      .delete(schema.planGrants)
      .where(
        inArray(schema.planGrants.organizationId, orgs.length ? orgs : [""]),
      );
    if (giftIds.length)
      await db.delete(schema.gifts).where(inArray(schema.gifts.id, giftIds));
    if (orgs.length)
      await db
        .delete(schema.organization)
        .where(inArray(schema.organization.id, orgs));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    if (eventIds.length)
      await db
        .delete(schema.billingEvents)
        .where(inArray(schema.billingEvents.id, eventIds));
    await pool.end();
  }
});
