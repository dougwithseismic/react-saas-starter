import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  type AdminLicense,
  type AdminLicenseList,
  type LicenseAnswer,
  type LicensePlanList,
  type LicensePlanSaved,
  maskedLicenseKey,
  type WorkspaceLicenseAnswer,
  type WorkspaceLicenseChange,
} from "@repo/contracts";
import {
  and,
  createDatabase,
  eq,
  gte,
  inArray,
  isNotNull,
  schema,
  sql,
} from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { combineHooks } from "../../src/modules/billing/hooks.js";
import { createBilling } from "../../src/modules/billing/service.js";
import type { BillingGateway } from "../../src/modules/billing/stripe.js";
import { createAppEvents } from "../../src/modules/hooks/service.js";
import { createLicenses } from "../../src/modules/licenses/service.js";
import { recordingEmail } from "../fixtures/email.js";
import { testIp } from "./client-ip.js";

const webhookSecret = "whsec_starter_license_plans_test";
const secret = "test-secret-with-at-least-thirty-two-characters";

function sign(payload: string) {
  const timestamp = Math.floor(Date.now() / 1000);
  const digest = createHmac("sha256", webhookSecret)
    .update(`${timestamp}.${payload}`)
    .digest("hex");
  return `t=${timestamp},v1=${digest}`;
}

