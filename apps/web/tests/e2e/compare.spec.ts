import { type Page as BrowserPage, expect, test } from "@playwright/test";
import { siteTemplate, starterCode, templateContent } from "@repo/contracts";

// The comparison, alternatives and case study pages of the site template,
// served from a stubbed API with the template's header and footer.
const now = "2026-11-29T10:00:00.000Z";
const template = (slug: string) => {
  const page = siteTemplate.find((item) => item.slug === slug);
  if (!page) throw new Error(`No template page ${slug}`);
  return page;
};
const stored = (slug: string) => {
  const page = template(slug);
  return {
    slug: page.slug,
    title: page.title,
    description: page.description ?? "",
    content: templateContent(page),
    publishedAt: now,
  };
};

async function site(page: BrowserPage) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ contentType: "application/json", body: "null" }),
  );
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) => {
      const path = new URL(route.request().url()).searchParams.get("path");
      return route.fulfill({
        json: {
          page: stored((path ?? "/").slice(1)),
          header: stored("site-header"),
          footer: stored("site-footer"),
          experiments: [],
        },
      });
    },
  );
  return errors;
}

test("a comparison shows every row and narrows to where the two differ", async ({
  page,
}) => {
  const errors = await site(page);
  await page.goto("/compare/starter-vs-building-it-yourself");
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: /WithSeismic Starter vs Building it yourself/,
    }),
  ).toBeVisible();
  const table = page.getByRole("table", {
    name: "WithSeismic Starter compared with Building it yourself",
  });
  const rows = table.getByRole("row");
  await expect(rows).toHaveCount(12); // the header and 11 rows
  await expect(table.getByText("Weeks of work")).toBeVisible();

  await page.getByRole("button", { name: /Where they differ \(10\)/ }).click();
  await expect(rows).toHaveCount(11);
  await expect(
    table.getByRole("rowheader", { name: /yours to change and keep/ }),
  ).toHaveCount(0);
  await expect(
    page.getByText(
      "WithSeismic Starter is ahead on 8, Building it yourself on 2. The other one is the same on both.",
    ),
  ).toBeVisible();
  await page.getByRole("button", { name: "All 11" }).click();
  await expect(rows).toHaveCount(12);

  await expect(
    page.getByRole("heading", { name: "Build it yourself if…" }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});

test("the alternatives page ranks the options and marks ours", async ({
  page,
}) => {
  const errors = await site(page);
  await page.goto("/alternatives");
  // The options, not the breadcrumb over the title (PRD 133).
  const options = page.locator("ol.mk-plans > li");
  await expect(options).toHaveCount(5);
  await expect(options.first()).toContainText("That's us");
  await expect(options.first()).toContainText("Selling a product soon");
  await options
    .last()
    .getByRole("link", { name: /Compare it/ })
    .click();
  await expect(page).toHaveURL(/\/compare\/starter-vs-building-it-yourself$/);
  expect(errors).toEqual([]);
});

test("a case study shows its figures, chapters and quote", async ({ page }) => {
  const errors = await site(page);
  await page.goto("/customers/this-site");
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "How this site runs on WithSeismic Starter",
    }),
  ).toBeVisible();
  for (const chapter of ["The problem", "What we did", "The result"])
    await expect(
      page.getByRole("heading", { level: 2, name: chapter }),
    ).toBeVisible();
  await expect(
    page.locator("#main-content").getByText("Railway", { exact: true }),
  ).toBeVisible();
  await expect(page.locator("blockquote")).toContainText("never with a deploy");
  // Only the editor says a story is waiting for approval.
  await expect(page.getByRole("status")).toHaveCount(0);
  expect(errors).toEqual([]);
});

// PRD 115: a comparison with a named platform, and the hub that lists them.
test("a comparison with a named platform faces off, owns, sums and shows an agent at work", async ({
  page,
}) => {
  const errors = await site(page);
  await page.goto("/compare/starter-vs-kajabi");
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "WithSeismic Starter vs Kajabi",
    }),
  ).toBeVisible();
  // On its photograph, the code first and the demo second (PRD 133).
  const hero = page.locator(".vs-fold");
  await expect(
    hero.getByRole("link", { name: "Get the code" }),
  ).toHaveAttribute("href", starterCode);
  await expect(
    hero.getByRole("link", { name: "Open the demo" }),
  ).toHaveAttribute("href", "/sign-in?demo=1");
  // Own or rent: the grid, a row per topic.
  await expect(
    page.getByRole("heading", {
      name: "What you rent on Kajabi, and own here.",
    }),
  ).toBeVisible();
  await expect(page.locator(".vs-own-row")).toHaveCount(5);
  // Row by row, with the rows Kajabi wins.
  await expect(
    page.getByRole("table", {
      name: "WithSeismic Starter compared with Kajabi",
    }),
  ).toBeAttached();

  // The cost chart: the slider moves a bar and the sentence.
  const slider = page.getByRole("slider", { name: "Your sales a month" });
  await slider.scrollIntoViewIfNeeded();
  await expect(slider).toHaveValue("10000");
  const bars = page.locator(".vs-cost-bars");
  const kajabi = bars.locator(".vs-cost-row", { hasText: "Kajabi" });
  await expect(kajabi.locator(".vs-cost-value")).toHaveText("$803");
  // Ours first, the cheapest, and in the accent.
  await expect(bars.locator(".vs-cost-row").first()).toHaveAttribute(
    "data-us",
    "",
  );
  const sentence = page.locator(".vs-cost-sentence");
  await expect(sentence).toHaveText(
    "At $10,000 a month in sales, you'd pay $1,476 a year less here than on Kajabi.",
  );
  await slider.focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(slider).toHaveValue("12000");
  // $143 + 3.6% of $12,000 + 1,200 orders at 30¢.
  await expect(kajabi.locator(".vs-cost-value")).toHaveText("$935");
  await expect(sentence).toHaveText(
    "At $12,000 a month in sales, you'd pay $1,476 a year less here than on Kajabi.",
  );
  await expect(bars.locator("caption")).toHaveText(
    "What each costs a month at $12,000 a month in sales",
  );
  // The workings and the dated sources under it.
  await expect(page.getByText(/cost a month = plan price/)).toBeVisible();
  await expect(
    page
      .locator(".vs-cost-sources")
      .getByRole("link", { name: /Kajabi/ })
      .first(),
  ).toHaveAttribute("href", /^https:\/\/(help\.)?kajabi\.com\//);

  // The agent session and the command to connect one.
  await expect(
    page.getByRole("heading", {
      name: "Ask for a change. Review it. Ship it.",
    }),
  ).toBeVisible();
  await expect(page.locator(".vs-command-text")).toHaveText(
    "claude mcp add --transport http starter https://mcp.starter.withseismic.com",
  );
  expect(errors).toEqual([]);
});

