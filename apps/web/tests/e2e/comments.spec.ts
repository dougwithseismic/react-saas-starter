import { expect, type Page, test } from "@playwright/test";
import {
  type AdminComment,
  type AdminComments,
  type CommentSettings,
  type Comments,
  type CommentThreadItem,
  defaultCommentSettings,
  newsletterPageSlugs,
  type PublicPost,
  type SitePage,
  siteTemplate,
  templateContent,
} from "@repo/contracts";
import { stubShell } from "./shell";

// Comments on lessons and posts (PRD 101, part B), against a stubbed API.
// A member on a post reads the thread (pinned first, the author's mark),
// hearts a comment, replies and sees their reply waiting for approval,
// and reports someone else's; nothing overflows on a phone. Someone
// signed out is asked to sign in. An admin works Admin → Comments' queue
// with its keys, mutes a member and saves the settings. Who can read and
// write, holds, emails and the audit are tested against a database in
// apps/server.
const now = "2026-12-01T10:00:00.000Z";

const post: PublicPost = {
  id: "post_renewal",
  slug: "renewal-notes",
  title: "Notes from our first renewal season",
  subtitle: "What changed when annual customers came up for renewal.",
  cover: null,
  authors: [
    { slug: "sam-ito", name: "Sam Ito", role: "Founder", photoUrl: "" },
  ],
  topics: [],
  publishedAt: now,
  paid: false,
  readingMinutes: 4,
  body: "Most customers renewed when we wrote to them thirty days ahead.",
  paidBody: null,
  sealed: null,
  updatedAt: now,
  seoTitle: "",
  seoDescription: "",
  poll: null,
};

function postPage(): SitePage {
  const page = siteTemplate.find(
    (entry) => entry.slug === newsletterPageSlugs.post,
  );
  if (!page) throw new Error("No post page in the template");
  return {
    page: {
      slug: page.slug,
      title: page.title,
      description: page.description,
      content: templateContent(page),
      publishedAt: now,
    },
    header: null,
    footer: null,
    path: `/newsletter/${post.slug}`,
    newsletter: { kind: "post", post, preview: false },
  };
}

const author = (id: string, name: string, mark: "author" | null = null) => ({
  id,
  name,
  image: null,
  path: null,
  mark,
});

const base = {
  parentId: null,
  edited: false,
  editableUntil: null,
  pinned: false,
  held: false,
  hidden: false,
  deleted: false,
  hearts: 0,
  hearted: false,
  mine: false,
};

const pinned: CommentThreadItem = {
  ...base,
  id: "c_pinned",
  author: author("user_sam", "Sam Ito", "author"),
  body: "Thanks for reading. **Ask anything** about the renewal emails.",
  createdAt: "2026-12-01T09:00:00.000Z",
  pinned: true,
  hearts: 2,
  replies: [],
};
const question: CommentThreadItem = {
  ...base,
  id: "c_question",
  author: author("user_lee", "Lee Park"),
  body: "Did you send the reminder from a person or from the company address? We tried both and saw a long-standing-word-that-could-overflow-a-narrow-phone-screen-if-nothing-wraps-it.",
  createdAt: "2026-12-01T09:30:00.000Z",
  replies: [],
};

const session = (role: "user" | "admin") => ({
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
    name: "Ada",
    email: "ada@example.com",
    emailVerified: true,
    onboardedAt: "2026-01-01T00:00:00.000Z",
    role,
    createdAt: now,
    updatedAt: now,
  },
});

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

