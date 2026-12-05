import { type Page as BrowserPage, expect, test } from "@playwright/test";
import { siteTemplate, templateContent } from "@repo/contracts";

// Plan prices on site pages come from billing.ts when the page renders, so a
// page saved with old prices still shows today's. The API is stubbed with
// the template's pages; the second pricing page is one installed before
// per-seat billing: Team at "$49" a month with "25 seats" and no plan id.
const now = "2026-11-29T10:00:00.000Z";
const shots = process.env.PLAN_PRICES_SHOTS;

type Content = Record<
  string,
  { type: { resolvedName: string }; props: Record<string, unknown> }
>;

function stored(slug: string, change?: (content: Content) => void) {
  const page = siteTemplate.find((entry) => entry.slug === slug);
  if (!page) throw new Error(`No template page ${slug}`);
  const content = structuredClone(templateContent(page)) as Content;
  change?.(content);
  return {
    slug: page.slug,
    title: page.title,
    description: page.description,
    content,
    publishedAt: now,
  };
}

const block = (content: Content, name: string) => {
  const found = Object.values(content).find(
    (node) => node.type.resolvedName === name,
  );
  if (!found) throw new Error(`No ${name} block`);
  return found;
};

function beforePerSeat(content: Content) {
  const cards = block(content, "PricingPlans").props.plans as Record<
    string,
    unknown
  >[];
  for (const card of cards) delete card.plan;
  Object.assign(cards[2] as object, {
    price: "$49",
    unit: "/month",
    features: [
      { text: "25 seats" },
      { text: "Unlimited projects" },
      { text: "API access" },
      { text: "Priority support" },
      { text: "Audit log" },
    ],
  });
}

async function publicSite(
  page: BrowserPage,
  pages: Record<string, unknown>,
  // The plans checkout sells yearly (GET /api/billing/plans).
  yearly: string[] = ["pro", "team"],
) {
  await page.route("**/api/**", (route) =>
    route.fulfill({ status: 404, json: { error: { code: "NOT_FOUND" } } }),
  );
  await page.route("**/api/billing/plans", (route) =>
    route.fulfill({ json: { yearly } }),
  );
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ contentType: "application/json", body: "null" }),
  );
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) => {
      const path = new URL(route.request().url()).searchParams.get("path");
      const found = pages[path ?? ""];
      return found
        ? route.fulfill({
            json: {
              page: found,
              header: stored("site-header"),
              footer: stored("site-footer"),
              experiments: [],
            },
          })
        : route.fulfill({ status: 404, json: { message: "No page" } });
    },
  );
}

const teamCard = (page: BrowserPage) =>
  page.locator(".pages-price-card").filter({
    has: page.getByRole("heading", { name: "Team", exact: true }),
  });

for (const [label, change] of [
  ["as the template writes it", undefined],
  ["saved before per-seat billing, without plan ids", beforePerSeat],
] as const) {
  test(`the pricing page shows Team at £8 a seat, ${label}`, async ({
    page,
    isMobile,
  }) => {
    await publicSite(page, { "/pricing": stored("pricing", change) });
    await page.goto("/pricing");
    const team = teamCard(page);
    await expect(team).toContainText("£8");
    await expect(team).toContainText("/seat/month");
    await expect(team).toContainText("Billed per seat, up to 100");
    await expect(team).not.toContainText("$49");
    await expect(team).not.toContainText("25 seats");
    await expect(page.locator("body")).not.toContainText("{plan");
    if (shots && change) {
      await team.scrollIntoViewIfNeeded();
      await page.waitForTimeout(800);
      await page.screenshot({
        path: `${shots}/pricing-${isMobile ? "mobile" : "desktop"}.png`,
      });
    }
  });
}

