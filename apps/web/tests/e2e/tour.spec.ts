import { type Page as BrowserPage, expect, test } from "@playwright/test";
import { sampleTour, starterPageContent } from "@repo/contracts";
import { stubShell } from "./shell";

// The demo tour (PRD 56). The API is stubbed: these runs prove the tour's
// steps, keys and URL. The sample data it shows is seeded and tested against
// a database in apps/server.
const now = "2026-11-29T10:00:00.000Z";
const runtimeErrors = new WeakMap<BrowserPage, string[]>();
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

const demo = {
  id: "user_demo",
  name: "Demo",
  email: "demo@example.com",
  emailVerified: true,
  onboardedAt: "2026-01-01T00:00:00.000Z",
  role: "viewer",
  createdAt: now,
  updatedAt: now,
};

const home = {
  id: "page_home",
  slug: "home",
  title: "Home",
  status: "published",
  hasUnpublishedChanges: false,
  publishedAt: now,
  updatedAt: now,
  updatedBy: null,
};

const sampleTest = {
  id: sampleTour.experimentId,
  name: "Sample: Shorter hero headline",
  kind: "page",
  status: "completed",
  allocation: "split",
  reward: "conversions",
  context: null,
  goal: { type: "events", match: "any", events: [{ name: "account.created" }] },
  pageId: home.id,
  pageSlug: home.slug,
  pageTitle: home.title,
  variantCount: 2,
  visitors: 2240,
  conversions: 80,
  winnerVariantId: null,
  startedAt: "2026-11-12T07:00:00.000Z",
  endedAt: "2026-11-26T07:00:00.000Z",
  startsAt: null,
  endsAt: null,
  createdAt: "2026-11-12T07:00:00.000Z",
  updatedAt: "2026-11-26T07:00:00.000Z",
};

const results = {
  experimentId: sampleTour.experimentId,
  variants: [
    {
      variantId: sampleTour.controlVariantId,
      key: "a",
      name: "Control",
      visitors: 1120,
      conversions: 35,
      rate: 0.031,
      low: 0.022,
      high: 0.043,
      uplift: null,
      beatControl: null,
      best: 0.1,
      share: 0.5,
    },
    {
      variantId: sampleTour.variantId,
      key: "b",
      name: "New headline",
      visitors: 1120,
      conversions: 45,
      rate: 0.04,
      low: 0.03,
      high: 0.053,
      uplift: 0.29,
      beatControl: 0.9,
      best: 0.9,
      share: 0.5,
    },
  ],
  daily: ["2026-11-12", "2026-11-13"].flatMap((date) => [
    {
      date,
      variantId: sampleTour.controlVariantId,
      visitors: 80,
      conversions: 2,
    },
    { date, variantId: sampleTour.variantId, visitors: 80, conversions: 3 },
  ]),
  suggestedWinnerId: sampleTour.variantId,
};

const proposal = {
  id: sampleTour.proposalId,
  tool: "create_experiment",
  toolTitle: "Create an experiment",
  input: { page: "/", name: "Sample: Clearer call to action", change: "cta" },
  user: { id: demo.id, name: demo.name, email: demo.email },
  source: "mcp",
  status: "pending",
  result: null,
  error: null,
  reason: null,
  decidedBy: null,
  decidedAt: null,
  createdAt: now,
  expiresAt: "2026-12-06T10:00:00.000Z",
};

