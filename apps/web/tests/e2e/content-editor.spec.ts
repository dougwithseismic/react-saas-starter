import {
  type Page as BrowserPage,
  expect,
  type Locator,
  test,
} from "@playwright/test";
import {
  componentInstanceBlock,
  type PageContent,
  starterPageContent,
} from "@repo/contracts";
import { stubShell } from "./shell";

// A content editor (PRD 83, part B) in Admin and the page editor, against a
// stubbed API: they see Pages and Media, change the words and pictures on a
// page, and nothing about its layout, styles or code. The server refusing
// everything else is proven in apps/server (content-editor tests).
const now = "2026-12-07T10:00:00.000Z";

const runtimeErrors = new WeakMap<BrowserPage, string[]>();
test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  runtimeErrors.set(page, errors);
  page.on("pageerror", (error) => errors.push(error.message));
});
test.afterEach(async ({ page }) => {
  expect(runtimeErrors.get(page) ?? []).toEqual([]);
});

async function signedIn(page: BrowserPage, canPublish = false) {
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
          name: "Rosa",
          email: "editor@example.com",
          emailVerified: true,
          onboardedAt: "2026-01-01T00:00:00.000Z",
          role: "content-editor",
          canPublish,
          createdAt: now,
          updatedAt: now,
        },
      },
    }),
  );
}

/**
 * The pages list and one page, with every save kept; `refuseNext` has the
 * next save refused as the server refuses a content editor's.
 */
