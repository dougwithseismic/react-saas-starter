import { type Page as BrowserPage, expect, test } from "@playwright/test";

// The API is stubbed: these runs prove Admin → Docs renders, links, searches
// and copies the handbook. The handbook's loading and authorization are
// tested against the files in apps/server.
const now = "2026-11-20T10:00:00.000Z";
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

const summary = (
  slug: string,
  title: string,
  area: string,
  order: number,
  generated = false,
) => ({
  slug,
  title,
  summary: `${title} in one sentence.`,
  area,
  order,
  generated,
  source: generated ? null : `docs/handbook/${order}-${slug}.md`,
});
const pages = [
  summary("start-here", "Start here", "Start", 0),
  summary("billing", "Billing", "Product", 20),
  summary("reference", "Reference", "Reference", 90, true),
];
const startHere = `## What it does

The starter in a paragraph. Read [Billing](billing#rules) next.

## Where it lives

| Path | What |
| --- | --- |
| \`apps/server\` | The API |

\`\`\`sh
pnpm verify
\`\`\``;
const billing = `## Rules

Stripe's webhook is the only writer of subscription state.

### Check it

Run the tests.`;

async function stubAdmin(page: BrowserPage) {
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
        users: 1,
        admins: 1,
        newUsers30d: 1,
        organisations: 0,
        activeSubscriptions: 0,
        pastDueSubscriptions: 0,
        affiliates: 0,
        pendingApplications: 0,
        pages: 0,
        publishedPages: 0,
      },
    }),
  );
  await page.route("**/api/admin/pages", (route) =>
    route.fulfill({ json: { pages: [] } }),
  );
  await page.route("**/api/admin/handbook", (route) =>
    route.fulfill({ json: { pages } }),
  );
  await page.route("**/api/admin/handbook/*", (route) => {
    const url = new URL(route.request().url());
    const slug = url.pathname.split("/").pop();
    if (slug === "search")
      return route.fulfill({
        json: {
          results: [
            {
              slug: "billing",
              title: "Billing",
              area: "Product",
              heading: { depth: 2, text: "Rules", id: "rules" },
              excerpt:
                "Stripe's webhook is the only writer of subscription state.",
              matches: 1,
            },
          ],
        },
      });
    const markdown =
      slug === "billing"
        ? billing
        : slug === "reference"
          ? "## API routes\n\n### Admin\n\n| Method | Path |\n| --- | --- |\n| `GET` | `/api/admin/overview` |"
          : startHere;
    const page = pages.find((item) => item.slug === slug) ?? pages[0];
    return route.fulfill({
      json: {
        ...page,
        markdown,
        headings: [...markdown.matchAll(/^(##+) (.+)$/gm)].map((match) => ({
          depth: match[1]?.length,
          text: match[2],
          id: (match[2] ?? "").toLowerCase().replace(/\s+/g, "-"),
        })),
      },
    });
  });
  await page.route("**/api/admin/handbook.md", (route) =>
    route.fulfill({
      body: "# Handbook\n\nEvery page.",
      contentType: "text/markdown",
    }),
  );
}

test("an admin reads the handbook, follows a link and searches", async ({
  page,
}) => {
  await stubAdmin(page);
  await page.goto("/admin/docs");
  await expect(
    page.getByRole("heading", { level: 1, name: "Start here" }),
  ).toBeVisible();
  await expect(page.getByText("docs/handbook/0-start-here.md")).toBeVisible();
  await expect(page.getByRole("cell", { name: "The API" })).toBeVisible();
  await expect(page.getByText("pnpm verify")).toBeVisible();

  await page
    .getByRole("link", { name: "Billing", exact: true })
    .first()
    .click();
  await expect(page).toHaveURL(/\/admin\/docs\/billing/);
  await expect(
    page.getByRole("heading", { level: 1, name: "Billing" }),
  ).toBeVisible();
  await expect(page.locator("#rules")).toBeVisible();

  await page
    .getByRole("searchbox", { name: "Search the handbook" })
    .fill("webhook");
  await expect(page).toHaveURL(/q=webhook/);
  await expect(page.getByText("1 page mentions “webhook”")).toBeVisible();
  await page.getByRole("link", { name: /Billing › Rules/ }).click();
  await expect(page).toHaveURL(/\/admin\/docs\/billing#rules/);
  await expect(page).not.toHaveURL(/q=/);
});

test("the generated reference renders its tables", async ({ page }) => {
  await stubAdmin(page);
  await page.goto("/admin/docs/reference");
  await expect(
    page.getByRole("heading", { level: 1, name: "Reference" }),
  ).toBeVisible();
  await expect(page.getByText("Generated", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("cell", { name: "/api/admin/overview" }),
  ).toBeVisible();
});

test("an unknown page says so", async ({ page }) => {
  await stubAdmin(page);
  await page.goto("/admin/docs/nope");
  await expect(
    page.getByRole("heading", { name: "There's no page called “nope”" }),
  ).toBeVisible();
});
