import { expect, type Page, test } from "@playwright/test";
import { siteTemplate, templateContent } from "@repo/contracts";

// The changelog page, paged on every screen (the follow-ups of 2026-12-09):
// ten entries a page, Newer and Older under them, and the days by month
// above them, each a link to its day on its page. Against a stubbed API;
// the server render's paging is ssr-changelog.test.tsx.
const now = "2026-12-09T10:00:00.000Z";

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

/** 25 entries over three days in two months: three pages. */
const days = [
  ["2026-12-02", 12],
  ["2026-12-01", 8],
  ["2026-11-30", 5],
].map(([date, count]) => ({
  date: date as string,
  entries: Array.from({ length: count as number }, (_, n) => ({
    title: `Change ${date} ${n + 1}`,
    kind: "Improved",
    points: ["It works better."],
    tryIt: null,
  })),
}));

async function site(page: Page) {
  await page.route("**/api/**", (route) =>
    route.fulfill({ status: 404, json: { error: { code: "NOT_FOUND" } } }),
  );
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ contentType: "application/json", body: "null" }),
  );
  await page.route("**/api/site/consent", (route) =>
    route.fulfill({ json: { mode: "off", regional: false, required: false } }),
  );
  await page.route("**/api/changelog", (route) =>
    route.fulfill({ json: { days } }),
  );
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) => {
      const path = new URL(route.request().url()).searchParams.get("path");
      return path === "/changelog"
        ? route.fulfill({
            json: {
              page: stored("changelog"),
              header: stored("site-header"),
              footer: stored("site-footer"),
              experiments: [],
            },
          })
        : route.fulfill({ status: 404, json: { message: "No page" } });
    },
  );
}

const shown = (page: Page) =>
  page.getByRole("list", { name: "Releases" }).locator("article:visible");

for (const [name, width, height] of [
  ["a desktop", 1440, 900],
  ["a phone", 390, 844],
] as const)
  test(`on ${name} the changelog shows ten entries a page`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await site(page);
    await page.goto("/changelog");
    await expect(shown(page)).toHaveCount(10);
    await expect(shown(page).first()).toContainText("Change 2026-12-02 1");

    const pager = page.getByRole("navigation", {
      name: "Changelog pages, page 1 of 3",
    });
    await pager.getByRole("link", { name: /Older/ }).click();
    await expect(page).toHaveURL(/\?page=2#releases$/);
    await expect(shown(page)).toHaveCount(10);
    await expect(shown(page).first()).toContainText("Change 2026-12-02 11");

    // The days, by month: November's one day is on the last page.
    const index = page.getByRole("navigation", { name: "Releases by day" });
    await expect(index).toContainText("December 2026");
    await expect(index).toContainText("November 2026");
    await index.getByRole("link", { name: "30 November 2026" }).click();
    await expect(page).toHaveURL(/\?page=3#2026-11-30$/);
    await expect(shown(page)).toHaveCount(5);
    await expect(page.locator('time[datetime="2026-11-30"]')).toBeInViewport();
    await expect(
      index.getByRole("link", { name: "30 November 2026" }),
    ).toHaveAttribute("aria-current", "true");

    // Nothing wider than the screen.
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });
