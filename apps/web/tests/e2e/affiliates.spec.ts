import { expect, type Page, test } from "@playwright/test";
import { starterPageContent } from "@repo/contracts";
import { stubShell } from "./shell";

// The API is stubbed: these runs prove the pages. Attribution, commissions,
// approval and payouts are tested against a database in apps/server.
const terms = {
  commissionPercent: 20,
  commissionMonths: 12,
  cookieDays: 60,
  refundWindowDays: 30,
  payoutMinimums: { usd: 5000 },
};
const stats = {
  visits: 0,
  signups: 0,
  customers: 0,
  earnings: [],
  lastEarnedAt: null,
};
const application = {
  website: "",
  pitch: "A newsletter for bookkeepers.",
  payoutMethod: "wise",
  payoutDetails: "ada@example.com",
};
const everyone = { id: "default", slug: "default", name: "Everyone" };
const groupRow = (overrides: Record<string, unknown> = {}) => ({
  ...everyone,
  description: "",
  rate: null,
  cookieDays: null,
  applications: "review",
  landingPath: "/",
  maxLinks: 10,
  couponDiscount: null,
  isDefault: true,
  archivedAt: null,
  members: 1,
  joinLink: "http://127.0.0.1:4300/affiliates?group=default",
  effective: { commissionPercent: 20, commissionMonths: 12, cookieDays: 60 },
  ...overrides,
});
const ada = {
  id: "affiliate_ada",
  userId: "user_ada",
  name: "Ada",
  email: "ada@example.com",
  status: "applied",
  code: null,
  link: null,
  website: null,
  pitch: application.pitch,
  payoutMethod: "wise",
  appliedAt: "2026-10-01T00:00:00.000Z",
  decidedAt: null,
  group: everyone,
  stats,
  commissionPercent: 20,
  customRate: false,
  openFlags: 0,
};
const commission = {
  id: "commission_1",
  affiliateId: ada.id,
  organizationId: "org_1",
  invoiceId: "in_1",
  currency: "usd",
  amountPaid: 30000,
  tax: 5000,
  base: 25000,
  rateBasisPoints: 2000,
  earned: 5000,
  amount: 5000,
  refunded: 0,
  status: "approved",
  earnedAt: "2026-09-10T12:00:00.000Z",
  approvesAt: "2026-10-10T12:00:00.000Z",
  approvedAt: "2026-10-10T12:00:00.000Z",
  reversedAt: null,
  payoutId: null,
  paidAt: null,
  paidBy: null,
  tag: null,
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
});

async function signedIn(page: Page, role: "user" | "admin") {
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
          name: role === "admin" ? "Grace" : "Ada",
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
}

test("a visit through an affiliate's link is recorded and ref leaves the address", async ({
  page,
}) => {
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ contentType: "application/json", body: "null" }),
  );
  const visits: unknown[] = [];
  await page.route("**/api/affiliates/visits", (route) => {
    visits.push(route.request().postDataJSON());
    return route.fulfill({ json: { accepted: true } });
  });
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) =>
      route.fulfill({
        json: {
          page: {
            slug: "home",
            title: "Home",
            description: "",
            content: starterPageContent("Welcome"),
            publishedAt: new Date().toISOString(),
          },
          header: null,
          footer: null,
        },
      }),
  );
  await page.goto("/?ref=ada-1f2e3d");
  await expect(page.getByRole("heading", { name: "Welcome" })).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
  await expect.poll(() => visits).toEqual([{ code: "ada-1f2e3d" }]);
  // A campaign tag goes with the visit and leaves the address too.
  await page.goto("/?ref=ada-1f2e3d&via=newsletter");
  await expect(page.getByRole("heading", { name: "Welcome" })).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
  await expect
    .poll(() => visits)
    .toEqual([
      { code: "ada-1f2e3d" },
      { code: "ada-1f2e3d", via: "newsletter" },
    ]);
});