/** The demo's admin panel, signed out until `signIn` (or from the start). */
async function demoApi(page: BrowserPage, signedIn: boolean) {
  let session = signedIn;
  // Anything the screens read that this spec doesn't answer is refused,
  // rather than reaching a server that may not be running.
  await page.route("**/api/admin/**", (route) =>
    route.fulfill({
      status: 404,
      json: { error: { code: "not_found", message: "Not stubbed" } },
    }),
  );
  await stubShell(page);
  await page.route("**/api/auth/get-session*", (route) =>
    session
      ? route.fulfill({
          json: {
            session: {
              id: "session_demo",
              userId: demo.id,
              activeOrganizationId: null,
              expiresAt: "2027-01-01T00:00:00.000Z",
              createdAt: now,
              updatedAt: now,
            },
            user: demo,
          },
        })
      : route.fulfill({ contentType: "application/json", body: "null" }),
  );
  await page.route("**/api/demo-account", (route) =>
    route.fulfill({
      json: { account: { email: demo.email, password: "look-around" } },
    }),
  );
  await page.route("**/api/auth/sign-in/email", (route) => {
    session = true;
    return route.fulfill({
      json: { redirect: false, token: "token_demo", user: demo },
    });
  });
  await page.route("**/api/admin/overview", (route) =>
    route.fulfill({
      json: {
        users: 3,
        admins: 1,
        newUsers30d: 1,
        organisations: 1,
        activeSubscriptions: 0,
        pastDueSubscriptions: 0,
        affiliates: 0,
        pendingApplications: 0,
        pages: 1,
        publishedPages: 1,
      },
    }),
  );
  await page.route("**/api/admin/pages", (route) =>
    route.fulfill({ json: { pages: [home] } }),
  );
  await page.route(`**/api/admin/pages/${home.id}`, (route) =>
    route.fulfill({
      json: {
        ...home,
        description: "",
        content: starterPageContent("Ship your SaaS"),
      },
    }),
  );
  await page.route("**/api/admin/experiments", (route) =>
    route.fulfill({ json: { experiments: [sampleTest] } }),
  );
  await page.route(`**/api/admin/experiments/${sampleTest.id}`, (route) =>
    route.fulfill({
      json: {
        ...sampleTest,
        hypothesis: "A shorter headline gets more sign-ups.",
        variants: [
          {
            id: sampleTour.controlVariantId,
            key: "a",
            name: "Control",
            weight: 50,
            content: null,
          },
          {
            id: sampleTour.variantId,
            key: "b",
            name: "New headline",
            weight: 50,
            content: starterPageContent("Launch this week"),
            changed: true,
            stale: false,
            changeCount: 1,
            changes: [],
          },
        ],
      },
    }),
  );
  await page.route(
    `**/api/admin/experiments/${sampleTest.id}/results`,
    (route) => route.fulfill({ json: results }),
  );
  await page.route(
    `**/api/admin/experiments/${sampleTest.id}/segments*`,
    (route) => {
      const segment = new URL(route.request().url()).searchParams.get(
        "segment",
      );
      return route.fulfill({
        json: { experimentId: sampleTest.id, segment, groups: [] },
      });
    },
  );
  await page.route("**/api/admin/agent-tools", (route) =>
    route.fulfill({
      json: { tools: [], days: 30, mcpPath: "/api/mcp", mcpUrl: null },
    }),
  );
  await page.route("**/api/admin/agent-tools/calls*", (route) =>
    route.fulfill({ json: { calls: [] } }),
  );
  await page.route("**/api/admin/agent-tools/stats", (route) =>
    route.fulfill({
      json: {
        days: ["2026-11-29"],
        activity: [{ date: "2026-11-29", calls: 0, errors: 0 }],
        totals: { calls: 0, errors: 0, users: 0, mcp: 0 },
      },
    }),
  );
  await page.route("**/api/admin/agent-tools/proposals*", (route) =>
    route.fulfill({ json: { proposals: [proposal], pending: 1 } }),
  );
}

const coachmark = (page: BrowserPage, name: string) =>
  page.getByRole("dialog", { name });

