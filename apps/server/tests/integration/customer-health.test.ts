import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import type {
  ActivationState,
  AdminHealthOverview,
  AdminHealthRefreshResponse,
  NpsPrompt,
  NpsSubmitResult,
} from "@repo/contracts";
import { createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { createHealth } from "../../src/modules/health/service.js";
import { createNotifications } from "../../src/modules/notifications/service.js";

test("customer health: activation checklist, health snapshots, in-app NPS & admin radar RBAC", {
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
  const notifications = createNotifications(db);

  let currentNow = new Date("2026-12-12T10:00:00.000Z");
  const health = createHealth(db, {
    notifications,
    now: () => currentNow,
  });
  const app = createApp(db, auth, env, { notifications, health });

  const suffix = randomUUID().replaceAll("-", "").slice(0, 10);
  const createdUserIds: string[] = [];
  const createdOrgIds: string[] = [];
  const createdRoadmapItemIds: string[] = [];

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
    return {
      cookie,
      id: result.user.id as string,
      email: `${name}-${suffix}@example.com`,
    };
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
    if (createdRoadmapItemIds.length) {
      await db
        .delete(schema.roadmapItems)
        .where(inArray(schema.roadmapItems.id, createdRoadmapItemIds));
    }
    if (createdOrgIds.length) {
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
    const founder = await signUp("health-founder");
    const teammate = await signUp("health-teammate");
    const outsider = await signUp("health-outsider");
    const viewer = await signUp("health-viewer");
    const admin = await signUp("health-admin");

    await db
      .update(schema.user)
      .set({ role: "viewer" })
      .where(eq(schema.user.id, viewer.id));
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, admin.id));

    const healthyOrgId = await createOrgFor(
      founder.cookie,
      "Healthy Expansion Co",
      `healthy-co-${suffix}`,
    );
    const riskOrgId = await createOrgFor(
      outsider.cookie,
      "Past Due Co",
      `risk-co-${suffix}`,
    );

    // 1. Activation checklist: auth & membership checks
    assert.equal(
      (await call("GET", `/api/organizations/${healthyOrgId}/activation`))
        .status,
      401,
    );
    assert.equal(
      (
        await call(
          "GET",
          `/api/organizations/${healthyOrgId}/activation`,
          outsider.cookie,
        )
      ).status,
      403,
    );

    const initialActRes = await call(
      "GET",
      `/api/organizations/${healthyOrgId}/activation`,
      founder.cookie,
    );
    assert.equal(initialActRes.status, 200);
    const initialAct = (await initialActRes.json()) as ActivationState;
    assert.equal(initialAct.totalCount, 5);
    assert.equal(initialAct.completedCount, 0);
    assert.equal(initialAct.percent, 0);
    assert.equal(initialAct.dismissed, false);

    // Trigger live auto-detected signals on healthyOrg:
    // - email verified
    await db
      .update(schema.user)
      .set({ emailVerified: true })
      .where(eq(schema.user.id, founder.id));
    // - extra members (total 4 of 5 Pro seats = 80% -> expansion ready!)
    const extra1 = await signUp("health-m2");
    const extra2 = await signUp("health-m3");
    await db.insert(schema.member).values([
      {
        id: `mem_${randomUUID()}`,
        organizationId: healthyOrgId,
        userId: teammate.id,
        role: "member",
      },
      {
        id: `mem_${randomUUID()}`,
        organizationId: healthyOrgId,
        userId: extra1.id,
        role: "member",
      },
      {
        id: `mem_${randomUUID()}`,
        organizationId: healthyOrgId,
        userId: extra2.id,
        role: "member",
      },
    ]);
    // - active Pro subscription
    await db.insert(schema.subscriptions).values({
      id: `sub_healthy_${suffix}`,
      organizationId: healthyOrgId,
      stripeCustomerId: `cus_healthy_${suffix}`,
      stripePriceId: "price_pro_test",
      plan: "pro",
      status: "active",
      stripeEventAt: currentNow,
    });
    // - non-revoked org API key
    await db.insert(schema.orgApiKeys).values({
      id: `key_healthy_${suffix}`,
      organizationId: healthyOrgId,
      name: "Production Key",
      prefix: "org_live_1234",
      keyHash: `hash_${suffix}`,
      scopes: ["read"],
      createdBy: founder.id,
    });

    const autoAct = (await (
      await call(
        "GET",
        `/api/organizations/${healthyOrgId}/activation`,
        founder.cookie,
      )
    ).json()) as ActivationState;
    assert.equal(autoAct.completedCount, 4);
    assert.equal(autoAct.percent, 80);
    assert.equal(
      autoAct.steps.find((s) => s.key === "verify_email")?.auto,
      true,
    );
    assert.equal(
      autoAct.steps.find((s) => s.key === "invite_teammate")?.auto,
      true,
    );
    assert.equal(
      autoAct.steps.find((s) => s.key === "choose_plan")?.auto,
      true,
    );
    assert.equal(
      autoAct.steps.find((s) => s.key === "create_api_key")?.auto,
      true,
    );
    assert.equal(
      autoAct.steps.find((s) => s.key === "vote_roadmap")?.completed,
      false,
    );

    // Manual step completion for vote_roadmap
    const manualDoneRes = await call(
      "POST",
      `/api/organizations/${healthyOrgId}/activation/vote_roadmap/complete`,
      founder.cookie,
      {},
    );
    assert.equal(manualDoneRes.status, 200);
    const manualDone = (await manualDoneRes.json()) as ActivationState;
    assert.equal(manualDone.completedCount, 5);
    assert.equal(manualDone.percent, 100);
    assert.equal(
      manualDone.steps.find((s) => s.key === "vote_roadmap")?.completed,
      true,
    );
    assert.equal(
      manualDone.steps.find((s) => s.key === "vote_roadmap")?.auto,
      false,
    );

    // Dismiss & restore
    const dismissed = (await (
      await call(
        "POST",
        `/api/organizations/${healthyOrgId}/activation/dismiss`,
        founder.cookie,
        { dismissed: true },
      )
    ).json()) as ActivationState;
    assert.equal(dismissed.dismissed, true);
    assert.ok(dismissed.dismissedAt);

    // 2. Make riskOrgId past_due + active dunning + inactive sessions + detractor NPS
    await db
      .update(schema.session)
      .set({
        createdAt: new Date("2026-10-01T00:00:00.000Z"),
        updatedAt: new Date("2026-10-01T00:00:00.000Z"),
      })
      .where(eq(schema.session.userId, outsider.id));
    await db.insert(schema.subscriptions).values({
      id: `sub_risk_${suffix}`,
      organizationId: riskOrgId,
      stripeCustomerId: `cus_risk_${suffix}`,
      stripePriceId: "price_pro_test",
      plan: "pro",
      status: "past_due",
      paymentFailedAt: currentNow,
      stripeEventAt: currentNow,
    });
    await db.insert(schema.dunningNotices).values({
      id: `dun_${suffix}`,
      organizationId: riskOrgId,
      invoiceId: `inv_${suffix}`,
      step: 1,
      amountDue: 1500,
      currency: "gbp",
      status: "sent",
      dueAt: currentNow,
      sentAt: currentNow,
    });

    // Ensure founder session is recent relative to currentNow
    await db
      .update(schema.session)
      .set({ updatedAt: currentNow })
      .where(eq(schema.session.userId, founder.id));

    // 3. In-app NPS prompt eligibility, bounds, cooldown, dismissal, and detractor alert
    assert.equal((await call("GET", "/api/nps/prompt")).status, 401);

    // Read-only viewer never gets prompted
    const viewerPrompt = (await (
      await call("GET", "/api/nps/prompt", viewer.cookie)
    ).json()) as NpsPrompt;
    assert.equal(viewerPrompt.show, false);

    // Regular member is eligible
    const founderPrompt = (await (
      await call("GET", "/api/nps/prompt", founder.cookie)
    ).json()) as NpsPrompt;
    assert.equal(founderPrompt.show, true);
    assert.equal(founderPrompt.cooldownDays, 90);

    // Invalid scores rejected with 400
    assert.equal(
      (await call("POST", "/api/nps/respond", founder.cookie, { score: 11 }))
        .status,
      400,
    );
    assert.equal(
      (await call("POST", "/api/nps/respond", founder.cookie, { score: -1 }))
        .status,
      400,
    );

    // Promoter response from founder
    const promoterRes = await call("POST", "/api/nps/respond", founder.cookie, {
      score: 10,
      comment: "Love the workspace!",
      organizationId: healthyOrgId,
    });
    assert.equal(promoterRes.status, 201);
    const promoter = (await promoterRes.json()) as NpsSubmitResult;
    assert.equal(promoter.category, "promoter");
    assert.equal(promoter.score, 10);

    // Cooldown suppresses prompt immediately after responding
    const afterRespPrompt = (await (
      await call("GET", "/api/nps/prompt", founder.cookie)
    ).json()) as NpsPrompt;
    assert.equal(afterRespPrompt.show, false);

    // Detractor response from outsider notifies admin in-app
    const detractorRes = await call(
      "POST",
      "/api/nps/respond",
      outsider.cookie,
      {
        score: 3,
        comment: "Billing retries were confusing",
        organizationId: riskOrgId,
      },
    );
    assert.equal(detractorRes.status, 201);
    const detractor = (await detractorRes.json()) as NpsSubmitResult;
    assert.equal(detractor.category, "detractor");

    const adminNotifs = await notifications.list(admin.id);
    assert.ok(
      adminNotifs.items.some(
        (n) =>
          n.title.includes("Detractor NPS") &&
          n.body.includes("3/10") &&
          n.href === "/admin/health",
      ),
      "Expected admin notification for detractor NPS response",
    );

    // Dismissing NPS starts 90-day cooldown, then expires after 91 days
    const teammatePromptBefore = (await (
      await call("GET", "/api/nps/prompt", teammate.cookie)
    ).json()) as NpsPrompt;
    assert.equal(teammatePromptBefore.show, true);

    const dismissRes = await call(
      "POST",
      "/api/nps/dismiss",
      teammate.cookie,
      {},
    );
    assert.equal(dismissRes.status, 200);
    const dismissedBody = (await dismissRes.json()) as NpsSubmitResult;
    assert.equal(dismissedBody.category, "dismissed");
    assert.equal(dismissedBody.score, null);

    const teammatePromptAfter = (await (
      await call("GET", "/api/nps/prompt", teammate.cookie)
    ).json()) as NpsPrompt;
    assert.equal(teammatePromptAfter.show, false);

    // Advance clock 91 days -> cooldown expires!
    const savedNow = currentNow;
    currentNow = new Date(savedNow.getTime() + 91 * 24 * 60 * 60 * 1000);
    const teammatePromptLater = (await (
      await call("GET", "/api/nps/prompt", teammate.cookie)
    ).json()) as NpsPrompt;
    assert.equal(teammatePromptLater.show, true);
    currentNow = savedNow;

    // 4. Admin → Health RBAC & overview
    assert.equal((await call("GET", "/api/admin/health")).status, 401);
    assert.equal(
      (await call("GET", "/api/admin/health", founder.cookie)).status,
      403,
    );
    assert.equal(
      (await call("POST", "/api/admin/health/refresh", founder.cookie)).status,
      403,
    );

    // Read-only viewer can GET (with masked PII) but cannot POST refresh
    const viewerRefresh = await call(
      "POST",
      "/api/admin/health/refresh",
      viewer.cookie,
      {},
    );
    assert.equal(viewerRefresh.status, 403);

    // Admin triggers refresh
    const refreshRes = await call(
      "POST",
      "/api/admin/health/refresh",
      admin.cookie,
      {},
    );
    assert.equal(refreshRes.status, 200, await refreshRes.clone().text());
    const refreshBody = (await refreshRes.json()) as AdminHealthRefreshResponse;
    assert.ok(refreshBody.refreshed >= 2);

    const overviewRes = await call("GET", "/api/admin/health", admin.cookie);
    assert.equal(overviewRes.status, 200);
    const overview = (await overviewRes.json()) as AdminHealthOverview;

    const healthyRow = overview.workspaces.find(
      (w) => w.organizationId === healthyOrgId,
    );
    const riskRow = overview.workspaces.find(
      (w) => w.organizationId === riskOrgId,
    );
    assert.ok(healthyRow, "Expected healthy org snapshot");
    assert.ok(riskRow, "Expected risk org snapshot");

    assert.equal(healthyRow.band, "healthy");
    assert.equal(healthyRow.expansionReady, true);
    assert.ok(healthyRow.score >= 85);

    assert.equal(riskRow.band, "critical");
    assert.equal(riskRow.expansionReady, false);
    assert.ok(riskRow.score < 45);

    // Sorted lowest health first
    const riskIdx = overview.workspaces.findIndex(
      (w) => w.organizationId === riskOrgId,
    );
    const healthyIdx = overview.workspaces.findIndex(
      (w) => w.organizationId === healthyOrgId,
    );
    assert.ok(riskIdx < healthyIdx, "Expected lowest health workspaces first");

    // NPS responses exclude dismissed-only rows
    assert.ok(
      overview.responses.every((r) => (r.category as string) !== "dismissed"),
    );
    assert.ok(
      overview.responses.some((r) => r.comment === "Love the workspace!"),
    );
    assert.ok(
      overview.responses.some(
        (r) => r.comment === "Billing retries were confusing",
      ),
    );

    // Viewer GET succeeds and masks PII
    const viewerOverviewRes = await call(
      "GET",
      "/api/admin/health",
      viewer.cookie,
    );
    assert.equal(viewerOverviewRes.status, 200);
    const viewerOverview =
      (await viewerOverviewRes.json()) as AdminHealthOverview;
    const viewerResp = viewerOverview.responses.find(
      (r) => r.userId === founder.id,
    );
    assert.ok(viewerResp);
    assert.notEqual(viewerResp.userEmail, founder.email);
    assert.notEqual(viewerResp.comment, "Love the workspace!");
  } finally {
    await cleanup();
    await pool.end();
  }
});
