import { expect, test } from "@playwright/test";
import type { AiAgentsReport } from "@repo/contracts";
import { stubShell } from "./shell";

// Admin → Analytics → AI agents & Site Settings AI policy presets (PRD 186).
const now = "2026-12-13T12:00:00.000Z";

function makeReport(overrides: Partial<AiAgentsReport> = {}): AiAgentsReport {
  return {
    days: 30,
    robotsPolicy: "welcome_all",
    filters: { intent: null, provider: null, bot: null, path: null },
    totals: {
      hits: 420,
      userFetchHits: 120,
      searchHits: 190,
      trainingHits: 110,
      uniquePages: 8,
      uniqueBots: 4,
      llmsTxtHits: 95,
      errorHits: 2,
      errorRate: 2 / 420,
      humanReferrals: 34,
      humanSignups: 5,
    },
    daily: [
      {
        day: "2026-12-11",
        total: 120,
        userFetch: 35,
        search: 55,
        training: 30,
      },
      {
        day: "2026-12-12",
        total: 145,
        userFetch: 40,
        search: 65,
        training: 40,
      },
      {
        day: "2026-12-13",
        total: 155,
        userFetch: 45,
        search: 70,
        training: 40,
      },
    ],
    bots: [
      {
        botId: "chatgpt-user",
        botName: "ChatGPT-User",
        provider: "openai",
        providerLabel: "OpenAI / ChatGPT",
        intent: "user_fetch",
        description: "Live ChatGPT fetch",
        hits: 120,
        uniquePages: 6,
        errorHits: 0,
        lastSeenAt: now,
        robotsStatus: "allowed",
      },
      {
        botId: "claude-searchbot",
        botName: "Claude-SearchBot",
        provider: "anthropic",
        providerLabel: "Anthropic / Claude",
        intent: "search",
        description: "Anthropic search indexer",
        hits: 190,
        uniquePages: 7,
        errorHits: 0,
        lastSeenAt: now,
        robotsStatus: "allowed",
      },
      {
        botId: "gptbot",
        botName: "GPTBot",
        provider: "openai",
        providerLabel: "OpenAI / ChatGPT",
        intent: "training",
        description: "OpenAI training crawler",
        hits: 110,
        uniquePages: 5,
        errorHits: 2,
        lastSeenAt: now,
        robotsStatus: "allowed",
      },
    ],
    providers: [
      {
        provider: "openai",
        label: "OpenAI / ChatGPT",
        hits: 230,
        userFetchHits: 120,
        searchHits: 0,
        trainingHits: 110,
        humanReferrals: 22,
        humanSignups: 3,
      },
      {
        provider: "anthropic",
        label: "Anthropic / Claude",
        hits: 190,
        userFetchHits: 0,
        searchHits: 190,
        trainingHits: 0,
        humanReferrals: 12,
        humanSignups: 2,
      },
    ],
    pages: [
      {
        path: "/llms.txt",
        resourceKind: "llms_txt",
        hits: 95,
        userFetchHits: 40,
        searchHits: 35,
        trainingHits: 20,
        uniqueBots: 3,
        errorHits: 0,
        humanReferrals: 0,
        lastStatus: 200,
        lastSeenAt: now,
      },
      {
        path: "/pricing",
        resourceKind: "page",
        hits: 160,
        userFetchHits: 55,
        searchHits: 75,
        trainingHits: 30,
        uniqueBots: 3,
        errorHits: 0,
        humanReferrals: 18,
        lastStatus: 200,
        lastSeenAt: now,
      },
    ],
    machineFiles: [
      {
        path: "/llms.txt",
        label: "llms.txt",
        hits: 95,
        uniqueBots: 3,
        lastSeenAt: now,
      },
      {
        path: "/llms-full.txt",
        label: "llms-full.txt",
        hits: 42,
        uniqueBots: 2,
        lastSeenAt: now,
      },
      {
        path: "/sitemap.xml",
        label: "sitemap.xml",
        hits: 18,
        uniqueBots: 2,
        lastSeenAt: now,
      },
      {
        path: "/robots.txt",
        label: "robots.txt",
        hits: 25,
        uniqueBots: 3,
        lastSeenAt: now,
      },
    ],
    recent: [
      {
        id: "hit-1",
        botId: "chatgpt-user",
        botName: "ChatGPT-User",
        provider: "openai",
        providerLabel: "OpenAI / ChatGPT",
        intent: "user_fetch",
        path: "/pricing",
        resourceKind: "page",
        statusCode: 200,
        occurredAt: now,
      },
    ],
    ...overrides,
  };
}

