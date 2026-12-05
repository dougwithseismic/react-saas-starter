import { expect, type Page, test } from "@playwright/test";
import type { PollEmailVote, PollView } from "@repo/contracts";

// A newsletter poll's answer links (PRD 120), against a stubbed API. A
// click opens /email/poll with the link's token: the page sends it once,
// says the vote is in and shows the counts, and the subscriber can change
// their answer there. A test send's links count nothing, and a link cut
// short says so. Who may vote, the signatures and the counts are tested
// against a database in apps/server; the community's polls in
// community.spec.ts.
const token = "dlv_0123456789.a1.signature";

const poll = (mine: string[]): PollView => {
  const ballots = { a1: 4, a2: 2, a3: 1 } as Record<string, number>;
  for (const id of mine) ballots[id] = (ballots[id] ?? 0) + 1;
  return {
    id: "poll_1",
    question: "Which plan are you on?",
    answers: [
      { id: "a1", label: "Free", votes: ballots.a1 ?? 0 },
      { id: "a2", label: "Team", votes: ballots.a2 ?? 0 },
      { id: "a3", label: "Pro", votes: ballots.a3 ?? 0 },
    ],
    multiple: false,
    closesAt: null,
    closed: false,
    results: "voters",
    anonymous: false,
    voters: 8,
    mine,
    canVote: true,
    canClose: false,
    note: null,
    canSeeVoters: false,
  };
};

const vote = (mine: string[], counted: boolean): PollEmailVote => ({
  poll: poll(mine),
  post: { title: "Spring pricing notes", url: "/newsletter/spring-pricing" },
  counted,
});

async function signedOut(page: Page) {
  await page
    .context()
    .route("**/api/events", (route) => route.fulfill({ status: 204 }));
  await page.route("**/api/site/consent", (route) =>
    route.fulfill({ json: { mode: "off", regional: false, required: false } }),
  );
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ contentType: "application/json", body: "null" }),
  );
}

const errorsOf = new WeakMap<Page, string[]>();
test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  errorsOf.set(page, errors);
  page.on("pageerror", (error) => errors.push(error.message));
});
test.afterEach(async ({ page }) => {
  expect(errorsOf.get(page) ?? []).toEqual([]);
});

const overflowsSideways = (page: Page) =>
  page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );

test("an email's answer link counts the vote once, shows the counts, and the answer can change there", async ({
  page,
}) => {
  await signedOut(page);
  const sent: { token: string; choices?: string[] }[] = [];
  await page.route("**/api/newsletter/poll-votes", (route) => {
    const body = route.request().postDataJSON() as {
      token: string;
      choices?: string[];
    };
    sent.push(body);
    if (body.token !== token)
      return route.fulfill({
        status: 404,
        json: { message: "This link doesn't work" },
      });
    return route.fulfill({
      json: body.choices
        ? vote(body.choices, true)
        : vote(["a1"], sent.length === 1),
    });
  });

  await page.goto(`/email/poll?token=${token}`);
  await expect(
    page.getByRole("heading", { name: "Thanks, your vote is in" }),
  ).toBeVisible();
  await expect(page.getByText("From “Spring pricing notes”.")).toBeVisible();
  const card = page.getByRole("region", { name: "Which plan are you on?" });
  await expect(card.getByText("Choose one · 8 people voted")).toBeVisible();
  const free = card.getByRole("listitem").filter({ hasText: "Free" });
  await expect(free).toContainText("63% · 5 votes");
  await expect(free).toContainText("(your vote)");
  await expect(
    page.getByRole("link", { name: "Read the post" }),
  ).toHaveAttribute("href", "/newsletter/spring-pricing");
  // Sent once, on arrival, with only the token: the link names the answer.
  expect(sent).toEqual([{ token }]);
  expect(await overflowsSideways(page)).toBe(false);

  // Changing it sends the choice with the same token.
  await card.getByRole("button", { name: "Change my vote" }).click();
  await card.getByLabel("Team").check();
  await card.getByRole("button", { name: "Save my vote" }).click();
  await expect(
    card.getByRole("listitem").filter({ hasText: "Team" }),
  ).toContainText("(your vote)");
  expect(sent.at(-1)).toEqual({ token, choices: ["a2"] });
});

test("a test send's link counts nothing, and a link cut short or unknown says it doesn't work", async ({
  page,
}) => {
  await signedOut(page);
  const sent: unknown[] = [];
  await page.route("**/api/newsletter/poll-votes", (route) => {
    sent.push(route.request().postDataJSON());
    return route.fulfill({
      status: 404,
      json: { message: "This link doesn't work" },
    });
  });

  await page.goto("/email/poll?test=1");
  await expect(
    page.getByRole("heading", { name: "This came from a test email" }),
  ).toBeVisible();

  await page.goto("/email/poll?token=short");
  await expect(
    page.getByRole("heading", { name: "This link doesn't work" }),
  ).toBeVisible();
  expect(sent).toEqual([]);

  await page.goto("/email/poll?token=old_token_0000000000000000");
  await expect(
    page.getByRole("heading", { name: "This link doesn't work" }),
  ).toBeVisible();
  expect(sent).toEqual([{ token: "old_token_0000000000000000" }]);
  expect(await overflowsSideways(page)).toBe(false);
});