test("a signed-in user reads the terms, applies and sees where they stand", async ({
  page,
}) => {
  await signedIn(page, "user");
  let applied = false;
  await page.route("**/api/affiliates/me", (route) => {
    if (route.request().method() === "POST") {
      expect(route.request().postDataJSON()).toEqual(application);
      applied = true;
      return route.fulfill({
        status: 201,
        json: {
          terms,
          affiliate: {
            id: ada.id,
            status: "applied",
            code: null,
            link: null,
            website: null,
            pitch: application.pitch,
            payoutMethod: "wise",
            payoutDetails: application.payoutDetails,
            appliedAt: ada.appliedAt,
            decidedAt: null,
            group: everyone,
            shortLink: null,
          },
          stats,
          commissions: [],
        },
      });
    }
    expect(applied).toBe(false);
    return route.fulfill({
      json: { terms, affiliate: null, stats: null, commissions: [] },
    });
  });
  await page.goto("/affiliates");
  await expect(
    page.getByRole("heading", { name: "Affiliate program" }),
  ).toBeVisible();
  await expect(
    page.getByText("20% of what each customer you refer pays, after tax."),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Admin", exact: true }),
  ).toHaveCount(0);
  await page.getByLabel("How will you share it?").fill(application.pitch);
  await page.getByLabel("Payout method").selectOption("wise");
  await page.getByLabel("Payout details").fill(application.payoutDetails);
  await page.getByRole("button", { name: "Apply to the program" }).click();
  await expect(page.getByText("Thanks for applying.")).toBeVisible();
  await expect(page.getByText("Waiting for a decision")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Apply to the program" }),
  ).toHaveCount(0);
});

test("an admin approves an application, opens the month and records a payout", async ({
  page,
}) => {
  await signedIn(page, "admin");
  // The admin panel's side bar counts things; this run doesn't need them.
  await page.route("**/api/admin/overview", (route) =>
    route.fulfill({ status: 503, json: { message: "Not stubbed" } }),
  );
  await page.route("**/api/admin/affiliates/groups", (route) =>
    route.fulfill({ json: { groups: [groupRow()] } }),
  );
  let decided = false;
  await page.route("**/api/admin/affiliates/applications", (route) =>
    route.fulfill({ json: { applications: decided ? [] : [ada] } }),
  );
  await page.route(
    `**/api/admin/affiliates/${ada.id}/decision`,
    async (route) => {
      expect(route.request().postDataJSON()).toEqual({ decision: "approve" });
      decided = true;
      return route.fulfill({
        json: {
          ...ada,
          status: "approved",
          code: "ada-1f2e3d",
          link: "http://127.0.0.1:4300/?ref=ada-1f2e3d",
        },
      });
    },
  );
  let paid = false;
  const row = {
    affiliate: {
      id: ada.id,
      name: ada.name,
      email: ada.email,
      code: "ada-1f2e3d",
      status: "approved",
      payoutMethod: "wise",
    },
    currency: "usd",
    minimum: 5000,
    pending: 0,
  };
  await page.route("**/api/admin/affiliates/statements/2026-10", (route) =>
    route.fulfill({
      json: {
        month: "2026-10",
        closed: true,
        terms,
        rows: [
          paid
            ? {
                ...row,
                owed: 0,
                paid: 5000,
                payable: false,
                commissions: [{ ...commission, status: "paid" }],
              }
            : {
                ...row,
                owed: 5000,
                paid: 0,
                payable: true,
                commissions: [commission],
              },
        ],
        totals: [
          {
            currency: "usd",
            owed: paid ? 0 : 5000,
            paid: paid ? 5000 : 0,
            pending: 0,
          },
        ],
      },
    }),
  );
  await page.route(
    `**/api/admin/affiliates/${ada.id}/payout-details`,
    (route) =>
      route.fulfill({
        json: { payoutMethod: "wise", payoutDetails: "ada@example.com" },
      }),
  );
  await page.route("**/api/admin/affiliates/payouts", (route) => {
    expect(route.request().method()).toBe("POST");
    expect(route.request().postDataJSON()).toEqual({
      affiliateId: ada.id,
      month: "2026-10",
      currency: "usd",
      amount: 5000,
      method: "wise",
      reference: "Wise 1001",
    });
    paid = true;
    return route.fulfill({
      status: 201,
      json: {
        id: "payout_1",
        affiliate: { id: ada.id, name: ada.name },
        month: "2026-10",
        currency: "usd",
        amount: 5000,
        method: "wise",
        reference: "Wise 1001",
        paidAt: "2026-11-02T09:00:00.000Z",
        recordedBy: { id: "user_e2e", name: "Grace" },
        commissionIds: [commission.id],
      },
    });
  });

  await page.goto("/admin/affiliates?tab=applications");
  await expect(
    page.getByRole("heading", { name: "Affiliate admin" }),
  ).toBeVisible();
  await expect(page.getByText(application.pitch)).toBeVisible();
  await page.getByRole("button", { name: "Approve Ada" }).click();
  await expect(page.getByText("No applications waiting.")).toBeVisible();

  await page.goto("/admin/affiliates?tab=statement&month=2026-10");
  await expect(page.getByText("$50.00 owed").first()).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Download CSV" }),
  ).toHaveAttribute("href", "/api/admin/affiliates/statements/2026-10/export");
  await page.getByRole("button", { name: "Show payout details" }).click();
  await expect(page.getByText("Wise: ada@example.com")).toBeVisible();
  await page.getByLabel("Reference (optional)").fill("Wise 1001");
  await page.getByRole("button", { name: "Record $50.00 paid" }).click();
  await expect(page.getByText("Recorded $50.00 paid.")).toBeVisible();
  await expect(page.getByText("$50.00 paid").first()).toBeVisible();
});