/** The post page, as someone signed in or not, its comments stubbed. */
async function onPost(page: Page, signedIn: boolean) {
  await page
    .context()
    .route("**/api/events", (route) => route.fulfill({ status: 204 }));
  await page.route("**/api/site/consent", (route) =>
    route.fulfill({ json: { mode: "off", regional: false, required: false } }),
  );
  await page.route("**/api/auth/get-session*", (route) =>
    signedIn
      ? route.fulfill({ json: session("user") })
      : route.fulfill({ contentType: "application/json", body: "null" }),
  );
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) => route.fulfill({ json: postPage() }),
  );
  const state = {
    comments: [structuredClone(pinned), structuredClone(question)],
    made: [] as Record<string, unknown>[],
    reports: [] as Record<string, unknown>[],
  };
  const list = (): Comments => ({
    kind: "post",
    id: post.id,
    open: true,
    count: 2,
    comments: state.comments,
    more: false,
    viewer: signedIn
      ? { signedIn: true, canWrite: true, why: null, admin: false }
      : {
          signedIn: false,
          canWrite: false,
          why: "Sign in to comment.",
          admin: false,
        },
  });
  await page.route(`**/api/comments/on/post/${post.id}`, (route) => {
    if (route.request().method() === "GET")
      return route.fulfill({ json: list() });
    const input = route.request().postDataJSON() as {
      body: string;
      parentId: string | null;
    };
    state.made.push(input);
    const reply = {
      ...base,
      id: `c_${state.made.length}`,
      parentId: input.parentId,
      author: author("user_e2e", "Ada"),
      body: input.body,
      createdAt: new Date().toISOString(),
      editableUntil: new Date(Date.now() + 15 * 60_000).toISOString(),
      held: true,
      mine: true,
    };
    const parent = state.comments.find((one) => one.id === input.parentId);
    if (parent) parent.replies.push(reply);
    else state.comments.push({ ...reply, replies: [] });
    return route.fulfill({
      status: 201,
      json: { id: reply.id, held: true },
    });
  });
  await page.route("**/api/comments/c_pinned/heart", (route) => {
    const one = state.comments[0];
    if (one) {
      one.hearts = 3;
      one.hearted = true;
    }
    return route.fulfill({ json: { hearts: 3, hearted: true } });
  });
  await page.route("**/api/comments/c_question/report", (route) => {
    state.reports.push(route.request().postDataJSON());
    return route.fulfill({ status: 201, json: { already: false } });
  });
  return state;
}

test("a member reads a post's comments, hearts one, replies and reports", async ({
  page,
}) => {
  const state = await onPost(page, true);
  await page.goto(`/newsletter/${post.slug}`);
  const comments = page.getByRole("region", { name: /^Comments/ });
  await expect(
    comments.getByRole("heading", { name: /Comments/ }),
  ).toBeVisible();
  // Pinned first, with the post author's mark.
  const first = comments.locator("article").first();
  await expect(first).toContainText("Sam Ito");
  await expect(first).toContainText("Author");
  await expect(first).toContainText("Pinned");
  await expect(first.getByText("Ask anything")).toBeVisible();

  await first.getByRole("button", { name: "Helpful, 2 hearts" }).click();
  await expect(
    first.getByRole("button", { name: "Helpful, 3 hearts" }),
  ).toHaveAttribute("aria-pressed", "true");

  // A reply waits for approval, seen only by its author.
  const second = comments.locator("#comment-c_question");
  await second.getByRole("button", { name: "Reply" }).click();
  const reply = comments.getByRole("form", { name: "Reply" });
  await reply.getByRole("textbox", { name: "Your reply" }).click();
  await page.keyboard.type("From a person, signed by the founder.");
  await reply.getByRole("button", { name: "Reply" }).click();
  await expect(comments.getByText("Waiting for approval")).toBeVisible();
  await expect(
    comments.getByText("Only you can see it until it's approved."),
  ).toBeVisible();
  expect(state.made).toEqual([
    {
      body: "From a person, signed by the founder.",
      parentId: "c_question",
      website: "",
    },
  ]);

  await second.getByRole("button", { name: "Report" }).click();
  await page.getByRole("radio", { name: /Spam/ }).check();
  await page
    .getByRole("dialog", { name: "Report to the moderators" })
    .getByRole("button", { name: "Report" })
    .click();
  await expect(page.getByText("Thanks for telling us")).toBeVisible();
  expect(state.reports).toEqual([{ reason: "spam", note: "" }]);

  expect(await overflowsSideways(page)).toBe(false);
});

test("someone signed out reads the comments and is asked to sign in", async ({
  page,
}) => {
  await onPost(page, false);
  await page.goto(`/newsletter/${post.slug}`);
  const comments = page.getByRole("region", { name: /^Comments/ });
  await expect(comments.getByText("Sign in to comment.")).toBeVisible();
  await expect(comments.getByRole("link", { name: "Sign in" })).toHaveAttribute(
    "href",
    `/sign-in?redirect=${encodeURIComponent(`/newsletter/${post.slug}`)}`,
  );
  await expect(comments.getByRole("form")).toHaveCount(0);
  await expect(
    comments.getByRole("button", { name: "Helpful, 2 hearts" }),
  ).toBeDisabled();
  expect(await overflowsSideways(page)).toBe(false);
});

// --- Admin → Comments ---------------------------------------------------

