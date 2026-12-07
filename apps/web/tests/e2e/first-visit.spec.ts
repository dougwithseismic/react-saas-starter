import { expect, type Page, test } from "@playwright/test";
import {
  showcaseFormIds,
  showcaseForms,
  siteTemplate,
  starterCode,
  templateContent,
} from "@repo/contracts";
import { stubShell } from "./shell";

// A first visit, against a stubbed API: the cookie banner clear of the
// home hero's buttons, Get started ending at a real next step, the old
// /login and /signup addresses, and a new account's first screen.
const now = "2026-12-07T10:00:00.000Z";
const shots = process.env.LS_SHOTS;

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

/** The public site with the template's pages, signed out. */
async function publicSite(
  page: Page,
  { asking = false }: { asking?: boolean } = {},
) {
  await page.route("**/api/**", (route) =>
    route.fulfill({ status: 404, json: { error: { code: "NOT_FOUND" } } }),
  );
  await page.route("**/api/events", (route) => route.fulfill({ status: 204 }));
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ contentType: "application/json", body: "null" }),
  );
  await page.route("**/api/site/consent", (route) =>
    route.fulfill({
      json: asking
        ? { mode: "opt-in", regional: false, required: true }
        : { mode: "off", regional: false, required: false },
    }),
  );
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) => {
      const path = new URL(route.request().url()).searchParams.get("path");
      const slug = path === "/" ? "home" : path?.slice(1);
      const found = siteTemplate.some((entry) => entry.slug === slug);
      return found && slug
        ? route.fulfill({
            json: {
              page: stored(slug),
              header: stored("site-header"),
              footer: stored("site-footer"),
              experiments: [],
            },
          })
        : route.fulfill({ status: 404, json: { message: "No page" } });
    },
  );
  const form = showcaseForms.find(
    (item) => item.id === showcaseFormIds.getStarted,
  );
  if (!form) throw new Error("No Get started form");
  await page.route(`**/api/forms/${form.id}`, (route) =>
    route.fulfill({
      json: {
        id: form.id,
        slug: form.slug,
        status: "live",
        definition: form.definition,
        turnstileSiteKey: null,
      },
    }),
  );
  await page.route(`**/api/forms/${form.id}/submissions`, (route) =>
    route.fulfill({ json: { ok: true, id: "sub_1" } }),
  );
}

const shoot = async (
  page: Page,
  name: string,
  isMobile: boolean,
  fullPage = false,
) => {
  if (!shots) return;
  await page.waitForTimeout(600);
  await page.screenshot({
    path: `${shots}/${name}-${isMobile ? "390" : "desktop"}.png`,
    fullPage,
  });
};

const overlaps = (
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
) =>
  a.x < b.x + b.width &&
  b.x < a.x + a.width &&
  a.y < b.y + b.height &&
  b.y < a.y + a.height;

test("the cookie banner leaves the hero's Get the code and Open the demo clear", async ({
  page,
  isMobile,
}) => {
  await publicSite(page, { asking: true });
  await page.goto("/");
  const banner = page.getByRole("region", { name: "Cookies" });
  await expect(banner).toBeVisible();
  // The hero's own buttons (PRD 133), not the header's links of the same name.
  const hero = page.locator(".os-hero").first();
  const code = hero.getByRole("link", { name: "Get the code" });
  const demo = hero.getByRole("link", { name: "Open the demo" });
  await expect(code).toBeVisible();
  await expect(demo).toBeVisible();
  await shoot(page, "home-cookie-banner", isMobile);
  // On a phone it's a bar along the foot of the screen.
  if (isMobile) return;
  const box = await banner.boundingBox();
  for (const button of [code, demo]) {
    const other = await button.boundingBox();
    expect(box && other && overlaps(box, other)).toBe(false);
  }
});

test("Get started ends at a next step that fits the answers", async ({
  page,
  isMobile,
}) => {
  // Four answers, each a fresh load of the page: 20 seconds alone, more
  // beside other workers.
  test.slow();
  await publicSite(page);
  await page.route("https://github.com/**", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<title>Code</title><h1>The code</h1>",
    }),
  );
  await page.goto("/get-started");
  // The form's title is the page's.
  await expect(
    page.getByRole("heading", { level: 1, name: "What are you building?" }),
  ).toBeVisible();
  await shoot(page, "get-started", isMobile);
  const answer = async (building: string, stage: string) => {
    await page.getByRole("radio", { name: building }).check();
    await page.getByRole("button", { name: "Next" }).click();
    await page.getByRole("radio", { name: stage }).check();
    await page.getByRole("button", { name: "Show me where to start" }).click();
  };
  // The starter is free: building or selling, the code.
  await answer("A shop or digital products", "Already selling");
  await expect(page).toHaveURL(starterCode);
  await page.goto("/get-started");
  await answer("A SaaS product", "Building it now");
  await expect(page).toHaveURL(starterCode);
  // Still an idea: the read-only demo, to look around first.
  await page.goto("/get-started");
  await answer("A newsletter or content site", "Still an idea");
  await expect(page).toHaveURL("/sign-in?demo=1");
  // An idea for a course or a membership: an account, to try the
  // community and courses as a member.
  await page.goto("/get-started");
  await answer("A course or a membership", "Still an idea");
  // Plain sign-up: a new account isn't told "Back to where you were".
  await expect(page).toHaveURL("/sign-up");
});

test("/login and /signup go to sign-in and sign-up, the rest of the address kept", async ({
  page,
}) => {
  await publicSite(page);
  await page.goto("/login?redirect=%2Fcourses");
  await expect(page).toHaveURL("/sign-in?redirect=%2Fcourses");
  await expect(
    page.getByRole("button", { name: "Sign in", exact: true }),
  ).toBeVisible();
  await page.goto("/signup");
  await expect(page).toHaveURL("/sign-up");
  await expect(
    page.getByRole("button", { name: "Create account" }),
  ).toBeVisible();
});