test("with reduced motion, the agent session is shown finished", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const errors = await site(page);
  await page.goto("/compare/starter-vs-kajabi");
  const terminal = page.locator(".vs-terminal");
  await terminal.scrollIntoViewIfNeeded();
  await expect(terminal).toBeVisible();
  await expect(terminal).not.toHaveAttribute("data-playing", "");
  await expect(terminal.locator("[data-unseen]")).toHaveCount(0);
  await expect(terminal.locator(".vs-steps > li")).toHaveCount(6);
  await expect(terminal.locator(".vs-line-result")).toBeVisible();
  await expect(terminal.locator(".vs-caret")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("the hub lists every comparison and leads to each one", async ({
  page,
}) => {
  const errors = await site(page);
  await page.goto("/compare");
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "WithSeismic Starter vs Renting it",
    }),
  ).toBeVisible();
  await expect(
    page.getByText(
      "Everything you'd stitch together from Framer, Substack, Kajabi and Skool.",
    ),
  ).toBeVisible();
  const main = page.locator("#main-content");
  await expect(
    main.locator('a[href="/compare/starter-vs-building-it-yourself"]'),
  ).toHaveCount(1);
  await expect(main.locator('a[href="/alternatives"]')).toHaveCount(1);
  // The creators' cost chart, with Kajabi in it.
  await expect(
    page.locator(".vs-cost-bars .vs-cost-row", { hasText: "Kajabi" }),
  ).toHaveCount(1);
  // The footer has a Compare column.
  await expect(
    page.locator("footer").getByRole("link", { name: "vs Kajabi" }),
  ).toBeAttached();
  await main.locator('a[href="/compare/starter-vs-kajabi"]').first().click();
  await expect(page).toHaveURL(/\/compare\/starter-vs-kajabi$/);
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "WithSeismic Starter vs Kajabi",
    }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});

// PRD 115, part B: an "Alternatives to" page per platform, from the same
// entries, and the hub's list of them.
test("an alternatives page says why people look, ranks the options and sums them", async ({
  page,
}) => {
  const errors = await site(page);
  await page.goto("/alternatives/kajabi");
  await expect(
    page.getByRole("heading", { level: 1, name: /Alternatives\s*to Kajabi/ }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", {
      name: "Why people look for an alternative to Kajabi.",
    }),
  ).toBeVisible();
  await expect(page.locator(".mk-include")).toHaveCount(4);
  // Ours first, then the others, then staying.
  const options = page.locator("ol.mk-plans > li");
  await expect(options.first()).toContainText("That's us");
  await expect(options.first()).toContainText("Owning all of it");
  await expect(options.last()).toContainText("Staying on Kajabi");
  await expect(
    options
      .first()
      .getByRole("link", { name: "WithSeismic Starter vs Kajabi" }),
  ).toHaveAttribute("href", "/compare/starter-vs-kajabi");
  await expect(
    options.getByRole("link", { name: "WithSeismic Starter vs Teachable" }),
  ).toHaveAttribute("href", "/compare/starter-vs-teachable");
  // The cost chart across Kajabi and its alternatives, ours highlighted.
  const bars = page.locator(".vs-cost-bars");
  await bars.scrollIntoViewIfNeeded();
  await expect(bars.locator(".vs-cost-row", { hasText: "Kajabi" })).toHaveCount(
    1,
  );
  await expect(bars.locator(".vs-cost-row[data-us]")).toHaveCount(1);
  await expect(
    page.getByRole("button", {
      name: "What's the best alternative to Kajabi?",
    }),
  ).toBeAttached();
  // Nothing wider than a phone.
  await page.setViewportSize({ width: 390, height: 844 });
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  expect(errors).toEqual([]);
});

test("the hub lists every alternatives page", async ({ page }) => {
  const errors = await site(page);
  await page.goto("/compare");
  const main = page.locator("#main-content");
  const list = main.locator("#alternatives");
  await expect(
    list.getByRole("heading", {
      name: "Alternatives to the platforms you know",
    }),
  ).toBeVisible();
  await expect(list.locator('a[href^="/alternatives/"]')).toHaveCount(
    siteTemplate.filter((each) => each.slug.startsWith("alternatives/")).length,
  );
  await list.locator('a[href="/alternatives/skool"]').click();
  await expect(page).toHaveURL(/\/alternatives\/skool$/);
  await expect(
    page.getByRole("heading", { level: 1, name: /Alternatives\s*to Skool/ }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});
