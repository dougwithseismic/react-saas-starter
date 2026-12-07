import { expect, type Page, test } from "@playwright/test";
import { siteTemplate, templateContent } from "@repo/contracts";

// A pricing card's plan, kept through sign-up to checkout (PRD 125): the
// card's button goes to Billing with the plan and the period it showed,
// signing up first when signed out (or in the read-only demo account), and
// Billing opens that checkout because this tab's own flow asked; a link from
// anywhere else asks first. The API and Stripe are stubbed: the server side
// is billing-yearly.test.ts.
const now = "2026-12-07T10:00:00.000Z";
const shots = process.env.LS_SHOTS;
const org = { id: "org_buyer", name: "Ada's team", slug: "adas-team" };
const bothPrices = ["pro", "team"].flatMap((plan) =>
  ["month", "year"].map((interval) => ({ plan, interval })),
);

function stored(slug: string) {
  const page = siteTemplate.find((entry) => entry.slug === slug);
  if (!page) throw new Error(`No template page ${slug}`);
  return {
    slug: page.slug,
    title: page.title,
    description: page.description,
    content: structuredClone(templateContent(page)),
    publishedAt: now,
  };
}

const user = (onboarded: boolean, role = "user") => ({
  id: "user_buyer",
  name: "Ada",
  email: "ada@example.com",
  emailVerified: false,
  onboardedAt: onboarded ? now : null,
  role,
  createdAt: now,
  updatedAt: now,
});

/**
 * The public site with the template's pricing page, sign-up, onboarding's
 * workspace step and Billing. `selling` is false for a site without Stripe
 * keys: checkout sells nothing and Billing says payments are off. `samples`
 * is the starter's demo (DEMO_EMAIL set on the server); a buyer's own copy
 * has it off.
 */
async function site(page: Page, { selling = true, samples = true } = {}) {
  const state = {
    signedIn: false,
    onboarded: false,
    role: "user",
    workspaces: [] as string[],
    checkouts: [] as unknown[],
  };
  await page.route("**/api/**", (route) =>
    route.fulfill({ status: 404, json: { error: { code: "NOT_FOUND" } } }),
  );
  await page.route("**/api/site/consent", (route) =>
    route.fulfill({ json: { mode: "off", regional: false, required: false } }),
  );
  await page.route("**/api/auth-methods", (route) =>
    route.fulfill({
      json: {
        magicLink: false,
        passkey: false,
        twoFactor: false,
        social: [],
        emailVerification: false,
        passwordReset: true,
      },
    }),
  );
  await page.route("**/api/auth/get-session*", (route) =>
    state.signedIn
      ? route.fulfill({
          json: {
            session: {
              id: "session_buyer",
              userId: "user_buyer",
              activeOrganizationId: state.workspaces.length ? org.id : null,
              expiresAt: "2027-01-01T00:00:00.000Z",
              createdAt: now,
              updatedAt: now,
            },
            user: user(state.onboarded, state.role),
          },
        })
      : route.fulfill({ contentType: "application/json", body: "null" }),
  );
  await page.route("**/api/auth/sign-up/email", (route) => {
    state.signedIn = true;
    return route.fulfill({ json: { token: null, user: user(false) } });
  });
  await page.route("**/api/auth/update-user", (route) => {
    state.onboarded = true;
    return route.fulfill({ json: { status: true } });
  });
  const workspace = () => ({
    ...org,
    logo: null,
    metadata: null,
    createdAt: now,
  });
  const listed = () => (state.workspaces.length ? [workspace()] : []);
  await page.route("**/api/auth/organization/list", (route) =>
    route.fulfill({ json: listed() }),
  );
  await page.route("**/api/auth/organization/list?*", (route) =>
    route.fulfill({ json: listed() }),
  );
  await page.route("**/api/auth/organization/list-user-invitations*", (route) =>
    route.fulfill({ json: [] }),
  );
  await page.route("**/api/auth/organization/get-full-organization*", (route) =>
    route.fulfill({
      json: state.workspaces.length
        ? { ...workspace(), members: [], invitations: [] }
        : null,
    }),
  );
  await page.route("**/api/auth/organization/check-slug", (route) =>
    route.fulfill({ json: { status: true } }),
  );
  await page.route("**/api/auth/organization/create", (route) => {
    const { name } = route.request().postDataJSON() as { name: string };
    state.workspaces.push(name);
    return route.fulfill({ json: { ...workspace(), members: [] } });
  });
  await page.route("**/api/auth/organization/set-active", (route) =>
    route.fulfill({ json: workspace() }),
  );
  await page.route("**/api/auth/list-sessions*", (route) =>
    route.fulfill({ json: [] }),
  );
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) => {
      const path = new URL(route.request().url()).searchParams.get("path");
      return path === "/pricing"
        ? route.fulfill({
            json: {
              page: stored("pricing"),
              header: stored("site-header"),
              footer: stored("site-footer"),
              experiments: [],
            },
          })
        : route.fulfill({ status: 404, json: { message: "No page" } });
    },
  );
  await page.route("**/api/billing/plans", (route) =>
    route.fulfill({
      json: selling
        ? { sold: ["pro", "team"], yearly: ["pro", "team"], samples }
        : { sold: [], yearly: [], samples },
    }),
  );
  const billing = `**/api/organizations/${org.id}/billing`;
  await page.route(billing, (route) =>
    route.fulfill({
      json: {
        enabled: selling,
        organization: { id: org.id, name: org.name },
        canManage: true,
        plan: "free",
        entitlements: { seats: 1, projects: 3, features: [] },
        subscription: null,
        paymentFailed: false,
        hasBillingAccount: false,
        trialAvailable: true,
        purchasable: selling ? ["pro", "team"] : [],
        checkoutPrices: selling ? bothPrices : [],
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
      },
    }),
  );
  await page.route(`${billing}/invoices`, (route) =>
    route.fulfill({ json: { invoices: [] } }),
  );
  await page.route(`${billing}/checkout`, (route) => {
    state.checkouts.push(route.request().postDataJSON());
    return route.fulfill({
      json: { url: "https://checkout.stripe.com/c/pay/cs_test_pricing" },
    });
  });
  await page.route("https://checkout.stripe.com/**", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<title>Checkout</title><h1>Stripe Checkout</h1>",
    }),
  );
  return state;
}

