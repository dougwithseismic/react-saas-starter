import { type Page as BrowserPage, expect, test } from "@playwright/test";
import type { AdminAnswer, AdminAnswerSummary } from "@repo/contracts";
import { stubShell } from "./shell";

// Agents draft answers (PRD 59). The API is stubbed: these runs prove the
// Agent drafts filter, the "Drafted by an agent" marker, the stale answer's
// refresh prompt and the revision bar. The tools, link guard, conflicts and
// markers are tested against a database in apps/server.
const now = "2026-11-29T10:00:00.000Z";
const old = "2026-05-10T10:00:00.000Z";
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
  await page.route("**/api/admin/overview", (route) =>
    route.fulfill({
      json: {
        users: 3,
        admins: 1,
        newUsers30d: 1,
        organisations: 1,
        activeSubscriptions: 0,
        pastDueSubscriptions: 0,
        affiliates: 0,
        pendingApplications: 0,
        pendingProposals: 0,
        pages: 1,
        publishedPages: 1,
      },
    }),
  );
  await page.route("**/api/admin/agent-tools", (route) =>
    route.fulfill({
      json: {
        tools: [
          {
            name: "draft_answer",
            title: "Draft an answer",
            description: "Writes an answer's draft.",
            audience: "admin",
            inputSchema: { type: "object" },
            annotations: { readOnlyHint: false, destructiveHint: false },
            enabled: true,
            mode: "on",
            writes: true,
            defaultDescription: "Writes an answer's draft.",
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
});

const summary = (
  change: Partial<AdminAnswerSummary> & { id: string; question: string },
): AdminAnswerSummary => ({
  slug: change.id.replace(/_/g, "-"),
  status: "published",
  authorName: "Ada",
  topics: [{ slug: "pricing", name: "Pricing" }],
  words: 420,
  publishedAt: now,
  updatedAt: now,
  draftedByAgent: false,
  revisionWaiting: false,
  staleDays: null,
  falling: false,
  ...change,
});

const answers: AdminAnswerSummary[] = [
  summary({
    id: "answer_trials",
    question: "Should a SaaS offer a free trial?",
    status: "draft",
    publishedAt: null,
    draftedByAgent: true,
  }),
  summary({
    id: "answer_refunds",
    question: "How do refunds work?",
    draftedByAgent: true,
    revisionWaiting: true,
  }),
  summary({
    id: "answer_seats",
    question: "How is a seat counted?",
    publishedAt: old,
    updatedAt: old,
    staleDays: 203,
  }),
  summary({ id: "answer_plans", question: "Which plan fits a small team?" }),
];

async function stubList(page: BrowserPage) {
  const shows: string[] = [];
  await page.route("**/api/admin/answers?*", (route) => {
    const params = new URL(route.request().url()).searchParams;
    const show = params.get("show");
    const status = params.get("status");
    shows.push(show ?? status ?? "all");
    const listed = answers.filter(
      (answer) =>
        (!status || answer.status === status) &&
        (show !== "agent" || answer.draftedByAgent) &&
        (show !== "stale" || answer.staleDays !== null || answer.falling),
    );
    return route.fulfill({
      json: {
        answers: listed,
        counts: {
          all: answers.length,
          draft: 1,
          published: 3,
          agent: 2,
          stale: 1,
        },
      },
    });
  });
  await page.route("**/api/admin/answers", (route) =>
    route.fulfill({
      json: {
        answers,
        counts: { all: 4, draft: 1, published: 3, agent: 2, stale: 1 },
      },
    }),
  );
  return shows;
}

test("the Agent drafts filter shows agents' work, marked until a person edits it", async ({
  page,
}) => {
  const shows = await stubList(page);
  await page.goto("/admin/answers");
  const table = page.getByRole("table");
  await expect(table.getByRole("row")).toHaveCount(answers.length + 1);
  // Agents' answers carry the marker in the list.
  const trials = table.getByRole("row", { name: /free trial/ });
  await expect(trials.getByText("Agent", { exact: true })).toBeVisible();
  await expect(
    table
      .getByRole("row", { name: /small team/ })
      .getByText("Agent", { exact: true }),
  ).toHaveCount(0);

  const filter = page.getByRole("radiogroup", { name: "Filter" });
  const agentDrafts = filter.getByRole("radio", { name: /Agent drafts/ });
  await expect(agentDrafts).toContainText("2");
  await agentDrafts.click();
  await expect(page).toHaveURL(/show=agent/);
  await expect(table.getByRole("row")).toHaveCount(3);
  expect(shows.at(-1)).toBe("agent");
  await page.screenshot({
    animations: "disabled",
    path: test.info().outputPath("answers-agent-drafts.png"),
  });

  // The inspector says who wrote it, and that a revision waits.
  await table.getByRole("row", { name: /refunds/ }).click();
  const details = page.getByRole("complementary", { name: "Details" });
  await expect(details.getByTitle(/^Drafted by an agent/)).toBeVisible();
  await expect(details.getByText("Revision to review")).toBeVisible();
  await page.screenshot({
    animations: "disabled",
    path: test.info().outputPath("answers-agent-marker.png"),
  });
  await details.getByRole("button", { name: "Close details" }).click();

  // A status filter replaces the view; All clears both.
  await filter.getByRole("radio", { name: /^Drafts/ }).click();
  await expect(page).toHaveURL(/status=draft/);
  await expect(page).not.toHaveURL(/show=/);
  await filter.getByRole("radio", { name: /^All/ }).click();
  await expect(page).not.toHaveURL(/status=|show=/);
  await expect(table.getByRole("row")).toHaveCount(answers.length + 1);
});

test("a stale answer offers a refresh prompt to hand to an agent", async ({
  page,
}) => {
  await stubList(page);
  await page.goto("/admin/answers?show=stale");
  const table = page.getByRole("table");
  const seats = table.getByRole("row", { name: /seat counted/ });
  await expect(seats.getByText("Stale · 203d")).toBeVisible();
  await expect(table.getByRole("row")).toHaveCount(2);

  await seats.click();
  await expect(page).toHaveURL(/selected=answer_seats/);
  const prompt = page.getByTestId("refresh-with-agent");
  await expect(prompt).toContainText(
    "Due a refresh: it hasn't been edited for 203 days.",
  );
  await expect(prompt).toContainText(
    'Refresh the answer "How is a seat counted?" at /answers/answer-seats (id answer_seats)',
  );
  await expect(prompt).toContainText("save it with draft_answer for review");
  await expect(prompt.getByText("draft_answer", { exact: true })).toBeVisible();
  await expect(
    prompt.getByRole("button", { name: "Copy the prompt" }),
  ).toBeVisible();
  await prompt.scrollIntoViewIfNeeded();
  await page.screenshot({
    animations: "disabled",
    path: test.info().outputPath("answers-stale-prompt.png"),
  });

  // The general handoff, beside New answer, takes an optional question.
  await page.getByRole("button", { name: "Close details" }).click();
  await page.getByRole("button", { name: "Draft with an agent" }).click();
  const dialog = page.getByRole("dialog", {
    name: "Draft an answer with an agent",
  });
  await expect(dialog).toContainText("Find a question buyers ask");
  await dialog.getByLabel("Question (optional)").fill("do trials convert");
  await expect(dialog).toContainText(
    "Research and write an answer to this question: Do trials convert.",
  );
});

test("an agent's revision of a live answer waits in the editor until a person publishes it", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "The editor is a desktop tool");
  let answer: AdminAnswer = {
    id: "answer_refunds",
    slug: "how-do-refunds-work",
    question: "How do refunds work?",
    shortAnswer: "Ask within 14 days and we refund the last payment.",
    body: "## Asking\n\nEmail us.",
    status: "published",
    authorId: null,
    access: null,
    topicIds: [],
    nextStep: null,
    sources: [],
    termLinks: true,
    termLinkSkips: [],
    publishedAt: old,
    createdAt: old,
    updatedAt: old,
    agentDraftedAt: null,
    revision: {
      question: "How do refunds work?",
      shortAnswer: "Ask within 30 days and we refund the last payment.",
      body: "## Asking\n\nUse the billing page.",
      topicIds: [],
      sources: [{ title: "Refund policy", url: "https://example.com/refunds" }],
      note: "The window is 30 days now.",
      baseUpdatedAt: old,
      draftedAt: now,
    },
    staleDays: 203,
  };
  const published: string[] = [];
  await page.route("**/api/admin/authors", (route) =>
    route.fulfill({ json: { authors: [] } }),
  );
  await page.route("**/api/admin/topics", (route) =>
    route.fulfill({ json: { topics: [] } }),
  );
  await page.route(`**/api/admin/answers/${answer.id}`, (route) =>
    route.fulfill({ json: answer }),
  );
  await page.route(
    `**/api/admin/answers/${answer.id}/revision/publish`,
    (route) => {
      published.push(route.request().method());
      const revision = answer.revision;
      if (!revision) return route.fulfill({ status: 404, json: {} });
      answer = {
        ...answer,
        shortAnswer: revision.shortAnswer,
        body: revision.body,
        sources: revision.sources,
        revision: null,
        updatedAt: now,
        staleDays: null,
      };
      return route.fulfill({ json: answer });
    },
  );

  await page.goto(`/admin/answers/${answer.id}/edit`);
  const bar = page.getByTestId("agent-revision");
  await expect(bar).toContainText("An agent drafted a revision");
  await expect(bar).toContainText("The window is 30 days now.");
  const preview = page.getByTestId("answer-preview");
  await expect(preview).toContainText("Ask within 14 days");

  // Previewing shows the revision, sources and all; the fields don't change.
  await bar.getByRole("button", { name: "Preview revision" }).click();
  await expect(preview).toContainText("Ask within 30 days");
  await expect(
    preview.getByRole("link", { name: "Refund policy" }),
  ).toBeVisible();
  await expect(page.getByLabel("Short answer")).toHaveValue(
    "Ask within 14 days and we refund the last payment.",
  );
  await page.screenshot({
    animations: "disabled",
    path: test.info().outputPath("answer-revision.png"),
  });

  await bar.getByRole("button", { name: "Publish revision" }).click();
  await expect(bar).toBeHidden();
  expect(published).toEqual(["POST"]);
  await expect(page.getByLabel("Short answer")).toHaveValue(
    "Ask within 30 days and we refund the last payment.",
  );
  await expect(
    page.getByRole("region", { name: "Answer" }).getByLabel("Source 1 name"),
  ).toHaveValue("Refund policy");
});
