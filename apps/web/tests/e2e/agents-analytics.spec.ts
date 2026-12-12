import { type Page as BrowserPage, expect, test } from "@playwright/test";

// Admin → Agents → Analytics (PRD 113). The API is stubbed: these runs prove
// the tab's views (part B's Intents and Missing too), its drawers and that
// the range, filter, sort and open drawer live in the URL, on a computer and
// a phone. The numbers, detection,
// sessions and the 403 for non-admins are tested against a database in
// apps/server.
const now = "2026-12-02T10:00:00.000Z";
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

/** A tool as Admin → Agents lists it. */
const agentTool = (name: string) => ({
  name,
  title: name,
  description: "",
  audience: "admin",
  inputSchema: { type: "object" },
  annotations: { readOnlyHint: true, destructiveHint: false },
  enabled: true,
  mode: "on",
  writes: false,
  defaultDescription: "",
  descriptionOverride: null,
  calls: 0,
  errors: 0,
  lastCalledAt: null,
  updatedAt: null,
});

async function signedInAdmin(
  page: BrowserPage,
  role: "admin" | "viewer" = "admin",
) {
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
    route.fulfill({ json: { pendingProposals: 0 } }),
  );
  await page.route("**/api/agent/tools", (route) =>
    route.fulfill({ json: { tools: [] } }),
  );
  await page.route("**/api/admin/agent-tools", (route) =>
    route.fulfill({
      json: {
        tools: [agentTool("create_page"), agentTool("list_site_pages")],
        days: 30,
        mcpPath: "/api/mcp",
        mcpUrl: null,
      },
    }),
  );
}

const totals = (
  calls: number,
  errors: number,
  p95Ms: number | null,
  counted: "distinct" | "daily" = "distinct",
) => ({
  calls,
  errors,
  errorRate: calls ? errors / calls : 0,
  p50Ms: p95Ms === null ? null : Math.round(p95Ms / 6),
  p95Ms,
  sessions: Math.ceil(calls / 9),
  callers: counted === "daily" ? 1.4 : Math.ceil(calls / 30),
  counted,
});

