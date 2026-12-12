import { expect, type Page, test } from "@playwright/test";
import { stubShell } from "./shell";

const organization = { id: "org_e2e_168", name: "Acme B2B" };
const billingUrl = `**/api/organizations/${organization.id}/billing`;

const billingSummary = {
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
    currentPeriodEnd: "2026-12-31T00:00:00.000Z",
    trialEnd: null,
    endedAt: null,
    cancellationReason: null,
    paymentFailedAt: null,
  },
  paymentFailed: false,
  hasBillingAccount: true,
  trialAvailable: false,
  purchasable: ["pro", "team"],
  checkoutPrices: [
    { plan: "pro", interval: "month" },
    { plan: "team", interval: "month" },
  ],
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
    ) {
      errors.push(message.text());
    }
  });
  const now = new Date().toISOString();
  await stubShell(page, [organization]);
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({
      json: {
        session: {
          id: "session_e2e_168",
          userId: "user_e2e_168",
          activeOrganizationId: organization.id,
          expiresAt: "2027-01-01T00:00:00.000Z",
          createdAt: now,
          updatedAt: now,
        },
        user: {
          id: "user_e2e_168",
          name: "Ada Owner",
          email: "ada@example.com",
          emailVerified: true,
          onboardedAt: "2026-01-01T00:00:00.000Z",
          createdAt: now,
          updatedAt: now,
        },
      },
    }),
  );
  await page.route(billingUrl, (route) =>
    route.fulfill({ json: billingSummary }),
  );
  await page.route(`${billingUrl}/invoices`, (route) =>
    route.fulfill({ json: { invoices: [] } }),
  );
});

async function setupNotificationState(page: Page) {
  const now = new Date().toISOString();
  const items = [
    {
      id: "ntf_1",
      userId: "user_e2e_168",
      organizationId: organization.id,
      category: "billing",
      title: "VAT invoice ready",
      body: "Invoice #2026-01 is ready to download.",
      href: "/organisation/billing",
      actorName: "Billing",
      metadata: null,
      readAt: null as string | null,
      createdAt: now,
    },
    {
      id: "ntf_2",
      userId: "user_e2e_168",
      organizationId: organization.id,
      category: "team",
      title: "Sam joined Acme B2B",
      body: "Sam accepted the workspace invitation.",
      href: "/organisation/members",
      actorName: "Sam",
      metadata: null,
      readAt: null as string | null,
      createdAt: now,
    },
  ];
  let preferences = [
    { category: "billing", inApp: true, email: true },
    { category: "team", inApp: true, email: true },
    { category: "security", inApp: true, email: true },
    { category: "product", inApp: true, email: true },
    { category: "system", inApp: true, email: true },
  ];
  const prefUpdates: unknown[] = [];

  await page.route("**/api/notifications**", (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const unreadCount = items.filter((item) => !item.readAt).length;

    if (url.pathname.endsWith("/unread-count")) {
      return route.fulfill({ json: { unreadCount } });
    }
    if (url.pathname.endsWith("/stream")) {
      return route.fulfill({
        status: 200,
        contentType: "text/event-stream",
        body: ": ok\n\n",
      });
    }
    if (url.pathname.endsWith("/read-all") && req.method() === "POST") {
      const readAt = new Date().toISOString();
      for (const item of items) item.readAt ??= readAt;
      return route.fulfill({ json: { unreadCount: 0 } });
    }
    const readMatch = /\/api\/notifications\/([^/]+)\/read$/.exec(url.pathname);
    if (readMatch && req.method() === "POST") {
      const target = items.find((item) => item.id === readMatch[1]);
      if (target) target.readAt = new Date().toISOString();
      return route.fulfill({
        json: {
          id: readMatch[1],
          readAt: target?.readAt ?? new Date().toISOString(),
          unreadCount: items.filter((item) => !item.readAt).length,
        },
      });
    }
    if (url.pathname.endsWith("/preferences")) {
      if (req.method() === "PUT") {
        const body = req.postDataJSON() as {
          preferences: typeof preferences;
        };
        prefUpdates.push(body);
        for (const change of body.preferences) {
          preferences = preferences.map((entry) =>
            entry.category === change.category ? change : entry,
          );
        }
      }
      return route.fulfill({ json: { preferences } });
    }
    const unreadOnly = url.searchParams.get("unreadOnly") === "true";
    const filtered = unreadOnly ? items.filter((item) => !item.readAt) : items;
    return route.fulfill({ json: { items: filtered, unreadCount } });
  });

  return { items, prefUpdates };
}

