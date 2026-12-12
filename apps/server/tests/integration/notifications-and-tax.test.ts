import assert from "node:assert/strict";
import { randomInt } from "node:crypto";
import test from "node:test";
import { createDatabase, eq, inArray, schema } from "@repo/db";
import { z } from "zod";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { createBilling } from "../../src/modules/billing/service.js";
import type { BillingGateway } from "../../src/modules/billing/stripe.js";
import {
  appRoute,
  defineApp,
  json,
  notify,
  requireUser,
} from "../../src/modules/hooks/index.js";
import { createAppEvents } from "../../src/modules/hooks/service.js";
import { createNotifications } from "../../src/modules/notifications/service.js";
import { createRealtime } from "../../src/modules/realtime/hub.js";

test("PRD 168: unified notification center and B2B Stripe tax & VAT profiles", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    STRIPE_SECRET_KEY: "sk_test_starter_tax_168",
    STRIPE_WEBHOOK_SECRET: "whsec_starter_tax_168",
    STRIPE_PRICE_PRO: "price_pro_168",
    STRIPE_PRICE_TEAM: "price_team_168",
    STRIPE_AUTOMATIC_TAX: "true",
    STRIPE_TAX_ID_COLLECTION: "true",
  });

  const { db, pool } = createDatabase(env.DATABASE_URL);
  const suffix = crypto.randomUUID().replaceAll("-", "");
  const realtime = createRealtime(db, { url: env.DATABASE_URL });
  const sentEmails: {
    template: string;
    to: string;
    data?: Record<string, unknown>;
  }[] = [];
  const notifications = createNotifications(db, {
    realtime,
    appUrl: env.APP_ORIGIN,
    templateEmail: async (template, to, data) => {
      sentEmails.push({
        template,
        to,
        data: data as Record<string, unknown> | undefined,
      });
    },
  });

  const checkouts: Parameters<BillingGateway["createCheckout"]>[0][] = [];
  const syncedTax: Parameters<
    NonNullable<BillingGateway["syncCustomerTax"]>
  >[0][] = [];
  const gateway: BillingGateway = {
    async createCustomer() {
      return `cus_168_${suffix}`;
    },
    async createCheckout(input) {
      checkouts.push(input);
      return `https://checkout.stripe.com/c/pay/cs_168_${suffix}`;
    },
    async createPortal() {
      return `https://billing.stripe.com/p/session/168_${suffix}`;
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
    async syncCustomerTax(input) {
      syncedTax.push(input);
    },
  };

  const billing = createBilling(db, env, { gateway });
  const buyerApp = defineApp({
    routes: [
      (routes) =>
        routes.openapi(
          appRoute({
            method: "post",
            path: "/ping-notify",
            middleware: [requireUser] as const,
            responses: {
              200: {
                description: "Notification dispatched",
                content: json(z.object({ id: z.string().nullable() })),
              },
            },
          }),
          async (c) => {
            const user = c.get("user") as { id: string; name: string };
            const res = await notify(c, {
              userId: user.id,
              category: "product",
              title: "Buyer route ping",
              body: "Sent via /api/app/ping-notify",
              href: "/dashboard",
              actorName: user.name,
            });
            return c.json({ id: res.notification?.id ?? null }, 200);
          },
        ),
    ],
  });
  const appEvents = createAppEvents(db, {
    app: buyerApp,
    notify: notifications.notify,
    entitlements: (organizationId) => billing.entitlements(organizationId),
  });
  const auth = createAuth(db, env);
  const app = createApp(db, auth, env, {
    billing,
    realtime,
    notifications,
    appEvents,
  });

  const userIds: string[] = [];
  const orgIds: string[] = [];
  const ipBase = randomInt(1, 200);

  async function signup(name: string, index: number) {
    const email = `prd168-${index}-${suffix}@example.com`;
    const response = await app.request("/api/auth/sign-up/email", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        [CLIENT_IP_HEADER]: `198.51.${ipBase}.${index}`,
      },
      body: JSON.stringify({
        name,
        email,
        password: "CorrectHorseBatteryStaple168!",
      }),
    });
    assert.equal(response.status, 200, await response.clone().text());
    const cookie = response.headers
      .getSetCookie()
      .map((value) => value.split(";")[0])
      .join("; ");
    const body = (await response.json()) as { user: { id: string } };
    userIds.push(body.user.id);
    return { id: body.user.id, email, cookie };
  }

  try {
    // 1. Auth checks (401 when signed out)
    for (const [method, path] of [
      ["GET", "/api/notifications"],
      ["GET", "/api/notifications/unread-count"],
      ["POST", "/api/notifications/read-all"],
      ["GET", "/api/notifications/preferences"],
      ["GET", "/api/notifications/stream"],
    ] as const) {
      const res = await app.request(path, { method });
      assert.equal(res.status, 401, `${method} ${path} should require auth`);
    }

    const owner = await signup("Owner User", 1);
    const member = await signup("Team Member", 2);
    const outsider = await signup("Outsider", 3);

    // Mark owner verified so email dispatch can be verified cleanly
    await db
      .update(schema.user)
      .set({ emailVerified: true })
      .where(eq(schema.user.id, owner.id));

    // Create organisation with owner + regular member
    const createOrgRes = await app.request("/api/auth/organization/create", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        cookie: owner.cookie,
      },
      body: JSON.stringify({
        name: "TaxCo Ltd",
        slug: `taxco-${suffix}`,
      }),
    });
    assert.equal(createOrgRes.status, 200, await createOrgRes.clone().text());
    const org = (await createOrgRes.json()) as { id: string };
    orgIds.push(org.id);

    await db.insert(schema.member).values({
      id: `mem_168_${suffix}`,
      organizationId: org.id,
      userId: member.id,
      role: "member",
      createdAt: new Date(),
    });

    // 2. Notification preferences default to all 5 categories enabled
    const prefsRes = await app.request("/api/notifications/preferences", {
      headers: { cookie: owner.cookie },
    });
    assert.equal(prefsRes.status, 200);
    const prefsBody = (await prefsRes.json()) as {
      preferences: { category: string; inApp: boolean; email: boolean }[];
    };
    assert.equal(prefsBody.preferences.length, 5);
    assert.ok(prefsBody.preferences.every((p) => p.inApp && p.email));

    // 3. Create notifications (with email + without email)
    const first = await notifications.notify({
      userId: owner.id,
      organizationId: org.id,
      category: "billing",
      title: "Invoice ready",
      body: "Your latest VAT invoice is ready to download.",
      href: "/organisation/billing",
      actorName: "Billing",
      sendEmail: true,
    });
    assert.ok(first.notification?.id.startsWith("ntf_"));
    assert.equal(first.emailed, true);
    assert.equal(sentEmails.length, 1);
    assert.equal(sentEmails[0]?.template, "notice");
    assert.equal(sentEmails[0]?.to, owner.email);

    const second = await notifications.notify({
      userId: owner.id,
      category: "team",
      title: "New member joined",
      body: "Team Member joined TaxCo Ltd.",
      href: "/organisation/members",
    });
    assert.ok(second.notification?.id.startsWith("ntf_"));
    assert.equal(second.emailed, false);

    // 4. Buyer /api/app/* route calling notify(c, ...)
    const appNotifyRes = await app.request("/api/app/ping-notify", {
      method: "POST",
      headers: { cookie: owner.cookie },
    });
    assert.equal(appNotifyRes.status, 200, await appNotifyRes.clone().text());
    const appNotifyBody = (await appNotifyRes.json()) as {
      id: string | null;
    };
    assert.ok(appNotifyBody.id?.startsWith("ntf_"));

    // 5. Unread count & list filtering
    const unreadRes = await app.request("/api/notifications/unread-count", {
      headers: { cookie: owner.cookie },
    });
    assert.equal(unreadRes.status, 200);
    assert.deepEqual(await unreadRes.json(), { unreadCount: 3 });

    const billingListRes = await app.request(
      "/api/notifications?category=billing",
      { headers: { cookie: owner.cookie } },
    );
    assert.equal(billingListRes.status, 200);
    const billingList = (await billingListRes.json()) as {
      items: { id: string; category: string }[];
      unreadCount: number;
    };
    assert.equal(billingList.items.length, 1);
    assert.equal(billingList.items[0]?.id, first.notification?.id);
    assert.equal(billingList.unreadCount, 3);

    // 6. Cross-user isolation: member cannot mark owner's notification read
    const forbiddenRead = await app.request(
      `/api/notifications/${first.notification?.id}/read`,
      { method: "POST", headers: { cookie: member.cookie } },
    );
    assert.equal(forbiddenRead.status, 404);

    // 7. Mark one read & mark all read
    const markOneRes = await app.request(
      `/api/notifications/${first.notification?.id}/read`,
      { method: "POST", headers: { cookie: owner.cookie } },
    );
    assert.equal(markOneRes.status, 200);
    const markOne = (await markOneRes.json()) as { unreadCount: number };
    assert.equal(markOne.unreadCount, 2);

    const unreadListRes = await app.request(
      "/api/notifications?unreadOnly=true",
      { headers: { cookie: owner.cookie } },
    );
    const unreadList = (await unreadListRes.json()) as {
      items: { id: string }[];
      unreadCount: number;
    };
    assert.equal(unreadList.items.length, 2);
    assert.equal(unreadList.unreadCount, 2);

    const readAllRes = await app.request("/api/notifications/read-all", {
      method: "POST",
      headers: { cookie: owner.cookie },
    });
    assert.equal(readAllRes.status, 200);
    assert.deepEqual(await readAllRes.json(), { unreadCount: 0 });

    // 8. Preference gating: disabling product inApp + email suppresses both
    const updatePrefsRes = await app.request("/api/notifications/preferences", {
      method: "PUT",
      headers: {
        "content-type": "application/json",
        cookie: owner.cookie,
      },
      body: JSON.stringify({
        preferences: [{ category: "product", inApp: false, email: false }],
      }),
    });
    assert.equal(updatePrefsRes.status, 200);
    const updatedPrefs = (await updatePrefsRes.json()) as {
      preferences: { category: string; inApp: boolean; email: boolean }[];
    };
    assert.deepEqual(
      updatedPrefs.preferences.find((p) => p.category === "product"),
      { category: "product", inApp: false, email: false },
    );

    const gated = await notifications.notify({
      userId: owner.id,
      category: "product",
      title: "Suppressed alert",
      sendEmail: true,
    });
    assert.equal(gated.notification, null);
    assert.equal(gated.emailed, false);
    assert.equal(sentEmails.length, 1);

    // 9. Part B — B2B Tax & VAT Profile permissions (401/403)
    const taxPath = `/api/organizations/${org.id}/billing/tax-profile`;
    assert.equal((await app.request(taxPath)).status, 401);
    assert.equal(
      (await app.request(taxPath, { headers: { cookie: member.cookie } }))
        .status,
      403,
    );
    assert.equal(
      (await app.request(taxPath, { headers: { cookie: outsider.cookie } }))
        .status,
      403,
    );
    assert.equal(
      (
        await app.request(taxPath, {
          method: "PUT",
          headers: {
            "content-type": "application/json",
            cookie: member.cookie,
          },
          body: JSON.stringify({ legalName: "Unauthorized" }),
        })
      ).status,
      403,
    );

    // 10. Owner reads empty tax profile before Stripe customer exists
    const initialTaxRes = await app.request(taxPath, {
      headers: { cookie: owner.cookie },
    });
    assert.equal(initialTaxRes.status, 200);
    const initialTax = (await initialTaxRes.json()) as {
      legalName: string | null;
      taxId: string | null;
      automaticTaxEnabled: boolean;
      taxIdCollectionEnabled: boolean;
    };
    assert.equal(initialTax.legalName, null);
    assert.equal(initialTax.taxId, null);
    assert.equal(initialTax.automaticTaxEnabled, true);
    assert.equal(initialTax.taxIdCollectionEnabled, true);

    // Validation rejects invalid country code and unsafe tax ID
    const badCountryRes = await app.request(taxPath, {
      method: "PUT",
      headers: { "content-type": "application/json", cookie: owner.cookie },
      body: JSON.stringify({ billingCountry: "GBR" }),
    });
    assert.equal(badCountryRes.status, 400);

    const badTaxIdRes = await app.request(taxPath, {
      method: "PUT",
      headers: { "content-type": "application/json", cookie: owner.cookie },
      body: JSON.stringify({ taxId: "DE<script>" }),
    });
    assert.equal(badTaxIdRes.status, 400);

    // Save B2B tax profile before Stripe customer exists
    const saveTaxRes = await app.request(taxPath, {
      method: "PUT",
      headers: { "content-type": "application/json", cookie: owner.cookie },
      body: JSON.stringify({
        legalName: "TaxCo GmbH",
        taxId: "DE123456789",
        taxIdType: "eu_vat",
        billingCountry: "de",
        billingAddress: "Torstraße 1, 10119 Berlin",
      }),
    });
    assert.equal(saveTaxRes.status, 200, await saveTaxRes.clone().text());
    const savedTax = (await saveTaxRes.json()) as {
      legalName: string | null;
      taxId: string | null;
      taxIdType: string | null;
      billingCountry: string | null;
      billingAddress: string | null;
    };
    assert.equal(savedTax.legalName, "TaxCo GmbH");
    assert.equal(savedTax.taxId, "DE123456789");
    assert.equal(savedTax.taxIdType, "eu_vat");
    assert.equal(savedTax.billingCountry, "DE");
    assert.equal(savedTax.billingAddress, "Torstraße 1, 10119 Berlin");
    assert.equal(syncedTax.length, 0);

    // 11. Checkout forwards automaticTax & taxIdCollection flags
    const checkoutRes = await app.request(
      `/api/organizations/${org.id}/billing/checkout`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: owner.cookie,
        },
        body: JSON.stringify({ plan: "pro" }),
      },
    );
    assert.equal(checkoutRes.status, 200, await checkoutRes.clone().text());
    assert.equal(checkouts.length, 1);
    assert.equal(checkouts[0]?.automaticTax, true);
    assert.equal(checkouts[0]?.taxIdCollection, true);

    // 12. Updating tax profile after Stripe customer exists syncs to gateway
    const resyncRes = await app.request(taxPath, {
      method: "PUT",
      headers: { "content-type": "application/json", cookie: owner.cookie },
      body: JSON.stringify({
        legalName: "TaxCo UK Ltd",
        taxId: "GB987654321",
        taxIdType: "gb_vat",
        billingCountry: "GB",
        billingAddress: "100 High Street, London",
      }),
    });
    assert.equal(resyncRes.status, 200);
    assert.equal(syncedTax.length, 1);
    assert.equal(syncedTax[0]?.customerId, `cus_168_${suffix}`);
    assert.equal(syncedTax[0]?.legalName, "TaxCo UK Ltd");
    assert.equal(syncedTax[0]?.taxId, "GB987654321");
    assert.equal(syncedTax[0]?.taxIdType, "gb_vat");
    assert.equal(syncedTax[0]?.billingCountry, "GB");

    // 13. Default env flags: STRIPE_AUTOMATIC_TAX=false, STRIPE_TAX_ID_COLLECTION=true
    const defaultEnv = readEnvironment({
      DATABASE_URL: env.DATABASE_URL,
      BETTER_AUTH_SECRET: env.BETTER_AUTH_SECRET,
      BETTER_AUTH_URL: env.BETTER_AUTH_URL,
      APP_ORIGIN: env.APP_ORIGIN,
      NODE_ENV: "test",
      LOG_LEVEL: "silent",
    });
    assert.equal(defaultEnv.STRIPE_AUTOMATIC_TAX, false);
    assert.equal(defaultEnv.STRIPE_TAX_ID_COLLECTION, true);
  } finally {
    await realtime.close();
    if (orgIds.length > 0) {
      await db
        .delete(schema.organization)
        .where(inArray(schema.organization.id, orgIds));
    }
    if (userIds.length > 0) {
      await db.delete(schema.user).where(inArray(schema.user.id, userIds));
    }
    await pool.end();
  }
});
