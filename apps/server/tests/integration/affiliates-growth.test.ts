import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  type AdminAffiliateDetail,
  type AffiliateDashboard,
  type AffiliateFlag,
  type AffiliateOverview,
  affiliateTerms,
  monthOf,
  type ProgramOverview,
} from "@repo/contracts";
import { createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAffiliates } from "../../src/modules/affiliates/service.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import type { TransactionalEmail } from "../../src/modules/auth/email.js";
import { createBilling } from "../../src/modules/billing/service.js";
import type { BillingGateway } from "../../src/modules/billing/stripe.js";
import { recordingEmail, testEmailEnv } from "../fixtures/email.js";

const webhookSecret = "whsec_starter_affiliates_growth_test";
const readToken = "affiliates-growth-read-token-0123456789abc";
const hour = 3_600_000;
const day = 24 * hour;
function sign(payload: string) {
  const timestamp = Math.floor(Date.now() / 1000);
  const digest = createHmac("sha256", webhookSecret)
    .update(`${timestamp}.${payload}`)
    .digest("hex");
  return `t=${timestamp},v1=${digest}`;
}

test("affiliate growth: tags, dashboards, rates, flags and emails", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    STRIPE_SECRET_KEY: "sk_test_starter_affiliates_growth",
    STRIPE_WEBHOOK_SECRET: webhookSecret,
    STRIPE_PRICE_PRO: "price_pro_test",
    STRIPE_PRICE_TEAM: "price_team_test",
    AFFILIATES_READ_TOKEN: readToken,
    ...testEmailEnv,
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const suffix = crypto.randomUUID().replaceAll("-", "");
  // Noon UTC today, so the dashboards' days line up with the sign-ups the
  // database stamps with the real time.
  const today = new Date();
  let clock = new Date(
    Date.UTC(
      today.getUTCFullYear(),
      today.getUTCMonth(),
      today.getUTCDate(),
      12,
    ),
  );
  const emails: TransactionalEmail[] = [];
  const customers = new Map<string, string>();
  const paymentInvoices = new Map<string, string>();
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
  const affiliates = createAffiliates(db, env, {
    terms: { ...affiliateTerms, payoutMinimums: {} },
    now: () => clock,
    sendEmail: async (message) => {
      emails.push(message);
    },
  });
  const billing = createBilling(db, env, { gateway, hooks: affiliates.hooks });
  const auth = createAuth(db, env, undefined, undefined, undefined, {
    sendEmail: recordingEmail(env).send,
  });
  const app = createApp(db, auth, env, undefined, billing, affiliates);
  const users: string[] = [];
  const orgs: string[] = [];
  const events: string[] = [];
  const affiliateIds: string[] = [];
  const pageSlug = `growth-${suffix}`;
  // Each person signs up from their own address unless told otherwise.
  let nextIp = 0;
  const ipFor = () => `198.51.100.${(nextIp++ % 200) + 20}`;

  async function account(
    name: string,
    options: { cookie?: string; email?: string; ip?: string } = {},
  ) {
    const email =
      options.email ?? `${name.toLowerCase()}-${suffix}@example.com`;
    const response = await app.request("/api/auth/sign-up/email", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        [CLIENT_IP_HEADER]: options.ip ?? ipFor(),
        ...(options.cookie ? { cookie: options.cookie } : {}),
      },
      body: JSON.stringify({
        email,
        name,
        password: "correct-horse-battery-staple",
      }),
    });
    assert.equal(response.status, 200, await response.clone().text());
    const result = await response.json();
    users.push(result.user.id);
    const session = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(session);
    return { id: result.user.id as string, email, cookie: session };
  }
  function call(
    path: string,
    options: {
      cookie?: string;
      body?: unknown;
      method?: string;
      token?: string;
    } = {},
  ) {
    return app.request(path, {
      method: options.method ?? (options.body === undefined ? "GET" : "POST"),
      headers: {
        origin: env.APP_ORIGIN,
        "content-type": "application/json",
        ...(options.cookie ? { cookie: options.cookie } : {}),
        ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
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
  async function visit(code: string, via?: string) {
    const response = await app.request("/api/affiliates/visits", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code, ...(via === undefined ? {} : { via }) }),
    });
    const body = await ok<{ accepted: boolean }>(response);
    return {
      ...body,
      cookie: response.headers.get("set-cookie")?.split(";")[0],
    };
  }
  const fixture = (name: string) =>
    JSON.parse(
      readFileSync(
        new URL(`../fixtures/stripe/${name}.json`, import.meta.url),
        "utf8",
      ).replaceAll("{{suffix}}", suffix),
    );
  let invoiceCount = 0;
  async function pay(organizationId: string, paidAt: Date, amount = 10_000) {
    const key = `${++invoiceCount}`;
    const event = fixture("invoice.paid");
    const invoice = event.data.object;
    event.id = `evt_growth_paid_${key}_${suffix}`;
    invoice.id = `in_growth_${key}_${suffix}`;
    invoice.amount_due = amount;
    invoice.amount_paid = amount;
    invoice.subtotal = amount;
    invoice.total = amount;
    invoice.customer = `cus_${organizationId}`;
    invoice.parent.subscription_details.metadata.organizationId =
      organizationId;
    customers.set(invoice.id, invoice.customer);
    invoice.status_transitions.paid_at = Math.floor(paidAt.getTime() / 1000);
    await deliver(JSON.stringify(event));
    return invoice.id as string;
  }
  async function refund(invoiceId: string, amount = 10_000) {
    const event = fixture("charge.refunded");
    const charge = event.data.object;
    event.id = `evt_growth_refund_${invoiceId}`;
    charge.id = `ch_${invoiceId}`;
    charge.customer = customers.get(invoiceId);
    charge.payment_intent = `pi_${invoiceId}`;
    charge.amount = amount;
    charge.amount_captured = amount;
    charge.amount_refunded = amount;
    charge.refunded = true;
    paymentInvoices.set(charge.payment_intent, invoiceId);
    await deliver(JSON.stringify(event));
  }
  async function deliver(payload: string) {
    events.push(JSON.parse(payload).id);
    await ok(
      await app.request("/api/billing/webhook", {
        method: "POST",
        headers: { "stripe-signature": sign(payload) },
        body: payload,
      }),
    );
  }
  async function commission(invoiceId: string) {
    const [row] = await db
      .select()
      .from(schema.affiliateCommissions)
      .where(eq(schema.affiliateCommissions.invoiceId, invoiceId));
    return row;
  }
  const sent = (to: string) => emails.filter((email) => email.email === to);

  try {
    const ada = await account("Ada");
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
    // A published page to link to, beside the template's.
    await db.insert(schema.pages).values({
      id: crypto.randomUUID(),
      slug: pageSlug,
      title: "Growth page",
      content: {},
      published: { title: "Growth page", description: "", content: {} },
      publishedAt: clock,
    });

    // Applying emails the admins; approving emails the applicant.
    await ok(
      await call("/api/affiliates/me", {
        cookie: ada.cookie,
        body: {
          pitch: "Newsletters about billing.",
          payoutMethod: "paypal",
          payoutDetails: "ada@example.com",
        },
      }),
      201,
    );
    await affiliates.idle();
    assert.equal(sent(grace.email)[0]?.subject, "New affiliate application");
    assert.equal(sent(grace.email)[0]?.kind, "affiliate");
    const [adaRow] = await db
      .select({ id: schema.affiliates.id })
      .from(schema.affiliates)
      .where(eq(schema.affiliates.userId, ada.id));
    assert.ok(adaRow);
    const adaId = adaRow.id;
    affiliateIds.push(adaId);
    // The dashboard needs an application.
    assert.equal((await call("/api/affiliates/me/dashboard")).status, 401);
    assert.equal(
      (await call("/api/affiliates/me/dashboard", { cookie: outsider.cookie }))
        .status,
      404,
    );
    const approved = await ok<{ code: string }>(
      await call(`/api/admin/affiliates/${adaId}/decision`, {
        cookie: grace.cookie,
        body: { decision: "approve" },
      }),
    );
    await affiliates.idle();
    assert.equal(
      sent(ada.email)[0]?.subject,
      "You're in the affiliate program",
    );
    assert.equal(sent(ada.email)[0]?.url, "http://localhost:4300/affiliates");

    // A tagged link: the tag rides in the cookie to the sign-up, the
    // referral and the commission. A malformed tag is dropped, not refused.
    const tagged = await visit(approved.code, "Newsletter");
    assert.equal(tagged.accepted, true);
    assert.equal(tagged.cookie, `affiliate_ref=${approved.code}.newsletter`);
    const malformed = await visit(approved.code, "not a tag!");
    assert.equal(malformed.accepted, true);
    assert.equal(malformed.cookie, `affiliate_ref=${approved.code}`);
    await visit(approved.code);
    const lin = await account("Lin", {
      cookie: tagged.cookie,
      email: `lin-${suffix}@example.org`,
    });
    const kestrel = await createOrganization(
      "Kestrel",
      `${lin.cookie}; ${tagged.cookie}`,
    );
    const [referral] = await db
      .select()
      .from(schema.affiliateReferrals)
      .where(eq(schema.affiliateReferrals.organizationId, kestrel));
    assert.equal(referral?.tag, "newsletter");
    // A clean referral raises no flags.
    assert.equal((await affiliates.flags({ affiliateId: adaId })).length, 0);
    const first = await pay(kestrel, new Date(clock.getTime() - hour));
    assert.equal((await commission(first))?.tag, "newsletter");
    assert.equal((await commission(first))?.amount, 2_000);
    await affiliates.idle();
    assert.equal(sent(ada.email).at(-1)?.subject, "You earned 20.00 USD");
    const overview = await ok<AffiliateOverview>(
      await call("/api/affiliates/me", { cookie: ada.cookie }),
    );
    assert.equal(overview.commissions[0]?.tag, "newsletter");

    // The dashboard: 30 days by day, conversion, balances, tags and pages.
    const dashboard = await ok<AffiliateDashboard>(
      await call("/api/affiliates/me/dashboard", { cookie: ada.cookie }),
    );
    assert.equal(dashboard.days.length, 30);
    assert.equal(dashboard.days.at(-1), clock.toISOString().slice(0, 10));
    assert.equal(dashboard.visits.total, 3);
    assert.equal(dashboard.visits.values.at(-1), 3);
    assert.equal(dashboard.signups.total, 1);
    assert.equal(dashboard.customers.total, 1);
    assert.deepEqual(
      dashboard.earnings.map((series) => [series.currency, series.total]),
      [["usd", 2_000]],
    );
    assert.equal(dashboard.conversion.visitToSignup, 1 / 3);
    assert.equal(dashboard.conversion.signupToPaid, 1);
    assert.deepEqual(dashboard.balances, [
      { currency: "usd", pending: 2_000, approved: 0, paid: 0 },
    ]);
    assert.equal(
      dashboard.nextPayoutAt,
      new Date(
        Date.UTC(clock.getUTCFullYear(), clock.getUTCMonth() + 1, 1),
      ).toISOString(),
    );
    assert.deepEqual(dashboard.tags, [
      {
        tag: "newsletter",
        visits: 1,
        signups: 1,
        customers: 1,
        earnings: [{ currency: "usd", amount: 2_000 }],
      },
      { tag: null, visits: 2, signups: 0, customers: 0, earnings: [] },
    ]);
    assert.ok(
      dashboard.pages.some(
        (page) => page.path === `/${pageSlug}` && page.title === "Growth page",
      ),
    );
    assert.ok(
      !dashboard.pages.some((page) =>
        ["/site-header", "/site-footer", "/not-found"].includes(page.path),
      ),
    );
    assert.equal(dashboard.rate.custom, false);
    assert.deepEqual(dashboard.notifications, {
      decisions: true,
      commissions: true,
      payouts: true,
    });

    // Every new admin route: 401 signed out, 403 for a non-admin.
    const detailPath = `/api/admin/affiliates/${adaId}`;
    const adminRoutes: { path: string; method?: string; body?: unknown }[] = [
      { path: "/api/admin/affiliates/overview" },
      { path: "/api/admin/affiliates/flags" },
      { path: "/api/admin/affiliates/flags/none", body: { action: "dismiss" } },
      { path: detailPath },
      {
        path: `${detailPath}/rate`,
        method: "PUT",
        body: { rate: null },
      },
    ];
    for (const route of adminRoutes) {
      assert.equal((await call(route.path, route)).status, 401, route.path);
      assert.equal(
        (await call(route.path, { ...route, cookie: outsider.cookie })).status,
        403,
        route.path,
      );
      assert.equal(
        (await call(route.path, { ...route, cookie: ada.cookie })).status,
        403,
        route.path,
      );
    }
    // The read token reads the overview and nothing else that's new.
    await ok(
      await call("/api/admin/affiliates/overview", { token: readToken }),
    );
    assert.equal(
      (await call("/api/admin/affiliates/flags", { token: readToken })).status,
      403,
    );
    assert.equal((await call(detailPath, { token: readToken })).status, 403);

    // A custom rate applies to invoices paid after it, with who and when.
    assert.equal(
      (
        await call(`${detailPath}/rate`, {
          cookie: grace.cookie,
          method: "PUT",
          body: { rate: { commissionPercent: 0, commissionMonths: 12 } },
        })
      ).status,
      400,
    );
    const custom = await ok<AdminAffiliateDetail>(
      await call(`${detailPath}/rate`, {
        cookie: grace.cookie,
        method: "PUT",
        body: { rate: { commissionPercent: 35, commissionMonths: null } },
      }),
    );
    assert.equal(custom.rate.custom, true);
    assert.equal(custom.rate.commissionPercent, 35);
    assert.equal(custom.rate.commissionMonths, null);
    assert.equal(custom.rate.changedBy?.name, "Grace");
    assert.equal(custom.rate.changedAt, clock.toISOString());
    assert.equal(custom.affiliate.customRate, true);
    assert.equal(custom.affiliate.commissionPercent, 35);
    assert.equal(custom.rateHistory.length, 1);
    const before = await pay(kestrel, new Date(clock.getTime() - 30 * 60_000));
    assert.equal((await commission(before))?.rateBasisPoints, 2_000);
    const after = await pay(kestrel, new Date(clock.getTime() + 30 * 60_000));
    assert.equal((await commission(after))?.rateBasisPoints, 3_500);
    assert.equal((await commission(after))?.amount, 3_500);
    assert.equal(
      (
        await ok<AffiliateDashboard>(
          await call("/api/affiliates/me/dashboard", { cookie: ada.cookie }),
        )
      ).rate.commissionPercent,
      35,
    );
    // Back to the terms; the history keeps both changes.
    clock = new Date(clock.getTime() + hour);
    const reset = await ok<AdminAffiliateDetail>(
      await call(`${detailPath}/rate`, {
        cookie: grace.cookie,
        method: "PUT",
        body: { rate: null },
      }),
    );
    assert.equal(reset.rate.custom, false);
    assert.equal(reset.rate.commissionPercent, 20);
    assert.deepEqual(
      reset.rateHistory.map((change) => change.rate?.commissionPercent ?? null),
      [null, 35],
    );

    // Self-referral signals: the affiliate's own mailbox, and an IP the
    // affiliate signed in from.
    const adaIp = "198.51.100.250";
    // Ada signs in from another address.
    await ok(
      await app.request("/api/auth/sign-in/email", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: env.APP_ORIGIN,
          [CLIENT_IP_HEADER]: adaIp,
        },
        body: JSON.stringify({
          email: ada.email,
          password: "correct-horse-battery-staple",
        }),
      }),
    );
    const mirror = await account("Mirror", {
      cookie: tagged.cookie,
      email: `ada-${suffix}+promo@example.com`,
    });
    const mirrorOrg = await createOrganization(
      "Mirror",
      `${mirror.cookie}; ${tagged.cookie}`,
    );
    const neighbour = await account("Neighbour", {
      cookie: tagged.cookie,
      email: `neighbour-${suffix}@example.net`,
      ip: adaIp,
    });
    const neighbourOrg = await createOrganization(
      "Neighbour",
      `${neighbour.cookie}; ${tagged.cookie}`,
    );
    const raised = await ok<{ flags: AffiliateFlag[] }>(
      await call(`/api/admin/affiliates/flags?affiliateId=${adaId}`, {
        cookie: grace.cookie,
      }),
    );
    const mailboxFlag = raised.flags.find(
      (flag) => flag.kind === "email_match",
    );
    const ipFlag = raised.flags.find((flag) => flag.kind === "same_ip");
    assert.equal(mailboxFlag?.organizationId, mirrorOrg);
    assert.equal(
      mailboxFlag?.reason,
      "The customer's email is the affiliate's own mailbox",
    );
    assert.equal(mailboxFlag?.status, "open");
    assert.equal(ipFlag?.organizationId, neighbourOrg);
    assert.ok(mailboxFlag && ipFlag);
    // The overview shows them, and the affiliate row counts them.
    const program = await ok<ProgramOverview>(
      await call("/api/admin/affiliates/overview", { cookie: grace.cookie }),
    );
    assert.ok(program.flags.some((flag) => flag.id === mailboxFlag.id));
    assert.equal(program.days.length, 30);
    assert.ok(program.visits.total >= 3);
    assert.ok(program.revenue.some((series) => series.currency === "usd"));
    assert.ok(program.top.some((row) => row.affiliate.id === adaId));
    assert.equal(
      (
        await ok<AdminAffiliateDetail>(
          await call(detailPath, { cookie: grace.cookie }),
        )
      ).affiliate.openFlags,
      2,
    );

    // Dismissing closes a flag; a second verdict is refused.
    const mirrorInvoice = await pay(
      mirrorOrg,
      new Date(clock.getTime() - 10 * 60_000),
    );
    const neighbourInvoice = await pay(
      neighbourOrg,
      new Date(clock.getTime() - 10 * 60_000),
    );
    const dismissed = await ok<AffiliateFlag>(
      await call(`/api/admin/affiliates/flags/${ipFlag.id}`, {
        cookie: grace.cookie,
        body: { action: "dismiss" },
      }),
    );
    assert.equal(dismissed.status, "dismissed");
    assert.equal(dismissed.resolvedBy?.name, "Grace");
    assert.equal(
      (
        await call(`/api/admin/affiliates/flags/${ipFlag.id}`, {
          cookie: grace.cookie,
          body: { action: "reverse" },
        })
      ).status,
      409,
    );
    assert.equal((await commission(neighbourInvoice))?.status, "pending");
    // Reversing voids the referral: its commission is reversed and later
    // invoices earn nothing, while the revenue still counts.
    const reversed = await ok<AffiliateFlag>(
      await call(`/api/admin/affiliates/flags/${mailboxFlag.id}`, {
        cookie: grace.cookie,
        body: { action: "reverse" },
      }),
    );
    assert.equal(reversed.status, "reversed");
    const voided = await commission(mirrorInvoice);
    assert.equal(voided?.status, "reversed");
    assert.equal(voided?.amount, 0);
    const later = await pay(mirrorOrg, new Date(clock.getTime() - 5 * 60_000));
    assert.equal(await commission(later), undefined);
    const [laterPayment] = await db
      .select()
      .from(schema.affiliateReferredPayments)
      .where(eq(schema.affiliateReferredPayments.invoiceId, later));
    assert.equal(laterPayment?.affiliateId, adaId);

    // An unusual share of refunds flags the affiliate as a whole, which can
    // be dismissed but not reversed.
    await refund(first);
    await refund(before);
    const refundFlag = (await affiliates.flags({ affiliateId: adaId })).find(
      (flag) => flag.kind === "refund_rate",
    );
    assert.ok(refundFlag);
    assert.equal(refundFlag.organizationId, null);
    assert.equal(
      refundFlag.reason,
      "2 of 5 commissions (40%) were refunded or disputed",
    );
    assert.equal(
      (
        await call(`/api/admin/affiliates/flags/${refundFlag.id}`, {
          cookie: grace.cookie,
          body: { action: "reverse" },
        })
      ).status,
      409,
    );

    // Email settings: commissions turned off means no commission email.
    assert.equal(
      (
        await call("/api/affiliates/me/notifications", {
          cookie: ada.cookie,
          method: "PATCH",
          body: { decisions: true },
        })
      ).status,
      400,
    );
    await ok(
      await call("/api/affiliates/me/notifications", {
        cookie: ada.cookie,
        method: "PATCH",
        body: { decisions: true, commissions: false, payouts: true },
      }),
    );
    await affiliates.idle();
    const beforeQuiet = sent(ada.email).length;
    await pay(kestrel, new Date(clock.getTime() - 2 * 60_000));
    await affiliates.idle();
    assert.equal(sent(ada.email).length, beforeQuiet);

    // A recorded payout is emailed.
    clock = new Date(clock.getTime() + 31 * day);
    const month = monthOf(clock);
    const statement = await ok<{
      rows: { affiliate: { id: string }; owed: number; currency: string }[];
    }>(
      await call(`/api/admin/affiliates/statements/${month}`, {
        cookie: grace.cookie,
      }),
    );
    const owed = statement.rows.find((row) => row.affiliate.id === adaId);
    assert.ok(owed && owed.owed > 0);
    await ok(
      await call("/api/admin/affiliates/payouts", {
        cookie: grace.cookie,
        body: {
          affiliateId: adaId,
          month,
          currency: "usd",
          amount: owed.owed,
          method: "paypal",
        },
      }),
      201,
    );
    await affiliates.idle();
    assert.match(sent(ada.email).at(-1)?.subject ?? "", /^Payout of .* sent$/);
  } finally {
    await affiliates.idle();
    await db.delete(schema.pages).where(eq(schema.pages.slug, pageSlug));
    for (const id of orgs)
      await db
        .delete(schema.organization)
        .where(eq(schema.organization.id, id));
    if (events.length)
      await db
        .delete(schema.billingEvents)
        .where(inArray(schema.billingEvents.id, events));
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
    for (const id of users)
      await db.delete(schema.user).where(eq(schema.user.id, id));
    await pool.end();
  }
});
