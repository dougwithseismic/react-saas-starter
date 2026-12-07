import { type Page as BrowserPage, expect, test } from "@playwright/test";
import type { RevenueMonth, RevenueReport } from "@repo/contracts";
import { stubShell } from "./shell";

// Admin → Analytics → Revenue (PRD 127): MRR, ARR and MRR's movements by
// month and by plan, what else was paid less refunds, why subscribers
// cancelled and the latest movements, with the window, plan and currency
// in the address. The API is stubbed; the maths, the webhook's record of
// each change and who may read it are tested against a database in
// apps/server.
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

const noRevenue = { plans: 0, store: 0, courses: 0, gifts: 0, newsletter: 0 };
const quiet = (
  month: string,
  mrr: number,
  customers: number,
): RevenueMonth => ({
  month,
  partial: false,
  mrr,
  new: 0,
  reactivation: 0,
  expansion: 0,
  contraction: 0,
  churn: 0,
  net: 0,
  customers,
  plans: mrr ? [{ plan: "pro", mrr }] : [],
  revenue: { ...noRevenue },
});

/** The last `count` months, oldest first, as the server names them. */
function monthsBack(count: number) {
  const today = new Date();
  return Array.from({ length: count }, (_, index) =>
    new Date(
      Date.UTC(
        today.getUTCFullYear(),
        today.getUTCMonth() - (count - 1 - index),
        1,
      ),
    )
      .toISOString()
      .slice(0, 7),
  );
}

function report(
  months: 6 | 12 | 24,
  plan: string | null = null,
  currency = "GBP",
): RevenueReport {
  const names = monthsBack(months);
  const series = names.map((month) => quiet(month, 0, 0));
  const last = series.length - 1;
  // Two months ago Pro started; last month a Team customer joined and Pro
  // went yearly; this month a seat was added and one Pro customer left.
  series[last - 2] = {
    ...quiet(names[last - 2] ?? "", 3000, 2),
    new: 3000,
    net: 3000,
    revenue: { ...noRevenue, plans: 3000, store: 4500 },
  };
  series[last - 1] = {
    ...quiet(names[last - 1] ?? "", 6850, 3),
    new: 4000,
    contraction: 150,
    net: 3850,
    plans: [
      { plan: "pro", mrr: 2850 },
      { plan: "team", mrr: 4000 },
    ],
    revenue: {
      plans: 21500,
      store: 10900,
      courses: 8000,
      gifts: 4000,
      newsletter: 8500,
    },
  };
  series[last] = {
    ...quiet(names[last] ?? "", 6100, 2),
    partial: true,
    expansion: 800,
    churn: 1550,
    reactivation: 0,
    net: -750,
    plans: [
      { plan: "pro", mrr: 1300 },
      { plan: "team", mrr: 4800 },
    ],
    revenue: { ...noRevenue, plans: 6100, courses: 1500 },
  };
  const scale = currency === "USD" ? 2 : 1;
  const team = plan === "team";
  return {
    months,
    currency,
    currencies: ["GBP", "USD"],
    plan,
    billing: true,
    everPaid: true,
    recordedSince: "2026-12-06T10:00:00.000Z",
    incompleteBefore: null,
    now: {
      mrr: (team ? 4800 : 6100) * scale,
      arr: (team ? 4800 : 6100) * 12 * scale,
      customers: team ? 1 : 2,
      subscriptions: team ? 1 : 2,
      trials: { count: 2, mrr: 3000 },
      pastDue: { count: 1, mrr: 1300 },
      unpriced: 0,
    },
    churn: {
      month: names[last - 1] ?? "",
      churned: 300,
      startMrr: 3000,
      incomplete: false,
      rate: 0.1,
    },
    series,
    totals: {
      new: 7000,
      reactivation: 0,
      expansion: 800,
      contraction: 150,
      churn: 1550,
      revenue: {
        plans: 30600,
        store: 15400,
        courses: 9500,
        gifts: 4000,
        newsletter: 8500,
      },
    },
    plans: [
      {
        plan: "team",
        name: "Team",
        subscriptions: 1,
        mrr: 4800,
        new: 4000,
        reactivation: 0,
        expansion: 800,
        contraction: 0,
        churn: 0,
      },
      {
        plan: "pro",
        name: "Pro",
        subscriptions: 1,
        mrr: 1300,
        new: 3000,
        reactivation: 0,
        expansion: 0,
        contraction: 150,
        churn: 1550,
      },
    ],
    cancellations: {
      total: 4,
      reasons: [
        { reason: "too_expensive", count: 2 },
        { reason: "none", count: 1 },
        { reason: "payment_failed", count: 1 },
      ],
    },
    changes: [
      {
        day: `${names[last]}-03`,
        kind: "churn",
        amount: 1550,
        mrr: 0,
        plan: "pro",
        organization: { id: "org_1", name: "Merlin Ltd" },
      },
      {
        day: `${names[last]}-02`,
        kind: "expansion",
        amount: 800,
        mrr: 4800,
        plan: "team",
        organization: { id: "org_2", name: "Heron Works" },
      },
      {
        day: `${names[last - 1]}-12`,
        kind: "contraction",
        amount: 150,
        mrr: 1300,
        plan: "pro",
        organization: null,
      },
    ],
  };
}

