import { expect, type Page, test } from "@playwright/test";
import { starterPageContent } from "@repo/contracts";

// Site search (PRD 80, part F): the Search block, the header's button, ⌘K and
// "/". The API is stubbed; ranking and what's left out are tested in
// apps/server.
const now = "2026-11-30T10:00:00.000Z";

const node = (
  resolvedName: string,
  props: Record<string, unknown>,
  parent: string | null,
  nodes: string[] = [],
) => ({
  type: { resolvedName },
  isCanvas: parent === null,
  props,
  displayName: resolvedName,
  custom: {},
  hidden: false,
  nodes,
  linkedNodes: {},
  parent,
});

const results = [
  {
    path: "/pricing",
    kind: "pages",
    title: [{ text: "Pricing", match: true }],
    snippet: [
      { text: "Plans for every " },
      { text: "team", match: true },
      { text: " size." },
    ],
  },
  {
    path: "/answers/how-pricing-works",
    kind: "answers",
    title: [{ text: "How does " }, { text: "pricing", match: true }],
    snippet: [{ text: "Monthly or yearly, cancel any time." }],
  },
];

async function site(
  page: Page,
  { block = true, navSearch = false }: { block?: boolean; navSearch?: boolean },
) {
  const queries: { q: string; language: string | null }[] = [];
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ contentType: "application/json", body: "null" }),
  );
  await page.route("**/api/events", (route) => route.fulfill({ status: 204 }));
  await page.route("**/api/site/search*", (route) => {
    const url = new URL(route.request().url());
    const q = url.searchParams.get("q") ?? "";
    queries.push({ q, language: url.searchParams.get("language") });
    return route.fulfill({
      json: { query: q, results: q.startsWith("pric") ? results : [] },
    });
  });
  const pageContent = (slug: string, title: string) =>
    slug === "help" && block
      ? {
          ROOT: node("Page", {}, null, ["search"]),
          search: node(
            "SiteSearch",
            {
              kicker: "Help",
              title: "How can we help?",
              text: "Search every page.",
              placeholder: "Search the help centre",
            },
            "ROOT",
          ),
        }
      : starterPageContent(title);
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) => {
      const path =
        new URL(route.request().url()).searchParams.get("path") ?? "/";
      const slug = path.slice(1) || "home";
      const title = slug === "help" ? "Help" : "Pricing";
      return route.fulfill({
        json: {
          page: {
            slug,
            title,
            description: title,
            content: pageContent(slug, title),
            publishedAt: now,
          },
          header: navSearch
            ? {
                slug: "site-header",
                title: "Header",
                description: "",
                publishedAt: now,
                content: {
                  ROOT: node("Page", {}, null, ["nav"]),
                  nav: node(
                    "SiteNav",
                    {
                      search: true,
                      links: [{ label: "Pricing", href: "/pricing" }],
                      cta: { label: "Start", href: "/signup" },
                    },
                    "ROOT",
                  ),
                },
              }
            : null,
          footer: null,
        },
      });
    },
  );
  return queries;
}

test("the Search block finds pages as you type, and the keyboard opens one", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const queries = await site(page, {});
  await page.goto("/help");
  const field = page.getByRole("button", { name: /Search the help centre/ });
  await expect(field).toBeVisible();
  await field.click();

  const dialog = page.getByRole("dialog", { name: "Search the site" });
  await expect(dialog).toBeVisible();
  const input = dialog.getByRole("combobox", { name: "Search the site" });
  await expect(input).toBeFocused();
  await expect(dialog).toContainText("Find pages, answers and guides");

  await input.pressSequentially("pric");
  const options = dialog.getByRole("option");
  await expect(options).toHaveCount(2);
  // Typing is sent once it pauses, not per letter.
  expect(queries.map((query) => query.q)).toEqual(["pric"]);
  await expect(options.first()).toHaveAttribute("aria-selected", "true");
  await expect(options.first()).toContainText("Page");
  await expect(options.nth(1)).toContainText("Answer");
  await expect(options.first().locator("mark")).toHaveText(["Pricing", "team"]);

  await input.press("ArrowDown");
  await expect(options.nth(1)).toHaveAttribute("aria-selected", "true");
  await input.press("ArrowDown");
  await expect(options.first()).toHaveAttribute("aria-selected", "true");
  await input.press("ArrowUp");
  await expect(options.nth(1)).toHaveAttribute("aria-selected", "true");
  await input.press("ArrowUp");
  await input.press("Enter");
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(/\/pricing$/);
  expect(errors).toEqual([]);
});

