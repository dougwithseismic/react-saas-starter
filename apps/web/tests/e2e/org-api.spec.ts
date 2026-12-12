import { expect, type Page, test } from "@playwright/test";
import type {
  OrgApiKey,
  OrgWebhookDelivery,
  OrgWebhookEndpoint,
} from "@repo/contracts";
import { organisationTab, stubShell } from "./shell";

// PRD 164: Organisation-scoped customer API keys & self-serve org webhooks.
// The API is stubbed here to prove the UI workflows; server-side auth,
// Bearer `/api/app/*` metering, SSRF guard, signing and retries are proven
// against Postgres in `apps/server/tests/integration/org-api.test.ts`.
const organization = { id: "org_e2e", name: "Acme" };

const runtimeErrors = new WeakMap<Page, string[]>();
test.afterEach(async ({ page }) => {
  expect(runtimeErrors.get(page) ?? []).toEqual([]);
});
test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  runtimeErrors.set(page, errors);
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (
      message.type() === "error" &&
      !message.text().startsWith("Failed to load resource:")
    )
      errors.push(message.text());
  });
});

async function signedInAsOwner(page: Page) {
  const now = new Date().toISOString();
  await stubShell(page, [organization]);
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({
      json: {
        session: {
          id: "session_e2e",
          userId: "user_e2e",
          activeOrganizationId: organization.id,
          expiresAt: "2027-01-01T00:00:00.000Z",
          createdAt: now,
          updatedAt: now,
        },
        user: {
          id: "user_e2e",
          name: "Owner",
          email: "owner@acme.com",
          emailVerified: true,
          onboardedAt: "2026-01-01T00:00:00.000Z",
          createdAt: now,
          updatedAt: now,
        },
      },
    }),
  );
  await page.route("**/api/auth/list-sessions*", (route) =>
    route.fulfill({ json: [] }),
  );
  await page.route("**/api/auth/organization/get-full-organization*", (route) =>
    route.fulfill({
      json: {
        ...organization,
        slug: "acme",
        logo: null,
        metadata: null,
        createdAt: "2026-01-01T00:00:00.000Z",
        members: [
          {
            id: "member_owner",
            organizationId: organization.id,
            userId: "user_e2e",
            role: "owner",
            createdAt: "2026-01-01T00:00:00.000Z",
            user: {
              id: "user_e2e",
              name: "Owner",
              email: "owner@acme.com",
              emailVerified: true,
              image: null,
              createdAt: now,
              updatedAt: now,
            },
          },
        ],
        invitations: [],
      },
    }),
  );
}

