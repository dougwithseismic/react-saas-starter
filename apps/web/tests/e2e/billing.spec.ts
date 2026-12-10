import { expect, type Page, test } from "@playwright/test";
import { organisationTab, stubShell } from "./shell";

// The API and Stripe are stubbed: these runs prove the page, not the payment.
// The webhook and the server side of each step are tested in apps/server.
const organization = { id: "org_e2e", name: "Acme" };
const billingUrl = `**/api/organizations/${organization.id}/billing`;
const free = {
  enabled: true,
  organization,
  canManage: true,
  plan: "free",
  entitlements: { seats: 1, projects: 3, features: [] },
  subscription: null,
  paymentFailed: false,
  hasBillingAccount: false,
  trialAvailable: true,
  purchasable: ["pro", "team"],
  seats: {
    pricing: "flat",
    used: 1,
    invited: 0,
    limit: 1,
    enforced: true,
    paid: null,
    gaveUp: false,
    lastChange: null,
  },
};
const subscription = {
  plan: "pro",
  status: "trialing",
  cancelAtPeriodEnd: false,
  cancelAt: null,
  currentPeriodEnd: "2026-12-15T00:00:00.000Z",
  trialEnd: "2026-12-15T00:00:00.000Z",
  endedAt: null,
  cancellationReason: null,
  paymentFailedAt: null,
};
const pro = {
  ...free,
  plan: "pro",
  entitlements: { seats: 5, projects: 25, features: ["apiAccess"] },
  subscription,
  hasBillingAccount: true,
  trialAvailable: false,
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
    )
      errors.push(message.text());
  });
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
          email: "owner@example.com",
          emailVerified: true,
          onboardedAt: "2026-01-01T00:00:00.000Z",
          createdAt: now,
          updatedAt: now,
        },
      },
    }),
  );
  await page.route(`${billingUrl}/invoices`, (route) =>
    route.fulfill({ json: { invoices: [] } }),
  );
  await page.route("**/api/auth/list-sessions*", (route) =>
    route.fulfill({ json: [] }),
  );
});

test("an owner picks a plan, goes to Checkout and sees it active on return", async ({
  page,
}) => {
  let paid = false;
  await page.route(billingUrl, (route) =>
    route.fulfill({ json: paid ? pro : free }),
  );
  await page.route(`${billingUrl}/checkout`, (route) => {
    expect(route.request().method()).toBe("POST");
    expect(route.request().postDataJSON()).toEqual({
      plan: "pro",
      interval: "month",
    });
    return route.fulfill({
      json: { url: "https://checkout.stripe.com/c/pay/cs_test_e2e" },
    });
  });
  await page.route("https://checkout.stripe.com/**", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<title>Checkout</title><h1>Stripe Checkout</h1>",
    }),
  );
  await page.goto("/organisation/billing");
  await expect(organisationTab(page, "Billing")).toHaveAttribute(
    "aria-current",
    "page",
  );
  await page.getByRole("button", { name: "Try Pro free for 14 days" }).click();
  await expect(page).toHaveURL(/^https:\/\/checkout\.stripe\.com\//);
  await page.goto("/organisation/billing?checkout=success");
  await expect(page.getByText(/Confirming the payment/)).toBeVisible();
  paid = true; // Stripe's webhook lands; the page notices on its next check.
  await expect(page.getByText("Thank you. Acme is on Pro.")).toBeVisible({
    timeout: 10_000,
  });
  await expect(page.locator(".plan-name")).toHaveText("Pro");
  await expect(
    page.getByRole("button", { name: "Manage billing" }),
  ).toBeVisible();
});

// Monthly or yearly (PRD 125): checkout sells the price picked, and Switch
// to yearly goes through Stripe, shown once its webhook has written it.
const bothPrices = ["pro", "team"].flatMap((plan) =>
  ["month", "year"].map((interval) => ({ plan, interval })),
);

