import { type Page as BrowserPage, expect, test } from "@playwright/test";
import {
  type AdminGlossaryTerm,
  type GlossaryToday,
  glossaryEmbedSnippet,
} from "@repo/contracts";
import { stubShell } from "./shell";

// Term of the day and the embed (PRD 96, part B). The API is stubbed: these
// runs prove the block shows the day's term and links to it on desktop and
// phone, and that the term editor's Embed dialog shows and copies the
// snippet. Picking the term, the embed card's HTML and headers, framing and
// the rate limit are tested against a database in apps/server.
const now = "2026-12-03T10:00:00.000Z";
const today: GlossaryToday = {
  date: "2026-12-03",
  term: {
    slug: "churn-rate",
    name: "Churn rate",
    aliases: ["Churn"],
    shortDefinition:
      "The share of customers who stop paying in a period, usually a month, as a percentage of those you started it with.",
    topics: [{ slug: "metrics", name: "Metrics" }],
  },
};

const runtimeErrors = new WeakMap<BrowserPage, string[]>();
test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  runtimeErrors.set(page, errors);
  page.on("pageerror", (error) => errors.push(error.message));
});
test.afterEach(async ({ page }) => {
  expect(runtimeErrors.get(page) ?? []).toEqual([]);
});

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

/** A public page with a Term of the day block, and the day's term. */
async function site(page: BrowserPage, answer: GlossaryToday = today) {
  const asked: (string | null)[] = [];
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ contentType: "application/json", body: "null" }),
  );
  await page.route("**/api/events", (route) =>
    route.fulfill({ status: 204, body: "" }),
  );
  await page.route(
    (url) => url.pathname === "/api/glossary-today",
    (route) => {
      asked.push(new URL(route.request().url()).searchParams.get("topic"));
      return route.fulfill({
        json: answer,
        headers: { "Cache-Control": "public, max-age=300" },
      });
    },
  );
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) =>
      route.fulfill({
        json: {
          page: {
            slug: "learn",
            title: "Learn",
            description: "Learn the words.",
            content: {
              ROOT: node("Page", {}, null, ["today"]),
              today: node(
                "TermOfTheDay",
                {
                  kicker: "Glossary",
                  title: "Term of the day",
                  topic: "metrics",
                  linkLabel: "Read the full definition",
                },
                "ROOT",
              ),
            },
            publishedAt: now,
          },
          header: null,
          footer: null,
        },
      }),
  );
  // A term's page, for the link.
  await page.route(
    (url) => url.pathname.startsWith("/api/glossary/"),
    (route) =>
      route.fulfill({
        status: 404,
        json: { error: { code: "NOT_FOUND", message: "No such term" } },
      }),
  );
  return asked;
}

test("the Term of the day block shows the day's term and links to it", async ({
  page,
}) => {
  const asked = await site(page);
  await page.goto("/learn");
  await expect(
    page.getByRole("heading", { name: "Term of the day" }),
  ).toBeVisible();
  const card = page.getByTestId("glossary-today");
  await expect(card.getByRole("heading", { name: "Churn rate" })).toBeVisible();
  await expect(card).toContainText("Also called Churn");
  await expect(card).toContainText(today.term?.shortDefinition ?? "");
  await expect(card.locator("time")).toHaveText("Thursday 3 December");
  const link = card.getByRole("link", { name: /Read the full definition/ });
  await expect(link).toHaveAttribute("href", "/glossary/churn-rate");
  expect(asked).toContain("metrics");
  // Nothing spills sideways on a phone.
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  // The whole card leads to the term: its link's target covers the card,
  // heading included, so a click on the heading follows the link.
  const box = await card.boundingBox();
  const heading = await card
    .getByRole("heading", { name: "Churn rate" })
    .boundingBox();
  if (!box || !heading) throw new Error("The card isn't drawn");
  await card.click({
    position: {
      x: heading.x - box.x + heading.width / 2,
      y: heading.y - box.y + heading.height / 2,
    },
  });
  await expect(page).toHaveURL(/\/glossary\/churn-rate$/);
});

test("with no published term, visitors see no section", async ({ page }) => {
  await site(page, { date: today.date, term: null });
  await page.goto("/learn");
  await expect(page.getByTestId("glossary-today")).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "Term of the day" }),
  ).toHaveCount(0);
});

