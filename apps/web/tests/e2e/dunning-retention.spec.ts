import { expect, type Page, test } from "@playwright/test";
import { stubShell } from "./shell";

const organization = { id: "org_ret_e2e", name: "Retention Co" };
const billingUrl = `**/api/organizations/${organization.id}/billing`;

const pro = {
  enabled: true,
  organization,
  canManage: true,
  plan: "pro",
  entitlements: { seats: 5, projects: 25, features: ["apiAccess"] },
  subscription: {
    plan: "pro",
    interval: "month",
    status: "active",
    cancelAtPeriodEnd: false,
    cancelAt: null,
    currentPeriodEnd: "2027-01-12T00:00:00.000Z",
    trialEnd: null,
    endedAt: null,
    cancellationReason: null,
    paymentFailedAt: null,
  },
  paymentFailed: false,
  hasBillingAccount: true,
  trialAvailable: false,
  purchasable: ["pro", "team"],
  checkoutPrices: [{ plan: "pro", interval: "month" }],
  yearly: null,
  seats: {
    pricing: "flat",
    used: 2,
    invited: 0,
    limit: 5,
    enforced: true,
    paid: null,
    gaveUp: false,
    lastChange: null,
  },
};

async function setupOrg(page: Page, summary: typeof pro) {
  const now = new Date().toISOString();
  await stubShell(page, [organization]);
  await page.route("**/api/auth/get-session", (route) =>
    route.fulfill({
      json: {
        session: {
          id: "sess_ret",
          token: "tok_ret",
          userId: "user_ret",
          activeOrganizationId: organization.id,
          createdAt: now,
          updatedAt: now,
          expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
        },
        user: {
          id: "user_ret",
          name: "Ada Owner",
          email: "ada@example.com",
          role: "admin",
          emailVerified: true,
          twoFactorEnabled: false,
          onboardedAt: now,
          createdAt: now,
          updatedAt: now,
        },
      },
    }),
  );
  await page.route("**/api/auth/organization/list", (route) =>
    route.fulfill({
      json: [
        {
          id: organization.id,
          name: organization.name,
          slug: "retention-co",
          createdAt: now,
        },
      ],
    }),
  );
  await page.route(
    "**/api/auth/organization/get-full-organization**",
    (route) =>
      route.fulfill({
        json: {
          id: organization.id,
          name: organization.name,
          slug: "retention-co",
          members: [
            {
              id: "m1",
              organizationId: organization.id,
              userId: "user_ret",
              role: "owner",
              user: {
                id: "user_ret",
                name: "Ada Owner",
                email: "ada@example.com",
              },
            },
          ],
          invitations: [],
        },
      }),
  );
  await page.route(billingUrl, (route) => route.fulfill({ json: summary }));
  await page.route(`${billingUrl}/invoices`, (route) =>
    route.fulfill({ json: { invoices: [] } }),
  );
  await page.route("**/api/billing/plans", (route) =>
    route.fulfill({ json: { sold: ["pro", "team"], yearly: [] } }),
  );
  await page.route(`**/api/organizations/${organization.id}/license`, (route) =>
    route.fulfill({ json: { license: null } }),
  );
}

test("cancel-save dialog collects exit reason and pauses subscription for 1 month", async ({
  page,
}) => {
  await setupOrg(page, pro);
  const posted: unknown[] = [];
  await page.route(`${billingUrl}/retention`, async (route) => {
    posted.push(route.request().postDataJSON());
    await route.fulfill({
      json: {
        outcome: "paused",
        resumesAt: "2027-01-11T00:00:00.000Z",
        portalUrl: null,
      },
    });
  });

  await page.goto("/organisation/billing");
  await page.getByRole("button", { name: "Cancel or pause" }).click();
  await expect(page.getByText("Before you cancel Pro")).toBeVisible();
  await page.getByLabel("Taking a temporary break").check();
  await page.getByRole("button", { name: "Continue" }).click();

  await expect(
    page.getByText("Pause billing for 1 month instead?"),
  ).toBeVisible();
  await page.getByRole("button", { name: "Pause for 1 month" }).click();

  await expect
    .poll(() => posted)
    .toEqual([{ reason: "temporary_pause", action: "pause" }]);
});

test("Admin → Subscriptions → Retention & dunning shows KPIs, exit surveys and dunning table", async ({
  page,
}) => {
  await setupOrg(page, pro);
  await page.route("**/api/admin/overview", (route) =>
    route.fulfill({
      json: {
        users: 10,
        organisations: 4,
        subscriptions: 2,
        affiliates: 0,
        pages: 5,
        experiments: 0,
        pendingProposals: 0,
        waitingComments: 0,
        supportOpen: 0,
      },
    }),
  );
  await page.route("**/api/admin/subscriptions/retention", (route) =>
    route.fulfill({
      json: {
        surveys: 4,
        saved: 3,
        paused: 2,
        kept: 1,
        cancelled: 1,
        saveRate: 75,
        savedMonthlyMinor: 4500,
        currency: "gbp",
        activeDunning: 1,
        byReason: [
          { reason: "too_expensive", count: 2, saved: 1 },
          { reason: "temporary_pause", count: 2, saved: 2 },
        ],
        recentFeedback: [
          {
            id: "cfb_1",
            organizationId: organization.id,
            organizationName: organization.name,
            plan: "pro",
            monthlyValue: 1500,
            currency: "gbp",
            reason: "temporary_pause",
            comment: "Back next quarter",
            outcome: "paused",
            createdAt: "2026-12-12T00:00:00.000Z",
          },
        ],
        recentDunning: [
          {
            id: "dun_1",
            organizationId: organization.id,
            organizationName: organization.name,
            invoiceId: "in_123",
            step: 1,
            amountDue: 1500,
            currency: "gbp",
            status: "sent",
            dueAt: "2026-12-12T00:00:00.000Z",
            sentAt: "2026-12-12T00:01:00.000Z",
            cancelledAt: null,
          },
        ],
      },
    }),
  );

  await page.goto("/admin/subscriptions?tab=retention");
  await expect(page.getByText("75%")).toBeVisible();
  await expect(page.getByText("2 paused · 1 kept")).toBeVisible();
  await expect(page.getByText("Back next quarter")).toBeVisible();
  await expect(page.getByText("Day 0 (Step 1/3)")).toBeVisible();
});