test("an owner picks yearly, and checkout sells the plan's yearly price", async ({
  page,
}) => {
  const bodies: unknown[] = [];
  await page.route(billingUrl, (route) =>
    route.fulfill({ json: { ...free, checkoutPrices: bothPrices } }),
  );
  await page.route(`${billingUrl}/checkout`, (route) => {
    bodies.push(route.request().postDataJSON());
    return route.fulfill({
      json: { url: "https://checkout.stripe.com/c/pay/cs_test_yearly" },
    });
  });
  await page.route("https://checkout.stripe.com/**", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<title>Checkout</title><h1>Stripe Checkout</h1>",
    }),
  );
  await page.goto("/organisation/billing");
  const proCard = page.getByRole("article", { name: "Pro" });
  await expect(proCard.locator(".plan-price")).toHaveText("£15 a month");
  await page.getByRole("radio", { name: "Yearly" }).click();
  await expect(page).toHaveURL(/[?&]interval=year/);
  await expect(proCard.locator(".plan-price")).toHaveText(
    "£150 a yearSave 16%",
  );
  // The choice is in the address, so a reload keeps it.
  await page.reload();
  await expect(page.getByRole("radio", { name: "Yearly" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await proCard
    .getByRole("button", { name: "Try Pro free for 14 days" })
    .click();
  await expect(page).toHaveURL(/^https:\/\/checkout\.stripe\.com\//);
  expect(bodies).toEqual([{ plan: "pro", interval: "year" }]);
});

test("an owner switches to yearly, and Billing says so once Stripe confirms it", async ({
  page,
}) => {
  const monthly = {
    ...pro,
    checkoutPrices: bothPrices,
    subscription: { ...subscription, status: "active", interval: "month" },
    yearly: {
      monthlyAmount: 1500,
      yearlyAmount: 15000,
      currency: "gbp",
      quantity: 1,
      saving: 16,
      offer: { id: "offer_e2e", renewsAt: "2026-12-15T00:00:00.000Z" },
    },
  };
  const yearly = {
    ...monthly,
    subscription: { ...monthly.subscription, interval: "year" },
    yearly: null,
  };
  let state: "monthly" | "offer dismissed" | "yearly" = "monthly";
  const posted: string[] = [];
  await page.route(billingUrl, (route) =>
    route.fulfill({
      json:
        state === "yearly"
          ? yearly
          : state === "offer dismissed"
            ? { ...monthly, yearly: { ...monthly.yearly, offer: null } }
            : monthly,
    }),
  );
  await page.route(`${billingUrl}/yearly-offers/offer_e2e/dismiss`, (route) => {
    posted.push("dismiss");
    state = "offer dismissed";
    return route.fulfill({ status: 204 });
  });
  await page.route(`${billingUrl}/yearly`, (route) => {
    expect(route.request().method()).toBe("POST");
    posted.push("yearly");
    // Stripe hasn't confirmed it yet: Billing still says monthly.
    return route.fulfill({ status: 202, json: { requested: true } });
  });
  await page.goto("/organisation/billing");
  const offer = page.locator(".billing-yearly");
  await expect(offer).toHaveAttribute("data-offer", "");
  await expect(offer).toContainText(
    /Pro renews on .+ 2026\. Pay yearly and save 16%\./,
  );
  await expect(offer).toContainText(
    /£150(\.00)? a year, against £180(\.00)? for twelve months paid monthly\./,
  );
  // Not now: the offer goes, the way to yearly stays.
  await offer.getByRole("button", { name: "Not now" }).click();
  await expect(offer).not.toHaveAttribute("data-offer", "");
  await expect(offer).toContainText("Pay yearly and save 16%.");
  await expect(offer.getByRole("button", { name: "Not now" })).toHaveCount(0);

  await offer.getByRole("button", { name: "Switch to yearly" }).click();
  const confirm = page.getByRole("alertdialog", { name: "Switch to yearly?" });
  await expect(confirm).toContainText(
    "Stripe takes the unused part of this month off the first payment",
  );
  await confirm.getByRole("button", { name: "Switch to yearly" }).click();
  await expect(page).toHaveURL(/[?&]switch=yearly/);
  await expect(
    page.getByText(
      "Switching to yearly. Stripe is confirming it, which takes a few seconds.",
    ),
  ).toBeVisible();
  // Asked once, and nothing shown as yearly until the webhook writes it.
  await expect(offer).toHaveCount(0);
  await expect(page.getByText(/Paid yearly\./)).toHaveCount(0);
  state = "yearly"; // Stripe's webhook lands.
  await expect(page.getByText("Acme's Pro is paid yearly now.")).toBeVisible({
    timeout: 10_000,
  });
  await expect(page.getByText(/Paid yearly\./)).toBeVisible();
  // The plans show as it's paid now, and Monthly is a click away.
  const yearlyChoice = page.getByRole("radio", { name: "Yearly" });
  await expect(yearlyChoice).toHaveAttribute("aria-checked", "true");
  const proPrice = page
    .getByRole("article", { name: "Pro" })
    .locator(".plan-price");
  await expect(proPrice).toContainText("£150 a year");
  await page.getByRole("radio", { name: "Monthly" }).click();
  await expect(page).toHaveURL(/[?&]interval=month/);
  await expect(proPrice).toHaveText("£15 a month");
  expect(posted).toEqual(["dismiss", "yearly"]);
});

test("a member sees the plan but cannot change it", async ({ page }) => {
  await page.route(billingUrl, (route) =>
    route.fulfill({ json: { ...pro, canManage: false } }),
  );
  await page.goto("/organisation/billing");
  await expect(page.locator(".plan-name")).toHaveText("Pro");
  await expect(
    page.getByText("Only owners and admins can change the plan."),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /Try|Choose|Manage billing/ }),
  ).toHaveCount(0);
});

