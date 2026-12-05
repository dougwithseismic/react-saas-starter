import assert from "node:assert/strict";
import { createHmac, randomInt } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { seatLimitCode } from "@repo/contracts";
import {
  createDatabase,
  type Database,
  desc,
  eq,
  inArray,
  schema,
  sql,
} from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { createSeats } from "../../src/modules/billing/seats.js";
import { createBilling } from "../../src/modules/billing/service.js";
import type { BillingGateway } from "../../src/modules/billing/stripe.js";

const webhookSecret = "whsec_starter_seats_test";
function sign(payload: string) {
  const timestamp = Math.floor(Date.now() / 1000);
  const digest = createHmac("sha256", webhookSecret)
    .update(`${timestamp}.${payload}`)
    .digest("hex");
  return `t=${timestamp},v1=${digest}`;
}
const base = {
  DATABASE_URL: process.env.TEST_DATABASE_URL,
  BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
  BETTER_AUTH_URL: "http://localhost:4300",
  APP_ORIGIN: "http://localhost:4300",
  NODE_ENV: "test",
  LOG_LEVEL: "silent",
};
const keys = {
  STRIPE_SECRET_KEY: "sk_test_starter_seats",
  STRIPE_WEBHOOK_SECRET: webhookSecret,
  STRIPE_PRICE_PRO: "price_pro_test",
  // The first Team price is per seat; the one after it is an older flat
  // Team price kept for its subscribers.
  STRIPE_PRICE_TEAM: "price_team_test,price_team_legacy",
};
type Seated = Parameters<NonNullable<BillingGateway["updateSeats"]>>[0];