const days = Array.from({ length: 30 }, (_, i) =>
  new Date(Date.UTC(2026, 9, 30 + i)).toISOString().slice(0, 10),
);
const series = (total: number) => ({
  total,
  values: days.map((_, i) => (i === days.length - 1 ? total : 0)),
});
const money = (total: number) => [{ currency: "usd", ...series(total) }];

test("an approved affiliate reads their dashboard, builds a tagged link and turns an email off", async ({
  page,
}) => {
  await signedIn(page, "user");
  const approved = {
    id: ada.id,
    status: "approved",
    code: "ada-1f2e3d",
    link: "http://127.0.0.1:4300/?ref=ada-1f2e3d",
    website: null,
    pitch: application.pitch,
    payoutMethod: "wise",
    payoutDetails: application.payoutDetails,
    appliedAt: ada.appliedAt,
    decidedAt: "2026-10-02T00:00:00.000Z",
    group: everyone,
    shortLink: "http://127.0.0.1:4300/r/ada-1f2e3d",
  };
  await page.route("**/api/affiliates/me", (route) =>
    route.fulfill({
      json: {
        terms,
        affiliate: approved,
        stats: { ...stats, visits: 120 },
        commissions: [{ ...commission, tag: "newsletter" }],
      },
    }),
  );
  await page.route("**/api/affiliates/me/dashboard", (route) =>
    route.fulfill({
      json: {
        days,
        visits: series(120),
        signups: series(12),
        customers: series(3),
        earnings: money(4500),
        conversion: { visitToSignup: 0.1, signupToPaid: 0.25 },
        balances: [{ currency: "usd", pending: 4500, approved: 5000, paid: 0 }],
        nextPayoutAt: "2026-12-01T00:00:00.000Z",
        rate: {
          commissionPercent: 20,
          commissionMonths: 12,
          custom: false,
          source: "program",
          changedAt: null,
          changedBy: null,
        },
        tags: [
          {
            tag: "newsletter",
            visits: 90,
            signups: 9,
            customers: 2,
            earnings: [{ currency: "usd", amount: 3000 }],
          },
          { tag: null, visits: 30, signups: 3, customers: 1, earnings: [] },
        ],
        pages: [
          { path: "/", title: "Home" },
          { path: "/pricing", title: "Pricing" },
        ],
        notifications: { decisions: true, commissions: true, payouts: true },
        group: everyone,
        links: [],
        maxLinks: 10,
      },
    }),
  );
  let saved: unknown = null;
  await page.route("**/api/affiliates/me/notifications", (route) => {
    expect(route.request().method()).toBe("PATCH");
    saved = route.request().postDataJSON();
    return route.fulfill({ json: saved });
  });
  const couponRequests: { method: string; body: unknown }[] = [];
  const couponCard = {
    id: "coupon_1",
    code: "ADA20",
    discount: { percentOff: 20, months: 3 },
    customers: 0,
    createdAt: "2026-11-29T00:00:00.000Z",
  };
  const couponList = (coupons: unknown[]) => ({
    coupons,
    discount: { percentOff: 20, months: 3 },
    limit: 5,
    available: true,
  });
  await page.route("**/api/affiliates/me/coupons**", (route) => {
    const method = route.request().method();
    if (method === "GET") return route.fulfill({ json: couponList([]) });
    const body = route.request().postDataJSON();
    couponRequests.push({ method, body });
    const active = method === "POST" ? true : body.active;
    return route.fulfill({
      json: couponList([
        {
          ...couponCard,
          active,
          deactivatedAt: active ? null : couponCard.createdAt,
        },
      ]),
    });
  });
  await page.goto("/affiliates");
  await expect(page.getByText("Last 30 days")).toBeVisible();
  await expect(page.getByText("120", { exact: true })).toBeVisible();
  await expect(page.getByText("10%", { exact: true })).toBeVisible();
  await expect(page.getByText("25%", { exact: true })).toBeVisible();
  await expect(page.getByText("Next payout:")).toBeVisible();
  await expect(page.getByRole("cell", { name: "newsletter" })).toBeVisible();
  await expect(page.getByText(/via newsletter/)).toBeVisible();

  await page.getByLabel("Landing page").selectOption("/pricing");
  await page.getByLabel(/Campaign tag/).fill("newsletter");
  await expect(page.getByLabel("Link to share")).toHaveValue(
    "http://127.0.0.1:4300/pricing?ref=ada-1f2e3d&via=newsletter",
  );

  await page.getByLabel("When I'm paid").uncheck();
  await expect(page.getByText("Email settings saved.")).toBeVisible();
  expect(saved).toEqual({ decisions: true, commissions: true, payouts: false });
  await expect(page.getByLabel("When I'm paid")).not.toBeChecked();
  // A coupon code for a podcast: suggested from the affiliate's code, made,
  // then turned off.
  expect(couponRequests).toEqual([]);
  const coupons = page.getByRole("region", { name: "Coupon codes" });
  await expect(coupons.getByLabel("Your first code")).toHaveValue("ADA20");
  await expect(
    coupons.getByText(
      /Customers type ADA20 at checkout for 20% off for 3 months/,
    ),
  ).toBeVisible();
  await coupons.getByRole("button", { name: "Make code" }).click();
  await expect(coupons.getByText("ADA20 works at checkout now.")).toBeVisible();
  await expect(coupons.getByLabel("Another code")).toHaveAttribute(
    "placeholder",
    "ADAPOD",
  );
  const card = coupons.getByRole("listitem", { name: "ADA20" });
  await expect(
    card.getByText(/20% off for 3 months · 0 customers/),
  ).toBeVisible();
  await card.getByRole("switch", { name: "ADA20 works at checkout" }).click();
  await expect(coupons.getByText("Code turned off.")).toBeVisible();
  await expect(card.getByText("Turned off")).toBeVisible();
  expect(couponRequests).toEqual([
    { method: "POST", body: { code: "ADA20" } },
    { method: "PATCH", body: { active: false } },
  ]);
});