// A plan's license key (PRD 150, part B).
const planKey = "TEAMK-EY234-56789-ABCDE-FGHJK";
const workspaceKey = {
  id: "lic_team",
  key: planKey,
  status: "active",
  plan: "pro",
  product: "Pro",
  expiresAt: null,
  activations: { used: 2, limit: 5 },
  instances: [
    {
      id: "act_laptop",
      name: "Studio laptop",
      active: true,
      activatedAt: "2026-12-01T00:00:00.000Z",
    },
    {
      id: "act_desktop",
      name: "Office desktop",
      active: true,
      activatedAt: "2026-12-02T00:00:00.000Z",
    },
  ],
  createdAt: "2026-12-01T00:00:00.000Z",
};

test("an owner copies the plan's license key and deactivates a device", async ({
  page,
  context,
  browserName,
}) => {
  const clipboard = browserName === "chromium";
  if (clipboard)
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.route(billingUrl, (route) => route.fulfill({ json: pro }));
  let key = workspaceKey;
  const removed: string[] = [];
  await page.route(`${billingUrl}/license`, (route) =>
    route.fulfill({
      json: { license: key, plans: ["pro", "team"], canManage: true },
    }),
  );
  await page.route(`${billingUrl}/license/activations/*`, (route) => {
    const id = new URL(route.request().url()).pathname.split("/").at(-1) ?? "";
    removed.push(`${route.request().method()} ${id}`);
    key = {
      ...key,
      activations: { used: 1, limit: 5 },
      instances: key.instances.filter((instance) => instance.id !== id),
    };
    return route.fulfill({
      json: { license: key, message: "Deactivated Office desktop." },
    });
  });
  await page.goto("/organisation/billing");
  await expect(
    page.getByRole("heading", { name: "License key" }),
  ).toBeVisible();
  await expect(page.getByText(planKey)).toBeVisible();
  await expect(page.getByText("2 of 5 activations")).toBeVisible();
  if (clipboard) {
    await page.getByRole("button", { name: "Copy the license key" }).click();
    await expect(page.getByRole("button", { name: "Copied" })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
      planKey,
    );
  }
  await page.getByRole("button", { name: "Deactivate Office desktop" }).click();
  await expect(page.getByText("Deactivated Office desktop.")).toBeVisible();
  await expect(page.getByText("1 of 5 activations")).toBeVisible();
  await expect(page.getByText("Office desktop", { exact: true })).toHaveCount(
    0,
  );
  expect(removed).toEqual(["DELETE act_desktop"]);
});

test("a member reads the plan's license key but can't deactivate it", async ({
  page,
}) => {
  await page.route(billingUrl, (route) =>
    route.fulfill({ json: { ...pro, canManage: false } }),
  );
  await page.route(`${billingUrl}/license`, (route) =>
    route.fulfill({
      json: { license: workspaceKey, plans: ["pro"], canManage: false },
    }),
  );
  await page.goto("/organisation/billing");
  await expect(page.getByText(planKey)).toBeVisible();
  await expect(page.getByText("Studio laptop")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Deactivate/ })).toHaveCount(
    0,
  );
  await expect(
    page.getByText(
      "Only owners and admins can deactivate the key on a device.",
    ),
  ).toBeVisible();
});

test("a free workspace reads which plans come with a license key", async ({
  page,
}) => {
  await page.route(billingUrl, (route) => route.fulfill({ json: free }));
  await page.route(`${billingUrl}/license`, (route) =>
    route.fulfill({
      json: { license: null, plans: ["pro", "team"], canManage: true },
    }),
  );
  await page.goto("/organisation/billing");
  await expect(
    page.getByText("Pro and Team come with a license key for the app."),
  ).toBeVisible();
});

