import { expect, test } from "@playwright/test";
import { stubShell } from "./shell";

// The API is stubbed: this proves the page. The seat limit itself is tested
// in apps/server (tests/integration/seats.test.ts).
const organization = { id: "org_e2e", name: "Acme", slug: "acme" };
const now = new Date().toISOString();
const owner = {
  id: "user_e2e",
  name: "Owner",
  email: "owner@example.com",
  emailVerified: true,
  image: null,
  onboardedAt: "2026-01-01T00:00:00.000Z",
  createdAt: now,
  updatedAt: now,
};

test.beforeEach(async ({ page }) => {
  await stubShell(page, [organization]);
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({
      json: {
        session: {
          id: "session_e2e",
          userId: owner.id,
          activeOrganizationId: organization.id,
          expiresAt: "2027-01-01T00:00:00.000Z",
          createdAt: now,
          updatedAt: now,
        },
        user: owner,
      },
    }),
  );
  await page.route("**/api/auth/organization/get-full-organization*", (route) =>
    route.fulfill({
      json: {
        ...organization,
        logo: null,
        metadata: null,
        createdAt: "2026-01-01T00:00:00.000Z",
        members: [
          {
            id: "member_owner",
            organizationId: organization.id,
            userId: owner.id,
            role: "owner",
            createdAt: now,
            user: owner,
          },
        ],
        invitations: [],
      },
    }),
  );
  await page.route("**/api/auth/list-sessions*", (route) =>
    route.fulfill({ json: [] }),
  );
  await page.route(`**/api/organizations/${organization.id}/billing`, (route) =>
    route.fulfill({ status: 404, json: {} }),
  );
});

test("an invitation past the plan's seats says how to add seats", async ({
  page,
}) => {
  const message =
    "Free includes 1 seat, and every one is taken by a member or an open invitation. Upgrade to Pro in Billing to invite more people.";
  await page.route("**/api/auth/organization/invite-member", (route) =>
    route.fulfill({
      status: 403,
      json: { code: "SEAT_LIMIT_REACHED", message },
    }),
  );
  // The old address still lands on the invite form.
  await page.goto(`/organisations?organisationId=${organization.id}#invite`);
  await expect(page).toHaveURL(/\/organisation\/members#invite$/);
  await expect(page.getByLabel("Email addresses")).toBeFocused();
  await page.getByLabel("Email addresses").fill("new@example.com");
  await page.getByRole("button", { name: "Send invitation" }).click();
  const alert = page
    .getByRole("alert")
    .filter({ hasText: "1 invitation wasn't sent" });
  await expect(alert).toContainText(`new@example.com: ${message}`);
  await expect(page.getByLabel("Email addresses")).toHaveValue(
    "new@example.com",
  );
  await alert.getByRole("link", { name: "Add seats" }).click();
  await expect(page).toHaveURL(/\/organisation\/billing$/);
});
