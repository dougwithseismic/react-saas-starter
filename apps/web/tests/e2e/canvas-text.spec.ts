import {
  type Page as BrowserPage,
  expect,
  type Locator,
  test,
} from "@playwright/test";
import {
  type AdminAuthor,
  type PageContent,
  siteTemplate,
  starterPageContent,
  templateContent,
} from "@repo/contracts";
import { stubShell } from "./shell";

// Formatting where the words show (PRD 97 part B): a Text block's words on
// the canvas take bold from the menu over a selection, an Article is written
// in place, and a short field formats with the same keys. Against a stubbed
// API, on a desktop and a phone.
const now = "2026-12-02T10:00:00.000Z";

const runtimeErrors = new WeakMap<BrowserPage, string[]>();
test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  runtimeErrors.set(page, errors);
  page.on("pageerror", (error) => errors.push(error.message));
});
test.afterEach(async ({ page }) => {
  expect(runtimeErrors.get(page) ?? []).toEqual([]);
});

async function signedIn(page: BrowserPage) {
  // Anything not answered below is missing, rather than reaching a real API
  // that doesn't know this session.
  await page.route("**/api/**", (route) =>
    route.fulfill({
      status: 404,
      json: { error: { code: "NOT_FOUND", message: "Not stubbed" } },
    }),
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
          onboardedAt: "2026-01-01T00:00:00.000Z",
          role: "admin",
          createdAt: now,
          updatedAt: now,
        },
      },
    }),
  );
}

/** The page editor on `content`, with every save kept. */
async function openCanvas(page: BrowserPage, content: PageContent) {
  await signedIn(page);
  let draft = {
    id: "page_canvas",
    slug: "write-on-the-canvas",
    title: "Write on the canvas",
    description: "",
    status: "draft",
    hasUnpublishedChanges: true,
    publishedAt: null as string | null,
    updatedAt: now,
    updatedBy: "user_e2e",
    content,
  };
  await page.route("**/api/admin/pages", (route) => {
    const { description: _d, content: _c, ...summary } = draft;
    return route.fulfill({ json: { pages: [summary] } });
  });
  const saves: { content?: PageContent }[] = [];
  await page.route(`**/api/admin/pages/${draft.id}`, (route) => {
    if (route.request().method() === "PATCH") {
      const body = route.request().postDataJSON();
      saves.push(body);
      draft = { ...draft, ...body };
    }
    return route.fulfill({ json: draft });
  });
  await page.goto(`/admin/pages/${draft.id}/edit`);
  const frame = page.locator(".page-editor-frame");
  await expect(frame.locator("[data-block]").first()).toBeVisible();
  // The canvas's editors load in the background as the editor opens; a
  // double-click before they arrive edits in the panel or as plain text.
  await page.waitForLoadState("networkidle");
  // On a phone the canvas shows the phone's layout, at a size to write in.
  if (test.info().project.name === "mobile")
    await page.getByRole("button", { name: "Phone width" }).click();
  return { frame, saves, latest: () => draft.content };
}

/** A box's place and size inside the canvas, to the pixel. */
async function placeIn(frame: Locator, target: Locator) {
  const [box, outer] = await Promise.all([
    target.boundingBox(),
    frame.boundingBox(),
  ]);
  if (!box || !outer) throw new Error("Not on the canvas");
  return [box.x - outer.x, box.y - outer.y, box.width, box.height].map(
    Math.round,
  );
}

/** The middle of `word` in `target`, for a real double-click on it. */
async function wordAt(target: Locator, word: string) {
  const point = await target.evaluate((element, text) => {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const at = node.textContent?.indexOf(text) ?? -1;
      if (at < 0) continue;
      const range = document.createRange();
      range.setStart(node, at);
      range.setEnd(node, at + text.length);
      const rect = range.getBoundingClientRect();
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    }
    return null;
  }, word);
  if (!point) throw new Error(`No "${word}" to double-click`);
  return point;
}

