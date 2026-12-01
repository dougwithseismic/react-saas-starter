import { type Page as BrowserPage, expect, test } from "@playwright/test";
import {
  type AnswerCard,
  defaultNextStep,
  readingMinutes,
  siteTemplate,
  templateAnswers,
  templateContent,
} from "@repo/contracts";

// The API is stubbed: these runs prove the library, the answer page and the
// editor. Publishing, search and authorization are tested against a database
// in apps/server.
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

const author = templateAnswers.authors[0];
if (!author) throw new Error("The template has an author");
const authorRef = {
  slug: author.slug,
  name: author.name,
  role: author.role,
  photoUrl: author.photoUrl,
};
const topicName = (slug: string) =>
  templateAnswers.topics.find((topic) => topic.slug === slug)?.name ?? slug;
const cards: AnswerCard[] = templateAnswers.answers.map((answer) => ({
  slug: answer.slug,
  question: answer.question,
  shortAnswer: answer.shortAnswer,
  topics: answer.topics.map((slug) => ({ slug, name: topicName(slug) })),
  author: authorRef,
  publishedAt: now,
  updatedAt: now,
  readingMinutes: readingMinutes(answer.shortAnswer, answer.body),
}));
const topics = templateAnswers.topics.map((topic) => ({
  ...topic,
  count: cards.filter((card) => card.topics.some((t) => t.slug === topic.slug))
    .length,
}));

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
}

test("the library searches as you type, keeps the search in the address and helps when nothing matches", async ({
  page,
}) => {
  await site(page);
  const searches: string[] = [];
  await page.route(
    (url) => url.pathname === "/api/answers",
    (route) => {
      const q = new URL(route.request().url()).searchParams.get("q") ?? "";
      if (q) searches.push(q);
      const words = q.toLowerCase().split(/\s+/).filter(Boolean);
      const answers = cards.filter((card) =>
        words.every((word) =>
          `${card.question} ${card.shortAnswer}`.toLowerCase().includes(word),
        ),
      );
      return route.fulfill({
        json: { answers, topics, total: cards.length },
      });
    },
  );

  await page.goto("/answers");
  await expect(
    page.getByRole("heading", { level: 1, name: /answers/i }),
  ).toBeVisible();
  const list = page.getByRole("region", { name: "Answers" });
  await expect(list.getByRole("listitem")).toHaveCount(cards.length);
  // The rest of the head (canonical, social tags, JSON-LD) is unit tested
  // in tests/answers.test.tsx until the app renders <HeadContent />.
  await expect(page).toHaveTitle(/Answers/);

  // Typing searches after a pause, once, and puts q in the address.
  const box = page.getByRole("searchbox");
  await box.pressSequentially("trial terms", { delay: 20 });
  await expect(page).toHaveURL(/\?q=trial(\+|%20)terms/);
  await expect(
    list.getByRole("link", { name: /What should a SaaS pricing page show/ }),
  ).toBeVisible();
  await expect(list.getByRole("listitem")).toHaveCount(1);
  expect(searches).toEqual(["trial terms"]);

  // Nothing matches: say so and offer a way out.
  await box.fill("zebras");
  await expect(page.getByText("No answers match “zebras”")).toBeVisible();
  await page.getByRole("button", { name: "Show every answer" }).click();
  await expect(page).not.toHaveURL(/q=/);
  await expect(list.getByRole("listitem")).toHaveCount(cards.length);

  // The box's own clear button empties it too.
  await box.fill("pricing");
  await expect(page).toHaveURL(/q=pricing/);
  await page.getByRole("button", { name: "Clear the search" }).click();
  await expect(box).toHaveValue("");
  await expect(page).not.toHaveURL(/q=/);

  // A shared link opens on its search.
  await page.goto("/answers?q=affiliate");
  await expect(box).toHaveValue("affiliate");
  await expect(list.getByRole("listitem")).toHaveCount(1);
});

