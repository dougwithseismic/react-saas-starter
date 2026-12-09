import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { welcomeEmailIds } from "@repo/contracts";
import { and, createDatabase, eq, inArray, like, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { hiddenInDemo } from "../../src/lib/demo-privacy.js";
import { newsletterTools } from "../../src/modules/agent-tools/newsletter-tools.js";
import { createAttribution } from "../../src/modules/analytics/attribution.js";
import { createEventStore } from "../../src/modules/analytics/store.js";
import { createAudience } from "../../src/modules/audience/service.js";
import { createAudit } from "../../src/modules/audit/service.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { createAutomations } from "../../src/modules/automations/service.js";
import { combineHooks } from "../../src/modules/billing/hooks.js";
import { createBilling } from "../../src/modules/billing/service.js";
import type { BillingGateway } from "../../src/modules/billing/stripe.js";
import { fakeTransport } from "../../src/modules/email/transport.js";
import type { DnsResolver } from "../../src/modules/newsletter/dns.js";
import { createNewsletter } from "../../src/modules/newsletter/index.js";
import { pruneVisits } from "../../src/modules/newsletter/revenue.js";
import { paidWelcomeHooks } from "../../src/modules/newsletter/welcome.js";
import { testIp } from "./client-ip.js";

const stripeSecret = "whsec_starter_newsletter_grow_test";
function signStripe(payload: string) {
  const timestamp = Math.floor(Date.now() / 1000);
  const digest = createHmac("sha256", stripeSecret)
    .update(`${timestamp}.${payload}`)
    .digest("hex");
  return `t=${timestamp},v1=${digest}`;
}

// Growing the newsletter (PRD 100, part B), against a database with a fake
// transport and DNS table and Stripe's signed fixtures (nothing reaches a
// provider, a resolver or Stripe): welcome emails queued only while sending
// can go, on their delays, skipped after an unsubscribe; referrals counted
// once confirmed, self-referrals and throwaway inboxes refused, each
// milestone granted once and audited, a viewer seeing counts only; a subject
// test split, decided by clicks and sent to the rest; the paid welcome from
// a plan change; and revenue traced from a post's visit to a paid invoice.
test("growing the newsletter: welcome emails, referrals, subject tests and revenue", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    STRIPE_SECRET_KEY: "sk_test_starter_newsletter_grow",
    STRIPE_WEBHOOK_SECRET: stripeSecret,
    STRIPE_PRICE_PRO: "price_pro_test",
    STRIPE_PRICE_TEAM: "price_team_test",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const analytics = { capture() {}, identify() {}, async shutdown() {} };
  const auth = createAuth(db, env, analytics);
  const logger = { info() {}, warn() {} };
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
  const domain = `grow-${suffix}.example.com`;
  const dns: Record<string, string[]> = {};
  const resolver: DnsResolver = {
    txt: async (name) => dns[`TXT ${name}`] ?? [],
    mx: async (name) => dns[`MX ${name}`] ?? [],
    cname: async (name) => dns[`CNAME ${name}`] ?? [],
  };
  let clock = new Date();
  const now = () => clock;
  const later = (ms: number) => {
    clock = new Date(clock.getTime() + ms);
  };
  const transport = fakeTransport({ idempotent: true });
  const audience = createAudience(db, env, { logger: logger as never, now });
  const newsletter = createNewsletter(db, env, {
    logger,
    audience,
    audit: createAudit(db),
    provider: { kind: "resend", transport, problem: null, webhook: true },
    resolver,
    now,
  });
  const events = createEventStore(db);
  const attribution = createAttribution(db);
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
  };
  // Billing as the app makes it, for what this test reads: first touches
  // take the payment, the weekly report's paid invoices, and the paid welcome.
  const billing = createBilling(db, env, {
    analytics,
    gateway,
    hooks: combineHooks(
      attribution.hooks,
      createAutomations(db, env, { alerts: { channel: async () => null } })
        .hooks,
      paidWelcomeHooks(() => newsletter.welcome),
    ),
  });
  const app = createApp(
    db,
    auth,
    env,
    undefined,
    billing,
    undefined,
    undefined,
    events,
    audience,
    attribution,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    newsletter,
  );
  const users: string[] = [];
  const orgs: string[] = [];
  const subscriberIds: string[] = [];
  const rewardIds: string[] = [];
  const stripeEvents: string[] = [];
  const visitor = crypto.randomUUID();
  let campaign = "";
  const [settingsBefore] = await db
    .select()
    .from(schema.newsletterSettings)
    .where(eq(schema.newsletterSettings.id, "newsletter"));
  const welcomeBefore = await db
    .select({ id: schema.newsletterWelcomeEmails.id })
    .from(schema.newsletterWelcomeEmails);

  async function call(
    method: string,
    path: string,
    cookie?: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ) {
    return app.request(path, {
      method,
      redirect: "manual",
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        "x-forwarded-for": testIp(),
        ...(cookie ? { cookie } : {}),
        ...headers,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }
  async function ok(response: Response, status = 200) {
    assert.equal(response.status, status, await response.clone().text());
    return response.json();
  }
  async function signup(name: string, role?: "admin" | "viewer") {
    const email = `${name}-${suffix}@example.com`;
    const response = await auth.api.signUpEmail({
      body: { email, name, password: "correct-horse-battery-staple" },
      asResponse: true,
    });
    assert.equal(response.status, 200, await response.clone().text());
    const result = await response.json();
    users.push(result.user.id);
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    await db
      .update(schema.user)
      .set({ emailVerified: true, ...(role ? { role } : {}) })
      .where(eq(schema.user.id, result.user.id));
    if (role)
      await db
        .update(schema.session)
        .set({ passkeyVerifiedAt: new Date() })
        .where(eq(schema.session.userId, result.user.id));
    return { cookie, id: result.user.id as string, email };
  }
  const sha256 = (text: string) =>
    createHash("sha256").update(text).digest("hex");
  const tokenFor = (purpose: string, id: string) =>
    createHmac("sha256", env.BETTER_AUTH_SECRET)
      .update(`audience:${purpose}:${id}`)
      .digest("base64url");
  /** A confirmed subscriber, stored as an import would. */
  async function confirmedSubscriber(name: string) {
    const id = crypto.randomUUID();
    const email = `${name}-${suffix}@example.com`;
    await db.insert(schema.subscribers).values({
      id,
      email,
      status: "confirmed",
      source: "test",
      consentAt: clock,
      confirmedAt: clock,
      confirmTokenHash: sha256(tokenFor("confirm", id)),
      unsubscribeTokenHash: sha256(tokenFor("unsubscribe", id)),
      createdAt: clock,
      updatedAt: clock,
    });
    subscriberIds.push(id);
    return { id, email };
  }
  /** A visitor's signup through the site's form, as the browser sends it. */
  async function subscribeOnSite(email: string, referral?: string) {
    const response = await call("POST", "/api/audience/subscribe", undefined, {
      email,
      consent: "Send me the newsletter",
      elapsedMs: 5000,
      page: "/newsletter",
      ...(referral ? { referral } : {}),
    });
    assert.equal(response.status, 200, await response.clone().text());
    const [row] = await db
      .select({ id: schema.subscribers.id, email: schema.subscribers.email })
      .from(schema.subscribers)
      .where(eq(schema.subscribers.email, email));
    assert.ok(row, `${email} subscribed`);
    if (!subscriberIds.includes(row.id)) subscriberIds.push(row.id);
    return row;
  }
  const confirm = (id: string) => audience.confirm(tokenFor("confirm", id));
  const sentTo = (address: string, subject: string) =>
    transport
      .sent()
      .filter((email) => email.to === address && email.subject === subject);
  const sentWith = (subject: string) =>
    transport.sent().filter((email) => email.subject === subject);
  const welcomeDeliveries = async (address: string) =>
    db
      .select({ id: schema.newsletterDeliveries.id })
      .from(schema.newsletterDeliveries)
      .innerJoin(
        schema.newsletterSends,
        eq(schema.newsletterSends.id, schema.newsletterDeliveries.sendId),
      )
      .where(
        and(
          eq(schema.newsletterSends.kind, "welcome"),
          eq(schema.newsletterDeliveries.email, address),
        ),
      );
  const stripeFixture = (
    name: string,
    organizationId: string,
    userId: string,
  ) =>
    JSON.parse(
      readFileSync(
        new URL(`../fixtures/stripe/${name}.json`, import.meta.url),
        "utf8",
      )
        .replaceAll("{{suffix}}", `grow_${suffix}`)
        .replaceAll("{{organizationId}}", organizationId)
        .replaceAll("{{userId}}", userId),
    );
  async function deliverStripe(event: { id: string }) {
    stripeEvents.push(event.id);
    const payload = JSON.stringify(event);
    const response = await app.request("/api/billing/webhook", {
      method: "POST",
      headers: { "stripe-signature": signStripe(payload) },
      body: payload,
    });
    assert.equal(response.status, 200, await response.clone().text());
  }

  try {
    const admin = await signup("grow-admin", "admin");
    const viewer = await signup("grow-viewer", "viewer");
    const member = await signup("grow-member");

    // Admin → Newsletter → Grow is the admins'; a viewer reads it, members
    // and visitors don't, and only admins change it.
    assert.equal((await call("GET", "/api/admin/newsletter/grow")).status, 401);
    assert.equal(
      (await call("GET", "/api/admin/newsletter/grow", member.cookie)).status,
      403,
    );
    await ok(await call("GET", "/api/admin/newsletter/grow", viewer.cookie));
    const welcomeOne = {
      enabled: true,
      delayDays: 0,
      subject: `Welcome aboard ${suffix}`,
      preheader: "What to expect",
      body: "Thanks for confirming. Start with [the plans](http://localhost:4300/pricing).",
    };
    assert.equal(
      (
        await call(
          "PUT",
          "/api/admin/newsletter/welcome/welcome-1",
          viewer.cookie,
          welcomeOne,
        )
      ).status,
      403,
    );
    assert.equal(
      (
        await call("POST", "/api/admin/newsletter/rewards", viewer.cookie, {
          referrals: 1,
          kind: "thanks",
          title: "Nope",
        })
      ).status,
      403,
    );

    // Sending settings: a domain and a postal address, no warm-up cap.
    await ok(
      await call("PUT", "/api/admin/newsletter/settings", admin.cookie, {
        fromName: "Fieldnotes",
        fromLocal: "hello",
        domain,
        replyTo: "",
        postalAddress: "1 Harbour Row, Leith, EH6 6LX",
        testEmails: [],
        warmup: false,
        dkimTokens: [],
      }),
    );

    // --- Welcome emails ------------------------------------------------
    // One can't be turned on before it's written.
    assert.equal(
      (
        await call(
          "PUT",
          "/api/admin/newsletter/welcome/welcome-1",
          admin.cookie,
          {
            ...welcomeOne,
            subject: "",
          },
        )
      ).status,
      400,
    );
    const savedOne = await ok(
      await call(
        "PUT",
        "/api/admin/newsletter/welcome/welcome-1",
        admin.cookie,
        welcomeOne,
      ),
    );
    assert.equal(savedOne.enabled, true);
    const welcomeTwo = {
      enabled: true,
      delayDays: 2,
      subject: `Two days in ${suffix}`,
      preheader: "",
      body: "Here's what readers like most.",
    };
    await ok(
      await call(
        "PUT",
        "/api/admin/newsletter/welcome/welcome-2",
        admin.cookie,
        welcomeTwo,
      ),
    );
    // A test of an email not written yet is refused; a saved one goes to
    // the admin, tagged as a test.
    assert.equal(
      (
        await call(
          "POST",
          "/api/admin/newsletter/welcome/welcome-3/test",
          admin.cookie,
        )
      ).status,
      400,
    );
    const tested = await ok(
      await call(
        "POST",
        "/api/admin/newsletter/welcome/welcome-1/test",
        admin.cookie,
      ),
    );
    assert.deepEqual(tested.sentTo, [admin.email]);
    assert.equal(sentTo(admin.email, `[Test] ${welcomeOne.subject}`).length, 1);

    // While sending is blocked (the records don't pass yet), a new
    // subscriber gets nothing queued: no backlog builds up.
    const blockedGrow = await ok(
      await call("GET", "/api/admin/newsletter/grow", admin.cookie),
    );
    assert.ok(blockedGrow.sendingBlock, "the records block sending");
    const early = await subscribeOnSite(`grow-early-${suffix}@example.com`);
    await confirm(early.id);
    assert.equal((await welcomeDeliveries(early.email)).length, 0);

    // The records pass: sending can go.
    dns[`MX send.${domain}`] = ["feedback-smtp.us-east-1.amazonses.com"];
    dns[`TXT send.${domain}`] = ["v=spf1 include:amazonses.com ~all"];
    dns[`TXT _dmarc.${domain}`] = ["v=DMARC1; p=quarantine"];
    dns[`TXT resend._domainkey.${domain}`] = [`p=${"Q".repeat(216)}`];
    const passing = await ok(
      await call("POST", "/api/admin/newsletter/dns-check", admin.cookie),
    );
    assert.equal(passing.passes, true);

    // A confirmation queues the sequence: the first now, the second in two
    // days. Confirming again adds nothing.
    const welcomed = await subscribeOnSite(
      `grow-welcomed-${suffix}@example.com`,
    );
    const leaver = await subscribeOnSite(`grow-leaver-${suffix}@example.com`);
    await confirm(welcomed.id);
    await confirm(leaver.id);
    await confirm(welcomed.id);
    assert.equal((await welcomeDeliveries(welcomed.email)).length, 2);
    await newsletter.sending.tick();
    const first = sentTo(welcomed.email, welcomeOne.subject);
    assert.equal(first.length, 1);
    assert.equal(sentTo(leaver.email, welcomeOne.subject).length, 1);
    assert.equal(sentTo(welcomed.email, welcomeTwo.subject).length, 0);
    // Through the same queue as a post: one-click unsubscribe, tracked links.
    assert.match(
      first[0]?.headers["List-Unsubscribe"] ?? "",
      /one-click\?token=/,
    );
    assert.match(first[0]?.html ?? "", /http:\/\/localhost:4300\/l\//);
    assert.equal(first[0]?.from, `"Fieldnotes" <hello@${domain}>`);
    // Someone who unsubscribes before the second gets nothing more.
    await audience.unsubscribe(tokenFor("unsubscribe", leaver.id));
    later(2 * 24 * 60 * 60 * 1000 + 60_000);
    await newsletter.sending.tick();
    assert.equal(sentTo(welcomed.email, welcomeTwo.subject).length, 1);
    assert.equal(sentTo(leaver.email, welcomeTwo.subject).length, 0);
    // Counts only, no addresses.
    const afterWelcome = await ok(
      await call("GET", "/api/admin/newsletter/grow", viewer.cookie),
    );
    const statsOf = (id: string) =>
      afterWelcome.welcome.find((email: { id: string }) => email.id === id)
        ?.stats;
    assert.ok(statsOf("welcome-1").sent >= 2);
    assert.equal(statsOf("welcome-2").sent, 1);
    assert.ok(!JSON.stringify(afterWelcome).includes(welcomed.email));

    // --- Referrals ------------------------------------------------------
    const referrer = await confirmedSubscriber("grow-referrer");
    const referrerToken = tokenFor("unsubscribe", referrer.id);
    const offPage = await ok(
      await call("GET", `/api/newsletter/referrals?token=${referrerToken}`),
    );
    assert.equal(offPage.on, false);
    assert.equal(offPage.link, null);
    assert.equal(
      (
        await call(
          "GET",
          "/api/newsletter/referrals?token=not-a-real-token-at-all",
        )
      ).status,
      404,
    );
    await ok(
      await call("PUT", "/api/admin/newsletter/referrals", admin.cookie, {
        on: true,
      }),
    );
    // Milestones: a coupon needs its code, and one number per milestone.
    assert.equal(
      (
        await call("POST", "/api/admin/newsletter/rewards", admin.cookie, {
          referrals: 2,
          kind: "coupon",
          title: "A month of Pro",
        })
      ).status,
      400,
    );
    const thanks = await ok(
      await call("POST", "/api/admin/newsletter/rewards", admin.cookie, {
        referrals: 1,
        kind: "thanks",
        title: `Our thanks ${suffix}`,
        message: "Thank you for sharing Fieldnotes.",
      }),
    );
    rewardIds.push(thanks.id);
    const coupon = await ok(
      await call("POST", "/api/admin/newsletter/rewards", admin.cookie, {
        referrals: 2,
        kind: "coupon",
        title: `A month of Pro ${suffix}`,
        code: "FRIEND-MONTH",
      }),
    );
    rewardIds.push(coupon.id);
    assert.equal(
      (
        await call("POST", "/api/admin/newsletter/rewards", admin.cookie, {
          referrals: 1,
          kind: "thanks",
          title: "Same number",
        })
      ).status,
      409,
    );

    // The referrer's own page: their link, their counts, nothing locked shown.
    const page = await ok(
      await call("GET", `/api/newsletter/referrals?token=${referrerToken}`),
    );
    assert.equal(page.email, referrer.email);
    const code = new URL(page.link).searchParams.get("friend");
    assert.ok(code, "a link with the referral code");
    assert.equal(new URL(page.link).pathname, "/newsletter");
    const milestoneOf = (shown: typeof page, id: string) =>
      shown.milestones.find((entry: { id: string }) => entry.id === id);
    assert.equal(milestoneOf(page, coupon.id).code, null);

    // Signups through the link, by the site's form.
    const friend = await subscribeOnSite(
      `grow-friend-${suffix}@example.com`,
      code,
    );
    const second = await subscribeOnSite(
      `grow-second-${suffix}@example.com`,
      code,
    );
    // Refused: the referrer's own mailbox (+tag), and a throwaway inbox.
    const self = await subscribeOnSite(
      `grow-referrer-${suffix}+again@example.com`,
      code,
    );
    const throwaway = await subscribeOnSite(
      `grow-throwaway-${suffix}@mailinator.com`,
      code,
    );
    // Someone already subscribed doesn't count.
    await subscribeOnSite(welcomed.email, code);
    const recorded = await db
      .select()
      .from(schema.newsletterReferrals)
      .where(eq(schema.newsletterReferrals.referrerId, referrer.id));
    const reasonOf = (id: string) =>
      recorded.find((row) => row.referredId === id);
    assert.equal(reasonOf(friend.id)?.status, "pending");
    assert.equal(reasonOf(self.id)?.reason, "self");
    assert.equal(reasonOf(throwaway.id)?.reason, "disposable");
    assert.equal(reasonOf(welcomed.id), undefined);
    assert.equal(recorded.length, 4);

    // Pending doesn't count; a confirmation does, and unlocks the first
    // milestone once.
    const pendingPage = await ok(
      await call("GET", `/api/newsletter/referrals?token=${referrerToken}`),
    );
    assert.equal(pendingPage.confirmed, 0);
    assert.equal(pendingPage.pending, 2);
    await confirm(friend.id);
    await confirm(self.id);
    await confirm(throwaway.id);
    const onePage = await ok(
      await call("GET", `/api/newsletter/referrals?token=${referrerToken}`),
    );
    assert.equal(onePage.confirmed, 1);
    assert.equal(milestoneOf(onePage, thanks.id).unlocked, true);
    assert.equal(
      milestoneOf(onePage, thanks.id).message,
      "Thank you for sharing Fieldnotes.",
    );
    assert.equal(milestoneOf(onePage, coupon.id).unlocked, false);
    assert.equal(milestoneOf(onePage, coupon.id).code, null);
    await confirm(second.id);
    await confirm(second.id);
    const twoPage = await ok(
      await call("GET", `/api/newsletter/referrals?token=${referrerToken}`),
    );
    assert.equal(twoPage.confirmed, 2);
    assert.equal(milestoneOf(twoPage, coupon.id).code, "FRIEND-MONTH");
    const grants = await db
      .select()
      .from(schema.newsletterReferralGrants)
      .where(eq(schema.newsletterReferralGrants.subscriberId, referrer.id));
    assert.equal(grants.length, 2, "each milestone granted once");
    // A thank-you isn't a course to claim.
    assert.equal(
      (
        await call("POST", "/api/newsletter/referrals/claim", undefined, {
          token: referrerToken,
          rewardId: thanks.id,
        })
      ).status,
      400,
    );
    // The friends' welcome emails carry "Refer a friend" to their own page.
    await newsletter.sending.tick();
    const friendWelcome = sentTo(friend.email, welcomeOne.subject)[0];
    assert.ok(friendWelcome, "the friend is welcomed");
    assert.ok(friendWelcome.html.includes("Refer a friend"));
    assert.ok(
      friendWelcome.text.includes(
        "http://localhost:4300/email/referrals?token=",
      ),
    );
    // A viewer sees totals, never who referred whom.
    const grown = await ok(
      await call("GET", "/api/admin/newsletter/grow", viewer.cookie),
    );
    assert.ok(grown.referrals.totals.confirmed >= 2);
    assert.ok(grown.referrals.totals.refused >= 2);
    assert.ok(grown.referrals.totals.referrers >= 1);
    for (const address of [referrer.email, friend.email, second.email])
      assert.ok(!JSON.stringify(grown).includes(address), address);
    // A coupon's code would work for anyone on the demo login: hidden.
    const viewersCoupon = grown.referrals.rewards.find(
      (reward: { id: string }) => reward.id === coupon.id,
    );
    assert.equal(viewersCoupon?.code, hiddenInDemo);
    const adminsGrow = await ok(
      await call("GET", "/api/admin/newsletter/grow", admin.cookie),
    );
    assert.equal(
      adminsGrow.referrals.rewards.find(
        (reward: { id: string }) => reward.id === coupon.id,
      )?.code,
      "FRIEND-MONTH",
    );
    // A referrer who unsubscribed earns nothing from their old link.
    const gone = await confirmedSubscriber("grow-gone");
    const goneToken = tokenFor("unsubscribe", gone.id);
    const goneLink = (
      await ok(
        await call("GET", `/api/newsletter/referrals?token=${goneToken}`),
      )
    ).link;
    await audience.unsubscribe(goneToken);
    const afterGone = await subscribeOnSite(
      `grow-after-gone-${suffix}@example.com`,
      new URL(goneLink).searchParams.get("friend") ?? undefined,
    );
    assert.equal(
      (
        await db
          .select()
          .from(schema.newsletterReferrals)
          .where(eq(schema.newsletterReferrals.referredId, afterGone.id))
      ).length,
      0,
    );
    // A paywall's email box and a free tool's consent box carry the code
    // too, and count as a signup through the form does.
    const referredBy = async (email: string) => {
      const [row] = await db
        .select({ id: schema.subscribers.id })
        .from(schema.subscribers)
        .where(eq(schema.subscribers.email, email));
      assert.ok(row, `${email} subscribed`);
      if (!subscriberIds.includes(row.id)) subscriberIds.push(row.id);
      const [referral] = await db
        .select()
        .from(schema.newsletterReferrals)
        .where(eq(schema.newsletterReferrals.referredId, row.id));
      return referral;
    };
    const reader = `grow-paywall-${suffix}@example.com`;
    await ok(
      await call("POST", "/api/site/paywall-email", undefined, {
        email: reader,
        consent: "Send me email from this site.",
        path: "/newsletter",
        referral: code,
        elapsedMs: 5000,
      }),
    );
    assert.equal((await referredBy(reader))?.referrerId, referrer.id);
    const toolUser = `grow-tool-${suffix}@example.com`;
    await ok(
      await call("POST", "/api/audience/tools/email", undefined, {
        slug: "saas-revenue-calculator",
        query: "price=49",
        email: toolUser,
        consent: "Also send me new tools.",
        referral: code,
        elapsedMs: 5000,
      }),
    );
    assert.equal((await referredBy(toolUser))?.status, "pending");
    // Without the consent box ticked, the result goes and nothing counts.
    const resultOnly = `grow-tool-only-${suffix}@example.com`;
    await ok(
      await call("POST", "/api/audience/tools/email", undefined, {
        slug: "saas-revenue-calculator",
        query: "price=49",
        email: resultOnly,
        referral: code,
        elapsedMs: 5000,
      }),
    );
    assert.equal(await referredBy(resultOnly), undefined);
    // While referrals are off, a link counts nothing and shows no link.
    await ok(
      await call("PUT", "/api/admin/newsletter/referrals", admin.cookie, {
        on: false,
      }),
    );
    const late = await subscribeOnSite(`grow-late-${suffix}@example.com`, code);
    assert.equal(
      (
        await db
          .select()
          .from(schema.newsletterReferrals)
          .where(eq(schema.newsletterReferrals.referredId, late.id))
      ).length,
      0,
    );
    assert.equal(
      (
        await ok(
          await call("GET", `/api/newsletter/referrals?token=${referrerToken}`),
        )
      ).link,
      null,
    );

    // --- A subject line test -------------------------------------------
    for (let index = 0; index < 8; index += 1)
      await confirmedSubscriber(`grow-reader-${index}`);
    const subjectA = `Spring notes ${suffix}`;
    const subjectB = `What changed this spring ${suffix}`;
    const created = await ok(
      await call("POST", "/api/admin/newsletter/posts", admin.cookie, {
        title: `Subject test ${suffix}`,
      }),
      201,
    );
    campaign = created.slug;
    later(1000);
    const drafted = await ok(
      await call(
        "PUT",
        `/api/admin/newsletter/posts/${created.id}`,
        admin.cookie,
        {
          baseUpdatedAt: created.updatedAt,
          body: "Two subjects, one post. See [the plans](http://localhost:4300/pricing).",
          subject: subjectA,
          subjectTest: { sample: 50, waitHours: 1 },
        },
      ),
    );
    // A test needs its second subject.
    const refused = await call(
      "POST",
      `/api/admin/newsletter/posts/${created.id}/publish`,
      admin.cookie,
    );
    assert.equal(refused.status, 400);
    assert.match(
      ((await refused.json()) as { error: { message: string } }).error.message,
      /second subject line/,
    );
    // An agent can write the second subject on a draft.
    const tools = new Map(
      newsletterTools({ newsletter, checkLinks: async () => undefined }).map(
        (tool) => [tool.name, tool],
      ),
    );
    const context = {
      session: {
        user: { id: admin.id, email: admin.email, role: "admin" },
      } as never,
      headers: new Headers(),
      auditAlso() {},
    };
    later(1000);
    await tools.get("update_post")?.handler(
      {
        postId: created.id,
        updatedAt: drafted.updatedAt,
        subjectB,
        sources: [],
      },
      context,
    );
    const withTest = await ok(
      await call(
        "GET",
        `/api/admin/newsletter/posts/${created.id}`,
        admin.cookie,
      ),
    );
    assert.equal(withTest.subjectB, subjectB);
    assert.deepEqual(withTest.subjectTest, { sample: 50, waitHours: 1 });
    await ok(
      await call(
        "POST",
        `/api/admin/newsletter/posts/${created.id}/publish`,
        admin.cookie,
      ),
    );
    await newsletter.sending.tick();
    // Half the sample each, the rest held back.
    const armA = sentWith(subjectA).length;
    const armB = sentWith(subjectB).length;
    assert.ok(armA >= 2, `arm of ${armA}`);
    assert.equal(armA, armB);
    const running = await ok(
      await call(
        "GET",
        `/api/admin/newsletter/posts/${created.id}/results`,
        admin.cookie,
      ),
    );
    assert.equal(running.subjectTest.winner, null);
    assert.ok(running.subjectTest.held > 0);
    assert.deepEqual(
      running.subjectTest.arms.map(
        (entry: { variant: string; sent: number }) => [
          entry.variant,
          entry.sent,
        ],
      ),
      [
        ["a", armA],
        ["b", armB],
      ],
    );
    // A reader clicks the second subject's email (not a scanner: minutes
    // after it went).
    later(2 * 60_000);
    const clicked = /href="(http:\/\/localhost:4300\/l\/[^"]+)"/.exec(
      sentWith(subjectB)[0]?.html ?? "",
    )?.[1];
    assert.ok(clicked);
    assert.equal(
      (
        await call("GET", new URL(clicked).pathname, undefined, undefined, {
          "user-agent": "Mozilla/5.0 (Macintosh)",
        })
      ).status,
      302,
    );
    // Before the wait is over, the rest stay held.
    await newsletter.sending.tick();
    assert.equal(sentWith(subjectB).length, armB);
    // After it, the second subject wins and goes to everyone held.
    later(60 * 60 * 1000);
    await newsletter.sending.tick();
    assert.equal(sentWith(subjectA).length, armA);
    assert.equal(sentWith(subjectB).length, armB + running.subjectTest.held);
    const decided = await ok(
      await call(
        "GET",
        `/api/admin/newsletter/posts/${created.id}/results`,
        admin.cookie,
      ),
    );
    assert.equal(decided.subjectTest.winner, "b");
    assert.ok(decided.subjectTest.decidedAt);
    assert.equal(
      decided.subjectTest.arms.find(
        (entry: { variant: string }) => entry.variant === "b",
      ).clickers,
      1,
    );
    assert.equal(decided.send.status, "sent");

    // --- The paid welcome and revenue per post ---------------------------
    const owner = await signup("grow-owner");
    const orgId = `org-grow-${suffix}`;
    orgs.push(orgId);
    await db.insert(schema.organization).values({
      id: orgId,
      name: "Kestrel",
      slug: `kestrel-grow-${suffix}`,
    });
    await db.insert(schema.member).values({
      id: crypto.randomUUID(),
      organizationId: orgId,
      userId: owner.id,
      role: "owner",
    });
    // The owner reads the newsletter.
    const ownerSubscriber = {
      id: crypto.randomUUID(),
      email: owner.email,
    };
    await db.insert(schema.subscribers).values({
      ...ownerSubscriber,
      status: "confirmed",
      source: "test",
      consentAt: clock,
      confirmedAt: clock,
      confirmTokenHash: sha256(tokenFor("confirm", ownerSubscriber.id)),
      unsubscribeTokenHash: sha256(tokenFor("unsubscribe", ownerSubscriber.id)),
      createdAt: clock,
      updatedAt: clock,
    });
    subscriberIds.push(ownerSubscriber.id);
    const paidOne = {
      enabled: true,
      delayDays: 0,
      subject: `Thanks for upgrading ${suffix}`,
      preheader: "",
      body: "Here's what Pro adds.",
    };
    await ok(
      await call(
        "PUT",
        "/api/admin/newsletter/welcome/paid-1",
        admin.cookie,
        paidOne,
      ),
    );
    // Before signing up, they clicked through from the post: a page view
    // tagged with its campaign (their first visit, and a newsletter visit).
    await events.record([
      {
        name: "page_viewed",
        source: "client",
        visitorId: visitor,
        userId: null,
        sessionId: null,
        path: `/newsletter/${campaign}`,
        referrer: null,
        properties: {
          utm_source: "newsletter",
          utm_medium: "email",
          utm_campaign: campaign,
        },
        occurredAt: new Date(Date.now() - 60 * 60 * 1000),
      },
    ]);
    await attribution.recordSignup(owner.id, visitor);
    // Stripe's signed fixtures: checkout, the subscription (Free → Pro),
    // and the first paid invoice.
    await deliverStripe(
      stripeFixture("checkout.session.completed", orgId, owner.id),
    );
    await deliverStripe(
      stripeFixture("customer.subscription.created", orgId, owner.id),
    );
    // The paid welcome is queued after the webhook commits.
    for (let wait = 0; wait < 50; wait += 1) {
      if ((await welcomeDeliveries(owner.email)).length) break;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    assert.equal((await welcomeDeliveries(owner.email)).length, 1);
    await newsletter.sending.tick();
    assert.equal(sentTo(owner.email, paidOne.subject).length, 1);
    const invoice = stripeFixture("invoice.paid", orgId, owner.id);
    const paidAt = Math.floor(Date.now() / 1000);
    invoice.created = paidAt;
    invoice.data.object.status_transitions.paid_at = paidAt;
    await deliverStripe(invoice);

    // The post's results: its visit, the signup and the payment it led to,
    // last touch and first touch.
    const results = await ok(
      await call(
        "GET",
        `/api/admin/newsletter/posts/${created.id}/results`,
        admin.cookie,
      ),
    );
    assert.equal(results.revenue.visits, 1);
    assert.equal(results.revenue.visitors, 1);
    for (const touch of [
      results.revenue.lastTouch,
      results.revenue.firstTouch,
    ]) {
      assert.equal(touch.signups, 1);
      assert.equal(touch.paid, 1);
      assert.equal(touch.orders, 0);
      assert.deepEqual(touch.revenue, [{ currency: "usd", amount: 1900 }]);
    }
    // Analytics → Newsletter, for a viewer: counts and sums only.
    const report = await ok(
      await call("GET", "/api/admin/newsletter/revenue?days=30", viewer.cookie),
    );
    const row = report.rows.find(
      (entry: { campaign: string }) => entry.campaign === campaign,
    );
    assert.equal(row.postId, created.id);
    assert.equal(row.lastTouch.paid, 1);
    assert.ok(!JSON.stringify(report).includes("@"));

    // The daily prune keeps visits as long as Analytics keeps page views:
    // the post's visit stays, one older than that goes.
    const oldVisit = crypto.randomUUID();
    await db.insert(schema.newsletterVisits).values({
      id: oldVisit,
      campaign,
      visitorId: visitor,
      at: new Date(Date.now() - 401 * 24 * 60 * 60 * 1000),
    });
    assert.ok((await pruneVisits(db)) >= 1);
    const keptVisits = await db
      .select({ id: schema.newsletterVisits.id })
      .from(schema.newsletterVisits)
      .where(eq(schema.newsletterVisits.campaign, campaign));
    assert.equal(keptVisits.length, 1);
    assert.notEqual(keptVisits[0]?.id, oldVisit);

    // Every change is in the audit log; a grant names the subscriber by id.
    const logged = await db
      .select({
        action: schema.auditLog.action,
        details: schema.auditLog.details,
        targetId: schema.auditLog.targetId,
      })
      .from(schema.auditLog)
      .where(like(schema.auditLog.action, "newsletter.%"));
    const actions = new Set(logged.map((entry) => entry.action));
    for (const action of [
      "newsletter.welcome_updated",
      "newsletter.welcome_test_sent",
      "newsletter.referrals_updated",
      "newsletter.reward_created",
      "newsletter.reward_granted",
      "newsletter.subject_test_decided",
    ])
      assert.ok(actions.has(action), `${action} recorded`);
    const granted = logged.filter(
      (entry) =>
        entry.action === "newsletter.reward_granted" &&
        rewardIds.includes(entry.targetId ?? ""),
    );
    assert.equal(granted.length, 2);
    assert.ok(!JSON.stringify(granted).includes("@"));
  } finally {
    await db
      .delete(schema.newsletterPosts)
      .where(like(schema.newsletterPosts.title, `%${suffix}%`));
    if (!welcomeBefore.length)
      await db
        .delete(schema.newsletterWelcomeEmails)
        .where(inArray(schema.newsletterWelcomeEmails.id, welcomeEmailIds));
    if (rewardIds.length)
      await db
        .delete(schema.newsletterReferralRewards)
        .where(inArray(schema.newsletterReferralRewards.id, rewardIds));
    if (subscriberIds.length)
      await db
        .delete(schema.subscribers)
        .where(inArray(schema.subscribers.id, subscriberIds));
    if (campaign)
      await db
        .delete(schema.newsletterVisits)
        .where(eq(schema.newsletterVisits.campaign, campaign));
    await db
      .delete(schema.analyticsEvents)
      .where(eq(schema.analyticsEvents.visitorId, visitor));
    await db
      .delete(schema.firstTouches)
      .where(eq(schema.firstTouches.visitorId, visitor));
    await db
      .delete(schema.paidInvoices)
      .where(eq(schema.paidInvoices.invoiceId, `in_create_grow_${suffix}`));
    if (settingsBefore)
      await db
        .update(schema.newsletterSettings)
        .set(settingsBefore)
        .where(eq(schema.newsletterSettings.id, "newsletter"));
    else
      await db
        .delete(schema.newsletterSettings)
        .where(eq(schema.newsletterSettings.id, "newsletter"));
    for (const id of orgs)
      await db
        .delete(schema.organization)
        .where(eq(schema.organization.id, id));
    if (stripeEvents.length)
      await db
        .delete(schema.billingEvents)
        .where(inArray(schema.billingEvents.id, stripeEvents));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
