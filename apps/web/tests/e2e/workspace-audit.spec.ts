import { expect, type Page, test } from "@playwright/test";
import type { WorkspaceAuditList } from "@repo/contracts";
import { stubShell } from "./shell";

// The API is stubbed: these runs prove the screen. Recording, the role and
// plan checks and the CSV are tested against Postgres in apps/server
// (tests/integration/workspace-audit.test.ts).
const organization = { id: "org_e2e", name: "Acme" };
const auditUrl = (url: URL) =>
  url.pathname === `/api/organizations/${organization.id}/audit`;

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
}

const entry = {
  actorId: "user_e2e",
  actorEmail: "owner@acme.com",
  targetType: "member",
  targetId: "member_carol",
  targetLabel: "carol@acme.com",
  ipAddress: "203.0.113.68",
  userAgent: "Firefox",
};
const list: WorkspaceAuditList = {
  entries: [
    {
      ...entry,
      id: "audit_2",
      createdAt: "2026-11-29T10:30:00.000Z",
      action: "organization.member_role_changed",
      details: { from: "member", to: "admin" },
    },
    {
      ...entry,
      id: "audit_1",
      createdAt: "2026-11-28T09:00:00.000Z",
      actorId: "stripe",
      actorEmail: "Stripe",
      action: "organization.plan_changed",
      targetType: "organization",
      targetId: organization.id,
      targetLabel: "Acme",
      details: { from: "free", to: "team", seats: 4 },
      ipAddress: null,
      userAgent: null,
    },
  ],
  total: 2,
  page: 1,
  pageSize: 50,
  actors: [
    { id: "user_e2e", email: "owner@acme.com" },
    { id: "stripe", email: "Stripe" },
  ],
};

test("a Team owner reads the audit log, filters it and exports it", async ({
  page,
}) => {
  await signedInAsOwner(page);
  const asked: URLSearchParams[] = [];
  await page.route(auditUrl, (route) => {
    const query = new URL(route.request().url()).searchParams;
    asked.push(query);
    const action = query.get("action");
    return route.fulfill({
      json: action
        ? {
            ...list,
            entries: list.entries.filter((item) => item.action === action),
            total: 1,
          }
        : list,
    });
  });
  await page.goto(`/organisations/${organization.id}/audit`);
  await expect(
    page.getByRole("heading", { name: "Audit log", level: 1 }),
  ).toBeVisible();
  const table = page.getByRole("table", { name: "Audit log" });
  await expect(table.getByRole("row")).toHaveCount(3);
  const roleRow = table.getByRole("row").nth(1);
  await expect(roleRow).toContainText("owner@acme.com");
  await expect(roleRow).toContainText("Changed a member's role");
  await expect(roleRow).toContainText("member → admin");
  await expect(roleRow).toContainText("carol@acme.com");
  await expect(roleRow).toContainText("203.0.113.68");
  await expect(table.getByRole("row").nth(2)).toContainText("Stripe");
  // Nothing spills sideways on a phone.
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);

  // Filters live in the address and reach the API and the export.
  await page.getByLabel("Action").selectOption({ label: "Changed the plan" });
  await expect(page).toHaveURL(/action=organization\.plan_changed/);
  await expect(table.getByRole("row")).toHaveCount(2);
  await expect
    .poll(() => asked.at(-1)?.get("action"))
    .toBe("organization.plan_changed");
  await expect(page.getByRole("link", { name: "Export CSV" })).toHaveAttribute(
    "href",
    `/api/organizations/${organization.id}/audit.csv?action=organization.plan_changed`,
  );
  await page.getByLabel("Person").selectOption({ label: "Stripe" });
  await expect(page).toHaveURL(/actor=stripe/);
  await expect.poll(() => asked.at(-1)?.get("actor")).toBe("stripe");

  // A reload keeps them.
  await page.reload();
  await expect(page.getByLabel("Action")).toHaveValue(
    "organization.plan_changed",
  );
  await expect(page.getByLabel("Person")).toHaveValue("stripe");
});

test("without the audit log on its plan, the page shows what it records and the way to upgrade", async ({
  page,
}) => {
  await signedInAsOwner(page);
  await page.route(auditUrl, (route) =>
    route.fulfill({
      status: 403,
      json: {
        error: {
          code: "UPGRADE_REQUIRED",
          message: "The audit log isn't part of this organisation's plan",
          requestId: "e2e",
        },
      },
    }),
  );
  await page.goto(`/organisations/${organization.id}/audit`);
  await expect(
    page.getByRole("heading", {
      name: "The audit log comes with the Team plan",
    }),
  ).toBeVisible();
  await expect(page.getByText("Changed a member's role")).toBeVisible();
  await expect(page.getByRole("table")).toHaveCount(0);
  await page.getByRole("link", { name: "Upgrade in billing" }).click();
  await expect(page).toHaveURL(
    new RegExp(`/organisations/${organization.id}/billing`),
  );
});

test("a member is told only owners and admins read the audit log", async ({
  page,
}) => {
  await signedInAsOwner(page);
  await page.route(auditUrl, (route) =>
    route.fulfill({
      status: 403,
      json: {
        error: {
          code: "REQUEST_ERROR",
          message:
            "Only the organisation's owners and admins can read its audit log",
          requestId: "e2e",
        },
      },
    }),
  );
  await page.goto(`/organisations/${organization.id}/audit`);
  await expect(page.getByRole("alert")).toContainText(
    "Only the organisation's owners and admins can read its audit log",
  );
  await expect(page.getByRole("table")).toHaveCount(0);
});
