import assert from "node:assert/strict";
import { createHmac, randomInt } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import {
  stripeActorId,
  upgradeRequiredCode,
  type WorkspaceAuditList,
} from "@repo/contracts";
import { and, createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { auditBillingHooks } from "../../src/modules/audit/billing.js";
import { createAudit } from "../../src/modules/audit/service.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { createBilling } from "../../src/modules/billing/service.js";
import type { BillingGateway } from "../../src/modules/billing/stripe.js";

const webhookSecret = "whsec_starter_workspace_audit_test";
function sign(payload: string) {
  const timestamp = Math.floor(Date.now() / 1000);
  const digest = createHmac("sha256", webhookSecret)
    .update(`${timestamp}.${payload}`)
    .digest("hex");
  return `t=${timestamp},v1=${digest}`;
}

// Stands in for the Stripe API; nothing here reaches Stripe.
const refuse = async (): Promise<never> => {
  throw new Error("Stripe is not called in this test");
};
const gateway: BillingGateway = {
  createCustomer: refuse,
  createCheckout: refuse,
  createPortal: refuse,
  listInvoices: refuse,
  findInvoiceForPayment: refuse,
  invoicePromotionCodes: refuse,
  async updateSeats() {},
};

test("workspace audit log: organisation changes are recorded with the organisation, and only Team owners and admins read them", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    STRIPE_SECRET_KEY: "sk_test_starter_workspace_audit",
    STRIPE_WEBHOOK_SECRET: webhookSecret,
    STRIPE_PRICE_PRO: "price_pro_test",
    STRIPE_PRICE_TEAM: "price_team_test",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  // Wired as src/index.ts wires it.
  const billing = createBilling(db, env, {
    gateway,
    hooks: auditBillingHooks(createAudit(db)),
  });
  const auth = createAuth(db, env, undefined, undefined, undefined, {
    seats: billing.seats,
  });
  const app = createApp(db, auth, env, undefined, billing);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const users: string[] = [];
  const organizations: string[] = [];
  const events: string[] = [];

  // Each request from its own address unless one is given, so Better Auth's
  // rate limit never decides a result here.
  const randomIp = () =>
    `10.${randomInt(0, 255)}.${randomInt(0, 255)}.${randomInt(1, 254)}`;
  const request = (
    method: string,
    path: string,
    options: { cookie?: string; body?: unknown; ip?: string } = {},
  ) =>
    app.request(path, {
      method,
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        "user-agent": "workspace-audit-test",
        [CLIENT_IP_HEADER]: options.ip ?? randomIp(),
        ...(options.cookie ? { cookie: options.cookie } : {}),
      },
      ...(options.body === undefined
        ? {}
        : { body: JSON.stringify(options.body) }),
    });
  async function ok(
    path: string,
    body: unknown,
    cookie: string,
    ip?: string,
  ): Promise<Record<string, unknown>> {
    const response = await request("POST", path, { cookie, body, ip });
    assert.equal(response.status, 200, await response.clone().text());
    return response.json();
  }
  async function account(name: string) {
    const email = `${name}-${suffix}@example.com`;
    const response = await request("POST", "/api/auth/sign-up/email", {
      body: { email, name, password: "correct-horse-battery-staple" },
    });
    assert.equal(response.status, 200, await response.clone().text());
    const result = (await response.json()) as { user: { id: string } };
    users.push(result.user.id);
    await db
      .update(schema.user)
      .set({ emailVerified: true })
      .where(eq(schema.user.id, result.user.id));
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    return { id: result.user.id, email, cookie };
  }
  const entries = (organizationId: string) =>
    db
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.organizationId, organizationId));
  const errorCode = async (response: Response) =>
    ((await response.json()) as { error: { code: string } }).error.code;

  try {
    const owner = await account("owner");
    const admin = await account("admin");
    const bob = await account("bob");
    const carol = await account("carol");
    const outsider = await account("outsider");
    const org = await ok(
      "/api/auth/organization/create",
      { name: "Heron", slug: `heron-${suffix}` },
      owner.cookie,
    );
    const organizationId = org.id as string;
    organizations.push(organizationId);
    const members = {
      admin: `m-admin-${suffix}`,
      bob: `m-bob-${suffix}`,
      carol: `m-carol-${suffix}`,
    };
    await db.insert(schema.member).values([
      { id: members.admin, organizationId, userId: admin.id, role: "admin" },
      { id: members.bob, organizationId, userId: bob.id, role: "member" },
      { id: members.carol, organizationId, userId: carol.id, role: "member" },
    ]);
    const path = `/api/organizations/${organizationId}/audit`;

    // A role change is recorded with the organisation, the address, and
    // the role before and after.
    await ok(
      "/api/auth/organization/update-member-role",
      { memberId: members.carol, role: "admin", organizationId },
      owner.cookie,
      "203.0.113.68",
    );
    const recorded = await entries(organizationId);
    // Creating it is recorded first, by its owner (PRD 90).
    assert.ok(
      recorded.some(
        (entry) =>
          entry.action === "organization.created" &&
          entry.actorId === owner.id &&
          entry.targetId === organizationId,
      ),
    );
    const changed = recorded.find(
      (entry) => entry.action === "organization.member_role_changed",
    );
    assert.ok(changed);
    assert.equal(changed.action, "organization.member_role_changed");
    assert.equal(changed.actorId, owner.id);
    assert.equal(changed.targetType, "member");
    assert.equal(changed.targetId, members.carol);
    assert.equal(changed.targetLabel, carol.email);
    assert.equal(changed.ipAddress, "203.0.113.68");
    assert.equal(changed.userAgent, "workspace-audit-test");
    assert.deepEqual(changed.details, { from: "member", to: "admin" });

    // Members, outsiders and the signed out are refused; owners on a plan
    // without the audit log are told to upgrade.
    assert.equal((await request("GET", path)).status, 401);
    for (const who of [bob, outsider]) {
      const refused = await request("GET", path, { cookie: who.cookie });
      assert.equal(refused.status, 403);
      assert.notEqual(await errorCode(refused), upgradeRequiredCode);
      const csv = await request("GET", `${path}.csv`, { cookie: who.cookie });
      assert.equal(csv.status, 403);
    }
    const free = await request("GET", path, { cookie: owner.cookie });
    assert.equal(free.status, 403);
    assert.equal(await errorCode(free), upgradeRequiredCode);
    assert.equal(
      (await request("GET", `${path}.csv`, { cookie: owner.cookie })).status,
      403,
    );

    // Stripe's webhook moves the organisation to Team with four seats; the
    // change is recorded with Stripe as the actor.
    const event = JSON.parse(
      readFileSync(
        new URL(
          "../fixtures/stripe/customer.subscription.updated.seats.json",
          import.meta.url,
        ),
        "utf8",
      )
        .replaceAll("{{suffix}}", `audit_${suffix}`)
        .replaceAll("{{organizationId}}", organizationId)
        .replaceAll("{{userId}}", ""),
    );
    event.id = `evt_workspace_audit_${suffix}`;
    event.data.object.items.data[0].quantity = 4;
    const payload = JSON.stringify(event);
    events.push(event.id);
    const delivered = await app.request("/api/billing/webhook", {
      method: "POST",
      headers: { "stripe-signature": sign(payload) },
      body: payload,
    });
    assert.equal(delivered.status, 200, await delivered.clone().text());
    // Recorded once the webhook's transaction commits.
    let plan: Awaited<ReturnType<typeof entries>>[number] | undefined;
    for (let tries = 0; !plan && tries < 50; tries += 1) {
      [plan] = await db
        .select()
        .from(schema.auditLog)
        .where(
          and(
            eq(schema.auditLog.organizationId, organizationId),
            eq(schema.auditLog.action, "organization.plan_changed"),
          ),
        );
      if (!plan) await sleep(20);
    }
    assert.ok(plan, "the plan change was not recorded");
    assert.equal(plan.actorId, stripeActorId);
    assert.equal(plan.targetLabel, "Heron");
    assert.deepEqual(plan.details, {
      from: "free",
      to: "team",
      seats: 4,
      eventId: event.id,
    });

    // Inviting, joining, declining and renaming are recorded in the
    // organisation too.
    const joiner = await account("joiner");
    const invitation = await ok(
      "/api/auth/organization/invite-member",
      { email: joiner.email, role: "member", organizationId },
      admin.cookie,
    );
    await ok(
      "/api/auth/organization/accept-invitation",
      { invitationId: invitation.id },
      joiner.cookie,
    );
    const decliner = await account("decliner");
    const declined = await ok(
      "/api/auth/organization/invite-member",
      { email: decliner.email, role: "member", organizationId },
      admin.cookie,
    );
    await ok(
      "/api/auth/organization/reject-invitation",
      { invitationId: declined.id },
      decliner.cookie,
    );
    await ok(
      "/api/auth/organization/update",
      { data: { name: "Heron & Co" }, organizationId },
      owner.cookie,
    );

    // Owners and admins on Team read the log, newest first.
    for (const who of [owner, admin]) {
      const response = await request("GET", path, { cookie: who.cookie });
      assert.equal(response.status, 200, await response.clone().text());
      const list = (await response.json()) as WorkspaceAuditList;
      assert.deepEqual(
        list.entries.map((entry) => entry.action),
        [
          "organization.updated",
          "organization.invitation_rejected",
          "organization.member_invited",
          "organization.member_joined",
          "organization.member_invited",
          "organization.plan_changed",
          "organization.member_role_changed",
          "organization.created",
        ],
      );
      assert.equal(list.total, 8);
      const [renamed, rejected, , joined, invited] = list.entries;
      assert.equal(renamed?.targetLabel, "Heron & Co");
      assert.equal(rejected?.actorId, decliner.id);
      assert.equal(rejected?.targetLabel, decliner.email);
      assert.equal(joined?.actorId, joiner.id);
      assert.equal(invited?.targetLabel, joiner.email);
      assert.equal(invited?.actorEmail, admin.email);
      assert.equal(list.entries[6]?.ipAddress, "203.0.113.68");
      assert.deepEqual(
        list.actors.map((actor) => actor.id).sort(),
        [owner.id, admin.id, joiner.id, decliner.id, stripeActorId].sort(),
      );
    }
    // Filters by actor and action.
    const filtered = (await (
      await request(
        "GET",
        `${path}?actor=${owner.id}&action=organization.member_role_changed`,
        { cookie: owner.cookie },
      )
    ).json()) as WorkspaceAuditList;
    assert.deepEqual(
      filtered.entries.map((entry) => entry.id),
      [changed.id],
    );
    assert.equal(
      (
        await request("GET", `${path}?action=user.banned`, {
          cookie: owner.cookie,
        })
      ).status,
      400,
    );

    // The CSV export has every entry, with labels and addresses.
    const csv = await request("GET", `${path}.csv`, { cookie: owner.cookie });
    assert.equal(csv.status, 200);
    assert.match(csv.headers.get("content-type") ?? "", /^text\/csv/);
    assert.match(csv.headers.get("content-disposition") ?? "", /attachment/);
    const lines = (await csv.text()).split("\r\n");
    assert.equal(lines.length, 9);
    assert.match(lines[0] ?? "", /^When,Who,Action,Target,IP address/);
    const roleLine = lines.find((line) =>
      line.includes("Changed a member's role"),
    );
    assert.ok(roleLine?.includes(owner.email));
    assert.ok(roleLine?.includes(carol.email));
    assert.ok(roleLine?.includes("203.0.113.68"));
  } finally {
    if (organizations.length)
      await db
        .delete(schema.organization)
        .where(inArray(schema.organization.id, organizations));
    if (events.length)
      await db
        .delete(schema.billingEvents)
        .where(inArray(schema.billingEvents.id, events));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