const target = {
  kind: "post" as const,
  id: post.id,
  title: post.title,
  href: `/newsletter/${post.slug}`,
};
const adminBase = {
  parentId: null,
  target,
  pinned: false,
  reports: null,
  createdAt: now,
};
const held: AdminComment = {
  ...adminBase,
  id: "c_held",
  author: {
    id: "user_new",
    name: "Nia Okafor",
    email: "nia@example.com",
    muted: null,
  },
  body: "First time here: does this work for monthly plans too?",
  state: "held",
  heldWhy: "first",
};
const reported: AdminComment = {
  ...adminBase,
  id: "c_reported",
  author: {
    id: "user_spam",
    name: "Quick Deals",
    email: "deals@example.com",
    muted: null,
  },
  body: "Cheap renewals at my site",
  state: "published",
  heldWhy: null,
  reports: { count: 2, reasons: ["spam"], notes: ["An advert"] },
};

async function admin(page: Page) {
  await stubShell(page);
  await page.route("**/api/admin/**", (route) =>
    route.fulfill({ status: 404, json: { message: "Not stubbed" } }),
  );
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ json: session("admin") }),
  );
  const state = {
    items: [structuredClone(held), structuredClone(reported)],
    actions: [] as string[],
    mutes: [] as unknown[],
    settings: { ...defaultCommentSettings } as CommentSettings,
    saved: [] as unknown[],
  };
  await page.route(
    (url) => url.pathname === "/api/admin/comments",
    (route) => {
      const queue = state.items.filter(
        (item) => item.state === "held" || item.reports,
      );
      const json: AdminComments = {
        items: queue,
        next: null,
        waiting: {
          held: queue.filter((item) => item.state === "held").length,
          reported: queue.filter((item) => item.reports).length,
        },
      };
      return route.fulfill({ json });
    },
  );
  await page.route("**/api/admin/comments/settings", (route) => {
    if (route.request().method() === "PUT") {
      const input = route.request().postDataJSON() as CommentSettings;
      state.saved.push(input);
      state.settings = { ...state.settings, ...input };
    }
    return route.fulfill({ json: state.settings });
  });
  await page.route("**/api/admin/comments/mutes/*", (route) => {
    state.mutes.push(route.request().postDataJSON());
    return route.fulfill({ json: { userId: "user_spam", until: null } });
  });
  for (const id of ["c_held", "c_reported"])
    await page.route(`**/api/admin/comments/${id}/*`, (route) => {
      const action = new URL(route.request().url()).pathname.split("/").pop();
      const verb = `${route.request().method()} ${action}`;
      state.actions.push(`${id} ${verb}`);
      const item = state.items.find((one) => one.id === id);
      if (!item) return route.fulfill({ status: 404, json: {} });
      if (verb === "POST approve") item.state = "published";
      if (verb === "POST hide") {
        item.state = "hidden";
        item.reports = null;
      }
      return route.fulfill({ json: item });
    });
  return state;
}

test("an admin approves with a key, hides a reported comment, mutes its author and saves settings", async ({
  page,
}) => {
  const state = await admin(page);
  await page.goto("/admin/comments");
  const queue = page.getByRole("list", { name: "Comments" });
  await expect(
    page.getByText("1 held for approval, 1 reported."),
  ).toBeVisible();
  const first = queue.getByRole("article", { name: /Nia Okafor/ });
  await expect(first).toContainText("Their first comment");
  await first.focus();
  await expect(first).toBeFocused();
  await page.keyboard.press("a");
  await expect(page.getByText("Approved", { exact: true })).toBeVisible();
  await expect(first).toHaveCount(0);

  const spam = queue.getByRole("article", { name: /Quick Deals/ });
  await expect(spam).toContainText("2 reports: Spam");
  await expect(spam).toContainText("“An advert”");
  await spam.getByRole("button", { name: "Mute" }).click();
  await page.getByRole("menuitem", { name: "For a week" }).click();
  await expect(page.getByText("Quick Deals is muted for a week")).toBeVisible();
  await spam.getByRole("button", { name: "Hide" }).click();
  await expect(page.getByText("Nothing waiting.")).toBeVisible();
  expect(state.actions).toEqual([
    "c_held POST approve",
    "c_reported POST hide",
  ]);
  expect(state.mutes).toEqual([{ days: 7 }]);

  await page.getByRole("radio", { name: "Settings" }).click();
  await expect(page).toHaveURL(/view=settings/);
  const holdFirst = page.getByRole("switch", { name: /first comment/ });
  const paid = page.getByRole("radio", { name: "Members on a paid plan" });
  await holdFirst.click();
  await paid.click();
  await expect(holdFirst).not.toBeChecked();
  await expect(paid).toBeChecked();
  // Enter on the focused button: on a phone the page can shift after Save is
  // scrolled into view, and a tap at its old place misses it.
  await page.getByRole("button", { name: "Save" }).press("Enter");
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  expect(state.saved).toEqual([
    { ...defaultCommentSettings, holdFirst: false, posts: "paid" },
  ]);
  expect(await overflowsSideways(page)).toBe(false);
});
