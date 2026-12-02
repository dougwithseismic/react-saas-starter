import { expect, type Page, test } from "@playwright/test";
import { stubShell } from "./shell";

// The admin commissions table (PRD 86). The API is stubbed: these runs prove
// the table keeps its filters, sort and page in the URL, asks the server for
// them, and offers the right actions. Filtering, sorting, totals and the
// export are tested against a database in apps/server.
const group = { id: "group_partners", slug: "partners", name: "Partners" };
const groupRow = {
  ...group,
  description: "",
  rate: null,
  cookieDays: null,
  applications: "review",
  landingPath: "/",
  maxLinks: 10,
  couponDiscount: null,
  isDefault: false,
  archivedAt: null,
  members: 2,
  joinLink: "http://127.0.0.1:4300/affiliates?group=partners",
  effective: { commissionPercent: 20, commissionMonths: 12, cookieDays: 60 },
};
const affiliate = (id: string, name: string) => ({
  id,
  name,
  email: `${name.toLowerCase()}@example.com`,
  code: name.toUpperCase(),
  group,
});
const row = (
  id: string,
  overrides: Record<string, unknown> & { status: string; amount: number },
) => ({
  id,
  affiliateId: "affiliate_ada",
  organizationId: "org_kestrel",
  invoiceId: `in_${id}`,
  currency: "usd",
  amountPaid: overrides.amount * 5,
  tax: 0,
  base: overrides.amount * 5,
  rateBasisPoints: 2000,
  earned: overrides.amount,
  refunded: 0,
  tag: null,
  earnedAt: "2026-10-20T12:00:00.000Z",
  approvesAt: "2026-11-19T12:00:00.000Z",
  approvedAt: null,
  reversedAt: null,
  payoutId: null,
  paidAt: null,
  paidBy: null,
  affiliate: affiliate("affiliate_ada", "Ada"),
  organization: { id: "org_kestrel", name: "Kestrel Ltd" },
  order: null,
  payout: null,
  invoiceUrl: `https://dashboard.stripe.com/test/invoices/in_${id}`,
  ...overrides,
});
const owed = row("commission_owed", {
  status: "approved",
  amount: 5000,
  approvedAt: "2026-10-15T12:00:00.000Z",
  tag: "newsletter",
});
const paid = row("commission_paid", {
  status: "paid",
  amount: 3000,
  affiliateId: "affiliate_bo",
  affiliate: affiliate("affiliate_bo", "Bo"),
  approvedAt: "2026-09-30T12:00:00.000Z",
  payoutId: "payout_1",
  paidAt: "2026-10-02T12:00:00.000Z",
  paidBy: { id: "user_e2e", name: "Grace" },
  payout: {
    id: "payout_1",
    month: "2026-09",
    method: "wise",
    reference: "T-1",
  },
});
const pending = row("commission_pending", { status: "pending", amount: 1200 });
const totals = [
  { currency: "usd", status: "pending", count: 1, amount: 1200 },
  { currency: "usd", status: "approved", count: 1, amount: 5000 },
  { currency: "usd", status: "paid", count: 1, amount: 3000 },
];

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

// Signs in, stubs what the page reads, and returns every commissions query
// the table sent.
async function open(page: Page, role: "admin" | "viewer" = "admin") {
  const now = new Date().toISOString();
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
          email: `${role}@example.com`,
          emailVerified: true,
          onboardedAt: "2026-01-01T00:00:00.000Z",
          role,
          createdAt: now,
          updatedAt: now,
        },
      },
    }),
  );
  await page.route("**/api/admin/overview", (route) =>
    route.fulfill({ status: 503, json: { message: "Not stubbed" } }),
  );
  await page.route("**/api/admin/affiliates/groups", (route) =>
    route.fulfill({ json: { groups: [groupRow] } }),
  );
  await page.route(
    (url) => url.pathname === "/api/admin/affiliates",
    (route) => route.fulfill({ json: { affiliates: [] } }),
  );
  const queries: URLSearchParams[] = [];
  await page.route("**/api/admin/affiliates/commissions?*", (route) => {
    const query = new URL(route.request().url()).searchParams;
    queries.push(query);
    const status = query.get("status")?.split(",");
    const search = query.get("q")?.toLowerCase();
    let rows = [owed, paid, pending].filter(
      (item) =>
        (!status || status.includes(item.status)) &&
        (!search ||
          item.organization.name.toLowerCase().includes(search) ||
          item.affiliate.name.toLowerCase().includes(search)),
    );
    if (query.get("sort") === "amount")
      rows = [...rows].sort((a, b) =>
        query.get("dir") === "asc" ? a.amount - b.amount : b.amount - a.amount,
      );
    return route.fulfill({
      json: {
        commissions: rows,
        total: rows.length,
        page: Number(query.get("page") ?? 1),
        pageSize: Number(query.get("pageSize") ?? 50),
        totals,
        tags: ["newsletter"],
      },
    });
  });
  await page.route("**/api/admin/affiliates/commissions", (route) =>
    route.fulfill({
      json: {
        commissions: [owed, paid, pending],
        total: 3,
        page: 1,
        pageSize: 50,
        totals,
        tags: ["newsletter"],
      },
    }),
  );
  await page.goto("/admin/affiliates?tab=commissions");
  return queries;
}

