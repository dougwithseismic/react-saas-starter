import { type Page as BrowserPage, expect, test } from "@playwright/test";
import {
  type AdminGlossaryTerm,
  searchGlossary,
  siteTemplate,
  templateAnswers,
  templateContent,
  termClashMessage,
} from "@repo/contracts";
import {
  answerWithTerm,
  authorRef,
  glossaryIndex,
  glossaryLinks,
  glossaryTermPage,
} from "./glossary-fixtures";
import { stubShell } from "./shell";

// The glossary (PRD 96). The API is stubbed with the template's terms:
// these runs prove the index, a term's page, term links with their card on
// desktop and phone, and the editor. Uniqueness, publishing, the linker's
// rules and authorization are tested against a database in apps/server.
const now = "2026-11-20T10:00:00.000Z";
const headerPage = siteTemplate.find((page) => page.slug === "site-header");
const runtimeErrors = new WeakMap<BrowserPage, string[]>();
test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  runtimeErrors.set(page, errors);
  page.on("pageerror", (error) => errors.push(error.message));
});
test.afterEach(async ({ page }) => {
  expect(runtimeErrors.get(page) ?? []).toEqual([]);
});

const links = glossaryLinks;
const index = glossaryIndex;
const topics = glossaryIndex.topics;
const cards = glossaryIndex.terms;
const author = templateAnswers.authors[0];
if (!author) throw new Error("The template has an author");

/** Requests for the whole glossary, which only the editors make. */
const wholeGlossary = new WeakMap<BrowserPage, number>();

/** The public site: the header and the glossary. */
async function site(page: BrowserPage) {
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ contentType: "application/json", body: "null" }),
  );
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) =>
      route.fulfill({
        json: {
          page: {
            slug: "home",
            title: "Home",
            description: "",
            content: { ROOT: {} },
            publishedAt: now,
          },
          header: headerPage && {
            slug: "site-header",
            title: "Header",
            description: "",
            content: templateContent(headerPage),
            publishedAt: now,
          },
          footer: null,
        },
      }),
  );
  await page.route("**/api/events", (route) =>
    route.fulfill({ status: 204, body: "" }),
  );
  // Public pages come with the terms they mention: they never ask for
  // every term.
  wholeGlossary.set(page, 0);
  await page.route(
    (url) => url.pathname === "/api/glossary-links",
    (route) => {
      wholeGlossary.set(page, (wholeGlossary.get(page) ?? 0) + 1);
      return route.fulfill({ json: { terms: links } });
    },
  );
  await page.route(
    (url) => url.pathname === "/api/glossary",
    (route) => route.fulfill({ json: index }),
  );
  await page.route(
    (url) => url.pathname.startsWith("/api/glossary/"),
    (route) => {
      const slug = new URL(route.request().url()).pathname.split("/").pop();
      const body = glossaryTermPage(slug ?? "");
      return body
        ? route.fulfill({ json: body })
        : route.fulfill({
            status: 404,
            json: { error: { code: "NOT_FOUND", message: "No such term" } },
          });
    },
  );
}

test("the index filters as you type, by any name, and jumps by letter", async ({
  page,
}) => {
  await site(page);
  await page.goto("/glossary");
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "Every term we use, in plain English",
    }),
  ).toBeVisible();
  await expect(page).toHaveTitle(/Glossary/);
  const rows = page.locator(".glossary-rows > li");
  await expect(rows).toHaveCount(cards.length);

  // Letters with no terms are greyed out, not links.
  const letters = page.getByRole("navigation", { name: "Terms by letter" });
  await expect(
    letters.getByRole("link", { name: "A", exact: true }),
  ).toHaveAttribute("href", "#letter-a");
  await expect(letters.getByText("B", { exact: true })).toHaveAttribute(
    "aria-disabled",
    "true",
  );

  // An alias finds its term, and the search goes in the address.
  await page.getByRole("searchbox").pressSequentially("mrr", { delay: 20 });
  await expect(page).toHaveURL(/\?q=mrr/);
  await expect(rows).toHaveCount(searchGlossary(cards, "mrr").length);
  await expect(
    rows.getByRole("link", { name: /^Monthly recurring revenue/ }),
  ).toBeVisible();
  await expect(page.getByText(/terms? for “mrr”/)).toBeVisible();

  // Nothing matches: say so, with a way back.
  await page.getByRole("searchbox").fill("zebras");
  await expect(page.getByText("No terms match “zebras”")).toBeVisible();
  await page.getByRole("link", { name: "Show every term" }).click();
  await expect(rows).toHaveCount(cards.length);

  // A topic chip narrows the list to its count.
  const metrics = topics.find((topic) => topic.slug === "metrics");
  if (!metrics) throw new Error("The template files terms under Metrics");
  await page
    .getByRole("navigation", { name: "Topics" })
    .getByRole("link", { name: new RegExp(`^${metrics.name}`) })
    .click();
  await expect(page).toHaveURL(/topic=metrics/);
  await expect(rows).toHaveCount(metrics.count);
});