test("without Stripe keys the billing page says billing is off", async ({
  page,
}) => {
  await page.route(billingUrl, (route) =>
    route.fulfill({ json: { ...free, enabled: false, purchasable: [] } }),
  );
  await page.goto("/organisation/billing");
  await expect(
    page.getByText(
      "Billing is switched off because the server has no Stripe keys.",
      { exact: false },
    ),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: /Try|Choose/ })).toHaveCount(0);
});

test("a failed payment shows admins a banner that leads to billing", async ({
  page,
}) => {
  await page.route(billingUrl, (route) =>
    route.fulfill({
      json: {
        ...pro,
        paymentFailed: true,
        subscription: { ...subscription, status: "past_due" },
      },
    }),
  );
  await page.goto("/account");
  const banner = page.locator(".billing-banner");
  await expect(banner).toContainText("A payment for Acme failed.");
  await banner.getByRole("link", { name: "Go to billing" }).click();
  await expect(page).toHaveURL(/\/organisation\/billing$/);
  await expect(banner).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Update payment method" }),
  ).toBeVisible();
});

test("an owner sees seats used and paid on a per-seat plan", async ({
  page,
}) => {
  await page.route(billingUrl, (route) =>
    route.fulfill({
      json: {
        ...pro,
        plan: "team",
        entitlements: {
          seats: 100,
          projects: null,
          features: ["apiAccess", "prioritySupport", "auditLog"],
        },
        subscription: { ...subscription, plan: "team", status: "active" },
        seats: {
          pricing: "perSeat",
          used: 4,
          invited: 1,
          limit: 100,
          enforced: true,
          paid: 3,
          gaveUp: false,
          lastChange: {
            seats: 4,
            state: "requested",
            at: "2026-11-29T10:00:00.000Z",
          },
        },
      },
    }),
  );
  await page.goto("/organisation/billing");
  const seats = page.getByTestId("seats");
  await expect(seats.locator(".seat-count")).toHaveText(
    "4 seats used · 3 paid",
  );
  await expect(seats).toContainText(
    "Team is billed for each member, up to 100 seats.",
  );
  await expect(seats).toContainText(
    "A change to 4 seats has gone to Stripe and shows here once Stripe confirms it.",
  );
  await expect(seats).toContainText("1 open invitation holds a seat");
  await expect(
    page.getByRole("article", { name: "Team" }).locator(".plan-price"),
  ).toHaveText("£8 a seat a month");
  await expect(
    page.getByText("Prices are in GBP (£), as checkout charges them."),
  ).toBeVisible();
});

test("an owner sees API calls against the plan, warned at 80% here and on other pages", async ({
  page,
}) => {
  await page.route(billingUrl, (route) =>
    route.fulfill({
      json: {
        ...pro,
        subscription: { ...subscription, status: "active" },
        usage: [
          {
            meter: "apiCalls",
            name: "API calls",
            unit: "call",
            units: "calls",
            used: 8_421,
            included: 10_000,
            capped: true,
            level: "warning",
            overage: 0,
            overageCost: 0,
            price: null,
            projected: { used: 25_263, overageCost: 0 },
            currency: "GBP",
            periodStart: "2026-11-20T00:00:00.000Z",
            periodEnd: "2026-12-20T00:00:00.000Z",
          },
        ],
      },
    }),
  );
  await page.goto("/account");
  const banner = page.getByTestId("usage-banner");
  await expect(banner).toContainText(
    "Acme has used 80% of its api calls this billing period.",
  );
  await banner.getByRole("link", { name: "See usage" }).click();
  await expect(page).toHaveURL(/\/organisation\/billing$/);
  await expect(banner).toHaveCount(0);
  const meter = page.getByTestId("usage-apiCalls");
  await expect(meter.locator(".seat-count")).toHaveText(
    "8,421 of 10,000 calls used",
  );
  await expect(meter.getByRole("progressbar")).toBeVisible();
  await expect(meter.getByRole("status")).toHaveText(
    "80% of what Pro includes is used.",
  );
  await expect(meter).toContainText(
    "At this rate, the limit is reached before",
  );
  // It fits the panel, on a phone too.
  const fits = await meter.evaluate(
    (element) => element.scrollWidth <= element.clientWidth + 1,
  );
  expect(fits).toBe(true);
});
