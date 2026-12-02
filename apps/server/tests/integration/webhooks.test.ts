import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer, type IncomingHttpHeaders } from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";
import {
  experimentCreateSchema,
  type WebhookDelivery,
  type WebhookDeliveryList,
  type WebhookEndpointCreated,
  type WebhookEndpointList,
  type WebhookPayload,
} from "@repo/contracts";
import { createDatabase, eq, gte, inArray, schema, sql } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAffiliates } from "../../src/modules/affiliates/service.js";
import { createAudience } from "../../src/modules/audience/service.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { createBilling } from "../../src/modules/billing/service.js";
import type { BillingGateway } from "../../src/modules/billing/stripe.js";
import { createExperiments } from "../../src/modules/experiments/service.js";
import { createAppEvents } from "../../src/modules/hooks/service.js";
import {
  addressBlocked,
  localWebhooksAllowed,
  refusedAddress,
  resolveTarget,
  WebhookAddressError,
} from "../../src/modules/webhooks/address.js";
import {
  createWebhooks,
  maskWebhookUrl,
  webhookBackoff,
} from "../../src/modules/webhooks/service.js";

// PRD 67: outbound webhooks. A local HTTP server stands in for Zapier, Make
// or a buyer's own system; nothing here reaches a real external address.

const stripeSecret = "whsec_starter_outbound_webhooks_test";
function stripeSignature(payload: string) {
  const timestamp = Math.floor(Date.now() / 1000);
  const digest = createHmac("sha256", stripeSecret)
    .update(`${timestamp}.${payload}`)
    .digest("hex");
  return `t=${timestamp},v1=${digest}`;
}

type Received = { path: string; headers: IncomingHttpHeaders; body: string };

