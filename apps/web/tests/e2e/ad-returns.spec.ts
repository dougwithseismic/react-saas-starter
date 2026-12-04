import { type Page as BrowserPage, expect, test } from "@playwright/test";
import type { AdResults, AdReturnsReport } from "@repo/contracts";
import { stubShell } from "./shell";

// Admin → Analytics → Ads (PRD 103, part B): Meta ad spend beside the
// Stripe revenue its visitors brought, return on ad spend by campaign and
// ad, "Import now" for admins, and how to connect an ad account. The API is
// stubbed; the import, the crediting and who may call it are tested
// against a database in apps/server.
const now = new Date().toISOString();
const errorsOf = new WeakMap<BrowserPage, string[]>();
test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  errorsOf.set(page, errors);
  // WebKit reports a fetch cut off by the reload as "… due to access
  // control checks."; that's the browser, not the page.
  const cancelled = (text: string) =>
    text.endsWith("due to access control checks.");
  page.on("pageerror", (error) => {
    if (!cancelled(error.message)) errors.push(error.message);
  });
  page.on("console", (message) => {
    const text = message.text();
    if (
      message.type() === "error" &&
      !text.startsWith("Failed to load resource:") &&
      !cancelled(text)
    )
      errors.push(text);
  });
});
test.afterEach(async ({ page }) => {
  expect(errorsOf.get(page) ?? []).toEqual([]);
});

async function signedIn(page: BrowserPage, role: "admin" | "viewer") {
  await stubShell(page);
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({
      json: {
        session: {
          id: "session_e2e",
          userId: "user_e2e",
          activeOrganizationId: null,
          expiresAt: "2027-01-01T00:00:00.000Z",
          createdAt: now,
          updatedAt: now,
        },
        user: {
          id: "user_e2e",
          name: "Grace",
          email: "grace@example.com",
          emailVerified: true,
          onboardedAt: "2026-01-01T00:00:00.000Z",
          role,
          createdAt: now,
          updatedAt: now,
        },
      },
    }),
  );
}

const results = (
  spend: number,
  revenue: number,
  extra: Partial<AdResults> = {},
): AdResults => ({
  spend,
  impressions: 12000,
  clicks: 340,
  sales: 3,
  revenue,
  refunded: 0,
  roas: spend > 0 ? Math.round((revenue / spend) * 100) / 100 : null,
  meta: { purchases: 5, value: spend * 3, roas: spend > 0 ? 3 : null },
  ...extra,
});

const report = (days: number): AdReturnsReport => ({
  days,
  currency: "GBP",
  setup: {
    connected: true,
    missing: [],
    accountId: "1234567",
    accountCurrency: "USD",
    importedAt: now,
    error: null,
  },
  totals: {
    ...results(13000, 17700, { sales: 5, refunded: 5300 }),
    accountSpend: [{ currency: "USD", amount: 16250 }],
  },
  campaigns: [
    {
      id: "c1",
      name: "Winter sale",
      ...results(11000, 10700),
      ads: [
        {
          id: "a1",
          name: "Red scarf",
          adSetName: "Lookalikes",
          ...results(9000, 7500),
        },
        {
          id: null,
          name: "Not matched to an ad",
          adSetName: null,
          ...results(0, 3200),
        },
      ],
    },
    {
      id: null,
      name: "Not matched to a campaign",
      ...results(0, 7000),
      ads: [
        {
          id: null,
          name: "Not matched to an ad",
          adSetName: null,
          ...results(0, 7000),
        },
      ],
    },
  ],
  daily: Array.from({ length: days }, (_, index) => ({
    day: new Date(Date.now() - (days - 1 - index) * 86_400_000)
      .toISOString()
      .slice(0, 10),
    spend: 400,
    revenue: index % 3 ? 500 : 0,
  })),
  unconverted: [],
});