const empty = (billing: boolean): RevenueReport => ({
  months: 12,
  currency: "GBP",
  currencies: ["GBP"],
  plan: null,
  billing,
  everPaid: false,
  recordedSince: null,
  incompleteBefore: null,
  now: {
    mrr: 0,
    arr: 0,
    customers: 0,
    subscriptions: 0,
    trials: { count: billing ? 1 : 0, mrr: billing ? 1500 : 0 },
    pastDue: { count: 0, mrr: 0 },
    unpriced: 0,
  },
  churn: {
    month: monthsBack(12)[10] ?? "",
    churned: 0,
    startMrr: 0,
    incomplete: false,
    rate: null,
  },
  series: monthsBack(12).map((month, index) => ({
    ...quiet(month, 0, 0),
    partial: index === 11,
  })),
  totals: {
    new: 0,
    reactivation: 0,
    expansion: 0,
    contraction: 0,
    churn: 0,
    revenue: { ...noRevenue },
  },
  plans: [],
  cancellations: { total: 0, reasons: [] },
  changes: [],
});

const overflow = (page: BrowserPage) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

test("Admin → Analytics → Revenue shows MRR, its movements by month and plan, other takings and why people cancelled", async ({
  page,
  isMobile,
}) => {
  if (isMobile) await page.setViewportSize({ width: 375, height: 812 });
  await signedIn(page, "admin");
  const asked: string[] = [];
  await page.route("**/api/admin/analytics/revenue?*", (route) => {
    const search = new URL(route.request().url()).searchParams;
    asked.push(search.toString());
    return route.fulfill({
      json: report(
        Number(search.get("months") ?? 12) as 6 | 12 | 24,
        search.get("plan"),
        search.get("currency") ?? "GBP",
      ),
    });
  });

  await page.goto("/admin/analytics");
  await page.getByRole("radio", { name: "Revenue" }).click();
  await expect(page).toHaveURL(/view=revenue/);
  await expect.poll(() => asked.at(-1)).toBe("months=12");

  // The headline: MRR, ARR, customers and last month's churn.
  await expect(page.getByText("£61.00", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("£732.00", { exact: true })).toBeVisible();
  await expect(page.getByText("−£7.50 so far this month")).toBeVisible();
  await expect(
    page.getByText("2 trials would add £30.00 · £13.00 is past due"),
  ).toBeVisible();
  await expect(page.getByText("10.0%", { exact: true })).toBeVisible();
  await expect(
    page.getByText("£3.00 of the £30.00 the month began with"),
  ).toBeVisible();
  await expect(
    page.getByRole("img", { name: /MRR as each month ended, last 12 months/ }),
  ).toBeVisible();
  await expect(
    page.getByText(/A yearly price counts a twelfth a month/),
  ).toBeVisible();
  await expect(
    page.getByText(/changes are on record from 6 Dec 2026/),
  ).toBeVisible();
  await expect(page.getByText("No paid subscriptions yet")).toHaveCount(0);
  await expect(page.getByText("Billing is off")).toHaveCount(0);

  // By month, newest first, the month under way marked.
  const byMonth = page.getByRole("region", { name: "By month" });
  const rows = byMonth.getByRole("row");
  await expect(rows).toHaveCount(13);
  await expect(rows.nth(1)).toContainText("so far");
  await expect(rows.nth(1)).toContainText("−£7.50");
  await expect(rows.nth(1)).toContainText("£61.00");
  await expect(rows.nth(2)).toContainText("+£38.50");
  await expect(rows.nth(2)).toContainText("£68.50");
  if (!isMobile) {
    await expect(rows.nth(1)).toContainText("+£8.00");
    await expect(rows.nth(1)).toContainText("−£15.50");
    await expect(rows.nth(2)).toContainText("+£40.00");
    await expect(rows.nth(2)).toContainText("−£1.50");
  }

  // By plan, with each plan's share.
  const byPlan = page.getByRole("region", { name: "By plan" });
  await expect(byPlan.getByRole("row").nth(1)).toContainText("Team");
  await expect(byPlan.getByRole("row").nth(1)).toContainText("£48.00");
  await expect(byPlan.getByRole("row").nth(1)).toContainText("79%");
  await expect(byPlan.getByRole("row").nth(2)).toContainText("Pro");
  await expect(byPlan.getByRole("row").nth(2)).toContainText("21%");

  // Everything else that was paid, less refunds.
  const paid = page.getByRole("region", { name: "Paid, less refunds" });
  await expect(paid.getByRole("row").nth(2)).toContainText("£444.00");
  await expect(paid.getByRole("row").nth(2)).toContainText("£85.00");
  await expect(paid.getByRole("row").last()).toContainText("12 months");
  await expect(paid.getByRole("row").last()).toContainText("£595.00");
  if (!isMobile) {
    await expect(paid.getByRole("row").nth(2)).toContainText("£215.00");
    await expect(paid.getByRole("row").nth(2)).toContainText("£109.00");
    await expect(paid.getByRole("row").nth(2)).toContainText("£80.00");
    await expect(paid.getByRole("row").nth(2)).toContainText("£40.00");
  }

  // Why subscribers cancelled.
  const reasons = page.getByRole("region", {
    name: "Why subscribers cancelled",
  });
  await expect(reasons.getByRole("row").nth(1)).toContainText(
    "It's too expensive",
  );
  await expect(reasons.getByRole("row").nth(1)).toContainText("50%");
  await expect(reasons.getByText("No reason given")).toBeVisible();
  await expect(reasons.getByText("Payment failed")).toBeVisible();

  // The latest movements: an admin sees whose.
  const changes = page.getByRole("region", { name: "Latest changes" });
  await expect(changes.getByText("Merlin Ltd")).toBeVisible();
  await expect(changes.getByRole("row").nth(1)).toContainText("Churned");
  await expect(changes.getByRole("row").nth(1)).toContainText("−£15.50");
  await expect(changes.getByRole("row").nth(2)).toContainText("Expansion");
  await expect(changes.getByText("A deleted workspace")).toBeVisible();

  // One plan, from the keyboard, kept in the address.
  await page.getByRole("radio", { name: "All plans" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("radio", { name: "Team" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/plan=team/);
  await expect.poll(() => asked.at(-1)).toBe("months=12&plan=team");
  await expect(page.getByText("£576.00", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("radio", { name: "Team" })).toBeChecked();
  await expect(page.getByText("£576.00", { exact: true })).toBeVisible();
  await page.getByRole("radio", { name: "All plans" }).click();
  await expect(page).not.toHaveURL(/plan=/);

  // Another window, and another currency: never added together.
  await page.getByRole("radio", { name: "24 months" }).click();
  await expect(page).toHaveURL(/months=24/);
  await expect.poll(() => asked.at(-1)).toBe("months=24");
  await expect(byMonth.getByRole("row")).toHaveCount(25);
  await page.getByRole("radio", { name: "USD" }).click();
  await expect(page).toHaveURL(/currency=USD/);
  await expect.poll(() => asked.at(-1)).toBe("months=24&currency=USD");
  await expect(
    page.getByText("$122.00", { exact: true }).first(),
  ).toBeVisible();
  await expect(page).toHaveURL(/view=revenue/);

  // Nothing wider than the screen.
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});

test("on a phone the Revenue view fits the screen and keeps the numbers that matter", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await signedIn(page, "admin");
  await page.route("**/api/admin/analytics/revenue?*", (route) =>
    route.fulfill({ json: report(12) }),
  );
  await page.goto("/admin/analytics?view=revenue");
  await expect(page.getByText("£61.00", { exact: true }).first()).toBeVisible();
  const byMonth = page.getByRole("region", { name: "By month" });
  await expect(
    byMonth.getByRole("columnheader", { name: "Net" }),
  ).toBeVisible();
  await expect(
    byMonth.getByRole("columnheader", { name: "MRR" }),
  ).toBeVisible();
  await expect(
    byMonth.getByRole("columnheader", { name: "Expansion" }),
  ).toBeHidden();
  await expect(
    page
      .getByRole("region", { name: "Paid, less refunds" })
      .getByRole("columnheader", { name: "Total" }),
  ).toBeVisible();
  await expect(
    page
      .getByRole("region", { name: "Latest changes" })
      .getByText("Merlin Ltd"),
  ).toBeVisible();
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});

test("with no paid subscriptions the Revenue view says so, and says when billing is off", async ({
  page,
}) => {
  await signedIn(page, "admin");
  let billing = true;
  await page.route("**/api/admin/analytics/revenue?*", (route) =>
    route.fulfill({ json: empty(billing) }),
  );
  await page.goto("/admin/analytics?view=revenue");
  const none = page.getByRole("status").filter({
    hasText: "No paid subscriptions yet",
  });
  await expect(none).toBeVisible();
  await expect(none).toContainText("1 trial would add £15.00 a month.");
  await expect(page.getByText("£0.00", { exact: true }).first()).toBeVisible();
  await expect(
    page.getByText("No plan has had a paying subscription in GBP yet."),
  ).toBeVisible();
  await expect(
    page.getByText("Nothing was paid in GBP in these 12 months."),
  ).toBeVisible();
  await expect(
    page.getByText("Nobody cancelled in these 12 months."),
  ).toBeVisible();
  await expect(
    page.getByText(/No subscription started, changed or ended/),
  ).toBeVisible();
  await expect(
    page.getByText(/No plan, seat or price change is on record yet/),
  ).toBeVisible();
  // One plan and one currency: nothing to choose between.
  await expect(page.getByRole("radio", { name: "All plans" })).toHaveCount(0);
  await expect(page.getByRole("radio", { name: "GBP" })).toHaveCount(0);

  billing = false;
  await page.reload();
  const off = page.getByRole("status").filter({ hasText: "Billing is off" });
  await expect(off).toBeVisible();
  await expect(off).toContainText("Admin → Setup lists what's missing");
  await expect(
    page.getByRole("status").filter({ hasText: "No paid subscriptions yet" }),
  ).toHaveCount(0);
});

test("the demo login sees totals and charts, and no customer's changes", async ({
  page,
}) => {
  await signedIn(page, "viewer");
  let sample = false;
  await page.route("**/api/admin/analytics/revenue?*", (route) => {
    const whole = report(12);
    // As the server answers a read-only account: no customer's movement is
    // listed, only the demo seed's own.
    return route.fulfill({
      json: {
        ...whole,
        changes: sample
          ? [
              {
                day: whole.changes[0]?.day ?? "",
                kind: "new",
                amount: 900,
                mrr: 900,
                plan: "pro",
                organization: { id: "sample_org", name: "Sample Studio" },
              },
            ]
          : [],
      } satisfies RevenueReport,
    });
  });
  await page.goto("/admin/analytics?view=revenue");
  // Totals, the chart and the tables by month and plan are all there.
  await expect(page.getByText("£61.00", { exact: true }).first()).toBeVisible();
  await expect(
    page.getByRole("img", { name: /MRR as each month ended, last 12 months/ }),
  ).toBeVisible();
  await expect(
    page.getByRole("region", { name: "By plan" }).getByText("£48.00"),
  ).toBeVisible();
  const changes = page.getByRole("region", { name: "Latest changes" });
  await expect(
    changes.getByText(/Each customer's changes are hidden in the demo/),
  ).toBeVisible();
  await expect(changes.getByRole("row")).toHaveCount(2);
  await expect(page.getByText("Merlin Ltd")).toHaveCount(0);
  await expect(page.getByText("Heron Works")).toHaveCount(0);
  await expect(page.getByText("A deleted workspace")).toHaveCount(0);
  await expect(changes.getByText("−£15.50")).toHaveCount(0);

  // The demo seed's own organisation is listed.
  sample = true;
  await page.reload();
  await expect(changes.getByText("Sample Studio")).toBeVisible();
  await expect(changes.getByRole("row").nth(1)).toContainText("+£9.00");
  await expect(changes.getByRole("row")).toHaveCount(2);
});

test("subscribers from before prices were kept are warned about, not called none", async ({
  page,
}) => {
  await signedIn(page, "admin");
  // Two hundred active subscriptions and no event from Stripe since prices
  // were kept; some ended before any price was recorded.
  await page.route("**/api/admin/analytics/revenue?*", (route) =>
    route.fulfill({
      json: {
        ...empty(true),
        now: {
          ...empty(true).now,
          trials: { count: 0, mrr: 0 },
          unpriced: 200,
        },
        incompleteBefore: "2026-11-28T09:00:00.000Z",
        churn: {
          month: monthsBack(12)[10] ?? "",
          churned: 0,
          startMrr: 0,
          incomplete: true,
          rate: null,
        },
        cancellations: {
          total: 3,
          reasons: [{ reason: "unused", count: 3 }],
        },
      } satisfies RevenueReport,
    }),
  );
  await page.goto("/admin/analytics?view=revenue");
  const warning = page.getByRole("status").filter({
    hasText: "Some subscriptions have no price on record",
  });
  await expect(warning).toBeVisible();
  await expect(warning).toContainText("200 live subscriptions haven't had");
  await expect(warning).toContainText(
    "the months before it are then counted at that price too",
  );
  await expect(page.getByText("No paid subscriptions yet")).toHaveCount(0);
  // No churn rate from a month whose opening MRR is known to be short.
  await expect(
    page.getByText(
      "Not known: a subscription paying that month has no price on record",
    ),
  ).toBeVisible();
  await expect(
    page.getByText(
      "Months before 28 Nov 2026 leave out subscriptions that ended before then with no price on record.",
      { exact: false },
    ),
  ).toBeVisible();
  // Their cancellations count.
  await expect(
    page
      .getByRole("region", { name: "Why subscribers cancelled" })
      .getByText("Don't use it enough"),
  ).toBeVisible();
});

test("a Revenue view that can't load says so and tries again", async ({
  page,
}) => {
  await signedIn(page, "admin");
  let fail = true;
  await page.route("**/api/admin/analytics/revenue?*", (route) =>
    fail
      ? route.fulfill({
          status: 500,
          json: { error: { message: "The database is unreachable" } },
        })
      : route.fulfill({ json: report(12) }),
  );
  await page.goto("/admin/analytics?view=revenue");
  const again = page.getByRole("button", { name: /try again|retry/i });
  await expect(again).toBeVisible({ timeout: 20_000 });
  fail = false;
  await again.click();
  await expect(page.getByText("£61.00", { exact: true }).first()).toBeVisible();
});
