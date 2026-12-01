import {
  type Page as BrowserPage,
  expect,
  type Route,
  test,
} from "@playwright/test";
import {
  type AnswerCard,
  defaultNextStep,
  readingMinutes,
  siteTemplate,
  starterPageContent,
  templateAnswers,
  templateContent,
} from "@repo/contracts";
import { expectControlsApart } from "./layout";

// Translated answers (PRD 60). The API is stubbed: these runs prove the
// translated page (its language, alternates and switcher), the 404 without
// a translation, and the admin's translation editor. Authorization, the
// agent tools, conflicts and the audit log are tested against a database in
// apps/server.
const now = "2026-11-29T10:00:00.000Z";
const later = "2026-11-29T10:05:00.000Z";
const footerPage = siteTemplate.find((page) => page.slug === "site-footer");
const shots = process.env.PRD60_SHOTS;
const runtimeErrors = new WeakMap<BrowserPage, string[]>();
test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  runtimeErrors.set(page, errors);
  page.on("pageerror", (error) => errors.push(error.message));
});
test.afterEach(async ({ page }) => {
  expect(runtimeErrors.get(page) ?? []).toEqual([]);
});

function templateAnswer(index: number) {
  const answer = templateAnswers.answers[index];
  if (!answer) throw new Error("The template has answers");
  return answer;
}
const seed = templateAnswer(1);
const other = templateAnswer(2);
const author = templateAnswers.authors[0];
if (!author) throw new Error("The template has an author");
const card = (answer: typeof seed): AnswerCard => ({
  slug: answer.slug,
  question: answer.question,
  shortAnswer: answer.shortAnswer,
  topics: [],
  author: null,
  publishedAt: now,
  updatedAt: now,
  readingMinutes: readingMinutes(answer.shortAnswer, answer.body),
});
const french = {
  question: "Combien de temps faut-il pour lancer un SaaS ?",
  shortAnswer:
    "Comptez quelques semaines avec une base prête : l'authentification, la facturation et l'administration sont déjà là, il reste votre produit.",
  body: "## Estimer avant de commencer\n\nListez ce que la base fournit déjà, puis ce qui reste à construire.",
};
const alternates = [
  { language: "en", path: `/answers/${seed.slug}`, isDefault: true },
  { language: "fr", path: `/fr/answers/${seed.slug}`, isDefault: false },
];

async function publicSite(page: BrowserPage) {
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ contentType: "application/json", body: "null" }),
  );
  // Any home page: no translated home, so the chrome is the default one.
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) =>
      route.fulfill({
        json: {
          page: {
            slug: "home",
            title: "Home",
            description: "",
            content: starterPageContent("Home"),
            publishedAt: now,
          },
          header: null,
          footer: footerPage && {
            slug: "site-footer",
            title: "Footer",
            description: "",
            content: templateContent(footerPage),
            publishedAt: now,
          },
          experiments: [],
          personalised: false,
        },
      }),
  );
  await page.route(
    (url) => url.pathname === `/api/answers/${seed.slug}`,
    (route) => {
      const language = new URL(route.request().url()).searchParams.get(
        "language",
      );
      if (language && language !== "fr")
        return route.fulfill({
          status: 404,
          json: { error: { code: "NOT_FOUND", message: "No such answer" } },
        });
      const translated = language === "fr";
      return route.fulfill({
        json: {
          answer: {
            ...card(seed),
            ...(translated ? french : { body: seed.body }),
            author: null,
            nextStep: { ...defaultNextStep },
          },
          related: translated ? [card(other)] : [],
          language: translated ? "fr" : "en",
          path: translated
            ? `/fr/answers/${seed.slug}`
            : `/answers/${seed.slug}`,
          alternates,
        },
      });
    },
  );
}

test("a published translation reads in its language at /fr/answers/<slug>", async ({
  page,
  isMobile,
}) => {
  await publicSite(page);
  await page.goto(`/fr/answers/${seed.slug}`);
  await expect(
    page.getByRole("heading", { level: 1, name: french.question }),
  ).toBeVisible();
  await expect(page.getByText(french.shortAnswer)).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "fr");
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    "href",
    new RegExp(`/fr/answers/${seed.slug}$`),
  );
  await expect(page.locator('link[hreflang="fr"]')).toHaveAttribute(
    "href",
    new RegExp(`/fr/answers/${seed.slug}$`),
  );
  await expect(page.locator('link[hreflang="en"]')).toHaveAttribute(
    "href",
    new RegExp(`:\\d+/answers/${seed.slug}$`),
  );
  await expect(page.locator('link[hreflang="x-default"]')).toHaveAttribute(
    "href",
    new RegExp(`:\\d+/answers/${seed.slug}$`),
  );
  await expect(page.locator('meta[property="og:locale"]')).toHaveAttribute(
    "content",
    "fr_FR",
  );
  // Related answers stay in French.
  await expect(
    page.getByRole("link", { name: new RegExp(other.question) }),
  ).toHaveAttribute("href", `/fr/answers/${other.slug}`);
  if (shots)
    await page.screenshot({
      path: `${shots}/translated-answer-${isMobile ? "mobile" : "desktop"}.png`,
      fullPage: true,
    });

  // The footer's switcher marks French and leads to the original.
  const switcher = page.getByRole("navigation", { name: "Language" });
  await switcher.scrollIntoViewIfNeeded();
  await expect(
    switcher.getByRole("link", { name: "Français" }),
  ).toHaveAttribute("aria-current", "page");
  await switcher.getByRole("link", { name: "English" }).click();
  await expect(page).toHaveURL(new RegExp(`:\\d+/answers/${seed.slug}$`));
  await expect(
    page.getByRole("heading", { level: 1, name: seed.question }),
  ).toBeVisible();
  await expect(page.locator("html")).not.toHaveAttribute("lang", "fr");
});