async function stubPage(page: BrowserPage, content: PageContent) {
  let draft = {
    id: "page_about",
    slug: "about",
    title: "About us",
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
  let refusal: string | null = null;
  await page.route(`**/api/admin/pages/${draft.id}`, (route) => {
    if (route.request().method() === "PATCH") {
      if (refusal) {
        const message = refusal;
        refusal = null;
        return route.fulfill({
          status: 403,
          json: { error: { code: "CONTENT_EDITOR", message } },
        });
      }
      const body = route.request().postDataJSON();
      saves.push(body);
      draft = { ...draft, ...body };
    }
    return route.fulfill({ json: draft });
  });
  return {
    id: draft.id,
    saves,
    latest: () => draft.content,
    refuseNext: (message: string) => {
      refusal = message;
    },
  };
}

/** The page editor, its canvas drawn and its editors loaded. */
async function openEditor(page: BrowserPage, id: string) {
  await page.goto(`/admin/pages/${id}/edit`);
  const frame = page.locator(".page-editor-frame");
  await expect(frame.locator("[data-block]").first()).toBeVisible();
  // The canvas's editors load in the background as the editor opens; a
  // double-click before they arrive edits as plain text.
  await page.waitForLoadState("networkidle");
  if (test.info().project.name === "mobile")
    await page.getByRole("button", { name: "Phone width" }).click();
  return frame;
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

/**
 * Writes `text` over a plain text layer on the canvas: a double-click on
 * `word` types in it, and Escape keeps what was typed.
 */
async function write(
  page: BrowserPage,
  target: Locator,
  word: string,
  text: string,
) {
  await target.click();
  const point = await wordAt(target, word);
  await page.mouse.dblclick(point.x, point.y);
  const typing = page.locator(".page-editor-frame [data-editing]");
  await expect(typing).toBeFocused();
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.type(text);
  await page.keyboard.press("Escape");
  await expect(typing).toHaveCount(0);
}

/** Content without one node's text, to compare everything else. */
function without(content: PageContent, id: string) {
  const copy = structuredClone(content) as Record<
    string,
    { props: Record<string, unknown> }
  >;
  delete copy[id]?.props.text;
  return copy;
}

test("a content editor's Admin is Pages and Media, and says what the role allows", async ({
  page,
}) => {
  await signedIn(page);
  await stubPage(page, starterPageContent("About us"));
  await page.route(
    (url) => url.pathname === "/api/admin/media",
    (route) =>
      route.fulfill({
        json: {
          assets: [],
          storage: { ready: true, kind: "disk", problem: null },
          total: 0,
          page: 1,
          pageSize: 60,
          folders: [],
          counts: {
            all: 0,
            image: 0,
            video: 0,
            document: 0,
            captions: 0,
            font: 0,
            audio: 0,
            other: 0,
            missingAlt: 0,
            binned: 0,
          },
          limits: {
            image: 20 * 1024 * 1024,
            video: 100 * 1024 * 1024,
            document: 25 * 1024 * 1024,
          },
        },
      }),
  );

  // Admin opens on Pages, saying who they are and what they can do.
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/admin\/pages$/);
  await expect(page.getByText("Content editor", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("status").filter({ hasText: "You're a content editor" }),
  ).toHaveText(
    "You're a content editor: change the words and pictures on pages. Your changes save as drafts for an admin to publish.",
  );

  // Pages lists the page to open, without making or arranging pages.
  const row = page.locator('[data-page-row="about"]');
  await expect(row).toBeVisible();
  await expect(page.getByRole("button", { name: "New page" })).toHaveCount(0);
  await expect(
    page.getByRole("checkbox", { name: "Select About us" }),
  ).toHaveCount(0);

  // The section menu holds their two sections and nothing else.
  await page.getByRole("button", { name: "Pages", exact: true }).click();
  const menu = page.getByRole("menu");
  await expect(menu.getByRole("menuitem", { name: /^Pages/ })).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: /^Media/ })).toBeVisible();
  for (const other of ["Overview", "Users", "Settings", "Design", "Store"])
    await expect(
      menu.getByRole("menuitem", { name: new RegExp(`^${other}`) }),
    ).toHaveCount(0);
  await menu.getByRole("menuitem", { name: /^Media/ }).click();
  await expect(page).toHaveURL(/\/admin\/media/);
  // Media takes uploads, and leaves binning and bulk changes to an admin.
  await expect(page.getByText("No files yet")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Bin/ })).toHaveCount(0);

  // A section outside the role says so, with the way back.
  await page.goto("/admin/users");
  await expect(
    page.getByRole("heading", { name: "Not part of your role" }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Go to Pages" }).click();
  await expect(row).toBeVisible();

  // A page's row opens the editor.
  await row.click();
  await expect(page).toHaveURL(/\/admin\/pages\/page_about\/edit$/);
  await expect(
    page.locator(".page-editor-frame [data-block]").first(),
  ).toBeVisible();
});

test("in the pages grid a content editor's card says it opens the page, and opens the editor", async ({
  page,
}) => {
  await signedIn(page);
  await stubPage(page, starterPageContent("About us"));
  await page.goto("/admin/pages");
  await page.getByRole("radio", { name: "Grid" }).click();
  await expect(page).toHaveURL(/layout=grid/);

  // The card's button is named for what its click does: it opens the page,
  // there being nothing to select.
  const card = page.locator("[data-grid-card]");
  await expect(card).toHaveCount(1);
  const open = card.getByRole("button", { name: "Open About us", exact: true });
  await expect(open).toBeVisible();
  // Not a toggle: nothing is selected where a click opens the page.
  await expect(open).not.toHaveAttribute("aria-pressed");
  await expect(
    page.getByRole("button", { name: "Select About us" }),
  ).toHaveCount(0);

  await open.dblclick();
  await expect(page).toHaveURL(/\/admin\/pages\/page_about\/edit$/);
  await expect(
    page.locator(".page-editor-frame [data-block]").first(),
  ).toBeVisible();
});