test("the pricing page shows each plan monthly or yearly, with the saving", async ({
  page,
}) => {
  await publicSite(page, { "/pricing": stored("pricing") });
  await page.goto("/pricing");
  const prices = page.getByRole("group", { name: "Prices" });
  const yearly = prices.getByRole("radio", { name: "Yearly" });
  await expect(prices.getByRole("radio", { name: "Monthly" })).toBeChecked();
  const team = teamCard(page);
  await expect(team).toContainText("/seat/month");
  await expect(team).not.toContainText("Save");
  await yearly.click();
  await expect(yearly).toBeChecked();
  await expect(team).toContainText("£80");
  await expect(team).toContainText("/seat/year");
  await expect(team).toContainText("Save 16%");
  const pro = page.locator(".pages-price-card").filter({
    has: page.getByRole("heading", { name: "Pro", exact: true }),
  });
  await expect(pro).toContainText("£150");
  await expect(pro).toContainText("/year");
  // Free has no year to pay for.
  const free = page.locator(".pages-price-card").filter({
    has: page.getByRole("heading", { name: "Free", exact: true }),
  });
  await expect(free).toContainText("/month");
  await expect(free).not.toContainText("Save");
  // Cards that show no billing plan have no year to switch to.
  await publicSite(page, {
    "/pricing": stored("pricing", (content) => {
      const cards = block(content, "PricingPlans").props.plans as Record<
        string,
        unknown
      >[];
      for (const card of cards) card.plan = "none";
    }),
  });
  await page.goto("/pricing");
  await expect(teamCard(page)).toBeVisible();
  await expect(page.getByRole("radio", { name: "Yearly" })).toHaveCount(0);
  // Nor while checkout has no yearly price to charge, labels or not.
  await publicSite(page, { "/pricing": stored("pricing") }, []);
  await page.goto("/pricing");
  await expect(teamCard(page)).toContainText("/seat/month");
  await expect(page.getByRole("radio", { name: "Yearly" })).toHaveCount(0);
  await expect(page.locator(".pages-price-card").first()).toBeVisible();
  await expect(page.locator("body")).not.toContainText("/year");
  await expect(page.locator("body")).not.toContainText("Save 16%");
});

test("the pricing FAQ names billing's prices", async ({ page }) => {
  await publicSite(page, { "/pricing": stored("pricing") });
  await page.goto("/pricing");
  await page
    .getByRole("button", { name: "Which plans does billing come with?" })
    .click();
  await expect(
    page.getByText(
      "Free at £0, Pro at £15 a month and Team at £8 a seat a month, as an example.",
    ),
  ).toBeVisible();
  await expect(page.locator("body")).not.toContainText("{plan");
});

test("the editor shows a pricing card's billing fields as set by billing", async ({
  page,
  isMobile,
}) => {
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
  const source = stored("pricing", beforePerSeat);
  const pricing = Object.entries(source.content).find(
    ([, node]) => node.type.resolvedName === "PricingPlans",
  );
  if (!pricing) throw new Error("No pricing block");
  // Just the pricing section, so the editor needs no other API.
  const content = {
    ROOT: { ...source.content.ROOT, nodes: [pricing[0]] },
    [pricing[0]]: pricing[1],
  };
  const draft = {
    id: "page_1",
    slug: "pricing",
    title: "Pricing",
    description: "",
    status: "draft",
    hasUnpublishedChanges: true,
    publishedAt: null,
    updatedAt: now,
    updatedBy: "user_e2e",
    content,
  };
  await page.route("**/api/admin/pages", (route) =>
    route.fulfill({ json: { pages: [] } }),
  );
  await page.route(`**/api/admin/pages/${draft.id}`, (route) =>
    route.fulfill({ json: draft }),
  );

  await page.goto(`/admin/pages/${draft.id}/edit`);
  const team = teamCard(page);
  const price = team.locator("[data-bound]").first();
  await expect(price).toHaveText("£8");
  await expect(team.locator("[data-bound]").nth(1)).toHaveText("/seat/month");
  await expect(team).toContainText("Billed per seat, up to 100");
  // Billing's text can't be typed over on the canvas.
  await price.dblclick();
  await expect(team.locator("[contenteditable]")).toHaveCount(0);
  // The card's own words still edit in place.
  await team.getByRole("heading", { name: "Team" }).dblclick();
  await expect(team.locator("[contenteditable]")).toHaveCount(1);
  await page.keyboard.press("Escape");

  if (isMobile) {
    if (shots) {
      await price.scrollIntoViewIfNeeded();
      await page.waitForTimeout(800);
      await page.screenshot({ path: `${shots}/editor-mobile.png` });
    }
    return;
  }
  // The Style panel shows the same fields read-only, with where they're from.
  await team.getByRole("heading", { name: "Team" }).click();
  await page.getByRole("button", { name: "Team", exact: true }).click();
  const priceField = page.getByLabel("Price", { exact: true });
  await expect(priceField).toHaveValue("£8");
  await expect(priceField).toHaveAttribute("readonly", "");
  await expect(page.getByLabel("Per", { exact: true })).toHaveValue(
    "/seat/month",
  );
  await expect(page.getByText("From billing.ts").first()).toBeVisible();
  await expect(page.getByLabel("Name", { exact: true })).not.toHaveAttribute(
    "readonly",
  );
  await expect(
    page.getByRole("button", { name: /Billed per seat/ }),
  ).toBeVisible();
  if (shots) {
    await page.waitForTimeout(800);
    await page.screenshot({ path: `${shots}/editor-desktop.png` });
  }
});
