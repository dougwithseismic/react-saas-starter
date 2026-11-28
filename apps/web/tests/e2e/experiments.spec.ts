import { type Page as BrowserPage, expect, test } from "@playwright/test";
import { type PageContent, starterPageContent } from "@repo/contracts";

// The API is stubbed: these runs prove the experiment screens and how the
// public site shows variants. Assignment, counting and the statistics are
// tested against a database in apps/server.
const now = "2026-11-20T10:00:00.000Z";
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

async function signedIn(page: BrowserPage, role: "admin" | null) {
  await page.route("**/api/auth/get-session*", (route) =>
    role
      ? route.fulfill({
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
              role,
              createdAt: now,
              updatedAt: now,
            },
          },
        })
      : route.fulfill({ contentType: "application/json", body: "null" }),
  );
}

const overview = {
  users: 12,
  admins: 1,
  newUsers30d: 3,
  organisations: 4,
  activeSubscriptions: 2,
  pastDueSubscriptions: 0,
  affiliates: 1,
  pendingApplications: 0,
  pages: 1,
  publishedPages: 1,
};

const pricing = {
  id: "page_pricing",
  slug: "pricing",
  title: "Pricing",
  status: "published",
  hasUnpublishedChanges: false,
  publishedAt: now,
  updatedAt: now,
  updatedBy: null,
};

function experiment(status: "draft" | "running" | "completed") {
  return {
    id: "exp_1",
    name: "Shorter headline",
    kind: "page",
    status,
    allocation: "split",
    goal: { type: "click", value: "/sign-up" },
    pageId: pricing.id,
    pageSlug: "pricing",
    pageTitle: "Pricing",
    variantCount: 2,
    visitors: status === "draft" ? 0 : 640,
    conversions: status === "draft" ? 0 : 58,
    winnerVariantId: null,
    startedAt: status === "draft" ? null : "2026-11-14T10:00:00.000Z",
    endedAt: null,
    createdAt: now,
    updatedAt: now,
    hypothesis: "",
    variants: [
      { id: "var_a", key: "a", name: "Control", weight: 50, content: null },
      {
        id: "var_b",
        key: "b",
        name: "Variant B",
        weight: 50,
        content: starterPageContent("Pricing, simply"),
      },
    ],
  };
}

const results = {
  experimentId: "exp_1",
  variants: [
    {
      variantId: "var_a",
      key: "a",
      name: "Control",
      visitors: 320,
      conversions: 19,
      rate: 0.059,
      low: 0.038,
      high: 0.091,
      uplift: null,
      beatControl: null,
      best: 0.02,
      share: 0.5,
    },
    {
      variantId: "var_b",
      key: "b",
      name: "Variant B",
      visitors: 320,
      conversions: 39,
      rate: 0.122,
      low: 0.09,
      high: 0.162,
      uplift: 1.05,
      beatControl: 0.98,
      best: 0.98,
      share: 0.5,
    },
  ],
  daily: ["2026-11-14", "2026-11-15", "2026-11-16"].flatMap((date, i) => [
    { date, variantId: "var_a", visitors: 100 + i, conversions: 6 },
    { date, variantId: "var_b", visitors: 100 + i, conversions: 12 + i },
  ]),
  suggestedWinnerId: "var_b",
};

const days = Array.from({ length: 30 }, (_, i) =>
  new Date(Date.UTC(2026, 9, 22 + i)).toISOString().slice(0, 10),
);

type Summary = ReturnType<typeof experiment>;
/** A test as the dashboard reports it. */
function insight(
  test: Summary,
  extra: Partial<{
    leader: {
      variantId: string;
      key: string;
      name: string;
      rate: number;
      uplift: number | null;
      best: number;
    } | null;
    progress: number;
    srmPValue: number | null;
    flags: string[];
    suggestedWinnerId: string | null;
  }> = {},
) {
  const { hypothesis: _hypothesis, variants: _variants, ...summary } = test;
  return {
    ...summary,
    leader: null,
    controlRate: 0,
    suggestedWinnerId: null,
    progress: 0,
    srmPValue: null,
    flags: [],
    trend: days.map((_, i) => (summary.visitors && i > 23 ? 100 + i : 0)),
    ...extra,
  };
}

function dashboard(tests: ReturnType<typeof insight>[]) {
  const counts = { draft: 0, running: 0, paused: 0, completed: 0 };
  for (const test of tests) counts[test.status] += 1;
  return {
    days,
    activity: days.map((date, i) => ({
      date,
      visitors: tests.reduce((sum, test) => sum + (test.trend[i] ?? 0), 0),
      conversions: i > 23 ? 9 : 0,
    })),
    counts,
    record: {
      completed: counts.completed,
      shipped: tests.filter(
        (test) => test.status === "completed" && test.winnerVariantId,
      ).length,
    },
    experiments: tests,
  };
}