test("a content editor's search bar finds Pages, Media and their pages, nothing else", async ({
  page,
}, testInfo) => {
  await signedIn(page);
  await stubPage(page, starterPageContent("About us"));
  const asked: string[] = [];
  // The server finds a content editor pages only (apps/server's tests).
  await page.route("**/api/admin/search?*", (route) => {
    const q = new URL(route.request().url()).searchParams.get("q") ?? "";
    asked.push(q);
    return route.fulfill({
      json: {
        q,
        groups: q.includes("about")
          ? [
              {
                kind: "pages",
                hits: [
                  {
                    id: "page_about",
                    kind: "pages",
                    title: "About us",
                    detail: "Draft · /about",
                    href: "/admin/pages/page_about/edit",
                  },
                ],
                more: false,
                seeAll: `/admin/pages?q=${q}`,
              },
            ]
          : [],
      },
    });
  });
  await page.goto("/admin/pages");
  await expect(page.locator('[data-page-row="about"]')).toBeVisible();

  const phone = testInfo.project.name === "mobile";
  if (phone)
    await page.getByRole("button", { name: "Search", exact: true }).click();
  else await page.keyboard.press("ControlOrMeta+K");
  const bar = page.getByRole("dialog", { name: "Search" });
  await expect(bar).toBeVisible();
  const box = bar.getByRole("combobox");
  await expect(box).toHaveAttribute("placeholder", "Search pages…");

  // Empty, it offers their two screens and none of an admin's.
  const goTo = bar.getByRole("group", { name: "Go to" });
  await expect(goTo.getByRole("option")).toHaveCount(2);
  await expect(goTo.getByRole("option")).toContainText(["Pages", "Media"]);

  // An admin's screen isn't found, nor is making a page.
  await box.fill("users");
  await expect(bar.getByRole("option", { name: /^Users/ })).toHaveCount(0);
  await box.fill("new page");
  await expect(bar.getByRole("option", { name: "New page" })).toHaveCount(0);

  // A page is found by name, and opens in the editor.
  await box.fill("about");
  const found = bar
    .getByRole("group", { name: "Pages", exact: true })
    .getByRole("option");
  await expect(found).toContainText("About us");
  await found.click();
  await expect(page).toHaveURL(/\/admin\/pages\/page_about\/edit$/);
  await expect(
    page.locator(".page-editor-frame [data-block]").first(),
  ).toBeVisible();
  expect(asked).toContain("about");
});

test("in the editor a content editor changes the words, and the layout stays put", async ({
  page,
}) => {
  await signedIn(page);
  const original = starterPageContent("About us");
  const { id, saves, latest } = await stubPage(page, original);
  const frame = await openEditor(page, id);

  // What the role allows, said under the top bar; no Publish without the
  // owner's switch.
  await expect(
    page.getByRole("status").filter({ hasText: "You're a content editor" }),
  ).toContainText("Your changes save as a draft for an admin to publish.");
  await expect(page.getByText("Saved as a draft")).toBeVisible();
  await expect(page.getByRole("button", { name: "Publish" })).toHaveCount(0);

  // Writing on the canvas changes that text and nothing else. Plain text
  // stays plain: no formatting menu, which would change its format.
  const intro = frame.locator("p", { hasText: "Say who this page is for" });
  await write(page, intro, "Say", "We count what matters.");
  await expect(frame.locator("[data-inline-editor]")).toHaveCount(0);
  await expect
    .poll(() => latest().intro?.props.text)
    .toBe("We count what matters.");
  expect(without(latest(), "intro")).toEqual(without(original, "intro"));

  // Delete and duplicate do nothing to the selected layer.
  const heading = frame.locator("h1", { hasText: "About us" });
  await heading.click();
  await page.keyboard.press("Delete");
  await page.keyboard.press("ControlOrMeta+D");
  await expect(frame.locator("h1")).toHaveCount(1);
  const sent = saves.length;
  await page.waitForTimeout(1500);
  expect(saves.length).toBe(sent);
  expect(Object.keys(latest()).sort()).toEqual(Object.keys(original).sort());
});

