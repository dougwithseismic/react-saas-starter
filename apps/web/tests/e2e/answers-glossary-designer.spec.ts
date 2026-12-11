import { type Page as BrowserPage, expect, test } from "@playwright/test";
import {
  type AnswerPagePreview,
  answerPageSlugs,
  defaultNextStep,
  type GlossaryPagePreview,
  glossaryPageSlugs,
  type SiteAnswer,
  type SiteTerm,
  siteTemplate,
  templateContent,
} from "@repo/contracts";
import { stubShell } from "./shell";

/*
 * Answers & Glossary in the Framer page designer (PRD 159, part A):
 * - Admin → Answers and Admin → Glossary expose a "Design page" link that
 *   opens `answers/answer` / `glossary/term` in the Framer page designer.
 * - The Framer editor renders the Answer / Glossary Term template page with
 *   a `Previewing:` bar to switch between items (and sample), fills
 *   `{answer.*}` / `{term.*}` fields live, and exposes `Insert → Answers`
 *   and `Insert → Glossary` blocks.
 * - Live `/answers/<slug>` and `/glossary/<slug>` render the published
 *   Framer page design filled with the item's data (including glossary
 *   auto-linking and JSON-LD) and fall back cleanly to `AnswerView` /
 *   `TermView` when `/api/pages` returns 404.
 */

const now = "2026-12-11T10:00:00.000Z";

const publishedAnswer: SiteAnswer = {
  answer: {
    slug: "how-long-should-an-ab-test-run",
    question: "How long should an A/B test run?",
    shortAnswer:
      "Run an A/B test for at least one full business cycle — typically one to two weeks — until each variant hits its sample size.",
    body: "## Pick sample size first\n\nTrack MRR and conversion rate across a full week before calling a winner.",
    topics: [{ slug: "experiments", name: "Experiments" }],
    author: {
      slug: "sam-rivera",
      name: "Sam Rivera",
      role: "Product Lead",
      photoUrl: "",
      bio: "Writes about subscription growth and pricing.",
      links: [],
    },
    publishedAt: now,
    updatedAt: now,
    readingMinutes: 3,
    nextStep: { ...defaultNextStep },
    sources: [{ title: "Experiment Guide", url: "https://example.com/ab" }],
    termLinks: true,
    termLinkSkips: [],
  },
  related: [
    {
      slug: "pricing-page-checklist",
      question: "What should a pricing page show?",
      shortAnswer: "Clear plans, monthly and yearly pricing, and honest FAQ.",
      topics: [{ slug: "pricing", name: "Pricing" }],
      author: {
        slug: "sam-rivera",
        name: "Sam Rivera",
        role: "Product Lead",
        photoUrl: "",
      },
      publishedAt: now,
      updatedAt: now,
      readingMinutes: 2,
    },
  ],
  path: "/answers/how-long-should-an-ab-test-run",
};

const draftAnswer: SiteAnswer = {
  answer: {
    slug: "draft-churn-playbook",
    question: "How do you cut involuntary churn?",
    shortAnswer:
      "Retry failed cards automatically and send a plain dunning email.",
    body: "## Dunning basics\n\nRemind customers before cards expire.",
    topics: [],
    author: null,
    publishedAt: now,
    updatedAt: now,
    readingMinutes: 2,
    nextStep: { ...defaultNextStep },
    sources: [],
    termLinks: true,
    termLinkSkips: [],
  },
  related: [],
  path: "/answers/draft-churn-playbook",
  preview: true,
};

