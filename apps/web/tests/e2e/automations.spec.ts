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
  type SiteAudit,
  type SiteAuditState,
  siteTemplate,
  templateContent,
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

// A site with problems on four pages and the header, and one page to
// refresh; more links to other sites than a run checks.
const audit: SiteAudit = {
  checkedAt: new Date(Date.now() - 60_000).toISOString(),
  staleDays: 180,
  checked: { pages: 6, links: 41, images: 9 },
  counts: {
    links: 2,
    alt: 1,
    descriptions: 1,
    speed: 1,
    unreachable: 1,
    unchecked: 0,
    stale: 1,
  },
  externalLinks: 340,
  externalChecked: 300,
  externalSkipped: 12,
  pages: [
    {
      kind: "page",
      pageId: "page_pricing",
      language: null,
      title: "Pricing",
      path: "/pricing",
      editPath: "/admin/pages/page_pricing/edit",
      issues: [
        {
          kind: "broken-link",
          message: "The link to /old-pricing goes nowhere",
          block: { id: "node_btn", name: "Button", text: "See plans" },
          target: "/old-pricing",
        },
        {
          kind: "missing-alt",
          message: "This image has no alt text",
          block: { id: "node_img", name: "Hero image", text: "hero.webp" },
          target: "/media/hero.webp",
        },
        {
          kind: "slow-page",
          message:
            "A quarter of visits wait 4.6 s or more for the main content (poor is over 4.0 s)",
          block: null,
          target: null,
          metrics: [{ metric: "LCP", p75: 4600, samples: 120 }],
        },
      ],
      more: 0,
    },
    {
      kind: "translation",
      pageId: "page_pricing",
      language: "fr",
      title: "Tarifs",
      path: "/fr/pricing",
      editPath: "/admin/pages/page_pricing/edit?language=fr",
      issues: [
        {
          kind: "broken-anchor",
          message:
            "The link to #plans doesn't match anything on this page. To fix it, link to a heading in an Article block (“## Getting started” is #getting-started) or to an FAQ list's Anchor id, set in its Style panel.",
          block: { id: "node_link", name: "Link", text: "Voir" },
          target: "#plans",
        },
      ],
      more: 0,
    },
    {
      kind: "header",
      pageId: "page_header",
      language: null,
      title: "Header",
      path: null,
      editPath: "/admin/pages/page_header/edit",
      issues: [
        {
          kind: "unreachable-link",
          message:
            "The link to https://status.example.com couldn't be reached: it didn't answer within 5 seconds",
          block: { id: "node_status", name: "Link", text: "Status" },
          target: "https://status.example.com",
        },
      ],
      more: 0,
    },
    {
      kind: "page",
      pageId: "page_about",
      language: null,
      title: "About",
      path: "/about",
      editPath: "/admin/pages/page_about/edit",
      issues: [
        {
          kind: "missing-description",
          message: "This page has no meta description",
          block: null,
          target: null,
        },
      ],
      more: 0,
    },
  ],
  stale: [
    {
      pageId: "page_story",
      title: "Our story",
      path: "/story",
      editPath: "/admin/pages/page_story/edit",
      changedAt: "2026-02-01T00:00:00.000Z",
      days: 302,
    },
  ],
  truncated: false,
  pagesLeftOut: 0,
};