test("notification bell shows unread badge, marks read, marks all read, and opens preferences (desktop)", async ({
  page,
}) => {
  const { prefUpdates } = await setupNotificationState(page);

  await page.goto("/dashboard");
  const bell = page.getByRole("button", { name: "Notifications (2 unread)" });
  await expect(bell).toBeVisible();
  await expect(bell.getByTestId("notification-badge")).toHaveText("2");

  await bell.click();
  await expect(page.getByText("VAT invoice ready")).toBeVisible();
  await expect(page.getByText("Sam joined Acme B2B")).toBeVisible();

  // Clicking a notification marks it read and navigates to its href
  await page.getByRole("button", { name: /VAT invoice ready/ }).click();
  await expect(page).toHaveURL(/\/organisation\/billing/);
  await expect(
    page.getByRole("button", { name: "Notifications (1 unread)" }),
  ).toBeVisible();

  // Re-open bell, filter Unread, and Mark all read
  await page.getByRole("button", { name: "Notifications (1 unread)" }).click();
  await page.getByRole("button", { name: "Unread", exact: true }).click();
  await expect(page.getByText("Sam joined Acme B2B")).toBeVisible();
  await expect(page.getByText("VAT invoice ready")).toBeHidden();

  await page.getByRole("button", { name: "Mark all read" }).click();
  await expect(page.getByText("No unread notifications.")).toBeVisible();

  // Jump to Account notification preferences and toggle Billing email off
  await page.getByRole("link", { name: "Notification settings" }).click();
  await expect(page).toHaveURL(/\/account\?tab=notifications/);
  await expect(page.getByText("Notification preferences")).toBeVisible();

  const billingEmailSwitch = page.getByRole("switch", {
    name: "Billing email notifications",
  });
  await expect(billingEmailSwitch).toHaveAttribute("aria-checked", "true");
  await billingEmailSwitch.click();
  await expect(billingEmailSwitch).toHaveAttribute("aria-checked", "false");
  expect(prefUpdates).toEqual([
    { preferences: [{ category: "billing", inApp: true, email: false }] },
  ]);
});

test("notification bell works cleanly in mobile header", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setupNotificationState(page);

  await page.goto("/dashboard");
  const mobileBell = page.getByRole("button", {
    name: "Notifications (2 unread)",
  });
  await expect(mobileBell).toBeVisible();
  await mobileBell.click();
  await expect(page.getByText("VAT invoice ready")).toBeVisible();
  await page.getByRole("button", { name: "Mark all read" }).click();
  await expect(
    page.getByRole("button", { name: "Notifications" }),
  ).toBeVisible();
});

test("billing B2B Tax & VAT details panel displays status and saves organisation tax profile", async ({
  page,
}) => {
  let savedProfile = {
    legalName: null as string | null,
    taxId: null as string | null,
    taxIdType: null as string | null,
    billingCountry: null as string | null,
    billingAddress: null as string | null,
    automaticTaxEnabled: true,
    taxIdCollectionEnabled: true,
    updatedAt: null as string | null,
  };
  const putBodies: unknown[] = [];

  await page.route(`${billingUrl}/tax-profile`, (route) => {
    if (route.request().method() === "PUT") {
      const body = route.request().postDataJSON() as Record<
        string,
        string | null
      >;
      putBodies.push(body);
      savedProfile = {
        ...savedProfile,
        legalName: body.legalName ?? null,
        taxId: body.taxId ?? null,
        taxIdType: body.taxIdType ?? null,
        billingCountry: body.billingCountry ?? null,
        billingAddress: body.billingAddress ?? null,
        updatedAt: new Date().toISOString(),
      };
    }
    return route.fulfill({ json: savedProfile });
  });

  await page.goto("/organisation/billing");
  await expect(
    page.getByRole("heading", { name: "Tax & VAT details" }),
  ).toBeVisible();
  await expect(page.getByText("Stripe automatic tax: Active")).toBeVisible();
  await expect(
    page.getByText("Checkout VAT/GST ID collection: Active"),
  ).toBeVisible();

  await page.getByLabel(/Legal company name/).fill("Acme Holdings Ltd");
  await page.getByLabel(/Tax ID type/).selectOption("gb_vat");
  await page.getByLabel(/VAT \/ GST \/ Tax ID/).fill("GB987654321");
  await page.getByLabel(/Billing country/).fill("GB");
  await page
    .getByLabel(/Billing address/)
    .fill("100 High Street, London, EC1A 1BB");
  await page.getByRole("button", { name: "Save tax details" }).click();

  await expect(page.getByText("Tax and VAT details saved.")).toBeVisible();
  expect(putBodies).toEqual([
    {
      legalName: "Acme Holdings Ltd",
      taxId: "GB987654321",
      taxIdType: "gb_vat",
      billingCountry: "GB",
      billingAddress: "100 High Street, London, EC1A 1BB",
    },
  ]);
});