/** A week of calls from Claude Code and Cursor, or just Cursor's. */
function usage(range: string, harness: string | null) {
  const days = range === "24h" ? 24 : Number.parseInt(range, 10);
  const cursor = harness === "Cursor";
  const scale = cursor ? 0.25 : 1;
  const results = {
    tool: "get_experiment_results",
    known: true,
    calls: Math.round(54 * scale),
    errors: 2,
    errorRate: 2 / Math.round(54 * scale),
    p50Ms: 96,
    p95Ms: 1400,
    topHarness: cursor ? "Cursor" : "Claude Code",
    lastError: {
      type: "not_found",
      message: "No experiment has that id",
      at: now,
    },
    series: Array.from({ length: days }, (_, i) => (i % 3) + 1),
  };
  const pages = {
    tool: "list_site_pages",
    known: true,
    calls: Math.round(37 * scale),
    errors: 0,
    errorRate: 0,
    p50Ms: 31,
    p95Ms: 88,
    topHarness: "Claude Code",
    lastError: null,
    series: Array.from({ length: days }, () => 2),
  };
  const missing = {
    tool: "create_page",
    known: false,
    calls: 6,
    errors: 6,
    errorRate: 1,
    p50Ms: 2,
    p95Ms: 4,
    topHarness: "Cursor",
    lastError: { type: "unknown_tool", message: null, at: now },
    series: Array.from({ length: days }, (_, i) => (i === days - 1 ? 6 : 0)),
  };
  // Made-up names past the busiest 100, added up.
  const other = {
    tool: "(other)",
    known: false,
    calls: 3,
    errors: 3,
    errorRate: 1,
    p50Ms: null,
    p95Ms: null,
    topHarness: null,
    lastError: null,
    series: Array.from({ length: days }, () => 0),
  };
  const tools = cursor ? [missing, results] : [results, pages, missing, other];
  const calls = tools.reduce((sum, tool) => sum + tool.calls, 0);
  const errors = tools.reduce((sum, tool) => sum + tool.errors, 0);
  const client = (name: string, version: string, share: number) => ({
    harness: name,
    clientVersion: version,
    calls: Math.round(calls * share),
    errors: name === "Cursor" ? 6 : 2,
    errorRate: (name === "Cursor" ? 6 : 2) / Math.round(calls * share),
    p50Ms: 60,
    p95Ms: 1200,
    lists: 12,
    failingTool:
      name === "Cursor"
        ? { tool: "create_page", errors: 6 }
        : { tool: "get_experiment_results", errors: 2 },
    lastSeen: now,
  });
  // Past 7 days the comparison is whole days (today left out) against as
  // many before, from daily totals.
  const daily = range === "30d" || range === "90d";
  const from =
    range === "24h"
      ? "2026-12-01T11:00:00.000Z"
      : new Date(Date.parse("2026-12-02") - (days - 1) * 8.64e7).toISOString();
  return {
    range,
    harness,
    from,
    to: now,
    bucket: range === "24h" ? "hour" : "day",
    totals: totals(calls, errors, 1240, range === "90d" ? "daily" : "distinct"),
    comparison: {
      from,
      to: daily ? "2026-12-02T00:00:00.000Z" : now,
      current: daily
        ? totals(calls - 10, errors, 1200, "daily")
        : totals(calls, errors, 1240),
      previous: totals(
        Math.round(calls * 0.75),
        4,
        980,
        daily ? "daily" : "distinct",
      ),
    },
    series: Array.from({ length: days }, (_, i) => ({
      at: new Date(
        Date.parse(now) - (days - 1 - i) * (range === "24h" ? 3.6e6 : 8.64e7),
      ).toISOString(),
      calls: 10 + (i % 4) * 3,
      errors: i % 3 === 0 ? 1 : 0,
      p95Ms: 900,
    })),
    tools,
    clients: cursor
      ? [client("Cursor", "2.3.1", 1)]
      : [client("Claude Code", "2.1.0", 0.7), client("Cursor", "2.3.1", 0.3)],
    harnesses: ["Claude Code", "Cursor"],
    sampleCalls: 0,
  };
}

const call = (
  id: string,
  tool: string,
  extra: Record<string, unknown> = {},
) => ({
  id,
  tool,
  at: now,
  ok: true,
  durationMs: 120,
  errorType: null,
  errorMessage: null,
  harness: "Claude Code",
  clientVersion: "2.1.0",
  source: "mcp",
  sessionKey: "c:conversation-1",
  argKeys: ["experimentId"],
  arguments: null,
  response: null,
  intent: null,
  ...extra,
});

const pricingIntent =
  "Checking which pricing experiment is winning so the team can pick a variant before Friday";

const session = {
  key: "c:conversation-1",
  harness: "Claude Code",
  clientVersion: "2.1.0",
  user: { id: "user_e2e", name: "Grace", email: "admin@example.com" },
  explicit: true,
  startedAt: "2026-12-02T09:52:00.000Z",
  endedAt: "2026-12-02T09:58:10.000Z",
  calls: 3,
  errors: 1,
  tools: ["get_experiment_results", "list_site_pages"],
  intent: pricingIntent,
};

/** What agents said they were doing (part B), worded alike together. */
const intents = (range: string) => ({
  range,
  days: 7,
  calls: 100,
  withIntent: 64,
  read: 64,
  clusters: [
    {
      label: pricingIntent,
      calls: 41,
      sessions: 9,
      tools: [
        { tool: "get_experiment_results", calls: 30 },
        { tool: "list_site_pages", calls: 11 },
      ],
      wordings: ["Seeing which pricing test variant is winning"],
      sessionKeys: ["c:conversation-1", "c:conversation-2"],
      lastAt: now,
    },
    {
      label: "Summarising this week's contact form submissions",
      calls: 23,
      sessions: 4,
      tools: [{ tool: "list_site_pages", calls: 23 }],
      wordings: [],
      sessionKeys: ["c:conversation-3"],
      lastAt: now,
    },
  ],
});