async function waitFor<T>(
  check: () => Promise<T | undefined | null | false> | T | undefined | null,
  what: string,
  ms = 5_000,
): Promise<T> {
  const until = Date.now() + ms;
  for (;;) {
    const value = await check();
    if (value) return value as T;
    if (Date.now() > until) throw new Error(`Timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

test("addresses on private, loopback, link-local and mapped ranges are blocked", async () => {
  for (const address of [
    "127.0.0.1",
    "10.1.2.3",
    "172.16.0.1",
    "192.168.1.1",
    "169.254.169.254",
    "100.64.0.1",
    "0.0.0.0",
    "224.0.0.1",
    "::1",
    "::",
    "fd00::1",
    "fe80::1",
    "::ffff:127.0.0.1",
    "::ffff:7f00:1",
    "::ffff:10.0.0.1",
    "64:ff9b::a00:1",
    "2002:7f00:1::",
    // Outside global unicast (2000::/3): IPv4-translated, site-local,
    // multicast, discard.
    "::ffff:0:127.0.0.1",
    "::ffff:0:7f00:1",
    "fec0::1",
    "ff02::1",
    "100::1",
    "4000::1",
    "not-an-ip",
  ])
    assert.equal(addressBlocked(address), true, address);
  for (const address of ["93.184.215.14", "2606:4700::1111", "::ffff:8.8.8.8"])
    assert.equal(addressBlocked(address), false, address);

  // A host resolving to a private address is refused, as is one where any
  // of its addresses is private, and one that doesn't resolve, all with
  // the same message so internal names can't be mapped. The detail is for
  // the log.
  const lookup = async (host: string) =>
    host === "public.example"
      ? [{ address: "93.184.215.14", family: 4 }]
      : host === "sneaky.example"
        ? [
            { address: "93.184.215.14", family: 4 },
            { address: "10.0.0.5", family: 4 },
          ]
        : [];
  await resolveTarget("https://public.example/hook", { lookup });
  await resolveTarget("https://public.example:8443/hook", { lookup });
  const refusal = async (url: string) => {
    const error = await resolveTarget(url, { lookup }).then(
      () => assert.fail(`${url} was allowed`),
      (caught: unknown) => caught,
    );
    assert.ok(error instanceof WebhookAddressError);
    return error;
  };
  const sneaky = await refusal("https://sneaky.example/hook");
  const missing = await refusal("https://intranet.corp.example/hook");
  assert.equal(sneaky.message, refusedAddress);
  assert.equal(missing.message, refusedAddress);
  assert.match(sneaky.detail, /10\.0\.0\.5/);
  assert.match(missing.detail, /intranet\.corp\.example/);
  assert.match((await refusal("http://public.example/hook")).message, /https/);
  // Only 443 and 8443.
  for (const url of [
    "https://public.example:8080/hook",
    "https://public.example:22/hook",
    "https://public.example:80/hook",
  ])
    assert.match((await refusal(url)).message, /443/, url);
  // A slow nameserver can't hold an attempt: DNS has a deadline.
  const started = Date.now();
  await assert.rejects(
    resolveTarget("https://slow.example/hook", {
      lookup: () => new Promise(() => {}),
      timeoutMs: 200,
    }),
    WebhookAddressError,
  );
  assert.ok(Date.now() - started < 2_000);
  // The local flag lets http and any port reach loopback, and nothing else.
  await resolveTarget("http://127.0.0.1:9/hook", { allowLocal: true });
  await resolveTarget("http://localhost:9/hook", { allowLocal: true });
  await assert.rejects(
    resolveTarget("http://10.0.0.1/hook", { allowLocal: true }),
    /https/,
  );
  await assert.rejects(
    resolveTarget("https://10.0.0.1/hook", { allowLocal: true }),
    /can't send to that address/,
  );
  await assert.rejects(
    resolveTarget("https://localhost/hook"),
    /can't send to that address/,
  );

  // The flag only takes effect off production with the app on localhost.
  const base = {
    WEBHOOKS_ALLOW_LOCAL: "on",
    NODE_ENV: "development",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://127.0.0.1:4300",
  };
  assert.equal(localWebhooksAllowed(base), true);
  assert.equal(
    localWebhooksAllowed({ ...base, WEBHOOKS_ALLOW_LOCAL: "off" }),
    false,
  );
  assert.equal(
    localWebhooksAllowed({ ...base, NODE_ENV: "production" }),
    false,
  );
  assert.equal(
    localWebhooksAllowed({ ...base, APP_ORIGIN: "https://app.example.com" }),
    false,
  );
  assert.equal(
    localWebhooksAllowed({
      ...base,
      BETTER_AUTH_URL: "https://staging.example.com",
    }),
    false,
  );

  // What a viewer sees of an address.
  assert.equal(
    maskWebhookUrl("https://hooks.zapier.com/hooks/catch/123/abcd/?x=1"),
    "https://hooks.zapier.com/…bcd/",
  );
  assert.equal(maskWebhookUrl("https://example.com/"), "https://example.com/…");
});

test("outbound webhooks: signed, logged, retried with backoff, admin only", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    STRIPE_SECRET_KEY: "sk_test_starter_webhooks",
    STRIPE_WEBHOOK_SECRET: stripeSecret,
    STRIPE_PRICE_PRO: "price_pro_test",
    STRIPE_PRICE_TEAM: "price_team_test",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);

  // The receiver: records every request and answers what `answer` says.
  const received: Received[] = [];
  let answer = { status: 200, body: "ok" };
  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      received.push({
        path: request.url ?? "",
        headers: request.headers,
        body: Buffer.concat(chunks).toString("utf8"),
      });
      response.writeHead(answer.status, { "content-type": "text/plain" });
      response.end(answer.body);
    });
  });
  await new Promise<void>((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve()),
  );
  const port = (server.address() as AddressInfo).port;
  const hookUrl = `http://127.0.0.1:${port}/hook`;
  const otherUrl = `http://127.0.0.1:${port}/other`;
  const at = (path: string) => received.filter((entry) => entry.path === path);

  // Real time, until the retries step through the schedule.
  let clock: number | null = null;
  const webhooks = createWebhooks(db, {
    allowLocal: true,
    now: () => new Date(clock ?? Date.now()),
    timeoutMs: 2_000,
    manualCooldownMs: 0,
  });
  // The same service as production runs it: no local addresses.
  const strict = createWebhooks(db, { timeoutMs: 2_000 });
  // Events reach webhooks through the app's outbox (PRD 105, part B2):
  // sign-ups from auth, payments from billing, the rest from createApp's.
  const started = new Date();
  const appEvents = createAppEvents(db);
  appEvents.addConsumer(webhooks.outbox);

  const analytics = { capture() {}, identify() {}, async shutdown() {} };
  const quiet = { warn() {}, error() {}, info() {} };
  const auth = createAuth(db, env, analytics, undefined, [], { appEvents });
  const experiments = createExperiments(db);
  const audience = createAudience(db, env, {
    logger: quiet,
    sendEmail: async () => {},
  });
  const affiliates = createAffiliates(db, env, {
    analytics,
    logger: quiet,
    sendEmail: async () => {},
  });
  const unused = async () => {
    throw new Error("not used");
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
  const billing = createBilling(db, env, {
    analytics,
    gateway,
    hooks: appEvents.hooks,
  });
  const app = createApp(
    db,
    auth,
    env,
    undefined,
    billing,
    affiliates,
    experiments,
    undefined,
    audience,
    undefined,
    undefined,
    webhooks,
  );

  const suffix = randomUUID().replaceAll("-", "").slice(0, 12);
  const users: string[] = [];
  const orgs: string[] = [];
  const stripeEvents: string[] = [];
  const experimentIds: string[] = [];
  const pageId = `page-hooks-${suffix}`;
  const reset = async () => {
    await db.delete(schema.webhookEndpoints);
    await db.delete(schema.webhookEvents);
    await db
      .delete(schema.appEvents)
      .where(gte(schema.appEvents.occurredAt, started));
  };
  async function account(name: string) {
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
    return { cookie, id: result.user.id as string, email: result.user.email };
  }
  const call = (
    method: string,
    path: string,
    cookie?: string,
    body?: unknown,
  ) =>
    app.request(path, {
      method,
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        ...(cookie ? { cookie } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  const verify = (secret: string, entry: Received) => {
    const header = String(entry.headers["x-webhook-signature"]);
    const match = header.match(/^t=(\d+),v1=([0-9a-f]{64})$/);
    assert.ok(match, `signature header: ${header}`);
    const expected = createHmac("sha256", secret)
      .update(`${match[1]}.${entry.body}`)
      .digest("hex");
    assert.equal(match[2], expected, "the signature matches the body");
    const payload = JSON.parse(entry.body) as WebhookPayload;
    assert.equal(entry.headers["x-webhook-id"], payload.id);
    assert.equal(entry.headers["x-webhook-event"], payload.type);
    return payload;
  };
  const deliveriesOf = async (endpointId: string, cookie: string) => {
    const response = await call(
      "GET",
      `/api/admin/webhooks/${endpointId}/deliveries`,
      cookie,
    );
    assert.equal(response.status, 200);
    const text = await response.text();
    assert.doesNotMatch(text, /whsec_[A-Za-z0-9_-]{20,}/);
    return (JSON.parse(text) as WebhookDeliveryList).deliveries;
  };

  try {
    await reset();

    // Only admins.
    assert.equal((await call("GET", "/api/admin/webhooks")).status, 401);
    const member = await account("hooks-member");
    assert.equal(
      (await call("GET", "/api/admin/webhooks", member.cookie)).status,
      403,
    );
    assert.equal(
      (
        await call("POST", "/api/admin/webhooks", member.cookie, {
          url: "https://hooks.zapier.com/hooks/catch/1/abc/",
          events: ["user.signed_up"],
        })
      ).status,
      403,
    );
    const viewer = await account("hooks-viewer");
    await db
      .update(schema.user)
      .set({ role: "viewer" })
      .where(eq(schema.user.id, viewer.id));
    const admin = await account("hooks-admin");
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, admin.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, admin.id));
    // Nothing was subscribed, so nothing was queued for those sign-ups.
    assert.equal((await db.select().from(schema.webhookDeliveries)).length, 0);
    assert.equal((await db.select().from(schema.webhookEvents)).length, 0);

    // Refused even with local addresses allowed: not https, private
    // networks, cloud metadata, mapped and unique-local IPv6, credentials.
    for (const url of [
      "http://example.com/hook",
      "https://10.0.0.1/hook",
      "https://169.254.169.254/latest/meta-data",
      "https://[::ffff:10.0.0.1]/hook",
      "https://[fd00::1]/hook",
      "https://user:pass@93.184.215.14/hook",
    ]) {
      const response = await call("POST", "/api/admin/webhooks", admin.cookie, {
        url,
        events: ["user.signed_up"],
      });
      assert.equal(response.status, 400, url);
    }
    // With the local flag off (production), loopback is refused too.
    for (const url of [
      hookUrl,
      `https://127.0.0.1:${port}/hook`,
      "https://localhost/hook",
      "https://[::1]/hook",
      "https://[::ffff:127.0.0.1]/hook",
      "https://[::ffff:7f00:1]/hook",
    ])
      await assert.rejects(
        strict.create({ url, events: ["user.signed_up"] }, admin.id),
        (error: { status?: number }) => error.status === 400,
        url,
      );
    // An event needs picking.
    assert.equal(
      (
        await call("POST", "/api/admin/webhooks", admin.cookie, {
          url: hookUrl,
          events: [],
        })
      ).status,
      400,
    );

    // Created: the secret is in this response and never again.
    const createdResponse = await call(
      "POST",
      "/api/admin/webhooks",
      admin.cookie,
      {
        url: hookUrl,
        description: "Zapier",
        events: [
          "user.signed_up",
          "enquiry.received",
          "affiliate.approved",
          "payment.first",
        ],
      },
    );
    assert.equal(createdResponse.status, 201);
    const created = (await createdResponse.json()) as WebhookEndpointCreated;
    assert.match(created.secret, /^whsec_/);
    assert.equal(created.secretHint, `whsec_…${created.secret.slice(-4)}`);
    const other = (await (
      await call("POST", "/api/admin/webhooks", admin.cookie, {
        url: otherUrl,
        events: ["payment.first"],
      })
    ).json()) as WebhookEndpointCreated;
    const listText = await (
      await call("GET", "/api/admin/webhooks", admin.cookie)
    ).text();
    assert.ok(!listText.includes(created.secret), "list holds no secret");
    assert.ok(!listText.includes(other.secret));
    assert.ok(!listText.includes('"secret"'));
    const list = JSON.parse(listText) as WebhookEndpointList;
    assert.deepEqual(
      list.endpoints.map((endpoint) => endpoint.id),
      [created.id, other.id],
    );
    assert.equal(list.endpoints[0]?.url, hookUrl, "admins see the address");

    // A viewer sees the list with each address masked, and changes nothing.
    const viewed = await call("GET", "/api/admin/webhooks", viewer.cookie);
    assert.equal(viewed.status, 200);
    const viewedText = await viewed.text();
    assert.ok(!viewedText.includes("/hook"), "no hook path for viewers");
    assert.ok(!viewedText.includes("/other"));
    assert.deepEqual(
      (JSON.parse(viewedText) as WebhookEndpointList).endpoints.map(
        (endpoint) => endpoint.url,
      ),
      [`http://127.0.0.1:${port}/…`, `http://127.0.0.1:${port}/…`],
    );
    assert.equal(
      (
        await call(
          "POST",
          `/api/admin/webhooks/${created.id}/test`,
          viewer.cookie,
        )
      ).status,
      403,
    );

    // A subscribed event: a signed POST, and a logged delivery.
    const signedUp = await account("hooks-buyer");
    const [signUpPost] = await waitFor(
      () => (at("/hook").length ? at("/hook") : null),
      "the sign-up webhook",
    );
    assert.ok(signUpPost);
    const payload = verify(created.secret, signUpPost);
    assert.equal(payload.type, "user.signed_up");
    assert.match(payload.id, /^evt_/);
    assert.ok(Number.isInteger(payload.created) && payload.created > 1.7e9);
    assert.deepEqual(
      (payload.data as { user: { id: string; email: string } }).user.email,
      signedUp.email,
    );
    assert.equal(signUpPost.headers["content-type"], "application/json");
    const [logged] = await waitFor(async () => {
      const rows = await deliveriesOf(created.id, admin.cookie);
      return rows[0]?.status === "delivered" ? rows : null;
    }, "the delivery to be logged");
    assert.equal(logged?.eventType, "user.signed_up");
    assert.equal(logged?.attempts.length, 1);
    assert.equal(logged?.attempts[0]?.statusCode, 200);
    assert.equal(logged?.attempts[0]?.responseSnippet, "ok");
    assert.equal(logged?.payload.id, payload.id);

    // Unsubscribed: the payment-only endpoint heard nothing, and an event
    // nobody wants is queued for no one.
    assert.equal(at("/other").length, 0);
    const finishedId = await appEvents.experimentFinished({
      id: "exp_1",
      name: "Hero copy",
      kind: "page",
      pageId: "page_1",
      pageSlug: "home",
      pageTitle: "Home",
      visitors: 10,
      conversions: 2,
      startedAt: null,
      endedAt: null,
      winnerVariantId: null,
      variants: [],
    });
    assert.ok(finishedId);
    assert.equal(
      (
        await db
          .select()
          .from(schema.webhookDeliveries)
          .where(eq(schema.webhookDeliveries.appEventId, finishedId))
      ).length,
      0,
    );

    // The contact form's enquiry.
    const before = at("/hook").length;
    await audience.contact({
      name: "Ada",
      email: `ada-${suffix}@example.com`,
      message: "Do you integrate with Zapier?",
      elapsedMs: 10_000,
    });
    const enquiryPost = await waitFor(
      () => at("/hook")[before],
      "the enquiry webhook",
    );
    const enquiry = verify(created.secret, enquiryPost);
    assert.equal(enquiry.type, "enquiry.received");
    assert.equal(
      (enquiry.data as { enquiry: { message: string } }).enquiry.message,
      "Do you integrate with Zapier?",
    );

    // A finished test, once the endpoint picks the event.
    const subscribed = await call(
      "PATCH",
      `/api/admin/webhooks/${created.id}`,
      admin.cookie,
      {
        events: [
          "user.signed_up",
          "enquiry.received",
          "affiliate.approved",
          "payment.first",
          "experiment.finished",
        ],
      },
    );
    assert.equal(subscribed.status, 200);
    await db.insert(schema.pages).values({
      id: pageId,
      slug: `hooks-${suffix}`,
      title: "Hooks",
      content: {},
      published: { title: "Hooks", description: "", content: {} },
      publishedAt: new Date(Date.now() - 60_000),
    });
    const draft = await experiments.create(
      admin.id,
      experimentCreateSchema.parse({
        name: "Hero copy",
        kind: "page",
        pageId,
        goal: { type: "subscribe" },
      }),
    );
    experimentIds.push(draft.id);
    await experiments.act(draft.id, { action: "start" });
    const winner = draft.variants.find((variant) => variant.key === "b");
    assert.ok(winner);
    const finishedBefore = at("/hook").length;
    await experiments.act(draft.id, {
      action: "complete",
      winnerVariantId: winner.id,
    });
    const finishedPost = await waitFor(
      () => at("/hook")[finishedBefore],
      "the finished-test webhook",
    );
    const finished = verify(created.secret, finishedPost);
    assert.equal(finished.type, "experiment.finished");
    assert.deepEqual(
      (finished.data as { experiment: { winner: unknown } }).experiment.winner,
      { id: winner.id, key: "b", name: winner.name },
    );

    // An approved affiliate.
    const applicant = await account("hooks-affiliate");
    const applied = at("/hook").length;
    await affiliates.apply(applicant.id, {
      pitch: "My newsletter",
      payoutMethod: "paypal",
      payoutDetails: "ada@example.com",
    });
    const [application] = await db
      .select()
      .from(schema.affiliates)
      .where(eq(schema.affiliates.userId, applicant.id));
    assert.ok(application);
    if (application.status === "applied")
      await affiliates.decide(application.id, "approve", admin.id);
    const approvedPost = await waitFor(
      () =>
        at("/hook")
          .slice(applied)
          .find((entry) => entry.body.includes('"affiliate.approved"')),
      "the affiliate webhook",
    );
    const approved = verify(created.secret, approvedPost);
    assert.equal(
      (approved.data as { affiliate: { email: string } }).affiliate.email,
      applicant.email,
    );

    // The first payment, from billing's invoice listener, once per
    // organisation however many invoices follow. Both endpoints want it.
    const orgId = `org-hooks-${suffix}`;
    orgs.push(orgId);
    await db
      .insert(schema.organization)
      .values({ id: orgId, name: "Buyers Ltd", slug: `buyers-${suffix}` });
    const fixture = readFileSync(
      new URL("../fixtures/stripe/invoice.paid.json", import.meta.url),
      "utf8",
    );
    for (const key of ["first", "second"]) {
      const event = JSON.parse(
        fixture
          .replaceAll("{{suffix}}", `hooks_${key}_${suffix}`)
          .replaceAll("{{organizationId}}", orgId)
          .replaceAll("{{userId}}", signedUp.id),
      );
      stripeEvents.push(event.id);
      const body = JSON.stringify(event);
      const response = await app.request("/api/billing/webhook", {
        method: "POST",
        headers: { "stripe-signature": stripeSignature(body) },
        body,
      });
      assert.equal(response.status, 200, await response.clone().text());
    }
    const paymentPost = await waitFor(() => at("/other")[0], "first payment");
    const payment = verify(other.secret, paymentPost);
    assert.equal(payment.type, "payment.first");
    assert.deepEqual((payment.data as { organization: unknown }).organization, {
      id: orgId,
      name: "Buyers Ltd",
    });
    assert.equal(
      (payment.data as { invoice: { amount: number } }).invoice.amount,
      1900,
    );
    await waitFor(
      () => at("/hook").some((entry) => entry.body.includes('"payment.first"')),
      "first payment to the other endpoint",
    );
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(at("/other").length, 1, "the second invoice isn't first");

    // A failing endpoint: every attempt is logged and retried on schedule
    // until the eighth gives up.
    answer = { status: 500, body: "Zap is turned off" };
    await account("hooks-retry");
    const retrying = await waitFor(async () => {
      const [latest] = await deliveriesOf(created.id, admin.cookie);
      return latest?.attempts.length === 1 && latest.status === "pending"
        ? latest
        : null;
    }, "the first failed attempt");
    assert.equal(retrying.eventType, "user.signed_up");
    for (let tried = 1; tried < 8; tried++) {
      const [current] = (await deliveriesOf(created.id, admin.cookie)).filter(
        (delivery) => delivery.id === retrying.id,
      );
      assert.ok(current);
      const last = current.attempts.at(-1);
      assert.ok(last && current.nextAttemptAt);
      assert.equal(
        Date.parse(current.nextAttemptAt) - Date.parse(last.createdAt),
        webhookBackoff[tried - 1],
        `the wait after attempt ${tried}`,
      );
      // Not due yet: nothing is sent.
      clock = Date.parse(current.nextAttemptAt) - 1_000;
      const early = await webhooks.deliver();
      assert.equal(early.due, 0);
      clock = Date.parse(current.nextAttemptAt);
      await webhooks.deliver();
    }
    const [gaveUp] = (await deliveriesOf(created.id, admin.cookie)).filter(
      (delivery) => delivery.id === retrying.id,
    );
    assert.equal(gaveUp?.status, "failed");
    assert.equal(gaveUp?.nextAttemptAt, null);
    assert.deepEqual(
      gaveUp?.attempts.map((attempt) => [attempt.attempt, attempt.statusCode]),
      [1, 2, 3, 4, 5, 6, 7, 8].map((attempt) => [attempt, 500]),
    );
    assert.equal(gaveUp?.attempts[0]?.responseSnippet, "Zap is turned off");
    assert.match(String(gaveUp?.attempts[0]?.error), /answered 500/);
    const [counted] = await db
      .select()
      .from(schema.webhookEndpoints)
      .where(eq(schema.webhookEndpoints.id, created.id));
    assert.equal(counted?.failedDeliveries, 1);
    assert.equal(counted?.enabled, true);

    // Redeliver: one manual attempt, logged after the others.
    answer = { status: 204, body: "" };
    const redelivered = await call(
      "POST",
      `/api/admin/webhooks/${created.id}/deliveries/${retrying.id}/redeliver`,
      admin.cookie,
    );
    assert.equal(redelivered.status, 200);
    const redone = (await redelivered.json()) as WebhookDelivery;
    assert.equal(redone.status, "delivered");
    assert.equal(redone.attempts.length, 9);
    assert.equal(redone.attempts.at(-1)?.manual, true);
    assert.equal(redone.attempts.at(-1)?.statusCode, 204);

    // Roll the secret: shown once, and the next delivery is signed with it.
    const rolled = await call(
      "POST",
      `/api/admin/webhooks/${created.id}/secret`,
      admin.cookie,
    );
    assert.equal(rolled.status, 200);
    const { secret } = (await rolled.json()) as WebhookEndpointCreated;
    assert.notEqual(secret, created.secret);

    // The test button sends a sample now and logs it.
    const tested = await call(
      "POST",
      `/api/admin/webhooks/${created.id}/test`,
      admin.cookie,
    );
    assert.equal(tested.status, 200);
    const testDelivery = (await tested.json()) as WebhookDelivery;
    assert.equal(testDelivery.eventType, "webhook.test");
    assert.equal(testDelivery.status, "delivered");
    const testPost = at("/hook").at(-1);
    assert.ok(testPost);
    assert.equal(verify(secret, testPost).type, "webhook.test");

    // Turned off, an endpoint gets nothing.
    const patched = await call(
      "PATCH",
      `/api/admin/webhooks/${other.id}`,
      admin.cookie,
      { enabled: false, description: "Off for now" },
    );
    assert.equal(patched.status, 200);

    // The address is checked again when sending: a service that doesn't
    // allow local addresses refuses the stored loopback one, and logs it.
    const sentBefore = received.length;
    clock = null;
    const strictEvents = createAppEvents(db, { worker: false });
    strictEvents.addConsumer(strict.outbox);
    await strictEvents.userSignedUp({
      id: "u_check",
      email: "check@example.com",
      name: "Check",
      emailVerified: false,
      createdAt: new Date(),
    });
    await strict.deliver();
    const refused = await waitFor(async () => {
      const check = (await deliveriesOf(created.id, admin.cookie)).find(
        (delivery) => JSON.stringify(delivery.payload).includes("u_check"),
      );
      return check?.attempts.length ? check : null;
    }, "the refused attempt");
    assert.match(String(refused.attempts[0]?.error), /https|can't send/);
    assert.equal(refused.attempts[0]?.statusCode, null);
    assert.equal(received.length, sentBefore, "nothing reached the receiver");
    await db
      .delete(schema.webhookDeliveries)
      .where(eq(schema.webhookDeliveries.id, refused.id));

    // Deleted.
    assert.equal(
      (await call("DELETE", `/api/admin/webhooks/${other.id}`, admin.cookie))
        .status,
      204,
    );
    assert.equal(
      (
        await call(
          "GET",
          `/api/admin/webhooks/${other.id}/deliveries`,
          admin.cookie,
        )
      ).status,
      404,
    );

    // Every write is in the audit log, never with a secret or a full
    // address.
    const entries = await db
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.actorId, admin.id));
    const actions = new Set(entries.map((entry) => entry.action));
    for (const action of [
      "webhook.created",
      "webhook.updated",
      "webhook.deleted",
      "webhook.secret_rolled",
      "webhook.test_sent",
      "webhook.redelivered",
    ])
      assert.ok(actions.has(action), action);
    const recorded = JSON.stringify(entries);
    assert.ok(!recorded.includes("whsec_"), "no secret in the audit log");
    assert.ok(!recorded.includes(`/hook`), "no full address in the audit log");
    const createdEntry = entries.find(
      (entry) =>
        entry.action === "webhook.created" && entry.targetId === created.id,
    );
    assert.equal(createdEntry?.targetLabel, "Zapier");
    assert.equal(
      (createdEntry?.details as { host?: string } | undefined)?.host,
      `127.0.0.1:${port}`,
    );
  } finally {
    await reset();
    if (stripeEvents.length)
      await db
        .delete(schema.billingEvents)
        .where(inArray(schema.billingEvents.id, stripeEvents));
    if (experimentIds.length)
      await db
        .delete(schema.experiments)
        .where(inArray(schema.experiments.id, experimentIds));
    await db.delete(schema.pages).where(eq(schema.pages.id, pageId));
    if (orgs.length)
      await db
        .delete(schema.organization)
        .where(inArray(schema.organization.id, orgs));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await pool.end();
  }
});

test("the outbox: one claim at a time, expired leases, limits, retention and the backfill", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const { db, pool } = createDatabase(process.env.TEST_DATABASE_URL ?? "");
  // The receiver holds the next request when asked, until released.
  const received: string[] = [];
  let release: (() => void) | null = null;
  let holdNext = false;
  const server = createServer((request, response) => {
    request.resume();
    request.on("end", async () => {
      received.push(request.url ?? "");
      if (holdNext) {
        holdNext = false;
        await new Promise<void>((resolve) => {
          release = resolve;
        });
      }
      response.writeHead(200).end("ok");
    });
  });
  await new Promise<void>((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve()),
  );
  const port = (server.address() as AddressInfo).port;
  const options = { allowLocal: true, timeoutMs: 5_000, manualCooldownMs: 0 };
  const first = createWebhooks(db, options);
  const second = createWebhooks(db, options);
  const suffix = randomUUID().replaceAll("-", "").slice(0, 12);
  const orgs = [`org-a-${suffix}`, `org-b-${suffix}`, `org-c-${suffix}`];
  const letGo = () => (release as (() => void) | null)?.();
  const reset = async () => {
    await db.delete(schema.webhookEndpoints);
    await db.delete(schema.webhookEvents);
    await db
      .delete(schema.jobRuns)
      .where(eq(schema.jobRuns.name, "webhooks.prune"));
  };
  const deliveryOf = async (id: string) => {
    const [row] = await db
      .select()
      .from(schema.webhookDeliveries)
      .where(eq(schema.webhookDeliveries.id, id));
    assert.ok(row);
    return row;
  };
  const attemptsOf = (id: string) =>
    db
      .select()
      .from(schema.webhookAttempts)
      .where(eq(schema.webhookAttempts.deliveryId, id));

  try {
    await reset();
    const endpoint = await first.create(
      { url: `http://127.0.0.1:${port}/hook`, events: ["user.signed_up"] },
      null,
    );
    // Queued without the nudge, so the test drives the workers.
    const queue = async () => {
      const eventId = `evt_${randomUUID().replaceAll("-", "")}`;
      await db.insert(schema.webhookEvents).values({
        id: eventId,
        type: "user.signed_up",
        payload: { id: eventId, type: "user.signed_up", created: 0, data: {} },
      });
      const id = `whd_${randomUUID().replaceAll("-", "")}`;
      await db.insert(schema.webhookDeliveries).values({
        id,
        endpointId: endpoint.id,
        eventId,
        nextAttemptAt: new Date(Date.now() - 1_000),
      });
      return id;
    };

    // Two workers at once: one claims it, one POST, one attempt.
    const raced = await queue();
    const runs = await Promise.all([first.deliver(), second.deliver()]);
    assert.equal(runs[0].due + runs[1].due, 1, "only one run claims it");
    assert.equal(received.length, 1);
    assert.equal((await attemptsOf(raced)).length, 1);
    const sent = await deliveryOf(raced);
    assert.equal(sent.status, "delivered");
    assert.equal(sent.claimToken, null, "the claim is released");

    // A worker that outlives its lease: another takes the delivery, and
    // the first one's result is dropped instead of overwriting it.
    const stale = await queue();
    holdNext = true;
    const slow = first.deliver();
    await waitFor(() => received.length === 2, "the held request");
    assert.ok((await deliveryOf(stale)).leaseUntil, "leased while it's sent");
    assert.equal((await second.deliver()).due, 0, "a live lease is skipped");
    await pool.query(
      "update webhook_deliveries set lease_until = now() - interval '1 second' where id = $1",
      [stale],
    );
    assert.equal((await second.deliver()).due, 1, "an expired lease is taken");
    assert.equal(received.length, 3);
    letGo();
    await slow;
    assert.equal(
      (await attemptsOf(stale)).length,
      1,
      "the stale worker recorded nothing",
    );
    assert.equal((await deliveryOf(stale)).attempts, 1);
    assert.equal((await deliveryOf(stale)).status, "delivered");

    // An attempt number is used once.
    await assert.rejects(
      db.insert(schema.webhookAttempts).values({
        id: `wha_${suffix}`,
        deliveryId: stale,
        attempt: 1,
        durationMs: 1,
      }),
    );

    // Tests and redeliveries wait a moment between sends to one endpoint.
    const cooled = createWebhooks(db, { allowLocal: true, timeoutMs: 5_000 });
    await cooled.test(endpoint.id);
    await assert.rejects(
      cooled.test(endpoint.id),
      (error: { status?: number }) => error.status === 429,
    );
    await assert.rejects(
      cooled.redeliver(endpoint.id, raced),
      (error: { status?: number }) => error.status === 429,
    );
    // A delivery another worker holds can't be redelivered over it.
    await pool.query(
      "update webhook_deliveries set claim_token = 'other', lease_until = now() + interval '1 minute' where id = $1",
      [raced],
    );
    await assert.rejects(
      first.redeliver(endpoint.id, raced),
      (error: { status?: number }) => error.status === 409,
    );
    await pool.query(
      "update webhook_deliveries set claim_token = null, lease_until = null where id = $1",
      [raced],
    );
    // And a delivery can only be redelivered so many times.
    await db.insert(schema.webhookAttempts).values(
      Array.from({ length: 20 }, (_, index) => ({
        id: `wha_${suffix}_${index}`,
        deliveryId: raced,
        attempt: index + 2,
        manual: true,
        durationMs: 1,
      })),
    );
    await assert.rejects(
      first.redeliver(endpoint.id, raced),
      (error: { status?: number }) => error.status === 409,
    );

    // Retention: old delivered and failed deliveries go, then unkeyed
    // events with nothing left; pending deliveries and keyed events stay.
    await db
      .delete(schema.webhookDeliveries)
      .where(sql`${schema.webhookDeliveries.id} not in (${raced}, ${stale})`);
    const old = new Date(Date.now() - 31 * 24 * 60 * 60_000);
    const oldPending = await queue();
    await db
      .update(schema.webhookDeliveries)
      .set({ createdAt: old })
      .where(inArray(schema.webhookDeliveries.id, [raced, stale, oldPending]));
    await db
      .update(schema.webhookDeliveries)
      .set({ status: "failed", nextAttemptAt: null })
      .where(eq(schema.webhookDeliveries.id, stale));
    await db
      .update(schema.webhookDeliveries)
      .set({ nextAttemptAt: new Date(Date.now() + 60_000) })
      .where(eq(schema.webhookDeliveries.id, oldPending));
    await db
      .delete(schema.webhookEvents)
      .where(
        sql`not exists (select 1 from ${schema.webhookDeliveries} where ${schema.webhookDeliveries.eventId} = ${schema.webhookEvents.id})`,
      );
    await db.update(schema.webhookEvents).set({ createdAt: old });
    await db.insert(schema.webhookEvents).values({
      id: `evt_keyed_${suffix}`,
      type: "payment.first",
      key: `payment.first:${orgs[2]}`,
      payload: {},
      createdAt: old,
    });
    assert.deepEqual(await first.prune(), { deliveries: 2, events: 2 });
    assert.equal(await first.prune(), null, "once a day");
    const left = await db
      .select({ id: schema.webhookDeliveries.id })
      .from(schema.webhookDeliveries);
    assert.deepEqual(
      left.map((row) => row.id),
      [oldPending],
    );
    assert.equal(
      (
        await db
          .select()
          .from(schema.webhookEvents)
          .where(eq(schema.webhookEvents.id, `evt_keyed_${suffix}`))
      ).length,
      1,
      "keyed events stay",
    );

    // The backfill: organisations that already paid get their marker, so a
    // renewal isn't sent as a first payment. Running it twice is harmless.
    await db
      .insert(schema.organization)
      .values(orgs.map((id) => ({ id, name: id, slug: id })));
    await db.insert(schema.subscriptions).values(
      [
        { org: orgs[0] ?? "", status: "active" },
        { org: orgs[1] ?? "", status: "trialing" },
        { org: orgs[2] ?? "", status: "past_due" },
      ].map(({ org, status }) => ({
        id: `sub_${org}`,
        organizationId: org,
        stripeCustomerId: `cus_${org}`,
        status,
        stripeEventAt: new Date(),
      })),
    );
    const backfill = readFileSync(
      new URL(
        "../../../../packages/db/drizzle/0040_payment-first-backfill.sql",
        import.meta.url,
      ),
      "utf8",
    );
    await pool.query(backfill);
    await pool.query(backfill);
    const markers = await db
      .select({ key: schema.webhookEvents.key })
      .from(schema.webhookEvents)
      .where(
        inArray(
          schema.webhookEvents.key,
          orgs.map((id) => `payment.first:${id}`),
        ),
      );
    assert.deepEqual(markers.map((row) => row.key).sort(), [
      `payment.first:${orgs[0]}`,
      `payment.first:${orgs[2]}`,
    ]);
  } finally {
    letGo();
    await reset();
    await db
      .delete(schema.organization)
      .where(inArray(schema.organization.id, orgs));
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await pool.end();
  }
});