const card = (page: Page, name: string) =>
  page.locator(".pages-price-card").filter({
    has: page.getByRole("heading", { name, exact: true }),
  });

const shoot = async (page: Page, name: string, isMobile: boolean) => {
  if (!shots) return;
  await page.waitForTimeout(600);
  await page.screenshot({
    path: `${shots}/${name}-${isMobile ? "390" : "desktop"}.png`,
  });
};

test("signed out, Yearly on a pricing card is kept through sign-up to checkout", async ({
  page,
  isMobile,
}) => {
  const state = await site(page);
  await page.goto("/pricing");
  await page
    .getByRole("group", { name: "Prices" })
    .getByRole("radio", { name: "Yearly" })
    .click();
  const button = card(page, "Pro").locator(".pages-block-btn").first();
  const billing = "/organisation/billing?plan=pro&interval=year";
  await expect(button).toHaveAttribute(
    "href",
    `/sign-up?redirect=${encodeURIComponent(billing)}`,
  );
  await button.click();

  // Sign-up names the plan and the period, and says it's the demo's
  // sample: the visitor isn't paying for the starter.
  await expect(page).toHaveURL(/\/sign-up\?/);
  await expect(
    page.getByRole("heading", { name: "Create your account to try Pro" }),
  ).toBeVisible();
  await expect(
    page.getByText(
      "Sample plan: this is how your customers would subscribe. Your account comes first, then checkout for Pro, billed yearly.",
    ),
  ).toBeVisible();
  await shoot(page, "pricing-sign-up", isMobile);
  await page.getByLabel("Name").fill("Ada");
  await page.getByLabel("Email", { exact: true }).fill("ada@example.com");
  await page
    .getByLabel("Password", { exact: true })
    .fill("a long passphrase of words");
  await page.getByRole("button", { name: "Create account" }).click();

  // Onboarding is only the workspace checkout bills, then Billing.
  await expect(page).toHaveURL(/\/onboarding/);
  expect(new URL(page.url()).searchParams.get("redirect")).toBe(billing);
  await expect(
    page.getByRole("heading", { name: "Name your workspace" }),
  ).toBeVisible();
  await expect(
    page.getByText(
      "Sample plan: this is how your customers would subscribe. A plan is billed to a workspace",
    ),
  ).toBeVisible();
  await page.getByRole("button", { name: "Continue to checkout" }).click();

  // Billing opens the yearly checkout at once.
  await expect(page).toHaveURL(/^https:\/\/checkout\.stripe\.com\//);
  expect(state.workspaces).toEqual(["Ada's team"]);
  expect(state.checkouts).toEqual([{ plan: "pro", interval: "year" }]);
});

test("signed in, Yearly on a pricing card goes straight to its checkout", async ({
  page,
}) => {
  const state = await site(page);
  state.signedIn = true;
  state.onboarded = true;
  state.workspaces.push(org.name);
  await page.goto("/pricing");
  await page
    .getByRole("group", { name: "Prices" })
    .getByRole("radio", { name: "Yearly" })
    .click();
  const button = card(page, "Team").locator(".pages-block-btn").first();
  await expect(button).toHaveAttribute(
    "href",
    "/organisation/billing?plan=team&interval=year",
  );
  await button.click();
  await expect(page).toHaveURL(/^https:\/\/checkout\.stripe\.com\//);
  expect(state.checkouts).toEqual([{ plan: "team", interval: "year" }]);

  // Monthly stays monthly.
  await page.goto("/pricing");
  await card(page, "Pro").locator(".pages-block-btn").first().click();
  await expect(page).toHaveURL(/^https:\/\/checkout\.stripe\.com\//);
  expect(state.checkouts.at(-1)).toEqual({ plan: "pro", interval: "month" });
});

test("without payments, the plan waits in Billing, picked, with why", async ({
  page,
  isMobile,
}) => {
  const state = await site(page, { selling: false });
  await page.goto("/pricing");
  const button = card(page, "Pro").locator(".pages-block-btn").first();
  await expect(button).toHaveAttribute(
    "href",
    `/sign-up?redirect=${encodeURIComponent("/organisation/billing?plan=pro")}`,
  );
  await button.click();
  await expect(
    page.getByText(
      "Your account comes first, then Billing, with Pro picked. Payments aren't connected here yet, so nothing is charged.",
    ),
  ).toBeVisible();
  await expect(page.getByText("Checkout is the next step")).toHaveCount(0);
  await page.getByLabel("Name").fill("Ada");
  await page.getByLabel("Email", { exact: true }).fill("ada@example.com");
  await page
    .getByLabel("Password", { exact: true })
    .fill("a long passphrase of words");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(
    page.getByRole("heading", { name: "Name your workspace" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Continue to Billing" }).click();

  await expect(page).toHaveURL(/\/organisation\/billing/);
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: "You picked Pro." })
      .filter({ hasText: "Payments aren't connected on this site yet" }),
  ).toBeVisible();
  // The plan leaves the address, so a reload doesn't pick it again.
  await expect(page).not.toHaveURL(/[?&]plan=/);
  expect(state.checkouts).toEqual([]);
  // The plans are the demo's samples, and Billing says so over them.
  await expect(
    page.getByText("Sample plans: this is how your customers would subscribe."),
  ).toBeVisible();
  await shoot(page, "billing-picked", isMobile);
});

test("a link to a plan's checkout from anywhere else asks first, naming the plan and the workspace", async ({
  page,
  isMobile,
}) => {
  const state = await site(page);
  state.signedIn = true;
  state.onboarded = true;
  state.workspaces.push(org.name);
  // An emailed or bookmarked address: no card or workspace step in this tab.
  await page.goto(
    `/organisation/billing?plan=pro&interval=year&organisationId=${org.id}`,
  );
  const go = page.getByRole("button", {
    name: "Continue to checkout: Pro, billed yearly, for Ada's team",
  });
  await expect(go).toBeVisible();
  await expect(page.getByText("You picked Pro, billed yearly.")).toBeVisible();
  await expect(page).not.toHaveURL(/[?&]plan=/);
  expect(state.checkouts).toEqual([]);
  await shoot(page, "billing-asks", isMobile);
  await go.click();
  await expect(page).toHaveURL(/^https:\/\/checkout\.stripe\.com\//);
  expect(state.checkouts).toEqual([{ plan: "pro", interval: "year" }]);
});

test("the read-only demo account picks a plan: sign-up, with the plan kept, and never checkout", async ({
  page,
}) => {
  const state = await site(page);
  state.signedIn = true;
  state.onboarded = true;
  state.role = "viewer";
  state.workspaces.push(org.name);
  const session = page.waitForResponse("**/api/auth/get-session*");
  await page.goto("/pricing");
  await session;
  await page
    .getByRole("group", { name: "Prices" })
    .getByRole("radio", { name: "Yearly" })
    .click();
  const billing = "/organisation/billing?plan=pro&interval=year";
  const button = card(page, "Pro").locator(".pages-block-btn").first();
  await expect(button).toHaveAttribute(
    "href",
    `/sign-up?redirect=${encodeURIComponent(billing)}`,
  );
  await button.click();
  await expect(page).toHaveURL(/\/sign-up\?/);
  await expect(
    page.getByRole("heading", { name: "Create your account to try Pro" }),
  ).toBeVisible();

  // Even with the card's mark in this tab, Billing never opens a checkout
  // for the demo account: it says why.
  await page.goto(billing);
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: "You picked Pro, billed yearly." })
      .filter({ hasText: "The demo account is read-only" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /^Continue to checkout/ }),
  ).toHaveCount(0);
  expect(state.checkouts).toEqual([]);
});

test("a buyer's own product says nothing of sample plans", async ({ page }) => {
  await site(page, { samples: false });
  // The plans answer, read before the words are checked.
  const plans = page.waitForResponse("**/api/billing/plans");
  await page.goto("/pricing");
  await plans;
  await card(page, "Pro").locator(".pages-block-btn").first().click();
  await expect(
    page.getByRole("heading", { name: "Create your account to start Pro" }),
  ).toBeVisible();
  await expect(
    page.getByText("Your account comes first, then checkout for Pro."),
  ).toBeVisible();
  await expect(page.getByText(/sample plan/i)).toHaveCount(0);
});