test("the term editor's Embed dialog shows and copies the snippet", async ({
  page,
  context,
  isMobile,
  browserName,
}) => {
  test.skip(isMobile, "The editor is a desktop tool");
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
  await page.route(
    (url) => url.pathname === "/api/glossary-links",
    (route) => route.fulfill({ json: { terms: [] } }),
  );
  await page.route("**/api/admin/authors", (route) =>
    route.fulfill({ json: { authors: [] } }),
  );
  await page.route("**/api/admin/topics", (route) =>
    route.fulfill({ json: { topics: [] } }),
  );
  await page.route(
    (url) => url.pathname === "/api/admin/answers",
    (route) =>
      route.fulfill({
        json: {
          answers: [],
          counts: { all: 0, draft: 0, published: 0, agent: 0, stale: 0 },
        },
      }),
  );
  let term: AdminGlossaryTerm = {
    id: "term_live",
    slug: "churn-rate",
    name: "Churn rate",
    aliases: ["Churn"],
    shortDefinition: today.term?.shortDefinition ?? "",
    body: "## How to work it out\n\nCustomers lost over customers at the start.",
    status: "draft",
    autoLink: true,
    authorId: null,
    topicIds: [],
    relatedTermIds: [],
    relatedAnswerIds: [],
    nextStep: null,
    sources: [],
    linkSkips: [],
    publishedAt: null,
    createdAt: now,
    updatedAt: now,
    agentDraftedAt: null,
    revision: null,
    staleDays: null,
  };
  const summary = () => ({
    id: term.id,
    slug: term.slug,
    name: term.name,
    aliases: term.aliases,
    status: term.status,
    autoLink: term.autoLink,
    authorName: null,
    topics: [],
    words: 30,
    publishedAt: term.publishedAt,
    updatedAt: term.updatedAt,
    draftedByAgent: false,
    revisionWaiting: false,
    staleDays: null,
    falling: false,
  });
  await page.route(
    (url) => url.pathname === "/api/admin/glossary",
    (route) =>
      route.fulfill({
        json: {
          terms: [summary()],
          counts: {
            all: 1,
            draft: term.status === "draft" ? 1 : 0,
            published: term.status === "published" ? 1 : 0,
            agent: 0,
            stale: 0,
          },
          letters: [],
        },
      }),
  );
  await page.route(`**/api/admin/glossary/${term.id}`, (route) =>
    route.fulfill({ json: term }),
  );
  await page.route(`**/api/admin/glossary/${term.id}/results`, (route) =>
    route.fulfill({ json: { days: 30, views: 0, clicks: 0, linkedFrom: [] } }),
  );
  await page.route(`**/api/admin/glossary/${term.id}/publish`, (route) => {
    term = { ...term, status: "published", publishedAt: now };
    return route.fulfill({ json: term });
  });
  // The dialog's preview is the real card's address on this origin.
  await page.route(
    (url) => url.pathname === `/api/embed/glossary/${term.slug}`,
    (route) =>
      route.fulfill({
        contentType: "text/html; charset=utf-8",
        body: "<!doctype html><title>Churn rate</title><h1>Churn rate</h1>",
      }),
  );

  await page.goto(`/admin/glossary/${term.id}/edit`);
  await expect(page.getByRole("textbox", { name: /^Name/ })).toHaveValue(
    term.name,
  );
  // A draft can't be embedded: its card would be a 404.
  const embed = page.getByRole("button", { name: "Embed" });
  await expect(embed).toBeDisabled();

  await page.getByRole("button", { name: "Publish" }).click();
  await expect(page.getByRole("button", { name: "Unpublish" })).toBeVisible();
  await expect(embed).toBeEnabled();
  await embed.click();

  const dialog = page.getByRole("dialog", { name: "Embed this term" });
  await expect(dialog).toBeVisible();
  const origin = new URL(page.url()).origin;
  const snippet = glossaryEmbedSnippet(origin, term);
  await expect(dialog.getByLabel("Embed code")).toHaveValue(snippet);
  expect(snippet).toContain(`src="${origin}/api/embed/glossary/churn-rate"`);
  expect(snippet).not.toContain("<script");
  await expect(
    dialog.frameLocator('iframe[title="Churn rate: definition"]').locator("h1"),
  ).toHaveText("Churn rate");

  // Copy puts the snippet on the clipboard (Chromium lets a test read it).
  if (browserName === "chromium")
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await dialog.getByRole("button", { name: "Copy" }).click();
  await expect(dialog.getByRole("button", { name: "Copied" })).toBeVisible();
  if (browserName === "chromium")
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
      snippet,
    );
});