test("an admin reads the program overview, dismisses a flag and sets a custom rate", async ({
  page,
}) => {
  await signedIn(page, "admin");
  await page.route("**/api/admin/overview", (route) =>
    route.fulfill({ status: 503, json: { message: "Not stubbed" } }),
  );
  await page.route("**/api/admin/affiliates/groups", (route) =>
    route.fulfill({ json: { groups: [groupRow()] } }),
  );
  const flag = {
    id: "flag_1",
    kind: "email_match",
    status: "open",
    reason: "The customer's email shares the affiliate's domain, acme.io",
    affiliate: { id: ada.id, name: ada.name },
    organizationId: "org_1",
    organizationName: "Acme",
    order: null,
    raisedAt: "2026-11-20T00:00:00.000Z",
    resolvedAt: null,
    resolvedBy: null,
  };
  let dismissed = false;
  await page.route("**/api/admin/affiliates/overview", (route) =>
    route.fulfill({
      json: {
        days,
        visits: series(300),
        signups: series(30),
        revenue: money(90000),
        commissions: money(18000),
        top: [
          {
            affiliate: { id: ada.id, name: ada.name },
            revenue: [{ currency: "usd", amount: 90000 }],
            customers: 4,
          },
        ],
        applications: 2,
        openFlags: dismissed ? 0 : 1,
        flags: dismissed ? [] : [flag],
        terms,
      },
    }),
  );
  await page.route(`**/api/admin/affiliates/flags/${flag.id}`, (route) => {
    expect(route.request().postDataJSON()).toEqual({ action: "dismiss" });
    dismissed = true;
    return route.fulfill({
      json: {
        ...flag,
        status: "dismissed",
        resolvedAt: "2026-11-28T00:00:00.000Z",
        resolvedBy: { id: "user_e2e", name: "Grace" },
      },
    });
  });
  const approvedAda = {
    ...ada,
    status: "approved",
    code: "ada-1f2e3d",
    link: "http://127.0.0.1:4300/?ref=ada-1f2e3d",
  };
  let rate = {
    commissionPercent: 20,
    commissionMonths: 12 as number | null,
    custom: false,
    source: "program",
    changedAt: null as string | null,
    changedBy: null as { id: string; name: string } | null,
  };
  const detail = () => ({
    affiliate: {
      ...approvedAda,
      commissionPercent: rate.commissionPercent,
      customRate: rate.custom,
    },
    rate,
    rateHistory: rate.custom
      ? [
          {
            id: "change_1",
            rate: { commissionPercent: 30, commissionMonths: null },
            changedAt: rate.changedAt,
            changedBy: rate.changedBy,
          },
        ]
      : [],
    flags: [],
    tags: [],
    links: [],
  });
  await page.route(`**/api/admin/affiliates/${ada.id}`, (route) => {
    expect(route.request().method()).toBe("GET");
    return route.fulfill({ json: detail() });
  });
  await page.route(`**/api/admin/affiliates/${ada.id}/rate`, (route) => {
    expect(route.request().method()).toBe("PUT");
    expect(route.request().postDataJSON()).toEqual({
      rate: { commissionPercent: 30, commissionMonths: null },
    });
    rate = {
      commissionPercent: 30,
      commissionMonths: null,
      custom: true,
      source: "affiliate",
      changedAt: "2026-11-28T10:00:00.000Z",
      changedBy: { id: "user_e2e", name: "Grace" },
    };
    return route.fulfill({ json: detail() });
  });
  // Her podcast code, which an admin can see and turn off.
  await page.route(`**/api/admin/affiliates/${ada.id}/coupons`, (route) =>
    route.fulfill({
      json: {
        coupons: [
          {
            id: "coupon_1",
            code: "ADAPOD",
            discount: { percentOff: 15, months: null },
            active: true,
            customers: 4,
            createdAt: "2026-11-20T00:00:00.000Z",
            deactivatedAt: null,
          },
        ],
        discount: { percentOff: 15, months: null },
        limit: 5,
        available: true,
      },
    }),
  );

  await page.goto("/admin/affiliates");
  // The admin sidebar has an Overview link of its own.
  await expect(
    page
      .getByRole("navigation", { name: "Affiliate admin" })
      .getByRole("link", { name: "Overview" }),
  ).toHaveAttribute("aria-current", "page");
  await expect(page.getByText("Referred revenue")).toBeVisible();
  await expect(page.getByText("$900.00").first()).toBeVisible();
  await expect(page.getByText("2 applications")).toBeVisible();
  await expect(page.getByText(flag.reason)).toBeVisible();
  await page.getByRole("button", { name: /^Dismiss/ }).click();
  await expect(page.getByText("No flags.")).toBeVisible();

  await page.getByRole("link", { name: "Ada" }).click();
  await expect(page).toHaveURL(/tab=affiliates&selected=affiliate_ada/);
  await expect(page.getByText("(the program's terms)")).toBeVisible();
  await page.getByLabel("Percent of each payment").fill("30");
  await page.getByLabel(/Months per customer/).fill("");
  await page.getByRole("button", { name: "Save rate" }).click();
  await expect(page.getByText("Rate saved.")).toBeVisible();
  await expect(page.getByText("(their own)")).toBeVisible();
  await expect(page.getByText(/by Grace/).first()).toBeVisible();
  const card = page
    .getByRole("region", { name: "Coupon codes" })
    .getByRole("listitem", { name: "ADAPOD" });
  await expect(
    card.getByText(/15% off every payment · 4 customers/),
  ).toBeVisible();
  await expect(card.getByRole("switch")).toBeChecked();
});