test("a term's page leads with the definition and reads on", async ({
  page,
}) => {
  await site(page);
  const body = glossaryTermPage("churn-rate");
  if (!body) throw new Error("The template defines churn rate");
  await page.goto("/glossary/churn-rate");
  await expect(
    page.getByRole("heading", { level: 1, name: "Churn rate" }),
  ).toBeVisible();
  await expect(page.getByText("Also called")).toContainText("customer churn");
  await expect(page.getByText(body.term.shortDefinition).first()).toBeVisible();
  await expect(page).toHaveTitle(/Churn rate/);

  // Its explanation links other terms, never itself.
  const main = page.locator("main");
  await expect(
    main.locator('a.term-link[data-term="monthly-recurring-revenue"]'),
  ).toHaveCount(1);
  await expect(main.locator('a.term-link[data-term="churn-rate"]')).toHaveCount(
    0,
  );

  const related = page.getByRole("region", { name: "Related terms" });
  for (const item of body.related)
    await expect(
      related.getByRole("link", { name: new RegExp(item.name) }),
    ).toBeVisible();
  const pager = page.getByRole("navigation", { name: "Terms A to Z" });
  if (!body.next) throw new Error("Churn rate has a next term");
  await pager.getByRole("link", { name: new RegExp(body.next.name) }).click();
  await expect(page).toHaveURL(new RegExp(`/glossary/${body.next.slug}$`));
  await expect(
    page.getByRole("heading", { level: 1, name: body.next.name }),
  ).toBeVisible();
  expect(wholeGlossary.get(page)).toBe(0);
});

test("an unknown term gets a helpful not-found page", async ({ page }) => {
  await site(page);
  await page.goto("/glossary/no-such-term");
  await expect(page.getByText("That term isn't here")).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Browse the glossary" }),
  ).toHaveAttribute("href", "/glossary");
});

test("a mention in an answer shows its definition, then leads to it", async ({
  page,
  isMobile,
}) => {
  await site(page);
  const seed = answerWithTerm("conversion rate");
  await page.route(`**/api/answers/${seed.slug}`, (route) =>
    route.fulfill({ json: seed.body }),
  );
  await page.goto(`/answers/${seed.slug}`);
  const link = page.locator('main a.term-link[data-term="conversion-rate"]');
  await expect(link).toHaveCount(1);
  await expect(link).toHaveAttribute("href", "/glossary/conversion-rate");
  const definition = page.getByRole("tooltip");

  if (isMobile) {
    // The first tap shows the definition; the next one follows the link.
    await link.tap();
    await expect(definition).toContainText("Conversion rate");
    await expect(page).toHaveURL(new RegExp(`/answers/${seed.slug}$`));
    await link.tap();
  } else {
    await link.hover();
    await expect(definition).toContainText("Conversion rate");
    await expect(link).toHaveAttribute("aria-describedby", /.+/);
    // Esc closes it without moving the pointer.
    await page.keyboard.press("Escape");
    await expect(definition).toBeHidden();
    // Keyboard focus opens it too.
    await page.mouse.move(0, 0);
    await link.focus();
    await expect(definition).toContainText("Conversion rate");
    await page.keyboard.press("Escape");
    await expect(definition).toBeHidden();
    await link.hover();
    await definition
      .getByRole("link", { name: /Read the full definition/ })
      .click();
  }
  await expect(page).toHaveURL(/\/glossary\/conversion-rate$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "Conversion rate" }),
  ).toBeVisible();
  expect(wholeGlossary.get(page)).toBe(0);
});