// Plans' license keys (PRD 150, part B) against a database, with Stripe's
// webhook fed the signed subscription fixtures: Admin → Store → Licenses'
// plan settings (admins only, a viewer refused), ticking a plan giving a
// key to each workspace already on it, a new subscription giving one, the
// key valid while the subscription is (past due and cancelled at period
// end included, with the end date then) and expired once it ends, the same
// key back on a new subscription, Account → Billing's key (any member
// reads it, owners and admins deactivate an instance, outsiders refused),
// unticking stopping the keys and ticking again bringing them back, the
// four events in the outbox (`license.reinstated` whenever a key that had
// stopped works again, and only then), a webhook waiting for an admin's
// save of the plan, the audit log, the agent tools (off, then approval,
// then on), and the read-only demo account seeing other workspaces' keys
// cut to their last group.
test("plans' license keys: settings, subscriptions, Account → Billing, events, agent tools and the demo", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: secret,
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    STRIPE_SECRET_KEY: "sk_test_starter_license_plans",
    STRIPE_WEBHOOK_SECRET: webhookSecret,
    STRIPE_PUBLISHABLE_KEY: "pk_test_starter_license_plans",
    STRIPE_PRICE_PRO: "price_pro_test",
    STRIPE_PRICE_TEAM: "price_team_test",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const started = new Date();
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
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
  const licenses = createLicenses(db, { events: createAppEvents(db) });
  const billing = createBilling(db, env, {
    gateway,
    hooks: combineHooks(licenses.hooks),
  });
  const auth = createAuth(db, env, undefined, undefined, undefined, {
    sendEmail: recordingEmail(env).send,
  });
  const app = createApp(db, auth, env, undefined, billing);

  const users: string[] = [];
  const orgs: string[] = [];
  const stripeEvents: string[] = [];
  const endpointIds: string[] = [];
  const writers = ["disable_license", "enable_license"];

  async function call(
    method: string,
    path: string,
    cookie?: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ) {
    return app.request(path, {
      method,
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        [CLIENT_IP_HEADER]: testIp(),
        ...(cookie ? { cookie } : {}),
        ...headers,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }
  const check = (what: "validate" | "activate" | "deactivate", body: unknown) =>
    call("POST", `/api/licenses/${what}`, undefined, body, {
      origin: "https://app.example.net",
    });
  const tool = (name: string, cookie: string, input: unknown = {}) =>
    call("POST", `/api/agent/tools/${name}`, cookie, { input });
  async function ok<T>(response: Response, status = 200): Promise<T> {
    assert.equal(response.status, status, await response.clone().text());
    return response.json() as Promise<T>;
  }
  async function failure(response: Response, status: number) {
    assert.equal(response.status, status, await response.clone().text());
    return ((await response.json()) as { error: { code: string } }).error;
  }
  async function eventually<T>(
    read: () => Promise<T>,
    done: (value: T) => boolean,
    what: string,
  ) {
    for (let tries = 0; tries < 100; tries++) {
      const value = await read();
      if (done(value)) return value;
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
    assert.fail(`waited too long for ${what}`);
  }
  async function signup(name: string, role?: "admin" | "viewer") {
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
    return { cookie, id: result.user.id as string };
  }
  async function workspace(
    name: string,
    members: { id: string; role: "owner" | "admin" | "member" }[],
  ) {
    const id = `org-lp-${name}-${suffix}`;
    orgs.push(id);
    await db.insert(schema.organization).values({
      id,
      name: `${name} ${suffix}`,
      slug: id,
      createdAt: new Date(),
    });
    await db.insert(schema.member).values(
      members.map((member) => ({
        id: crypto.randomUUID(),
        organizationId: id,
        userId: member.id,
        role: member.role,
        createdAt: new Date(),
      })),
    );
    return id;
  }
  // Each delivery a second after the last, as Stripe orders them.
  let clock = Math.floor(Date.now() / 1000);
  /** A subscription fixture for one workspace, signed and delivered. */
  async function subscription(
    fixture: string,
    organizationId: string,
    userId: string,
    tag: string,
    object: Record<string, unknown> = {},
    type?: string,
  ) {
    const id = `${suffix}${tag}`;
    const event = JSON.parse(
      readFileSync(
        new URL(`../fixtures/stripe/${fixture}.json`, import.meta.url),
        "utf8",
      )
        .replaceAll("{{suffix}}", id)
        .replaceAll("{{organizationId}}", organizationId)
        .replaceAll("{{userId}}", userId),
    );
    clock += 1;
    event.id = `evt_lp_${fixture.replaceAll(".", "_")}_${id}_${clock}`;
    event.created = clock;
    if (type) event.type = type;
    Object.assign(event.data.object, object);
    stripeEvents.push(event.id);
    const payload = JSON.stringify(event);
    const response = await app.request("/api/billing/webhook", {
      method: "POST",
      headers: { "stripe-signature": sign(payload) },
      body: payload,
    });
    assert.equal(response.status, 200, await response.clone().text());
    return event.id as string;
  }
  const teamItems = (id: string) => ({
    object: "list",
    data: [
      {
        id: `si_${suffix}${id}`,
        object: "subscription_item",
        created: clock,
        current_period_end: clock + 30 * 86400,
        current_period_start: clock,
        metadata: {},
        price: {
          id: "price_team_test",
          object: "price",
          active: true,
          currency: "usd",
          product: "prod_team_test",
          recurring: { interval: "month", interval_count: 1 },
          type: "recurring",
          unit_amount: 4900,
        },
        quantity: 1,
        subscription: `sub_${suffix}${id}`,
      },
    ],
    has_more: false,
  });
  async function keyOf(organizationId: string) {
    const [row] = await db
      .select()
      .from(schema.licenseKeys)
      .where(eq(schema.licenseKeys.organizationId, organizationId));
    return row;
  }
  /** The license events raised for a key, oldest first. */
  async function eventsOf(licenseId: string) {
    return db
      .select({
        name: schema.appEvents.name,
        key: schema.appEvents.key,
        payload: schema.appEvents.payload,
      })
      .from(schema.appEvents)
      .where(
        and(
          sql`${schema.appEvents.name} like 'license.%'`,
          sql`${schema.appEvents.payload} -> 'license' ->> 'id' = ${licenseId}`,
        ),
      )
      .orderBy(schema.appEvents.occurredAt);
  }
  type Payload = {
    license: {
      id: string;
      key: string;
      status: string;
      plan: string | null;
      order: unknown;
      organization: { id: string; name: string } | null;
      activations: { used: number; limit: number | null };
    };
    reason?: string;
    by?: string;
    instance?: { id: string; name: string };
  };

  try {
    const admin = await signup("lp-admin", "admin");
    const viewer = await signup("lp-viewer", "viewer");
    const ada = await signup("lp-ada");
    const bo = await signup("lp-bo");
    const cy = await signup("lp-cy");
    const dee = await signup("lp-dee");
    const outsider = await signup("lp-outsider");
    const kestrel = await workspace("kestrel", [
      { id: ada.id, role: "owner" },
      { id: bo.id, role: "member" },
      // The read-only demo account, a member here to read the key masked.
      { id: viewer.id, role: "member" },
    ]);
    const heron = await workspace("heron", [{ id: cy.id, role: "owner" }]);
    const osprey = await workspace("osprey", [{ id: dee.id, role: "owner" }]);
    const billingOf = (org: string) =>
      `/api/organizations/${org}/billing/license`;

    // --- Admin → Store → Licenses: the plans --------------------------------
    assert.equal(
      (await call("GET", "/api/admin/store/license-plans", ada.cookie)).status,
      403,
    );
    const before = await ok<LicensePlanList>(
      await call("GET", "/api/admin/store/license-plans", admin.cookie),
    );
    assert.deepEqual(
      before.plans.map((plan) => [plan.planId, plan.name]),
      [
        ["pro", "Pro"],
        ["team", "Team"],
      ],
    );
    // The viewer reads them and changes nothing.
    await ok(
      await call("GET", "/api/admin/store/license-plans", viewer.cookie),
    );
    assert.equal(
      (
        await call("PUT", "/api/admin/store/license-plans/pro", viewer.cookie, {
          enabled: true,
          activationLimit: 2,
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await call("PUT", "/api/admin/store/license-plans/free", admin.cookie, {
          enabled: true,
          activationLimit: 2,
        })
      ).status,
      400,
      "Free can't give a key",
    );

    // A workspace on Pro before Pro gives a key: none yet.
    await subscription("customer.subscription.created", kestrel, ada.id, "k1");
    assert.equal(await keyOf(kestrel), undefined);
    assert.deepEqual(
      await ok<WorkspaceLicenseAnswer>(
        await call("GET", billingOf(kestrel), ada.cookie),
      ),
      { license: null, plans: [], canManage: true },
    );

    // Ticking Pro gives each workspace already on it a key.
    const ticked = await ok<LicensePlanSaved>(
      await call("PUT", "/api/admin/store/license-plans/pro", admin.cookie, {
        enabled: true,
        activationLimit: 2,
      }),
    );
    assert.equal(ticked.plan.enabled, true);
    assert.equal(ticked.plan.activationLimit, 2);
    assert.match(
      ticked.message,
      /^Pro gives a license key\. \d+ workspaces? on it got/,
    );
    assert.ok(ticked.plan.issued >= 1);
    const key = await keyOf(kestrel);
    assert.ok(key);
    assert.equal(key.orderId, null);
    assert.equal(key.productTitle, "Pro");
    const saved = await eventually(
      () =>
        db
          .select({ details: schema.auditLog.details })
          .from(schema.auditLog)
          .where(
            and(
              eq(schema.auditLog.actorId, admin.id),
              eq(schema.auditLog.action, "store.license_plan_saved"),
            ),
          ),
      (rows) => rows.length === 1,
      "the plan's audit entry",
    );
    assert.equal(
      (saved[0]?.details as { plan?: string } | undefined)?.plan,
      "pro",
    );

    // --- Account → Billing ----------------------------------------------------
    const seen = await ok<WorkspaceLicenseAnswer>(
      await call("GET", billingOf(kestrel), bo.cookie),
    );
    assert.equal(seen.canManage, false, "a member reads it");
    assert.deepEqual(seen.plans, ["pro"]);
    assert.ok(seen.license);
    assert.equal(seen.license.key, key.key);
    assert.equal(seen.license.status, "active");
    assert.equal(seen.license.plan, "pro");
    assert.equal(seen.license.product, "Pro");
    assert.equal(seen.license.expiresAt, null);
    assert.deepEqual(seen.license.activations, { used: 0, limit: 2 });
    assert.equal(
      (await call("GET", billingOf(kestrel), outsider.cookie)).status,
      403,
    );
    assert.equal((await call("GET", billingOf(kestrel))).status, 401);
    // Heron's owner can't read Kestrel's key; Heron has none.
    assert.equal(
      (await call("GET", billingOf(kestrel), cy.cookie)).status,
      403,
    );
    assert.deepEqual(
      await ok<WorkspaceLicenseAnswer>(
        await call("GET", billingOf(heron), cy.cookie),
      ),
      { license: null, plans: ["pro"], canManage: true },
    );

    // --- The public calls -------------------------------------------------------
    const valid = await ok<LicenseAnswer>(
      await check("validate", { key: key.key }),
    );
    assert.equal(valid.valid, true);
    assert.deepEqual(valid.license, {
      status: "active",
      product: { id: null, name: "Pro" },
      plan: "pro",
      expiresAt: null,
      activations: { used: 0, limit: 2 },
    });
    const laptop = await ok<LicenseAnswer>(
      await check("activate", { key: key.key, name: "Studio laptop" }),
    );
    const desktop = await ok<LicenseAnswer>(
      await check("activate", { key: key.key, name: "Office desktop" }),
    );
    assert.ok(laptop.instance && desktop.instance);
    assert.equal(
      (
        await failure(
          await check("activate", { key: key.key, name: "A third" }),
          409,
        )
      ).code,
      "ACTIVATION_LIMIT_REACHED",
    );

    // A member can't deactivate; the owner can, from Account → Billing.
    const activationPath = (id: string) =>
      `${billingOf(kestrel)}/activations/${id}`;
    assert.equal(
      (await call("DELETE", activationPath(desktop.instance.id), bo.cookie))
        .status,
      403,
    );
    assert.equal(
      (await call("DELETE", activationPath(desktop.instance.id), cy.cookie))
        .status,
      403,
    );
    const removed = await ok<WorkspaceLicenseChange>(
      await call("DELETE", activationPath(desktop.instance.id), ada.cookie),
    );
    assert.deepEqual(removed.license.activations, { used: 1, limit: 2 });
    assert.deepEqual(
      removed.license.instances.map((instance) => instance.name),
      ["Studio laptop"],
    );
    assert.match(removed.message, /Office desktop/);
    // Again: it's off already, and nothing is raised twice.
    assert.equal(
      (await call("DELETE", activationPath(desktop.instance.id), ada.cookie))
        .status,
      404,
    );
    assert.equal(
      (await call("DELETE", activationPath("no-such-activation"), ada.cookie))
        .status,
      404,
    );
    await eventually(
      () =>
        db
          .select({ id: schema.auditLog.id })
          .from(schema.auditLog)
          .where(
            and(
              eq(schema.auditLog.actorId, ada.id),
              eq(
                schema.auditLog.action,
                "organization.license_activation_removed",
              ),
              eq(schema.auditLog.targetId, kestrel),
            ),
          ),
      (rows) => rows.length >= 1,
      "the workspace's audit entry",
    );

    // --- The subscription's life -------------------------------------------------
    // Past due: the plan still applies, so the key still works.
    await subscription(
      "customer.subscription.updated.past_due",
      kestrel,
      ada.id,
      "k1",
    );
    const pastDue = await ok<LicenseAnswer>(
      await check("validate", { key: key.key }),
    );
    assert.equal(pastDue.valid, true);
    // Cancelled at period end: works until then, and says when.
    const periodEnd = clock + 20 * 86400;
    await subscription(
      "customer.subscription.created",
      kestrel,
      ada.id,
      "k1",
      {
        cancel_at_period_end: true,
        items: {
          object: "list",
          data: [
            {
              id: `si_${suffix}k1`,
              object: "subscription_item",
              created: clock,
              current_period_end: periodEnd,
              current_period_start: clock,
              metadata: {},
              price: {
                id: "price_pro_test",
                object: "price",
                active: true,
                currency: "usd",
                product: "prod_pro_test",
                recurring: { interval: "month", interval_count: 1 },
                type: "recurring",
                unit_amount: 1900,
              },
              quantity: 1,
              subscription: `sub_${suffix}k1`,
            },
          ],
          has_more: false,
        },
      },
      "customer.subscription.updated",
    );
    const ending = await ok<LicenseAnswer>(
      await check("validate", { key: key.key }),
    );
    assert.equal(ending.valid, true);
    assert.equal(
      ending.license.expiresAt,
      new Date(periodEnd * 1000).toISOString(),
    );
    // Ended: the key reads expired and says why.
    const endedEvent = await subscription(
      "customer.subscription.deleted",
      kestrel,
      ada.id,
      "k1",
      { ended_at: clock + 1, canceled_at: clock + 1 },
    );
    const ended = await ok<LicenseAnswer>(
      await check("validate", { key: key.key }),
    );
    assert.equal(ended.valid, false);
    assert.equal(ended.license.status, "expired");
    assert.equal(ended.license.plan, null);
    assert.ok(ended.license.expiresAt);
    const refused = await failure(
      await check("activate", { key: key.key, name: "After" }),
      403,
    );
    assert.equal(refused.code, "LICENSE_EXPIRED");
    const afterEnd = await ok<WorkspaceLicenseAnswer>(
      await call("GET", billingOf(kestrel), ada.cookie),
    );
    assert.equal(afterEnd.license?.status, "expired");
    assert.equal(afterEnd.license?.key, key.key);
    // A new subscription brings the same key back, with its activation.
    const resubscribed = await subscription(
      "customer.subscription.created",
      kestrel,
      ada.id,
      "k2",
    );
    const back = await ok<LicenseAnswer>(
      await check("validate", { key: key.key }),
    );
    assert.equal(back.valid, true);
    assert.equal(back.license.plan, "pro");
    assert.deepEqual(back.license.activations, { used: 1, limit: 2 });
    assert.equal((await keyOf(kestrel))?.id, key.id);

    // Heron on Team, which gives no key: none.
    await subscription("customer.subscription.created", heron, cy.id, "h1", {
      items: teamItems("h1"),
      metadata: { organizationId: heron, plan: "team", userId: cy.id },
    });
    assert.equal(await keyOf(heron), undefined);

    // --- The events ----------------------------------------------------------------
    const raised = await eventsOf(key.id);
    assert.deepEqual(
      raised.map((event) => [
        event.name,
        (event.payload as Payload).reason ??
          (event.payload as Payload).by ??
          null,
      ]),
      [
        ["license.activated", null],
        ["license.activated", null],
        ["license.deactivated", "workspace"],
        ["license.revoked", "plan_ended"],
        ["license.reinstated", "resubscribed"],
      ],
    );
    const revoked = raised[3];
    assert.equal(revoked?.key, `license.revoked:${key.id}:${endedEvent}`);
    const payload = revoked?.payload as Payload;
    assert.equal(payload.license.key, key.key);
    assert.equal(payload.license.status, "expired");
    assert.equal(payload.license.order, null);
    assert.deepEqual(payload.license.organization, {
      id: kestrel,
      name: `kestrel ${suffix}`,
    });
    // Working again, keyed on the Stripe event like the revoke.
    const reinstated = raised[4];
    assert.equal(
      reinstated?.key,
      `license.reinstated:${key.id}:${resubscribed}`,
    );
    const back4 = reinstated?.payload as Payload & { reinstatedAt?: string };
    assert.equal(back4.license.status, "active");
    assert.equal(back4.license.plan, "pro");
    assert.ok(back4.reinstatedAt);
    const activated = raised[0]?.payload as Payload;
    assert.equal(activated.instance?.name, "Studio laptop");
    assert.equal(activated.license.plan, "pro");

    // --- Admin → Store → Licenses: the plan's key -------------------------------
    const planKeys = await ok<AdminLicenseList>(
      await call(
        "GET",
        `/api/admin/store/licenses?source=plan&q=${encodeURIComponent(`kestrel ${suffix}`)}`,
        admin.cookie,
      ),
    );
    assert.equal(planKeys.items.length, 1);
    const row = planKeys.items[0];
    assert.equal(row?.source, "plan");
    assert.equal(row?.order, null);
    assert.equal(row?.plan, "pro");
    assert.deepEqual(row?.organization, {
      id: kestrel,
      name: `kestrel ${suffix}`,
    });
    const orderKeys = await ok<AdminLicenseList>(
      await call(
        "GET",
        `/api/admin/store/licenses?source=order&q=${encodeURIComponent(`kestrel ${suffix}`)}`,
        admin.cookie,
      ),
    );
    assert.equal(orderKeys.items.length, 0);

    // --- The agent tools ---------------------------------------------------------------
    assert.equal((await tool("list_licenses", ada.cookie)).status, 403);
    const listed = await ok<{
      result: {
        licenses: { id: string; key: string; source: string; plan?: string }[];
      };
    }>(
      await tool("list_licenses", admin.cookie, {
        source: "plan",
        q: `kestrel ${suffix}`,
      }),
    );
    assert.deepEqual(
      listed.result.licenses.map((each) => [each.id, each.source, each.plan]),
      [[key.id, "plan", "pro"]],
    );
    const read = await ok<{
      result: { id: string; key: string; instances: { name: string }[] };
    }>(
      await tool("get_license", admin.cookie, {
        license: key.key.toLowerCase().replaceAll("-", ""),
      }),
    );
    assert.equal(read.result.id, key.id);
    assert.deepEqual(
      read.result.instances.map((instance) => instance.name).sort(),
      ["Office desktop", "Studio laptop"],
    );
    assert.equal(
      (await tool("get_license", admin.cookie, { license: "no-such-key" }))
        .status,
      404,
    );
    // The writes are off until an admin turns them on.
    assert.equal(
      (await tool("disable_license", admin.cookie, { license: key.id })).status,
      404,
    );
    // Waiting for approval: nothing changes until an admin approves.
    await ok(
      await call(
        "PATCH",
        "/api/admin/agent-tools/disable_license",
        admin.cookie,
        {
          mode: "approval",
        },
      ),
    );
    const queued = await ok<{
      result: { status: string; proposalId: string };
    }>(await tool("disable_license", admin.cookie, { license: key.id }));
    assert.equal(queued.result.status, "pending");
    assert.equal((await keyOf(kestrel))?.disabledAt, null);
    const approved = await ok<{ status: string }>(
      await call(
        "POST",
        `/api/admin/agent-tools/proposals/${queued.result.proposalId}/approve`,
        admin.cookie,
      ),
    );
    assert.equal(approved.status, "approved", JSON.stringify(approved));
    assert.ok((await keyOf(kestrel))?.disabledAt);
    assert.equal(
      (await ok<LicenseAnswer>(await check("validate", { key: key.key })))
        .license.status,
      "disabled",
    );
    await ok(
      await call(
        "PATCH",
        "/api/admin/agent-tools/enable_license",
        admin.cookie,
        {
          mode: "on",
        },
      ),
    );
    const enabled = await ok<{
      result: { license: { status: string }; message: string };
    }>(await tool("enable_license", admin.cookie, { license: key.key }));
    assert.equal(enabled.result.license.status, "active");
    // A viewer can read with the tools but never write.
    assert.equal(
      (await tool("enable_license", viewer.cookie, { license: key.id })).status,
      403,
    );
    const audited = await eventually(
      () =>
        db
          .select({
            action: schema.auditLog.action,
            targetId: schema.auditLog.targetId,
          })
          .from(schema.auditLog)
          .where(
            and(
              eq(schema.auditLog.targetId, key.id),
              inArray(schema.auditLog.action, [
                "license.disabled",
                "license.enabled",
              ]),
            ),
          ),
      (rows) => rows.length === 2,
      "the tools' audit entries",
    );
    assert.deepEqual(audited.map((entry) => entry.action).sort(), [
      "license.disabled",
      "license.enabled",
    ]);
    // Disabling raised license.revoked; turning it back on, working, raised
    // license.reinstated.
    const afterTools = await eventsOf(key.id);
    assert.deepEqual(
      afterTools
        .slice(raised.length)
        .map((event) => [event.name, (event.payload as Payload).reason]),
      [
        ["license.revoked", "disabled"],
        ["license.reinstated", "enabled"],
      ],
    );

    // --- The read-only demo account ----------------------------------------------------
    const masked = maskedLicenseKey(key.key);
    const demoList = await ok<AdminLicenseList>(
      await call("GET", "/api/admin/store/licenses?source=plan", viewer.cookie),
    );
    for (const item of demoList.items) {
      assert.notEqual(item.key, key.key);
      assert.notEqual(item.organization?.name, `kestrel ${suffix}`);
    }
    const demoKey = await ok<AdminLicense>(
      await call("GET", `/api/admin/store/licenses/${key.id}`, viewer.cookie),
    );
    assert.equal(demoKey.key, masked);
    assert.notEqual(demoKey.organization?.name, `kestrel ${suffix}`);
    const demoBilling = await ok<WorkspaceLicenseAnswer>(
      await call("GET", billingOf(kestrel), viewer.cookie),
    );
    assert.equal(demoBilling.license?.key, masked);
    for (const instance of demoBilling.license?.instances ?? [])
      assert.notEqual(instance.name, "Studio laptop");
    const demoTool = await ok<{
      result: { key: string; instances: { name: string }[] };
    }>(await tool("get_license", viewer.cookie, { license: key.id }));
    assert.equal(demoTool.result.key, masked);
    const demoTools = await ok<{
      result: { licenses: { key: string }[] };
    }>(await tool("list_licenses", viewer.cookie, { source: "plan" }));
    for (const item of demoTools.result.licenses)
      assert.notEqual(item.key, key.key);
    assert.equal(
      (await call("DELETE", activationPath(laptop.instance.id), viewer.cookie))
        .status,
      403,
    );

    // --- A webhook waits for an admin's save of the plan --------------------------
    // The plan's row held for update, as `savePlan` holds it: a workspace
    // subscribing to the plan meanwhile waits, then gets its key.
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let taken = () => {};
    const lockTaken = new Promise<void>((resolve) => {
      taken = resolve;
    });
    const saving = db.transaction(async (tx) => {
      await tx
        .select()
        .from(schema.licensePlans)
        .where(eq(schema.licensePlans.planId, "pro"))
        .for("update");
      taken();
      await held;
    });
    await lockTaken;
    let delivered = false;
    const webhook = subscription(
      "customer.subscription.created",
      osprey,
      dee.id,
      "o1",
    ).then(() => {
      delivered = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 400));
    assert.equal(delivered, false, "the webhook waits for the plan's row");
    release();
    await saving;
    await webhook;
    assert.ok((await keyOf(osprey))?.id, "osprey's key once the save is done");

    // --- Webhooks hear a plan's keys stop and start ------------------------------
    // Two endpoints: one for the keys stopping and starting, one that hears
    // neither. The admin's untick and tick queue their deliveries in batches
    // (`enqueueMany`).
    const hearing = `we_lp_hearing_${suffix}`;
    const deaf = `we_lp_deaf_${suffix}`;
    await db.insert(schema.webhookEndpoints).values([
      {
        id: hearing,
        url: "https://hooks.example.invalid/licenses",
        events: ["license.revoked", "license.reinstated"],
        formIds: [],
        secret: "whsec_lp_hearing_0123456789abcdefghijklmn",
      },
      {
        id: deaf,
        url: "https://hooks.example.invalid/activations",
        events: ["license.activated"],
        formIds: [],
        secret: "whsec_lp_deaf_0123456789abcdefghijklmnop",
      },
    ]);
    endpointIds.push(hearing, deaf);
    /** Each endpoint's deliveries of `name` for these keys. */
    async function deliveriesOf(name: string, licenseIds: string[]) {
      const rows = await db
        .select({ endpointId: schema.webhookDeliveries.endpointId })
        .from(schema.webhookDeliveries)
        .innerJoin(
          schema.appEvents,
          eq(schema.appEvents.id, schema.webhookDeliveries.appEventId),
        )
        .where(
          and(
            eq(schema.appEvents.name, name),
            inArray(schema.webhookDeliveries.endpointId, endpointIds),
            inArray(
              sql<string>`${schema.appEvents.payload} -> 'license' ->> 'id'`,
              licenseIds,
            ),
          ),
        );
      return rows.map((row) => row.endpointId);
    }

    // --- Unticking a plan stops its keys --------------------------------------------
    const stopped = await ok<LicensePlanSaved>(
      await call("PUT", "/api/admin/store/license-plans/pro", admin.cookie, {
        enabled: false,
        activationLimit: 2,
      }),
    );
    assert.match(stopped.message, /^Pro no longer gives a license key\./);
    assert.equal(stopped.plan.issued, 0);
    const off = await ok<LicenseAnswer>(
      await check("validate", { key: key.key }),
    );
    assert.equal(off.license.status, "expired");
    assert.equal(off.license.plan, null);
    assert.deepEqual(
      (await eventsOf(key.id))
        .slice(afterTools.length)
        .map((event) => [event.name, (event.payload as Payload).reason]),
      [["license.revoked", "plan_ended"]],
    );
    const stoppedKeys = [key.id, (await keyOf(osprey))?.id ?? ""];
    assert.deepEqual(await deliveriesOf("license.revoked", stoppedKeys), [
      hearing,
      hearing,
    ]);
    const noPlans = await ok<WorkspaceLicenseAnswer>(
      await call("GET", billingOf(heron), cy.cookie),
    );
    assert.deepEqual(noPlans, { license: null, plans: [], canManage: true });
    // Turned back on while its plan gives no key: it doesn't work, so it
    // says nothing.
    await ok(
      await call(
        "POST",
        `/api/admin/store/licenses/${key.id}/disable`,
        admin.cookie,
      ),
    );
    await ok(
      await call(
        "POST",
        `/api/admin/store/licenses/${key.id}/enable`,
        admin.cookie,
      ),
    );
    const beforeTick = await eventsOf(key.id);
    assert.deepEqual(
      beforeTick
        .slice(afterTools.length + 1)
        .map((event) => [event.name, (event.payload as Payload).reason]),
      [["license.revoked", "disabled"]],
    );
    // Ticked again: the same keys work again, each saying so once.
    await ok(
      await call("PUT", "/api/admin/store/license-plans/pro", admin.cookie, {
        enabled: true,
        activationLimit: null,
      }),
    );
    const again = await ok<LicenseAnswer>(
      await check("validate", { key: key.key }),
    );
    assert.equal(again.license.status, "active");
    assert.deepEqual(again.license.activations, { used: 1, limit: null });
    const tickedAgain = (await eventsOf(key.id)).slice(beforeTick.length);
    assert.deepEqual(
      tickedAgain.map((event) => [
        event.name,
        (event.payload as Payload).reason,
      ]),
      [["license.reinstated", "plan_enabled"]],
    );
    assert.deepEqual(
      (tickedAgain[0]?.payload as Payload | undefined)?.license.activations,
      { used: 1, limit: null },
    );
    const ospreyKey = await keyOf(osprey);
    assert.deepEqual(
      (await eventsOf(ospreyKey?.id ?? "")).map((event) => [
        event.name,
        (event.payload as Payload).reason,
      ]),
      [
        ["license.revoked", "plan_ended"],
        ["license.reinstated", "plan_enabled"],
      ],
    );
    assert.deepEqual(await deliveriesOf("license.reinstated", stoppedKeys), [
      hearing,
      hearing,
    ]);
    // Saving the limit again changes nothing that works: no more events.
    await ok(
      await call("PUT", "/api/admin/store/license-plans/pro", admin.cookie, {
        enabled: true,
        activationLimit: 5,
      }),
    );
    assert.equal(
      (await eventsOf(key.id)).length,
      beforeTick.length + 1,
      "a limit change raises nothing",
    );
  } finally {
    await db
      .delete(schema.agentToolSettings)
      .where(inArray(schema.agentToolSettings.name, writers));
    await db.delete(schema.licensePlans);
    if (endpointIds.length)
      await db
        .delete(schema.webhookEndpoints)
        .where(inArray(schema.webhookEndpoints.id, endpointIds));
    await db
      .delete(schema.licenseKeys)
      .where(
        and(
          isNotNull(schema.licenseKeys.organizationId),
          gte(schema.licenseKeys.createdAt, started),
        ),
      );
    await db
      .delete(schema.appEvents)
      .where(
        and(
          sql`${schema.appEvents.name} like 'license.%'`,
          gte(schema.appEvents.occurredAt, started),
        ),
      );
    if (stripeEvents.length)
      await db
        .delete(schema.billingEvents)
        .where(inArray(schema.billingEvents.id, stripeEvents));
    if (orgs.length)
      await db
        .delete(schema.organization)
        .where(inArray(schema.organization.id, orgs));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