const clean: SiteAudit = {
  ...audit,
  counts: {
    links: 0,
    alt: 0,
    descriptions: 0,
    speed: 0,
    unreachable: 0,
    unchecked: 0,
    stale: 0,
  },
  externalLinks: 0,
  externalChecked: 0,
  externalSkipped: 0,
  pages: [],
  stale: [],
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
    staleDays: id === "site-audit" ? 180 : null,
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
    siteAudit = { audit: null, run: null, running: null, failed: null },
    finished = audit,
    startedBy = null,
    fails = null,
  }: {
    role?: "admin" | "viewer";
    runs?: Partial<Record<AutomationRecipe, AutomationRun[]>>;
    /** What the latest-audit route answers until Run now. */
    siteAudit?: SiteAuditState;
    /** What a Run now finds, after two polls of progress. */
    finished?: SiteAudit;
    /** Another admin's run, already going when Run now is clicked. */
    startedBy?: string | null;
    /** Why the run stops instead of finishing. */
    fails?: string | null;
  } = {},
) {
  const state: AutomationList = {
    automations: [
      automation("weekly-report"),
      automation("publish-notification"),
      automation("site-audit"),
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
    "site-audit": runs["site-audit"] ?? [],
  };
  let auditState = structuredClone(siteAudit);
  let polls = 0;
  const auditRuns: number[] = [];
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
      if (recipe === "site-audit" && action === "run") {
        if (role === "viewer")
          return route.fulfill({
            status: 403,
            json: { error: { message: "Viewers can look but not change" } },
          });
        const alreadyRunning = startedBy !== null;
        if (!alreadyRunning) auditRuns.push(Date.now());
        polls = 0;
        auditState = {
          ...auditState,
          running: {
            startedAt: new Date().toISOString(),
            checked: 0,
            total: 6,
            startedBy: startedBy ?? "admin@example.com",
            trigger: "manual",
          },
        };
        return route.fulfill({ json: { ...auditState, alreadyRunning } });
      }
      if (recipe === "site-audit" && action === "latest") {
        if (auditState.running) {
          polls++;
          if (polls < 3)
            auditState = {
              ...auditState,
              running: { ...auditState.running, checked: polls * 2 },
            };
          // The pages read, the links to other sites are checked.
          else if (polls === 3 && !fails)
            auditState = {
              ...auditState,
              running: {
                ...auditState.running,
                checked: 6,
                links: { checked: 150, total: 300 },
              },
            };
          else if (fails) {
            const stopped = run("site-audit", 0, {
              id: `run_audit_${log["site-audit"].length}`,
              trigger: "manual",
              status: "failed",
              channels: [],
              summary: "The audit didn't finish",
              output: { error: fails },
              actorEmail: startedBy,
              createdAt: new Date().toISOString(),
            });
            log["site-audit"].unshift(stopped);
            entry.lastRun = stopped;
            auditState = {
              ...auditState,
              running: null,
              failed: { at: stopped.createdAt, message: fails },
            };
          } else {
            const done = run("site-audit", 0, {
              id: `run_audit_${log["site-audit"].length}`,
              trigger: "manual",
              status: "skipped",
              channels: [],
              summary: "2 broken links · 1 image without alt text",
              output: {
                audit: {
                  checkedAt: finished.checkedAt,
                  staleDays: finished.staleDays,
                  checked: finished.checked,
                  counts: finished.counts,
                  externalLinks: finished.externalLinks,
                  externalChecked: finished.externalChecked,
                  externalSkipped: finished.externalSkipped,
                },
              },
              actorEmail: "admin@example.com",
              createdAt: new Date().toISOString(),
            });
            log["site-audit"].unshift(done);
            entry.lastRun = done;
            auditState = {
              audit: finished,
              run: done,
              running: null,
              failed: null,
            };
          }
        }
        return route.fulfill({ json: auditState });
      }
      if (request.method() === "PATCH") {
        const body = request.postDataJSON() as Partial<{
          enabled: boolean;
          schedule: { weekday: number; hour: number };
          staleDays: number;
          channels: Partial<{
            email: Partial<Automation["channels"]["email"]>;
            slack: Partial<Automation["channels"]["slack"]>;
            webhook: Partial<Automation["channels"]["webhook"]>;
          }>;
        }>;
        patches.push(body);
        entry.enabled = body.enabled ?? entry.enabled;
        entry.schedule = body.schedule ?? entry.schedule;
        entry.staleDays = body.staleDays ?? entry.staleDays;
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
  return { patches, state, auditRuns };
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
  await expect(recipes.getByRole("listitem")).toHaveCount(3);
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
  await page.getByLabel("Webhook endpoint").click();
  await page
    .getByRole("option", { name: "Zapier (hooks.zapier.com/…/catch)" })
    .click();
  await expect
    .poll(() => api.patches.at(-1))
    .toEqual({
      channels: { webhook: { endpointId: "whe_1" } },
    });

  await page.getByLabel("Day").click();
  await page.getByRole("option", { name: "Tuesday", exact: true }).click();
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

  const log = page.getByRole("table", { name: "Runs" });
  await expect(log.locator("tbody tr")).toHaveCount(1);
  await expect(log).toContainText("Test by admin@example.com");
  const details = log.getByRole("button", { name: "Show details" });
  await details.click();
  await expect(
    log.getByRole("button", { name: "Hide details", expanded: true }),
  ).toBeVisible();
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

  const log = page.getByRole("table", { name: "Runs" });
  await expect(page.getByText("Showing 1–10 of 20")).toBeVisible();
  await expect(page.getByText("Page 1 of 2")).toBeVisible();
  await log.getByRole("button", { name: "Show details" }).first().click();
  await expect(
    log.getByRole("link", { name: "“Page 0” (/page-0)" }),
  ).toBeVisible();
  await page.getByRole("button", { name: /Show more/ }).click();
  await expect(page.getByText("Showing 1–10 of 25")).toBeVisible();
  await expect(page.getByText("Page 1 of 3")).toBeVisible();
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

test("an admin runs the site audit, watches it go, and opens each problem in the editor", async ({
  page,
}) => {
  const api = await stub(page);
  await page.goto("/admin/automations?recipe=site-audit");
  await expect(page.getByRole("heading", { name: "Site audit" })).toBeVisible();
  // No test send: Run now, with the findings, stands in for it.
  await expect(
    page.getByRole("button", { name: "Send a test now" }),
  ).toHaveCount(0);
  await expect(page.getByText("No audit yet")).toBeVisible();
  await expect(page.getByText("No runs yet")).toBeVisible();

  await page.getByRole("button", { name: "Run now" }).click();
  await expect(page.getByRole("progressbar")).toBeVisible();
  await expect(page.getByText(/Checking page \d of 6/)).toBeVisible();
  await expect(
    page.getByText("Started by admin@example.com.", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Checking links to other sites: 150 of 300…"),
  ).toBeVisible();
  // The audit finishes; the counts lead.
  const tiles = page.getByRole("navigation", { name: "Filter findings" });
  await expect(tiles).toBeVisible();
  await expect(page.getByRole("progressbar")).toHaveCount(0);
  expect(api.auditRuns).toHaveLength(1);
  await expect(
    tiles.getByRole("link", { name: "Broken links: 2" }),
  ).toBeVisible();
  await expect(
    tiles.getByRole("link", { name: "Missing alt text: 1" }),
  ).toBeVisible();
  await expect(
    tiles.getByRole("link", { name: "Pages to refresh: 1" }),
  ).toBeVisible();
  await expect(
    tiles.getByRole("link", { name: "Couldn't reach: 1" }),
  ).toBeVisible();
  await expect(page.getByText(/6 pages, 41 links and 9 images/)).toBeVisible();

  // Each broken link and missing alt text, with its page.
  const byPage = page.getByRole("list", { name: "Problems by page" });
  const pricing = byPage.getByRole("listitem", { name: "Pricing" });
  await expect(pricing).toContainText("The link to /old-pricing goes nowhere");
  await expect(pricing).toContainText("In Layers: Button · “See plans”");
  await expect(pricing).toContainText("This image has no alt text");
  // Each opens the editor at its block.
  await expect(
    pricing.getByRole("link", { name: "Open in editor" }).first(),
  ).toHaveAttribute("href", "/admin/pages/page_pricing/edit?node=node_btn");
  await expect(
    pricing.getByRole("link", { name: "See speed" }),
  ).toHaveAttribute("href", /view=speed/);
  const french = byPage.getByRole("listitem", { name: "Tarifs" });
  await expect(french).toContainText("Translation · FR");
  await expect(
    french.getByRole("link", { name: "Open in editor" }),
  ).toHaveAttribute(
    "href",
    "/admin/pages/page_pricing/edit?language=fr&node=node_link",
  );
  // The header is shown on every page; a link that didn't answer is amber.
  const header = byPage.getByRole("listitem", { name: "Header" });
  await expect(header).toContainText("On every page");
  await expect(header).toContainText("couldn't be reached");
  await expect(
    header.getByRole("link", { name: "Open in editor" }),
  ).toHaveAttribute("href", "/admin/pages/page_header/edit?node=node_status");
  const stale = page.getByRole("list", { name: "Pages to refresh" });
  await expect(stale).toContainText("Our story");
  await expect(stale).toContainText("unchanged for 9 months");
  await expect(
    page.getByText(
      /300 addresses checked, each once\. 12 addresses on other sites weren't checked: a run checks the first 300\./,
    ),
  ).toBeVisible();
  await expect(
    page.getByText(/50 speed readings from real visitors in the last 28 days/),
  ).toBeVisible();
  await expect(page.getByText("Site audit finished")).toBeVisible();
  // Links that couldn't be reached and pages that couldn't be checked get a
  // tile only when there are some.
  await expect(tiles.getByRole("link")).toHaveCount(6);

  // A count filters the findings, in the URL; again shows everything.
  await tiles.getByRole("link", { name: "Missing alt text: 1" }).click();
  await expect(page).toHaveURL(/issues=alt/);
  await expect(byPage.getByRole("listitem", { name: "Pricing" })).toContainText(
    "This image has no alt text",
  );
  await expect(
    page.getByText("The link to /old-pricing goes nowhere"),
  ).toHaveCount(0);
  await expect(
    page.getByRole("list", { name: "Pages to refresh" }),
  ).toHaveCount(0);
  await tiles
    .getByRole("link", { name: /Missing alt text: 1, showing only/ })
    .click();
  await expect(page).not.toHaveURL(/issues=/);
  await expect(
    page.getByText("The link to /old-pricing goes nowhere"),
  ).toBeVisible();

  // The stale-content nudge's threshold saves at once.
  await page.getByRole("combobox", { name: "Pages to refresh" }).click();
  await page
    .getByRole("option", { name: "1 year (365 days)", exact: true })
    .click();
  await expect.poll(() => api.patches.at(-1)).toEqual({ staleDays: 365 });
  await expect(
    page.getByRole("combobox", { name: "Pages to refresh" }),
  ).toContainText("1 year (365 days)");

  // The run is logged, with nothing sent while no channel is on.
  const log = page.getByRole("table", { name: "Runs" });
  await expect(log.locator("tbody tr")).toHaveCount(1);
  await expect(log).toContainText("Run now by admin@example.com");
  await expect(log).toContainText("Not sent");

  // Nothing spills sideways, on a phone too.
  const findings = page.locator("section", {
    has: page.getByRole("heading", { name: "Findings" }),
  });
  expect(
    await findings.evaluate(
      (element) => element.scrollWidth - element.clientWidth,
    ),
  ).toBeLessThanOrEqual(0);
});

test("Open in editor lands on the block, on a breakpoint that shows it", async ({
  page,
}) => {
  test.skip(
    test.info().project.name !== "desktop",
    "The editor's panels need a wide screen",
  );
  await stub(page);
  // The contact page, with its FAQ list (near the bottom) shown on phones only.
  const contact = siteTemplate.find((item) => item.slug === "contact");
  if (!contact) throw new Error("No contact page in the template");
  const content = templateContent(contact);
  const [faqId, faq] =
    Object.entries(content).find(
      ([, node]) => node.type.resolvedName === "FaqList",
    ) ?? [];
  if (!faqId || !faq) throw new Error("No FAQ list on the contact page");
  faq.props.style = {
    desktop: { display: "none" },
    phone: { display: "block" },
  };
  await page.route("**/api/admin/pages/page_contact", (route) =>
    route.fulfill({
      json: {
        id: "page_contact",
        slug: "contact",
        title: contact.title,
        description: "",
        status: "published",
        hasUnpublishedChanges: false,
        publishedAt: now,
        updatedAt: now,
        updatedBy: "user_e2e",
        content,
      },
    }),
  );

  await page.goto(`/admin/pages/page_contact/edit?node=${faqId}`);
  await expect(
    page.getByRole("button", { name: "Phone width", pressed: true }),
  ).toBeVisible();
  // Selected, with its fields in the Style panel: the Anchor id that
  // in-page links land on among them.
  await expect(page.getByLabel("Anchor id")).toHaveValue("faqs");
  await expect(
    page.getByText("What do I get when I clone WithSeismic Starter?").first(),
  ).toBeInViewport();
});

test("a clean site celebrates, a stopped audit says why, and viewers read without running", async ({
  page,
}) => {
  await stub(page, {
    role: "viewer",
    siteAudit: {
      audit: clean,
      run: null,
      running: null,
      failed: {
        at: new Date().toISOString(),
        message:
          "The audit stopped before it finished, so nothing was sent. Run it again; if it keeps stopping, the server log has the reason.",
      },
    },
  });
  await page.goto("/admin/automations?recipe=site-audit");
  await expect(page.getByText("All clear")).toBeVisible();
  await expect(page.getByText(/Every link lands/)).toBeVisible();
  const stopped = page
    .getByRole("alert")
    .filter({ hasText: "The last audit didn't finish" });
  await expect(stopped).toContainText("The last audit didn't finish");
  await expect(stopped).toContainText("the server log has the reason");
  await expect(page.getByRole("button", { name: "Run now" })).toHaveCount(0);
  await expect(
    page.getByRole("combobox", { name: "Pages to refresh" }),
  ).toBeDisabled();
  await expect(
    page.getByText(
      "Every published page has changed in the last 6 months (180 days).",
    ),
  ).toBeVisible();
});

test("Run now during someone else's audit says who started it, and a run that stops shows why", async ({
  page,
}) => {
  await stub(page, {
    startedBy: "ada@example.com",
    fails:
      "The audit stopped answering, perhaps because the server restarted, so nothing was sent. Run it again.",
  });
  await page.goto("/admin/automations?recipe=site-audit");
  await page.getByRole("button", { name: "Run now" }).click();
  await expect(
    page.getByText("Already running, started by ada@example.com"),
  ).toBeVisible();
  await expect(
    page.getByText("Started by ada@example.com.", { exact: true }),
  ).toBeVisible();
  // It stops: no "finished", the reason instead.
  const stopped = page
    .getByRole("alert")
    .filter({ hasText: "The last audit didn't finish" });
  await expect(stopped).toContainText("perhaps because the server restarted");
  await expect(page.getByText("The site audit didn't finish")).toBeVisible();
  await expect(page.getByText("Site audit finished")).toHaveCount(0);
  await expect(page.getByRole("progressbar")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Run now", exact: true }),
  ).toBeEnabled();
  // The run log keeps it, as stopped.
  await expect(page.getByRole("table", { name: "Runs" })).toContainText(
    "Run now by ada@example.com",
  );
});
