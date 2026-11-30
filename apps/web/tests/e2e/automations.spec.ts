import { expect, type Page, type Route, test } from "@playwright/test";
import {
  type Automation,
  type AutomationChannelResult,
  type AutomationList,
  type AutomationRecipe,
  type AutomationRun,
  automationRecipes,
  automationRunStatus,
  defaultAutomationChannels,
  type WeeklyReport,
} from "@repo/contracts";
import { stubShell } from "./shell";

// The API is stubbed: the schedule, the claim, the channels and pruning are
// tested against a database in apps/server (tests/integration/automations.test.ts).
const now = new Date().toISOString();

const report: WeeklyReport = {
  period: {
    from: "2026-11-23",
    to: "2026-11-29",
    previousFrom: "2026-11-16",
    previousTo: "2026-11-22",
  },
  metrics: [
    {
      key: "visitors",
      label: "Visitors",
      current: 1240,
      previous: 1107,
      change: 0.12,
    },
    {
      key: "formAnswers",
      label: "Form answers",
      current: 18,
      previous: 20,
      change: -0.1,
    },
    {
      key: "signUps",
      label: "Sign-ups",
      current: 12,
      previous: 0,
      change: null,
    },
  ],
  revenue: [
    { currency: "usd", current: 48_000, previous: 40_000, change: 0.2 },
  ],
  topPages: [
    { path: "/pricing", views: 420, previousViews: 400, change: 0.05 },
    { path: "/", views: 380, previousViews: 0, change: null },
  ],
};

function automation(id: AutomationRecipe): Automation {
  const recipe = automationRecipes[id];
  return {
    id,
    label: recipe.label,
    description: recipe.description,
    trigger: recipe.trigger,
    enabled: false,
    schedule: recipe.trigger === "schedule" ? { weekday: 1, hour: 8 } : null,
    channels: structuredClone(defaultAutomationChannels),
    nextRunAt: null,
    lastRun: null,
    updatedAt: null,
  };
}

function run(
  recipe: AutomationRecipe,
  index: number,
  overrides: Partial<AutomationRun> = {},
): AutomationRun {
  return {
    id: `run_${recipe}_${index}`,
    recipe,
    trigger: "schedule",
    status: "sent",
    summary: `Visitors 1,0${index} (+5%)`,
    channels: [
      {
        channel: "email",
        status: "sent",
        target: "admin@example.com",
        detail: null,
      },
    ],
    output: {},
    actorEmail: null,
    createdAt: new Date(Date.now() - (index + 1) * 3_600_000).toISOString(),
    ...overrides,
  };
}