async function adminApi(page: BrowserPage, status: "draft" | "running") {
  await signedIn(page, "admin");
  await page.route("**/api/admin/overview", (route) =>
    route.fulfill({ json: overview }),
  );
  await page.route("**/api/admin/pages", (route) =>
    route.fulfill({ json: { pages: [pricing] } }),
  );
  await page.route(`**/api/admin/pages/${pricing.id}`, (route) =>
    route.fulfill({
      json: {
        ...pricing,
        description: "",
        content: starterPageContent("Pricing"),
      },
    }),
  );
  let current = experiment(status);
  const actions: unknown[] = [];
  await page.route("**/api/admin/analytics/conversion", (route) =>
    route.fulfill({
      json: {
        path: "/pricing",
        days: 28,
        visitors: 1400,
        converted: 70,
        rate: 0.05,
        visitorsPerDay: 50,
        reliable: true,
      },
    }),
  );
  await page.route("**/api/admin/experiments", (route) => {
    if (route.request().method() === "POST") {
      actions.push({ created: route.request().postDataJSON() });
      current = experiment("draft");
      return route.fulfill({ status: 201, json: current });
    }
    return route.fulfill({ json: { experiments: [current] } });
  });
  await page.route("**/api/admin/experiments/dashboard", (route) =>
    route.fulfill({ json: dashboard([insight(current)]) }),
  );
  await page.route("**/api/admin/experiments/exp_1", (route) =>
    route.fulfill({ json: current }),
  );
  await page.route("**/api/admin/experiments/exp_1/results", (route) =>
    route.fulfill({
      json:
        current.status === "draft"
          ? { ...results, daily: [], suggestedWinnerId: null }
          : results,
    }),
  );
  await page.route("**/api/admin/experiments/exp_1/action", (route) => {
    const body = route.request().postDataJSON() as { action: string };
    actions.push(body);
    current = experiment(body.action === "start" ? "running" : "completed");
    if (body.action === "complete") current.winnerVariantId = "var_b" as never;
    return route.fulfill({ json: current });
  });
  return actions;
}

test("an admin creates a page experiment and starts it", async ({ page }) => {
  const actions = await adminApi(page, "draft");
  await page.goto("/admin/experiments");
  await expect(
    page.getByRole("cell", { name: "Shorter headline" }),
  ).toBeVisible();
  await page.getByRole("link", { name: "New experiment" }).click();
  await expect(page).toHaveURL(/\/admin\/experiments\/new$/);
  await page.getByLabel("Name", { exact: true }).fill("Shorter headline");
  // The goal is built from registered events: a sign-up and a pricing view.
  await page.getByRole("button", { name: "Add an event" }).click();
  await page.getByLabel("Event 2", { exact: true }).selectOption("page_viewed");
  await page.getByRole("radio", { name: "All of these happen" }).click();
  await expect(
    page.getByText(
      "Counts a visitor who, after seeing the test: Signed up and Viewed a page on /pricing.",
    ),
  ).toBeVisible();
  // The estimate starts from the page's measured rate.
  await expect(
    page.getByText(/Measured over the last 28 days: 5\.0%/),
  ).toBeVisible();
  await expect(page.getByLabel("Converts now %")).toHaveValue("5");
  await page.getByRole("radio", { name: "Multi-armed bandit" }).click();
  await page.getByRole("button", { name: "Create draft" }).click();
  await expect(page).toHaveURL(/\/admin\/experiments\/exp_1$/);
  await expect(
    page.getByText("Results appear here once the test is running."),
  ).toBeVisible();
  await expect(page.getByLabel("Name of variant B")).toHaveValue("Variant B");
  await page.getByRole("button", { name: "Start test" }).click();
  await expect(page.getByRole("button", { name: "Pause" })).toBeVisible();
  expect(actions).toEqual([
    {
      created: expect.objectContaining({
        name: "Shorter headline",
        allocation: "bandit",
        goal: {
          type: "events",
          match: "all",
          events: [
            { name: "account.created" },
            {
              name: "page_viewed",
              filter: { op: "equals", value: "/pricing" },
            },
          ],
        },
      }),
    },
    { action: "start" },
  ]);
});