test("an answer with no translation into the language is a 404", async ({
  page,
}) => {
  await publicSite(page);
  await page.goto(`/de/answers/${seed.slug}`);
  await expect(
    page.getByRole("link", { name: /all answers|browse answers/i }).first(),
  ).toBeVisible();
  await expect(page.locator("link[hreflang]")).toHaveCount(0);
});

/* Public docs ---------------------------------------------------------- */

// A doc translated as a file in docs/public/fr/: its sidebar is the docs in
// French; an untranslated doc under the prefix is a 404.
test("a translated doc reads at /fr/docs/<slug> beside the other French docs", async ({
  page,
}) => {
  await publicSite(page);
  const summary = (slug: string, title: string, order: number) => ({
    slug,
    title,
    summary: `${title}.`,
    section: "Démarrer",
    order,
    updatedAt: now,
  });
  const runLocally = summary("run-locally", "Lancer en local", 2);
  const billing = summary("billing", "Formules et facturation", 20);
  await page.route(
    (url) => url.pathname.startsWith("/api/docs/"),
    (route) => {
      const url = new URL(route.request().url());
      const slug = url.pathname.split("/").pop();
      if (url.searchParams.get("language") !== "fr" || slug !== "run-locally")
        return route.fulfill({
          status: 404,
          json: { error: { message: "No doc with that slug" } },
        });
      return route.fulfill({
        json: {
          doc: {
            ...runLocally,
            markdown: "## Installer\n\nLancez `pnpm install`.",
            headings: [],
            source: "docs/public/fr/02-run-locally.md",
          },
          sections: [{ name: "Démarrer", docs: [runLocally, billing] }],
          previous: null,
          next: billing,
          language: "fr",
          path: "/fr/docs/run-locally",
          alternates: [
            { language: "en", path: "/docs/run-locally", isDefault: true },
            { language: "fr", path: "/fr/docs/run-locally", isDefault: false },
          ],
        },
      });
    },
  );
  await page.goto("/fr/docs/run-locally");
  await expect(
    page.getByRole("heading", { level: 1, name: "Lancer en local" }),
  ).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "fr");
  await expect(page.locator('link[hreflang="en"]')).toHaveAttribute(
    "href",
    /:\d+\/docs\/run-locally$/,
  );
  await expect(page.locator('link[hreflang="fr"]')).toHaveAttribute(
    "href",
    /\/fr\/docs\/run-locally$/,
  );
  // The pager and sidebar stay in French.
  await expect(
    page
      .getByRole("navigation", { name: "Previous and next docs" })
      .getByRole("link"),
  ).toHaveAttribute("href", "/fr/docs/billing");

  await page.goto("/fr/docs/introduction");
  await expect(
    page.getByRole("heading", { level: 1, name: "That doc isn't here" }),
  ).toBeVisible();
});

/* The admin ------------------------------------------------------------ */

async function signedInAdmin(page: BrowserPage) {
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
  await page.route("**/api/admin/authors", (route) =>
    route.fulfill({ json: { authors: [] } }),
  );
  await page.route("**/api/admin/topics", (route) =>
    route.fulfill({ json: { topics: [] } }),
  );
  await page.route("**/api/admin/agent-tools", (route) =>
    route.fulfill({
      json: {
        tools: [
          {
            name: "save_answer_translation",
            title: "Save an answer translation",
            description: "Saves a translation draft.",
            audience: "admin",
            inputSchema: { type: "object" },
            annotations: { readOnlyHint: false, destructiveHint: false },
            enabled: false,
            mode: "off",
            writes: true,
            defaultDescription: "Saves a translation draft.",
            descriptionOverride: null,
            calls: 0,
            errors: 0,
            lastCalledAt: null,
            updatedAt: null,
          },
        ],
        days: 30,
        mcpPath: "/api/mcp",
        mcpUrl: null,
      },
    }),
  );
}

