import { expect, type Page, test } from "@playwright/test";
import { siteTemplate, templateContent } from "@repo/contracts";

// The pricing page's first screen (the follow-ups of 2026-12-09): the plans
// start right under the hero, with no empty band between them, and on a
// phone the first plan's price is on the first screen, its card showing the
// price under the plan's name. Against a stubbed API with the template's
// pages.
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
  await page.route("**/api/billing/plans", (route) =>
    route.fulfill({
      json: { sold: ["pro", "team"], yearly: ["pro", "team"], samples: true },
    }),
  );
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) =>
      route.fulfill({
        json: {
          page: stored("pricing"),
          header: stored("site-header"),
          footer: stored("site-footer"),
          experiments: [],
        },
      }),
  );
}

test("the plans start right under the pricing hero", async ({ page }) => {
  await site(page);
  await page.goto("/pricing");
  const demo = page.getByRole("main").getByRole("link", {
    name: "Open the demo",
  });
  const monthly = page.getByRole("radio", { name: "Monthly" });
  await expect(monthly).toBeVisible();
  const switcher = page.locator("fieldset", { has: monthly });
  const gap = async () => {
    const hero = await demo.boundingBox();
    const prices = await switcher.boundingBox();
    if (!hero || !prices) throw new Error("No hero buttons or price switch");
    return prices.y - (hero.y + hero.height);
  };
  // The hero's own bottom padding parts them, and nothing else: before,
  // the plans' top padding doubled it into an empty band. Polled, as the
  // hero's buttons slide up into place as it appears.
  await expect.poll(gap).toBeLessThanOrEqual(100);
  expect(await gap()).toBeGreaterThan(0);
});

test("a phone's first screen shows the first plan's price", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "mobile", "a phone's screen");
  await site(page);
  await page.goto("/pricing");
  const free = page.getByRole("heading", { name: "Free", exact: true });
  const price = page.getByText("£0", { exact: true });
  await expect(price).toBeInViewport({ ratio: 1 });
  // Its card shows the price under the plan's name, before its line.
  const name = await free.boundingBox();
  const amount = await price.boundingBox();
  const line = await page
    .getByText("For trying the app on your own", { exact: false })
    .boundingBox();
  if (!name || !amount || !line) throw new Error("No first plan card");
  expect(amount.y).toBeGreaterThan(name.y);
  expect(line.y).toBeGreaterThan(amount.y);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