test("a join link shows the group's terms and applies to that group", async ({
  page,
}) => {
  await signedIn(page, "user");
  await page.route("**/api/affiliates/program?group=creators", (route) =>
    route.fulfill({
      json: {
        terms: { ...terms, commissionPercent: 30 },
        group: {
          slug: "creators",
          name: "Creators",
          description: "For people with an audience.",
          applications: "auto",
        },
        invite: null,
      },
    }),
  );
  await page.route("**/api/affiliates/me", (route) => {
    if (route.request().method() === "POST") {
      expect(route.request().postDataJSON()).toEqual({
        ...application,
        group: "creators",
      });
      return route.fulfill({
        status: 201,
        json: {
          terms: { ...terms, commissionPercent: 30 },
          affiliate: {
            id: ada.id,
            status: "approved",
            code: "ada-1f2e3d",
            link: "http://127.0.0.1:4300/?ref=ada-1f2e3d",
            website: null,
            pitch: application.pitch,
            payoutMethod: "wise",
            payoutDetails: application.payoutDetails,
            appliedAt: ada.appliedAt,
            decidedAt: ada.appliedAt,
            group: { id: "g_creators", slug: "creators", name: "Creators" },
            shortLink: "http://127.0.0.1:4300/r/ada-1f2e3d",
          },
          stats,
          commissions: [],
        },
      });
    }
    return route.fulfill({
      json: { terms, affiliate: null, stats: null, commissions: [] },
    });
  });
  await page.route("**/api/affiliates/me/dashboard", (route) =>
    route.fulfill({ status: 503, json: { message: "Not stubbed" } }),
  );
  await page.goto("/affiliates?group=creators");
  await expect(
    page.getByRole("heading", { name: "Join Creators" }),
  ).toBeVisible();
  await expect(
    page.getByText(
      "You're joining Creators. You're approved as soon as you apply.",
    ),
  ).toBeVisible();
  await expect(
    page.getByText("30% of what each customer you refer pays, after tax."),
  ).toBeVisible();
  await page.getByLabel("How will you share it?").fill(application.pitch);
  await page.getByLabel("Payout method").selectOption("wise");
  await page.getByLabel("Payout details").fill(application.payoutDetails);
  await page.getByRole("button", { name: "Apply to the program" }).click();
  await expect(page.getByText("You're in.")).toBeVisible();
  await expect(page).toHaveURL(/\/affiliates$/);
  await expect(page.getByText("Group: Creators")).toBeVisible();
});