test("a change that isn't a content editor's is left out with the reason, at every width, and the rest still save", async ({
  page,
}) => {
  // The narrowest phone too: the reason is under the top bar, not in it.
  if (test.info().project.name === "mobile")
    await page.setViewportSize({ width: 375, height: 812 });
  await signedIn(page);
  const original = starterPageContent("About us");
  const { id, latest, refuseNext } = await stubPage(page, original);
  const frame = await openEditor(page, id);
  const reason = page.getByRole("alert").filter({ hasText: "won't be saved" });

  // An address typed into their words is where a link goes: left out.
  const intro = frame.locator("p", { hasText: "Say who this page is for" });
  await write(page, intro, "Say", "Read more at https://elsewhere.test");
  await expect(reason).toContainText(
    "Content editors can change words and pictures only, so you can't change where a link goes",
  );
  await expect(reason).toContainText(
    "That change won't be saved; your others are.",
  );
  await expect(page.getByText("Not saved", { exact: true })).toBeVisible();
  await expect(page.getByText("Saved as a draft")).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath("left-out.png") });

  // Their other words still save; the address doesn't.
  const heading = frame.locator("h1", { hasText: "About us" });
  await write(page, heading, "About", "About the team");
  await expect.poll(() => latest().heading?.props.text).toBe("About the team");
  expect(latest().intro?.props.text).toBe(original.intro?.props.text);
  await expect(reason).toBeVisible();

  // Taking the address out saves the words, and the reason goes.
  await write(
    page,
    frame.locator("p", { hasText: "Read more at" }),
    "Read",
    "We count what matters.",
  );
  await expect
    .poll(() => latest().intro?.props.text)
    .toBe("We count what matters.");
  await expect(reason).toHaveCount(0);
  await expect(page.getByText("Saved as a draft")).toBeVisible();

  // A save the server refuses (a picture no longer in the library, say)
  // says why and offers the draft as saved.
  refuseNext(
    "Content editors can change words and pictures only, so you can't use a picture from outside the media library.",
  );
  await write(
    page,
    frame.locator("h1", { hasText: "About the team" }),
    "team",
    "About the people",
  );
  const refused = page.getByRole("alert").filter({ hasText: "Undo" });
  await expect(refused).toHaveText(
    "Content editors can change words and pictures only, so you can't use a picture from outside the media library. Undo your last change to keep saving.",
  );
  await page.screenshot({ path: test.info().outputPath("refused.png") });
  await page.getByRole("button", { name: "Reload" }).click();
  await expect(refused).toHaveCount(0);
  await expect(frame.locator("h1")).toHaveText("About the team");
  expect(latest().heading?.props.text).toBe("About the team");
});

test("the editor's panels give a content editor words and pictures, without Insert, Styles or layer moves", async ({
  page,
}) => {
  test.skip(
    test.info().project.name !== "desktop",
    "The panels show on wide screens; a phone writes on the canvas",
  );
  await signedIn(page, true);
  const original = starterPageContent("About us");
  const { id, latest } = await stubPage(page, original);
  const frame = await openEditor(page, id);

  // Pages and Layers only: nothing to insert, and no styles.
  const panels = page.getByRole("complementary", { name: "Pages and layers" });
  await expect(panels.getByRole("tab", { name: "Layers" })).toBeVisible();
  await expect(panels.getByRole("tab", { name: "Insert" })).toHaveCount(0);
  await expect(panels.getByRole("tab", { name: "Styles" })).toHaveCount(0);
  // With the owner's switch on, Publish is theirs; History and Compare
  // stay an admin's.
  await expect(page.getByRole("button", { name: "Publish" })).toBeVisible();
  await expect(page.getByText("Saved as a draft")).toHaveCount(0);
  await expect(
    page.getByRole("status").filter({ hasText: "You're a content editor" }),
  ).toContainText("You can publish.");

  // The Content panel asks for a selection, then shows its words.
  const content = page.getByRole("complementary", { name: "Content" });
  await expect(content).toContainText("Select some text or a picture");
  await frame.locator("h1", { hasText: "About us" }).click();
  const text = content.getByLabel("Text", { exact: true });
  await text.fill("About the team");
  await text.blur();
  await expect(frame.locator("h1")).toHaveText("About the team");
  await expect.poll(() => latest().heading?.props.text).toBe("About the team");
  expect(without(latest(), "heading")).toEqual(without(original, "heading"));
  // No layout, size or style fields for it.
  for (const label of ["Gap", "Width", "Padding", "Font"])
    await expect(content.getByLabel(label, { exact: true })).toHaveCount(0);

  // A section has no words of its own.
  await panels.getByRole("tab", { name: "Layers" }).click();
  const layers = page.getByRole("navigation", { name: "Layers" });
  await layers.getByRole("button", { name: /^Section/ }).click();
  await expect(content).toContainText(
    "This layer has no words or pictures of its own",
  );

  // Layers selects; it doesn't drag.
  await expect(
    layers.locator('[draggable="true"]'),
    "no layer can be dragged",
  ).toHaveCount(0);
});