test("the dashboard shows what needs a decision and filters by status", async ({
  page,
}) => {
  await signedIn(page, "admin");
  const winning = insight(
    { ...experiment("running"), id: "exp_win", name: "Shorter headline" },
    {
      leader: {
        variantId: "var_b",
        key: "b",
        name: "Variant B",
        rate: 0.122,
        uplift: 1.05,
        best: 0.98,
      },
      progress: 1,
      flags: ["winner"],
      suggestedWinnerId: "var_b",
    },
  );
  const skewed = insight(
    { ...experiment("running"), id: "exp_srm", name: "Social proof strip" },
    {
      leader: {
        variantId: "var_a",
        key: "a",
        name: "Control",
        rate: 0.05,
        uplift: null,
        best: 0.6,
      },
      progress: 0.4,
      srmPValue: 0.00002,
      flags: ["srm"],
    },
  );
  const idle = insight(
    { ...experiment("draft"), id: "exp_idle", name: "Annual toggle" },
    { flags: ["idle"] },
  );
  const shipped = insight({
    ...experiment("completed"),
    id: "exp_done",
    name: "Green button",
    winnerVariantId: "var_b" as never,
    endedAt: "2026-11-18T10:00:00.000Z" as never,
  });
  const board = dashboard([winning, skewed, idle, shipped]);
  await page.route("**/api/admin/experiments/dashboard", (route) =>
    route.fulfill({ json: board }),
  );
  await page.route("**/api/admin/overview", (route) =>
    route.fulfill({ json: overview }),
  );
  await page.route("**/api/admin/experiments/exp_srm", (route) =>
    route.fulfill({
      json: {
        ...experiment("running"),
        id: "exp_srm",
        name: "Social proof strip",
      },
    }),
  );
  await page.route("**/api/admin/experiments/exp_srm/results", (route) =>
    route.fulfill({ json: { ...results, experimentId: "exp_srm" } }),
  );
  await page.route("**/api/admin/pages", (route) =>
    route.fulfill({ json: { pages: [pricing] } }),
  );
  await page.route("**/api/admin/pages/page_pricing", (route) =>
    route.fulfill({
      json: {
        ...pricing,
        description: "",
        content: starterPageContent("Pricing"),
      },
    }),
  );

  await page.goto("/admin/experiments");
  const decisions = page.getByRole("region", { name: /Needs a decision/ });
  await expect(decisions.getByRole("listitem")).toHaveCount(3);
  // The broken split comes first: it makes every other number suspect.
  await expect(decisions.getByRole("listitem").first()).toContainText(
    "Traffic split is off",
  );
  await expect(decisions).toContainText(
    "Variant B is 98% likely to be best, +105.0% against the control",
  );
  await expect(decisions).toContainText("Idle draft");
  const live = page.getByRole("region", { name: /Live now/ });
  await expect(live.getByRole("link")).toHaveCount(2);
  await expect(live).toContainText("Variant B leads");
  await expect(live).toContainText("Enough to call");
  await expect(page.getByText("1 of 1")).toBeVisible();

  await page.getByRole("radio", { name: /Completed/ }).click();
  await expect(page).toHaveURL(/status=completed/);
  const rows = page.getByRole("region", { name: "All tests" }).getByRole("row");
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(1)).toContainText("Green button");
  await page.reload();
  await expect(page.getByRole("radio", { name: /Completed/ })).toHaveAttribute(
    "aria-checked",
    "true",
  );

  await decisions.getByRole("link", { name: /Traffic split is off/ }).click();
  await expect(page).toHaveURL(/\/admin\/experiments\/exp_srm$/);

  await expect(
    page.getByRole("heading", { name: "Social proof strip" }),
  ).toBeVisible();

  await page.goto("/admin");
  await expect(page.getByText("Ready to call")).toBeVisible();
  await expect(page.getByText("3 need a decision in all")).toBeVisible();
});