test("an answer page leads with the answer and never ends in a dead end", async ({
  page,
  isMobile,
}) => {
  await site(page);
  const seed = templateAnswers.answers[1];
  const card = cards[1];
  if (!seed || !card) throw new Error("The template has answers");
  await page.route(`**/api/answers/${seed.slug}`, (route) =>
    route.fulfill({
      json: {
        answer: {
          ...card,
          body: seed.body,
          author: { ...authorRef, bio: author.bio, links: author.links },
          nextStep: { ...defaultNextStep },
        },
        related: cards.filter((other) => other.slug !== seed.slug).slice(0, 3),
      },
    }),
  );

  await page.goto(`/answers/${seed.slug}`);
  await expect(
    page.getByRole("heading", { level: 1, name: seed.question }),
  ).toBeVisible();
  await expect(page.getByText(seed.shortAnswer)).toBeVisible();
  await expect(page).toHaveTitle(new RegExp(seed.question.replace("?", "\\?")));
  const toc = page.getByRole("navigation", { name: "On this page" });
  if (isMobile) await expect(toc).toBeHidden();
  else {
    await toc.getByRole("link", { name: "Estimate before you start" }).click();
    await expect(page).toHaveURL(/#estimate-before-you-start$/);
  }
  await expect(
    page.getByRole("link", { name: defaultNextStep.label }),
  ).toHaveAttribute("href", defaultNextStep.href);
  await expect(page.getByRole("heading", { name: "Related" })).toBeVisible();
});

test("an unknown answer gets a helpful not-found page", async ({ page }) => {
  await site(page);
  await page.route("**/api/answers/no-such-answer", (route) =>
    route.fulfill({
      status: 404,
      json: { error: { code: "NOT_FOUND", message: "No such answer" } },
    }),
  );
  await page.goto("/answers/no-such-answer");
  await expect(
    page.getByRole("link", { name: /all answers|browse answers/i }).first(),
  ).toBeVisible();
});

test("an admin writes an answer, watches the snippet, and publishes it", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "The editor is a desktop tool");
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
  let answer = {
    id: "answer_1",
    slug: "how-do-refunds-work",
    question: "How do refunds work?",
    shortAnswer: "",
    body: "",
    status: "draft" as "draft" | "published",
    authorId: null as string | null,
    topicIds: [] as string[],
    nextStep: null,
    publishedAt: null as string | null,
    createdAt: now,
    updatedAt: now,
  };
  const saves: Record<string, unknown>[] = [];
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
        topics: topics.map((topic, index) => ({
          id: `topic_${index}`,
          slug: topic.slug,
          name: topic.name,
          description: topic.description,
          answers: 0,
          published: 0,
        })),
      },
    }),
  );
  await page.route(`**/api/admin/answers/${answer.id}`, (route) => {
    if (route.request().method() === "PATCH") {
      const body = route.request().postDataJSON();
      saves.push(body);
      answer = { ...answer, ...body, updatedAt: new Date().toISOString() };
    }
    return route.fulfill({ json: answer });
  });
  await page.route(`**/api/admin/answers/${answer.id}/publish`, (route) => {
    answer = { ...answer, status: "published", publishedAt: now };
    return route.fulfill({ json: answer });
  });

  await page.goto(`/admin/answers/${answer.id}/edit`);
  const publish = page.getByRole("button", { name: "Publish" });
  await expect(page.getByLabel("Question")).toHaveValue(answer.question);

  // The short answer counts its words and shows how search results read it.
  const short = page.getByLabel("Short answer");
  await short.fill(templateAnswers.answers[0]?.shortAnswer ?? "");
  await expect(page.getByText(/\b5\d words\b|\b4\d words\b/)).toBeVisible();
  const snippet = page.getByLabel("Search result preview");
  await expect(snippet).toContainText(answer.question);
  await expect(snippet).toContainText("Pick one published page");

  // The body is written as it will look (PRD 97) and stored as Markdown.
  await page.getByRole("textbox", { name: "The full answer" }).click();
  await page.keyboard.type("## First");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Start here.");
  // The preview is the public page.
  const preview = page.getByRole("region", { name: "Preview" });
  await expect(
    preview.getByRole("heading", { level: 2, name: "First" }),
  ).toBeVisible();

  // Drafts save themselves.
  await expect.poll(() => saves.length).toBeGreaterThan(0);
  await expect.poll(() => answer.body).toBe("## First\n\nStart here.");
  expect(answer.shortAnswer).toContain("Pick one published page");

  await publish.click();
  await expect(page.getByRole("button", { name: "Unpublish" })).toBeVisible();
  expect(answer.status).toBe("published");
});
