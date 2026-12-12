import assert from "node:assert/strict";
import test from "node:test";
import type { FeatureFlag } from "@repo/contracts";
import { createDatabase, eq, inArray, schema } from "@repo/db";
import { z } from "zod";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { json } from "../../src/lib/openapi.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { createFlags } from "../../src/modules/flags/service.js";
import {
  appRoute,
  isFlagEnabled,
  requireFlag,
} from "../../src/modules/hooks/app-routes.js";
import { defineApp } from "../../src/modules/hooks/define.js";
import { createAppEvents } from "../../src/modules/hooks/service.js";

test("feature flags CRUD, access control, evaluation, caching, auditing, and requireFlag middleware", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    ADMIN_PASSKEY_STEP_UP: "off",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const analytics = { capture() {}, identify() {}, async shutdown() {} };
  const auth = createAuth(db, env, analytics);
  const buyerApp = defineApp({
    routes: [
      (routes) =>
        routes
          .openapi(
            appRoute({
              method: "get",
              path: "/beta-widget",
              middleware: [requireFlag("beta_widget")],
              responses: {
                200: {
                  description: "Beta widget payload",
                  content: json(
                    z.object({ ok: z.literal(true), active: z.boolean() }),
                  ),
                },
              },
            }),
            async (c) =>
              c.json(
                {
                  ok: true as const,
                  active: await isFlagEnabled(c, "beta_widget"),
                },
                200,
              ),
          )
          .openapi(
            appRoute({
              method: "get",
              path: "/strict-beta",
              middleware: [requireFlag("beta_widget", { status: 403 })],
              responses: {
                200: {
                  description: "Strict beta payload",
                  content: json(z.object({ ok: z.literal(true) })),
                },
              },
            }),
            async (c) => c.json({ ok: true as const }, 200),
          ),
    ],
  });
  const appEvents = createAppEvents(db, { app: buyerApp });
  const flags = createFlags(db, { cacheMs: 0 });
  const app = createApp(db, auth, env, { appEvents, flags });

  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
  const createdUserIds: string[] = [];
  const createdOrgIds: string[] = [];
  const createdFlagKeys = [
    `beta_widget`,
    `pro_feature_${suffix}`,
    `targeted_${suffix}`,
    `cache_test_${suffix}`,
  ];

  async function signUp(name: string) {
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
    createdUserIds.push(result.user.id);
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    return { cookie, id: result.user.id as string };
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

  async function createOrgFor(
    cookie: string,
    name: string,
    slug: string,
  ): Promise<string> {
    const res = await call("POST", "/api/auth/organization/create", cookie, {
      name,
      slug,
    });
    assert.equal(res.status, 200, await res.clone().text());
    const org = (await res.json()) as { id: string };
    createdOrgIds.push(org.id);
    const activate = await call(
      "POST",
      "/api/auth/organization/set-active",
      cookie,
      { organizationId: org.id },
    );
    assert.equal(activate.status, 200, await activate.clone().text());
    return org.id;
  }

  const cleanup = async () => {
    await db
      .delete(schema.featureFlags)
      .where(inArray(schema.featureFlags.key, createdFlagKeys));
    if (createdOrgIds.length) {
      await db
        .delete(schema.subscriptions)
        .where(inArray(schema.subscriptions.organizationId, createdOrgIds));
      await db
        .delete(schema.organization)
        .where(inArray(schema.organization.id, createdOrgIds));
    }
    if (createdUserIds.length) {
      await db
        .delete(schema.user)
        .where(inArray(schema.user.id, createdUserIds));
    }
  };

  try {
    await cleanup();

    // 1. Access control on /api/admin/flags
    assert.equal((await call("GET", "/api/admin/flags")).status, 401);

    const member = await signUp("flag-member");
    const viewer = await signUp("flag-viewer");
    const admin = await signUp("flag-admin");

    await db
      .update(schema.user)
      .set({ role: "viewer" })
      .where(eq(schema.user.id, viewer.id));
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, admin.id));

    assert.equal(
      (await call("GET", "/api/admin/flags", member.cookie)).status,
      403,
    );
    assert.equal(
      (
        await call("POST", "/api/admin/flags", member.cookie, {
          key: `pro_feature_${suffix}`,
          name: "Pro Feature",
        })
      ).status,
      403,
    );

    // Viewer can read, cannot write
    assert.equal(
      (await call("GET", "/api/admin/flags", viewer.cookie)).status,
      200,
    );
    assert.equal(
      (
        await call("POST", "/api/admin/flags", viewer.cookie, {
          key: `pro_feature_${suffix}`,
          name: "Pro Feature",
        })
      ).status,
      403,
    );

    // 2. Admin creates flags, duplicate rejected with 409
    const createRes = await call("POST", "/api/admin/flags", admin.cookie, {
      key: `pro_feature_${suffix}`,
      name: "Pro Feature",
      description: "Only for Pro and Team orgs",
      enabled: true,
      rolloutPercent: 100,
      plans: ["pro", "team"],
    });
    assert.equal(createRes.status, 201, await createRes.clone().text());
    const created = (await createRes.json()) as FeatureFlag;
    assert.equal(created.key, `pro_feature_${suffix}`);
    assert.deepEqual(created.plans, ["pro", "team"]);
    assert.equal(created.updatedBy, admin.id);

    const dupRes = await call("POST", "/api/admin/flags", admin.cookie, {
      key: `pro_feature_${suffix}`,
      name: "Duplicate",
    });
    assert.equal(dupRes.status, 409);

    // Invalid key returns 400
    const badKey = await call("POST", "/api/admin/flags", admin.cookie, {
      key: "Invalid Key!",
      name: "Bad",
    });
    assert.equal(badKey.status, 400);

    // 3. Evaluation via GET /api/flags (signed-out, free org, pro org, allow/deny)
    const anonEval = await call("GET", "/api/flags");
    assert.equal(anonEval.status, 200);
    assert.equal(anonEval.headers.get("cache-control"), "private, no-store");
    const anonBody = (await anonEval.json()) as {
      flags: Record<string, boolean>;
    };
    assert.equal(anonBody.flags[`pro_feature_${suffix}`], false);

    // Create free org & pro org
    const freeUser = await signUp("flag-free");
    const proUser = await signUp("flag-pro");
    const freeOrgId = await createOrgFor(
      freeUser.cookie,
      "Free Org",
      `free-org-${suffix}`,
    );
    const proOrgId = await createOrgFor(
      proUser.cookie,
      "Pro Org",
      `pro-org-${suffix}`,
    );

    // Give proOrg an active Pro subscription
    await db.insert(schema.subscriptions).values({
      id: `sub_flags_${suffix}`,
      organizationId: proOrgId,
      stripeCustomerId: `cus_flags_${suffix}`,
      stripePriceId: "price_pro_test",
      plan: "pro",
      status: "active",
      stripeEventAt: new Date(),
    });

    const freeEval = (await (
      await call("GET", "/api/flags", freeUser.cookie)
    ).json()) as { flags: Record<string, boolean> };
    const proEval = (await (
      await call("GET", "/api/flags", proUser.cookie)
    ).json()) as { flags: Record<string, boolean> };
    assert.equal(freeEval.flags[`pro_feature_${suffix}`], false);
    assert.equal(proEval.flags[`pro_feature_${suffix}`], true);

    // Targeted flag with 0% rollout + allow/deny overrides
    const targetedRes = await call("POST", "/api/admin/flags", admin.cookie, {
      key: `targeted_${suffix}`,
      name: "Targeted Beta",
      enabled: true,
      rolloutPercent: 0,
      allowOrganizations: [freeOrgId],
      denyUsers: [proUser.id],
      allowUsers: [proUser.id],
    });
    assert.equal(targetedRes.status, 201);

    const freeTargeted = (await (
      await call("GET", "/api/flags", freeUser.cookie)
    ).json()) as { flags: Record<string, boolean> };
    const proTargeted = (await (
      await call("GET", "/api/flags", proUser.cookie)
    ).json()) as { flags: Record<string, boolean> };
    assert.equal(freeTargeted.flags[`targeted_${suffix}`], true);
    // Deny wins over allow
    assert.equal(proTargeted.flags[`targeted_${suffix}`], false);

    // 4. PATCH updates flag & kill switch works immediately
    const patchRes = await call(
      "PATCH",
      `/api/admin/flags/targeted_${suffix}`,
      admin.cookie,
      { enabled: false },
    );
    assert.equal(patchRes.status, 200);
    const freeAfterKill = (await (
      await call("GET", "/api/flags", freeUser.cookie)
    ).json()) as { flags: Record<string, boolean> };
    assert.equal(freeAfterKill.flags[`targeted_${suffix}`], false);

    // 5. Buyer /api/app/* routes gated with requireFlag
    assert.equal((await call("GET", "/api/app/beta-widget")).status, 404);
    const strictOff = await call("GET", "/api/app/strict-beta");
    assert.equal(strictOff.status, 403);
    const strictOffBody = (await strictOff.json()) as {
      error: { code: string };
    };
    assert.equal(strictOffBody.error.code, "FEATURE_DISABLED");

    // Create & enable beta_widget flag
    assert.equal(
      (
        await call("POST", "/api/admin/flags", admin.cookie, {
          key: "beta_widget",
          name: "Beta Widget",
          enabled: true,
          rolloutPercent: 100,
        })
      ).status,
      201,
    );
    const widgetOn = await call("GET", "/api/app/beta-widget");
    assert.equal(widgetOn.status, 200);
    assert.deepEqual(await widgetOn.json(), { ok: true, active: true });
    assert.equal((await call("GET", "/api/app/strict-beta")).status, 200);

    // 6. DELETE removes flag and returns 404 if repeated
    const delRes = await call(
      "DELETE",
      `/api/admin/flags/targeted_${suffix}`,
      admin.cookie,
    );
    assert.equal(delRes.status, 200);
    assert.deepEqual(await delRes.json(), { deleted: true });
    assert.equal(
      (
        await call(
          "DELETE",
          `/api/admin/flags/targeted_${suffix}`,
          admin.cookie,
        )
      ).status,
      404,
    );

    // 7. Audit log captured create, update, and delete
    const auditRows = await db
      .select({
        action: schema.auditLog.action,
        targetType: schema.auditLog.targetType,
        targetId: schema.auditLog.targetId,
      })
      .from(schema.auditLog)
      .where(eq(schema.auditLog.actorId, admin.id));
    assert.ok(
      auditRows.some(
        (row) =>
          row.action === "flag.created" &&
          row.targetType === "feature_flag" &&
          row.targetId === `targeted_${suffix}`,
      ),
    );
    assert.ok(
      auditRows.some(
        (row) =>
          row.action === "flag.updated" &&
          row.targetType === "feature_flag" &&
          row.targetId === `targeted_${suffix}`,
      ),
    );
    assert.ok(
      auditRows.some(
        (row) =>
          row.action === "flag.deleted" &&
          row.targetType === "feature_flag" &&
          row.targetId === `targeted_${suffix}`,
      ),
    );

    // 8. In-memory TTL cache invalidates immediately on mutations
    let clock = 1_000_000;
    const cachedFlags = createFlags(db, {
      cacheMs: 60_000,
      now: () => clock,
    });
    await cachedFlags.create(
      {
        key: `cache_test_${suffix}`,
        name: "Cache Test",
        description: "",
        enabled: false,
        rolloutPercent: 100,
        plans: [],
        allowOrganizations: [],
        denyOrganizations: [],
        allowUsers: [],
        denyUsers: [],
      },
      admin.id,
    );
    assert.equal(await cachedFlags.isEnabled(`cache_test_${suffix}`), false);
    // Mutation through service invalidates cache immediately without waiting for TTL
    await cachedFlags.update(
      `cache_test_${suffix}`,
      { enabled: true },
      admin.id,
    );
    assert.equal(await cachedFlags.isEnabled(`cache_test_${suffix}`), true);
    // Direct DB change while within TTL is served from cache until TTL expires
    await db
      .update(schema.featureFlags)
      .set({ enabled: false })
      .where(eq(schema.featureFlags.key, `cache_test_${suffix}`));
    assert.equal(await cachedFlags.isEnabled(`cache_test_${suffix}`), true);
    clock += 61_000;
    assert.equal(await cachedFlags.isEnabled(`cache_test_${suffix}`), false);
  } finally {
    await cleanup();
    await pool.end();
  }
});