async function stub(
  page: Page,
  {
    role = "admin",
    runs = {},
  }: {
    role?: "admin" | "viewer";
    runs?: Partial<Record<AutomationRecipe, AutomationRun[]>>;
  } = {},
) {
  const state: AutomationList = {
    automations: [
      automation("weekly-report"),
      automation("publish-notification"),
    ],
    options: {
      admins: [
        { id: "user_e2e", name: "Grace", email: "admin@example.com" },
        { id: "user_ada", name: "Ada", email: "ada@example.com" },
      ],
      email: { ready: true, missing: null },
      slack: { masked: "hooks.slack.com/…AbCd", kind: "slack" },
      webhooks: [
        {
          id: "whe_1",
          name: "Zapier",
          url: "hooks.zapier.com/…/catch",
          enabled: true,
        },
      ],
    },
  };
  const log: Record<AutomationRecipe, AutomationRun[]> = {
    "weekly-report": runs["weekly-report"] ?? [],
    "publish-notification": runs["publish-notification"] ?? [],
  };
  for (const entry of state.automations)
    entry.lastRun = log[entry.id][0] ?? null;
  const patches: unknown[] = [];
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
          email: "admin@example.com",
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
        pendingProposals: 0,
        pages: 1,
        publishedPages: 1,
      },
    }),
  );
  await page.route("**/api/admin/pages*", (route) =>
    route.fulfill({ json: { pages: [], total: 0, page: 1, pageSize: 50 } }),
  );
  await page.route(
    (url) => url.pathname.startsWith("/api/admin/automations"),
    async (route: Route) => {
      const request = route.request();
      const url = new URL(request.url());
      const [, recipe, action] =
        url.pathname.match(
          /^\/api\/admin\/automations\/([^/]+)(?:\/([^/]+))?$/,
        ) ?? [];
      if (url.pathname === "/api/admin/automations")
        return route.fulfill({ json: state });
      if (recipe === "weekly-report" && action === "preview")
        return route.fulfill({ json: report });
      const entry = state.automations.find((item) => item.id === recipe);
      if (!entry)
        return route.fulfill({
          status: 404,
          json: { error: { message: "Not found" } },
        });
      if (request.method() === "PATCH") {
        const body = request.postDataJSON() as Partial<{
          enabled: boolean;
          schedule: { weekday: number; hour: number };
          channels: Partial<{
            email: Partial<Automation["channels"]["email"]>;
            slack: Partial<Automation["channels"]["slack"]>;
            webhook: Partial<Automation["channels"]["webhook"]>;
          }>;
        }>;
        patches.push(body);
        entry.enabled = body.enabled ?? entry.enabled;
        entry.schedule = body.schedule ?? entry.schedule;
        entry.channels = {
          email: { ...entry.channels.email, ...body.channels?.email },
          slack: { ...entry.channels.slack, ...body.channels?.slack },
          webhook: { ...entry.channels.webhook, ...body.channels?.webhook },
        };
        entry.nextRunAt =
          entry.enabled && entry.schedule ? "2026-12-07T08:00:00.000Z" : null;
        return route.fulfill({ json: entry });
      }
      if (action === "test") {
        const { email, slack, webhook } = entry.channels;
        const channels: AutomationChannelResult[] = [
          ...(email.on
            ? [
                {
                  channel: "email" as const,
                  status: "sent" as const,
                  target: "admin@example.com",
                  detail: null,
                },
              ]
            : []),
          ...(slack.on
            ? [
                {
                  channel: "slack" as const,
                  status: "failed" as const,
                  target: "hooks.slack.com/…AbCd",
                  detail: "Slack answered 404: no_service",
                },
              ]
            : []),
          ...(webhook.on
            ? [
                {
                  channel: "webhook" as const,
                  status: "sent" as const,
                  target: "Zapier",
                  detail: null,
                },
              ]
            : []),
        ];
        const tested = run(entry.id, 0, {
          id: `run_test_${log[entry.id].length}`,
          trigger: "test",
          status: automationRunStatus(channels),
          channels,
          summary: "Visitors 1,240 (+12%) · Form answers 18 (−10%)",
          output: { report },
          actorEmail: "admin@example.com",
          createdAt: new Date().toISOString(),
        });
        log[entry.id].unshift(tested);
        entry.lastRun = tested;
        return route.fulfill({ json: tested });
      }
      if (action === "runs") {
        const limit = Number(url.searchParams.get("limit") ?? 20);
        return route.fulfill({
          json: {
            runs: log[entry.id].slice(0, limit),
            total: log[entry.id].length,
          },
        });
      }
      return route.fulfill({
        status: 404,
        json: { error: { message: "Not found" } },
      });
    },
  );
  return { patches, state };
}

