import { expect, type Page, test } from "@playwright/test";
import type {
  SupportInbox,
  SupportReport,
  SupportReportDays,
} from "@repo/contracts";
import { cancelledApiFetch } from "./page-errors";
import { stubShell } from "./shell";

// Admin → Support → Reports (PRD 143, part B1), against a stubbed API. An
// admin opens Reports from the inbox, reads the tiles, the agent's row and
// the CSV link for the range, and switches the range (the address, Back
// and the CSV link follow); an empty range says so; the read-only demo
// reads it all but the zip of every conversation (part B2), which an
// admin asks for. How the figures are counted, and the CSV itself, are
// tested against a database in apps/server.
const ago = (minutes: number) =>
  new Date(Date.now() - minutes * 60_000).toISOString();

const me = { id: "user_e2e", name: "Ada Admin", image: null };

const session = (role: "admin" | "viewer") => ({
  session: {
    id: "session_e2e",
    userId: me.id,
    activeOrganizationId: null,
    expiresAt: "2027-01-01T00:00:00.000Z",
    createdAt: ago(60),
    updatedAt: ago(60),
  },
  user: {
    id: me.id,
    name: me.name,
    email: "ada@example.com",
    emailVerified: true,
    onboardedAt: "2026-01-01T00:00:00.000Z",
    role,
    createdAt: ago(60),
    updatedAt: ago(60),
  },
});

const overview = {
  users: 12,
  admins: 2,
  newUsers30d: 3,
  organisations: 4,
  activeSubscriptions: 2,
  pastDueSubscriptions: 0,
  affiliates: 1,
  pendingApplications: 0,
  pages: 1,
  publishedPages: 0,
  supportOpen: 1,
};

const none = { good: 0, okay: 0, bad: 0, goodShare: null };

/** `count` days to `to`, oldest first, as the server sends them. */
function daysTo(to: string, count: number) {
  const end = Date.parse(`${to}T00:00:00Z`);
  return Array.from({ length: count }, (_, at) => {
    const date = new Date(end - (count - 1 - at) * 86_400_000)
      .toISOString()
      .slice(0, 10);
    return { date, started: at % 3, replies: (at % 3) * 2, resolved: at % 2 };
  });
}

function report(
  days: SupportReportDays,
  overrides: Partial<SupportReport> = {},
): SupportReport {
  const byDay = daysTo("2026-12-08", days);
  return {
    days,
    from: byDay[0]?.date ?? "2026-12-08",
    to: "2026-12-08",
    timezone: "Europe/London",
    officeHours: true,
    conversations: 42,
    notAnswered: 3,
    firstResponse: { count: 39, median: 12, p90: 185 },
    resolve: { count: 30, median: 26 * 60, p90: 52 * 60 },
    ratings: { good: 9, okay: 1, bad: 1, goodShare: 9 / 11 },
    byDay,
    people: [
      {
        id: me.id,
        name: me.name,
        agent: false,
        conversations: 20,
        replies: 51,
        firstResponseMedian: 9,
        ratings: { good: 6, okay: 1, bad: 0, goodShare: 6 / 7 },
      },
      {
        id: "user_ben",
        name: "Ben Ito",
        agent: false,
        conversations: 14,
        replies: 30,
        firstResponseMedian: 25,
        ratings: { good: 3, okay: 0, bad: 1, goodShare: 0.75 },
      },
      {
        id: null,
        name: "Assistant",
        agent: true,
        conversations: 8,
        replies: 12,
        firstResponseMedian: 0.5,
        ratings: none,
      },
    ],
    ...overrides,
  };
}

