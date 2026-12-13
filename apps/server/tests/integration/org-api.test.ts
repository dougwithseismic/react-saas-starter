import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { createServer, type IncomingHttpHeaders } from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";
import {
  type OrgApiKeyCreated,
  type OrgApiKeyList,
  type OrgWebhookDelivery,
  type OrgWebhookDeliveryList,
  type OrgWebhookEndpointCreated,
  type OrgWebhookEndpointList,
  type OrgWebhookSecret,
  upgradeRequiredCode,
} from "@repo/contracts";
import { and, createDatabase, eq, inArray, schema } from "@repo/db";
import { z } from "zod";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { createBilling } from "../../src/modules/billing/service.js";
import { hello } from "../../src/modules/hooks/examples.js";
import {
  type AppRoutes,
  appRoute,
  defineApp,
  json,
  requireEntitlement,
} from "../../src/modules/hooks/index.js";
import { createAppEvents } from "../../src/modules/hooks/service.js";
import { createOrgApiKeys } from "../../src/modules/org-api/keys.js";
import { createOrgWebhooks } from "../../src/modules/org-api/webhooks.js";

const dbUrl = process.env.TEST_DATABASE_URL;

type ReceivedWebhook = {
  path: string;
  headers: IncomingHttpHeaders;
  body: string;
};

function verifySignature(
  secret: string,
  header: string | string[] | undefined,
  body: string,
): boolean {
  if (typeof header !== "string") return false;
  const parts = Object.fromEntries(
    header.split(",").map((part) => part.split("=", 2)),
  );
  if (!parts.t || !parts.v1) return false;
  const expected = createHmac("sha256", secret)
    .update(`${parts.t}.${body}`)
    .digest("hex");
  return parts.v1 === expected;
}

const writeNoteRoute: AppRoutes = (routes) =>
  routes.openapi(
    appRoute({
      method: "post",
      path: "/notes",
      middleware: [requireEntitlement("apiAccess")] as const,
      request: {
        body: {
          required: true,
          content: json(z.object({ title: z.string().min(1) })),
        },
      },
      responses: {
        200: {
          description: "Echo note with org id",
          content: json(
            z.object({
              title: z.string(),
              organizationId: z.string(),
              keyId: z.string().nullable(),
            }),
          ),
        },
      },
    }),
    (c) =>
      c.json(
        {
          title: c.req.valid("json").title,
          organizationId: c.var.organizationId,
          keyId: c.var.apiKey?.id ?? null,
        },
        200,
      ),
  );

function cookieOf(response: Response): string {
  const cookies = response.headers.getSetCookie();
  return cookies.map((entry) => entry.split(";")[0]).join("; ");
}

