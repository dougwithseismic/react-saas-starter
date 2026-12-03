import { type Page as BrowserPage, expect, test } from "@playwright/test";
import {
  type GlossaryCard,
  type GlossaryIndex,
  type GlossaryTermPage,
  type LinkTerm,
  siteTemplate,
  starterPageContent,
  templateContent,
} from "@repo/contracts";
import { glossaryTermPage, termId } from "./glossary-fixtures";

// Translated glossary terms (PRD 96 part B). The API is stubbed with a
// French glossary of three template terms: these runs prove the translated
// index and term pages (language, alternates, switcher), that everything on
// them links within French, and the 404 for a language with no
// translation. Publishing rules, name clashes, authorization and the
// linker's server side are tested against a database in apps/server.
const now = "2026-12-03T10:00:00.000Z";
const footerPage = siteTemplate.find((page) => page.slug === "site-footer");
const runtimeErrors = new WeakMap<BrowserPage, string[]>();
test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  runtimeErrors.set(page, errors);
  page.on("pageerror", (error) => errors.push(error.message));
});
test.afterEach(async ({ page }) => {
  expect(runtimeErrors.get(page) ?? []).toEqual([]);
});

const metrics = { slug: "metrics", name: "Metrics" };
const french = {
  "annual-recurring-revenue": {
    name: "Revenu annuel récurrent",
    aliases: ["ARR"],
    shortDefinition:
      "Le revenu d'abonnement récurrent compté sur un an : le revenu mensuel récurrent multiplié par 12.",
  },
  "monthly-recurring-revenue": {
    name: "Revenu mensuel récurrent",
    aliases: ["MRR"],
    shortDefinition:
      "Le revenu d'abonnement qu'une entreprise peut attendre chaque mois, sans les frais ponctuels.",
  },
  "churn-rate": {
    name: "Taux d'attrition",
    aliases: ["attrition"],
    shortDefinition:
      "La part des clients qui résilient sur une période, en général un mois.",
  },
} as const;
type Slug = keyof typeof french;
// A–Z in French: Revenu annuel, Revenu mensuel, Taux d'attrition.
const slugs = Object.keys(french) as Slug[];
const frenchCard = (slug: Slug): GlossaryCard => ({
  slug,
  ...french[slug],
  aliases: [...french[slug].aliases],
  topics: [metrics],
  publishedAt: now,
  updatedAt: now,
});
const frenchLink = (slug: Slug): LinkTerm => ({
  id: termId(slug),
  slug,
  ...french[slug],
  aliases: [...french[slug].aliases],
  autoLink: true,
  language: "fr",
});
const indexAlternates = [
  { language: "en", path: "/glossary", isDefault: true },
  { language: "fr", path: "/fr/glossary", isDefault: false },
];
const termAlternates = (slug: string) => [
  { language: "en", path: `/glossary/${slug}`, isDefault: true },
  { language: "fr", path: `/fr/glossary/${slug}`, isDefault: false },
];
const frenchIndex: GlossaryIndex = {
  terms: slugs.map(frenchCard),
  topics: [{ ...metrics, count: slugs.length }],
  total: slugs.length,
  language: "fr",
  alternates: indexAlternates,
};
const frenchBody =
  "Le taux d'attrition mesure la vitesse à laquelle une entreprise perd ses clients.\n\n## Le calculer\n\nIl fait baisser le revenu mensuel récurrent chaque mois.";
function frenchTerm(slug: Slug): GlossaryTermPage {
  const at = slugs.indexOf(slug);
  const near = (other?: Slug) =>
    other ? { slug: other, name: french[other].name } : null;
  return {
    term: {
      ...frenchCard(slug),
      id: termId(slug),
      body: slug === "churn-rate" ? frenchBody : "",
      author: null,
      nextStep: { label: "Voir les tarifs", href: "/pricing", text: "" },
      sources: [],
      publishedAt: now,
      linkSkips: [],
    },
    related:
      slug === "churn-rate" ? [frenchCard("monthly-recurring-revenue")] : [],
    answers: [],
    previous: near(slugs[at - 1]),
    next: near(slugs[at + 1]),
    terms:
      slug === "churn-rate" ? [frenchLink("monthly-recurring-revenue")] : [],
    language: "fr",
    alternates: termAlternates(slug),
  };
}

async function site(page: BrowserPage) {
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ contentType: "application/json", body: "null" }),
  );
  await page.route("**/api/events", (route) =>
    route.fulfill({ status: 204, body: "" }),
  );
  // No translated home: the chrome is the default one, with the switcher.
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
  const notFound = {
    status: 404,
    json: { error: { code: "NOT_FOUND", message: "Not here" } },
  };
  await page.route(
    (url) => url.pathname === "/api/glossary",
    (route) => {
      const language = new URL(route.request().url()).searchParams.get(
        "language",
      );
      return language === "fr"
        ? route.fulfill({ json: frenchIndex })
        : route.fulfill(notFound);
    },
  );
  await page.route(
    (url) => url.pathname.startsWith("/api/glossary/"),
    (route) => {
      const url = new URL(route.request().url());
      const slug = url.pathname.split("/").pop() ?? "";
      const language = url.searchParams.get("language");
      if (language === "fr" && slug in french)
        return route.fulfill({ json: frenchTerm(slug as Slug) });
      const original = language ? null : glossaryTermPage(slug);
      return original
        ? route.fulfill({
            json: { ...original, alternates: termAlternates(slug) },
          })
        : route.fulfill(notFound);
    },
  );
}