async function stub(
  page: Page,
  {
    role = "admin",
    reports = {},
  }: {
    role?: "admin" | "viewer";
    reports?: Partial<Record<SupportReportDays, SupportReport>>;
  } = {},
) {
  const state = { asked: [] as string[], exports: [] as string[] };
  await stubShell(page);
  await page.route("**/api/admin/**", (route) =>
    route.fulfill({ status: 404, json: { error: { message: "Not stubbed" } } }),
  );
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ json: session(role) }),
  );
  await page.route("**/api/admin/overview", (route) =>
    route.fulfill({ json: overview }),
  );
  // The inbox's stream: ready, and nothing changes.
  await page.route(
    (url) => url.pathname === "/api/realtime",
    (route) => {
      const topics = (
        new URL(route.request().url()).searchParams.get("topics") ?? ""
      ).split(",");
      return route.fulfill({
        status: 200,
        headers: {
          "content-type": "text/event-stream",
          "cache-control": "no-cache",
        },
        body: [
          "retry: 400",
          "",
          "event: ready",
          `data: ${JSON.stringify({ topic: `user:${me.id}`, data: { topics } })}`,
          "",
          "",
        ].join("\n"),
      });
    },
  );
  await page.route(
    (url) => url.pathname === "/api/admin/support/conversations",
    (route) => {
      const json: SupportInbox = {
        conversations: [
          {
            id: "c_nia",
            status: "open",
            subject: "Can I move my plan to annual?",
            customer: {
              contactId: "ct_nia",
              name: "Nia Okafor",
              email: "nia@example.com",
              userId: "user_nia",
              blocked: false,
            },
            assignee: null,
            surface: "app",
            startedPath: "/account/billing",
            preview: "Also, is there a discount?",
            previewKind: "customer",
            unread: false,
            snoozedUntil: null,
            lastMessageAt: ago(2),
            createdAt: ago(20),
          },
        ],
        counts: { open: 1, waiting: 0, snoozed: 0, mine: 0, unassigned: 1 },
        team: [me],
        hasMore: false,
      };
      return route.fulfill({ json });
    },
  );
  // Every conversation as a zip (part B2): none yet, then one building.
  let building = false;
  await page.route(
    (url) => url.pathname === "/api/admin/support/export",
    (route) => {
      const method = route.request().method();
      state.exports.push(method);
      if (method === "POST") building = true;
      return route.fulfill({
        status: method === "POST" ? 202 : 200,
        json: {
          export: building
            ? {
                id: "export_e2e",
                status: "building",
                createdAt: ago(0),
                expiresAt: ago(-1440),
                readyAt: null,
                bytes: null,
                fileName: null,
                error: null,
                downloadUrl: null,
              }
            : null,
          remaining: building ? 2 : 3,
          emails: true,
        },
      });
    },
  );
  await page.route(
    (url) => url.pathname === "/api/admin/support/reports",
    (route) => {
      const url = new URL(route.request().url());
      state.asked.push(url.search);
      const days = Number(url.searchParams.get("days")) as SupportReportDays;
      return route.fulfill({ json: reports[days] ?? report(days) });
    },
  );
  return state;
}

const errorsOf = new WeakMap<Page, string[]>();
test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  errorsOf.set(page, errors);
  page.on("pageerror", (error) => {
    if (!cancelledApiFetch(page, error.message)) errors.push(error.message);
  });
});
test.afterEach(async ({ page }) => {
  expect(errorsOf.get(page) ?? []).toEqual([]);
});

const overflowsSideways = (page: Page) =>
  page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );
const totals = (page: Page) => page.getByRole("region", { name: "Totals" });
const range = (page: Page) => page.getByRole("radiogroup", { name: "Range" });
const csvLink = (page: Page) =>
  page.getByRole("link", { name: "Download CSV" });