test("an admin writes a term: the word count, a clash and publishing", async ({
  page,
  isMobile,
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
    (route) => route.fulfill({ json: { terms: links } }),
  );
  await page.route("**/api/admin/authors", (route) =>
    route.fulfill({
      json: {
        authors: [
          {
            ...authorRef,
            id: "author_1",
            bio: author.bio,
            links: [],
            userId: null,
            answers: 0,
            updatedAt: now,
          },
        ],
      },
    }),
  );
  await page.route("**/api/admin/topics", (route) =>
    route.fulfill({
      json: {
        topics: topics.map((topic) => ({
          id: `topic_${topic.slug}`,
          slug: topic.slug,
          name: topic.name,
          description: "",
          answers: 0,
          published: 0,
        })),
      },
    }),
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
  const others = links.map((link) => ({
    id: link.id,
    slug: link.slug,
    name: link.name,
    aliases: link.aliases,
    status: "published" as const,
    autoLink: link.autoLink,
    authorName: author.name,
    topics: [],
    words: 30,
    publishedAt: now,
    updatedAt: now,
    draftedByAgent: false,
    revisionWaiting: false,
    staleDays: null,
    falling: false,
  }));
  await page.route(
    (url) => url.pathname === "/api/admin/glossary",
    (route) =>
      route.fulfill({
        json: {
          terms: others,
          counts: {
            all: others.length,
            draft: 0,
            published: others.length,
            agent: 0,
            stale: 0,
          },
          letters: [],
        },
      }),
  );

  let term: AdminGlossaryTerm = {
    id: "term_new",
    slug: "net-revenue-retention",
    name: "Net revenue retention",
    aliases: [],
    shortDefinition: "",
    body: "",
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
  const saves: Partial<AdminGlossaryTerm>[] = [];
  await page.route(`**/api/admin/glossary/${term.id}`, (route) => {
    if (route.request().method() === "PATCH") {
      const body = route.request().postDataJSON() as Partial<AdminGlossaryTerm>;
      saves.push(body);
      // A name or alias another term owns is refused with its owner.
      const taken = links.find((link) =>
        (body.aliases ?? []).some((alias) =>
          [link.name, ...link.aliases]
            .map((text) => text.toLowerCase())
            .includes(alias.toLowerCase()),
        ),
      );
      if (taken) {
        const text =
          body.aliases?.find((alias) =>
            [taken.name, ...taken.aliases]
              .map((item) => item.toLowerCase())
              .includes(alias.toLowerCase()),
          ) ?? "";
        return route.fulfill({
          status: 409,
          json: {
            error: {
              code: "NAME_TAKEN",
              message: termClashMessage({ text, owner: taken }),
            },
          },
        });
      }
      term = { ...term, ...body, updatedAt: new Date().toISOString() };
    }
    return route.fulfill({ json: term });
  });
  await page.route(`**/api/admin/glossary/${term.id}/publish`, (route) => {
    term = { ...term, status: "published", publishedAt: now };
    return route.fulfill({ json: term });
  });

  await page.goto(`/admin/glossary/${term.id}/edit`);
  await expect(page.getByRole("textbox", { name: /^Name/ })).toHaveValue(
    term.name,
  );

  // A new, empty draft starts where the writing does.
  const short = page.getByLabel("Short definition");
  await expect(short).toBeFocused();

  // The short definition counts its words against 15 to 45.
  const count = page.getByTestId("definition-words");
  await short.fill("Revenue kept from last year's customers.");
  await expect(count).toContainText("a little short");
  await short.fill(
    "The share of last year's recurring revenue you still earn from the same customers today, counting upgrades and subtracting downgrades and cancellations.",
  );
  await expect(count).toContainText("22 words");
  await expect(page.getByLabel("Search result preview")).toContainText(
    "Net revenue retention",
  );

  // An alias another term owns is refused, naming that term.
  const alias = page.getByPlaceholder("An abbreviation or another name");
  await alias.fill("MRR");
  await alias.press("Enter");
  const refused = page.getByTestId("term-refused");
  await expect(refused).toContainText(
    '"MRR" already belongs to "Monthly recurring revenue"',
  );
  // Undo it and the refusal goes.
  await page.getByRole("button", { name: "Remove MRR" }).click();
  await expect(refused).toBeHidden();
  await page.getByPlaceholder("An abbreviation or another name").fill("NRR");
  await page.getByPlaceholder("An abbreviation or another name").press("Enter");

  // Drafts save themselves.
  await expect.poll(() => term.aliases).toEqual(["NRR"]);
  expect(term.shortDefinition).toContain("recurring revenue");
  expect(saves.length).toBeGreaterThan(0);

  await page.getByRole("button", { name: "Publish" }).click();
  await expect(page.getByRole("button", { name: "Unpublish" })).toBeVisible();
  expect(term.status).toBe("published");
});
