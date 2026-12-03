import {
  type Page as BrowserPage,
  expect,
  type Route,
  test,
} from "@playwright/test";
import {
  type AdminGlossaryTerm,
  type GlossaryTranslation,
  templateGlossary,
  termClashMessage,
} from "@repo/contracts";
import { expectControlsApart } from "./layout";
import { stubShell } from "./shell";

// Translated glossary terms in the admin (PRD 96, part B): the term
// editor's Languages panel and the full-window translation editor. The API
// is stubbed; authorization, the agent tools, conflicts, name claims per
// language and the audit log are tested against a database in apps/server.
const now = "2026-12-03T10:00:00.000Z";
const later = "2026-12-03T10:05:00.000Z";
const shots = process.env.PRD96B_SHOTS;
const runtimeErrors = new WeakMap<BrowserPage, string[]>();
test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  runtimeErrors.set(page, errors);
  page.on("pageerror", (error) => errors.push(error.message));
});
test.afterEach(async ({ page }) => {
  expect(runtimeErrors.get(page) ?? []).toEqual([]);
});

const seed = templateGlossary.terms.find((term) => term.slug === "churn-rate");
if (!seed) throw new Error("The template has the churn rate");
const term: AdminGlossaryTerm = {
  id: "term_churn-rate",
  slug: seed.slug,
  name: seed.name,
  aliases: seed.aliases,
  shortDefinition: seed.shortDefinition,
  body: seed.body,
  status: "published",
  autoLink: true,
  authorId: null,
  topicIds: [],
  relatedTermIds: [],
  relatedAnswerIds: [],
  nextStep: null,
  sources: [],
  linkSkips: [],
  publishedAt: now,
  createdAt: now,
  updatedAt: now,
  agentDraftedAt: null,
  revision: null,
  staleDays: null,
};
const french = {
  name: "Taux d'attrition",
  shortDefinition:
    "La part de vos clients, ou de votre revenu récurrent, perdue sur une période donnée, en général un mois, divisée par ce que vous aviez au début de cette période.",
};
// Another term's French translation, which owns its name and "MRR".
const owner = { name: "Revenu récurrent mensuel" };
const base = `/api/admin/glossary/${term.id}/translations`;