test("an admin opens Reports from the inbox, reads the range and switches it", async ({
  page,
}) => {
  const state = await stub(page, {
    reports: {
      7: report(7, {
        conversations: 9,
        notAnswered: 0,
        firstResponse: { count: 9, median: 40, p90: 95 },
        ratings: { good: 2, okay: 0, bad: 0, goodShare: 1 },
      }),
    },
  });
  await page.goto("/admin/support");
  await page
    .getByRole("region", { name: "Conversations" })
    .getByRole("link", { name: "Reports", exact: true })
    .click();
  await expect(page).toHaveURL(/\/admin\/support\/reports\?days=30$/);
  await expect(
    page.getByRole("heading", { name: "Support reports" }),
  ).toBeVisible();

  // The tiles, in people's units, and the clock they're on.
  await expect(totals(page)).toContainText("42");
  await expect(totals(page)).toContainText("3 not answered yet");
  await expect(totals(page)).toContainText("12 min");
  await expect(totals(page)).toContainText("90th percentile 3 h 5 min");
  await expect(totals(page)).toContainText("1 d 2 h");
  await expect(totals(page)).toContainText("90th percentile 2 d 4 h");
  await expect(totals(page)).toContainText("82% good");
  await expect(totals(page)).toContainText("9 good · 1 okay · 1 bad");
  await expect(totals(page)).toContainText(
    "Times count office hours only. Days and times are in Europe/London.",
  );
  await expect(
    page.getByRole("img", {
      name: "Conversations started and resolved each day, last 30 days",
    }),
  ).toBeVisible();

  // Each person, the agent marked as the agent.
  const agent = page.getByRole("row").filter({ hasText: "Assistant" });
  await expect(agent).toContainText("Agent");
  await expect(agent).toContainText("under a minute");
  await expect(
    page.getByRole("row").filter({ hasText: "Ben Ito" }),
  ).toContainText("3 of 4 good");
  await expect(csvLink(page)).toHaveAttribute(
    "href",
    "/api/admin/support/reports.csv?days=30",
  );
  // The table scrolls inside itself; the page never does.
  expect(await overflowsSideways(page)).toBe(false);

  // Another range: the address, the figures and the CSV follow.
  await range(page).getByRole("radio", { name: "Last 7 days" }).click();
  await expect(page).toHaveURL(/\/admin\/support\/reports\?days=7$/);
  await expect(totals(page)).toContainText("40 min");
  await expect(totals(page)).toContainText("100% good");
  await expect(totals(page)).not.toContainText("not answered yet");
  await expect(csvLink(page)).toHaveAttribute(
    "href",
    "/api/admin/support/reports.csv?days=7",
  );
  await expect(
    range(page).getByRole("radio", { name: "Last 7 days" }),
  ).toHaveAttribute("data-state", "on");
  // Each range read, and nothing else (a refetch may repeat one).
  expect([...new Set(state.asked)]).toEqual(["?days=30", "?days=7"]);

  // Back walks the range.
  await page.goBack();
  await expect(page).toHaveURL(/\/admin\/support\/reports\?days=30$/);
  await expect(totals(page)).toContainText("3 not answered yet");

  await expect(csvLink(page)).toHaveAttribute(
    "href",
    "/api/admin/support/reports.csv?days=30",
  );

  await page.getByRole("link", { name: "Back to Support" }).click();
  await expect(page).toHaveURL(/\/admin\/support$/);
});

test("an empty range says so", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "Once is enough");
  await stub(page, {
    reports: {
      90: report(90, {
        conversations: 0,
        notAnswered: 0,
        firstResponse: { count: 0, median: null, p90: null },
        resolve: { count: 0, median: null, p90: null },
        ratings: none,
        people: [],
      }),
    },
  });
  await page.goto("/admin/support/reports?days=90");
  await expect(
    page.getByText("No conversations in the last 90 days."),
  ).toBeVisible();
  await expect(totals(page)).toBeHidden();
  await expect(
    range(page).getByRole("radio", { name: "Last 90 days" }),
  ).toHaveAttribute("data-state", "on");
});

test("the read-only demo reads Reports and its CSV", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "Once is enough");
  const state = await stub(page, { role: "viewer" });
  await page.goto("/admin/support/reports?days=30");
  await expect(totals(page)).toContainText("42");
  await expect(csvLink(page)).toHaveAttribute(
    "href",
    "/api/admin/support/reports.csv?days=30",
  );
  // The zip of every conversation is admins' only: not even read.
  const card = page.getByRole("region", { name: "Download all conversations" });
  await expect(
    card.getByText("Only admins can download every conversation."),
  ).toBeVisible();
  await expect(
    card.getByRole("button", { name: "Download all conversations" }),
  ).toBeDisabled();
  expect(state.exports).toEqual([]);
});

test("an admin asks for every conversation as a zip (PRD 143, part B2)", async ({
  page,
}) => {
  const state = await stub(page);
  await page.goto("/admin/support/reports?days=30");
  const card = page.getByRole("region", { name: "Download all conversations" });
  await card.scrollIntoViewIfNeeded();
  await card
    .getByRole("button", { name: "Download all conversations" })
    .click();
  await expect(card.getByText(/Building your zip/)).toBeVisible();
  await expect(
    card.getByRole("button", { name: "Ask for a new one" }),
  ).toBeDisabled();
  expect(state.exports).toContain("POST");
  expect(await overflowsSideways(page)).toBe(false);
});