/** A layer of page content, for a page or a component's tree. */
const layer = (
  resolvedName: string,
  props: Record<string, unknown>,
  parent: string | null,
  nodes: string[] = [],
) => ({
  type: { resolvedName },
  isCanvas: nodes.length > 0,
  props,
  displayName: resolvedName,
  custom: {},
  hidden: false,
  nodes,
  linkedNodes: {},
  parent,
});

test("a shared component stays an admin's, and the editor says so", async ({
  page,
}) => {
  await signedIn(page);
  // The starter page with a component's instance under its heading.
  const starter = starterPageContent("About us");
  const at = starter.heading?.parent;
  const section = at ? starter[at] : undefined;
  if (!at || !section) throw new Error("The starter page has a heading");
  const instance = layer(
    componentInstanceBlock,
    { component: "component_stat", values: {}, overrides: [] },
    at,
  );
  const original = {
    ...starter,
    [at]: { ...section, nodes: [...section.nodes, "stat"] },
    stat: instance,
  } as PageContent;
  const tree = {
    ROOT: layer("Page", {}, null, ["main"]),
    main: layer("Stack", {}, "ROOT", ["figure"]),
    figure: layer("Text", { text: "48 teams", tag: "p" }, "main"),
  } as PageContent;
  await page.route("**/api/admin/components", (route) =>
    route.fulfill({
      json: {
        components: [
          {
            id: "component_stat",
            name: "Stat card",
            tree,
            props: [],
            variants: [],
            updatedAt: now,
            updatedBy: "user_e2e",
            publishedAt: now,
            hasUnpublishedChanges: false,
            usage: [],
            elsewhere: {
              liveTests: 0,
              draftTests: 0,
              audiences: 0,
              templates: 0,
            },
            inside: [],
          },
        ],
      },
    }),
  );
  const { id, latest } = await stubPage(page, original);
  const frame = await openEditor(page, id);
  const note =
    "This is a shared component, the same wherever it's used, so only an admin can change it.";

  // Selecting the instance says why it's locked, under the top bar where a
  // phone sees it too, and in the Content panel on a wide screen.
  const stat = frame.getByText("48 teams", { exact: true });
  await stat.click();
  await expect(page.getByRole("status").filter({ hasText: note })).toHaveText(
    note,
  );
  if (test.info().project.name === "desktop")
    await expect(
      page.getByRole("complementary", { name: "Content" }),
    ).toContainText(note);

  // A double-click doesn't open the component or write in it.
  await stat.dblclick();
  await expect(frame.locator("[data-inline-editor]")).toHaveCount(0);
  expect(new URL(page.url()).searchParams.get("component")).toBeNull();

  // Another layer brings the role's note back; the instance is as it was.
  await frame.locator("h1", { hasText: "About us" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "You're a content editor" }),
  ).toBeVisible();
  expect(latest().stat).toEqual(instance);
});