// Stands in for the Stripe API; nothing here reaches Stripe. Seat updates
// are recorded, and the next `fail` of them throw.
function fakeGateway(suffix: string) {
  const checkouts: Parameters<BillingGateway["createCheckout"]>[0][] = [];
  const seated: Seated[] = [];
  const state = { fail: 0, attempts: 0 };
  const gateway: BillingGateway = {
    async createCustomer() {
      return `cus_${suffix}`;
    },
    async createCheckout(input) {
      checkouts.push(input);
      return `https://checkout.stripe.com/c/pay/cs_test_${suffix}`;
    },
    async createPortal() {
      return "https://billing.stripe.com/p/session/test";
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
    async updateSeats(input) {
      state.attempts += 1;
      if (state.fail > 0) {
        state.fail -= 1;
        throw new Error("Stripe is down");
      }
      seated.push(input);
    },
  };
  return { gateway, checkouts, seated, state };
}

// Signs people up and drives Better Auth's organisation endpoints.
function harness(app: ReturnType<typeof createApp>, suffix: string) {
  const ipBase = randomInt(1, 200);
  let index = 0;
  const users: string[] = [];
  async function request(path: string, body?: unknown, cookie?: string) {
    index += 1;
    return app.request(path, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        "content-type": "application/json",
        origin: base.APP_ORIGIN,
        [CLIENT_IP_HEADER]: `198.51.${100 + (index % 50)}.${ipBase}`,
        ...(cookie ? { cookie } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }
  async function ok(path: string, body: unknown, cookie: string) {
    const response = await request(path, body, cookie);
    assert.equal(response.status, 200, await response.clone().text());
    return response.json();
  }
  async function signup(name: string) {
    const email = `${name}-${suffix}@example.com`;
    const response = await request("/api/auth/sign-up/email", {
      email,
      name,
      password: "correct-horse-battery-staple",
    });
    assert.equal(response.status, 200, await response.clone().text());
    const result = await response.json();
    users.push(result.user.id);
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    return { id: result.user.id as string, email, cookie };
  }
  return { request, ok, signup, users };
}

type Delivery = {
  organizationId: string;
  quantity: number;
  // Tells one subscription (and its customer and item) from another.
  key?: string;
  priceId?: string;
  // Lists an add-on item before the plan's item.
  addOn?: boolean;
  // Stamped with the same second as the event before it.
  sameSecond?: boolean;
  status?: string;
};
// Signs and posts customer.subscription.updated events built from the
// seats fixture.
function deliverer(
  app: ReturnType<typeof createApp>,
  suffix: string,
  events: string[],
) {
  let created = 1793520101;
  return async function deliver(delivery: Delivery) {
    const tag = delivery.key ? `${delivery.key}_${suffix}` : suffix;
    const event = JSON.parse(
      readFileSync(
        new URL(
          "../fixtures/stripe/customer.subscription.updated.seats.json",
          import.meta.url,
        ),
        "utf8",
      )
        .replaceAll("{{suffix}}", tag)
        .replaceAll("{{organizationId}}", delivery.organizationId)
        .replaceAll("{{userId}}", ""),
    );
    if (!delivery.sameSecond) created += 10;
    event.id = `evt_seats_${events.length}_${suffix}`;
    event.created = created;
    const items = event.data.object.items.data;
    items[0].quantity = delivery.quantity;
    if (delivery.priceId) items[0].price.id = delivery.priceId;
    if (delivery.status) event.data.object.status = delivery.status;
    if (delivery.addOn)
      items.unshift({
        ...structuredClone(items[0]),
        id: `si_addon_${tag}`,
        quantity: 3,
        price: { ...items[0].price, id: "price_addon_test" },
      });
    const payload = JSON.stringify(event);
    events.push(event.id);
    const response = await app.request("/api/billing/webhook", {
      method: "POST",
      headers: { "stripe-signature": sign(payload) },
      body: payload,
    });
    assert.equal(response.status, 200, await response.clone().text());
  };
}

async function latestChange(db: Database, organizationId: string) {
  const [row] = await db
    .select()
    .from(schema.seatChanges)
    .where(eq(schema.seatChanges.organizationId, organizationId))
    .orderBy(desc(schema.seatChanges.createdAt), desc(schema.seatChanges.id))
    .limit(1);
  return row;
}
// Moves an organisation's seat changes into the past, as if the sweep ran
// later.
async function age(db: Database, organizationId: string, minutes: number) {
  await db
    .update(schema.seatChanges)
    .set({
      createdAt: sql`${schema.seatChanges.createdAt} - make_interval(mins => ${minutes})`,
    })
    .where(eq(schema.seatChanges.organizationId, organizationId));
}
async function verify(db: Database, id: string) {
  await db
    .update(schema.user)
    .set({ emailVerified: true })
    .where(eq(schema.user.id, id));
}

test("a per-seat plan follows members through Stripe, and full plans refuse invitations", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const env = readEnvironment({ ...base, ...keys });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const suffix = crypto.randomUUID().replaceAll("-", "");
  const { gateway, checkouts, seated, state } = fakeGateway(suffix);
  const billing = createBilling(db, env, { gateway });
  const auth = createAuth(db, env, undefined, undefined, undefined, {
    seats: billing.seats,
  });
  const app = createApp(db, auth, env, undefined, billing);
  const { request, ok, signup, users } = harness(app, suffix);
  const orgs: string[] = [];
  const events: string[] = [];
  const deliver = deliverer(app, suffix, events);
  try {
    const owner = await signup("owner");
    const first = await signup("first");
    const second = await signup("second");
    await verify(db, first.id);
    await verify(db, second.id);
    const org = await ok(
      "/api/auth/organization/create",
      { name: "Osprey", slug: `osprey-${suffix}` },
      owner.cookie,
    );
    orgs.push(org.id);
    const organizationId = org.id as string;
    const billingPath = `/api/organizations/${org.id}/billing`;
    // The seat summary, with the time of the last change left out.
    const summary = async () => {
      const { seats } = await ok(billingPath, undefined, owner.cookie);
      if (seats.lastChange) delete seats.lastChange.at;
      return seats;
    };
    // Creating the organisation recorded its first member.
    const founded = { seats: 1, state: "recorded" };

    // Free has one seat, the owner's: an invitation is refused with the way
    // to upgrade.
    assert.deepEqual(await summary(), {
      pricing: "flat",
      used: 1,
      invited: 0,
      limit: 1,
      enforced: true,
      paid: null,
      gaveUp: false,
      lastChange: founded,
    });
    const refused = await request(
      "/api/auth/organization/invite-member",
      { organizationId, email: first.email, role: "member" },
      owner.cookie,
    );
    assert.equal(refused.status, 403);
    const body = await refused.json();
    assert.equal(body.code, seatLimitCode);
    assert.match(body.message, /Free includes 1 seat/);
    assert.match(body.message, /Upgrade to Pro in Billing/);

    // Team is per seat: Checkout asks for a seat per member.
    await ok(`${billingPath}/checkout`, { plan: "team" }, owner.cookie);
    assert.equal(checkouts[0]?.priceId, "price_team_test");
    assert.equal(checkouts[0]?.quantity, 1);
    await deliver({ organizationId, quantity: 1 });
    assert.deepEqual(await summary(), {
      pricing: "perSeat",
      used: 1,
      invited: 0,
      limit: 100,
      enforced: true,
      paid: 1,
      gaveUp: false,
      lastChange: founded,
    });

    // A member joins: billing asks Stripe for one more seat, prorated, and
    // Billing shows the confirmed count once the webhook lands.
    const invitation = await ok(
      "/api/auth/organization/invite-member",
      { organizationId, email: first.email, role: "member" },
      owner.cookie,
    );
    assert.equal((await summary()).invited, 1);
    await ok(
      "/api/auth/organization/accept-invitation",
      { invitationId: invitation.id },
      first.cookie,
    );
    assert.deepEqual(seated, [
      {
        subscriptionId: `sub_${suffix}`,
        itemId: `si_${suffix}`,
        priceId: "price_team_test",
        quantity: 2,
        invoiceNow: false,
        idempotencyKey: seated[0]?.idempotencyKey,
      },
    ]);
    assert.match(seated[0]?.idempotencyKey ?? "", /^seats-/);
    const pending = await summary();
    assert.equal(pending.used, 2);
    assert.equal(pending.invited, 0);
    assert.equal(pending.paid, 1); // Only the webhook changes what's paid.
    assert.equal(pending.lastChange.seats, 2);
    assert.equal(pending.lastChange.state, "requested");
    await deliver({ organizationId, quantity: 2 });
    assert.equal((await summary()).paid, 2);
    // An older event stamped with the same second arrives late and is
    // applied: the webhook stays the truth. The sweep sees the stored count
    // is off once the request is 15 minutes old, and sends it again.
    await deliver({ organizationId, quantity: 1, sameSecond: true });
    assert.equal((await summary()).paid, 1);
    assert.equal(await billing.seats.reconcile(), 0);
    await age(db, organizationId, 16);
    assert.equal(await billing.seats.reconcile(), 1);
    assert.equal(seated.at(-1)?.quantity, 2);
    await deliver({ organizationId, quantity: 2 });
    assert.equal((await summary()).paid, 2);

    // Leaving asks for one fewer.
    await ok("/api/auth/organization/leave", { organizationId }, first.cookie);
    assert.equal(seated.at(-1)?.quantity, 1);
    assert.equal((await latestChange(db, org.id))?.reason, "member_removed");
    await deliver({ organizationId, quantity: 1 });

    // Stripe failing doesn't stop the join. The sweep waits before sending
    // the count again, then leaves it alone while the webhook is on its way,
    // and sends it again if the webhook never comes.
    const again = await ok(
      "/api/auth/organization/invite-member",
      { organizationId, email: second.email, role: "member" },
      owner.cookie,
    );
    state.fail = 1;
    await ok(
      "/api/auth/organization/accept-invitation",
      { invitationId: again.id },
      second.cookie,
    );
    assert.equal((await latestChange(db, org.id))?.state, "failed");
    const before = seated.length;
    assert.equal(await billing.seats.reconcile(), 0);
    await age(db, organizationId, 16);
    assert.equal(await billing.seats.reconcile(), 1);
    assert.equal(seated.length, before + 1);
    assert.equal(seated.at(-1)?.quantity, 2);
    assert.equal((await latestChange(db, org.id))?.reason, "reconcile");
    assert.equal(await billing.seats.reconcile(), 0);
    await age(db, organizationId, 16);
    assert.equal(await billing.seats.reconcile(), 1);
    // The plan's item is found among others, and only it is read.
    await deliver({ organizationId, quantity: 2, addOn: true });
    assert.equal((await summary()).paid, 2);
    const [stored] = await db
      .select()
      .from(schema.subscriptions)
      .where(eq(schema.subscriptions.id, `sub_${suffix}`));
    assert.equal(stored?.stripeItemId, `si_${suffix}`);
    assert.equal(stored?.plan, "team");
    assert.equal(await billing.seats.reconcile(), 0);

    // An owner removing a member asks for one fewer on the plan's item.
    const [secondMember] = await db
      .select({ id: schema.member.id })
      .from(schema.member)
      .where(eq(schema.member.userId, second.id));
    await ok(
      "/api/auth/organization/remove-member",
      { organizationId, memberIdOrEmail: secondMember?.id },
      owner.cookie,
    );
    assert.equal(seated.at(-1)?.quantity, 1);
    assert.equal(seated.at(-1)?.itemId, `si_${suffix}`);
    assert.equal(seated.at(-1)?.invoiceNow, false);

    // On a yearly price a seat added is invoiced now, not at a renewal up
    // to a year away (PRD 125).
    await deliver({ organizationId, quantity: 1 });
    await db
      .update(schema.subscriptions)
      .set({ priceInterval: "year", priceIntervalCount: 1 })
      .where(eq(schema.subscriptions.id, `sub_${suffix}`));
    const rejoin = await ok(
      "/api/auth/organization/invite-member",
      { organizationId, email: second.email, role: "member" },
      owner.cookie,
    );
    await ok(
      "/api/auth/organization/accept-invitation",
      { invitationId: rejoin.id },
      second.cookie,
    );
    assert.equal(seated.at(-1)?.quantity, 2);
    assert.equal(seated.at(-1)?.invoiceNow, true);
  } finally {
    for (const id of orgs)
      await db
        .delete(schema.organization)
        .where(eq(schema.organization.id, id));
    if (events.length)
      await db
        .delete(schema.billingEvents)
        .where(inArray(schema.billingEvents.id, events));
    for (const id of users)
      await db.delete(schema.user).where(eq(schema.user.id, id));
    await pool.end();
  }
});

test("seats leave other prices alone, back off from failures and hold the plan's limit", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const env = readEnvironment({ ...base, ...keys });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const suffix = crypto.randomUUID().replaceAll("-", "");
  const { gateway, seated, state } = fakeGateway(suffix);
  const billing = createBilling(db, env, { gateway });
  const auth = createAuth(db, env, undefined, undefined, undefined, {
    seats: billing.seats,
  });
  const app = createApp(db, auth, env, undefined, billing);
  const { request, ok, signup, users } = harness(app, suffix);
  const orgs: string[] = [];
  const events: string[] = [];
  const deliver = deliverer(app, suffix, events);
  try {
    const owner = await signup("owner");
    const guest = await signup("guest");
    const late = await signup("late");
    await verify(db, guest.id);
    const org = await ok(
      "/api/auth/organization/create",
      { name: "Kestrel", slug: `kestrel-${suffix}` },
      owner.cookie,
    );
    orgs.push(org.id);
    const organizationId = org.id as string;
    const seats = async () =>
      (
        await ok(
          `/api/organizations/${org.id}/billing`,
          undefined,
          owner.cookie,
        )
      ).seats;

    // An invitation sent before limits applied is still accepted, though
    // Free's one seat is taken. New ones are refused.
    const grandfathered = `inv_${suffix}`;
    await db.insert(schema.invitation).values({
      id: grandfathered,
      organizationId,
      email: guest.email,
      role: "member",
      status: "pending",
      expiresAt: new Date(Date.now() + 86_400_000),
      inviterId: owner.id,
    });
    await ok(
      "/api/auth/organization/accept-invitation",
      { invitationId: grandfathered },
      guest.cookie,
    );
    const refused = await request(
      "/api/auth/organization/invite-member",
      { organizationId, email: late.email, role: "member" },
      owner.cookie,
    );
    assert.equal(refused.status, 403);

    // A subscriber on the older flat Team price keeps Team, but billing
    // never changes its quantity and shows it as flat.
    await deliver({
      organizationId,
      key: "legacy",
      priceId: "price_team_legacy",
      quantity: 5,
    });
    const legacy = await seats();
    assert.equal(legacy.pricing, "flat");
    assert.equal(legacy.paid, null);
    assert.equal(legacy.limit, 100);
    assert.deepEqual(
      await billing.seats.memberChanged(organizationId, "member_added"),
      { seats: 2, state: "recorded" },
    );
    assert.equal(await billing.seats.reconcile(), 0);
    assert.equal(state.attempts, 0);

    // Switched to Pro in the portal with the seats carried over: the sweep
    // sets the flat price back to one seat.
    await deliver({
      organizationId,
      key: "legacy",
      priceId: "price_pro_test",
      quantity: 5,
    });
    assert.equal(await billing.seats.reconcile(), 1);
    assert.deepEqual(seated, [
      {
        subscriptionId: `sub_legacy_${suffix}`,
        itemId: `si_legacy_${suffix}`,
        priceId: "price_pro_test",
        quantity: 1,
        invoiceNow: false,
        idempotencyKey: seated[0]?.idempotencyKey,
      },
    ]);
    assert.equal(await billing.seats.reconcile(), 0);

    // Stripe keeps refusing: the sweep waits longer after each failure and
    // gives up after eight in a row, until a member change gets through.
    state.fail = Number.POSITIVE_INFINITY;
    await age(db, organizationId, 16);
    assert.equal(await billing.seats.reconcile(), 0);
    assert.equal(state.attempts, 2);
    assert.equal((await latestChange(db, organizationId))?.state, "failed");
    await age(db, organizationId, 10);
    assert.equal(await billing.seats.reconcile(), 0);
    assert.equal(state.attempts, 2); // 10 minutes is too soon after one.
    await age(db, organizationId, 6);
    await billing.seats.reconcile();
    assert.equal(state.attempts, 3);
    await age(db, organizationId, 20);
    await billing.seats.reconcile();
    assert.equal(state.attempts, 3); // Two in a row wait 30 minutes.
    await db.insert(schema.seatChanges).values(
      Array.from({ length: 6 }, (_, index) => ({
        id: `failed_${index}_${suffix}`,
        organizationId,
        seats: 1,
        reason: "reconcile",
        state: "failed",
        subscriptionId: `sub_legacy_${suffix}`,
      })),
    );
    await age(db, organizationId, 60 * 24 * 30);
    assert.equal(await billing.seats.reconcile(), 0);
    assert.equal(state.attempts, 3);
    assert.equal((await seats()).gaveUp, true);
    state.fail = 0;
    assert.deepEqual(
      await billing.seats.memberChanged(organizationId, "member_added"),
      { seats: 1, state: "requested" },
    );
    assert.equal((await seats()).gaveUp, false);

    // Pro has five seats: two members and three open invitations fill them.
    // A fourth invitation slipped past the first check at the same moment:
    // whichever confirm runs first cancels it, and its own confirm refuses.
    const invitations = Array.from({ length: 4 }, (_, index) => ({
      id: `inv_${index}_${suffix}`,
      organizationId,
      email: `invitee-${index}-${suffix}@example.com`,
      role: "member",
      status: "pending",
      expiresAt: new Date(Date.now() + 86_400_000),
      createdAt: new Date(Date.now() + index),
      inviterId: owner.id,
    }));
    await db.insert(schema.invitation).values(invitations);
    const status = async (id: string) =>
      (
        await db
          .select({ status: schema.invitation.status })
          .from(schema.invitation)
          .where(eq(schema.invitation.id, id))
      )[0]?.status;
    assert.deepEqual(
      await billing.seats.confirmInvite(organizationId, `inv_0_${suffix}`),
      { ok: true },
    );
    assert.equal(await status(`inv_3_${suffix}`), "canceled");
    const extra = await billing.seats.confirmInvite(
      organizationId,
      `inv_3_${suffix}`,
    );
    assert.equal(extra.ok, false);
    assert.match(extra.ok ? "" : extra.message, /Pro includes 5 seats/);
    for (const invitation of invitations.slice(0, 3))
      assert.deepEqual(
        await billing.seats.confirmInvite(organizationId, invitation.id),
        { ok: true },
      );
    assert.equal((await seats()).invited, 3);

    // Cancelling drops the organisation to Free's one seat: the open
    // invitations it has no seat for are cancelled.
    await deliver({
      organizationId,
      key: "legacy",
      priceId: "price_pro_test",
      quantity: 1,
      status: "canceled",
    });
    assert.equal((await seats()).invited, 0);
    assert.equal(await status(`inv_0_${suffix}`), "canceled");

    // Checkout for a per-seat plan is refused past its cap.
    const crowd = await signup("crowd");
    const crowded = await ok(
      "/api/auth/organization/create",
      { name: "Plover", slug: `plover-${suffix}` },
      crowd.cookie,
    );
    orgs.push(crowded.id);
    const extras = Array.from({ length: 100 }, (_, index) => ({
      id: `user_${index}_${suffix}`,
      name: `Member ${index}`,
      email: `member-${index}-${suffix}@example.com`,
    }));
    await db.insert(schema.user).values(extras);
    users.push(...extras.map((user) => user.id));
    await db.insert(schema.member).values(
      extras.map((user) => ({
        id: `member_${user.id}`,
        organizationId: crowded.id,
        userId: user.id,
      })),
    );
    const capped = await request(
      `/api/organizations/${crowded.id}/billing/checkout`,
      { plan: "team" },
      crowd.cookie,
    );
    assert.equal(capped.status, 409);
    assert.match(
      (await capped.json()).error.message,
      /Team bills up to 100 seats, and this organisation has 101 members/,
    );
  } finally {
    for (const id of orgs)
      await db
        .delete(schema.organization)
        .where(eq(schema.organization.id, id));
    if (events.length)
      await db
        .delete(schema.billingEvents)
        .where(inArray(schema.billingEvents.id, events));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});

test("without Stripe keys seat changes are recorded and nothing calls Stripe", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const env = readEnvironment({
    ...base,
    STRIPE_SECRET_KEY: "",
    STRIPE_WEBHOOK_SECRET: "",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const suffix = crypto.randomUUID().replaceAll("-", "");
  const billing = createBilling(db, env);
  const app = createApp(
    db,
    createAuth(db, env, undefined, undefined, undefined, {
      seats: billing.seats,
    }),
    env,
    undefined,
    billing,
  );
  const { ok, signup, users } = harness(app, suffix);
  const orgs: string[] = [];
  try {
    const owner = await signup("owner");
    const member = await signup("member");
    await verify(db, member.id);
    const org = await ok(
      "/api/auth/organization/create",
      { name: "Heron", slug: `heron-${suffix}` },
      owner.cookie,
    );
    orgs.push(org.id);
    // No plan can be bought, so Free's one seat doesn't hold anyone back.
    const invitation = await ok(
      "/api/auth/organization/invite-member",
      { organizationId: org.id, email: member.email, role: "member" },
      owner.cookie,
    );
    await ok(
      "/api/auth/organization/accept-invitation",
      { invitationId: invitation.id },
      member.cookie,
    );
    const { seats } = await ok(
      `/api/organizations/${org.id}/billing`,
      undefined,
      owner.cookie,
    );
    assert.equal(seats.enforced, false);
    assert.equal(seats.used, 2);
    assert.equal(seats.lastChange.state, "recorded");

    // A per-seat subscription billed for the wrong count, and a gateway
    // that records every call: with billing off, a member change and the
    // sweep record the count and call nothing.
    await db.insert(schema.subscriptions).values({
      id: `sub_off_${suffix}`,
      organizationId: org.id,
      stripeCustomerId: `cus_off_${suffix}`,
      stripePriceId: "price_team_test",
      plan: "team",
      status: "active",
      stripeItemId: `si_off_${suffix}`,
      quantity: 1,
      stripeEventAt: new Date(),
    });
    const calls: string[] = [];
    const record = (name: string) => async (): Promise<never> => {
      calls.push(name);
      throw new Error(`${name} was called`);
    };
    const seatsOff = createSeats(db, {
      enabled: false,
      gateway: {
        createCustomer: record("createCustomer"),
        createCheckout: record("createCheckout"),
        createPortal: record("createPortal"),
        listInvoices: record("listInvoices"),
        findInvoiceForPayment: record("findInvoiceForPayment"),
        invoicePromotionCodes: record("invoicePromotionCodes"),
        updateSeats: record("updateSeats"),
      },
      prices: {
        pro: { month: ["price_pro_test"], year: [] },
        team: { month: ["price_team_test"], year: [] },
      },
    });
    assert.deepEqual(await seatsOff.memberChanged(org.id, "member_added"), {
      seats: 2,
      state: "recorded",
    });
    assert.equal(await seatsOff.reconcile(), 0);
    assert.deepEqual(calls, []);
    const rows = await db
      .select()
      .from(schema.seatChanges)
      .where(eq(schema.seatChanges.organizationId, org.id))
      .orderBy(schema.seatChanges.createdAt);
    assert.deepEqual(
      rows.map(({ seats, reason, state, subscriptionId }) => ({
        seats,
        reason,
        state,
        subscriptionId,
      })),
      [
        { seats: 1, subscriptionId: null },
        { seats: 2, subscriptionId: null },
        { seats: 2, subscriptionId: `sub_off_${suffix}` },
      ].map((row) => ({ ...row, reason: "member_added", state: "recorded" })),
    );
  } finally {
    for (const id of orgs)
      await db
        .delete(schema.organization)
        .where(eq(schema.organization.id, id));
    for (const id of users)
      await db.delete(schema.user).where(eq(schema.user.id, id));
    await pool.end();
  }
});