async function signedIn(page: BrowserPage, role: "admin" | "viewer") {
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
          role,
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
  await page.route(
    (url) => url.pathname === "/api/admin/glossary",
    (route) =>
      route.fulfill({
        json: {
          terms: [],
          counts: { all: 1, draft: 0, published: 1, agent: 0, stale: 0 },
          letters: [],
        },
      }),
  );
  await page.route(`**/api/admin/glossary/${term.id}`, (route) =>
    route.fulfill({ json: term }),
  );
  await page.route("**/api/admin/agent-tools", (route) =>
    route.fulfill({
      json: {
        tools: [
          {
            name: "save_glossary_term_translation",
            title: "Save a glossary term translation",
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

/** A French translation that starts as a copy of the original. */
const copy = (): GlossaryTranslation => ({
  termId: term.id,
  language: "fr",
  name: term.name,
  aliases: term.aliases,
  shortDefinition: term.shortDefinition,
  body: term.body,
  status: "draft",
  hasUnpublishedChanges: true,
  // As if the original's short definition changed since: the editor says so.
  outdated: ["shortDefinition"],
  draftedByAgent: false,
  path: `/fr/glossary/${term.slug}`,
  publishedAt: null,
  updatedAt: now,
  source: {
    name: term.name,
    aliases: term.aliases,
    shortDefinition: "An older short definition.",
    body: term.body,
  },
  original: {
    name: term.name,
    aliases: term.aliases,
    shortDefinition: term.shortDefinition,
    body: term.body,
    slug: term.slug,
    status: "published",
  },
});

/** The translation API, as the server answers it. */
async function translations(
  page: BrowserPage,
  start: GlossaryTranslation | null,
) {
  const state = {
    translation: start,
    patches: [] as Record<string, unknown>[],
    published: [] as unknown[],
  };
  await page.route(`**${base}`, async (route: Route) => {
    if (route.request().method() === "POST") {
      expect(route.request().postDataJSON()).toEqual({ language: "fr" });
      state.translation = copy();
      return route.fulfill({ status: 201, json: state.translation });
    }
    return route.fulfill({
      json: {
        defaultLanguage: "en",
        languages: ["fr", "de"],
        translations: state.translation ? [state.translation] : [],
      },
    });
  });
  await page.route(`**${base}/fr`, (route) => {
    const current = state.translation;
    if (!current)
      return route.fulfill({
        status: 404,
        json: { error: { message: "That translation doesn't exist" } },
      });
    if (route.request().method() === "PATCH") {
      const body = route.request().postDataJSON();
      state.patches.push(body);
      // A name or alias another term's French translation has is refused.
      const text = [body.name, ...(body.aliases ?? [])].find(
        (item: unknown) =>
          typeof item === "string" &&
          ["mrr", owner.name.toLowerCase()].includes(item.toLowerCase()),
      );
      if (text)
        return route.fulfill({
          status: 409,
          json: {
            error: {
              code: "NAME_TAKEN",
              message: termClashMessage({ text, owner }),
            },
          },
        });
      const { baseUpdatedAt: _, upToDate, ...words } = body;
      state.translation = {
        ...current,
        ...words,
        ...(upToDate ? { outdated: [] } : {}),
        hasUnpublishedChanges: true,
        updatedAt: `2026-12-03T10:0${state.patches.length}:00.000Z`,
      };
    }
    return route.fulfill({ json: state.translation });
  });
  await page.route(`**${base}/fr/publish`, (route) => {
    state.published.push(route.request().postDataJSON());
    state.translation = {
      ...(state.translation as GlossaryTranslation),
      status: "published",
      hasUnpublishedChanges: false,
      publishedAt: later,
    };
    return route.fulfill({ json: state.translation });
  });
  return state;
}

test("an admin translates a term, sees what changed in the original and publishes it", async ({
  page,
  isMobile,
}) => {
  await signedIn(page, "admin");
  const api = await translations(page, null);

  await page.goto(`/admin/glossary/${term.id}/edit`);
  const languages = page.getByTestId("term-languages");
  await languages.scrollIntoViewIfNeeded();
  const frenchRow = languages.getByRole("listitem", { name: "French" });
  await expect(frenchRow).toContainText("Not translated");
  await expect(
    languages.getByRole("listitem", { name: "German" }),
  ).toBeVisible();
  await frenchRow.getByRole("button", { name: "Translate" }).click();
  await expect(page).toHaveURL(
    new RegExp(`/admin/glossary/${term.id}/translations/fr$`),
  );

  // The original sits beside each field; what changed in it is flagged.
  const note = page.getByRole("note");
  await expect(note).toContainText("short definition changed");
  const agent = page.getByTestId("translate-with-agent");
  await expect(agent).toContainText("get_glossary_term_text");
  await expect(agent).toContainText("save_glossary_term_translation");
  await expect(agent).toContainText(`(id ${term.id}) into French`);

  await page.getByLabel("Name in French").fill(french.name);
  await page
    .getByLabel("Short definition in French")
    .fill(french.shortDefinition);
  await expect(page.getByTestId("definition-words")).toContainText(
    "a good length",
  );
  const preview = page.getByTestId("translation-preview");
  await expect(preview).toHaveAttribute("lang", "fr");
  await expect(
    preview.getByRole("heading", { level: 1, name: french.name }),
  ).toBeVisible();
  // The draft saves itself, sending the version it last saw.
  await expect.poll(() => api.translation?.name).toBe(french.name);
  await expect
    .poll(() => api.translation?.shortDefinition)
    .toBe(french.shortDefinition);
  expect(api.patches[0]?.baseUpdatedAt).toBe(now);

  await note.getByRole("button", { name: "Mark as up to date" }).click();
  await expect(page.getByRole("note")).toHaveCount(0);
  expect(api.patches.at(-1)).toMatchObject({ upToDate: true });

  if (shots)
    await page.screenshot({
      path: `${shots}/term-translation-editor-${isMobile ? "mobile" : "desktop"}.png`,
    });

  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Published", exact: true }),
  ).toBeDisabled();
  // On a phone too, the bar keeps its status and every action apart.
  const bar = page.locator("[data-slot=top-bar]");
  await expect(bar.getByRole("button", { name: "Unpublish" })).toBeVisible();
  await expect(bar.getByRole("link", { name: "View live" })).toHaveAttribute(
    "href",
    `/fr/glossary/${term.slug}`,
  );
  await expectControlsApart(bar);
  expect(api.published).toEqual([
    { baseUpdatedAt: api.translation?.updatedAt },
  ]);

  // Back in the term editor, the row says it's live.
  await page.getByRole("button", { name: "Back to the term" }).click();
  await expect(page).toHaveURL(new RegExp(`/admin/glossary/${term.id}/edit$`));
  const row = page
    .getByTestId("term-languages")
    .getByRole("listitem", { name: "French" });
  await row.scrollIntoViewIfNeeded();
  await expect(row).toContainText("Published");
  await expect(row).not.toContainText("Original changed");
  await expect(page.getByLabel("Name in French")).toHaveCount(0);
  if (shots) {
    await page.waitForTimeout(400);
    await page.screenshot({
      path: `${shots}/term-languages-${isMobile ? "mobile" : "desktop"}.png`,
    });
  }
});

test("a name or alias another term's translation has is refused on its field", async ({
  page,
}) => {
  await signedIn(page, "admin");
  const api = await translations(page, {
    ...copy(),
    ...french,
    aliases: [],
    outdated: [],
  });
  await page.goto(`/admin/glossary/${term.id}/translations/fr`);
  await expect(page.getByLabel("Name in French")).toHaveValue(french.name);

  // An alias: the refusal sits under the aliases, naming the owner.
  const aliases = page.getByTestId("translation-aliases");
  const add = aliases.getByPlaceholder("An abbreviation or another name");
  await add.fill("MRR");
  await add.press("Enter");
  await expect(aliases.getByRole("alert")).toContainText(
    `"MRR" already belongs to "${owner.name}"`,
  );
  await expect(
    page.locator("[data-slot=top-bar]").getByRole("status"),
  ).toHaveText("Not saved");
  // Undo it and the refusal goes.
  await aliases.getByRole("button", { name: "Remove MRR" }).click();
  await expect(aliases.getByRole("alert")).toHaveCount(0);

  // The name: the refusal sits under the name.
  const name = page.getByLabel("Name in French");
  await name.fill(owner.name);
  const nameField = page.locator("[data-slot=field]", { has: name });
  await expect(nameField.getByRole("alert")).toContainText(
    `"${owner.name}" is already a term`,
  );
  await name.fill(french.name);
  await expect(nameField.getByRole("alert")).toHaveCount(0);
  await add.fill("attrition");
  await add.press("Enter");
  await expect.poll(() => api.translation?.aliases).toEqual(["attrition"]);
  expect(api.translation?.name).toBe(french.name);
});

test("a read-only account reads a translation without changing it", async ({
  page,
}) => {
  await signedIn(page, "viewer");
  const api = await translations(page, { ...copy(), ...french });
  await page.goto(`/admin/glossary/${term.id}/translations/fr`);
  await expect(
    page.getByText("This is a read-only account", { exact: false }),
  ).toBeVisible();
  await expect(page.getByLabel("Name in French")).toHaveAttribute(
    "readonly",
    "",
  );
  await expect(page.getByTestId("translate-with-agent")).toHaveCount(0);
  const bar = page.locator("[data-slot=top-bar]");
  await expect(bar.getByRole("button", { name: "Publish" })).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Mark as up to date" }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Delete translation" }),
  ).toHaveCount(0);
  expect(api.patches).toEqual([]);
});