test("a running test shows results over time and suggests the winner", async ({
  page,
}) => {
  const actions = await adminApi(page, "running");
  await page.goto("/admin/experiments/exp_1");
  await expect(page.getByText("is 98% likely to be the best")).toBeVisible();
  await expect(
    page.getByRole("img", { name: /conversion rate by day/i }),
  ).toBeVisible();
  await expect(page.getByRole("cell", { name: "+105.0%" })).toBeVisible();
  await expect(page.getByLabel("Name of variant B")).toBeDisabled();
  await page.getByRole("radio", { name: "Visitors" }).click();
  await expect(page.getByRole("img", { name: /new visitors/i })).toBeVisible();
  await page.getByRole("button", { name: "Complete" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("radio", { name: /Variant B/ })).toBeChecked();
  await dialog.getByRole("button", { name: "Complete test" }).click();
  await expect(
    page.getByRole("button", { name: "Apply winner to page" }),
  ).toBeVisible();
  expect(actions).toEqual([{ action: "complete", winnerVariantId: "var_b" }]);
});

test("editing a variant in the editor saves only that variant's page", async ({
  page,
}) => {
  await adminApi(page, "draft");
  const saves: unknown[] = [];
  await page.route(
    "**/api/admin/experiments/exp_1/variants/var_b/content",
    (route) => {
      saves.push({
        method: route.request().method(),
        body: route.request().postDataJSON(),
      });
      return route.fulfill({ json: experiment("draft") });
    },
  );
  await page.goto("/admin/experiments/exp_1/variants/var_b/edit");
  const heading = page.getByRole("heading", {
    level: 1,
    name: "Pricing, simply",
  });
  await heading.dblclick();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("Pricing that scales");
  // Leaving the text commits the edit.
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await expect.poll(() => saves.length, { timeout: 5000 }).toBeGreaterThan(0);
  const save = saves.at(-1) as {
    method: string;
    body: { content: Record<string, unknown> };
  };
  expect(save.method).toBe("PUT");
  expect(JSON.stringify(save.body.content)).toContain("Pricing that scales");
});

function splitContent(): PageContent {
  const node = (
    resolvedName: string,
    props: Record<string, unknown>,
    parent: string | null,
    nodes: string[] = [],
    linkedNodes: Record<string, string> = {},
  ) => ({
    type: { resolvedName },
    isCanvas: nodes.length > 0 || resolvedName === "SplitArm",
    props,
    displayName: resolvedName,
    custom: {},
    hidden: false,
    nodes,
    linkedNodes,
    parent,
  });
  return {
    ROOT: node("Page", {}, null, ["split"]),
    split: node(
      "SplitTest",
      {
        experimentId: "exp_block",
        arms: [
          { key: "a", name: "Control" },
          { key: "b", name: "Variant B" },
        ],
      },
      "ROOT",
      [],
      { "arm-a": "armA", "arm-b": "armB" },
    ),
    armA: node("SplitArm", {}, "split", ["textA"]),
    textA: node("Heading", { text: "Start your trial", level: 1 }, "armA"),
    armB: node("SplitArm", {}, "split", ["textB", "ctaB"]),
    textB: node("Heading", { text: "Ship this week", level: 1 }, "armB"),
    ctaB: node(
      "Button",
      { label: "Create an account", href: "/sign-up" },
      "armB",
    ),
  } as PageContent;
}

test("visitors see the variant they're assigned and a click goal counts once", async ({
  page,
}) => {
  await signedIn(page, null);
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) =>
      route.fulfill({
        json: {
          page: {
            slug: "home",
            title: "Home",
            description: "",
            content: splitContent(),
            publishedAt: now,
          },
          header: null,
          footer: null,
          experiments: ["exp_block"],
        },
      }),
  );
  const assigns: unknown[] = [];
  await page.route("**/api/experiments/assign", (route) => {
    assigns.push(route.request().postDataJSON());
    return route.fulfill({
      json: {
        assignments: [
          {
            experimentId: "exp_block",
            kind: "block",
            variantId: "var_b",
            key: "b",
            content: null,
            goal: { type: "click", value: "/sign-up" },
          },
        ],
      },
    });
  });
  const conversions: unknown[] = [];
  await page.route("**/api/experiments/convert", (route) => {
    // Sent as a beacon, whose body Playwright doesn't expose.
    conversions.push(route.request().method());
    return route.fulfill({ json: { counted: true } });
  });
  await page.goto("/");
  await expect(
    page.getByRole("heading", { level: 1, name: "Ship this week" }),
  ).toBeVisible();
  await expect(page.getByText("Start your trial")).toHaveCount(0);
  expect(assigns).toEqual([{ experimentIds: ["exp_block"] }]);
  await page.getByRole("link", { name: "Create an account" }).click();
  await expect(page).toHaveURL(/\/sign-up/);
  await page.goBack();
  await page.getByRole("link", { name: "Create an account" }).click();
  await expect(page).toHaveURL(/\/sign-up/);
  expect(conversions).toEqual(["POST"]);
});

test("a page experiment swaps the whole page for its variant", async ({
  page,
}) => {
  await signedIn(page, null);
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) =>
      route.fulfill({
        json: {
          page: {
            slug: "pricing",
            title: "Pricing",
            description: "",
            content: starterPageContent("Pricing"),
            publishedAt: now,
          },
          header: null,
          footer: null,
          experiments: ["exp_1"],
        },
      }),
  );
  await page.route("**/api/experiments/assign", (route) =>
    route.fulfill({
      json: {
        assignments: [
          {
            experimentId: "exp_1",
            kind: "page",
            variantId: "var_b",
            key: "b",
            content: starterPageContent("Pricing, simply"),
            goal: null,
          },
        ],
      },
    }),
  );
  await page.goto("/pricing");
  await expect(
    page.getByRole("heading", { level: 1, name: "Pricing, simply" }),
  ).toBeVisible();
});
