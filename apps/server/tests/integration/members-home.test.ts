import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  type MembersHome,
  membersHomePageSlug,
  orderLimits,
  readMembersHome,
} from "@repo/contracts";
import { and, createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { createBilling } from "../../src/modules/billing/service.js";
import type { BillingGateway } from "../../src/modules/billing/stripe.js";
import { templateRows } from "../../src/modules/pages/template-patch.js";
import { readDownloadToken } from "../../src/modules/store/downloads.js";
import { testIp } from "./client-ip.js";

/*
 * Members' home (PRD 101, part A), against a database: the signed-in
 * member's own home (where to pick up, their courses and the ones their
 * plan opens, fresh download links that expire, their membership, orders
 * and newsletter), never another member's; a new member's empty state;
 * Manage billing and Cancel through billing's portal route, with Stripe
 * faked and its webhook fed signed fixtures (the only writer of the
 * subscription); newsletter choices by a verified address only; the
 * settings (admins only, audited); and the page itself, rendered for each
 * member and kept by no one.
 */

const webhookSecret = "whsec_starter_members_home_test";
const secret = "test-secret-with-at-least-thirty-two-characters";
const browser =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15";

function sign(payload: string) {
  const timestamp = Math.floor(Date.now() / 1000);
  const digest = createHmac("sha256", webhookSecret)
    .update(`${timestamp}.${payload}`)
    .digest("hex");
  return `t=${timestamp},v1=${digest}`;
}

// A stand-in for the web app's render bundle: on members' home it asks for
// the member's own home, as the real one does, and greets them.
const renderEntry = `
export async function render({ url, fetch }) {
  const path = new URL(url, "http://site.invalid").pathname;
  const body = await (await fetch("/api/pages?path=" + encodeURIComponent(path))).json();
  const members = body.page?.slug === ${JSON.stringify(membersHomePageSlug)};
  const answer = members ? await fetch("/api/members/home") : null;
  const home = answer?.ok ? await answer.json() : null;
  return {
    html: "<main>" + (home ? "Hello " + home.member.name : "Sign in") + "</main>",
    head: { meta: [], links: [] },
    css: "",
    state: null,
    holdMain: false,
    siteMode: "live",
    locks: members,
  };
}
`;

test("members' home: each member's own, the empty state, billing through the portal, email and settings", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const template = createServer((request, response) => {
    if (request.url?.endsWith("index.html")) {
      response.setHeader("content-type", "text/html");
      response.end(
        '<!doctype html><html><head><title>Site</title></head><body><div id="root"></div></body></html>',
      );
    } else {
      response.setHeader("content-type", "application/json");
      response.end("{}");
    }
  });
  await new Promise<void>((resolve) =>
    template.listen(0, "127.0.0.1", resolve),
  );
  const port = (template.address() as AddressInfo).port;
  const bundle = mkdtempSync(join(tmpdir(), "members-home-render-"));
  const entry = join(bundle, "entry-server.mjs");
  writeFileSync(entry, renderEntry);
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: secret,
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    WEB_TEMPLATE_URL: `http://127.0.0.1:${port}`,
    WEB_SSR_ENTRY: entry,
    STRIPE_SECRET_KEY: "sk_test_starter_members_home",
    STRIPE_WEBHOOK_SECRET: webhookSecret,
    STRIPE_PRICE_PRO: "price_pro_test",
    STRIPE_PRICE_TEAM: "price_team_test",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);

  // Stripe, faked: the portal sessions asked for.
  const portals: Parameters<BillingGateway["createPortal"]>[0][] = [];
  const gateway: BillingGateway = {
    async createCustomer() {
      return `cus_${suffix}`;
    },
    async createCheckout() {
      return "https://checkout.stripe.com/unused";
    },
    async createPortal(input) {
      portals.push(input);
      return `https://billing.stripe.com/p/session/test_${suffix}`;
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
  const billing = createBilling(db, env, { gateway });
  const auth = createAuth(db, env);
  const app = createApp(db, auth, env, undefined, billing);

  const users: string[] = [];
  const emails: string[] = [];
  const orgs: string[] = [];
  const courseIds: string[] = [];
  const productIds: string[] = [];
  const orderIds: string[] = [];
  const pageIds: string[] = [];
  const events: string[] = [];
  // The settings row as it was (or none), put back as it was at the end.
  const [settingsBefore] = await db.select().from(schema.siteSettings);
  const homePath = readMembersHome(settingsBefore?.membersHome).path;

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
        "user-agent": browser,
        "x-forwarded-for": testIp(),
        ...(cookie ? { cookie } : {}),
        ...headers,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }
  async function ok<T = Record<string, never>>(
    response: Response,
    status = 200,
  ): Promise<T> {
    assert.equal(response.status, status, await response.clone().text());
    return response.json() as Promise<T>;
  }
  async function signup(name: string) {
    const email = `${name}-${suffix}@example.com`;
    emails.push(email);
    const response = await auth.api.signUpEmail({
      body: { email, name, password: "correct-horse-battery-staple" },
      asResponse: true,
    });
    assert.equal(response.status, 200, await response.clone().text());
    const result = await response.json();
    users.push(result.user.id);
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    return { cookie, id: result.user.id as string, email };
  }
  const verify = (userId: string) =>
    db
      .update(schema.user)
      .set({ emailVerified: true })
      .where(eq(schema.user.id, userId));
  function fixture(name: string, organizationId: string, userId: string) {
    return readFileSync(
      new URL(`../fixtures/stripe/${name}.json`, import.meta.url),
      "utf8",
    )
      .replaceAll("{{suffix}}", suffix)
      .replaceAll("{{organizationId}}", organizationId)
      .replaceAll("{{userId}}", userId);
  }
  async function deliver(payload: string) {
    events.push(JSON.parse(payload).id);
    const response = await app.request("/api/billing/webhook", {
      method: "POST",
      headers: { "stripe-signature": sign(payload) },
      body: payload,
    });
    assert.equal(response.status, 200, await response.clone().text());
  }
  const homeOf = async (cookie: string) => {
    const response = await call("GET", "/api/members/home", cookie);
    const home = await ok<MembersHome>(response);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    return home;
  };
  const visit = async (path: string, cookie?: string) => {
    const response = await call("GET", path, cookie, undefined, {
      "X-Render-Request": "1",
    });
    return {
      status: response.status,
      html: await response.text(),
      cache: response.headers.get("cache-control"),
    };
  };
  // A course, published, with its lessons' pages published too.
  async function course(
    title: string,
    access: { free: boolean; plans: string[] },
    lessons: string[],
    admin: string,
  ) {
    const created = await ok<{
      id: string;
      modules: { id: string }[];
    }>(
      await call("POST", "/api/admin/courses", admin, {
        title,
        slug: `${title.toLowerCase().replaceAll(" ", "-")}-${suffix}`,
      }),
      201,
    );
    courseIds.push(created.id);
    const added: { id: string; pageId: string }[] = [];
    for (const name of lessons) {
      const answer = await ok<{ lesson: { id: string; pageId: string } }>(
        await call("POST", `/api/admin/courses/${created.id}/lessons`, admin, {
          moduleId: created.modules[0]?.id,
          title: name,
          preview: false,
          minutes: 5,
        }),
        201,
      );
      added.push(answer.lesson);
      await ok(
        await call(
          "POST",
          `/api/admin/pages/${answer.lesson.pageId}/publish`,
          admin,
        ),
      );
    }
    const current = await ok<{ updatedAt: string }>(
      await call("GET", `/api/admin/courses/${created.id}`, admin),
    );
    await ok(
      await call("PUT", `/api/admin/courses/${created.id}`, admin, {
        status: "published",
        summary: `${title}, start to finish.`,
        access: { ...access, email: false, feature: null },
        baseUpdatedAt: current.updatedAt,
      }),
    );
    return { id: created.id, title, lessons: added };
  }

  // Members' home's page as it was, if this database has it: unpublished
  // while the test checks a site without it, then put back.
  const [hadPage] = await db
    .select({
      id: schema.pages.id,
      published: schema.pages.published,
      publishedAt: schema.pages.publishedAt,
    })
    .from(schema.pages)
    .where(eq(schema.pages.slug, membersHomePageSlug));

  try {
    const admin = await signup("mh-admin");
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, admin.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, admin.id));
    const ada = await signup("mh-ada");
    const bo = await signup("mh-bo");
    await verify(ada.id);

    // Before its page is there and published, members' home isn't ready:
    // sign-ins land in the app and its address shows what it did before
    // (at /home, the home page).
    if (hadPage?.publishedAt)
      await db
        .update(schema.pages)
        .set({ published: null, publishedAt: null })
        .where(eq(schema.pages.id, hadPage.id));
    const notReady = await ok<{ ready: boolean }>(
      await call("GET", "/api/site/members-home"),
    );
    assert.equal(notReady.ready, false);
    const before = (await (
      await call("GET", `/api/pages?path=${encodeURIComponent(homePath)}`)
    ).json()) as { page?: { slug: string } };
    assert.notEqual(before.page?.slug, membersHomePageSlug);
    const beforeVisit = await visit(homePath, ada.cookie);
    assert.doesNotMatch(beforeVisit.html, /Hello/);

    // Members' home's page, as the site patch adds it, published.
    const row = templateRows().find(
      (page) => page.slug === membersHomePageSlug,
    );
    assert.ok(row, "the template has members' home");
    const published = {
      title: row.title,
      description: row.description,
      content: row.content,
    };
    let membersPageId = hadPage?.id;
    if (hadPage)
      await db
        .update(schema.pages)
        .set({
          published: hadPage.published ?? published,
          publishedAt: hadPage.publishedAt ?? new Date(),
        })
        .where(eq(schema.pages.id, hadPage.id));
    else {
      membersPageId = crypto.randomUUID();
      pageIds.push(membersPageId);
      await db.insert(schema.pages).values({
        id: membersPageId,
        slug: row.slug,
        title: row.title,
        description: row.description,
        content: row.content,
        published,
        publishedAt: new Date(),
      });
    }
    const nowReady = await ok<{ ready: boolean }>(
      await call("GET", "/api/site/members-home"),
    );
    assert.equal(nowReady.ready, true);

    // Signed out: no home.
    assert.equal((await call("GET", "/api/members/home")).status, 401);
    assert.equal(
      (
        await call("PUT", "/api/members/home/email", undefined, {
          topics: null,
        })
      ).status,
      401,
    );

    // A new member: nothing yet, so the site's offers.
    const free = await course(
      "Members home free",
      { free: true, plans: [] },
      ["Hello", "Next steps"],
      admin.cookie,
    );
    const pro = await course(
      "Members home pro",
      { free: false, plans: ["pro"] },
      ["Deep dive"],
      admin.cookie,
    );
    const fresh = await homeOf(bo.cookie);
    assert.equal(fresh.path, homePath);
    assert.deepEqual(fresh.member, { name: "mh-bo", email: bo.email });
    assert.equal(fresh.continue, null);
    assert.deepEqual(fresh.courses, []);
    assert.deepEqual(fresh.included, []);
    assert.deepEqual(fresh.downloads, []);
    assert.equal(fresh.membership, null);
    assert.deepEqual(fresh.orders, []);
    assert.equal(fresh.email.status, null);
    assert.equal(fresh.email.verified, false);
    assert.ok(fresh.offers.courses.length > 0, "free courses are offered");
    assert.ok(
      fresh.offers.courses.every(
        (offer) => offer.access.free || offer.access.email,
      ),
    );

    // Ada: on Pro, through Stripe's webhook (the only writer).
    const workspace = await ok<{ id: string }>(
      await call("POST", "/api/auth/organization/create", ada.cookie, {
        name: "Ada's",
        slug: `mh-ada-${suffix}`,
      }),
    );
    orgs.push(workspace.id);
    await deliver(fixture("checkout.session.completed", workspace.id, ada.id));
    const created = fixture(
      "customer.subscription.created",
      workspace.id,
      ada.id,
    );
    await deliver(created);

    // She opens the free course's first lesson and stops 42 seconds in.
    const [hello] = free.lessons;
    assert.ok(hello);
    await ok(
      await call("POST", `/api/courses/lessons/${hello.id}/open`, ada.cookie),
    );
    await ok(
      await call(
        "PUT",
        `/api/courses/lessons/${hello.id}/progress`,
        ada.cookie,
        { seconds: 42 },
      ),
    );

    // She bought a download.
    const productId = `mh-guide-${suffix}`;
    productIds.push(productId);
    await db.insert(schema.storeProducts).values({
      id: productId,
      slug: productId,
      title: "The members' guide",
      kind: "digital",
      status: "active",
      price: 1500,
      download: "/media/members-guide.pdf",
    });
    await db
      .insert(schema.storeVariants)
      .values({ id: `${productId}-v`, productId, stock: 0 });
    const orderId = `mh-order-${suffix}`;
    orderIds.push(orderId);
    const [order] = await db
      .insert(schema.storeOrders)
      .values({
        id: orderId,
        status: "paid",
        userId: ada.id,
        currency: "GBP",
        subtotal: 1500,
        total: 1500,
        email: ada.email,
        name: "Ada",
        country: "GB",
        paidAt: new Date(),
      })
      .returning({ number: schema.storeOrders.number });
    await db.insert(schema.storeOrderItems).values({
      id: `${orderId}-0`,
      orderId,
      position: 0,
      productId,
      variantId: `${productId}-v`,
      title: "The members' guide",
      kind: "digital",
      unitPrice: 1500,
      quantity: 1,
      tracked: false,
    });

    // And she's on the newsletter.
    const joined = await ok<MembersHome["email"]>(
      await call("POST", "/api/members/home/email/subscribe", ada.cookie, {
        consent: "Send me the newsletter.",
        elapsedMs: 5_000,
      }),
    );
    assert.equal(joined.status, "pending");
    await db
      .update(schema.subscribers)
      .set({ status: "confirmed", confirmedAt: new Date() })
      .where(eq(schema.subscribers.email, ada.email.toLowerCase()));

    const home = await homeOf(ada.cookie);
    assert.equal(home.member.email, ada.email);
    // Continue: the lesson, where the video stopped.
    assert.equal(home.continue?.course.id, free.id);
    assert.equal(home.continue?.lesson.id, hello.id);
    assert.equal(home.continue?.lesson.number, 1);
    assert.equal(home.continue?.seconds, 42);
    assert.equal(home.continue?.lessons, 2);
    assert.equal(home.continue?.done, 0);
    // Her course, and the one her plan opens that she hasn't started.
    assert.deepEqual(
      home.courses.map((each) => each.id),
      [free.id],
    );
    assert.equal(home.courses[0]?.resume?.seconds, 42);
    assert.ok(home.included.some((each) => each.id === pro.id));
    assert.ok(!home.included.some((each) => each.id === free.id));
    // Her download: a fresh link to her own order, that expires.
    assert.equal(home.downloads.length, 1);
    const [download] = home.downloads;
    assert.equal(download?.title, "The members' guide");
    assert.equal(download?.from, "order");
    assert.equal(download?.orderNumber, order?.number);
    assert.ok(download?.url.startsWith(env.APP_ORIGIN));
    const expiresAt = new Date(download?.expiresAt ?? 0).getTime();
    const days = orderLimits.downloadDays * 86_400_000;
    assert.ok(expiresAt > Date.now() + days - 60_000, "a fresh link");
    assert.ok(expiresAt <= Date.now() + days + 1000);
    const token = download?.url.split("/").pop() ?? "";
    const claim = readDownloadToken(secret, token);
    assert.notEqual(claim, "invalid");
    if (claim !== "invalid") {
      assert.equal(claim.orderId, orderId);
      assert.equal(claim.expired, false);
    }
    const later = readDownloadToken(
      secret,
      token,
      new Date(Date.now() + days + 60_000),
    );
    assert.ok(later !== "invalid" && later.expired, "the link expires");
    // Her membership: Pro, with Manage billing and Cancel.
    assert.equal(home.membership?.organization.id, workspace.id);
    assert.equal(home.membership?.plan, "pro");
    assert.equal(home.membership?.status, "active");
    assert.equal(home.membership?.canManage, true);
    assert.equal(home.membership?.manage, true);
    assert.equal(home.membership?.cancel, true);
    assert.equal(home.membership?.endsAt, null);
    assert.ok(home.membership?.renewsAt);
    assert.deepEqual(home.membership?.upgrades, []);
    assert.ok(home.membership?.includes.includes(pro.title));
    // Her order and her newsletter.
    assert.deepEqual(
      home.orders.map((each) => each.id),
      [orderId],
    );
    assert.equal(home.email.status, "confirmed");
    assert.equal(home.email.topics, null);
    assert.deepEqual(home.offers, {
      courses: [],
      products: [],
      newsletter: false,
    });

    // Bo still sees none of it.
    const other = await homeOf(bo.cookie);
    assert.equal(other.member.email, bo.email);
    assert.equal(other.continue, null);
    assert.deepEqual(other.courses, []);
    assert.deepEqual(other.included, []);
    assert.deepEqual(other.downloads, []);
    assert.equal(other.membership, null);
    assert.deepEqual(other.orders, []);
    assert.equal(other.email.address, bo.email);

    // Manage billing: Stripe's portal, back to members' home.
    const billingPortal = `/api/organizations/${workspace.id}/billing/portal`;
    const managed = await ok<{ url: string }>(
      await call("POST", billingPortal, ada.cookie, {
        returnPath: homePath,
        flow: "manage",
      }),
    );
    assert.match(managed.url, /^https:\/\/billing\.stripe\.com\//);
    assert.deepEqual(portals.at(-1), {
      customerId: `cus_${suffix}`,
      returnUrl: `${env.APP_ORIGIN}${homePath}`,
    });
    // Without a body, as the Billing tab asks: back to the Billing tab.
    await ok(await call("POST", billingPortal, ada.cookie));
    assert.notEqual(portals.at(-1)?.returnUrl, `${env.APP_ORIGIN}${homePath}`);
    assert.equal(portals.at(-1)?.cancelSubscription, undefined);
    // Cancel: Stripe's own cancel step for her subscription.
    await ok(
      await call("POST", billingPortal, ada.cookie, {
        returnPath: homePath,
        flow: "cancel",
      }),
    );
    assert.deepEqual(portals.at(-1), {
      customerId: `cus_${suffix}`,
      returnUrl: `${env.APP_ORIGIN}${homePath}`,
      cancelSubscription: `sub_${suffix}`,
    });
    // Nowhere but the site, and never for someone else's workspace.
    assert.equal(
      (
        await call("POST", billingPortal, ada.cookie, {
          returnPath: "//elsewhere.example",
        })
      ).status,
      400,
    );
    const asked = portals.length;
    const outsider = await call("POST", billingPortal, bo.cookie, {
      returnPath: homePath,
      flow: "cancel",
    });
    assert.ok([403, 404].includes(outsider.status), String(outsider.status));
    assert.equal(portals.length, asked);

    // She cancels on Stripe's page: its webhook says so, and her home shows
    // when it ends, with nothing left to cancel.
    const cancelled = JSON.parse(created);
    cancelled.id = `evt_mh_cancel_${suffix}`;
    cancelled.type = "customer.subscription.updated";
    cancelled.created += 60;
    cancelled.data.object.cancel_at_period_end = true;
    await deliver(JSON.stringify(cancelled));
    const ending = await homeOf(ada.cookie);
    assert.equal(ending.membership?.cancel, false);
    assert.equal(ending.membership?.manage, true);
    assert.ok(ending.membership?.endsAt);
    assert.equal(ending.membership?.renewsAt, null);
    assert.equal(
      (
        await call("POST", billingPortal, ada.cookie, {
          returnPath: homePath,
          flow: "cancel",
        })
      ).status,
      409,
    );

    // Her newsletter: every topic, unsubscribe from everything, and back.
    const everyTopic = await ok<MembersHome["email"]>(
      await call("PUT", "/api/members/home/email", ada.cookie, {
        topics: null,
      }),
    );
    assert.equal(everyTopic.status, "confirmed");
    assert.equal(everyTopic.topics, null);
    const left = await ok<MembersHome["email"]>(
      await call("POST", "/api/members/home/email/unsubscribe", ada.cookie),
    );
    assert.equal(left.status, "unsubscribed");
    const back = await ok<MembersHome["email"]>(
      await call("POST", "/api/members/home/email/resubscribe", ada.cookie),
    );
    assert.equal(back.status, "confirmed");

    // Bo's address isn't verified: nothing to change, and nothing read.
    assert.equal(
      (
        await call("PUT", "/api/members/home/email", bo.cookie, {
          topics: null,
        })
      ).status,
      403,
    );
    assert.equal(
      (await call("POST", "/api/members/home/email/unsubscribe", bo.cookie))
        .status,
      403,
    );
    // Nor can it be signed up: it isn't his until it's verified.
    assert.equal(
      (
        await call("POST", "/api/members/home/email/subscribe", bo.cookie, {
          consent: "Send me the newsletter.",
          elapsedMs: 5_000,
        })
      ).status,
      403,
    );
    const unlisted = await db
      .select({ id: schema.subscribers.id })
      .from(schema.subscribers)
      .where(eq(schema.subscribers.email, bo.email.toLowerCase()));
    assert.deepEqual(unlisted, []);
    // Verified, but not on the list.
    await verify(bo.id);
    assert.equal(
      (
        await call("PUT", "/api/members/home/email", bo.cookie, {
          topics: null,
        })
      ).status,
      404,
    );
    // The signup forms' bot check: too quick, or no timing at all, is
    // answered as sent and no one is emailed or listed.
    for (const timing of [{ elapsedMs: 100 }, {}]) {
      const tooQuick = await ok<MembersHome["email"]>(
        await call("POST", "/api/members/home/email/subscribe", bo.cookie, {
          consent: "Send me the newsletter.",
          ...timing,
        }),
      );
      assert.equal(tooQuick.status, null);
    }
    const pending = await ok<MembersHome["email"]>(
      await call("POST", "/api/members/home/email/subscribe", bo.cookie, {
        consent: "Send me the newsletter.",
        elapsedMs: 5_000,
      }),
    );
    assert.equal(pending.status, "pending");
    assert.equal(pending.address, bo.email);

    // Upgrade bills the workspace the card names: with nothing paid for,
    // the one a paywall's checkout bills (one he manages, his active one
    // first), not his oldest.
    const workspaceIds: string[] = [];
    for (const name of ["first", "second"]) {
      const made = await ok<{ id: string }>(
        await call("POST", "/api/auth/organization/create", bo.cookie, {
          name: `Bo's ${name}`,
          slug: `mh-bo-${name}-${suffix}`,
        }),
      );
      orgs.push(made.id);
      workspaceIds.push(made.id);
    }
    const [, active] = workspaceIds;
    await ok(
      await call("POST", "/api/auth/organization/set-active", bo.cookie, {
        organizationId: active,
      }),
    );
    const payer = await ok<{ workspace: { id: string } | null }>(
      await call("GET", "/api/site/paywall-payer", bo.cookie),
    );
    assert.equal(payer.workspace?.id, active);
    const upgrading = await homeOf(bo.cookie);
    assert.equal(upgrading.membership?.organization.id, active);
    assert.ok(upgrading.membership?.upgrades.length, "Upgrade is offered");

    // The page: members' home's system page at its address, for whoever
    // asks, never kept and never indexed.
    const pageAnswer = await call(
      "GET",
      `/api/pages?path=${encodeURIComponent(homePath)}`,
    );
    const page = await ok<{ page: { slug: string }; path: string }>(pageAnswer);
    assert.equal(page.page.slug, membersHomePageSlug);
    assert.equal(page.path, homePath);
    assert.equal(pageAnswer.headers.get("cache-control"), "private, no-store");
    assert.equal(pageAnswer.headers.get("x-robots-tag"), "noindex");
    // Rendered on the server for each member, with their own home.
    const adaPage = await visit(homePath, ada.cookie);
    assert.equal(adaPage.status, 200);
    assert.match(adaPage.html, /Hello mh-ada/);
    assert.equal(adaPage.cache, "private, no-store");
    const boPage = await visit(homePath, bo.cookie);
    assert.match(boPage.html, /Hello mh-bo/);
    assert.doesNotMatch(boPage.html, /mh-ada/);
    const signedOut = await visit(homePath);
    assert.match(signedOut.html, /Sign in/);
    assert.doesNotMatch(signedOut.html, /Hello/);
    // It can't be deleted.
    assert.equal(
      (await call("DELETE", `/api/admin/pages/${membersPageId}`, admin.cookie))
        .status,
      400,
    );

    // Its settings: public to read, admins alone change them.
    const publicSettings = await call("GET", "/api/site/members-home");
    assert.deepEqual(await ok(publicSettings), {
      ...readMembersHome(settingsBefore?.membersHome),
      ready: true,
    });
    assert.equal(
      publicSettings.headers.get("cache-control"),
      "public, max-age=60",
    );
    assert.equal(
      (await call("GET", "/api/admin/site/members-home", ada.cookie)).status,
      403,
    );
    const choice = { path: `/club-${suffix}`, landing: "back" };
    assert.equal(
      (await call("PUT", "/api/admin/site/members-home", undefined, choice))
        .status,
      401,
    );
    assert.equal(
      (await call("PUT", "/api/admin/site/members-home", ada.cookie, choice))
        .status,
      403,
    );
    // Not the app's own addresses, nor a malformed one.
    for (const path of ["/members", "/admin/home", "/Two Words"])
      assert.equal(
        (
          await call("PUT", "/api/admin/site/members-home", admin.cookie, {
            path,
            landing: "home",
          })
        ).status,
        400,
        path,
      );
    // Not a page's address.
    const takenId = crypto.randomUUID();
    pageIds.push(takenId);
    await db.insert(schema.pages).values({
      id: takenId,
      slug: `mh-taken-${suffix}`,
      title: "Taken",
      content: {},
    });
    assert.equal(
      (
        await call("PUT", "/api/admin/site/members-home", admin.cookie, {
          path: `/mh-taken-${suffix}`,
          landing: "home",
        })
      ).status,
      409,
    );
    const saved = await ok<{ path: string; landing: string; ready: boolean }>(
      await call("PUT", "/api/admin/site/members-home", admin.cookie, choice),
    );
    assert.equal(saved.path, choice.path);
    assert.equal(saved.landing, "back");
    assert.equal(saved.ready, true);
    assert.deepEqual(await ok(await call("GET", "/api/site/members-home")), {
      ...choice,
      ready: true,
    });
    const [audit] = await db
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.actorId, admin.id),
          eq(schema.auditLog.action, "site.members_home_updated"),
        ),
      );
    assert.ok(audit, "the change is in the audit log");
    // The page moved with it.
    const moved = await ok<{ page: { slug: string }; path: string }>(
      await call("GET", `/api/pages?path=${encodeURIComponent(choice.path)}`),
    );
    assert.equal(moved.page.slug, membersHomePageSlug);
    assert.equal((await homeOf(ada.cookie)).path, choice.path);
  } finally {
    template.close();
    rmSync(bundle, { recursive: true, force: true });
    if (hadPage)
      await db
        .update(schema.pages)
        .set({ published: hadPage.published, publishedAt: hadPage.publishedAt })
        .where(eq(schema.pages.id, hadPage.id));
    // Saving the settings made the row if there was none: later tests
    // expect a site that has never saved any.
    if (settingsBefore)
      await db
        .update(schema.siteSettings)
        .set({
          membersHome: settingsBefore.membersHome,
          updatedBy: settingsBefore.updatedBy,
          updatedAt: settingsBefore.updatedAt,
        })
        .where(eq(schema.siteSettings.id, settingsBefore.id));
    else await db.delete(schema.siteSettings);
    if (courseIds.length) {
      const lessonPages = await db
        .select({ id: schema.courseLessons.pageId })
        .from(schema.courseLessons)
        .where(inArray(schema.courseLessons.courseId, courseIds));
      await db
        .delete(schema.courses)
        .where(inArray(schema.courses.id, courseIds));
      pageIds.push(...lessonPages.map((page) => page.id));
    }
    if (pageIds.length)
      await db.delete(schema.pages).where(inArray(schema.pages.id, pageIds));
    if (orderIds.length)
      await db
        .delete(schema.storeOrders)
        .where(inArray(schema.storeOrders.id, orderIds));
    if (productIds.length)
      await db
        .delete(schema.storeProducts)
        .where(inArray(schema.storeProducts.id, productIds));
    if (events.length)
      await db
        .delete(schema.billingEvents)
        .where(inArray(schema.billingEvents.id, events));
    await db.delete(schema.subscribers).where(
      inArray(
        schema.subscribers.email,
        emails.map((email) => email.toLowerCase()),
      ),
    );
    if (orgs.length)
      await db
        .delete(schema.organization)
        .where(inArray(schema.organization.id, orgs));
    // The audit log is append-only; its rows stay.
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