test("a translated term reads in French and links within French", async ({
  page,
  isMobile,
}) => {
  await site(page);
  await page.goto("/fr/glossary/churn-rate");
  const name = french["churn-rate"].name;
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  await expect(
    page.getByText(french["churn-rate"].shortDefinition).first(),
  ).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "fr");
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    "href",
    /\/fr\/glossary\/churn-rate$/,
  );
  await expect(page.locator('link[hreflang="fr"]')).toHaveAttribute(
    "href",
    /\/fr\/glossary\/churn-rate$/,
  );
  await expect(page.locator('link[hreflang="x-default"]')).toHaveAttribute(
    "href",
    /:\d+\/glossary\/churn-rate$/,
  );
  await expect(page.locator('meta[property="og:locale"]')).toHaveAttribute(
    "content",
    "fr_FR",
  );

  // The breadcrumb, topic, related term and pager stay in French.
  const main = page.locator("main");
  await expect(
    page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", {
      name: "Glossary",
    }),
  ).toHaveAttribute("href", "/fr/glossary");
  await expect(
    main.getByRole("link", { name: "Metrics", exact: true }),
  ).toHaveAttribute("href", "/fr/glossary?topic=metrics");
  const mrr = french["monthly-recurring-revenue"].name;
  await expect(
    page
      .getByRole("region", { name: "Related terms" })
      .getByRole("link", { name: new RegExp(mrr) }),
  ).toHaveAttribute("href", "/fr/glossary/monthly-recurring-revenue");

  // A mention of another French term links its French page, with its
  // French definition in the card.
  const link = main.locator(
    'a.term-link[data-term="monthly-recurring-revenue"]',
  );
  await expect(link).toHaveCount(1);
  await expect(link).toHaveAttribute(
    "href",
    "/fr/glossary/monthly-recurring-revenue",
  );
  const definition = page.getByRole("tooltip");
  if (isMobile) await link.tap();
  else await link.hover();
  await expect(definition).toContainText(
    french["monthly-recurring-revenue"].shortDefinition,
  );
  await expect(
    definition.getByRole("link", { name: /Read the full definition/ }),
  ).toHaveAttribute("href", "/fr/glossary/monthly-recurring-revenue");
  await page.keyboard.press("Escape");

  const pager = page.getByRole("navigation", { name: "Terms A to Z" });
  await pager.getByRole("link", { name: new RegExp(mrr) }).click();
  await expect(page).toHaveURL(/\/fr\/glossary\/monthly-recurring-revenue$/);
  await expect(
    page.getByRole("heading", { level: 1, name: mrr }),
  ).toBeVisible();

  // The footer's switcher marks French and leads to the original.
  const switcher = page.getByRole("navigation", { name: "Language" });
  await switcher.scrollIntoViewIfNeeded();
  await expect(
    switcher.getByRole("link", { name: "Français" }),
  ).toHaveAttribute("aria-current", "page");
  await switcher.getByRole("link", { name: "English" }).click();
  await expect(page).toHaveURL(/:\d+\/glossary\/monthly-recurring-revenue$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "Monthly recurring revenue" }),
  ).toBeVisible();
  await expect(page.locator("html")).not.toHaveAttribute("lang", "fr");
});

test("the French index lists the French terms, searches and filters in place", async ({
  page,
}) => {
  await site(page);
  await page.goto("/fr/glossary");
  const rows = page.locator(".glossary-rows > li");
  await expect(rows).toHaveCount(slugs.length);
  await expect(page.locator("html")).toHaveAttribute("lang", "fr");
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    "href",
    /\/fr\/glossary$/,
  );
  await expect(page.locator('link[hreflang="en"]')).toHaveAttribute(
    "href",
    /:\d+\/glossary$/,
  );
  await expect(
    rows.getByRole("link", { name: new RegExp(french["churn-rate"].name) }),
  ).toHaveAttribute("href", "/fr/glossary/churn-rate");

  // A French alias finds its term; the search stays on the French index.
  await page.getByRole("searchbox").pressSequentially("attrition", {
    delay: 20,
  });
  await expect(page).toHaveURL(/\/fr\/glossary\?q=attrition$/);
  await expect(rows).toHaveCount(1);
  await page.getByRole("searchbox").fill("");
  await expect(rows).toHaveCount(slugs.length);
  await page
    .getByRole("navigation", { name: "Topics" })
    .getByRole("link", { name: /^Metrics/ })
    .click();
  await expect(page).toHaveURL(/\/fr\/glossary\?topic=metrics$/);
  await expect(rows).toHaveCount(slugs.length);
});

test("a term with no translation into the language is a 404", async ({
  page,
}) => {
  await site(page);
  await page.goto("/de/glossary/churn-rate");
  await expect(page.getByText("That term isn't here")).toBeVisible();
  await expect(page.locator("link[hreflang]")).toHaveCount(0);
  await page.goto("/de/glossary");
  await expect(page.getByText("That term isn't here")).toBeVisible();
});