test("a Text's words take bold from the menu over a selection, by keyboard", async ({
  page,
}) => {
  const { frame, saves, latest } = await openCanvas(
    page,
    starterPageContent("Write on the canvas"),
  );
  const intro = frame.locator("p", { hasText: "Say who this page is for" });
  await expect(intro).toBeVisible();
  const before = await placeIn(frame, intro);
  await intro.click();
  const word = await wordAt(intro, "Say");
  await page.mouse.dblclick(word.x, word.y);
  const editor = frame.locator("[data-inline-editor]");
  await expect(editor).toBeFocused();
  // Editable text to a screen reader, named for what it is.
  await expect(
    frame.getByRole("textbox", { name: "Text", exact: true }),
  ).toHaveAttribute("aria-multiline", "true");
  // Writing in place moves nothing.
  expect(await placeIn(frame, editor)).toEqual(before);

  // The menu over the double-clicked word: Alt+F10 goes to it, Escape back.
  const menu = page.getByRole("toolbar", {
    name: "Format the selection (Alt+F10)",
  });
  await expect(menu).toBeVisible();
  for (const control of await menu.getByRole("button").all())
    expect(await control.getAttribute("aria-label")).toBeTruthy();
  await page.keyboard.press("Alt+F10");
  await expect(menu.getByRole("button", { name: /^Bold/ })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(editor.locator("strong")).toHaveText("Say");
  await page.keyboard.press("Escape");
  await expect(editor).toBeFocused();
  // Escape lets go of the selection, then of the text.
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(frame.locator("[data-inline-editor]")).toHaveCount(0);
  await expect(intro.locator("strong")).toHaveText("Say");
  expect((await placeIn(frame, intro)).slice(0, 2)).toEqual(before.slice(0, 2));

  // Stored as inline Markdown, marked as such; plain text stays plain.
  await expect.poll(() => saves.length).toBeGreaterThan(0);
  expect(latest().intro?.props).toMatchObject({
    text: "**Say** who this page is for and what they can do here.",
    format: "markdown",
  });
  expect(latest().heading?.props.format).toBeUndefined();

  // A heading being edited is a one-line textbox named for its level.
  const heading = frame.locator("h1", { hasText: "Write on the canvas" });
  await heading.click();
  const title = await wordAt(heading, "canvas");
  await page.mouse.dblclick(title.x, title.y);
  await expect(
    frame.getByRole("textbox", { name: "Heading 1" }),
  ).toHaveAttribute("aria-multiline", "false");
  await expect(frame.getByRole("heading", { level: 1 })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(frame.getByRole("heading", { level: 1 })).toHaveCount(1);
});

test("an article is written in place, one undo step a pause", async ({
  page,
}) => {
  const guide = siteTemplate.find(
    (item) => item.slug === "guides/write-an-article",
  );
  if (!guide) throw new Error("No guide to write");
  const { frame, saves } = await openCanvas(page, templateContent(guide));
  const body = frame.locator(".answer-body").first();
  const first = body.locator("p").first();
  await first.scrollIntoViewIfNeeded();
  const before = await placeIn(frame, body);
  const opening = (await first.innerText()).split(" ").slice(0, 2).join(" ");
  await first.click();
  const word = await wordAt(first, opening.split(" ")[1] ?? opening);
  await page.mouse.dblclick(word.x, word.y);
  const article = frame.getByRole("textbox", { name: "Article" });
  await expect(article).toBeFocused();
  // Styled as published, so nothing moves.
  expect(await placeIn(frame, body)).toEqual(before);

  // The writing checks sit under it while it's open.
  await expect(
    page.getByRole("group", { name: "Writing checks" }),
  ).toContainText(/[\d,]+ words · \d+ min read/);

  const markdown = () =>
    String(
      Object.values(saves.at(-1)?.content ?? {}).find(
        (node) => node.type.resolvedName === "Article",
      )?.props.markdown ?? "",
    );
  await page.keyboard.press("End");
  await page.keyboard.type(" First pause.");
  await expect.poll(markdown).toContain("First pause.");
  await page.keyboard.type(" Second pause.");
  await expect.poll(markdown).toContain("Second pause.");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(article).not.toContainText("Second pause.");
  await expect(article).toContainText("First pause.");
  await expect.poll(markdown).not.toContain("Second pause.");
  expect(markdown()).toContain("First pause.");

  await page.keyboard.press("Escape");
  await expect(article).toHaveCount(0);
  await expect(body).toContainText("First pause.");
  expect(await placeIn(frame, body)).toEqual(before);
});

test("Backspace on an article's menu or its Done button leaves the block", async ({
  page,
}) => {
  const guide = siteTemplate.find(
    (item) => item.slug === "guides/write-an-article",
  );
  if (!guide) throw new Error("No guide to write");
  const { frame, saves, latest } = await openCanvas(
    page,
    templateContent(guide),
  );
  const articles = () =>
    Object.values(latest()).filter(
      (node) => node.type.resolvedName === "Article",
    ).length;
  const body = frame.locator(".answer-body").first();
  const first = body.locator("p").first();
  await first.scrollIntoViewIfNeeded();
  await first.click();
  const opening = (await first.innerText()).split(" ")[1] ?? "";
  const word = await wordAt(first, opening);
  await page.mouse.dblclick(word.x, word.y);
  const article = frame.getByRole("textbox", { name: "Article" });
  await expect(article).toBeFocused();

  // A word chosen: its menu, over the canvas's own tools.
  const chosen = await wordAt(article, opening);
  await page.mouse.dblclick(chosen.x, chosen.y);
  const menu = page.getByRole("toolbar", {
    name: "Format the selection (Alt+F10)",
  });
  await expect(menu).toBeVisible();
  expect(
    await menu.evaluate((element) =>
      Number(
        getComputedStyle(element.closest(".rich-text-bubble-canvas") ?? element)
          .zIndex,
      ),
    ),
  ).toBeGreaterThan(40);
  await page.keyboard.press("Alt+F10");
  await expect(menu.getByRole("button", { name: /^Bold/ })).toBeFocused();
  for (const key of ["Backspace", "Delete"]) await page.keyboard.press(key);
  await expect(article).toBeVisible();
  await expect(article).toContainText(opening);

  // The Done button, too.
  const done = frame.getByRole("button", { name: "Done", exact: true });
  await done.focus();
  for (const key of ["Backspace", "Delete"]) await page.keyboard.press(key);
  await expect(article).toBeVisible();
  await done.click();
  await expect(article).toHaveCount(0);
  await expect(body).toBeVisible();
  // Saved or not, the page still has its article.
  expect(articles()).toBe(1);
  for (const save of saves)
    expect(
      Object.values(save.content ?? {}).some(
        (node) => node.type.resolvedName === "Article",
      ),
    ).toBe(true);
});

test("a short field formats with ⌘B, and a click in it changes nothing", async ({
  page,
}) => {
  await signedIn(page);
  let ada: AdminAuthor = {
    id: "author_1",
    slug: "ada-lovelace",
    name: "Ada Lovelace",
    role: "Engineer",
    photoUrl: "",
    bio: "Writes about billing and invoices.",
    links: [],
    userId: null,
    answers: 0,
    updatedAt: now,
  };
  const saves: Record<string, unknown>[] = [];
  await page.route("**/api/admin/authors", (route) =>
    route.fulfill({ json: { authors: [ada] } }),
  );
  await page.route(`**/api/admin/authors/${ada.id}`, (route) => {
    if (route.request().method() === "PATCH") {
      const body = route.request().postDataJSON();
      saves.push(body);
      ada = { ...ada, ...body, updatedAt: now };
    }
    return route.fulfill({ json: ada });
  });
  await page.goto("/admin/answers?tab=authors");
  await page.getByRole("cell", { name: "Ada Lovelace" }).click();
  const bio = page.getByRole("textbox", { name: "Bio" });
  await expect(bio).toHaveText(ada.bio);

  // Clicks in the words put the cursor there and press nothing.
  const word = await wordAt(bio, "billing");
  await page.mouse.click(word.x, word.y);
  await page.mouse.click(word.x + 30, word.y);
  await expect(bio).toBeFocused();
  await expect(bio.locator("strong")).toHaveCount(0);

  // No menu over the selection, which would cover the field's own tools:
  // Alt+F10 goes to those, and Escape comes back to the text.
  await page.mouse.dblclick(word.x, word.y);
  await expect(
    page.getByRole("toolbar", { name: "Format the selection (Alt+F10)" }),
  ).toHaveCount(0);
  const tools = page.getByRole("toolbar", { name: "Formatting (Alt+F10)" });
  await expect(tools).toBeVisible();
  await expect(
    tools.getByRole("button", { name: /Strikethrough|Code/ }),
  ).toHaveCount(0);
  await page.keyboard.press("Alt+F10");
  await expect(tools.getByRole("button", { name: /^Bold/ })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(bio).toBeFocused();
  await page.keyboard.press("ControlOrMeta+b");
  await expect(bio.locator("strong")).toHaveText("billing");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => saves.length).toBe(1);
  expect(saves[0]).toMatchObject({
    bio: "Writes about **billing** and invoices.",
    bioFormat: "markdown",
  });
});
