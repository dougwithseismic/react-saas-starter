import { expect, type Page, test } from "@playwright/test";
import type { SetupChecklist, SetupItem } from "@repo/contracts";

// The API is stubbed: the checks themselves are tested against a database in
// apps/server (tests/integration/setup.test.ts).
const now = "2026-11-29T10:00:00.000Z";

const item = (
  overrides: Partial<SetupItem> & Pick<SetupItem, "id" | "title">,
): SetupItem => ({
  group: "Basics",
  status: "done",
  detail: "Set",
  unlocks: "Something useful.",
  step: null,
  handbook: { slug: "getting-started", heading: "12-switch-on-the-extras" },
  ...overrides,
});

const items: SetupItem[] = [
  item({ id: "database", title: "Database", detail: "25 migrations applied" }),
  item({
    id: "stripe",
    group: "Payments",
    title: "Stripe",
    status: "missing",
    detail: "No key: checkout is off",
    unlocks: "Plans, checkout and the customer portal.",
    step: "Set STRIPE_SECRET_KEY (test mode first) and the two price ids.",
  }),
  item({
    id: "email",
    group: "Email",
    title: "Account emails",
    status: "missing",
    detail: "Not set: RESEND_API_KEY, EMAIL_FROM",
    step: "Set RESEND_API_KEY and EMAIL_FROM.",
    handbook: { slug: "email", heading: "environment" },
  }),
  item({
    id: "mcp",
    group: "Agents",
    title: "MCP address",
    status: "optional",
    detail: "At /api/mcp on your API",
    step: "Point a subdomain at the web service and set MCP_URL.",
  }),
];

async function admin(page: Page, checklist: SetupChecklist) {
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
          email: "admin@example.com",
          emailVerified: true,
          onboardedAt: "2026-01-01T00:00:00.000Z",
          role: "admin",
          createdAt: now,
          updatedAt: now,
        },
      },
    }),
  );
  await page.route("**/api/admin/overview", (route) =>
    route.fulfill({
      json: {
        users: 12,
        admins: 1,
        newUsers30d: 3,
        organisations: 4,
        activeSubscriptions: 2,
        pastDueSubscriptions: 0,
        affiliates: 1,
        pendingApplications: 0,
        pages: 1,
        publishedPages: 0,
      },
    }),
  );
  await page.route("**/api/admin/experiments/dashboard", (route) =>
    route.fulfill({
      json: {
        days: [],
        activity: [],
        counts: { draft: 0, running: 0, paused: 0, completed: 0 },
        record: { completed: 0, shipped: 0 },
        experiments: [],
      },
    }),
  );
  await page.route("**/api/admin/pages", (route) =>
    route.fulfill({ json: { pages: [] } }),
  );
  let calls = 0;
  await page.route("**/api/admin/setup", (route) => {
    calls += 1;
    return route.fulfill({ json: checklist });
  });
  return { calls: () => calls };
}

test("the overview points to what's left, and Setup says what to do next", async ({
  page,
}) => {
  const stub = await admin(page, { items, done: 1, missing: 2 });
  await page.goto("/admin");
  const link = page.getByRole("link", { name: /Finish setting up/ });
  await expect(link).toContainText("2 things left");
  await expect(link).toContainText("Stripe, Account emails");
  await link.click();

  await expect(page).toHaveURL(/\/admin\/setup$/);
  const progress = page.getByRole("region", { name: "Progress" });
  await expect(progress).toContainText("2 things left before you can sell");
  await expect(progress).toContainText("1 optional extra");
  await expect(
    progress.getByRole("progressbar", { name: "1 of 4 done" }),
  ).toBeVisible();
  await expect(progress).toContainText("Next up");
  await expect(progress).toContainText("Set STRIPE_SECRET_KEY");

  const stripe = page
    .getByRole("list", { name: "Payments" })
    .getByRole("listitem", { name: "Stripe" });
  await expect(stripe).toContainText("Needed");
  await expect(stripe).toContainText("No key: checkout is off");
  await expect(stripe).toContainText(
    "Plans, checkout and the customer portal.",
  );

  const database = page
    .getByRole("list", { name: "Basics" })
    .getByRole("listitem", { name: "Database" });
  await expect(database).toContainText("Done");
  await expect(database).not.toContainText("Next:");
  await expect(
    database.getByRole("link", { name: "How to set it up" }),
  ).toHaveCount(0);

  await expect(
    page
      .getByRole("listitem", { name: "Account emails" })
      .getByRole("link", { name: "How to set it up" }),
  ).toHaveAttribute("href", "/admin/docs/email#environment");

  const before = stub.calls();
  await page.getByRole("button", { name: "Check again" }).click();
  await expect.poll(stub.calls).toBeGreaterThan(before);
});

test("Setup says how to turn on country targeting for each host", async ({
  page,
}, testInfo) => {
  const country = item({
    id: "country",
    group: "Site",
    title: "Country targeting",
    status: "optional",
    detail: "Off: visitors' country isn't recorded",
    unlocks:
      "Results by country, variants shown to a country, and bandits that learn per country.",
    step: "Name your host's country header in Admin → Site settings → Countries: cf-ipcountry on Cloudflare, x-vercel-ip-country on Vercel, cloudfront-viewer-country on CloudFront. Railway's edge sends none, so put Cloudflare's proxy in front of a Railway domain first.",
    handbook: { slug: "experiments", heading: "turn-on-country-targeting" },
  });
  await admin(page, { items: [...items, country], done: 1, missing: 2 });
  await page.goto("/admin/setup");
  const row = page
    .getByRole("list", { name: "Site" })
    .getByRole("listitem", { name: "Country targeting" });
  await expect(row).toContainText("Optional");
  await expect(row).toContainText("cf-ipcountry on Cloudflare");
  await expect(row).toContainText("x-vercel-ip-country on Vercel");
  await expect(row).toContainText("Railway's edge sends none");
  await expect(
    row.getByRole("link", { name: "How to set it up" }),
  ).toHaveAttribute(
    "href",
    "/admin/docs/experiments#turn-on-country-targeting",
  );
  await row.scrollIntoViewIfNeeded();
  await row.screenshot({ path: testInfo.outputPath("setup-country.png") });
});

test("with nothing needed left, the overview stays quiet", async ({ page }) => {
  await admin(page, {
    items: items.map((entry) =>
      entry.status === "missing" ? { ...entry, status: "done" } : entry,
    ),
    done: 3,
    missing: 0,
  });
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Users" }).first()).toBeVisible();
  await expect(
    page.getByRole("link", { name: /Finish setting up/ }),
  ).toHaveCount(0);

  await page.goto("/admin/setup");
  await expect(page.getByRole("region", { name: "Progress" })).toContainText(
    "Everything you need is set up",
  );
  await expect(page.getByRole("region", { name: "Progress" })).toContainText(
    "When you're ready",
  );
});
