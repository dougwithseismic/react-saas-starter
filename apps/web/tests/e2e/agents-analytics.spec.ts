import { type Page as BrowserPage, expect, test } from "@playwright/test";

// Admin → Agents → Analytics (PRD 113). The API is stubbed: these runs prove
// the tab's views, its drawers and that the range, filter, sort and open
// drawer live in the URL, on a computer and a phone. The numbers, detection,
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

async function signedInAdmin(page: BrowserPage) {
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
  await page.route("**/api/admin/overview", (route) =>
    route.fulfill({ json: { pendingProposals: 0 } }),
  );
  await page.route("**/api/agent/tools", (route) =>
    route.fulfill({ json: { tools: [] } }),
  );
  await page.route("**/api/admin/agent-tools", (route) =>
    route.fulfill({
      json: { tools: [], days: 30, mcpPath: "/api/mcp", mcpUrl: null },
    }),
  );
}

const totals = (calls: number, errors: number, p95Ms: number | null) => ({
  calls,
  errors,
  errorRate: calls ? errors / calls : 0,
  p50Ms: p95Ms === null ? null : Math.round(p95Ms / 6),
  p95Ms,
  sessions: Math.ceil(calls / 9),
  callers: Math.ceil(calls / 30),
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
    calls: Math.round(40 * scale),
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
  const tools = cursor ? [missing, results] : [results, pages, missing];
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
  return {
    range,
    harness,
    from: "2026-11-25T10:00:00.000Z",
    to: now,
    bucket: range === "24h" ? "hour" : "day",
    fromRollups: range === "90d",
    totals: totals(calls, errors, 1240),
    previous: totals(Math.round(calls * 0.75), 4, 980),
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
  ...extra,
});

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
};

/** The Tools and Analytics tabs at the head of Admin → Agents. */
const agentTabs = (page: BrowserPage) =>
  page.getByRole("navigation", { name: "Agents" });

async function analyticsApi(page: BrowserPage, { empty = false } = {}) {
  await signedInAdmin(page);
  const requests: string[] = [];
  const patches: unknown[] = [];
  let settings = {
    captureArguments: false,
    sendToPostHog: true,
    posthogConfigured: false,
    updatedAt: null as string | null,
  };
  await page.route("**/api/admin/mcp-analytics/**", (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace("/api/admin/mcp-analytics", "");
    requests.push(`${path}${url.search}`);
    const range = url.searchParams.get("range") ?? "7d";
    const harness = url.searchParams.get("harness");
    if (path === "/usage") {
      const body = usage(range, harness);
      if (empty)
        Object.assign(body, {
          totals: totals(0, 0, null),
          previous: totals(0, 0, null),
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
        },
      });
    if (path === "/sessions")
      return route.fulfill({ json: { days: 7, sessions: [session] } });
    if (path === "/sessions/c%3Aconversation-1")
      return route.fulfill({
        json: {
          session,
          calls: [
            call("s1", "list_site_pages", { argKeys: [] }),
            call("s2", "get_experiment_results"),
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
  // 54 + 40 + 6 calls, against 75 the week before; 8 failed.
  await expect(page.getByText("100", { exact: true })).toBeVisible();
  await expect(
    page.getByText("+33.3% on the 7 days before").first(),
  ).toBeVisible();
  await expect(page.getByText("8.0%", { exact: true })).toBeVisible();
  await expect(page.getByText("1.24 s", { exact: true })).toBeVisible();
  const busiest = page.getByRole("region", { name: "Busiest tools" });
  await expect(busiest.getByText("get_experiment_results")).toBeVisible();
  await expect(busiest.getByText("Not a tool")).toBeVisible();

  await page
    .getByRole("radiogroup", { name: "Range" })
    .getByRole("radio", { name: "30d" })
    .click();
  await expect(page).toHaveURL(/range=30d/);
  await page.getByRole("combobox", { name: "Harness" }).selectOption("Cursor");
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
  await expect(page.getByRole("combobox", { name: "Harness" })).toHaveValue(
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
  expect(patches).toEqual([{ captureArguments: true }]);
});

test("the tools table sorts, and a tool's drawer opens from the URL", async ({
  page,
}) => {
  await analyticsApi(page);
  await page.goto("/admin/agents/analytics?view=tools");
  const tools = page.getByRole("region", { name: "Tools", exact: true });
  const firstTool = tools.getByRole("row").nth(1).locator("code");
  await expect(firstTool).toHaveText("get_experiment_results");
  await tools.getByRole("radio", { name: "Error rate" }).click();
  await expect(page).toHaveURL(/sort=errors/);
  await expect(firstTool).toHaveText("create_page");

  await tools.getByText("get_experiment_results").click();
  await expect(page).toHaveURL(/tool=get_experiment_results/);
  const drawer = page.getByRole("complementary", { name: "Details" });
  await expect(drawer.getByText("No experiment has that id")).toBeVisible();
  await expect(drawer.getByText("2.14 s")).toBeVisible();
  await expect(drawer.getByText("experimentId")).toBeVisible();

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