test("the demo opens a tour that walks through the editor, a test and an agent", async ({
  page,
  isMobile,
}) => {
  await demoApi(page, false);
  await page.goto("/sign-in");
  await page.getByRole("button", { name: "Open the demo" }).click();

  // The offer comes first, with the keys to leave or move.
  await expect(page).toHaveURL(/\/admin\?tour=welcome$/);
  const welcome = coachmark(page, "See the starter in two minutes");
  await expect(welcome).toBeFocused();
  await welcome.getByRole("button", { name: "Start the tour" }).click();

  // 1. The home page in the editor, pointing at Publish.
  await expect(page).toHaveURL(
    new RegExp(`/admin/pages/${home.id}/edit\\?tour=edit$`),
  );
  const edit = coachmark(page, "Edit the live site in place");
  await expect(edit).toBeFocused();
  await expect(edit.getByText("Step 1 of 5")).toBeVisible();
  await expect(edit.getByRole("button", { name: "Back" })).toHaveCount(0);
  if (!isMobile)
    await expect(page.locator("[data-tour-highlight]")).toBeVisible();

  // 2. The arrow keys move on: a new test from the headline template.
  await page.keyboard.press("ArrowRight");
  await expect(page).toHaveURL(/\/admin\/experiments\/new\?/);
  const url = new URL(page.url());
  expect(Object.fromEntries(url.searchParams)).toEqual({
    tour: "test",
    template: "headline",
    pageId: home.id,
  });
  const template = coachmark(page, "Start a test from a template");
  await expect(template.getByText("Step 2 of 5")).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Start from" })).toHaveValue(
    "headline",
  );

  // 3. The sample test's results, labelled as made up.
  await template.getByRole("button", { name: "Next" }).click();
  await expect(page).toHaveURL(
    new RegExp(`/admin/experiments/${sampleTest.id}\\?tour=results$`),
  );
  const results = coachmark(page, "Read a test's results");
  await expect(results).toContainText("sample data");
  await expect(
    page.getByText(/the demo seed made these numbers up/),
  ).toBeVisible();

  // Back returns to the step before; Next comes back again.
  await results.getByRole("button", { name: "Back" }).click();
  await expect(coachmark(page, "Start a test from a template")).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(coachmark(page, "Read a test's results")).toBeVisible();
  await coachmark(page, "Read a test's results")
    .getByRole("button", { name: "Next" })
    .click();

  // 4. The agent's proposal waits for approval; the sample can't be decided.
  await expect(page).toHaveURL(/\/admin\/agents\?tour=agents$/);
  const agents = coachmark(page, "Your agent proposes, you approve");
  await expect(agents).toContainText("MCP");
  const proposals = page.getByRole("region", { name: "Proposals" });
  await expect(
    proposals.getByText("Sample data", { exact: true }),
  ).toBeVisible();
  await expect(
    proposals.getByRole("button", { name: "Approve and run" }),
  ).toBeDisabled();
  await agents.getByRole("button", { name: "Next" }).click();

  // 5. The finish, with what to do next.
  await expect(page).toHaveURL(/\/admin\/agents\?tour=done$/);
  const done = coachmark(page, "That's the starter");
  await expect(done.getByText("Step 5 of 5")).toBeVisible();
  await expect(
    done.getByRole("link", { name: "Clone and run it" }),
  ).toHaveAttribute("href", "/docs/run-it-locally");
  await expect(
    done.getByRole("link", { name: "Read the docs" }),
  ).toHaveAttribute("href", "/docs");
  await done.getByRole("button", { name: "Finish" }).click();
  await expect(page).toHaveURL(/\/admin\/agents$/);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Take the tour" })).toBeVisible();
});

test("the tour skips with Escape and resumes from the URL", async ({
  page,
}) => {
  await demoApi(page, true);
  // A step opened on another screen goes to its own.
  await page.goto("/admin/agents?tour=results");
  await expect(page).toHaveURL(
    new RegExp(`/admin/experiments/${sampleTest.id}\\?tour=results$`),
  );
  const results = coachmark(page, "Read a test's results");
  await expect(results).toBeFocused();
  await expect(results.getByText("Step 3 of 5")).toBeVisible();

  // Escape skips; the banner offers the step it was left on.
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page).toHaveURL(
    new RegExp(`/admin/experiments/${sampleTest.id}$`),
  );
  await page.getByRole("link", { name: "Resume the tour" }).click();
  await expect(coachmark(page, "Read a test's results")).toBeVisible();
  await expect(page).toHaveURL(/\?tour=results$/);

  // A refresh keeps it, and an unknown step is ignored.
  await page.waitForLoadState("networkidle");
  await page.reload();
  await expect(coachmark(page, "Read a test's results")).toBeVisible();
  await page.waitForLoadState("networkidle");
  await page.goto("/admin/agents?tour=nowhere");
  await expect(page.getByRole("region", { name: "Proposals" })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("the site's tour link asks for the tour by name", async ({ page }) => {
  await demoApi(page, false);
  await page.goto("/sign-in?tour=edit");
  const offer = page.getByRole("status", { name: "Demo account" });
  await expect(offer).toContainText("Take the two-minute tour.");
  await offer.getByRole("button", { name: "Start the tour" }).click();
  await expect(page).toHaveURL(
    new RegExp(`/admin/pages/${home.id}/edit\\?tour=edit$`),
  );
  await expect(coachmark(page, "Edit the live site in place")).toBeVisible();
});
