import { type Page as BrowserPage, expect, test } from "@playwright/test";
import type { AnalyticsContent, ContentPage } from "@repo/contracts";
import { stubShell } from "./shell";

const now = "2026-11-29T10:00:00.000Z";

const row = (page: Partial<ContentPage> & { path: string }): ContentPage => ({
  title: null,
  kind: "page",
  newVisitors: 0,
  earlierVisitors: 0,
  falling: false,
  sessions: 0,
  nextSteps: 0,
  exits: 0,
  signUps: 0,
  paid: 0,
  updatedAt: "2026-11-01T00:00:00.000Z",
  staleDays: null,
  ...page,
});

const pages: ContentPage[] = [
  row({
    path: "/compare/starter-vs-building-it-yourself",
    title: "The starter vs building it yourself",
    newVisitors: 140,
    sessions: 200,
    nextSteps: 90,
    exits: 60,
    signUps: 12,
    paid: 3,
  }),
  row({
    path: "/answers/how-much-does-it-cost",
    title: "How much does it cost?",
    kind: "answer",
    newVisitors: 300,
    earlierVisitors: 800,
    falling: true,
    sessions: 320,
    nextSteps: 40,
    exits: 250,
    signUps: 4,
  }),
  row({
    path: "/about",
    title: "About",
    newVisitors: 5,
    sessions: 30,
    nextSteps: 10,
    exits: 12,
    updatedAt: "2026-04-20T00:00:00.000Z",
    staleDays: 223,
  }),
];

function report(page: string | null): AnalyticsContent {
  return {
    days: 30,
    page,
    staleAfterDays: 180,
    funnel: page
      ? {
          landed: 140,
          tookStep: 50,
          signedUp: 12,
          paid: 3,
          signedUpAfterStep: 9,
          signedUpWithoutStep: 3,
        }
      : {
          landed: 900,
          tookStep: 200,
          signedUp: 40,
          paid: 6,
          signedUpAfterStep: 30,
          signedUpWithoutStep: 10,
        },
    pages,
  };
}

async function admin(page: BrowserPage) {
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
          role: "admin",
          createdAt: now,
          updatedAt: now,
        },
      },
    }),
  );
  await page.route("**/api/admin/overview", (route) =>
    route.fulfill({
      json: {
        users: 12,
        admins: 1,
        newUsers30d: 3,
        organisations: 4,
        activeSubscriptions: 2,
        pastDueSubscriptions: 0,
        affiliates: 1,
        pendingApplications: 0,
        pages: 30,
        publishedPages: 28,
      },
    }),
  );
  await page.route("**/api/admin/analytics/content*", (route) => {
    const url = new URL(route.request().url());
    return route.fulfill({ json: report(url.searchParams.get("page")) });
  });
}

test("the content view shows the funnel, credits pages and narrows to one landing page", async ({
  page,
}) => {
  await admin(page);
  await page.goto("/admin/analytics?view=content");

  const funnel = page.getByRole("list", { name: "From first visit to paying" });
  await expect(funnel.getByRole("listitem")).toHaveCount(4);
  await expect(funnel.getByRole("listitem").first()).toContainText("900");
  await expect(funnel.getByRole("listitem").nth(2)).toContainText("4%");
  await expect(
    page.getByText(
      /signed up 15% of the time, against 1% for those who didn't/,
    ),
  ).toBeVisible();
  await expect(page.getByText("Stale · 7 months")).toBeVisible();
  await expect(page.getByText("Falling · 63% fewer")).toBeVisible();
  await expect(
    page.getByText("1 page brings in half the new visitors or fewer", {
      exact: false,
    }),
  ).toBeVisible();
  await expect(
    page.getByText("1 published page hasn't changed in 180 days.", {
      exact: false,
    }),
  ).toBeVisible();

  // Choosing a page narrows the funnel to visitors who first landed there.
  await page
    .getByRole("row", { name: /The starter vs building it yourself/ })
    .click();
  await expect(page).toHaveURL(
    /page=%2Fcompare%2Fstarter-vs-building-it-yourself/,
  );
  await expect(page.getByText("Visitors who first landed on")).toBeVisible();
  await expect(funnel.getByRole("listitem").first()).toContainText("140");
  await page.getByRole("button", { name: "Show every landing page" }).click();
  await expect(page).not.toHaveURL(/page=/);
  await expect(funnel.getByRole("listitem").first()).toContainText("900");

  // Needs a look puts the page nobody has touched on top, then falling ones.
  await page.getByRole("radio", { name: "Needs a look" }).click();
  await expect(page).toHaveURL(/sort=stale/);
  await expect(page.getByRole("row").nth(1)).toContainText("About");
  await expect(page.getByRole("row").nth(2)).toContainText("How much");

  // Traffic is one click away and keeps the window.
  await page.getByRole("radio", { name: "Traffic" }).click();
  await expect(page).not.toHaveURL(/view=/);
});