const publishedTerm: SiteTerm = {
  term: {
    id: "term_mrr",
    slug: "monthly-recurring-revenue",
    name: "Monthly recurring revenue",
    aliases: ["MRR"],
    shortDefinition:
      "Predictable subscription revenue earned each month across active plans.",
    body: "## Calculating MRR\n\nSum active monthly subscriptions and divide yearly plans by twelve.",
    topics: [{ slug: "billing", name: "Billing" }],
    author: {
      slug: "sam-rivera",
      name: "Sam Rivera",
      role: "Product Lead",
      photoUrl: "",
      bio: "Writes about subscription growth and pricing.",
      links: [],
    },
    publishedAt: now,
    updatedAt: now,
    nextStep: { ...defaultNextStep },
    sources: [{ title: "Billing Reference", url: "https://example.com/mrr" }],
    linkSkips: [],
  },
  related: [
    {
      slug: "churn-rate",
      name: "Churn rate",
      aliases: ["Logo churn"],
      shortDefinition: "The share of subscribers who cancel in a period.",
      topics: [{ slug: "billing", name: "Billing" }],
      publishedAt: now,
      updatedAt: now,
    },
  ],
  answers: [publishedAnswer.related[0]!],
  previous: { slug: "entitlement", name: "Entitlement" },
  next: { slug: "net-revenue-retention", name: "Net revenue retention" },
};

const draftTerm: SiteTerm = {
  term: {
    id: "term_nrr",
    slug: "net-revenue-retention",
    name: "Net revenue retention",
    aliases: ["NRR"],
    shortDefinition:
      "Recurring revenue kept from existing customers including upgrades minus churn.",
    body: "## Why NRR beats 100%\n\nExpansion revenue offsets cancellations.",
    topics: [],
    author: null,
    publishedAt: now,
    updatedAt: now,
    nextStep: { ...defaultNextStep },
    sources: [],
    linkSkips: [],
  },
  related: [],
  answers: [],
  previous: null,
  next: null,
  preview: true,
};

const answerTemplate = siteTemplate.find(
  (item) => item.slug === answerPageSlugs.answer,
);
const termTemplate = siteTemplate.find(
  (item) => item.slug === glossaryPageSlugs.term,
);
if (!answerTemplate || !termTemplate) {
  throw new Error("Missing answers/answer or glossary/term in siteTemplate");
}
const answerContent = templateContent(answerTemplate);
const termContent = templateContent(termTemplate);

const adminPages = [
  {
    id: "page_answer_tpl",
    slug: answerPageSlugs.answer,
    title: "Answer",
    description: "",
    status: "published" as const,
    hasUnpublishedChanges: false,
    publishedAt: now,
    updatedAt: now,
    updatedBy: "user_e2e",
    content: answerContent,
    access: null,
    accessFolder: null,
  },
  {
    id: "page_term_tpl",
    slug: glossaryPageSlugs.term,
    title: "Glossary term",
    description: "",
    status: "published" as const,
    hasUnpublishedChanges: false,
    publishedAt: now,
    updatedAt: now,
    updatedBy: "user_e2e",
    content: termContent,
    access: null,
    accessFolder: null,
  },
];

const errorsOf = new WeakMap<BrowserPage, string[]>();
test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  errorsOf.set(page, errors);
  page.on("pageerror", (error) => errors.push(error.message));
});
test.afterEach(async ({ page }) => {
  expect(errorsOf.get(page) ?? []).toEqual([]);
});