test("PRD 164: org-scoped API keys, /api/app/* Bearer auth & metering, and self-serve org webhooks", {
  skip: !dbUrl && "Set TEST_DATABASE_URL to run Postgres integration tests",
}, async () => {
  if (!dbUrl) return;
  const { db, pool } = createDatabase(dbUrl);
  const suffix = randomUUID().slice(0, 8);
  let clock = new Date("2026-12-12T10:00:00.000Z");
  const now = () => new Date(clock.getTime());

  const env = readEnvironment({
    DATABASE_URL: dbUrl,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    STRIPE_SECRET_KEY: "sk_test_org_api",
    STRIPE_WEBHOOK_SECRET: "whsec_org_api_test",
    STRIPE_PRICE_PRO: "price_pro_test",
    STRIPE_PRICE_TEAM: "price_team_test",
  });

  // Local webhook receiver server (never calls external URLs).
  const received: ReceivedWebhook[] = [];
  let responderStatus = 200;
  let responderBody = "ok";
  const receiver = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      received.push({
        path: req.url ?? "/",
        headers: req.headers,
        body: Buffer.concat(chunks).toString("utf8"),
      });
      res.statusCode = responderStatus;
      res.setHeader("content-type", "text/plain");
      res.end(responderBody);
    });
  });
  await new Promise<void>((resolve) =>
    receiver.listen(0, "127.0.0.1", resolve),
  );
  const receiverPort = (receiver.address() as AddressInfo).port;
  const receiverUrl = `http://127.0.0.1:${receiverPort}/hook`;

  const billing = createBilling(db, env);
  const orgWebhooks = createOrgWebhooks(db, {
    allowLocal: true,
    retryDelaysMs: [1_000, 2_000],
    now,
  });
  const orgApiKeys = createOrgApiKeys(db, {
    production: false,
    now,
    onEvent: (organizationId, event, data) => {
      void orgWebhooks.dispatch(organizationId, event, data);
    },
  });
  const appEvents = createAppEvents(db, {
    app: defineApp({ routes: [hello, writeNoteRoute] }),
  });
  const auth = createAuth(db, env, undefined, undefined, [], {
    seats: billing.seats,
    appEvents,
    orgWebhooks,
  });
  const app = createApp(db, auth, env, {
    billing,
    appEvents,
    orgWebhooks,
    orgApiKeys,
  });

  // Second app with allowLocal: false specifically to prove SSRF guard blocks loopback & private IPs.
  const strictWebhooks = createOrgWebhooks(db, { allowLocal: false, now });
  const strictApp = createApp(db, auth, env, {
    billing,
    appEvents,
    orgWebhooks: strictWebhooks,
    orgApiKeys,
  });

  const userIds: string[] = [];
  const orgIds: string[] = [];

  const signUp = async (label: string) => {
    const email = `${label}-${suffix}@example.com`;
    const res = await app.request("/api/auth/sign-up/email", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
      },
      body: JSON.stringify({
        name: label,
        email,
        password: "a-very-strong-password-1234",
      }),
    });
    assert.equal(res.status, 200, `sign-up ${label}`);
    const data = (await res.json()) as { user: { id: string } };
    userIds.push(data.user.id);
    return { id: data.user.id, email, cookie: cookieOf(res) };
  };

  const call = (
    targetApp: typeof app,
    method: string,
    path: string,
    cookie?: string,
    body?: unknown,
    extraHeaders?: Record<string, string>,
  ) =>
    targetApp.request(path, {
      method,
      headers: {
        origin: env.APP_ORIGIN,
        ...(cookie ? { cookie } : {}),
        ...(body !== undefined ? { "content-type": "application/json" } : {}),
        ...extraHeaders,
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });

  try {
    const owner = await signUp("owner");
    const member = await signUp("member");
    const stranger = await signUp("stranger");

    // Create organisation (starts on Free plan).
    const createdOrgRes = await call(
      app,
      "POST",
      "/api/auth/organization/create",
      owner.cookie,
      { name: "Acme Corp", slug: `acme-${suffix}` },
    );
    assert.equal(createdOrgRes.status, 200);
    const org = (await createdOrgRes.json()) as { id: string };
    orgIds.push(org.id);

    // Add a plain member directly so we can test 403 for non-managers.
    await db.insert(schema.member).values({
      id: `mem_${randomUUID()}`,
      organizationId: org.id,
      userId: member.id,
      role: "member",
    });

    // 1. Auth checks: 401 signed out, 403 stranger & plain member.
    assert.equal(
      (await call(app, "GET", `/api/organizations/${org.id}/api-keys`)).status,
      401,
    );
    assert.equal(
      (
        await call(
          app,
          "GET",
          `/api/organizations/${org.id}/api-keys`,
          stranger.cookie,
        )
      ).status,
      403,
    );
    assert.equal(
      (
        await call(
          app,
          "GET",
          `/api/organizations/${org.id}/api-keys`,
          member.cookie,
        )
      ).status,
      403,
    );
    assert.equal(
      (
        await call(
          app,
          "GET",
          `/api/organizations/${org.id}/webhooks`,
          member.cookie,
        )
      ).status,
      403,
    );

    // 2. Entitlement gating on Free plan: GET returns entitled=false, POST returns 403 UPGRADE_REQUIRED.
    const freeListRes = await call(
      app,
      "GET",
      `/api/organizations/${org.id}/api-keys`,
      owner.cookie,
    );
    assert.equal(freeListRes.status, 200);
    const freeList = (await freeListRes.json()) as OrgApiKeyList;
    assert.equal(freeList.entitled, false);
    assert.deepEqual(freeList.keys, []);

    const freeCreateKeyRes = await call(
      app,
      "POST",
      `/api/organizations/${org.id}/api-keys`,
      owner.cookie,
      { name: "Blocked key", scopes: ["read"] },
    );
    assert.equal(freeCreateKeyRes.status, 403);
    assert.equal(
      ((await freeCreateKeyRes.json()) as { error: { code: string } }).error
        .code,
      upgradeRequiredCode,
    );

    const freeCreateWhRes = await call(
      app,
      "POST",
      `/api/organizations/${org.id}/webhooks`,
      owner.cookie,
      { url: receiverUrl, events: ["member.joined"] },
    );
    assert.equal(freeCreateWhRes.status, 403);
    assert.equal(
      ((await freeCreateWhRes.json()) as { error: { code: string } }).error
        .code,
      upgradeRequiredCode,
    );

    // Upgrade org to Pro plan (includes `apiAccess` + 10,000 `apiCalls`).
    await db.insert(schema.subscriptions).values({
      id: `sub_${suffix}`,
      organizationId: org.id,
      stripeCustomerId: `cus_${suffix}`,
      plan: "pro",
      status: "active",
      stripeEventAt: now(),
    });

    // 3. Create read-only & read+write API keys; verify plaintext returned once and never in list.
    const readKeyRes = await call(
      app,
      "POST",
      `/api/organizations/${org.id}/api-keys`,
      owner.cookie,
      { name: "Read Only", scopes: ["read"], expiresInDays: 30 },
    );
    assert.equal(readKeyRes.status, 201);
    const readKey = (await readKeyRes.json()) as OrgApiKeyCreated;
    assert.match(readKey.token, /^org_test_[0-9a-f]{64}$/);
    assert.equal(readKey.prefix, readKey.token.slice(0, 12));
    assert.equal(readKey.status, "active");

    const writeKeyRes = await call(
      app,
      "POST",
      `/api/organizations/${org.id}/api-keys`,
      owner.cookie,
      { name: "Backend RW", scopes: ["read", "write"] },
    );
    assert.equal(writeKeyRes.status, 201);
    const writeKey = (await writeKeyRes.json()) as OrgApiKeyCreated;

    const listKeysRes = await call(
      app,
      "GET",
      `/api/organizations/${org.id}/api-keys`,
      owner.cookie,
    );
    assert.equal(listKeysRes.status, 200);
    const listKeys = (await listKeysRes.json()) as OrgApiKeyList;
    assert.equal(listKeys.entitled, true);
    assert.equal(listKeys.keys.length, 2);
    for (const item of listKeys.keys) {
      assert.equal("token" in item, false);
      assert.equal("keyHash" in item, false);
    }

    // 4. Authenticate on /api/app/* with Bearer org_test_... token, verify metering & scopes.
    const helloRes = await call(
      app,
      "GET",
      "/api/app/hello?name=Ada",
      undefined,
      undefined,
      { Authorization: `Bearer ${readKey.token}` },
    );
    assert.equal(helloRes.status, 200);
    assert.deepEqual(await helloRes.json(), { message: "Hello Ada" });

    // Default greeting uses key name when `?name` omitted.
    const helloDefaultRes = await call(
      app,
      "GET",
      "/api/app/hello",
      undefined,
      undefined,
      { Authorization: `Bearer ${readKey.token}` },
    );
    assert.equal(helloDefaultRes.status, 200);
    assert.deepEqual(await helloDefaultRes.json(), {
      message: "Hello Read Only",
    });

    // Verify apiCalls metered exactly once per call (2 calls = 2 usage_events, NOT double-counted!).
    const usageRows = await db
      .select()
      .from(schema.usageEvents)
      .where(
        and(
          eq(schema.usageEvents.organizationId, org.id),
          eq(schema.usageEvents.meter, "apiCalls"),
        ),
      );
    assert.equal(usageRows.length, 2);

    // Wait briefly for async lastUsedAt update to settle.
    await new Promise((r) => setTimeout(r, 50));
    const [refreshedReadKey] = await db
      .select()
      .from(schema.orgApiKeys)
      .where(eq(schema.orgApiKeys.id, readKey.id));
    assert.ok(refreshedReadKey?.lastUsedAt, "lastUsedAt should be updated");

    // Scope check: read-only key cannot POST to /api/app/notes; write key succeeds.
    const scopeDenied = await call(
      app,
      "POST",
      "/api/app/notes",
      undefined,
      { title: "Blocked" },
      { Authorization: `Bearer ${readKey.token}` },
    );
    assert.equal(scopeDenied.status, 403);
    assert.equal(
      ((await scopeDenied.json()) as { error: { code: string } }).error.code,
      "INSUFFICIENT_SCOPE",
    );

    const writeOk = await call(
      app,
      "POST",
      "/api/app/notes",
      undefined,
      { title: "Allowed" },
      { Authorization: `Bearer ${writeKey.token}` },
    );
    assert.equal(writeOk.status, 200);
    assert.deepEqual(await writeOk.json(), {
      title: "Allowed",
      organizationId: org.id,
      keyId: writeKey.id,
    });

    // Invalid key rejected with 401.
    const invalidKeyRes = await call(
      app,
      "GET",
      "/api/app/hello",
      undefined,
      undefined,
      { Authorization: `Bearer org_test_${"0".repeat(64)}` },
    );
    assert.equal(invalidKeyRes.status, 401);

    // Revoke writeKey and confirm immediate 401.
    const revokeRes = await call(
      app,
      "DELETE",
      `/api/organizations/${org.id}/api-keys/${writeKey.id}`,
      owner.cookie,
    );
    assert.equal(revokeRes.status, 200);
    assert.equal(
      (
        await call(
          app,
          "POST",
          "/api/app/notes",
          undefined,
          { title: "After revoke" },
          { Authorization: `Bearer ${writeKey.token}` },
        )
      ).status,
      401,
    );

    // Advance clock past readKey's 30-day expiry and verify 401.
    clock = new Date("2027-02-01T00:00:00.000Z");
    assert.equal(
      (
        await call(app, "GET", "/api/app/hello", undefined, undefined, {
          Authorization: `Bearer ${readKey.token}`,
        })
      ).status,
      401,
    );
    clock = new Date("2026-12-12T10:00:00.000Z");

    // 5. Self-serve org webhooks: SSRF guard blocks private & loopback addresses when allowLocal is off.
    for (const badUrl of [
      "https://10.0.0.1/hook",
      "https://169.254.169.254/latest/meta-data",
      "https://127.0.0.1/hook",
      receiverUrl,
    ]) {
      const refused = await call(
        strictApp,
        "POST",
        `/api/organizations/${org.id}/webhooks`,
        owner.cookie,
        { url: badUrl, events: ["member.joined"] },
      );
      assert.equal(refused.status, 400, `SSRF should refuse ${badUrl}`);
    }

    // Create webhook endpoint with local test receiver.
    const createEpRes = await call(
      app,
      "POST",
      `/api/organizations/${org.id}/webhooks`,
      owner.cookie,
      {
        url: receiverUrl,
        description: "Primary receiver",
        events: ["api_key.created", "member.joined"],
      },
    );
    assert.equal(createEpRes.status, 201);
    const endpoint = (await createEpRes.json()) as OrgWebhookEndpointCreated;
    assert.match(endpoint.secret, /^whsec_org_[0-9a-f]{48}$/);
    assert.ok(endpoint.secretHint.startsWith("whsec_org_…"));

    // List endpoints omits secret.
    const listEpRes = await call(
      app,
      "GET",
      `/api/organizations/${org.id}/webhooks`,
      owner.cookie,
    );
    assert.equal(listEpRes.status, 200);
    const listEp = (await listEpRes.json()) as OrgWebhookEndpointList;
    assert.equal(listEp.entitled, true);
    assert.equal(listEp.endpoints.length, 1);
    const firstEp = listEp.endpoints[0];
    assert.ok(firstEp);
    assert.equal("secret" in firstEp, false);

    // Test ping: delivers signed test.ping with valid HMAC-SHA256 header.
    const pingRes = await call(
      app,
      "POST",
      `/api/organizations/${org.id}/webhooks/${endpoint.id}/test`,
      owner.cookie,
    );
    assert.equal(pingRes.status, 200);
    const pingDelivery = (await pingRes.json()) as OrgWebhookDelivery;
    assert.equal(pingDelivery.status, "delivered");
    assert.equal(pingDelivery.responseStatus, 200);
    assert.equal(pingDelivery.event, "test.ping");

    const lastPing = received.at(-1);
    assert.ok(lastPing);
    assert.equal(lastPing.headers["x-webhook-event"], "test.ping");
    assert.equal(lastPing.headers["x-webhook-id"], pingDelivery.eventId);
    assert.equal(
      verifySignature(
        endpoint.secret,
        lastPing.headers["x-webhook-signature"],
        lastPing.body,
      ),
      true,
      "test ping HMAC-SHA256 signature must verify",
    );

    // Rotate secret and verify new deliveries sign with rotated secret.
    const rotateRes = await call(
      app,
      "POST",
      `/api/organizations/${org.id}/webhooks/${endpoint.id}/rotate-secret`,
      owner.cookie,
    );
    assert.equal(rotateRes.status, 200);
    const rotated = (await rotateRes.json()) as OrgWebhookSecret;
    assert.notEqual(rotated.secret, endpoint.secret);

    // Dispatch event while receiver fails (500), then retry via kick() and manual retry.
    responderStatus = 500;
    responderBody = "boom";
    const dispatched = await orgWebhooks.dispatch(org.id, "member.joined", {
      userId: member.id,
    });
    assert.equal(dispatched.length, 1);
    const firstDispatched = dispatched[0];
    assert.ok(firstDispatched);
    assert.equal(firstDispatched.status, "pending");
    assert.equal(firstDispatched.attempts, 1);
    assert.equal(firstDispatched.responseStatus, 500);
    assert.ok(firstDispatched.nextAttemptAt);

    // Signature on dispatched payload uses the rotated secret.
    const failedReq = received.at(-1);
    assert.ok(failedReq);
    assert.equal(
      verifySignature(
        rotated.secret,
        failedReq.headers["x-webhook-signature"],
        failedReq.body,
      ),
      true,
    );
    assert.equal(
      verifySignature(
        endpoint.secret,
        failedReq.headers["x-webhook-signature"],
        failedReq.body,
      ),
      false,
    );

    // Advance clock past retry backoff (1s) and recover receiver -> kick() delivers it!
    responderStatus = 200;
    responderBody = "recovered";
    clock = new Date(clock.getTime() + 5_000);
    const processed = await orgWebhooks.kick();
    assert.equal(processed, 1);

    const deliveriesRes = await call(
      app,
      "GET",
      `/api/organizations/${org.id}/webhooks/${endpoint.id}/deliveries`,
      owner.cookie,
    );
    assert.equal(deliveriesRes.status, 200);
    const deliveriesList =
      (await deliveriesRes.json()) as OrgWebhookDeliveryList;
    const recovered = deliveriesList.deliveries.find(
      (d) => d.id === firstDispatched.id,
    );
    assert.equal(recovered?.status, "delivered");
    assert.equal(recovered?.attempts, 2);
    assert.equal(recovered?.responseStatus, 200);

    // Manual retry endpoint works and increments attempts.
    const manualRetryRes = await call(
      app,
      "POST",
      `/api/organizations/${org.id}/webhooks/${endpoint.id}/deliveries/${firstDispatched.id}/retry`,
      owner.cookie,
    );
    assert.equal(manualRetryRes.status, 200);
    const retried = (await manualRetryRes.json()) as OrgWebhookDelivery;
    assert.equal(retried.status, "delivered");
    assert.equal(retried.attempts, 3);

    // Update endpoint & delete endpoint.
    const patchRes = await call(
      app,
      "PATCH",
      `/api/organizations/${org.id}/webhooks/${endpoint.id}`,
      owner.cookie,
      { enabled: false, description: "Paused receiver" },
    );
    assert.equal(patchRes.status, 200);
    assert.equal(
      ((await patchRes.json()) as { enabled: boolean }).enabled,
      false,
    );

    const delRes = await call(
      app,
      "DELETE",
      `/api/organizations/${org.id}/webhooks/${endpoint.id}`,
      owner.cookie,
    );
    assert.equal(delRes.status, 200);
  } finally {
    await new Promise<void>((resolve) => receiver.close(() => resolve()));
    if (orgIds.length)
      await db
        .delete(schema.organization)
        .where(inArray(schema.organization.id, orgIds));
    if (userIds.length)
      await db.delete(schema.user).where(inArray(schema.user.id, userIds));
    await pool.end();
  }
});