test("Admin → Analytics → Ads shows return on ad spend by campaign and ad, and imports on demand", async ({
  page,
  isMobile,
}) => {
  if (isMobile) await page.setViewportSize({ width: 375, height: 812 });
  await signedIn(page, "admin");
  const asked: string[] = [];
  await page.route("**/api/admin/analytics/ads?*", (route) => {
    const search = new URL(route.request().url()).searchParams;
    asked.push(search.toString());
    return route.fulfill({ json: report(Number(search.get("days") ?? 30)) });
  });
  let imports = 0;
  await page.route("**/api/admin/analytics/ads/import", (route) => {
    imports += 1;
    return route.fulfill({ json: { rows: 4, importedAt: now } });
  });

  await page.goto("/admin/analytics?view=ads");
  await expect(page.getByText("£130.00", { exact: true })).toBeVisible();
  await expect(page.getByText("£177.00", { exact: true })).toBeVisible();
  await expect(page.getByText("1.36×", { exact: true })).toBeVisible();
  await expect(page.getByText("$162.50 as Meta billed it")).toBeVisible();
  await expect(page.getByText("less £53.00 refunded")).toBeVisible();
  await expect(page.getByText(/act_1234567/)).toBeVisible();

  const campaigns = page.getByRole("region", { name: "Campaigns" });
  await expect(campaigns.getByText("Winter sale")).toBeVisible();
  await expect(campaigns.getByText("Not matched to a campaign")).toBeVisible();
  await expect(page.getByRole("region", { name: "Ads" })).toHaveCount(0);

  await campaigns.getByText("Winter sale").click();
  await expect(page).toHaveURL(/campaign=c1/);
  const ads = page.getByRole("region", { name: "Ads" });
  await expect(ads.getByText("Ads in Winter sale")).toBeVisible();
  await expect(ads.getByText("Red scarf")).toBeVisible();
  await expect(ads.getByText("Not matched to an ad")).toBeVisible();
  // The open campaign survives a reload: it's in the address.
  await page.reload();
  await expect(
    page.getByRole("region", { name: "Ads" }).getByText("Red scarf"),
  ).toBeVisible();
  await campaigns.getByText("Not matched to a campaign").click();
  await expect(page).toHaveURL(/campaign=none/);
  await campaigns.getByText("Not matched to a campaign").click();
  await expect(page).not.toHaveURL(/campaign=/);
  await expect(page.getByRole("region", { name: "Ads" })).toHaveCount(0);

  await page.getByRole("button", { name: "Import now" }).click();
  await expect(page.getByText("Imported 4 rows of spend")).toBeVisible();
  expect(imports).toBe(1);

  await page.getByRole("radio", { name: "7 days" }).click();
  await expect(page).toHaveURL(/days=7/);
  await expect.poll(() => asked.at(-1)).toBe("days=7");
  await expect(page).toHaveURL(/view=ads/);

  // Nothing wider than the screen.
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

test("a viewer without an ad account sees how to connect one, and no import", async ({
  page,
}) => {
  await signedIn(page, "viewer");
  await page.route("**/api/admin/analytics/ads?*", (route) =>
    route.fulfill({
      json: {
        ...report(30),
        setup: {
          connected: false,
          missing: ["META_AD_ACCOUNT_ID", "META_ADS_ACCESS_TOKEN"],
          accountId: null,
          accountCurrency: null,
          importedAt: null,
          error: null,
        },
        totals: { ...results(0, 0, { sales: 0 }), accountSpend: [] },
        campaigns: [],
        daily: report(30).daily.map((day) => ({
          ...day,
          spend: 0,
          revenue: 0,
        })),
      } satisfies AdReturnsReport,
    }),
  );
  await page.goto("/admin/analytics?view=ads");
  const connect = page.getByRole("status").filter({
    hasText: "Connect your Meta ad account",
  });
  await expect(connect).toBeVisible();
  await expect(connect.getByText("META_AD_ACCOUNT_ID")).toBeVisible();
  await expect(connect.getByText("META_ADS_ACCESS_TOKEN")).toBeVisible();
  await expect(
    page.getByText("Connect your ad account to see spend here."),
  ).toBeVisible();
  await expect(
    page.getByText("utm_source=facebook&utm_medium=paid", { exact: false }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Import now" })).toHaveCount(0);
});