/** The Tools and Analytics tabs at the head of Admin → Agents. */
const agentTabs = (page: BrowserPage) =>
  page.getByRole("navigation", { name: "Agents" });

async function analyticsApi(
  page: BrowserPage,
  {
    empty = false,
    samples = 0,
    role = "admin",
  }: { empty?: boolean; samples?: number; role?: "admin" | "viewer" } = {},
) {
  await signedInAdmin(page, role);
  const requests: string[] = [];
  // Sample agent activity (PRD 113, part A2) until an admin removes it.
  let sampleCalls = samples;
  const patches: unknown[] = [];
  // What agents asked for and the names they tried (part B), and the mark
  // an admin puts on create_page.
  let marked = { status: "open", builtTool: null as string | null };
  const missing = (range: string) => ({
    range,
    groups: [
      {
        key: "tool:create_page",
        kind: "unknown_tool",
        label: "create_page",
        count: 6,
        callers: 2,
        lastAt: now,
        examples: [
          {
            goal: "Adding a landing page for the spring sale",
            wanted: null,
            harness: "Cursor",
            sessionKey: "c:conversation-4",
            at: now,
          },
        ],
        suggested: [],
        ...marked,
        updatedAt: marked.status === "open" ? null : now,
      },
      {
        key: "r:request_1",
        kind: "request",
        label: "A tool to schedule a page to publish at a set time",
        count: 3,
        callers: 2,
        lastAt: now,
        examples: [
          {
            goal: "Publishing the launch announcement at 9am on Monday",
            wanted: "A tool to schedule a page to publish at a set time",
            harness: "Claude Code",
            sessionKey: "c:conversation-5",
            at: now,
          },
        ],
        suggested: ["list_site_pages"],
        status: "planned",
        builtTool: null,
        updatedAt: now,
      },
    ],
    feedback: {
      ratings: 4,
      average: 4.3,
      notes: [
        {
          rating: 4,
          note: "Experiments are clear; page editing needs a way to create pages.",
          harness: "Claude Code",
          sessionKey: "c:conversation-5",
          at: now,
        },
      ],
    },
  });
  let settings = {
    captureArguments: false,
    sendToPostHog: true,
    contextParameter: true,
    posthogConfigured: false,
    updatedAt: null as string | null,
  };
  await page.route("**/api/admin/mcp-analytics/**", (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace("/api/admin/mcp-analytics", "");
    requests.push(`${path}${url.search}`);
    const range = url.searchParams.get("range") ?? "7d";
    const harness = url.searchParams.get("harness");
    if (path === "/samples" && route.request().method() === "DELETE") {
      const removed = sampleCalls;
      sampleCalls = 0;
      return route.fulfill({ json: { removed } });
    }
    if (path === "/usage") {
      const body = { ...usage(range, harness), sampleCalls };
      if (empty)
        Object.assign(body, {
          totals: totals(0, 0, null),
          comparison: {
            ...body.comparison,
            current: totals(0, 0, null),
            previous: totals(0, 0, null),
          },
          tools: [],
          clients: [],
          harnesses: [],
        });
      return route.fulfill({ json: body });
    }
    if (path === "/settings") {
      if (route.request().method() === "PATCH") {
        const change = route.request().postDataJSON() as object;
        patches.push(change);
        settings = { ...settings, ...change, updatedAt: now };
      }
      return route.fulfill({ json: settings });
    }
    if (path === "/tools/get_experiment_results")
      return route.fulfill({
        json: {
          tool: "get_experiment_results",
          known: true,
          range,
          days: 7,
          calls: 54,
          errors: [
            {
              type: "not_found",
              count: 2,
              lastMessage: "No experiment has that id",
              lastAt: now,
            },
          ],
          slowest: [
            call("slow_1", "get_experiment_results", { durationMs: 2140 }),
          ],
          harnesses: [
            { harness: "Claude Code", calls: 41 },
            { harness: "Cursor", calls: 13 },
          ],
          parameters: [{ key: "experimentId", calls: 54 }],
          samples: [],
          intents: intents(range).clusters.slice(0, 1),
        },
      });
    if (path === "/intents") return route.fulfill({ json: intents(range) });
    if (path === "/missing") return route.fulfill({ json: missing(range) });
    if (
      path === "/missing/tool%3Acreate_page" &&
      route.request().method() === "PATCH"
    ) {
      const change = route.request().postDataJSON() as {
        status: string;
        builtTool?: string | null;
      };
      patches.push(change);
      marked = { ...marked, ...change, builtTool: change.builtTool ?? null };
      return route.fulfill({ json: { ...marked, updatedAt: now } });
    }
    if (path === "/sessions")
      return route.fulfill({ json: { days: 7, sessions: [session] } });
    if (path === "/sessions/c%3Aconversation-1")
      return route.fulfill({
        json: {
          session,
          calls: [
            call("s1", "list_site_pages", {
              argKeys: [],
              intent: pricingIntent,
            }),
            call("s2", "get_experiment_results", {
              intent: "Reading the winning variant's numbers",
            }),
            call("s3", "get_experiment_results", {
              ok: false,
              errorType: "not_found",
              errorMessage: "No experiment has that id",
            }),
          ],
        },
      });
    return route.fulfill({ status: 404, json: { error: "Not found" } });
  });
  return { requests, patches };
}

