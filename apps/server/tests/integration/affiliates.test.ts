import assert from "node:assert/strict";
import { createHmac, randomInt } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  type AffiliateTerms,
  affiliateTerms,
  type Commission,
} from "@repo/contracts";
import { createDatabase, eq, inArray, schema, sql } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { addMonths } from "../../src/modules/affiliates/commissions.js";
import { createAffiliates } from "../../src/modules/affiliates/service.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { createBilling } from "../../src/modules/billing/service.js";
import type { BillingGateway } from "../../src/modules/billing/stripe.js";

const webhookSecret = "whsec_starter_affiliates_test";
const readToken = "affiliates-read-token-for-tests-0123456789";
const day = 86_400_000;
function sign(payload: string) {
  const timestamp = Math.floor(Date.now() / 1000);
  const digest = createHmac("sha256", webhookSecret)
    .update(`${timestamp}.${payload}`)
    .digest("hex");
  return `t=${timestamp},v1=${digest}`;
}

test("affiliates refer, earn, get approved and get paid", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    STRIPE_SECRET_KEY: "sk_test_starter_affiliates",
    STRIPE_WEBHOOK_SECRET: webhookSecret,
    STRIPE_PRICE_PRO: "price_pro_test",
    STRIPE_PRICE_TEAM: "price_team_test",
    AFFILIATES_READ_TOKEN: readToken,
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const suffix = crypto.randomUUID().replaceAll("-", "");
  // The first invoice is paid at start; the clock moves on from there.
  const start = new Date(Date.UTC(2026, 8, 10, 12));
  let clock = new Date(start.getTime() + 60 * 60 * 1000);
  const terms: AffiliateTerms = {
    ...affiliateTerms,
    commissionPercent: 20,
    commissionMonths: 12,
    cookieDays: 60,
    refundWindowDays: 30,
    payoutMinimums: { usd: 1500 },
  };
  const captured: {
    event: string;
    userId: string;
    affiliateId?: string;
    amount?: number;
  }[] = [];
  const analytics = {
    capture(
      event: string,
      userId: string,
      properties?: { affiliateId?: string; amount?: number },
    ) {
      captured.push({ event, userId, ...properties });
    },
    identify() {},
    async shutdown() {},
  };
  const paymentInvoices = new Map<string, string>();
  const customers = new Map<string, string>();
  const gateway: BillingGateway = {
    async createCustomer() {
      throw new Error("not used");
    },
    async createCheckout() {
      throw new Error("not used");
    },
    async createPortal() {
      throw new Error("not used");
    },
    async listInvoices() {
      return [];
    },
    async findInvoiceForPayment(paymentIntentId) {
      return paymentInvoices.get(paymentIntentId) ?? null;
    },
    async invoicePromotionCodes() {
      return [];
    },
  };
  const logged: unknown[][] = [];
  const logger = {
    warn() {},
    error(...args: unknown[]) {
      logged.push(args);
    },
  };
  const affiliates = createAffiliates(db, env, {
    terms,
    analytics,
    logger,
    now: () => clock,
  });
  const billing = createBilling(db, env, {
    analytics,
    gateway,
    hooks: affiliates.hooks,
  });
  const auth = createAuth(db, env, analytics);
  const app = createApp(db, auth, env, undefined, billing, affiliates);
  const users: string[] = [];
  const orgs: string[] = [];
  const events: string[] = [];
  const invoices: string[] = [];
  const affiliateIds: string[] = [];
  const ipBase = randomInt(1, 200);
  let signups = 0;

  async function signup(
    name: string,
    extra: { cookie?: string; body?: Record<string, unknown> } = {},
  ) {
    const response = await app.request("/api/auth/sign-up/email", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        [CLIENT_IP_HEADER]: `203.0.113.${(ipBase + signups++) % 250}`,
        ...(extra.cookie ? { cookie: extra.cookie } : {}),
      },
      body: JSON.stringify({
        email: `${name}-${suffix}@example.com`,
        name,
        password: "correct-horse-battery-staple",
        ...extra.body,
      }),
    });
    return response;
  }
  async function account(name: string, cookie?: string) {
    const response = await signup(name, { cookie });
    assert.equal(response.status, 200, await response.clone().text());
    const result = await response.json();
    users.push(result.user.id);
    const session = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(session);
    return { id: result.user.id as string, name, cookie: session };
  }
  function call(
    path: string,
    options: {
      cookie?: string;
      body?: unknown;
      method?: string;
      token?: string;
      authorization?: string;
    } = {},
  ) {
    const method =
      options.method ?? (options.body === undefined ? "GET" : "POST");
    return app.request(path, {
      method,
      headers: {
        origin: env.APP_ORIGIN,
        "content-type": "application/json",
        ...(options.cookie ? { cookie: options.cookie } : {}),
        ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
        ...(options.authorization
          ? { authorization: options.authorization }
          : {}),
      },
      ...(options.body === undefined
        ? {}
        : { body: JSON.stringify(options.body) }),
    });
  }
  async function ok<T = Record<string, unknown>>(
    response: Response,
    status = 200,
  ): Promise<T> {
    assert.equal(response.status, status, await response.clone().text());
    return response.json() as Promise<T>;
  }
  async function createOrganization(name: string, cookie: string) {
    const org = await ok<{ id: string }>(
      await call("/api/auth/organization/create", {
        cookie,
        body: { name, slug: `${name.toLowerCase()}-${suffix}` },
      }),
    );
    orgs.push(org.id);
    return org.id;
  }
  async function referralOf(organizationId: string) {
    const [row] = await db
      .select()
      .from(schema.affiliateReferrals)
      .where(eq(schema.affiliateReferrals.organizationId, organizationId));
    return row ?? null;
  }
  const fixture = (name: string) =>
    JSON.parse(
      readFileSync(
        new URL(`../fixtures/stripe/${name}.json`, import.meta.url),
        "utf8",
      ).replaceAll("{{suffix}}", suffix),
    );
  function invoicePaid(
    key: string,
    organizationId: string,
    paidAt: Date,
    amounts: { paid: number; tax: number },
  ) {
    const event = fixture("invoice.paid");
    const invoice = event.data.object;
    event.id = `evt_invoice_paid_${key}_${suffix}`;
    invoice.id = `in_${key}_${suffix}`;
    invoices.push(invoice.id);
    invoice.amount_due = amounts.paid;
    invoice.amount_paid = amounts.paid;
    invoice.subtotal = amounts.paid - amounts.tax;
    invoice.total = amounts.paid;
    invoice.total_taxes = [
      {
        amount: amounts.tax,
        tax_behavior: "exclusive",
        tax_rate_details: null,
        taxability_reason: "standard_rated",
        taxable_amount: amounts.paid - amounts.tax,
        type: "tax_rate_details",
      },
    ];
    // One Stripe customer per organisation, as checkout makes them.
    invoice.customer = `cus_${organizationId}`;
    invoice.parent.subscription_details.metadata.organizationId =
      organizationId;
    customers.set(invoice.id, invoice.customer);
    invoice.status_transitions.paid_at = Math.floor(paidAt.getTime() / 1000);
    return { payload: JSON.stringify(event), invoiceId: invoice.id as string };
  }
  function chargeRefunded(
    key: string,
    invoiceId: string,
    amount: number,
    refunded: number,
  ) {
    const event = fixture("charge.refunded");
    const charge = event.data.object;
    event.id = `evt_charge_refunded_${key}_${suffix}`;
    charge.id = `ch_${invoiceId}`;
    charge.customer = customers.get(invoiceId);
    charge.payment_intent = `pi_${invoiceId}`;
    charge.amount = amount;
    charge.amount_captured = amount;
    charge.amount_refunded = refunded;
    charge.refunded = refunded >= amount;
    paymentInvoices.set(charge.payment_intent, invoiceId);
    return JSON.stringify(event);
  }
  function disputeClosed(
    key: string,
    invoiceId: string,
    amount: number,
    status: "lost" | "won",
  ) {
    const event = fixture("charge.dispute.closed");
    const dispute = event.data.object;
    event.id = `evt_dispute_closed_${key}_${suffix}`;
    dispute.id = `dp_${key}_${suffix}`;
    dispute.charge = `ch_${invoiceId}`;
    dispute.payment_intent = `pi_${invoiceId}`;
    dispute.amount = amount;
    dispute.status = status;
    paymentInvoices.set(dispute.payment_intent, invoiceId);
    return JSON.stringify(event);
  }
  async function deliver(payload: string) {
    events.push(JSON.parse(payload).id);
    const response = await app.request("/api/billing/webhook", {
      method: "POST",
      headers: { "stripe-signature": sign(payload) },
      body: payload,
    });
    return ok<{ duplicate: boolean }>(response);
  }
  async function commissionFor(invoiceId: string) {
    const rows = await db
      .select()
      .from(schema.affiliateCommissions)
      .where(eq(schema.affiliateCommissions.invoiceId, invoiceId));
    return rows;
  }
  async function visit(code: string, cookie?: string) {
    const response = await app.request("/api/affiliates/visits", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(cookie ? { cookie } : {}),
      },
      body: JSON.stringify({ code }),
    });
    const body = await ok<{ accepted: boolean }>(response);
    return {
      accepted: body.accepted,
      setCookie: response.headers.get("set-cookie"),
    };
  }

  try {
    const ada = await account("Ada");
    const bo = await account("Bo");
    const grace = await account("Grace");
    const outsider = await account("Outsider");
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, grace.id));
    // Admin changes need a passkey sign-in in the last 15 minutes.
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, grace.id));

    // Nobody can make themselves an admin through Better Auth.
    const escalated = await signup("Mallory", { body: { role: "admin" } });
    if (escalated.status === 200) users.push((await escalated.json()).user.id);
    else assert.equal(escalated.status, 400);
    const update = await call("/api/auth/update-user", {
      cookie: outsider.cookie,
      body: { role: "admin" },
    });
    assert.ok([200, 400].includes(update.status), await update.text());
    const roles = await db
      .select({ role: schema.user.role })
      .from(schema.user)
      .where(
        inArray(
          schema.user.id,
          users.filter((id) => id !== grace.id),
        ),
      );
    assert.ok(roles.every((row) => row.role === "user"));

    // Anyone signed in can read the terms and apply.
    assert.equal((await call("/api/affiliates/me")).status, 401);
    const before = await ok<{ terms: AffiliateTerms; affiliate: null }>(
      await call("/api/affiliates/me", { cookie: ada.cookie }),
    );
    assert.equal(before.affiliate, null);
    assert.equal(before.terms.commissionPercent, 20);
    const application = {
      website: "https://ada.example.com",
      pitch: "I write about billing for small software teams.",
      payoutMethod: "wise",
      payoutDetails: "ada@example.com on Wise",
    };
    assert.equal(
      (
        await call("/api/affiliates/me", {
          cookie: ada.cookie,
          body: { ...application, pitch: "" },
        })
      ).status,
      400,
    );
    const applied = await ok<{ affiliate: { status: string; code: null } }>(
      await call("/api/affiliates/me", {
        cookie: ada.cookie,
        body: application,
      }),
      201,
    );
    assert.equal(applied.affiliate.status, "applied");
    assert.equal(applied.affiliate.code, null);
    assert.equal(
      (
        await call("/api/affiliates/me", {
          cookie: ada.cookie,
          body: application,
        })
      ).status,
      409,
    );
    await ok(
      await call("/api/affiliates/me", {
        cookie: bo.cookie,
        body: { ...application, website: "", payoutMethod: "paypal" },
      }),
      201,
    );

    // Admin routes: no session is 401, a non-admin is 403, and the read
    // token reads reports but changes nothing.
    const applicationsPath = "/api/admin/affiliates/applications";
    assert.equal((await call(applicationsPath)).status, 401);
    assert.equal(
      (await call(applicationsPath, { cookie: outsider.cookie })).status,
      403,
    );
    assert.equal(
      (await call(applicationsPath, { cookie: ada.cookie })).status,
      403,
    );
    assert.equal(
      (await call(applicationsPath, { token: "wrong-token" })).status,
      401,
    );
    assert.equal(
      (await call(applicationsPath, { token: `${readToken}x` })).status,
      401,
    );
    // HTTP Basic auth in front of a staging site isn't a token attempt, so
    // an admin's session still works behind it.
    const basic = "Basic dXNlcjpzdGFnaW5nLXBhc3N3b3Jk";
    assert.equal(
      (
        await call(applicationsPath, {
          cookie: grace.cookie,
          authorization: basic,
        })
      ).status,
      200,
    );
    assert.equal(
      (await call(applicationsPath, { authorization: basic })).status,
      401,
    );
    const waiting = await ok<{
      applications: { id: string; userId: string; status: string }[];
    }>(await call(applicationsPath, { token: readToken }));
    const adaApplication = waiting.applications.find(
      (row) => row.userId === ada.id,
    );
    const boApplication = waiting.applications.find(
      (row) => row.userId === bo.id,
    );
    assert.ok(adaApplication && boApplication);
    affiliateIds.push(adaApplication.id, boApplication.id);
    assert.ok(!("payoutDetails" in adaApplication));
    const decide = (id: string, decision: string, options = {}) =>
      call(`/api/admin/affiliates/${id}/decision`, {
        body: { decision },
        ...options,
      });
    assert.equal(
      (await decide(adaApplication.id, "approve", { token: readToken })).status,
      403,
    );
    assert.equal(
      (await decide(adaApplication.id, "approve", { cookie: outsider.cookie }))
        .status,
      403,
    );
    assert.equal((await decide(adaApplication.id, "approve")).status, 401);
    assert.equal(
      (await decide(adaApplication.id, "suspend", { cookie: grace.cookie }))
        .status,
      409,
    );
    const approved = await ok<{ code: string; link: string; status: string }>(
      await decide(adaApplication.id, "approve", { cookie: grace.cookie }),
    );
    assert.equal(approved.status, "approved");
    assert.match(approved.code, /^ada-[a-f0-9]{6}$/);
    assert.equal(approved.link, `http://localhost:4300/?ref=${approved.code}`);
    const boApproved = await ok<{ code: string }>(
      await decide(boApplication.id, "approve", { cookie: grace.cookie }),
    );
    const adaCode = approved.code;
    for (const path of [
      `/api/admin/affiliates/${adaApplication.id}/payout-details`,
      "/api/admin/affiliates/commissions",
      "/api/admin/affiliates/payouts",
    ]) {
      assert.equal((await call(path, { token: readToken })).status, 403, path);
      assert.equal(
        (await call(path, { cookie: outsider.cookie })).status,
        403,
        path,
      );
    }
    assert.deepEqual(
      await ok(
        await call(
          `/api/admin/affiliates/${adaApplication.id}/payout-details`,
          {
            cookie: grace.cookie,
          },
        ),
      ),
      { payoutMethod: "wise", payoutDetails: "ada@example.com on Wise" },
    );

    // A visit through a live link sets the cookie; anything else doesn't.
    assert.deepEqual(await visit("not-a-code"), {
      accepted: false,
      setCookie: null,
    });
    const first = await visit(adaCode.toUpperCase());
    assert.equal(first.accepted, true);
    assert.ok(first.setCookie);
    assert.match(first.setCookie, new RegExp(`^affiliate_ref=${adaCode};`));
    assert.match(first.setCookie, /Max-Age=5184000/);
    assert.match(first.setCookie, /HttpOnly/);
    assert.match(first.setCookie, /SameSite=Lax/);
    const referral = first.setCookie.split(";")[0] ?? "";
    // First touch wins: a later link doesn't replace a live cookie.
    const second = await visit(boApproved.code, referral);
    assert.deepEqual(second, { accepted: true, setCookie: null });

    // AC1: a visitor who arrives with a ref, signs up and creates an
    // organisation brings it to the affiliate.
    const lin = await account("Lin", referral);
    const linCookie = `${lin.cookie}; ${referral}`;
    const kestrel = await createOrganization("Kestrel", linCookie);
    const attributed = await referralOf(kestrel);
    assert.equal(attributed?.affiliateId, adaApplication.id);
    assert.equal(attributed?.source, "signup");
    assert.equal(attributed?.referredUserId, lin.id);
    // On another device, and with another affiliate's cookie, Lin's next
    // organisation still goes to the affiliate she signed up through.
    const harrier = await createOrganization(
      "Harrier",
      `${lin.cookie}; affiliate_ref=${boApproved.code}`,
    );
    assert.equal((await referralOf(harrier))?.affiliateId, adaApplication.id);
    // A stored attribution never changes.
    await affiliates.referrals.attributeOrganization(kestrel, lin.id, {
      code: boApproved.code,
      tag: null,
    });
    assert.equal((await referralOf(kestrel))?.affiliateId, adaApplication.id);
    // Someone who signed up without a link is attributed by the cookie.
    const noor = await account("Noor");
    const merlin = await createOrganization(
      "Merlin",
      `${noor.cookie}; affiliate_ref=${boApproved.code}`,
    );
    assert.equal((await referralOf(merlin))?.source, "cookie");
    assert.ok(
      captured.some(
        (entry) =>
          entry.event === "affiliate.referred_signup" &&
          entry.userId === lin.id &&
          entry.affiliateId === adaApplication.id,
      ),
    );

    // AC3: an affiliate's own organisation is attributed to nobody, through
    // their own cookie or by signing up through their own link.
    const own = await createOrganization(
      "Osprey",
      `${ada.cookie}; ${referral}`,
    );
    assert.equal(await referralOf(own), null);
    assert.equal(
      await affiliates.referrals.attributeOrganization(own, ada.id, {
        code: adaCode,
        tag: null,
      }),
      null,
    );
    assert.equal(await referralOf(own), null);
    const ownInvoice = invoicePaid("own", own, start, { paid: 5000, tax: 0 });
    await deliver(ownInvoice.payload);
    assert.equal((await commissionFor(ownInvoice.invoiceId)).length, 0);

    // AC2: a paid invoice writes one pending commission at the rate, on the
    // amount net of tax; a redelivery writes nothing.
    const a = invoicePaid("a", kestrel, start, { paid: 12000, tax: 2000 });
    assert.equal((await deliver(a.payload)).duplicate, false);
    assert.equal((await deliver(a.payload)).duplicate, true);
    const [earned, ...extra] = await commissionFor(a.invoiceId);
    assert.equal(extra.length, 0);
    assert.ok(earned);
    assert.equal(earned.affiliateId, adaApplication.id);
    assert.equal(earned.status, "pending");
    assert.equal(earned.base, 10000);
    assert.equal(earned.rateBasisPoints, 2000);
    assert.equal(earned.amount, 2000);
    assert.equal(earned.currency, "usd");
    assert.equal(earned.approvesAt.getTime(), start.getTime() + 30 * day);
    assert.equal(
      captured.filter((entry) => entry.event === "affiliate.commission_earned")
        .length,
      1,
    );
    assert.equal(
      captured.filter(
        (entry) => entry.event === "affiliate.referred_subscription",
      ).length,
      1,
    );
    assert.equal(
      (await referralOf(kestrel))?.firstPaidAt?.getTime(),
      start.getTime(),
    );

    // A refund shrinks the commission by the refunded share, and a full
    // refund reverses it; an older event arriving late changes nothing.
    const b = invoicePaid("b", kestrel, new Date(start.getTime() + day), {
      paid: 6000,
      tax: 1000,
    });
    await deliver(b.payload);
    assert.equal((await commissionFor(b.invoiceId))[0]?.amount, 1000);
    await deliver(chargeRefunded("b1", b.invoiceId, 6000, 3000));
    let [refunded] = await commissionFor(b.invoiceId);
    assert.equal(refunded?.status, "pending");
    assert.equal(refunded?.amount, 500);
    assert.equal(refunded?.refunded, 3000);
    const full = chargeRefunded("b2", b.invoiceId, 6000, 6000);
    await deliver(full);
    assert.equal((await deliver(full)).duplicate, true);
    await deliver(chargeRefunded("b0", b.invoiceId, 6000, 1000));
    [refunded] = await commissionFor(b.invoiceId);
    assert.equal(refunded?.status, "reversed");
    assert.equal(refunded?.amount, 0);
    assert.equal(refunded?.refunded, 6000);
    assert.ok(refunded?.reversedAt);
    // A refunded charge that paid no invoice is ignored.
    const loose = fixture("charge.refunded");
    loose.id = `evt_charge_refunded_loose_${suffix}`;
    loose.data.object.payment_intent = `pi_loose_${suffix}`;
    await deliver(JSON.stringify(loose));

    // The affiliate's page shows the link, numbers and commissions.
    const page = await ok<{
      affiliate: { link: string; payoutDetails: string };
      stats: {
        visits: number;
        signups: number;
        customers: number;
        earnings: { currency: string; pending: number }[];
      };
      commissions: Commission[];
    }>(await call("/api/affiliates/me", { cookie: ada.cookie }));
    assert.equal(page.affiliate.link, approved.link);
    assert.equal(page.stats.visits, 1);
    assert.equal(page.stats.signups, 1);
    assert.equal(page.stats.customers, 1);
    assert.deepEqual(page.stats.earnings, [
      { currency: "usd", pending: 2000, approved: 0, paid: 0 },
    ]);
    assert.equal(page.commissions.length, 2);

    // AC4: once the refund window passes the commission is approved and the
    // month's export lists it.
    const september = await ok<{
      rows: { affiliate: { id: string }; owed: number; pending: number }[];
    }>(
      await call("/api/admin/affiliates/statements/2026-09", {
        token: readToken,
      }),
    );
    const adaSeptember = september.rows.find(
      (row) => row.affiliate.id === adaApplication.id,
    );
    assert.equal(adaSeptember?.owed, 0);
    assert.equal(adaSeptember?.pending, 2000);
    assert.equal(
      (
        await call("/api/admin/affiliates/statements/2026-13", {
          token: readToken,
        })
      ).status,
      400,
    );
    clock = new Date(start.getTime() + 31 * day);
    const [due] = await commissionFor(a.invoiceId);
    assert.equal(due?.status, "pending");
    const october = await ok<{
      closed: boolean;
      rows: {
        affiliate: { id: string; name: string };
        currency: string;
        owed: number;
        payable: boolean;
        commissions: Commission[];
      }[];
    }>(
      await call("/api/admin/affiliates/statements/2026-10", {
        cookie: grace.cookie,
      }),
    );
    assert.equal(october.closed, false);
    const adaOctober = october.rows.find(
      (row) => row.affiliate.id === adaApplication.id,
    );
    assert.equal(adaOctober?.owed, 2000);
    assert.equal(adaOctober?.payable, true);
    assert.deepEqual(
      adaOctober?.commissions.map((row) => [row.invoiceId, row.status]),
      [[a.invoiceId, "approved"]],
    );
    assert.equal(
      adaOctober?.commissions[0]?.approvedAt,
      new Date(start.getTime() + 30 * day).toISOString(),
    );
    const exported = await call(
      "/api/admin/affiliates/statements/2026-10/export",
      { token: readToken },
    );
    assert.equal(exported.status, 200);
    assert.match(exported.headers.get("content-type") ?? "", /^text\/csv/);
    const csv = await exported.text();
    const line = csv.split("\r\n").find((row) => row.includes(earned.id));
    assert.ok(line, csv);
    assert.ok(line.includes(a.invoiceId));
    assert.ok(line.includes(",USD,20.00,true,"));
    assert.ok(line.includes(",approved,"));
    const septemberCsv = await (
      await call("/api/admin/affiliates/statements/2026-09/export", {
        cookie: grace.cookie,
      })
    ).text();
    assert.ok(!septemberCsv.includes(earned.id));

    // AC5: recording the payout marks what it covers paid, with who and when.
    const payout = {
      affiliateId: adaApplication.id,
      month: "2026-10",
      currency: "usd",
      amount: 2000,
      method: "wise",
      reference: "Wise transfer 1001",
    };
    assert.equal(
      (
        await call("/api/admin/affiliates/payouts", {
          token: readToken,
          body: payout,
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await call("/api/admin/affiliates/payouts", {
          cookie: outsider.cookie,
          body: payout,
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await call("/api/admin/affiliates/payouts", {
          cookie: grace.cookie,
          body: { ...payout, amount: 2500 },
        })
      ).status,
      409,
    );
    assert.equal(
      (
        await call("/api/admin/affiliates/payouts", {
          cookie: grace.cookie,
          body: { ...payout, month: "2027-01" },
        })
      ).status,
      400,
    );
    const recorded = await ok<{
      id: string;
      amount: number;
      paidAt: string;
      recordedBy: { id: string; name: string };
      commissionIds: string[];
    }>(
      await call("/api/admin/affiliates/payouts", {
        cookie: grace.cookie,
        body: payout,
      }),
      201,
    );
    assert.equal(recorded.amount, 2000);
    assert.equal(recorded.paidAt, clock.toISOString());
    assert.deepEqual(recorded.recordedBy, { id: grace.id, name: "Grace" });
    assert.deepEqual(recorded.commissionIds, [earned.id]);
    const [paid] = await commissionFor(a.invoiceId);
    assert.equal(paid?.status, "paid");
    assert.equal(paid?.payoutId, recorded.id);
    assert.equal(paid?.paidAt?.toISOString(), clock.toISOString());
    const listed = await ok<{ commissions: Commission[] }>(
      await call(
        `/api/admin/affiliates/commissions?affiliateId=${adaApplication.id}&status=paid`,
        { cookie: grace.cookie },
      ),
    );
    assert.deepEqual(
      listed.commissions.map((row) => [row.id, row.paidBy]),
      [[earned.id, { id: grace.id, name: "Grace" }]],
    );
    assert.equal(
      (
        await call("/api/admin/affiliates/payouts", {
          cookie: grace.cookie,
          body: payout,
        })
      ).status,
      409,
    );
    const paidOctober = await ok<{
      rows: { affiliate: { id: string }; owed: number; paid: number }[];
    }>(
      await call("/api/admin/affiliates/statements/2026-10", {
        token: readToken,
      }),
    );
    const settled = paidOctober.rows.find(
      (row) => row.affiliate.id === adaApplication.id,
    );
    assert.equal(settled?.owed, 0);
    assert.equal(settled?.paid, 2000);
    const payouts = await ok<{ payouts: { id: string }[] }>(
      await call("/api/admin/affiliates/payouts?month=2026-10", {
        cookie: grace.cookie,
      }),
    );
    assert.ok(payouts.payouts.some((row) => row.id === recorded.id));
    const afterPayout = await ok<{
      stats: { earnings: { paid: number }[] };
      commissions: Commission[];
    }>(await call("/api/affiliates/me", { cookie: ada.cookie }));
    assert.equal(afterPayout.stats.earnings[0]?.paid, 2000);
    assert.deepEqual(
      afterPayout.commissions.find((row) => row.id === earned.id)?.paidBy,
      { id: grace.id, name: "Grace" },
    );

    // A refund or a lost chargeback after the payout is recorded but leaves
    // the commission paid.
    await deliver(chargeRefunded("a1", a.invoiceId, 12000, 3000));
    let [late] = await commissionFor(a.invoiceId);
    assert.equal(late?.status, "paid");
    assert.equal(late?.amount, 2000);
    assert.equal(late?.refunded, 3000);
    await deliver(disputeClosed("a", a.invoiceId, 9000, "lost"));
    [late] = await commissionFor(a.invoiceId);
    assert.equal(late?.status, "paid");
    assert.equal(late?.amount, 2000);
    assert.equal(late?.refunded, 3000);
    assert.equal(late?.disputed, 9000);
    const settledList = await ok<{ commissions: Commission[] }>(
      await call(
        `/api/admin/affiliates/commissions?affiliateId=${adaApplication.id}&status=paid`,
        { cookie: grace.cookie },
      ),
    );
    assert.equal(settledList.commissions[0]?.refunded, 12000);

    // Commissions stop after the configured months.
    const lastMonth = invoicePaid("m11", kestrel, addMonths(start, 11), {
      paid: 5000,
      tax: 0,
    });
    const anniversary = invoicePaid(
      "m12",
      kestrel,
      new Date(addMonths(start, 12).getTime() - 5000),
      { paid: 5000, tax: 0 },
    );
    await deliver(lastMonth.payload);
    await deliver(anniversary.payload);
    assert.equal((await commissionFor(lastMonth.invoiceId)).length, 1);
    assert.equal((await commissionFor(anniversary.invoiceId)).length, 0);

    // A suspended affiliate's link stops counting, and they earn nothing.
    await ok(
      await decide(boApplication.id, "suspend", { cookie: grace.cookie }),
    );
    assert.deepEqual(await visit(boApproved.code), {
      accepted: false,
      setCookie: null,
    });
    const suspended = invoicePaid("merlin", merlin, start, {
      paid: 5000,
      tax: 0,
    });
    await deliver(suspended.payload);
    assert.equal((await commissionFor(suspended.invoiceId)).length, 0);
    const list = await ok<{ affiliates: { id: string; status: string }[] }>(
      await call("/api/admin/affiliates", { token: readToken }),
    );
    assert.equal(
      list.affiliates.find((row) => row.id === boApplication.id)?.status,
      "suspended",
    );

    // A refund after the organisation was deleted still reverses the
    // commission, though the organisation's Stripe customer link is gone.
    const falcon = await createOrganization("Falcon", lin.cookie);
    const f = invoicePaid("falcon", falcon, new Date(start.getTime() + day), {
      paid: 5000,
      tax: 0,
    });
    await deliver(f.payload);
    assert.equal((await commissionFor(f.invoiceId))[0]?.status, "pending");
    await ok(
      await call("/api/auth/organization/delete", {
        cookie: lin.cookie,
        body: { organizationId: falcon },
      }),
    );
    await deliver(chargeRefunded("falcon", f.invoiceId, 5000, 5000));
    const [gone] = await commissionFor(f.invoiceId);
    assert.equal(gone?.status, "reversed");
    assert.equal(gone?.amount, 0);
    assert.equal(gone?.organizationId, null);

    // A refund Stripe delivers before the invoice's paid event still counts:
    // a partial one shrinks the commission, a full one reverses it.
    const paidAt = new Date(start.getTime() + 40 * day);
    const e1 = invoicePaid("e1", kestrel, paidAt, { paid: 10000, tax: 0 });
    await deliver(chargeRefunded("e1", e1.invoiceId, 10000, 2500));
    await deliver(e1.payload);
    const [shrunk] = await commissionFor(e1.invoiceId);
    assert.equal(shrunk?.status, "pending");
    assert.equal(shrunk?.earned, 2000);
    assert.equal(shrunk?.amount, 1500);
    assert.equal(shrunk?.refunded, 2500);
    const e2 = invoicePaid("e2", kestrel, paidAt, { paid: 10000, tax: 0 });
    await deliver(chargeRefunded("e2", e2.invoiceId, 10000, 10000));
    await deliver(e2.payload);
    const [reversedEarly] = await commissionFor(e2.invoiceId);
    assert.equal(reversedEarly?.status, "reversed");
    assert.equal(reversedEarly?.amount, 0);
    assert.ok(reversedEarly?.reversedAt);
    assert.deepEqual(
      await db
        .select()
        .from(schema.affiliateEarlyRefunds)
        .where(
          inArray(schema.affiliateEarlyRefunds.invoiceId, [
            e1.invoiceId,
            e2.invoiceId,
          ]),
        ),
      [],
    );
    // And when both arrive at once.
    const together = [1, 2, 3, 4, 5, 6].map((n) =>
      invoicePaid(`t${n}`, kestrel, paidAt, { paid: 10000, tax: 0 }),
    );
    await Promise.all(
      together.flatMap((invoice, n) => {
        const refund = chargeRefunded(`t${n}`, invoice.invoiceId, 10000, 5000);
        return n % 2
          ? [deliver(refund), deliver(invoice.payload)]
          : [deliver(invoice.payload), deliver(refund)];
      }),
    );
    for (const invoice of together)
      assert.equal(
        (await commissionFor(invoice.invoiceId))[0]?.amount,
        1000,
        invoice.invoiceId,
      );

    // Amounts past 2^31 fit.
    const big = invoicePaid("big", kestrel, paidAt, {
      paid: 3_000_000_000,
      tax: 0,
    });
    await deliver(big.payload);
    const [large] = await commissionFor(big.invoiceId);
    assert.equal(large?.amountPaid, 3_000_000_000);
    assert.equal(large?.amount, 600_000_000);

    // An error in the affiliate code skips the commission and is logged,
    // and billing's own work in the same event still commits.
    const refused = invoicePaid("refused", kestrel, paidAt, {
      paid: 5000,
      tax: 0,
    });
    const constraint = `affiliates_test_refuse_${suffix}`;
    await db.insert(schema.subscriptions).values({
      id: `sub_${suffix}`,
      organizationId: kestrel,
      stripeCustomerId: `cus_${kestrel}`,
      plan: "pro",
      status: "past_due",
      paymentFailedAt: start,
      stripeEventAt: start,
    });
    await db.execute(
      sql.raw(
        `alter table affiliate_commissions add constraint ${constraint} check (invoice_id <> '${refused.invoiceId}') not valid`,
      ),
    );
    try {
      assert.equal((await deliver(refused.payload)).duplicate, false);
    } finally {
      await db.execute(
        sql.raw(
          `alter table affiliate_commissions drop constraint ${constraint}`,
        ),
      );
    }
    assert.equal((await commissionFor(refused.invoiceId)).length, 0);
    const [recovered] = await db
      .select({ paymentFailedAt: schema.subscriptions.paymentFailedAt })
      .from(schema.subscriptions)
      .where(eq(schema.subscriptions.id, `sub_${suffix}`));
    assert.equal(recovered?.paymentFailedAt, null);
    assert.ok(
      logged.some(
        ([fields]) =>
          (fields as { invoiceId?: string }).invoiceId === refused.invoiceId,
      ),
    );

    // A lost chargeback reverses a commission; a won one changes nothing.
    const d1 = invoicePaid("d1", kestrel, paidAt, { paid: 5000, tax: 0 });
    const d2 = invoicePaid("d2", kestrel, paidAt, { paid: 5000, tax: 0 });
    await deliver(d1.payload);
    await deliver(d2.payload);
    await deliver(disputeClosed("d1", d1.invoiceId, 5000, "lost"));
    await deliver(disputeClosed("d2", d2.invoiceId, 5000, "won"));
    const [lost] = await commissionFor(d1.invoiceId);
    assert.equal(lost?.status, "reversed");
    assert.equal(lost?.amount, 0);
    assert.equal(lost?.disputed, 5000);
    const [won] = await commissionFor(d2.invoiceId);
    assert.equal(won?.status, "pending");
    assert.equal(won?.amount, 1000);

    // When an affiliate deletes their account, their commissions and payouts
    // stay, without their personal details, and the statements still add up.
    const adaRecords = async () => ({
      commissions: (
        await db
          .select({
            id: schema.affiliateCommissions.id,
            amount: schema.affiliateCommissions.amount,
            status: schema.affiliateCommissions.status,
          })
          .from(schema.affiliateCommissions)
          .where(eq(schema.affiliateCommissions.affiliateId, adaApplication.id))
      ).sort((x, y) => x.id.localeCompare(y.id)),
      payouts: await db
        .select({
          id: schema.affiliatePayouts.id,
          amount: schema.affiliatePayouts.amount,
          paidAt: schema.affiliatePayouts.paidAt,
          recordedBy: schema.affiliatePayouts.recordedBy,
        })
        .from(schema.affiliatePayouts)
        .where(eq(schema.affiliatePayouts.affiliateId, adaApplication.id)),
    });
    type Month = {
      rows: {
        affiliate: { id: string; name: string; email: string | null };
        owed: number;
        paid: number;
        pending: number;
      }[];
      totals: unknown[];
    };
    const statementOf = async (month: string) =>
      ok<Month>(
        await call(`/api/admin/affiliates/statements/${month}`, {
          token: readToken,
        }),
      );
    const recordsBefore = await adaRecords();
    const octoberBefore = await statementOf("2026-10");
    assert.ok(recordsBefore.commissions.length > 1);
    assert.equal(recordsBefore.payouts.length, 1);
    await ok(
      await call("/api/auth/organization/delete", {
        cookie: ada.cookie,
        body: { organizationId: own },
      }),
    );
    await ok(
      await call("/api/auth/delete-user", {
        cookie: ada.cookie,
        body: { password: "correct-horse-battery-staple" },
      }),
    );
    assert.deepEqual(await adaRecords(), recordsBefore);
    const [closed] = await db
      .select()
      .from(schema.affiliates)
      .where(eq(schema.affiliates.id, adaApplication.id));
    assert.equal(closed?.status, "closed");
    assert.equal(closed?.userId, null);
    assert.equal(closed?.website, null);
    assert.equal(closed?.pitch, "");
    assert.equal(closed?.payoutDetails, "");
    assert.equal(closed?.code, adaCode);
    const octoberAfter = await statementOf("2026-10");
    assert.deepEqual(octoberAfter.totals, octoberBefore.totals);
    const adaAfter = octoberAfter.rows.find(
      (row) => row.affiliate.id === adaApplication.id,
    );
    const adaBefore = octoberBefore.rows.find(
      (row) => row.affiliate.id === adaApplication.id,
    );
    assert.equal(adaAfter?.paid, 2000);
    assert.deepEqual(
      [adaAfter?.owed, adaAfter?.paid, adaAfter?.pending],
      [adaBefore?.owed, adaBefore?.paid, adaBefore?.pending],
    );
    assert.equal(adaAfter?.affiliate.name, "Deleted account");
    assert.equal(adaAfter?.affiliate.email, null);
    const closedList = await ok<{
      affiliates: { id: string; status: string; userId: string | null }[];
    }>(await call("/api/admin/affiliates", { token: readToken }));
    assert.deepEqual(
      closedList.affiliates.find((row) => row.id === adaApplication.id),
      {
        ...closedList.affiliates.find((row) => row.id === adaApplication.id),
        status: "closed",
        userId: null,
      },
    );
    const keptPayouts = await ok<{
      payouts: { id: string; affiliate: { name: string } }[];
    }>(
      await call("/api/admin/affiliates/payouts?month=2026-10", {
        cookie: grace.cookie,
      }),
    );
    assert.equal(
      keptPayouts.payouts.find((row) => row.id === recorded.id)?.affiliate.name,
      "Deleted account",
    );
    assert.deepEqual(await visit(adaCode), {
      accepted: false,
      setCookie: null,
    });
    // A user deleted without going through the app keeps the affiliate row
    // too, unlinked, so nothing it holds disappears.
    await db.delete(schema.user).where(eq(schema.user.id, bo.id));
    const [unlinked] = await db
      .select({
        userId: schema.affiliates.userId,
        status: schema.affiliates.status,
      })
      .from(schema.affiliates)
      .where(eq(schema.affiliates.id, boApplication.id));
    assert.deepEqual(unlinked, { userId: null, status: "suspended" });
  } finally {
    for (const id of orgs)
      await db
        .delete(schema.organization)
        .where(eq(schema.organization.id, id));
    if (events.length)
      await db
        .delete(schema.billingEvents)
        .where(inArray(schema.billingEvents.id, events));
    // Affiliate records outlive accounts, so they're removed by hand.
    if (affiliateIds.length) {
      await db
        .delete(schema.affiliateCommissions)
        .where(inArray(schema.affiliateCommissions.affiliateId, affiliateIds));
      await db
        .delete(schema.affiliatePayouts)
        .where(inArray(schema.affiliatePayouts.affiliateId, affiliateIds));
      await db
        .delete(schema.affiliates)
        .where(inArray(schema.affiliates.id, affiliateIds));
    }
    if (invoices.length)
      await db
        .delete(schema.affiliateEarlyRefunds)
        .where(inArray(schema.affiliateEarlyRefunds.invoiceId, invoices));
    for (const id of users)
      await db.delete(schema.user).where(eq(schema.user.id, id));
    await pool.end();
  }
});