test("Admin → Analytics → AI agents renders metrics, filters by bot/path, and links CSV export", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await stubShell(page);

  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({
      json: {
        session: {
          id: "session_ai_e2e",
          userId: "user_ai_e2e",
          activeOrganizationId: null,
          expiresAt: "2027-01-01T00:00:00.000Z",
          createdAt: now,
          updatedAt: now,
        },
        user: {
          id: "user_ai_e2e",
          name: "Admin",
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

  const seenQueries: string[] = [];
  await page.route("**/api/admin/analytics/ai-agents*", (route) => {
    const url = new URL(route.request().url());
    seenQueries.push(url.search);
    const bot = url.searchParams.get("bot");
    const path = url.searchParams.get("path");
    const report = makeReport({
      filters: {
        intent: null,
        provider: null,
        bot,
        path,
      },
    });
    return route.fulfill({ json: report });
  });

  await page.goto("/admin/analytics?view=ai");
  await expect(
    page.getByText("AI visits", { exact: true }).first(),
  ).toBeVisible();
  await expect(page.getByText("420", { exact: true })).toBeVisible();
  await expect(
    page.getByText("Live user fetches", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("AI → Human referrals", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Welcoming all AI")).toBeVisible();

  // Machine-readable files strip shows /llms.txt hits.
  await expect(
    page.getByRole("link", { name: "/llms.txt", exact: true }),
  ).toBeVisible();

  // Clicking a bot row narrows the URL and re-queries with bot=chatgpt-user.
  const botsTable = page.getByRole("region", { name: "AI bots & crawlers" });
  await botsTable.getByText("ChatGPT-User").click();
  await expect(page).toHaveURL(/aiBot=chatgpt-user/);
  await expect(
    page.getByRole("button", { name: /Bot: chatgpt-user/i }),
  ).toBeVisible();

  // Export CSV link carries active filter parameters.
  const exportHref = await page
    .getByRole("link", { name: /Export CSV/i })
    .getAttribute("href");
  expect(exportHref).toContain("/api/admin/analytics/ai-agents/export?");
  expect(exportHref).toContain("bot=chatgpt-user");

  // Clearing filters removes the URL query param.
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(page).not.toHaveURL(/aiBot=/);
  expect(seenQueries.some((q) => q.includes("bot=chatgpt-user"))).toBe(true);
  expect(errors).toEqual([]);
});

test("Site Settings AI crawler policy presets populate robots.txt while keeping custom rules", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await stubShell(page);

  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({
      json: {
        session: {
          id: "session_ai_site",
          userId: "user_ai_site",
          activeOrganizationId: null,
          expiresAt: "2027-01-01T00:00:00.000Z",
          createdAt: now,
          updatedAt: now,
        },
        user: {
          id: "user_ai_site",
          name: "Admin",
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

  await page.route("**/api/admin/site/settings", (route) =>
    route.fulfill({
      json: {
        name: "Acme",
        summary: "Tools for teams",
        shareImage: "",
        robots: "User-agent: CustomScraper\nDisallow: /",
        googleVerification: "",
        timeZone: "UTC",
        updatedAt: now,
        defaults: { name: "Acme", summary: "Tools for teams" },
      },
    }),
  );

  await page.goto("/admin/site");
  const robotsBox = page.getByLabel("Extra robots.txt lines");
  await expect(robotsBox).toHaveValue("User-agent: CustomScraper\nDisallow: /");

  await page
    .getByRole("button", { name: "Allow AI search, block training" })
    .click();
  await expect(robotsBox).toHaveValue(/User-agent: CustomScraper/);
  await expect(robotsBox).toHaveValue(/User-agent: GPTBot/);
  await expect(robotsBox).not.toHaveValue(/User-agent: OAI-SearchBot/);

  await page.getByRole("button", { name: "Welcome all AI" }).click();
  await expect(robotsBox).toHaveValue("User-agent: CustomScraper\nDisallow: /");
  expect(errors).toEqual([]);
});