test("an admin reads the overview and the range and harness stay in the URL", async ({
  page,
}) => {
  const { requests, patches } = await analyticsApi(page);
  await page.goto("/admin/agents/analytics");
  await expect(
    agentTabs(page).getByRole("link", { name: "Analytics" }),
  ).toHaveAttribute("aria-current", "page");
  await expect(
    agentTabs(page).getByRole("link", { name: "Tools" }),
  ).not.toHaveAttribute("aria-current", "page");
  // 54 + 37 + 6 + 3 calls, against 75 the week before; 11 failed.
  await expect(page.getByText("100", { exact: true })).toBeVisible();
  await expect(
    page.getByText("+33.3% on the 7 days before").first(),
  ).toBeVisible();
  await expect(page.getByText("11.0%", { exact: true })).toBeVisible();
  await expect(page.getByText("1.24 s", { exact: true })).toBeVisible();
  const busiest = page.getByRole("region", { name: "Busiest tools" });
  await expect(busiest.getByText("get_experiment_results")).toBeVisible();
  await expect(busiest.getByText("Not a tool")).toBeVisible();

  await page
    .getByRole("radiogroup", { name: "Range" })
    .getByRole("radio", { name: "30d" })
    .click();
  await expect(page).toHaveURL(/range=30d/);
  // 30 days are compared by whole days, from daily totals.
  await expect(
    page.getByText(/^Changes compare the 29 whole days before today/),
  ).toBeVisible();
  await page.getByRole("combobox", { name: "Harness" }).click();
  await page.getByRole("option", { name: "Cursor" }).click();
  await expect(page).toHaveURL(/harness=Cursor/);
  await expect
    .poll(() => requests)
    .toContain("/usage?range=30d&harness=Cursor");
  await expect(
    page.getByRole("region", { name: "Busiest tools" }).getByRole("row"),
  ).toHaveCount(3);

  // A reload keeps both.
  await page.reload();
  await expect(
    page.getByRole("radiogroup", { name: "Range" }).getByRole("radio", {
      name: "30d",
    }),
  ).toBeChecked();
  await expect(page.getByRole("combobox", { name: "Harness" })).toContainText(
    "Cursor",
  );

  // Settings: full capture is off until an admin turns it on; without a
  // PostHog key, sending can't be turned on.
  const settings = page.getByRole("region", { name: "Analytics settings" });
  const capture = settings.getByRole("switch", {
    name: "Keep arguments and responses",
  });
  await expect(capture).not.toBeChecked();
  await expect(
    settings.getByRole("switch", { name: "Send MCP events to PostHog" }),
  ).toBeDisabled();
  await expect(
    settings.getByText(/no MCP data leaves the server/),
  ).toBeVisible();
  await capture.click();
  await expect(capture).toBeChecked();
  // Part B: tools offer agents the context argument until it's turned off.
  const context = settings.getByRole("switch", {
    name: "Ask agents what they're doing",
  });
  await expect(context).toBeChecked();
  await context.click();
  await expect(context).not.toBeChecked();
  expect(patches).toEqual([
    { captureArguments: true },
    { contextParameter: false },
  ]);
});