test("no results says so; Escape closes and gives focus back", async ({
  page,
}) => {
  await site(page, {});
  await page.goto("/help");
  const field = page.getByRole("button", { name: /Search the help centre/ });
  await field.click();
  const dialog = page.getByRole("dialog", { name: "Search the site" });
  await dialog.getByRole("combobox").fill("zebra");
  await expect(dialog).toContainText("No results for “zebra”");
  // A click on the dialog's blank space doesn't lose the keyboard.
  await dialog.getByText("Check the spelling").click();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(field).toBeFocused();
  // The page scrolls again.
  expect(
    await page.evaluate(() => document.documentElement.style.overflow),
  ).toBe("");
});

test("⌘K and / open search where the site offers it, and only there", async ({
  page,
  isMobile,
}) => {
  await site(page, { block: false, navSearch: true });
  await page.goto("/pricing");
  const button = page.getByRole("button", { name: "Search", exact: true });
  await expect(button).toBeVisible();
  const dialog = page.getByRole("dialog", { name: "Search the site" });

  await page.keyboard.press("ControlOrMeta+k");
  await expect(dialog).toBeVisible();
  await page.keyboard.press("ControlOrMeta+k");
  await expect(dialog).toBeHidden();
  await page.keyboard.press("/");
  await expect(dialog).toBeVisible();
  // "/" typed in the field is a character, not a shortcut.
  await dialog.getByRole("combobox").pressSequentially("a/b");
  await expect(dialog.getByRole("combobox")).toHaveValue("a/b");
  await dialog.getByRole("button", { name: "Close search" }).click();
  await expect(dialog).toBeHidden();
  await button.click();
  await expect(dialog).toBeVisible();
  // One dialog, however many ways in.
  await expect(page.getByRole("dialog")).toHaveCount(1);
  // Clicking beside it closes it; on a phone it fills the screen.
  if (!isMobile) {
    await page.mouse.click(5, 5);
    await expect(dialog).toBeHidden();
  }
});

test("Back closes search, and the page scrolls again", async ({ page }) => {
  await site(page, { navSearch: true });
  await page.goto("/help");
  const dialog = page.getByRole("dialog", { name: "Search the site" });
  await page.getByRole("button", { name: /Search the help centre/ }).click();
  await dialog.getByRole("combobox").fill("pric");
  await expect(dialog.getByRole("option")).toHaveCount(2);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/pricing$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "Pricing" }),
  ).toBeVisible();
  await page.keyboard.press("ControlOrMeta+k");
  await expect(dialog).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/help$/);
  await expect(dialog).toBeHidden();
  expect(
    await page.evaluate(() => document.documentElement.style.overflow),
  ).toBe("");
});

test("a site without search leaves ⌘K to the browser", async ({ page }) => {
  await site(page, { block: false, navSearch: false });
  await page.goto("/pricing");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  const prevented = await page.evaluate(() => {
    const event = new KeyboardEvent("keydown", {
      key: "k",
      metaKey: true,
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    document.dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(prevented).toBe(false);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("on a phone the dialog fills the screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await site(page, {});
  await page.goto("/help");
  await page.getByRole("button", { name: /Search the help centre/ }).click();
  const dialog = page.getByRole("dialog", { name: "Search the site" });
  const box = await dialog.boundingBox();
  expect(box?.width).toBe(390);
  expect(box?.height).toBe(844);
  await dialog.getByRole("button", { name: "Close search" }).click();
  await expect(dialog).toBeHidden();
});