test("a page published at /signup before it was reserved keeps answering there", async ({
  page,
}) => {
  await publicSite(page);
  await page.route(
    (url) =>
      url.pathname === "/api/pages" &&
      url.searchParams.get("path") === "/signup",
    (route) =>
      route.fulfill({
        json: {
          page: {
            ...stored("pricing"),
            slug: "signup",
            title: "Our old sign-up offer",
          },
          header: stored("site-header"),
          footer: stored("site-footer"),
          experiments: [],
        },
      }),
  );
  await page.goto("/signup");
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "Free. The code is on GitHub",
    }),
  ).toBeVisible();
  await expect(page).toHaveURL("/signup");
  // /login holds no page, so it still moves on.
  await page.goto("/login");
  await expect(page).toHaveURL("/sign-in");
});

const org = { id: "org_new", name: "Ada's team" };
/** Billing off for the workspace: no Stripe keys on this site. */
const billingOff = {
  enabled: false,
  organization: org,
  canManage: true,
  plan: "free",
  entitlements: { seats: 1, projects: 3, features: [] },
  subscription: null,
  paymentFailed: false,
  hasBillingAccount: false,
  trialAvailable: true,
  purchasable: [],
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

/**
 * A new account, signed in, in its workspace unless it has none. `samples`
 * is the starter's demo (DEMO_EMAIL set on the server).
 */
async function member(page: Page, { workspace = true, samples = true } = {}) {
  await page.route("**/api/**", (route) =>
    route.fulfill({ status: 404, json: { error: { code: "NOT_FOUND" } } }),
  );
  await stubShell(page, workspace ? [org] : []);
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({
      json: {
        session: {
          id: "session_new",
          userId: "user_new",
          activeOrganizationId: workspace ? org.id : null,
          expiresAt: "2027-01-01T00:00:00.000Z",
          createdAt: now,
          updatedAt: now,
        },
        user: {
          id: "user_new",
          name: "Ada",
          email: "ada@example.com",
          emailVerified: true,
          onboardedAt: now,
          role: "user",
          createdAt: now,
          updatedAt: now,
        },
      },
    }),
  );
  await page.route("**/api/billing/plans", (route) =>
    route.fulfill({ json: { sold: [], yearly: [], samples } }),
  );
}

const planCard = (page: Page) =>
  page.locator("[data-slot=card]").filter({
    has: page.getByText("Plan", { exact: true }),
  });

test("a new account's dashboard says what they can do here, with links", async ({
  page,
  isMobile,
}) => {
  await member(page);
  await page.route(`**/api/organizations/${org.id}/billing`, (route) =>
    route.fulfill({ json: billingOff }),
  );
  await page.goto("/dashboard");
  // A member's home: the community, courses, purchases and account.
  const card = page.locator("[data-slot=card]").filter({
    has: page.getByText("What you can do here", { exact: true }),
  });
  await expect(card).toBeVisible();
  const opens = [
    [/^Community/, /^\/community/],
    [/^Courses/, "/courses"],
    [/^Purchases/, "/account?tab=orders"],
    [/^Account/, "/account"],
  ] as const;
  await expect(card.getByRole("link")).toHaveCount(opens.length);
  for (const [name, href] of opens)
    await expect(card.getByRole("link", { name })).toHaveAttribute(
      "href",
      href,
    );
  // The starter is free: a small card offers its code.
  const code = page.locator("[data-slot=card]").filter({
    has: page.getByText("Want this for your own product?", { exact: true }),
  });
  await expect(
    code.getByRole("link", { name: "Get the code" }),
  ).toHaveAttribute("href", starterCode);
  // Billing off: the plan card says why, in a member's words.
  await expect(
    planCard(page).getByText("Payments aren't connected yet"),
  ).toBeVisible();
  await shoot(page, "dashboard", isMobile, true);
});

test("a buyer's own product leaves the code card out", async ({ page }) => {
  await member(page, { samples: false });
  await page.route(`**/api/organizations/${org.id}/billing`, (route) =>
    route.fulfill({ json: billingOff }),
  );
  const plans = page.waitForResponse("**/api/billing/plans");
  await page.goto("/dashboard");
  await plans;
  await expect(
    page.getByText("What you can do here", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Want this for your own product?")).toHaveCount(
    0,
  );
});

test("the Plan card says payments aren't connected only when Billing says so", async ({
  page,
  isMobile,
}) => {
  // A failed load is its own state, with a way to try again.
  await member(page);
  let fails = true;
  await page.route(`**/api/organizations/${org.id}/billing`, (route) =>
    fails
      ? route.fulfill({ status: 500, json: { error: { message: "Down" } } })
      : route.fulfill({ json: billingOff }),
  );
  await page.goto("/dashboard");
  const card = planCard(page);
  await expect(card.getByText("The plan couldn't load")).toBeVisible();
  await expect(card.getByText("Payments aren't connected yet")).toHaveCount(0);
  await shoot(page, "dashboard-plan-error", isMobile);
  fails = false;
  await card.getByRole("button", { name: "Try again" }).click();
  await expect(card.getByText("Payments aren't connected yet")).toBeVisible();
});

test("with no workspace, the Plan card offers one, not a payments notice", async ({
  page,
}) => {
  await member(page, { workspace: false });
  await page.goto("/dashboard");
  const card = planCard(page);
  await expect(card.getByText("No workspace yet")).toBeVisible();
  await expect(card.getByText("A plan belongs to a workspace.")).toBeVisible();
  await expect(card.getByText("Payments aren't connected yet")).toHaveCount(0);
  await card.getByRole("button", { name: "Create a workspace" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
});