test("the tools table sorts, and a tool's drawer opens from the URL", async ({
  page,
  isMobile,
}) => {
  await analyticsApi(page);
  await page.goto("/admin/agents/analytics?view=tools");
  const tools = page.getByRole("region", { name: "Tools", exact: true });
  const firstTool = tools.getByRole("row").nth(1).locator("code");
  await expect(firstTool).toHaveText("get_experiment_results");
  await tools.getByRole("radio", { name: "Error rate" }).click();
  await expect(page).toHaveURL(/sort=errors/);
  await expect(firstTool).toHaveText("create_page");

  // "(other)" adds up the names past the busiest 100, so it has no drawer.
  const other = tools.getByRole("row").filter({ hasText: "(other)" });
  await expect(other.getByText("Added up")).toBeVisible();
  await expect(other).not.toHaveAttribute("tabindex");
  await other.click();
  await expect(page).not.toHaveURL(/tool=/);

  // From the keyboard: Enter opens a tool's drawer, Escape closes it and
  // focus goes back to its row. On a phone the drawer covers the page, so
  // it takes focus while it's open.
  const drawer = page.getByRole("complementary", { name: "Details" });
  const row = tools
    .getByRole("row")
    .filter({ hasText: "get_experiment_results" });
  await row.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/tool=get_experiment_results/);
  await expect(drawer.getByText("No experiment has that id")).toBeVisible();
  if (isMobile) await expect(drawer.getByRole("heading").first()).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page).not.toHaveURL(/tool=/);
  await expect(drawer).toBeHidden();
  await expect(row).toBeFocused();

  await tools.getByText("get_experiment_results").click();
  await expect(page).toHaveURL(/tool=get_experiment_results/);
  await expect(drawer.getByText("No experiment has that id")).toBeVisible();
  await expect(drawer.getByText("2.14 s")).toBeVisible();
  await expect(drawer.getByText("experimentId")).toBeVisible();
  // What the agents calling it said they were doing (part B), whole.
  await expect(
    drawer
      .getByRole("region", { name: "Top intents" })
      .getByText(pricingIntent),
  ).toBeVisible();

  // The drawer's address opens it again.
  await page.reload();
  await expect(drawer.getByText("No experiment has that id")).toBeVisible();
  await drawer.getByRole("button", { name: "Sessions that called it" }).click();
  await expect(page).toHaveURL(/view=sessions/);
  await expect(page).toHaveURL(/tool=get_experiment_results/);
  await expect(
    page.getByRole("region", { name: "Sessions" }).getByText(/^Called/),
  ).toBeVisible();
});

test("clients filter the tab, and a session opens as a timeline", async ({
  page,
  isMobile,
}) => {
  await analyticsApi(page);
  await page.goto("/admin/agents/analytics?view=clients");
  const clients = page.getByRole("region", { name: "Clients" });
  if (!isMobile)
    await expect(
      clients.getByRole("columnheader", { name: "Listings", exact: true }),
    ).toBeVisible();
  await clients.getByText("Cursor").click();
  await expect(page).toHaveURL(/harness=Cursor/);

  await page
    .getByRole("radiogroup", { name: "View" })
    .getByRole("radio", { name: "Sessions" })
    .click();
  await expect(page).toHaveURL(/view=sessions/);
  const sessions = page.getByRole("region", { name: "Sessions" });
  await sessions.getByText("Claude Code").first().click();
  await expect(page).toHaveURL(/session=c%3Aconversation-1/);
  const drawer = page.getByRole("complementary", { name: "Details" });
  await expect(drawer.getByText("The client's conversation")).toBeVisible();
  await expect(drawer.getByText("6 min")).toBeVisible();
  // The session's intent, then each call's only where it changes.
  await expect(drawer.getByText(pricingIntent)).toHaveCount(1);
  await expect(
    drawer.getByText("Reading the winning variant's numbers"),
  ).toBeVisible();
  await expect(drawer.getByText("No experiment has that id")).toBeVisible();
  if (isMobile) {
    // On a phone the drawer covers the page.
    const box = await drawer.boundingBox();
    expect(box?.width).toBe(page.viewportSize()?.width);
  } else {
    await expect(sessions.getByText("admin@example.com")).toBeVisible();
  }
  await drawer.getByRole("button", { name: "Close details" }).click();
  await expect(page).not.toHaveURL(/session=/);
  await expect(page).toHaveURL(/view=sessions/);

  // Listings are counted by UTC day, so over 24 hours the column says which
  // day they start from.
  if (!isMobile) {
    await page.goto("/admin/agents/analytics?view=clients&range=24h");
    await expect(
      page
        .getByRole("region", { name: "Clients" })
        .getByRole("columnheader", { name: /^Listings since / }),
    ).toBeVisible();
  }
});

