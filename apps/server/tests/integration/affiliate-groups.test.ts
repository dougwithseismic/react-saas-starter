import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  type AdminAffiliate,
  type AdminAffiliateDetail,
  type AffiliateDashboard,
  type AffiliateGroup,
  type AffiliateInvite,
  type AffiliateOverview,
  affiliateTerms,
  type GroupDetail,
  type PublicProgram,
} from "@repo/contracts";
import { createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { defaultGroupId } from "../../src/modules/affiliates/groups.js";
import { createAffiliates } from "../../src/modules/affiliates/service.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import type { TransactionalEmail } from "../../src/modules/auth/email.js";
import { createBilling } from "../../src/modules/billing/service.js";
import type { BillingGateway } from "../../src/modules/billing/stripe.js";
import { recordingEmail, testEmailEnv } from "../fixtures/email.js";

const webhookSecret = "whsec_starter_affiliate_groups_test";
const readToken = "affiliate-groups-read-token-0123456789abcdef";
const hour = 3_600_000;
const day = 24 * hour;
function sign(payload: string) {
  const timestamp = Math.floor(Date.now() / 1000);
  const digest = createHmac("sha256", webhookSecret)
    .update(`${timestamp}.${payload}`)
    .digest("hex");
  return `t=${timestamp},v1=${digest}`;
}

test("affiliate groups: rates, join links, invites and short links", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    STRIPE_SECRET_KEY: "sk_test_starter_affiliate_groups",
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
    event.id = `evt_groups_paid_${key}_${suffix}`;
    invoice.id = `in_groups_${key}_${suffix}`;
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
  const sent = (to: string) => emails.filter((email) => email.email === to);
  const groupIds: string[] = [];
  async function follow(
    key: string,
    options: { cookie?: string; userAgent?: string } = {},
  ) {
    const response = await app.request(`/r/${key}`, {
      headers: {
        ...(options.cookie ? { cookie: options.cookie } : {}),
        ...(options.userAgent ? { "user-agent": options.userAgent } : {}),
      },
    });
    assert.equal(response.status, 302);
    const setCookie = response.headers.get("set-cookie");
    return {
      location: response.headers.get("location"),
      cookie: setCookie?.split(";")[0],
      maxAge: setCookie?.match(/Max-Age=(\d+)/)?.[1],
    };
  }
  const application = (extra: Record<string, string> = {}) => ({
    pitch: "Videos about billing.",
    payoutMethod: "paypal",
    payoutDetails: "payouts@example.com",
    ...extra,
  });
  async function affiliateOf(userId: string) {
    const [row] = await db
      .select()
      .from(schema.affiliates)
      .where(eq(schema.affiliates.userId, userId));
    assert.ok(row);
    if (!affiliateIds.includes(row.id)) affiliateIds.push(row.id);
    return row;
  }

  try {
    const grace = await account("Grace");
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, grace.id));
    // Admin changes need a passkey sign-in in the last 15 minutes.
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, grace.id));
    const ada = await account("Ada");
    const bob = await account("Bob");
    const lin = await account("Lin");
    const outsider = await account("Outsider");

    // New admin routes refuse the signed out and non-admins.
    for (const [method, path] of [
      ["GET", "/api/admin/affiliates/groups"],
      ["POST", "/api/admin/affiliates/groups"],
      ["GET", `/api/admin/affiliates/groups/${defaultGroupId}`],
      ["PATCH", `/api/admin/affiliates/groups/${defaultGroupId}`],
      ["POST", `/api/admin/affiliates/groups/${defaultGroupId}/default`],
      ["POST", `/api/admin/affiliates/groups/${defaultGroupId}/archive`],
      ["GET", "/api/admin/affiliates/invites"],
      ["POST", "/api/admin/affiliates/invites"],
      ["DELETE", "/api/admin/affiliates/invites/x"],
      ["PUT", "/api/admin/affiliates/x/group"],
      ["GET", "/api/admin/affiliates/x/links"],
      ["POST", "/api/admin/affiliates/x/links"],
      ["PATCH", "/api/admin/affiliates/x/links/y"],
      ["DELETE", "/api/admin/affiliates/x/links/y"],
    ] as const) {
      const body = method === "GET" || method === "DELETE" ? undefined : {};
      assert.equal(
        (await call(path, { method, body })).status,
        401,
        `${method} ${path} signed out`,
      );
      assert.equal(
        (await call(path, { method, body, cookie: outsider.cookie })).status,
        403,
        `${method} ${path} as a non-admin`,
      );
    }
    // The read token reads groups but changes nothing.
    assert.equal(
      (await call("/api/admin/affiliates/groups", { token: readToken })).status,
      200,
    );
    assert.equal(
      (
        await call("/api/admin/affiliates/groups", {
          token: readToken,
          body: { name: "No", slug: "no" },
        })
      ).status,
      403,
    );

    // The default group follows the program's terms until it has a rate.
    const listed = await ok<{ groups: AffiliateGroup[] }>(
      await call("/api/admin/affiliates/groups", { cookie: grace.cookie }),
    );
    const fallback = listed.groups.find((group) => group.isDefault);
    assert.equal(fallback?.id, defaultGroupId);
    assert.equal(fallback?.effective.commissionPercent, 20);
    assert.equal(fallback?.joinLink, "http://localhost:4300/affiliates");

    // A group for creators: a better rate, a longer cookie, approved on
    // applying, links landing on pricing, two links each.
    const creators = await ok<GroupDetail>(
      await call("/api/admin/affiliates/groups", {
        cookie: grace.cookie,
        body: {
          name: "Creators",
          slug: `creators-${suffix.slice(0, 8)}`,
          rate: { commissionPercent: 30, commissionMonths: null },
          cookieDays: 90,
          applications: "auto",
          landingPath: "/pricing",
          maxLinks: 2,
        },
      }),
      201,
    );
    groupIds.push(creators.group.id);
    assert.equal(creators.group.effective.cookieDays, 90);
    assert.equal(creators.rateHistory.length, 1);
    assert.equal(
      creators.group.joinLink,
      `http://localhost:4300/affiliates?group=${creators.group.slug}`,
    );
    assert.equal(
      (
        await call("/api/admin/affiliates/groups", {
          cookie: grace.cookie,
          body: { name: "Again", slug: creators.group.slug },
        })
      ).status,
      409,
    );
    assert.equal(
      (
        await call("/api/admin/affiliates/groups", {
          cookie: grace.cookie,
          body: {
            name: "Bad",
            slug: `bad-${suffix.slice(0, 8)}`,
            landingPath: "//evil.example",
          },
        })
      ).status,
      400,
    );

    // The join link shows the group's terms; an unknown group is a 404.
    const program = await ok<PublicProgram>(
      await call(`/api/affiliates/program?group=${creators.group.slug}`),
    );
    assert.equal(program.terms.commissionPercent, 30);
    assert.equal(program.terms.commissionMonths, null);
    assert.equal(program.terms.cookieDays, 90);
    assert.equal(program.group?.applications, "auto");
    assert.equal(
      (await call("/api/affiliates/program?group=nope-nothing")).status,
      404,
    );

    // Applying through it approves at once, into the group.
    const adaOverview = await ok<AffiliateOverview>(
      await call("/api/affiliates/me", {
        cookie: ada.cookie,
        body: application({ group: creators.group.slug }),
      }),
      201,
    );
    assert.equal(adaOverview.affiliate?.status, "approved");
    assert.equal(adaOverview.affiliate?.group.id, creators.group.id);
    assert.equal(adaOverview.terms.commissionPercent, 30);
    const adaRow = await affiliateOf(ada.id);
    assert.ok(adaRow.code);
    assert.equal(
      adaOverview.affiliate?.shortLink,
      `http://localhost:4300/r/${adaRow.code}`,
    );
    await affiliates.idle();
    assert.equal(
      sent(ada.email)[0]?.subject,
      "You're in the affiliate program",
    );
    // Nobody needs to decide, so the admins aren't emailed.
    assert.equal(sent(grace.email).length, 0);

    // Short links: up to the group's limit, names unique, paths on the site.
    const made = await ok<{ links: { key: string; url: string }[] }>(
      await call("/api/affiliates/me/links", {
        cookie: ada.cookie,
        body: { key: "Ada-YT", destination: "/pricing?plan=pro#compare" },
      }),
      201,
    );
    assert.equal(made.links[0]?.key, "ada-yt");
    assert.equal(made.links[0]?.url, "http://localhost:4300/r/ada-yt");
    for (const [body, status] of [
      [{ key: "ada-yt", destination: "/" }, 409],
      [{ key: adaRow.code, destination: "/" }, 409],
      [{ key: "ok-name", destination: "/r/ada-yt" }, 400],
      [{ key: "ok-name", destination: "/api/affiliates/me" }, 400],
      [{ key: "ok-name", destination: "https://evil.example" }, 400],
      [{ key: "x", destination: "/" }, 400],
    ] as const)
      assert.equal(
        (await call("/api/affiliates/me/links", { cookie: ada.cookie, body }))
          .status,
        status,
        JSON.stringify(body),
      );
    await ok(
      await call("/api/affiliates/me/links", {
        cookie: ada.cookie,
        body: { key: "ada-blog", destination: "/" },
      }),
      201,
    );
    assert.equal(
      (
        await call("/api/affiliates/me/links", {
          cookie: ada.cookie,
          body: { key: "ada-third", destination: "/" },
        })
      ).status,
      409,
    );
    // Someone who isn't an approved affiliate can't make links.
    assert.equal(
      (
        await call("/api/affiliates/me/links", {
          cookie: outsider.cookie,
          body: { key: "outsider", destination: "/" },
        })
      ).status,
      404,
    );

    // Following a link lands on its page with the cookie, tagged with the
    // key, for the group's cookie days. Crawlers aren't counted.
    const followed = await follow("ada-yt");
    assert.equal(
      followed.location,
      "http://localhost:4300/pricing?plan=pro#compare",
    );
    assert.equal(followed.cookie, `affiliate_ref=${adaRow.code}.ada-yt`);
    assert.equal(followed.maxAge, String(90 * 86_400));
    const crawled = await follow("ada-yt", {
      userAgent: "Slackbot-LinkExpanding 1.0",
    });
    assert.equal(crawled.location, followed.location);
    assert.equal(crawled.cookie, undefined);
    // The main link lands on the group's landing page, untagged.
    const main = await follow(adaRow.code);
    assert.equal(main.location, "http://localhost:4300/pricing");
    assert.equal(main.cookie, `affiliate_ref=${adaRow.code}`);
    // A live cookie isn't replaced.
    assert.equal(
      (await follow("ada-yt", { cookie: main.cookie })).cookie,
      undefined,
    );
    assert.equal(
      (await follow("no-such-link")).location,
      "http://localhost:4300/",
    );

    // The visit counts under the link; the sign-up and the commission too,
    // at the group's rate.
    const kim = await account("Kim", { cookie: followed.cookie });
    const kimOrg = await createOrganization(
      "Kimco",
      `${kim.cookie}; ${followed.cookie}`,
    );
    // Pay after the group and its members were set up.
    clock = new Date(clock.getTime() + 2 * hour);
    const firstInvoice = await pay(kimOrg, new Date(clock.getTime() - hour));
    const commission = async (invoiceId: string) =>
      (
        await db
          .select()
          .from(schema.affiliateCommissions)
          .where(eq(schema.affiliateCommissions.invoiceId, invoiceId))
      )[0];
    assert.equal((await commission(firstInvoice))?.amount, 3_000);
    assert.equal((await commission(firstInvoice))?.tag, "ada-yt");
    const dashboard = await ok<AffiliateDashboard>(
      await call("/api/affiliates/me/dashboard", { cookie: ada.cookie }),
    );
    const ytLink = dashboard.links.find((link) => link.key === "ada-yt");
    // Two people followed it (the crawler didn't count).
    assert.equal(ytLink?.visits, 2);
    assert.equal(ytLink?.signups, 1);
    assert.equal(ytLink?.customers, 1);
    assert.deepEqual(ytLink?.earnings, [{ currency: "usd", amount: 3_000 }]);
    assert.equal(dashboard.maxLinks, 2);
    assert.equal(dashboard.group.id, creators.group.id);
    assert.equal(dashboard.rate.source, "group");

    // A new group rate applies to invoices paid after it.
    clock = new Date(clock.getTime() + day);
    const lowered = await ok<GroupDetail>(
      await call(`/api/admin/affiliates/groups/${creators.group.id}`, {
        method: "PATCH",
        cookie: grace.cookie,
        body: { rate: { commissionPercent: 25, commissionMonths: null } },
      }),
    );
    assert.equal(lowered.rateHistory.length, 2);
    assert.equal(lowered.members.length, 1);
    // An invoice paid before the change, delivered late, keeps the old rate.
    const late = await pay(kimOrg, new Date(clock.getTime() - 2 * hour));
    assert.equal((await commission(late))?.amount, 3_000);
    clock = new Date(clock.getTime() + day);
    const second = await pay(kimOrg, new Date(clock.getTime() - hour));
    assert.equal((await commission(second))?.amount, 2_500);
    // Their own rate beats the group's.
    clock = new Date(clock.getTime() + day);
    await ok(
      await call(`/api/admin/affiliates/${adaRow.id}/rate`, {
        method: "PUT",
        cookie: grace.cookie,
        body: { rate: { commissionPercent: 40, commissionMonths: null } },
      }),
    );
    clock = new Date(clock.getTime() + day);
    const third = await pay(kimOrg, new Date(clock.getTime() - hour));
    assert.equal((await commission(third))?.amount, 4_000);
    // Going back to null returns them to the group's rate.
    await ok(
      await call(`/api/admin/affiliates/${adaRow.id}/rate`, {
        method: "PUT",
        cookie: grace.cookie,
        body: { rate: null },
      }),
    );
    // Moving them to the default group: its rate (the terms) from then on.
    clock = new Date(clock.getTime() + day);
    const moved = await ok<AdminAffiliateDetail>(
      await call(`/api/admin/affiliates/${adaRow.id}/group`, {
        method: "PUT",
        cookie: grace.cookie,
        body: { groupId: defaultGroupId },
      }),
    );
    assert.equal(moved.affiliate.group.id, defaultGroupId);
    assert.equal(moved.rate.source, "program");
    assert.equal(moved.links.length, 2);
    clock = new Date(clock.getTime() + day);
    const fourth = await pay(kimOrg, new Date(clock.getTime() - hour));
    assert.equal((await commission(fourth))?.amount, 2_000);

    // Deleting a link stops it; its name stays used.
    const ytId = ytLink?.id;
    assert.ok(ytId);
    await ok(
      await call(`/api/affiliates/me/links/${ytId}`, {
        method: "DELETE",
        cookie: ada.cookie,
      }),
    );
    assert.equal((await follow("ada-yt")).location, "http://localhost:4300/");
    // An admin makes links past the group's limit, and edits them.
    const adminMade = await ok<{ links: { id: string; key: string }[] }>(
      await call(`/api/admin/affiliates/${adaRow.id}/links`, {
        cookie: grace.cookie,
        body: { key: "ada-podcast", destination: "/" },
      }),
      201,
    );
    const podcast = adminMade.links.find((link) => link.key === "ada-podcast");
    assert.ok(podcast);
    await ok(
      await call(`/api/admin/affiliates/${adaRow.id}/links/${podcast.id}`, {
        method: "PATCH",
        cookie: grace.cookie,
        body: { destination: "/features" },
      }),
    );
    assert.equal(
      (await follow("ada-podcast")).location,
      "http://localhost:4300/features",
    );
    assert.equal(
      (
        await call(`/api/admin/affiliates/${adaRow.id}/links`, {
          cookie: grace.cookie,
          body: { key: "ada-yt", destination: "/" },
        })
      ).status,
      409,
    );

    // An invite-only group: a join link isn't enough.
    const vip = await ok<GroupDetail>(
      await call("/api/admin/affiliates/groups", {
        cookie: grace.cookie,
        body: {
          name: "VIP",
          slug: `vip-${suffix.slice(0, 8)}`,
          applications: "invite",
          rate: { commissionPercent: 35, commissionMonths: 24 },
        },
      }),
      201,
    );
    groupIds.push(vip.group.id);
    assert.equal(
      (
        await call("/api/affiliates/me", {
          cookie: lin.cookie,
          body: application({ group: vip.group.slug }),
        })
      ).status,
      403,
    );
    const invite = await ok<AffiliateInvite>(
      await call("/api/admin/affiliates/invites", {
        cookie: grace.cookie,
        body: { email: lin.email.toUpperCase(), groupId: vip.group.id },
      }),
      201,
    );
    assert.equal(invite.status, "pending");
    assert.equal(invite.email, lin.email);
    await affiliates.idle();
    assert.equal(sent(lin.email)[0]?.url, invite.link);
    const token = new URL(invite.link).searchParams.get("invite");
    assert.ok(token);
    const invited = await ok<PublicProgram>(
      await call(`/api/affiliates/program?invite=${token}`),
    );
    assert.equal(invited.group?.name, "VIP");
    assert.equal(invited.terms.commissionPercent, 35);
    assert.equal(invited.invite?.status, "pending");
    // Someone else signed in can't use it.
    assert.equal(
      (
        await call("/api/affiliates/me", {
          cookie: outsider.cookie,
          body: application({ invite: token }),
        })
      ).status,
      403,
    );
    const linOverview = await ok<AffiliateOverview>(
      await call("/api/affiliates/me", {
        cookie: lin.cookie,
        body: application({ invite: token }),
      }),
      201,
    );
    await affiliateOf(lin.id);
    assert.equal(linOverview.affiliate?.status, "approved");
    assert.equal(linOverview.affiliate?.group.id, vip.group.id);
    assert.equal(linOverview.terms.commissionMonths, 24);
    const invites = await ok<{ invites: AffiliateInvite[] }>(
      await call("/api/admin/affiliates/invites", { cookie: grace.cookie }),
    );
    assert.equal(
      invites.invites.find((row) => row.id === invite.id)?.status,
      "accepted",
    );
    assert.equal(
      (
        await call(`/api/admin/affiliates/invites/${invite.id}`, {
          method: "DELETE",
          cookie: grace.cookie,
        })
      ).status,
      409,
    );
    // Inviting an affiliate again is refused.
    assert.equal(
      (
        await call("/api/admin/affiliates/invites", {
          cookie: grace.cookie,
          body: { email: lin.email },
        })
      ).status,
      409,
    );

    // The default group reviews applications; an admin approves into a
    // group of their choosing.
    const bobOverview = await ok<AffiliateOverview>(
      await call("/api/affiliates/me", {
        cookie: bob.cookie,
        body: application(),
      }),
      201,
    );
    assert.equal(bobOverview.affiliate?.status, "applied");
    assert.equal(bobOverview.affiliate?.group.id, defaultGroupId);
    await affiliates.idle();
    assert.equal(
      sent(grace.email).at(-1)?.subject,
      "New affiliate application",
    );
    const bobRow = await affiliateOf(bob.id);
    const waiting = await ok<{ applications: AdminAffiliate[] }>(
      await call(`/api/admin/affiliates/applications?group=${defaultGroupId}`, {
        cookie: grace.cookie,
      }),
    );
    assert.ok(waiting.applications.some((row) => row.id === bobRow.id));
    const bobApproved = await ok<AdminAffiliate>(
      await call(`/api/admin/affiliates/${bobRow.id}/decision`, {
        cookie: grace.cookie,
        body: { decision: "approve", groupId: creators.group.id },
      }),
    );
    assert.equal(bobApproved.group.id, creators.group.id);
    assert.equal(bobApproved.commissionPercent, 25);
    const inCreators = await ok<{ affiliates: AdminAffiliate[] }>(
      await call(`/api/admin/affiliates?group=${creators.group.id}`, {
        cookie: grace.cookie,
      }),
    );
    assert.deepEqual(
      inCreators.affiliates.map((row) => row.id),
      [bobRow.id],
    );

    // A group with members can't be archived; an empty one can, and then
    // nobody joins it.
    assert.equal(
      (
        await call(
          `/api/admin/affiliates/groups/${creators.group.id}/archive`,
          {
            cookie: grace.cookie,
            body: { archived: true },
          },
        )
      ).status,
      409,
    );
    assert.equal(
      (
        await call(`/api/admin/affiliates/groups/${defaultGroupId}/archive`, {
          cookie: grace.cookie,
          body: { archived: true },
        })
      ).status,
      409,
    );
    await ok(
      await call(`/api/admin/affiliates/${bobRow.id}/group`, {
        method: "PUT",
        cookie: grace.cookie,
        body: { groupId: defaultGroupId },
      }),
    );
    const archived = await ok<GroupDetail>(
      await call(`/api/admin/affiliates/groups/${creators.group.id}/archive`, {
        cookie: grace.cookie,
        body: { archived: true },
      }),
    );
    assert.ok(archived.group.archivedAt);
    assert.equal(
      (await call(`/api/affiliates/program?group=${creators.group.slug}`))
        .status,
      404,
    );
    assert.equal(
      (
        await call(`/api/admin/affiliates/${bobRow.id}/group`, {
          method: "PUT",
          cookie: grace.cookie,
          body: { groupId: creators.group.id },
        })
      ).status,
      409,
    );

    // Moving the default keeps everyone on the rate they had: affiliates of
    // the old default stay there.
    await ok(
      await call(`/api/admin/affiliates/groups/${vip.group.id}/default`, {
        cookie: grace.cookie,
        body: {},
      }),
    );
    try {
      const bobNow = await ok<AdminAffiliateDetail>(
        await call(`/api/admin/affiliates/${bobRow.id}`, {
          cookie: grace.cookie,
        }),
      );
      assert.equal(bobNow.affiliate.group.id, defaultGroupId);
      const programNow = await ok<PublicProgram>(
        await call("/api/affiliates/program"),
      );
      assert.equal(programNow.group?.name, "VIP");
      assert.equal(programNow.group?.applications, "invite");
    } finally {
      await call(`/api/admin/affiliates/groups/${defaultGroupId}/default`, {
        cookie: grace.cookie,
        body: {},
      });
    }
    const restored = await ok<{ groups: AffiliateGroup[] }>(
      await call("/api/admin/affiliates/groups", { cookie: grace.cookie }),
    );
    assert.equal(restored.groups[0]?.id, defaultGroupId);
    assert.equal(restored.groups.at(-1)?.id, creators.group.id);
  } finally {
    await affiliates.idle();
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
        .delete(schema.affiliateInvites)
        .where(inArray(schema.affiliateInvites.affiliateId, affiliateIds));
      await db
        .delete(schema.affiliates)
        .where(inArray(schema.affiliates.id, affiliateIds));
    }
    if (groupIds.length) {
      await db
        .delete(schema.affiliateInvites)
        .where(inArray(schema.affiliateInvites.groupId, groupIds));
      await db
        .delete(schema.affiliateGroupMemberships)
        .where(inArray(schema.affiliateGroupMemberships.groupId, groupIds));
      await db
        .delete(schema.affiliateGroupRateChanges)
        .where(inArray(schema.affiliateGroupRateChanges.groupId, groupIds));
      await db
        .delete(schema.affiliateGroups)
        .where(inArray(schema.affiliateGroups.id, groupIds));
    }
    for (const id of users)
      await db.delete(schema.user).where(eq(schema.user.id, id));
    await pool.end();
  }
});
