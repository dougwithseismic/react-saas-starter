import { type Page as BrowserPage, expect, test } from "@playwright/test";
import {
  type CommentAnchor,
  mentionedIds,
  type Page,
  type PageCommentThread,
  type PresencePerson,
  starterPageContent,
} from "@repo/contracts";
import { stubShell } from "./shell";

// Comments, mentions, presence and the soft lock in the page editor (PRD
// 83, part A). The API is stubbed and keeps what the editor sends; who may
// write, the mention emails, the audit and presence going stale are tested
// against a database in apps/server.
const ago = (minutes: number) =>
  new Date(Date.now() - minutes * 60_000).toISOString();
const runtimeErrors = new WeakMap<BrowserPage, string[]>();
test.afterEach(async ({ page }) => {
  expect(runtimeErrors.get(page) ?? []).toEqual([]);
});

const grace = { id: "user_e2e", name: "Grace Hopper", image: null };
const lin = { id: "user_lin", name: "Lin Park", image: null };
const ada = { id: "user_ada", name: "Ada Lovelace", image: null };
const names = new Map([grace, lin, ada].map((person) => [person.id, person]));

const page_: Page = {
  id: "page_pricing",
  slug: "pricing",
  title: "Pricing",
  status: "draft",
  hasUnpublishedChanges: true,
  publishedAt: null,
  updatedAt: ago(5),
  updatedBy: "user_e2e",
  draftedByAgent: false,
  passwordProtected: false,
  passwordFolder: null,
  importedFrom: null,
  description: "",
  headCode: "",
  shareImage: "",
  noindex: false,
  inSiteSearch: true,
  content: starterPageContent("Plans for every team"),
};

const onHeading: CommentAnchor = {
  nodeId: "heading",
  x: 0.2,
  y: 0.5,
  pageX: 300,
  pageY: 200,
  breakpoint: "desktop",
};

function thread(
  id: string,
  author: typeof lin,
  body: string,
  extra: Partial<PageCommentThread> = {},
): PageCommentThread {
  const at = ago(30);
  return {
    id,
    pageId: page_.id,
    anchor: onHeading,
    comments: [
      {
        id: `${id}_first`,
        author,
        body,
        mentions: [],
        createdAt: at,
        editedAt: null,
      },
    ],
    resolvedAt: null,
    resolvedBy: null,
    unread: false,
    createdAt: at,
    lastActivityAt: at,
    ...extra,
  };
}