async function stubAdmin(page: BrowserPage) {
  await page.route("**/api/admin/**", (route) =>
    route.fulfill({ status: 404, json: { error: "Not found" } }),
  );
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
          onboardedAt: now,
          role: "admin",
          createdAt: now,
          updatedAt: now,
        },
      },
    }),
  );
  await page.route("**/api/glossary-links*", (route) =>
    route.fulfill({ json: { terms: [] } }),
  );
  await page.route(/\/api\/admin\/pages$/, (route) =>
    route.fulfill({
      json: {
        pages: adminPages.map(({ content: _content, ...summary }) => summary),
        folders: [],
      },
    }),
  );
  await page.route(/\/api\/admin\/pages\/([^/]+)$/, (route) => {
    const id = route.request().url().split("/").pop();
    const found = adminPages.find((item) => item.id === id);
    return found
      ? route.fulfill({ json: found })
      : route.fulfill({ status: 404, json: { error: "Not found" } });
  });
  await page.route("**/api/admin/answers/page-preview*", (route) => {
    const slug = new URL(route.request().url()).searchParams.get("answer");
    const preview: AnswerPagePreview = {
      items: [
        {
          id: "ans_live",
          slug: publishedAnswer.answer.slug,
          question: publishedAnswer.answer.question,
          status: "published",
        },
        {
          id: "ans_draft",
          slug: draftAnswer.answer.slug,
          question: draftAnswer.answer.question,
          status: "draft",
        },
      ],
      shown: slug === draftAnswer.answer.slug ? draftAnswer : publishedAnswer,
    };
    return route.fulfill({ json: preview });
  });
  await page.route("**/api/admin/glossary/page-preview*", (route) => {
    const slug = new URL(route.request().url()).searchParams.get("term");
    const preview: GlossaryPagePreview = {
      items: [
        {
          id: "term_mrr",
          slug: publishedTerm.term.slug,
          name: publishedTerm.term.name,
          status: "published",
        },
        {
          id: "term_nrr",
          slug: draftTerm.term.slug,
          name: draftTerm.term.name,
          status: "draft",
        },
      ],
      shown: slug === draftTerm.term.slug ? draftTerm : publishedTerm,
    };
    return route.fulfill({ json: preview });
  });
  await page.route(/\/api\/admin\/answers(\?.*)?$/, (route) =>
    route.fulfill({
      json: {
        answers: [
          {
            id: "ans_live",
            slug: publishedAnswer.answer.slug,
            question: publishedAnswer.answer.question,
            status: "published",
            topics: publishedAnswer.answer.topics,
            authorName: "Sam Rivera",
            words: 120,
            publishedAt: now,
            updatedAt: now,
            draftedByAgent: false,
            revisionWaiting: false,
            staleDays: null,
            falling: false,
          },
        ],
        counts: { all: 1, draft: 0, published: 1, agent: 0, stale: 0 },
      },
    }),
  );
  await page.route(/\/api\/admin\/glossary(\?.*)?$/, (route) =>
    route.fulfill({
      json: {
        terms: [
          {
            id: "term_mrr",
            slug: publishedTerm.term.slug,
            name: publishedTerm.term.name,
            aliases: ["MRR"],
            status: "published",
            autoLink: true,
            topics: publishedTerm.term.topics,
            publishedAt: now,
            updatedAt: now,
            draftedByAgent: false,
            revisionWaiting: false,
            staleDays: null,
          },
        ],
        counts: { all: 1, draft: 0, published: 1, agent: 0, stale: 0 },
        letters: ["M"],
      },
    }),
  );
}

test("Admin → Answers opens the Answer page in the Framer designer with Previewing bar and Insert → Answers", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "The page editor is a desktop tool");
  await stubAdmin(page);
  await page.goto("/admin/answers");

  const designLink = page.getByRole("link", { name: "Design page" });
  await expect(designLink).toBeVisible();
  await designLink.click();

  await expect(page).toHaveURL(/\/admin\/pages\/page_answer_tpl\/edit/);
  const bar = page.locator('[data-preview-bar="answer"]');
  await expect(bar).toBeVisible();
  await expect(bar).toContainText(publishedAnswer.answer.question);

  // Canvas renders the filled-in answer fields and piece blocks.
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: publishedAnswer.answer.question,
    }),
  ).toBeVisible();
  await expect(
    page.getByText(publishedAnswer.answer.shortAnswer),
  ).toBeVisible();
  await expect(page.getByText("Experiment Guide")).toBeVisible();

  // Switch previewed answer to the draft via the Previewing picker.
  await bar.getByRole("button").first().click();
  await page
    .getByRole("option", { name: /How do you cut involuntary churn/ })
    .click();
  await expect(page).toHaveURL(/answer=draft-churn-playbook/);
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: draftAnswer.answer.question,
    }),
  ).toBeVisible();

  // Insert panel exposes the Answers block group.
  await page.getByRole("tab", { name: "Insert" }).click();
  await expect(
    page.getByText("Answers", { exact: true }).first(),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Answer body" })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Related answers" }),
  ).toBeVisible();
});