// Approved in October 2026: that month's statement while it's October,
// last month's after (as the table links it).
function statementMonth(now = new Date()) {
  const month = now.toISOString().slice(0, 7);
  if (month <= "2026-10") return month;
  const [year = 0, index = 1] = month.split("-").map(Number);
  return new Date(Date.UTC(year, index - 2, 1)).toISOString().slice(0, 7);
}

const table = (page: Page) => page.getByRole("table");
const bodyRows = (page: Page) => table(page).locator("tbody tr");

test("the commissions table filters by status, sorts and searches from the URL", async ({
  page,
}) => {
  const queries = await open(page);
  const tiles = page.getByRole("group", { name: "Totals by status" });
  await expect(tiles.getByRole("button", { name: /^All\s*3/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(
    tiles.getByRole("button", { name: /^Approved\s*1/ }),
  ).toContainText("$50.00");
  await expect(bodyRows(page)).toHaveCount(3);
  await expect(page.getByRole("link", { name: "Export" })).toHaveAttribute(
    "href",
    "/api/admin/affiliates/commissions/export",
  );

  // A status tile filters the rows; the totals stay.
  await tiles.getByRole("button", { name: /^Approved/ }).click();
  await expect(page).toHaveURL(/status=approved/);
  await expect(bodyRows(page)).toHaveCount(1);
  await expect(tiles.getByRole("button", { name: /^Paid\s*1/ })).toContainText(
    "$30.00",
  );
  expect(queries.at(-1)?.get("status")).toBe("approved");
  await expect(page.getByRole("link", { name: "Export" })).toHaveAttribute(
    "href",
    "/api/admin/affiliates/commissions/export?status=approved",
  );
  await tiles.getByRole("button", { name: /^All/ }).click();
  await expect(bodyRows(page)).toHaveCount(3);

  // Sorting by commission: biggest first, then smallest.
  const sortByAmount = page.getByRole("button", {
    name: "Commission",
    exact: true,
  });
  await sortByAmount.click();
  await expect(page).toHaveURL(/sort=amount/);
  await expect(page).toHaveURL(/dir=desc/);
  await expect(
    page.getByRole("columnheader", { name: "Commission", exact: true }),
  ).toHaveAttribute("aria-sort", "descending");
  await expect(bodyRows(page).first()).toContainText("$50.00");
  await sortByAmount.click();
  await expect(page).toHaveURL(/dir=asc/);
  await expect(bodyRows(page).first()).toContainText("$12.00");

  // Search waits for a pause in typing, then goes in the URL.
  await page.getByRole("searchbox", { name: "Search commissions" }).fill("bo");
  await expect(page).toHaveURL(/q=bo/);
  await expect(bodyRows(page)).toHaveCount(1);
  expect(queries.at(-1)?.get("q")).toBe("bo");

  // Nothing matches: say so, with a way out that clears every filter.
  await page
    .getByRole("searchbox", { name: "Search commissions" })
    .fill("nobody");
  await expect(
    page.getByText("No commissions match these filters."),
  ).toBeVisible();
  await page.getByRole("button", { name: "Clear filters" }).first().click();
  await expect(page).not.toHaveURL(/q=/);
  await expect(bodyRows(page)).toHaveCount(3);
  await expect(page).toHaveURL(/sort=amount/);
});

test("a commission opens in a drawer and its menu leads to the payout", async ({
  page,
}) => {
  await open(page);
  // The row menu: record the owed commission's payout on its statement.
  await page
    .getByRole("button", { name: "Actions for the $50.00 commission" })
    .click();
  await expect(
    page.getByRole("menuitem", { name: "Record the payout" }),
  ).toHaveAttribute(
    "href",
    `/admin/affiliates?tab=statement&month=${statementMonth()}&selected=affiliate_ada`,
  );
  await expect(
    page.getByRole("menuitem", { name: "Open the invoice in Stripe" }),
  ).toHaveAttribute(
    "href",
    "https://dashboard.stripe.com/test/invoices/in_commission_owed",
  );
  await page.keyboard.press("Escape");

  // Clicking a row opens its drawer, kept in the URL.
  await bodyRows(page).filter({ hasText: "$30.00" }).first().click();
  await expect(page).toHaveURL(/selected=commission_paid/);
  const drawer = page.getByRole("complementary", { name: "Details" });
  await expect(drawer).toContainText("Paid");
  await expect(drawer).toContainText("T-1");
  await expect(
    drawer.getByRole("link", { name: "View the payout" }),
  ).toHaveAttribute("href", "/admin/affiliates?tab=payouts&selected=payout_1");

  // Picking rows totals them and offers an export of just those.
  await page
    .getByRole("checkbox", { name: /Pick the \$50\.00 commission/ })
    .click();
  await expect(page.getByText("1 picked")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Export picked" }),
  ).toBeVisible();
});

test("viewers read and export commissions but aren't offered to record payouts", async ({
  page,
}) => {
  await open(page, "viewer");
  await expect(bodyRows(page)).toHaveCount(3);
  await page
    .getByRole("button", { name: "Actions for the $50.00 commission" })
    .click();
  await expect(
    page.getByRole("menuitem", { name: "Open the affiliate" }),
  ).toBeVisible();
  await expect(
    page.getByRole("menuitem", { name: "Record the payout" }),
  ).toHaveCount(0);
});