test("with no calls yet the tab says how to connect an agent", async ({
  page,
}) => {
  await analyticsApi(page, { empty: true });
  await page.goto("/admin/agents/analytics");
  await expect(
    page.getByText("No agent has called in the last 7 days"),
  ).toBeVisible();
  await expect(page.getByText(/^http:\/\/[^/]+\/api\/mcp$/)).toBeVisible();
  await agentTabs(page).getByRole("link", { name: "Tools" }).click();
  await expect(page).toHaveURL(/\/admin\/agents$/);
});

test("the day under way is drawn as so far, not as a fall", async ({
  page,
  isMobile,
}) => {
  await analyticsApi(page);
  await page.goto("/admin/agents/analytics");
  // The chart's last segment, both tiles' and each tool's are dashed.
  const chart = page.getByRole("img", {
    name: "Tool calls and errors each day, 7 days",
  });
  await expect(chart.locator("path[data-so-far]")).toHaveCount(2);
  await expect(
    page
      .getByRole("img", { name: "Tool calls, 7 days" })
      .locator("path[data-so-far]"),
  ).toHaveCount(1);
  // The comparison says what it's against: the same hours a week before.
  await expect(
    page.getByText(
      /^Changes compare with the same days and hours a week before/,
    ),
  ).toBeVisible();
  if (isMobile) return;
  // Hovering today says so.
  const box = await chart.boundingBox();
  if (!box) throw new Error("No chart");
  await page.mouse.move(box.x + box.width - 14, box.y + box.height / 2);
  await expect(page.getByRole("tooltip")).toContainText("2 Dec, so far");
});

test("sample agent activity says so, and an admin removes it", async ({
  page,
}) => {
  const { requests } = await analyticsApi(page, { samples: 1975 });
  await page.goto("/admin/agents/analytics");
  const notice = page.getByText("This board includes sample agent activity");
  await expect(notice).toBeVisible();
  await expect(
    page.getByText(/^1,975 calls in this range are samples/),
  ).toBeVisible();
  await page.getByRole("button", { name: "Remove sample activity" }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("Your agents' own calls stay");
  await dialog.getByRole("button", { name: "Remove sample activity" }).click();
  await expect(
    page.getByText("Removed 1,975 sample agent calls"),
  ).toBeVisible();
  await expect(notice).toBeHidden();
  expect(requests).toContain("/samples");
});

test("a read-only viewer sees the sample note without the button", async ({
  page,
}) => {
  await analyticsApi(page, { samples: 1975, role: "viewer" });
  await page.goto("/admin/agents/analytics?view=sessions");
  await expect(
    page.getByText("This board includes sample agent activity"),
  ).toBeVisible();
  await expect(page.getByText(/An admin can remove them\.$/)).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Remove sample activity" }),
  ).toHaveCount(0);
});