test("Admin → Glossary opens the Glossary term page in the Framer designer with Previewing bar and Insert → Glossary", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "The page editor is a desktop tool");
  await stubAdmin(page);
  await page.goto("/admin/glossary");

  const designLink = page.getByRole("link", { name: "Design page" });
  await expect(designLink).toBeVisible();
  await designLink.click();

  await expect(page).toHaveURL(/\/admin\/pages\/page_term_tpl\/edit/);
  const bar = page.locator('[data-preview-bar="term"]');
  await expect(bar).toBeVisible();
  await expect(bar).toContainText(publishedTerm.term.name);

  // Canvas renders the filled-in term fields and piece blocks.
  await expect(
    page.getByRole("heading", { level: 1, name: publishedTerm.term.name }),
  ).toBeVisible();
  await expect(page.getByText("Also called MRR")).toBeVisible();
  await expect(
    page.getByText(publishedTerm.term.shortDefinition),
  ).toBeVisible();

  // Switch previewed term to the draft via the Previewing picker.
  await bar.getByRole("button").first().click();
  await page.getByRole("option", { name: /Net revenue retention/ }).click();
  await expect(page).toHaveURL(/term=net-revenue-retention/);
  await expect(
    page.getByRole("heading", { level: 1, name: draftTerm.term.name }),
  ).toBeVisible();

  // Insert panel exposes the Glossary block group.
  await page.getByRole("tab", { name: "Insert" }).click();
  await expect(
    page.getByRole("button", { name: "Term explanation" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Related terms & answers" }),
  ).toBeVisible();
});

test("live /answers/<slug> and /glossary/<slug> render published Framer designs with auto-linking and JSON-LD", async ({
  page,
}) => {
  await stubShell(page);
  await page.route("**/api/pages*", (route) => {
    const path = new URL(route.request().url()).searchParams.get("path");
    if (path === `/answers/${publishedAnswer.answer.slug}`) {
      return route.fulfill({
        json: {
          page: {
            id: "page_answer_tpl",
            slug: answerPageSlugs.answer,
            title: "Answer",
            description: "",
            content: answerContent,
            publishedAt: now,
          },
          path,
          header: null,
          footer: null,
          answer: publishedAnswer,
          terms: [
            {
              id: "term_mrr",
              slug: "monthly-recurring-revenue",
              name: "Monthly recurring revenue",
              aliases: ["MRR"],
              shortDefinition: publishedTerm.term.shortDefinition,
              autoLink: true,
            },
          ],
        },
      });
    }
    if (path === `/glossary/${publishedTerm.term.slug}`) {
      return route.fulfill({
        json: {
          page: {
            id: "page_term_tpl",
            slug: glossaryPageSlugs.term,
            title: "Glossary term",
            description: "",
            content: termContent,
            publishedAt: now,
          },
          path,
          header: null,
          footer: null,
          term: publishedTerm,
          terms: [],
        },
      });
    }
    return route.fulfill({ status: 404, json: { error: "Not found" } });
  });

  // Live Answer page drawn from Framer design, with glossary auto-link on "MRR" and FAQPage/Article JSON-LD.
  await page.goto(`/answers/${publishedAnswer.answer.slug}`);
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: publishedAnswer.answer.question,
    }),
  ).toBeVisible();
  await expect(
    page.getByText(publishedAnswer.answer.shortAnswer),
  ).toBeVisible();
  await expect(
    page.locator('a[href="/glossary/monthly-recurring-revenue"]'),
  ).toHaveText("MRR");
  const answerLd = await page
    .locator('script[type="application/ld+json"]')
    .allTextContents();
  expect(answerLd.join(" ")).toContain("FAQPage");
  expect(answerLd.join(" ")).toContain(publishedAnswer.answer.question);

  // Live Glossary term page drawn from Framer design, with DefinedTerm JSON-LD and A–Z pager.
  await page.goto(`/glossary/${publishedTerm.term.slug}`);
  await expect(
    page.getByRole("heading", { level: 1, name: publishedTerm.term.name }),
  ).toBeVisible();
  await expect(page.getByText("Also called MRR")).toBeVisible();
  await expect(
    page.getByRole("link", { name: /Net revenue retention/ }),
  ).toBeVisible();
  const termLd = await page
    .locator('script[type="application/ld+json"]')
    .allTextContents();
  expect(termLd.join(" ")).toContain("DefinedTerm");
  expect(termLd.join(" ")).toContain(publishedTerm.term.name);
});