test("an admin translates an answer, sees what changed in the original and publishes it", async ({
  page,
  isMobile,
}) => {
  await signedInAdmin(page);
  const answer = {
    id: "answer_1",
    slug: seed.slug,
    question: seed.question,
    shortAnswer: seed.shortAnswer,
    body: seed.body,
    status: "published",
    authorId: null,
    topicIds: [],
    nextStep: null,
    sources: [],
    publishedAt: now,
    createdAt: now,
    updatedAt: now,
  };
  await page.route(`**/api/admin/answers/${answer.id}`, (route) =>
    route.fulfill({ json: answer }),
  );
  type Translation = Record<string, unknown> & { updatedAt: string };
  let translation: Translation | null = null;
  const patches: Record<string, unknown>[] = [];
  const published: unknown[] = [];
  const base = `/api/admin/answers/${answer.id}/translations`;
  await page.route(`**${base}`, async (route: Route) => {
    if (route.request().method() === "POST") {
      expect(route.request().postDataJSON()).toEqual({ language: "fr" });
      translation = {
        answerId: answer.id,
        language: "fr",
        question: answer.question,
        shortAnswer: answer.shortAnswer,
        body: answer.body,
        status: "draft",
        hasUnpublishedChanges: true,
        // As if the original changed since: the editor flags it.
        outdated: ["shortAnswer"],
        draftedByAgent: false,
        path: `/fr/answers/${answer.slug}`,
        publishedAt: null,
        updatedAt: now,
        source: {
          question: answer.question,
          shortAnswer: "An older short answer.",
          body: answer.body,
        },
      };
      return route.fulfill({ status: 201, json: translation });
    }
    return route.fulfill({
      json: {
        defaultLanguage: "en",
        languages: ["fr", "de"],
        translations: translation ? [translation] : [],
      },
    });
  });
  await page.route(`**${base}/fr`, (route) => {
    if (!translation) return route.fulfill({ status: 404, json: {} });
    if (route.request().method() === "PATCH") {
      const body = route.request().postDataJSON();
      patches.push(body);
      const { baseUpdatedAt: _, upToDate, ...words } = body;
      translation = {
        ...translation,
        ...words,
        ...(upToDate ? { outdated: [] } : {}),
        hasUnpublishedChanges: true,
        updatedAt: `2026-11-29T10:0${patches.length}:00.000Z`,
      };
    }
    return route.fulfill({ json: translation });
  });
  await page.route(`**${base}/fr/publish`, (route) => {
    published.push(route.request().postDataJSON());
    translation = {
      ...(translation as Translation),
      status: "published",
      hasUnpublishedChanges: false,
      publishedAt: later,
    };
    return route.fulfill({ json: translation });
  });

  await page.goto(`/admin/answers/${answer.id}/edit`);
  const languages = page.getByTestId("answer-languages");
  await languages.scrollIntoViewIfNeeded();
  const frenchRow = languages.getByRole("listitem", { name: "French" });
  await expect(frenchRow).toContainText("Not translated");
  await expect(
    languages.getByRole("listitem", { name: "German" }),
  ).toBeVisible();
  await frenchRow.getByRole("button", { name: "Translate" }).click();
  await expect(page).toHaveURL(
    new RegExp(`/admin/answers/${answer.id}/translations/fr$`),
  );

  // The original sits beside each field; what changed in it is flagged.
  const note = page.getByRole("note");
  await expect(note).toContainText("short answer changed");
  await expect(page.getByTestId("translate-with-agent")).toContainText(
    "get_answer_text",
  );
  await expect(page.getByTestId("translate-with-agent")).toContainText(
    "Turn it on in",
  );

  await page.getByLabel("Question in French").fill(french.question);
  await page.getByLabel("Short answer in French").fill(french.shortAnswer);
  const preview = page.getByTestId("translation-preview");
  await expect(
    preview.getByRole("heading", { level: 1, name: french.question }),
  ).toBeVisible();
  // The draft saves itself, sending the version it last saw.
  await expect.poll(() => translation?.question).toBe(french.question);
  expect(patches[0]?.baseUpdatedAt).toBe(now);

  await note.getByRole("button", { name: "Mark as up to date" }).click();
  await expect(page.getByRole("note")).toHaveCount(0);
  expect(patches.at(-1)).toMatchObject({ upToDate: true });

  if (shots)
    await page.screenshot({
      path: `${shots}/translation-editor-${isMobile ? "mobile" : "desktop"}.png`,
    });

  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Published", exact: true }),
  ).toBeDisabled();
  // On a phone too, the bar keeps its status and every action apart.
  const bar = page.locator("[data-slot=top-bar]");
  await expect(bar.getByRole("button", { name: "Unpublish" })).toBeVisible();
  await expectControlsApart(bar);
  expect(published).toEqual([
    { baseUpdatedAt: (translation as Translation | null)?.updatedAt },
  ]);

  // Back in the answer editor, the row says it's live.
  await page.getByRole("button", { name: "Back to the answer" }).click();
  await expect(page).toHaveURL(new RegExp(`/admin/answers/${answer.id}/edit$`));
  const row = page
    .getByTestId("answer-languages")
    .getByRole("listitem", { name: "French" });
  await row.scrollIntoViewIfNeeded();
  await expect(row).toContainText("Published");
  await expect(page.getByLabel("Question in French")).toHaveCount(0);
  if (shots) {
    await page.waitForTimeout(400);
    await page.screenshot({
      path: `${shots}/answer-languages-${isMobile ? "mobile" : "desktop"}.png`,
    });
  }
});