test("an admin turns on the weekly report, picks channels, sends a test and reads the run log", async ({
  page,
}) => {
  const api = await stub(page);
  await page.goto("/admin/automations");
  await expect(
    page.getByRole("heading", { name: "Automations", exact: true }),
  ).toBeVisible();
  const recipes = page.getByRole("list", { name: "Recipes" });
  await expect(recipes.getByRole("listitem")).toHaveCount(2);
  // The weekly report opens first, with this week's numbers.
  await expect(
    page.getByRole("heading", { name: "Weekly report" }),
  ).toBeVisible();
  await expect(page.getByText("1,240")).toBeVisible();
  await expect(page.getByText("+12%").first()).toBeVisible();
  await expect(page.getByText("No runs yet")).toBeVisible();

  const on = page.getByRole("switch", { name: "Turn on Weekly report" });
  await on.click();
  await expect(on).toBeChecked();
  await expect.poll(() => api.patches.at(-1)).toEqual({ enabled: true });
  await expect(page.getByText("Nothing will be sent")).toBeVisible();
  await expect(
    recipes.getByRole("listitem", { name: "Weekly report" }),
  ).toContainText("Mondays at 08:00 UTC");

  // Email to a chosen admin, and the Alerts Slack channel.
  const channels = page.getByRole("list", { name: "Channels" });
  await channels.getByRole("switch", { name: "Email" }).click();
  await page.getByRole("checkbox", { name: "Grace" }).click();
  await expect
    .poll(() => api.patches.at(-1))
    .toEqual({
      channels: { email: { adminIds: ["user_e2e"] } },
    });
  await channels.getByRole("switch", { name: "Slack" }).click();
  await expect(page.getByText("Nothing will be sent")).toHaveCount(0);
  await expect(channels).toContainText("hooks.slack.com/…AbCd");

  // A webhook from Integrations.
  await channels.getByRole("switch", { name: "Webhook" }).click();
  await page.getByLabel("Webhook endpoint").selectOption("whe_1");
  await expect
    .poll(() => api.patches.at(-1))
    .toEqual({
      channels: { webhook: { endpointId: "whe_1" } },
    });

  await page.getByLabel("Day").selectOption("Tuesday");
  await expect
    .poll(() => api.patches.at(-1))
    .toEqual({ schedule: { weekday: 2, hour: 8 } });
  await expect(
    recipes.getByRole("listitem", { name: "Weekly report" }),
  ).toContainText("Tuesdays at 08:00 UTC");

  // A test says what each channel did.
  await page.getByRole("button", { name: "Send a test now" }).click();
  const result = page
    .getByRole("status")
    .filter({ hasText: "Sent to some channels" });
  await expect(result).toBeVisible();
  await expect(result).toContainText("Slack answered 404: no_service");

  const log = page.getByRole("list", { name: "Runs" });
  await expect(log.getByRole("listitem")).toHaveCount(1);
  await expect(log).toContainText("Test by admin@example.com");
  const details = log.getByRole("button", { expanded: false });
  await details.click();
  await expect(log.getByRole("button", { expanded: true })).toBeVisible();
  await expect(
    log.getByRole("list", { name: "Channel results" }),
  ).toContainText("Zapier");
  await expect(
    recipes.getByRole("listitem", { name: "Weekly report" }),
  ).toContainText("Partly sent");

  // The other recipe opens from its link, in the URL.
  await recipes.getByRole("link", { name: "Publish notification" }).click();
  await expect(page).toHaveURL(/recipe=publish-notification/);
  await expect(
    page.getByRole("heading", { name: "Publish notification" }),
  ).toBeVisible();
  await expect(page.getByLabel("Day")).toHaveCount(0);
  await expect(page.getByText("No runs yet")).toBeVisible();
});

test("the run log shows more on request, and viewers can't change anything", async ({
  page,
}) => {
  const runs = Array.from({ length: 25 }, (_, index) =>
    run("publish-notification", index, {
      trigger: "event",
      summary: `Published “Page ${index}” (/page-${index})`,
      output: {
        published: [
          {
            pageId: `page_${index}`,
            slug: `page-${index}`,
            title: `Page ${index}`,
            kind: "page",
            url: `https://example.com/page-${index}`,
            by: { id: "user_e2e", email: "admin@example.com", name: "Grace" },
            publishedAt: now,
            times: 1,
          },
        ],
      },
    }),
  );
  await stub(page, { role: "viewer", runs: { "publish-notification": runs } });
  await page.goto("/admin/automations?recipe=publish-notification");
  await expect(
    page.getByRole("heading", { name: "Publish notification" }),
  ).toBeVisible();
  await expect(
    page.getByRole("switch", { name: "Turn on Publish notification" }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Send a test now" }),
  ).toHaveCount(0);

  const log = page.getByRole("list", { name: "Runs" });
  await expect(log.getByRole("listitem")).toHaveCount(20);
  await log.getByRole("button").first().click();
  await expect(
    log.getByRole("link", { name: "“Page 0” (/page-0)" }),
  ).toBeVisible();
  await page.getByRole("button", { name: /Show more/ }).click();
  await expect(
    log.getByRole("listitem").filter({ hasText: "Published" }),
  ).toHaveCount(25);
  await expect(page.getByRole("button", { name: /Show more/ })).toHaveCount(0);
});

test("a list that doesn't load says so and can be tried again", async ({
  page,
}) => {
  await stub(page);
  let fail = true;
  await page.route("**/api/admin/automations", (route) =>
    fail
      ? route.fulfill({
          status: 500,
          json: { error: { message: "The server is having a moment" } },
        })
      : route.fallback(),
  );
  await page.goto("/admin/automations");
  await expect(page.getByText("The server is having a moment")).toBeVisible();
  fail = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("list", { name: "Recipes" })).toBeVisible();
});