test("without apiAccess on the plan, the API & Webhooks tab shows the upgrade nudge", async ({
  page,
}) => {
  await signedInAsOwner(page);
  await page.route(
    `**/api/organizations/${organization.id}/api-keys`,
    (route) => route.fulfill({ json: { keys: [], entitled: false } }),
  );
  await page.route(
    `**/api/organizations/${organization.id}/webhooks`,
    (route) => route.fulfill({ json: { endpoints: [], entitled: false } }),
  );

  await page.goto("/organisation/api");
  await expect(organisationTab(page, "API & Webhooks")).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(
    page.getByRole("heading", {
      name: "API access comes with the Pro and Team plans",
    }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Upgrade in billing" }).click();
  await expect(page).toHaveURL(/\/organisation\/billing$/);
});

test("an entitled owner creates and revokes API keys, manages webhooks, sends a test ping, rotates secrets and retries deliveries", async ({
  page,
}) => {
  await signedInAsOwner(page);
  const now = "2026-12-12T10:00:00.000Z";
  let keys: OrgApiKey[] = [];
  let endpoints: OrgWebhookEndpoint[] = [];
  let deliveries: OrgWebhookDelivery[] = [
    {
      id: "odlv_failed_1",
      endpointId: "owh_1",
      organizationId: organization.id,
      event: "member.joined",
      eventId: "oevt_initial_1",
      payload: { id: "oevt_initial_1", type: "member.joined", data: {} },
      status: "failed",
      attempts: 1,
      responseStatus: 500,
      responseBody: "error",
      error: "The endpoint answered 500",
      nextAttemptAt: null,
      deliveredAt: null,
      createdAt: now,
    },
  ];

  await page.route(
    `**/api/organizations/${organization.id}/api-keys`,
    (route) => {
      if (route.request().method() === "POST") {
        const body = route.request().postDataJSON() as {
          name: string;
          scopes: OrgApiKey["scopes"];
          allowedIps?: string[];
          rateLimitPerMinute?: number;
        };
        const created: OrgApiKey = {
          id: "oak_new_1",
          organizationId: organization.id,
          name: body.name,
          prefix: "org_live_abc",
          scopes: body.scopes,
          allowedIps: body.allowedIps ?? [],
          rateLimitPerMinute: body.rateLimitPerMinute ?? 120,
          lastUsedIp: null,
          createdBy: "user_e2e",
          lastUsedAt: null,
          expiresAt: null,
          revokedAt: null,
          createdAt: now,
          status: "active",
        };
        keys = [created, ...keys];
        return route.fulfill({
          status: 201,
          json: {
            ...created,
            token: `org_live_abc${"f".repeat(61)}`,
          },
        });
      }
      return route.fulfill({ json: { keys, entitled: true } });
    },
  );

  await page.route(
    `**/api/organizations/${organization.id}/api-keys/*`,
    (route) => {
      if (route.request().method() === "DELETE") {
        keys = keys.map((k) =>
          k.id === "oak_new_1"
            ? { ...k, revokedAt: now, status: "revoked" }
            : k,
        );
        return route.fulfill({ json: { key: keys[0] } });
      }
      return route.fallback();
    },
  );

  await page.route(
    `**/api/organizations/${organization.id}/webhooks/deliveries`,
    (route) => route.fulfill({ json: { deliveries } }),
  );

  await page.route(
    `**/api/organizations/${organization.id}/webhooks`,
    (route) => {
      if (route.request().method() === "POST") {
        const body = route.request().postDataJSON() as {
          url: string;
          description: string;
          events: OrgWebhookEndpoint["events"];
        };
        const ep: OrgWebhookEndpoint = {
          id: "owh_1",
          organizationId: organization.id,
          url: body.url,
          description: body.description,
          events: body.events,
          enabled: true,
          secretHint: "whsec_org_…9999",
          createdBy: "user_e2e",
          createdAt: now,
          updatedAt: now,
        };
        endpoints = [ep, ...endpoints];
        return route.fulfill({
          status: 201,
          json: { ...ep, secret: "whsec_org_created_secret_9999" },
        });
      }
      return route.fulfill({ json: { endpoints, entitled: true } });
    },
  );

  await page.route(
    `**/api/organizations/${organization.id}/webhooks/owh_1/test`,
    (route) => {
      const ping: OrgWebhookDelivery = {
        id: "odlv_ping_1",
        endpointId: "owh_1",
        organizationId: organization.id,
        event: "test.ping",
        eventId: "oevt_ping_1",
        payload: { id: "oevt_ping_1", type: "test.ping", data: {} },
        status: "delivered",
        attempts: 1,
        responseStatus: 200,
        responseBody: "ok",
        error: null,
        nextAttemptAt: null,
        deliveredAt: now,
        createdAt: now,
      };
      deliveries = [ping, ...deliveries];
      return route.fulfill({ json: ping });
    },
  );

  await page.route(
    `**/api/organizations/${organization.id}/webhooks/owh_1/rotate-secret`,
    (route) =>
      route.fulfill({
        json: {
          secret: "whsec_org_rotated_secret_7777",
          secretHint: "whsec_org_…7777",
        },
      }),
  );

  await page.route(
    `**/api/organizations/${organization.id}/webhooks/owh_1/deliveries/odlv_failed_1/retry`,
    (route) => {
      deliveries = deliveries.map((d) =>
        d.id === "odlv_failed_1"
          ? {
              ...d,
              status: "delivered",
              attempts: 2,
              responseStatus: 200,
              error: null,
              deliveredAt: now,
            }
          : d,
      );
      return route.fulfill({
        json: deliveries.find((d) => d.id === "odlv_failed_1"),
      });
    },
  );

  await page.goto("/organisation/api");

  // 1. Create an API key and verify one-time copy dialog.
  await page.getByRole("button", { name: "Create API key" }).first().click();
  await page.getByLabel("Key name").fill("Production sync");
  await page.getByLabel("Write", { exact: true }).check();
  await page.getByRole("button", { name: "Create key" }).click();

  await expect(
    page.getByRole("heading", { name: "Copy your API key now" }),
  ).toBeVisible();
  await expect(
    page.getByText(`org_live_abc${"f".repeat(61)}`, { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "I've copied it" }).click();

  // Key appears in the DataTable and can be revoked.
  await expect(page.getByText("Production sync")).toBeVisible();
  await page.getByRole("button", { name: "Revoke" }).click();
  await page.getByRole("button", { name: "Revoke key" }).click();
  await expect(page.getByText("Revoked", { exact: true })).toBeVisible();

  // 2. Add a webhook endpoint, copy signing secret, send test ping, rotate secret & retry failed delivery.
  await page.getByRole("button", { name: "Add endpoint" }).first().click();
  await page
    .getByLabel("Endpoint URL")
    .fill("https://hooks.acme.example/events");
  await page.getByLabel("Description").fill("CRM sync");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Add endpoint" })
    .click();

  await expect(
    page.getByRole("heading", { name: "Copy signing secret now" }),
  ).toBeVisible();
  await expect(page.getByText("whsec_org_created_secret_9999")).toBeVisible();
  await page.getByRole("button", { name: "I've copied it" }).click();

  await expect(page.getByText("CRM sync").first()).toBeVisible();

  // Send test ping.
  await page.getByRole("button", { name: "Send test ping" }).click();
  await expect(page.getByText("test.ping")).toBeVisible();

  // Rotate secret.
  await page.getByRole("button", { name: "Rotate secret" }).click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Rotate secret" })
    .click();
  await expect(page.getByText("whsec_org_rotated_secret_7777")).toBeVisible();
  await page.getByRole("button", { name: "I've copied it" }).click();

  // Retry failed delivery in deliveries DataTable.
  const failedRow = page.getByRole("row").filter({ hasText: "oevt_initial_1" });
  await expect(failedRow).toContainText("Failed");
  await failedRow.getByRole("button", { name: "Retry" }).click();
  await expect(failedRow).toContainText("Delivered");

  // 3. Verify self-serve Customer MCP Agent Access card, tabs, and searchable tool DataTable (PRD 174).
  await expect(
    page.getByRole("heading", { name: "MCP Agent Access" }),
  ).toBeVisible();
  await expect(page.getByText(/\/api\/v1\/mcp/).first()).toBeVisible();

  // Claude Code snippet shown by default; Cursor and HTTP JSON-RPC tabs switch cleanly.
  await expect(
    page.getByText(/claude mcp add --transport http workspace/),
  ).toBeVisible();
  await page.getByRole("tab", { name: "Cursor" }).click();
  await expect(page.getByText(/"mcpServers"/)).toBeVisible();
  await page.getByRole("tab", { name: "HTTP JSON-RPC" }).click();
  await expect(page.getByText(/"method":"tools\/list"/)).toBeVisible();

  // Searchable Customer MCP tools DataTable filters all 18 tools.
  const mcpSearch = page.getByLabel("Search Customer MCP tools");
  await mcpSearch.fill("spend_credits");
  await expect(page.getByText("spend_credits")).toBeVisible();
  await expect(page.getByText("credits:write")).toBeVisible();
});