/** The page, its comments and who's here, as the stubbed API keeps them. */
async function stubEditor(
  page: BrowserPage,
  {
    role = "admin",
    threads = [],
    here = [],
  }: {
    role?: "admin" | "viewer";
    threads?: PageCommentThread[];
    here?: PresencePerson[];
  } = {},
) {
  const sent: { method: string; path: string; body: unknown }[] = [];
  // Writes that fail once: "create", "replies", "comments" (edits)...
  const failing = new Set<string>();
  let list = structuredClone(threads);
  let pageGets = 0;
  const now = ago(0);

  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({
      json: {
        session: {
          id: "session_e2e",
          userId: grace.id,
          activeOrganizationId: null,
          expiresAt: "2027-01-01T00:00:00.000Z",
          createdAt: now,
          updatedAt: now,
        },
        user: {
          id: grace.id,
          name: grace.name,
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
  await page.route("**/api/admin/pages", (route) =>
    route.fulfill({ json: { pages: [page_], folderPasswords: [] } }),
  );
  await page.route("**/api/admin/pages/page_pricing", (route) => {
    if (route.request().method() !== "GET")
      return route.fulfill({ json: page_ });
    pageGets += 1;
    return route.fulfill({ json: page_ });
  });
  await page.route("**/api/admin/pages/*/translations", (route) =>
    route.fulfill({ json: { translations: [] } }),
  );
  await page.route("**/api/admin/page-comment-people", (route) =>
    route.fulfill({ json: { people: [grace, lin, ada] } }),
  );
  await page.route(/\/api\/admin\/pages\/page_pricing\/presence/, (route) => {
    const method = route.request().method();
    if (method !== "GET")
      sent.push({
        method,
        path: "presence",
        body: route.request().postDataJSON(),
      });
    if (method === "DELETE") return route.fulfill({ status: 204 });
    return route.fulfill({
      json: { people: here, updatedAt: page_.updatedAt },
    });
  });
  await page.route("**/api/admin/page-presence", (route) =>
    route.fulfill({
      json: { pages: here.length ? [{ pageId: page_.id, people: here }] : [] },
    }),
  );

  const saved = (item: PageCommentThread) => {
    list = list.map((entry) => (entry.id === item.id ? item : entry));
    return item;
  };
  const comment = (body: string, index: number) => ({
    id: `comment_${index}`,
    author: grace,
    body,
    mentions: mentionedIds(body).map((id) => ({
      id,
      name: names.get(id)?.name ?? "someone",
      mentionable: names.has(id),
    })),
    createdAt: new Date().toISOString(),
    editedAt: null,
  });
  await page.route(/\/api\/admin\/pages\/page_pricing\/comments/, (route) => {
    const request = route.request();
    const method = request.method();
    const path = new URL(request.url()).pathname.replace(
      "/api/admin/pages/page_pricing/comments",
      "",
    );
    if (method === "GET") return route.fulfill({ json: { threads: list } });
    const body = request.postDataJSON() as Record<string, unknown> | null;
    sent.push({ method, path, body });
    if (role !== "admin")
      return route.fulfill({
        status: 403,
        json: { error: { code: "FORBIDDEN", message: "Read only" } },
      });
    if (path === "/read") {
      const ids = ((body?.threads ?? []) as { id: string }[]).map(
        (entry) => entry.id,
      );
      list = list.map((entry) =>
        ids.includes(entry.id) ? { ...entry, unread: false } : entry,
      );
      return route.fulfill({ status: 204 });
    }
    if (failing.delete(path === "" ? "create" : (path.split("/")[2] ?? "")))
      return route.fulfill({
        status: 500,
        json: { error: { code: "INTERNAL", message: "Server hiccup" } },
      });
    if (path === "") {
      const created: PageCommentThread = {
        ...thread("thread_new", grace, ""),
        anchor: body?.anchor as CommentAnchor,
        comments: [comment(body?.body as string, sent.length)],
        createdAt: now,
        lastActivityAt: now,
      };
      list = [created, ...list];
      return route.fulfill({ status: 201, json: created });
    }
    const [, threadId, action] = path.split("/");
    const found = list.find((entry) => entry.id === threadId);
    if (!found)
      return route.fulfill({
        status: 404,
        json: { error: { message: "No such comment" } },
      });
    if (action === "replies")
      return route.fulfill({
        status: 201,
        json: saved({
          ...found,
          comments: [
            ...found.comments,
            comment(body?.body as string, sent.length),
          ],
        }),
      });
    if (action === "resolve" || action === "reopen")
      return route.fulfill({
        json: saved({
          ...found,
          resolvedAt: action === "resolve" ? new Date().toISOString() : null,
          resolvedBy: action === "resolve" ? grace : null,
        }),
      });
    return route.fulfill({ status: 404, json: { error: { message: "?" } } });
  });
  return {
    sent,
    pageGets: () => pageGets,
    /** What the next fetch of the threads answers. */
    setThreads: (next: PageCommentThread[]) => {
      list = structuredClone(next);
    },
    fail: (what: string) => failing.add(what),
  };
}

/** Image uploads, counted; none is kept. */
async function countUploads(page: BrowserPage) {
  let uploads = 0;
  await page.route("**/api/admin/media?*", (route) => {
    uploads += 1;
    return route.fulfill({
      status: 500,
      json: { error: { code: "INTERNAL", message: "Not in this test" } },
    });
  });
  return () => uploads;
}

/** An image file dragged onto the heading and dropped. */
async function dropImage(page: BrowserPage) {
  const dataTransfer = await page.evaluateHandle(() => {
    const data = new DataTransfer();
    data.items.add(new File(["png"], "photo.png", { type: "image/png" }));
    return data;
  });
  const target = heading(page);
  for (const type of ["dragenter", "dragover", "drop"])
    await target.dispatchEvent(type, { dataTransfer });
}

test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  runtimeErrors.set(page, errors);
  // WebKit reports a fetch cut short by a navigation as an access-control
  // failure; it isn't one.
  const cutShort = (text: string) =>
    text.endsWith("due to access control checks.");
  page.on("pageerror", (error) => {
    if (!cutShort(error.message)) errors.push(error.message);
  });
  page.on("console", (message) => {
    if (
      message.type() === "error" &&
      !message.text().startsWith("Failed to load resource:") &&
      !cutShort(message.text())
    )
      errors.push(message.text());
  });
  await stubShell(page);
  await page.route("**/api/admin/site/languages", (route) =>
    route.fulfill({
      json: { defaultLanguage: "en", languages: [], updatedAt: null },
    }),
  );
  await page.route("**/api/admin/page-edits?*", (route) =>
    route.fulfill({ json: { edits: [], pending: 0 } }),
  );
  await page.route("**/api/admin/page-rules?*", (route) =>
    route.fulfill({ json: { rules: [] } }),
  );
  await page.route("**/api/admin/page-templates", (route) =>
    route.fulfill({ json: { templates: [] } }),
  );
});

const heading = (page: BrowserPage) =>
  page.getByRole("heading", { level: 1, name: "Plans for every team" });

test("a pin on a block, with a mention picked from the list, then a reply", async ({
  page,
}) => {
  const { sent } = await stubEditor(page);
  await page.goto("/admin/pages/page_pricing/edit");
  await expect(heading(page)).toBeVisible();

  // C turns comment mode on; a click on the heading drops a pin there.
  await page.locator("body").press("c");
  const tool = page.getByRole("button", { name: "Comment", exact: true });
  await expect(tool).toHaveAttribute("aria-pressed", "true");
  if (test.info().project.name === "desktop")
    await expect(
      page.getByRole("complementary", { name: "Comments" }),
    ).toContainText("No comments yet. Click anywhere on the page");
  await heading(page).click();
  const draft = page.getByRole("dialog", { name: "New comment" });
  await expect(draft).toBeVisible();
  // The click made a pin, not a selection or an edit.
  await expect(heading(page)).toHaveText("Plans for every team");

  const field = draft.getByRole("combobox", { name: "Comment" });
  await expect(field).toBeFocused();
  await field.pressSequentially("Can we say this shorter? @li");
  const people = page.getByRole("listbox", { name: "People to mention" });
  const option = (name: string) =>
    people.getByRole("option", { name, exact: true });
  await expect(people.getByRole("option")).toHaveCount(1);
  await expect(option("Lin Park")).toHaveAttribute("aria-selected", "true");
  await field.press("Enter");
  await expect(people).toBeHidden();
  await expect(field).toHaveValue("Can we say this shorter? @Lin Park ");
  // Typing @ again offers everyone but the writer; Escape closes the list.
  await field.pressSequentially("@");
  await expect(people.getByRole("option")).toHaveCount(2);
  await expect(option("Ada Lovelace")).toBeVisible();
  await expect(option("Lin Park")).toBeVisible();
  await field.press("Escape");
  await expect(people).toBeHidden();
  await expect(draft).toBeVisible();
  await field.press("Backspace");
  // Shift+Enter is a new line; Enter sends.
  await field.press("Shift+Enter");
  await field.pressSequentially("Thanks");
  await field.press("Enter");

  const card = page.getByRole("dialog", { name: "Comment by Grace Hopper" });
  await expect(card).toBeVisible();
  await expect(card).toContainText("Can we say this shorter? @Lin Park");
  await expect(page).toHaveURL(/comment=thread_new/);
  const created = sent.find(
    (item) => item.path === "" && item.method === "POST",
  );
  expect(created?.body).toMatchObject({
    body: "Can we say this shorter? <@user_lin> \nThanks",
    anchor: { nodeId: "heading", breakpoint: "desktop" },
  });

  const reply = card.getByRole("combobox", { name: "Reply" });
  await reply.fill("And the button too.");
  await reply.press("Enter");
  await expect(card.getByRole("listitem")).toHaveCount(2);
  await expect(card).toContainText("And the button too.");
  expect(sent.at(-1)).toMatchObject({
    path: "/thread_new/replies",
    body: { body: "And the button too." },
  });

  // Escape closes the thread, then leaves comment mode.
  await reply.press("Escape");
  await expect(card).toBeHidden();
  await expect(page).not.toHaveURL(/comment=/);
  await page.keyboard.press("Escape");
  await expect(tool).toHaveAttribute("aria-pressed", "false");
  // The pin stays on the heading, small, and opens the thread again.
  await page
    .getByRole("button", { name: /^Comment by Grace Hopper, Can we say/ })
    .click();
  await expect(card).toBeVisible();
  if (test.info().project.name === "desktop")
    await page.screenshot({ path: test.info().outputPath("comments.png") });
});

test("a thread is read, resolved out of the list, and reopened", async ({
  page,
}) => {
  const unread = thread("thread_lin", lin, "The heading wraps on tablets.", {
    unread: true,
  });
  const { sent } = await stubEditor(page, { threads: [unread] });
  await page.goto("/admin/pages/page_pricing/edit");
  await expect(heading(page)).toBeVisible();
  const tool = page.getByRole("button", { name: "Comment, 1 unread" });
  await tool.click();

  const desktop = test.info().project.name === "desktop";
  const list = desktop
    ? page.getByRole("complementary", { name: "Comments" })
    : page.getByRole("dialog", { name: "Comments" });
  if (!desktop) await page.getByRole("button", { name: "1 comment" }).click();
  await list.getByRole("button", { name: /Lin Park/ }).click();
  const card = page.getByRole("dialog", { name: "Comment by Lin Park" });
  await expect(card).toBeVisible();
  await expect(card).toContainText("The heading wraps on tablets.");
  // Read up to the newest comment it showed.
  await expect
    .poll(() => sent.find((item) => item.path === "/read")?.body)
    .toEqual({
      threads: [{ id: "thread_lin", seen: unread.comments[0]?.createdAt }],
    });
  await expect(
    page.getByRole("button", { name: "Comment", exact: true }),
  ).toBeVisible();

  // Resolved threads leave the canvas and the list until they're asked for.
  await card.getByRole("button", { name: "Resolve" }).click();
  await expect(card).toBeHidden();
  await expect(
    page.getByRole("button", { name: /^Comment by Lin Park/ }),
  ).toHaveCount(0);
  if (!desktop) await page.getByRole("button", { name: "0 comments" }).click();
  await expect(list).toContainText(
    "Every comment is resolved. Turn on Show resolved to read them.",
  );
  await list.getByRole("switch", { name: "Show resolved (1)" }).click();
  await list.getByRole("button", { name: /Lin Park/ }).click();
  await expect(card).toContainText("Resolved by Grace Hopper.");
  await card.getByRole("button", { name: "Reopen" }).click();
  await expect(card).not.toContainText("Resolved by");
  expect(
    sent.filter((item) => item.path !== "presence").map((item) => item.path),
  ).toEqual(["/read", "/thread_lin/resolve", "/thread_lin/reopen"]);
});

test("a link to a comment opens it at its pin; one that's gone says so", async ({
  page,
}) => {
  await stubEditor(page, {
    threads: [thread("thread_lin", lin, "Is this price right?")],
  });
  await page.goto("/admin/pages/page_pricing/edit?comment=thread_lin");
  const card = page.getByRole("dialog", { name: "Comment by Lin Park" });
  await expect(card).toBeVisible();
  await expect(card).toContainText("Is this price right?");
  await expect(
    page.getByRole("button", { name: "Comment", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(
    page.getByRole("button", { name: /^Comment by Lin Park, Is this price/ }),
  ).toBeVisible();
  // The link selected the pin's block; in comment mode ⌫ doesn't delete it.
  await page.keyboard.press("Escape");
  await expect(card).toBeHidden();
  await page.keyboard.press("Backspace");
  await expect(heading(page)).toBeVisible();

  await page.goto("/admin/pages/page_pricing/edit?comment=thread_gone");
  await expect(page.getByText("That comment was deleted.")).toBeVisible();
  await expect(page).not.toHaveURL(/comment=/);
});

test("someone else editing shows their avatar and a soft lock with Edit anyway", async ({
  page,
}) => {
  const here: PresencePerson[] = [
    { ...lin, status: "editing", seenAt: ago(0) },
    { ...ada, status: "viewing", seenAt: ago(0) },
  ];
  const { sent, pageGets } = await stubEditor(page, { here });
  await page.goto("/admin/pages/page_pricing/edit");
  await expect(heading(page)).toBeVisible();

  await expect(
    page.getByRole("list", {
      name: "Also here: Lin Park (editing), Ada Lovelace (viewing)",
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Lin Park, editing" }),
  ).toBeVisible();
  const banner = page.getByText(
    "Lin Park is editing this page — your changes may clash.",
  );
  await expect(banner).toBeVisible();
  expect(sent.find((item) => item.path === "presence")?.body).toMatchObject({
    editing: false,
  });
  // Viewing: the canvas takes no clicks or dropped images, the panels stay
  // put but out of reach, and nothing replaces their draft.
  const uploads = await countUploads(page);
  await heading(page).click();
  await dropImage(page);
  await expect(page.getByRole("button", { name: "Undo" })).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Select", exact: true }),
  ).toHaveAttribute("aria-pressed", "false");
  const layers = page.locator('aside[aria-label="Pages and layers"]');
  if (test.info().project.name === "desktop")
    await expect(layers).toHaveAttribute("inert", "");
  const publish = page.getByRole("button", { name: "Publish", exact: true });
  await expect(publish).toHaveAttribute("aria-disabled", "true");
  await expect(
    page.getByRole("button", { name: "Schedule or share" }),
  ).toHaveCount(0);
  await publish.hover();
  await expect(
    page.getByText("Someone else is editing — choose Edit anyway first", {
      exact: true,
    }),
  ).toBeVisible();
  await publish.click({ force: true });
  expect(sent.filter((item) => item.path !== "presence")).toEqual([]);
  expect(uploads()).toBe(0);

  const before = pageGets();
  await page.getByRole("button", { name: "Edit anyway" }).click();
  await expect(banner).toBeHidden();
  // Their latest draft is loaded first.
  expect(pageGets()).toBeGreaterThan(before);
  await expect(publish).not.toHaveAttribute("aria-disabled");
  if (test.info().project.name === "desktop")
    await expect(layers).not.toHaveAttribute("inert");

  // Admin → Pages shows who has the page open on its row.
  await page.route("**/api/admin/overview", (route) =>
    route.fulfill({
      json: {
        users: 3,
        admins: 3,
        newUsers30d: 1,
        organisations: 1,
        activeSubscriptions: 0,
        pastDueSubscriptions: 0,
        affiliates: 0,
        pendingApplications: 0,
        pendingProposals: 0,
        pages: 1,
        publishedPages: 0,
      },
    }),
  );
  await page.goto("/admin/pages");
  await expect(
    page.getByRole("img", {
      name: "Lin Park is editing, Ada Lovelace is viewing",
    }),
  ).toBeVisible();
});

test("what's typed survives a failed save, Escape and a stray click", async ({
  page,
}) => {
  const { fail, sent } = await stubEditor(page, {
    threads: [
      thread("thread_lin", lin, "Is this price right?"),
      thread("thread_mine", grace, "Check the footer.", {
        anchor: { ...onHeading, nodeId: null, pageX: 600, pageY: 420 },
      }),
    ],
  });
  await page.goto("/admin/pages/page_pricing/edit?comment=thread_lin");
  const card = page.getByRole("dialog", { name: "Comment by Lin Park" });
  await expect(card).toBeVisible();

  // A reply that doesn't save goes back in the box.
  fail("replies");
  const reply = card.getByRole("combobox", { name: "Reply" });
  await reply.fill("It's right for annual plans.");
  await reply.press("Enter");
  await expect(
    page.getByText("The reply didn't save: Server hiccup"),
  ).toBeVisible();
  await expect(reply).toHaveValue("It's right for annual plans.");
  await expect(card.getByRole("listitem")).toHaveCount(1);
  // Escape with text keeps it and the thread; a second Escape closes.
  await reply.press("Escape");
  await expect(card).toBeFocused();
  await expect(reply).toHaveValue("It's right for annual plans.");
  await page.keyboard.press("Escape");
  await expect(card).toBeHidden();

  // A new comment that doesn't save comes back on its pin, with its text,
  // and never put a pending thread in the address.
  fail("create");
  await heading(page).click();
  const draft = page.getByRole("dialog", { name: "New comment" });
  const field = draft.getByRole("combobox", { name: "Comment" });
  await field.fill("Make the price bigger.");
  await field.press("Enter");
  await expect(
    page.getByText("The comment didn't save: Server hiccup"),
  ).toBeVisible();
  await expect(field).toHaveValue("Make the price bigger.");
  await expect(page).not.toHaveURL(/comment=/);
  // A stray click on the page keeps the half-written comment.
  await page
    .getByRole("paragraph")
    .filter({ hasText: "Say who this page is for" })
    .click();
  await expect(field).toHaveValue("Make the price bigger.");
  await expect(field).toBeFocused();
  await expect(
    page.getByText("Post or discard your comment first."),
  ).toBeVisible();
  // Escape with text keeps it too; the second discards it.
  await field.press("Escape");
  await expect(draft).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(draft).toBeHidden();

  // An edit that doesn't save opens again with the new text.
  await page.goto("/admin/pages/page_pricing/edit?comment=thread_mine");
  const mine = page.getByRole("dialog", { name: "Comment by Grace Hopper" });
  await expect(mine).toBeVisible();
  fail("comments");
  await mine.getByRole("button", { name: "Comment options" }).click();
  await page.getByRole("menuitem", { name: "Edit" }).click();
  const edit = mine.getByRole("combobox", { name: "Edit comment" });
  await edit.fill("Check the footer links.");
  await edit.press("Enter");
  await expect(
    page.getByText("The edit didn't save: Server hiccup"),
  ).toBeVisible();
  await expect(edit).toHaveValue("Check the footer links.");
  expect(
    sent.filter((item) => item.path !== "presence").map((item) => item.path),
  ).toEqual([
    "/thread_lin/replies",
    "",
    "/thread_mine/comments/thread_mine_first",
  ]);
});

test("comment mode doesn't take dropped images; editing does", async ({
  page,
}) => {
  await stubEditor(page);
  const uploads = await countUploads(page);
  await page.goto("/admin/pages/page_pricing/edit");
  await expect(heading(page)).toBeVisible();
  await page.locator("body").press("c");
  await dropImage(page);
  await expect(page.getByText(/Uploading photo\.png/)).toHaveCount(0);
  expect(uploads()).toBe(0);
  // The same drop, editing, uploads: so the one above was refused.
  await page.keyboard.press("Escape");
  await dropImage(page);
  await expect.poll(uploads).toBe(1);
});

/** The breakpoint the canvas is showing. */
async function shownBreakpoint(page: BrowserPage) {
  for (const [id, label] of [
    ["desktop", "Desktop"],
    ["tablet", "Tablet"],
    ["phone", "Phone"],
  ] as const)
    if (
      (await page
        .getByRole("button", { name: `${label} width` })
        .getAttribute("aria-pressed")) === "true"
    )
      return id;
  throw new Error("No width is shown");
}

/** Whether a click at the middle of this element lands on it. */
const onTop = (element: ReturnType<BrowserPage["getByRole"]>) =>
  element.evaluate((node) => {
    const box = node.getBoundingClientRect();
    const hit = document.elementFromPoint(
      box.left + box.width / 2,
      box.top + box.height / 2,
    );
    return !!hit && node.contains(hit);
  });

test("pins under the canvas toolbar or at the canvas's edge stay in reach", async ({
  page,
}) => {
  const { setThreads } = await stubEditor(page);
  await page.goto("/admin/pages/page_pricing/edit");
  await expect(heading(page)).toBeVisible();
  // Page points under the middle of the toolbar and at the canvas's right
  // edge, at the width shown.
  const spots = await page.evaluate(() => {
    const frame = document.querySelector<HTMLElement>(".page-editor-frame");
    const scroller = frame?.closest("[data-canvas]")?.parentElement;
    const toolbar = document.querySelector(
      '[role="toolbar"][aria-label="Canvas"]',
    );
    if (!frame || !scroller || !toolbar) throw new Error("No canvas");
    const rect = frame.getBoundingClientRect();
    const scale = rect.width / Number.parseFloat(frame.style.width);
    const bar = toolbar.getBoundingClientRect();
    const canvas = scroller.getBoundingClientRect();
    const at = (x: number, y: number) => ({
      pageX: (x - rect.left) / scale,
      pageY: (y - rect.top) / scale,
    });
    return {
      toolbar: at(bar.left + bar.width / 2, bar.top + bar.height / 2),
      edge: at(canvas.right - 3, canvas.top + canvas.height / 3),
    };
  });
  const breakpoint = await shownBreakpoint(page);
  setThreads([
    thread("thread_low", lin, "Under the toolbar?", {
      anchor: { nodeId: null, x: 0.5, y: 0.5, ...spots.toolbar, breakpoint },
    }),
    thread("thread_edge", ada, "Right at the edge.", {
      anchor: { nodeId: null, x: 0.5, y: 0.5, ...spots.edge, breakpoint },
    }),
  ]);
  await page.reload();
  const low = page.getByRole("button", { name: /^Comment by Lin Park, Under/ });
  const edge = page.getByRole("button", { name: /^Comment by Ada Lovelace/ });
  await expect(low).toBeVisible();
  await expect(edge).toBeVisible();
  await page.screenshot({
    path: test.info().outputPath("pin-near-toolbar.png"),
    animations: "disabled",
  });

  // Each pin is whole, on top, and opens its thread.
  const toolbar = page.getByRole("toolbar", { name: "Canvas" });
  const bar = await toolbar.boundingBox();
  const pin = await low.boundingBox();
  expect(bar && pin).toBeTruthy();
  if (bar && pin) expect(pin.y + pin.height).toBeLessThanOrEqual(bar.y);
  expect(await onTop(low)).toBe(true);
  expect(await onTop(edge)).toBe(true);
  const canvas = await page
    .locator(".page-editor-frame")
    .evaluate((frame) =>
      frame.closest("[data-canvas]")?.parentElement?.getBoundingClientRect(),
    );
  const corner = await edge.boundingBox();
  if (canvas && corner)
    expect(corner.x + corner.width).toBeLessThanOrEqual(canvas.right);
  await low.click();
  const card = page.getByRole("dialog", { name: "Comment by Lin Park" });
  await expect(card).toBeVisible();
  await expect(card).toContainText("Under the toolbar?");
  if (test.info().project.name === "desktop") {
    // Its card sits clear of the toolbar too.
    const box = await card.boundingBox();
    if (bar && box) expect(box.y + box.height).toBeLessThanOrEqual(bar.y);
  }
  await page.screenshot({
    path: test.info().outputPath("pin-near-toolbar-open.png"),
    animations: "disabled",
  });
});

test("back and forward open and close threads the way a link does", async ({
  page,
}) => {
  await stubEditor(page, {
    threads: [
      thread("thread_lin", lin, "Is this price right?"),
      thread("thread_phone", ada, "Too tight on phones.", {
        anchor: { ...onHeading, breakpoint: "phone" },
      }),
    ],
  });
  await page.goto("/admin/pages/page_pricing/edit");
  await expect(heading(page)).toBeVisible();
  const desktop = test.info().project.name === "desktop";
  const entry = () =>
    page.evaluate(
      () => (history.state as { __TSR_index?: number } | null)?.__TSR_index,
    );
  const start = await entry();
  const linCard = page.getByRole("dialog", { name: "Comment by Lin Park" });
  const adaCard = page.getByRole("dialog", { name: "Comment by Ada Lovelace" });
  const width = (label: string) =>
    page.getByRole("button", { name: `${label} width` });
  const tool = page.getByRole("button", { name: "Comment", exact: true });
  /** Opens a thread from the comments list. */
  const openFromList = async (name: RegExp) => {
    if (!desktop) {
      await page.getByRole("button", { name: "2 comments" }).click();
      await page
        .getByRole("dialog", { name: "Comments" })
        .getByRole("button", { name })
        .click();
    } else
      await page
        .getByRole("complementary", { name: "Comments" })
        .getByRole("button", { name })
        .click();
  };

  // Opening a thread adds an entry; closing it goes back to the one it was
  // opened from, so there's no second entry just like it.
  await tool.click();
  await openFromList(/Lin Park/);
  await expect(linCard).toBeVisible();
  await expect(page).toHaveURL(/comment=thread_lin/);
  expect(await entry()).toBe((start ?? 0) + 1);
  await linCard.getByRole("button", { name: "Close comment" }).click();
  await expect(linCard).toBeHidden();
  await expect(page).not.toHaveURL(/comment=/);
  expect(await entry()).toBe(start);

  // Forward opens it again, as its link would.
  await tool.click();
  await expect(tool).toHaveAttribute("aria-pressed", "false");
  await page.goForward();
  await expect(linCard).toBeVisible();
  await expect(tool).toHaveAttribute("aria-pressed", "true");
  await expect(width("Desktop")).toHaveAttribute("aria-pressed", "true");
  await linCard.getByRole("button", { name: "Close comment" }).click();
  await expect(linCard).toBeHidden();

  // A thread at another width: back closes it, forward brings back its
  // width and its pin.
  await openFromList(/Ada Lovelace/);
  await expect(adaCard).toBeVisible();
  await expect(width("Phone")).toHaveAttribute("aria-pressed", "true");
  await page.goBack();
  await expect(adaCard).toBeHidden();
  await expect(page).not.toHaveURL(/comment=/);
  await width("Desktop").click();
  await page.goForward();
  await expect(adaCard).toBeVisible();
  await expect(page).toHaveURL(/comment=thread_phone/);
  await expect(width("Phone")).toHaveAttribute("aria-pressed", "true");
  await expect(
    page.getByRole("button", { name: /^Comment by Ada Lovelace, Too tight/ }),
  ).toBeVisible();

  if (desktop) {
    // Moving to another thread adds an entry too; back returns to the first.
    await openFromList(/Lin Park/);
    await expect(linCard).toBeVisible();
    await expect(width("Desktop")).toHaveAttribute("aria-pressed", "true");
    await page.goBack();
    await expect(adaCard).toBeVisible();
    await expect(width("Phone")).toHaveAttribute("aria-pressed", "true");
    await page.goForward();
    await expect(linCard).toBeVisible();
    await expect(width("Desktop")).toHaveAttribute("aria-pressed", "true");
  }
});

test("viewers read comments and see who's here, and can't write", async ({
  page,
}) => {
  const { sent } = await stubEditor(page, {
    role: "viewer",
    threads: [thread("thread_lin", lin, "Swap the hero image?")],
    here: [{ ...lin, status: "editing", seenAt: ago(0) }],
  });
  await page.goto("/admin/pages/page_pricing/edit?comment=thread_lin");
  const card = page.getByRole("dialog", { name: "Comment by Lin Park" });
  await expect(card).toContainText("Swap the hero image?");
  await expect(card).toContainText(
    "Viewers can read comments. Only admins can reply.",
  );
  await expect(card.getByRole("combobox")).toHaveCount(0);
  await expect(card.getByRole("button", { name: "Resolve" })).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Lin Park, editing" }),
  ).toBeVisible();
  // No soft lock for someone who can't edit anyway.
  await expect(page.getByText(/is editing this page/)).toHaveCount(0);

  // A click on the page in comment mode drops no pin.
  await page.keyboard.press("Escape");
  await expect(card).toBeHidden();
  await heading(page).click();
  await expect(page.getByRole("dialog", { name: "New comment" })).toHaveCount(
    0,
  );
  // Nothing was sent: no read, no comment, no heartbeat.
  expect(sent).toEqual([]);
});