test("an admin makes a group and lands on its own address", async ({
  page,
}) => {
  await signedIn(page, "admin");
  await page.route("**/api/admin/overview", (route) =>
    route.fulfill({ status: 503, json: { message: "Not stubbed" } }),
  );
  const creators = groupRow({
    id: "g_creators",
    slug: "creators",
    name: "Creators",
    isDefault: false,
    members: 0,
    rate: { commissionPercent: 30, commissionMonths: null },
    applications: "auto",
    couponDiscount: { percentOff: 20, months: 3 },
    joinLink: "http://127.0.0.1:4300/affiliates?group=creators",
    effective: {
      commissionPercent: 30,
      commissionMonths: null,
      cookieDays: 60,
    },
  });
  let made = false;
  await page.route("**/api/admin/affiliates/groups", (route) => {
    if (route.request().method() === "POST") {
      expect(route.request().postDataJSON()).toEqual({
        name: "Creators",
        slug: "creators",
        description: "",
        rate: { commissionPercent: 30, commissionMonths: null },
        cookieDays: null,
        applications: "auto",
        landingPath: "/",
        maxLinks: 10,
        couponDiscount: { percentOff: 20, months: 3 },
      });
      made = true;
      return route.fulfill({
        status: 201,
        json: { group: creators, rateHistory: [], members: [] },
      });
    }
    return route.fulfill({
      json: { groups: made ? [groupRow(), creators] : [groupRow()] },
    });
  });
  await page.route("**/api/admin/affiliates/groups/g_creators", (route) =>
    route.fulfill({ json: { group: creators, rateHistory: [], members: [] } }),
  );
  await page.goto("/admin/affiliates?tab=groups");
  await expect(page.getByRole("link", { name: "Groups" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(page.getByRole("link", { name: "Everyone" })).toBeVisible();
  await page.getByLabel("Name", { exact: true }).fill("Creators");
  await page.getByLabel(/Slug/).fill("creators");
  await page.getByLabel(/Its own rate/).check();
  await page.getByLabel("Percent of each payment").fill("30");
  await page.getByLabel(/Months per customer/).fill("");
  await page.getByLabel(/Members can make coupon codes/).check();
  await page.getByLabel("Percent off for the customer").fill("20");
  await page.getByLabel(/Months it lasts/).fill("3");
  await page.getByLabel("How people join").click();
  await page
    .getByRole("option", { name: "Approved on applying", exact: true })
    .click();
  await page.getByRole("button", { name: "Make group" }).click();
  await expect(page).toHaveURL(/tab=groups&group=g_creators/);
  await expect(page.getByRole("heading", { name: "Creators" })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Copy join link" }),
  ).toBeVisible();
  await expect(
    page.getByText(/codes give 20% off for 3 months/).first(),
  ).toBeVisible();
});

test("an admin caps a group's commission and sees why one was cut", async ({
  page,
}) => {
  await signedIn(page, "admin");
  await page.route("**/api/admin/overview", (route) =>
    route.fulfill({ status: 503, json: { message: "Not stubbed" } }),
  );
  const caps = { currency: "gbp", perCustomer: 5000, perMonth: 40000 };
  const partnerGroup = { id: "g_partners", slug: "partners", name: "Partners" };
  let capped = false;
  const partners = () =>
    groupRow({
      ...partnerGroup,
      isDefault: false,
      joinLink: "http://127.0.0.1:4300/affiliates?group=partners",
      caps: capped ? caps : null,
    });
  const member = { ...ada, status: "approved", group: partnerGroup };
  const groupDetail = () => ({
    group: partners(),
    rateHistory: capped
      ? [
          {
            id: "change_caps",
            rate: null,
            caps,
            changedAt: "2026-12-07T10:00:00.000Z",
            changedBy: { id: "user_e2e", name: "Grace" },
          },
        ]
      : [],
    members: [member],
  });
  await page.route("**/api/admin/affiliates/groups", (route) =>
    route.fulfill({ json: { groups: [groupRow(), partners()] } }),
  );
  await page.route("**/api/admin/affiliates/groups/g_partners", (route) => {
    if (route.request().method() === "PATCH") {
      expect(route.request().postDataJSON()).toMatchObject({
        name: "Partners",
        rate: null,
        caps: { perCustomer: 5000, perMonth: 40000 },
      });
      capped = true;
    }
    return route.fulfill({ json: groupDetail() });
  });
  // Ada's page once the cap has cut one of her commissions.
  await page.route(`**/api/admin/affiliates/${ada.id}`, (route) =>
    route.fulfill({
      json: {
        affiliate: {
          ...member,
          code: "ada-1f2e3d",
          link: "http://127.0.0.1:4300/?ref=ada-1f2e3d",
        },
        rate: {
          commissionPercent: 20,
          commissionMonths: 12,
          custom: false,
          source: "group",
          changedAt: null,
          changedBy: null,
        },
        rateHistory: [],
        flags: [],
        tags: [],
        links: [],
        caps,
        capRoom: {
          currency: "gbp",
          month: "2026-12",
          perMonth: { limit: 40000, earned: 6000, left: 34000 },
          customers: [
            {
              customer: { id: "user_kim", name: "Kim" },
              limit: 5000,
              earned: 5000,
              left: 0,
            },
          ],
        },
        capped: [
          {
            ...commission,
            currency: "gbp",
            earned: 1000,
            amount: 1000,
            status: "pending",
            approvedAt: null,
            earnedAt: "2026-12-07T11:00:00.000Z",
            cap: { kind: "customer", limit: 5000, uncapped: 2000 },
          },
        ],
      },
    }),
  );
  await page.route(`**/api/admin/affiliates/${ada.id}/coupons`, (route) =>
    route.fulfill({
      json: { coupons: [], discount: null, limit: 5, available: false },
    }),
  );

  await page.goto("/admin/affiliates?tab=groups&group=g_partners");
  await expect(page.getByRole("heading", { name: "Partners" })).toBeVisible();
  await expect(page.getByLabel(/Cap per referred customer/)).toHaveValue("");
  await expect(page.getByLabel(/Cap per month/)).toHaveValue("");
  await page.getByLabel(/Cap per referred customer/).fill("50");
  await page.getByLabel(/Cap per month/).fill("400");
  await page.getByRole("button", { name: "Save group" }).click();
  await expect(page.getByText("Group saved.")).toBeVisible();
  await expect(
    page.getByText("Capped at £50.00 a customer and £400.00 a month", {
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.getByText(/by Grace/)).toBeVisible();
  await expect(page.getByLabel(/Cap per referred customer/)).toHaveValue(
    "50.00",
  );

  await page.getByRole("link", { name: "Ada", exact: true }).click();
  await expect(page).toHaveURL(/tab=affiliates&selected=affiliate_ada/);
  await expect(
    page.getByText(
      "Partners: capped at £50.00 a customer and £400.00 a month.",
    ),
  ).toBeVisible();
  await expect(
    page.getByText("December 2026: £60.00 earned of £400.00, £340.00 left."),
  ).toBeVisible();
  await expect(
    page.getByText(
      /This customer's limit of £50.00 was reached; it would have been £20.00/,
    ),
  ).toBeVisible();
});