test("intents group what agents said, and an admin marks what was missing", async ({
  page,
  isMobile,
}) => {
  const { requests, patches } = await analyticsApi(page);
  await page.goto("/admin/agents/analytics");
  await page
    .getByRole("radiogroup", { name: "View" })
    .getByRole("radio", { name: "Intents" })
    .click();
  await expect(page).toHaveURL(/view=intents/);
  const intentsView = page.getByRole("region", { name: "Intents" });
  await expect(
    intentsView.getByText(/^64 of 100 calls said what the person was doing/),
  ).toBeVisible();
  const top = intentsView.getByRole("listitem").first();
  await expect(top.getByText(pricingIntent)).toBeVisible();
  await expect(top.getByText("9 sessions · 41 calls")).toBeVisible();
  await expect(
    top.getByText(/Seeing which pricing test variant is winning/),
  ).toBeVisible();
  // A session it came from opens beside it.
  await top.getByRole("button", { name: "Open a session" }).click();
  await expect(page).toHaveURL(/session=c%3Aconversation-1/);
  const drawer = page.getByRole("complementary", { name: "Details" });
  await expect(drawer.getByText("The client's conversation")).toBeVisible();
  await drawer.getByRole("button", { name: "Close details" }).click();
  // A tool it used opens that tool's drawer on Tools.
  await top.getByRole("button", { name: /get_experiment_results/ }).click();
  await expect(page).toHaveURL(/view=tools/);
  await expect(page).toHaveURL(/tool=get_experiment_results/);
  await expect(drawer.getByText("No experiment has that id")).toBeVisible();
  await drawer.getByRole("button", { name: "Close details" }).click();

  // Missing: a name no tool has and a request, most asked first, and the
  // agents' ratings.
  await page.goto("/admin/agents/analytics?view=missing&range=30d");
  const missingView = page.getByRole("region", { name: "Missing" });
  const [unknown, asked] = [
    missingView.getByRole("listitem").filter({ hasText: "No such tool" }),
    missingView.getByRole("listitem").filter({ hasText: "Asked for" }),
  ];
  await expect(unknown.getByText("create_page")).toBeVisible();
  await expect(
    unknown.getByText(/^Doing: Adding a landing page for the spring sale/),
  ).toBeVisible();
  await expect(
    asked.locator("[data-slot=badge]").filter({ hasText: "Planned" }),
  ).toBeVisible();
  await expect(
    asked.getByRole("button", { name: "list_site_pages" }),
  ).toBeVisible();
  const ratings = page.getByRole("region", { name: "Ratings" });
  await expect(ratings.getByText(/of 5, from 4 ratings/)).toBeVisible();
  await expect(ratings.getByText(/page editing needs a way/)).toBeVisible();
  expect(requests).toContain("/missing?range=30d");

  // Built asks which tool it became; the mark shows once saved.
  await unknown
    .getByRole("combobox", { name: "Mark the create_page tool" })
    .click();
  await page.getByRole("option", { name: "Built", exact: true }).click();
  await unknown.getByRole("combobox", { name: "The tool it became" }).click();
  await page.getByRole("option", { name: "create_page", exact: true }).click();
  await unknown.getByRole("button", { name: "Save" }).click();
  await expect(unknown.getByText(/^Built as/)).toBeVisible();
  expect(patches).toEqual([{ status: "built", builtTool: "create_page" }]);
  await expect(
    unknown.getByRole("combobox", { name: "Mark the create_page tool" }),
  ).toContainText("Built");

  // Nothing spills sideways on a phone.
  if (isMobile) {
    const width = await page.evaluate(
      () => document.documentElement.scrollWidth,
    );
    expect(width).toBeLessThanOrEqual(page.viewportSize()?.width ?? 0);
  }
});

test("a read-only viewer reads Missing without marking it", async ({
  page,
}) => {
  await analyticsApi(page, { role: "viewer" });
  await page.goto("/admin/agents/analytics?view=missing");
  const missingView = page.getByRole("region", { name: "Missing" });
  await expect(missingView.getByText("create_page")).toBeVisible();
  await expect(
    missingView.getByRole("combobox", { name: "Mark the create_page tool" }),
  ).toBeDisabled();
});
