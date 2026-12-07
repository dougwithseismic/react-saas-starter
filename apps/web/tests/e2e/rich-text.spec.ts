import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  type Page as BrowserPage,
  expect,
  type Locator,
  test,
} from "@playwright/test";
import {
  type MediaAsset,
  siteTemplate,
  templateAnswers,
  templateContent,
} from "@repo/contracts";
import { expectControlsApart } from "./layout";
import { stubShell } from "./shell";

// The rich text editor (PRD 97): the answer editor's body, written as it will
// look and stored as Markdown, against a stubbed API. The Article field's
// own run is in article.spec.ts.
const now = "2026-12-01T10:00:00.000Z";
const fixture = (name: string) =>
  readFileSync(
    fileURLToPath(new URL(`../fixtures/paste/${name}`, import.meta.url)),
    "utf8",
  );

const runtimeErrors = new WeakMap<BrowserPage, string[]>();
test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  runtimeErrors.set(page, errors);
  page.on("pageerror", (error) => errors.push(error.message));
});
test.afterEach(async ({ page }) => {
  expect(runtimeErrors.get(page) ?? []).toEqual([]);
});

const photo: MediaAsset = {
  id: "asset_lounge",
  kind: "image",
  visibility: "public",
  filename: "lounge.jpg",
  mime: "image/jpeg",
  bytes: 245_000,
  width: 2400,
  height: 1600,
  alt: "A lounge with two sofas",
  focus: null,
  folder: "",
  renditions: [320, 640].map((width) => ({
    width,
    height: Math.round((width * 2) / 3),
    bytes: width * 20,
  })),
  placeholder:
    "data:image/webp;base64,UklGRhYAAABXRUJQVlA4IAoAAAAwAQCdASoBAAEAAUAmJaQAA3AA/v89WAAAAA==",
  color: "#6a7b8c",
  url: "/media/asset_lounge/original.jpg",
  src: "/media/asset_lounge/640.webp?v=1",
  thumb: "/media/asset_lounge/320.webp?v=1",
  revision: "1",
  uploadedBy: { id: "user_e2e", name: "Grace" },
  usedOn: [],
  video: null,
  createdAt: now,
  updatedAt: now,
};

// A library video (PRD 97 part B), with no poster of its own.
const tour: MediaAsset = {
  ...photo,
  id: "asset_tour",
  kind: "video",
  filename: "tour.mp4",
  mime: "video/mp4",
  bytes: 4_200_000,
  width: null,
  height: null,
  alt: "A tour of the editor",
  placeholder: null,
  color: null,
  renditions: [],
  url: "/media/asset_tour/original.mp4",
  src: "/media/asset_tour/original.mp4",
  thumb: "/media/asset_tour/original.mp4",
  video: { poster: null, captions: null, alternate: null },
};

/** The library's videos, for the picker and the player's manifest. */
async function stubVideos(page: BrowserPage) {
  await page.route(
    (url) =>
      url.pathname === "/api/admin/media" &&
      url.searchParams.get("kind") === "video",
    (route) =>
      route.fulfill({
        json: {
          assets: [tour],
          storage: { ready: true, kind: "disk", problem: null },
          total: 1,
          page: 1,
          pageSize: 60,
          folders: [],
          counts: {
            all: 1,
            image: 0,
            video: 1,
            document: 0,
            captions: 0,
            font: 0,
            audio: 0,
            other: 0,
            missingAlt: 0,
          },
          limits: { image: 20 << 20, video: 100 << 20, document: 25 << 20 },
        },
      }),
  );
  await page.route(
    (url) => url.pathname === "/api/admin/media/manifest",
    (route) =>
      route.fulfill({
        json: {
          [tour.id]: {
            width: null,
            height: null,
            alt: tour.alt,
            focus: null,
            placeholder: null,
            color: null,
            src: tour.url,
            srcset: "",
            video: {
              sources: [{ src: tour.url, type: "video/mp4" }],
              poster: null,
              captions: null,
              uploadedAt: now,
            },
          },
        },
      }),
  );
}

type Answer = {
  id: string;
  slug: string;
  question: string;
  shortAnswer: string;
  body: string;
  status: "draft" | "published";
  authorId: string | null;
  topicIds: string[];
  nextStep: null;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

/** The answer editor on `body`, with every save kept. */
async function openAnswer(
  page: BrowserPage,
  body: string,
  status: Answer["status"] = "draft",
) {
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
  const state = {
    answer: {
      id: "answer_1",
      slug: "how-do-refunds-work",
      question: "How do refunds work?",
      shortAnswer: "Ask within 30 days and the whole payment comes back.",
      body,
      status,
      authorId: null,
      topicIds: [],
      nextStep: null,
      publishedAt: status === "published" ? now : null,
      createdAt: now,
      updatedAt: now,
    } as Answer,
    saves: [] as Record<string, unknown>[],
  };
  await page.route("**/api/admin/authors", (route) =>
    route.fulfill({ json: { authors: [] } }),
  );
  await page.route("**/api/admin/topics", (route) =>
    route.fulfill({ json: { topics: [] } }),
  );
  await page.route(`**/api/admin/answers/${state.answer.id}`, (route) => {
    if (route.request().method() === "PATCH") {
      const patch = route.request().postDataJSON();
      state.saves.push(patch);
      state.answer = { ...state.answer, ...patch, updatedAt: now };
    }
    return route.fulfill({ json: state.answer });
  });
  // Where links can go: the site's pages, then its search.
  await page.route("**/api/admin/pages", (route) =>
    route.fulfill({
      json: {
        pages: [
          ["page_pricing", "pricing", "Pricing", "published"],
          ["page_launch", "launch", "Launch week", "draft"],
        ].map(([id, slug, title, pageStatus]) => ({
          id,
          slug,
          title,
          status: pageStatus,
          hasUnpublishedChanges: false,
          publishedAt: pageStatus === "published" ? now : null,
          updatedAt: now,
          updatedBy: null,
        })),
      },
    }),
  );
  await page.route("**/api/site/search?*", (route) => {
    const q = new URL(route.request().url()).searchParams.get("q") ?? "";
    return route.fulfill({
      json: {
        query: q,
        results: /pric/i.test(q)
          ? [
              {
                path: "/answers/how-is-pricing-set",
                kind: "answers",
                title: [
                  { text: "How is " },
                  { text: "pric", match: true },
                  { text: "ing set?" },
                ],
                snippet: [],
              },
            ]
          : /refund/i.test(q)
            ? [
                // The answer being edited, in English and in French.
                ["/answers/how-do-refunds-work", "How do refunds work?"],
                ["/fr/answers/how-do-refunds-work", "Comment rembourser ?"],
                ["/topics/refunds", "Refunds"],
              ].map(([path, title]) => ({
                path,
                kind: "answers",
                title: [{ text: title }],
                snippet: [],
              }))
            : [],
      },
    });
  });
  await page.route("**/api/admin/media?*", (route) =>
    route.fulfill({
      json: {
        assets: [photo],
        storage: { ready: true, kind: "disk", problem: null },
        total: 1,
        page: 1,
        pageSize: 60,
        folders: [],
        counts: {
          all: 1,
          image: 1,
          video: 0,
          document: 0,
          captions: 0,
          font: 0,
          audio: 0,
          other: 0,
          missingAlt: 0,
        },
        limits: { image: 20 << 20, video: 100 << 20, document: 25 << 20 },
      },
    }),
  );
  await page.goto(`/admin/answers/${state.answer.id}/edit`);
  const field = page.getByRole("textbox", { name: "The full answer" });
  await expect(page.getByLabel("Question")).toHaveValue("How do refunds work?");
  return { state, field };
}

/** The answer's body as last saved. */
const savedBody = (state: { answer: Answer }) => () => state.answer.body;

const toolbar = (page: BrowserPage) =>
  page.getByRole("toolbar", { name: "Formatting" });

/** A toolbar tool, from the bar or, in a narrow field, from its More menu. */
async function useTool(page: BrowserPage, name: string) {
  const button = toolbar(page).getByRole("button", { name, exact: true });
  if (await button.isVisible()) return button.click();
  await toolbar(page).getByRole("button", { name: "More formatting" }).click();
  await page.getByRole("menuitem", { name: new RegExp(`^${name}`) }).click();
}

/** The key to the end of a text box: macOS has no Ctrl+End. */
const textEnd =
  process.platform === "darwin" ? "Meta+ArrowDown" : "Control+End";

/** Puts the cursor at the end of the field's text. */
async function toEnd(page: BrowserPage, field: Locator) {
  await field.click();
  await page.keyboard.press(textEnd);
}

test("opening an answer shows it formatted and saving it untouched changes nothing", async ({
  page,
}) => {
  const original = templateAnswers.answers.find((each) =>
    /\n\|/.test(each.body),
  )?.body;
  if (!original) throw new Error("A template answer has a table");
  const { state, field } = await openAnswer(page, original, "published");
  await expect(field.getByRole("heading", { level: 2 }).first()).toBeVisible();
  await expect(field.getByRole("table")).toBeVisible();
  // In and out of the field, and ⌘S: nothing to save, nothing changed.
  await field.click();
  await page.keyboard.press("ControlOrMeta+s");
  await page.getByLabel("Question").click();
  await page.waitForTimeout(600);
  expect(state.saves).toEqual([]);
  await expect(page.getByText("not live until you update")).toHaveCount(0);
});

test("typing ## gives a subheading, stored as Markdown and listed in the outline", async ({
  page,
}) => {
  const { state, field } = await openAnswer(page, "");
  await field.click();
  await page.keyboard.type("## Pricing");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Plans start at ");
  await page.keyboard.press("ControlOrMeta+b");
  await page.keyboard.type("£20");
  await page.keyboard.press("ControlOrMeta+b");
  await page.keyboard.type(" a month.");
  await expect(
    field.getByRole("heading", { level: 2, name: "Pricing" }),
  ).toBeVisible();
  await expect(page.getByText("1 section: Pricing")).toBeVisible();
  await expect
    .poll(savedBody(state))
    .toBe("## Pricing\n\nPlans start at **£20** a month.");
});

test("the slash menu adds a block, and the toolbar names every control", async ({
  page,
}) => {
  const { state, field } = await openAnswer(page, "Intro.");
  await toEnd(page, field);
  await page.keyboard.press("Enter");
  await page.keyboard.type("/num");
  const menu = page.getByRole("listbox", { name: "Add a block" });
  await expect(menu.getByRole("option")).toHaveText([/Numbered list/]);
  await page.keyboard.press("Enter");
  await expect(menu).toHaveCount(0);
  await page.keyboard.type("First");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Second");
  await expect.poll(savedBody(state)).toBe("Intro.\n\n1. First\n2. Second");

  for (const control of await toolbar(page).locator("button").all())
    expect(
      (await control.getAttribute("aria-label")) ??
        (await control.textContent())?.trim(),
    ).toBeTruthy();
});

test("⌘K links the selection to a page found by name, and refuses javascript:", async ({
  page,
}) => {
  const { state, field } = await openAnswer(page, "See our plans first.");
  await toEnd(page, field);
  // Select "plans first." back to "plans".
  await page.keyboard.press("ArrowLeft");
  for (let step = 0; step < 6; step += 1)
    await page.keyboard.press("ArrowLeft");
  for (let step = 0; step < 5; step += 1)
    await page.keyboard.press("Shift+ArrowLeft");
  await page.keyboard.press("ControlOrMeta+k");
  const input = page.getByTestId("rich-text-link-input");
  await expect(input).toBeFocused();
  await input.fill("javascript:alert(1)");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("alert")).toContainText("javascript:");
  await input.fill("pric");
  const places = page.getByRole("listbox", { name: "Places to link to" });
  await expect(places.getByRole("option").first()).toContainText("Pricing");
  // The site's search adds what the pages don't have.
  await expect(places).toContainText("How is pricing set?");
  await page.keyboard.press("Enter");
  await expect(field.getByRole("link", { name: "plans" })).toBeVisible();
  await expect.poll(savedBody(state)).toBe("See our [plans](/pricing) first.");
  expect(JSON.stringify(state.saves)).not.toContain("javascript");

  // Out of the text the same keys open the admin's search (PRD 139), which
  // the full-screen editors have too.
  const search = page.getByRole("dialog", { name: "Search" });
  await expect(search).toHaveCount(0);
  await page.evaluate(() =>
    (document.activeElement as HTMLElement | null)?.blur(),
  );
  await page.keyboard.press("ControlOrMeta+k");
  await expect(search).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(search).toBeHidden();
});

test("the link box lists the best match first, names topics and never offers the answer itself", async ({
  page,
}) => {
  const { field } = await openAnswer(
    page,
    "## Pricing\n\nSee our plans first.",
  );
  await field.getByText("plans").dblclick();
  await page.keyboard.press("ControlOrMeta+k");
  const input = page.getByTestId("rich-text-link-input");
  const places = page.getByRole("listbox", { name: "Places to link to" });
  await input.fill("pric");
  // The page and the heading match as well; the page comes first.
  await expect(places.getByRole("option")).toHaveText([
    /^Pricing\/pricingPage/,
    /^PricingOn this page · #pricingHeading/,
    /^How is pricing set\?.*Answer/,
  ]);
  await input.fill("refund");
  await expect(places.getByRole("option")).toHaveText([
    /^Refunds\/topics\/refundsTopic/,
  ]);
  await page.keyboard.press("Escape");
});

test("the link box finds glossary terms by other names, and searches a dotted word as well as offering it", async ({
  page,
}) => {
  const { state, field } = await openAnswer(page, "Our MRR grew.");
  await page.route("**/api/glossary-links", (route) =>
    route.fulfill({
      json: {
        terms: [
          [
            "term_mrr",
            "monthly-recurring-revenue",
            "Monthly recurring revenue",
            ["MRR"],
          ],
          ["term_node", "node-js", "Node.js", []],
        ].map(([id, slug, name, aliases]) => ({
          id,
          slug,
          name,
          aliases,
          shortDefinition: "A definition.",
          autoLink: true,
        })),
      },
    }),
  );
  await toEnd(page, field);
  // Select "MRR", before " grew.".
  for (let step = 0; step < 6; step += 1)
    await page.keyboard.press("ArrowLeft");
  for (let step = 0; step < 3; step += 1)
    await page.keyboard.press("Shift+ArrowLeft");
  await page.keyboard.press("ControlOrMeta+k");
  const input = page.getByTestId("rich-text-link-input");
  const places = page.getByRole("listbox", { name: "Places to link to" });
  // A word with a dot is searched, and offered as an address after.
  await input.fill("Node.js");
  await expect(places.getByRole("option")).toHaveText([
    /^Node\.js\/glossary\/node-jsTerm/,
    /Link$/,
  ]);
  await input.fill("mrr");
  await expect(places.getByRole("option").first()).toContainText(
    "Monthly recurring revenue",
  );
  await expect(places.getByRole("option").first()).toContainText("Term");
  await page.keyboard.press("Enter");
  await expect
    .poll(savedBody(state))
    .toBe("Our [MRR](/glossary/monthly-recurring-revenue) grew.");
});

test("clicking a link shows where it goes, but not a click just before it", async ({
  page,
}) => {
  const { field } = await openAnswer(page, "See our [plans](/pricing) first.");
  const link = field.getByRole("link", { name: "plans" });
  // The left edge of its first letter puts the cursor before the link.
  await link.click({ position: { x: 1, y: 4 } });
  await page.waitForTimeout(100);
  await expect(page.getByTestId("rich-text-link-input")).toHaveCount(0);
  await expect(page.getByTestId("rich-text-link-href")).toHaveCount(0);
  await link.click();
  await expect(page.getByTestId("rich-text-link-href")).toContainText(
    "/pricing",
  );
});

test("aligning a table column aligns all of it", async ({ page, isMobile }) => {
  test.skip(isMobile, "The table menu is a submenu of More on a phone");
  const { state, field } = await openAnswer(
    page,
    "| Plan | Price |\n| --- | --- |\n| Pro | 20 |",
  );
  await field.getByRole("cell", { name: "20" }).click();
  await toolbar(page).getByRole("button", { name: "Table options" }).click();
  await page.getByRole("menuitem", { name: "Align column right" }).click();
  await expect
    .poll(savedBody(state))
    .toBe("| Plan | Price |\n| --- | ---: |\n| Pro | 20 |");
});

test("in Markdown the switch back is a Tab stop", async ({ page }) => {
  const { field } = await openAnswer(page, "Hello.");
  const markdown = toolbar(page).getByRole("button", { name: "Markdown" });
  await markdown.click();
  await page.getByTestId("rich-text-source").focus();
  await page.keyboard.press("Shift+Tab");
  await expect(markdown).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(field).toBeVisible();
});

test("an image from the library stores its address and alt text", async ({
  page,
}) => {
  const { state, field } = await openAnswer(page, "Before.");
  await toEnd(page, field);
  await page.keyboard.press("Enter");
  await useTool(page, "Image");
  const dialog = page.getByRole("dialog", { name: "Choose an image" });
  await dialog.getByRole("button", { name: /^lounge\.jpg/ }).click();
  await dialog.getByRole("button", { name: "Use image" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(field.getByRole("img", { name: photo.alt })).toBeVisible();
  await expect
    .poll(savedBody(state))
    .toBe(`Before.\n\n![${photo.alt}](${photo.url})`);
});

test("an image's menu shows its own alt text, and typing adds to it", async ({
  page,
}) => {
  const { state, field } = await openAnswer(
    page,
    `Intro.\n\n![Grey sofa](${photo.url})`,
  );
  await field.getByRole("img", { name: "Grey sofa" }).click();
  const alt = page
    .getByRole("toolbar", { name: "Image" })
    .getByRole("textbox", { name: "Alt text" });
  await expect(alt).toHaveValue("Grey sofa");
  await alt.press(textEnd);
  await alt.pressSequentially(" by a window");
  await expect(alt).toHaveValue("Grey sofa by a window");
  await expect
    .poll(savedBody(state))
    .toBe(`Intro.\n\n![Grey sofa by a window](${photo.url})`);
});

test("an uploaded image is one undo step, and Markdown waits for it", async ({
  page,
}) => {
  const { state, field } = await openAnswer(page, "Before.");
  let finish: () => void = () => undefined;
  const arrived = new Promise<void>((resolve) => {
    finish = resolve;
  });
  await page.route("**/api/admin/media?*", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    await arrived;
    return route.fulfill({ json: { ...photo, alt: "" } });
  });
  await toEnd(page, field);
  await page.keyboard.press("Enter");
  await field.evaluate((element) => {
    const data = new DataTransfer();
    data.items.add(
      new File([new Uint8Array([137, 80, 78, 71])], "chair.png", {
        type: "image/png",
      }),
    );
    const event = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", { value: data });
    element.dispatchEvent(event);
  });
  await expect(
    field.getByRole("progressbar", { name: "Uploading the image" }),
  ).toBeVisible();
  // Mid-upload, the Markdown switch waits: the image has no address yet.
  const mode = toolbar(page).getByRole("button", { name: "Markdown" });
  await expect(mode).toHaveAttribute("aria-disabled", "true");
  await mode.click({ force: true });
  await expect(mode).toHaveAttribute("aria-pressed", "false");

  finish();
  // Done, it asks for alt text.
  const alt = page
    .getByRole("toolbar", { name: "Image" })
    .getByRole("textbox", { name: "Alt text" });
  await expect(alt).toBeFocused();
  await expect(mode).not.toHaveAttribute("aria-disabled");
  await expect.poll(savedBody(state)).toBe(`Before.\n\n![](${photo.url})`);

  // One undo takes the image out, as it shows; redo puts the uploaded one back.
  // Escape hands back to the text a frame later (the image stays selected).
  await alt.press("Escape");
  await expect(field).toBeFocused();
  await page.keyboard.press(
    process.platform === "darwin" ? "Meta+z" : "Control+z",
  );
  await expect(field.locator(`img[src="${photo.url}"]`)).toHaveCount(0);
  await expect.poll(savedBody(state)).toBe("Before.");
  await page.keyboard.press(
    process.platform === "darwin" ? "Meta+Shift+z" : "Control+Shift+z",
  );
  await expect(field.locator(`img[src="${photo.url}"]`)).toHaveCount(1);
  await expect.poll(savedBody(state)).toBe(`Before.\n\n![](${photo.url})`);
});

test("a Google Docs paste keeps its structure as Markdown, with no styles", async ({
  page,
}) => {
  const { state, field } = await openAnswer(page, "");
  await field.click();
  await field.evaluate((element, html) => {
    const data = new DataTransfer();
    data.setData("text/html", html);
    data.setData("text/plain", "Pricing that grows with you");
    const event = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", { value: data });
    element.dispatchEvent(event);
  }, fixture("google-docs.html"));
  await expect(field.getByRole("table")).toBeVisible();
  await expect
    .poll(savedBody(state))
    .toBe(
      [
        "## Pricing that grows with you",
        "",
        "**Every plan** includes the editor, and *no card* is needed to start.",
        "",
        "- Starter",
        "  - One seat",
        "- Team",
        "",
        "Read [the comparison](https://example.com/compare) first.",
        "",
        "| Plan | Seats | Price |",
        "| --- | --- | --- |",
        "| Starter | 1 | Free |",
        "| Team | 5 | £20 a month |",
      ].join("\n"),
    );
  expect(state.answer.body).not.toMatch(/<|style|span/);
});

test("a footnote opens as Markdown with the reason, and stays as it was", async ({
  page,
}) => {
  const body = "Refunds take a week.[^1]\n\n[^1]: Five working days.";
  const { state } = await openAnswer(page, body);
  await expect(
    page.getByRole("status").filter({ hasText: "footnote" }),
  ).toContainText("Opened as Markdown. It has a footnote.");
  const source = page.getByTestId("rich-text-source");
  await expect(source).toHaveValue(body);
  await source.click();
  await page.getByLabel("Question").click();
  await page.waitForTimeout(600);
  expect(state.saves).toEqual([]);
});

test("a paste that would go over the limit pastes nothing and says by how much", async ({
  page,
}) => {
  // 59,981 characters: the count shows from 80% of the 60,000.
  const body = "Plain words. ".repeat(4614).trim();
  const { state, field } = await openAnswer(page, body);
  await expect(page.getByText("59,981 / 60,000")).toBeVisible();
  await toEnd(page, field);
  await field.evaluate((element) => {
    const data = new DataTransfer();
    data.setData("text/plain", " Extra words that go over");
    const event = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", { value: data });
    element.dispatchEvent(event);
  });
  await expect(page.getByRole("alert")).toContainText(
    /characters? too long for this field, so nothing was pasted\./,
  );
  await page.getByLabel("Question").click();
  await page.waitForTimeout(600);
  expect(state.saves).toEqual([]);
  await expect(page.getByText("59,981 / 60,000")).toBeVisible();
});

test("an edit in Markdown shows formatted back in the visual editor", async ({
  page,
}) => {
  const { state, field } = await openAnswer(page, "Intro.");
  const mode = toolbar(page).getByRole("button", { name: "Markdown" });
  await mode.click();
  await expect(mode).toHaveAttribute("aria-pressed", "true");
  const source = page.getByTestId("rich-text-source");
  await expect(source).toHaveValue("Intro.");
  // The id moves to whichever box shows, for the label and for focus.
  await expect(page.locator("#answer-body")).toHaveCount(1);
  await expect(page.locator("#answer-body")).toHaveAttribute(
    "data-testid",
    "rich-text-source",
  );
  await source.press(textEnd);
  await source.pressSequentially("\n\n## Added\n\n- one\n- two");
  await mode.click();
  await expect(
    field.getByRole("heading", { level: 2, name: "Added" }),
  ).toBeVisible();
  await expect(field.getByRole("listitem")).toHaveText(["one", "two"]);
  await expect(page.locator("#answer-body")).toHaveAttribute(
    "data-testid",
    "rich-text-content",
  );
  await expect
    .poll(savedBody(state))
    .toBe("Intro.\n\n## Added\n\n- one\n- two");
});

test("the cursor keeps its place across the Markdown switch, both ways", async ({
  page,
}) => {
  const body = "Intro line.\n\n## Pricing\n\nPlans start at **£20** a month.";
  const { state, field } = await openAnswer(page, body);
  const mode = toolbar(page).getByRole("button", { name: "Markdown" });
  await mode.click();
  const source = page.getByTestId("rich-text-source");
  await expect(source).toHaveValue(body);
  // In Markdown, before "a month": back in the visual editor, typing lands
  // there, not at the start.
  const at = body.indexOf("a month");
  await source.evaluate(
    (box: HTMLTextAreaElement, at) => box.setSelectionRange(at, at),
    at,
  );
  await mode.click();
  await expect(field.getByRole("heading", { name: "Pricing" })).toBeVisible();
  await page.keyboard.type("only ");
  await expect
    .poll(savedBody(state))
    .toBe("Intro line.\n\n## Pricing\n\nPlans start at **£20** only a month.");
  // And from the visual editor, at the end of the heading, the Markdown
  // opens with its cursor after "## Pricing".
  await field.getByRole("heading", { name: "Pricing" }).click();
  await page.keyboard.press("End");
  await mode.click();
  await expect(source).toBeFocused();
  expect(
    await source.evaluate((box: HTMLTextAreaElement) => box.selectionStart),
  ).toBe("Intro line.\n\n## Pricing".length);
});

/** Fails the editor's chunk `times` times (every time when omitted). */
async function dropEditorChunk(page: BrowserPage, times = Infinity) {
  let dropped = 0;
  // The suite runs on the dev server, which serves the module as it is.
  const chunk = /\/src\/components\/rich-text\/editor\.tsx(\?|$)/;
  await page.route(chunk, (route) => {
    if (dropped >= times) return route.fallback();
    dropped++;
    return route.abort("connectionreset");
  });
  return { dropped: () => dropped, restore: () => page.unroute(chunk) };
}

test("the editor loads on a second try when its chunk fails once", async ({
  page,
}) => {
  const chunk = await dropEditorChunk(page, 1);
  const { state, field } = await openAnswer(page, "Intro.");
  await expect(field).toHaveText("Intro.");
  expect(chunk.dropped()).toBe(1);
  await expect(page.getByText("Couldn't load the editor")).toHaveCount(0);
  expect(state.answer.body).toBe("Intro.");
});

test("when the editor can't load, the field says so and Retry loads it", async ({
  page,
}) => {
  const chunk = await dropEditorChunk(page);
  const { state, field } = await openAnswer(page, "Intro.");
  const failed = page.getByRole("alert").filter({
    hasText: "Couldn't load the editor",
  });
  await expect(failed).toBeVisible();
  // It tried three times before giving up.
  expect(chunk.dropped()).toBe(3);
  await chunk.restore();
  await failed.getByRole("button", { name: "Retry" }).click();
  await expect(field).toHaveText("Intro.");
  await expect(failed).toHaveCount(0);
  expect(state.answer.body).toBe("Intro.");
});

test("a published answer's top bar keeps every control apart and on screen", async ({
  page,
}) => {
  await openAnswer(page, "Intro.", "published");
  const bar = page.locator("[data-slot=top-bar]");
  await expect(bar.getByText("Published")).toBeVisible();
  await expect(bar.getByRole("button", { name: "Unpublish" })).toBeVisible();
  await expectControlsApart(bar);
});

test("on a phone the toolbar fits without scrolling, the rest is under More, and every control has a name", async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, "The phone's layout");
  const { state, field } = await openAnswer(page, "## A section\n\nText.");
  await expect(field.getByRole("heading", { level: 2 })).toBeVisible();
  const bar = await toolbar(page).boundingBox();
  const width = page.viewportSize()?.width ?? 0;
  expect(bar?.x).toBeGreaterThanOrEqual(0);
  expect((bar?.x ?? 0) + (bar?.width ?? 0)).toBeLessThanOrEqual(width);
  // Nothing scrolls sideways: what doesn't fit folds into More.
  expect(
    await toolbar(page)
      .locator(".rich-text-tools")
      .evaluate((tools) => tools.scrollWidth - tools.clientWidth),
  ).toBeLessThanOrEqual(0);
  const controls = await toolbar(page).locator("button:visible").all();
  expect(controls.length).toBeGreaterThanOrEqual(6);
  for (const control of controls) {
    const name =
      (await control.getAttribute("aria-label")) ??
      (await control.textContent())?.trim();
    expect(name).toBeTruthy();
    // Big enough to tap.
    const box = await control.boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(36);
  }
  // A heading is sized to the field, not the page's 32px.
  const size = await field
    .getByRole("heading", { level: 2 })
    .evaluate((heading) =>
      Number.parseFloat(getComputedStyle(heading).fontSize),
    );
  expect(size).toBeLessThan(28);
  // The text itself takes the field's width.
  const text = await field.boundingBox();
  expect(text?.width ?? 0).toBeGreaterThan(width - 120);

  // A folded tool works from More.
  await field.getByText("Text.").click();
  await toolbar(page).getByRole("button", { name: "More formatting" }).click();
  const more = page.getByRole("menu");
  await expect(
    more.getByRole("menuitem", { name: /^Task list/ }),
  ).toBeVisible();
  await expect(more.getByRole("menuitem", { name: /^Table/ })).toBeVisible();
  await more.getByRole("menuitem", { name: /^Bulleted list/ }).click();
  await expect.poll(savedBody(state)).toBe("## A section\n\n- Text.");
});

test("the writing checks count the words, and each one goes to its spot", async ({
  page,
}) => {
  const { field } = await openAnswer(
    page,
    [
      "### Before you ask",
      "Check the order on your account page.",
      "## How to ask",
      "Write to us, or read [the launch](/launch) and [pricing](/pricing).",
      `![](${photo.url})`,
    ].join("\n\n"),
  );
  const checks = page.getByRole("group", { name: "Writing checks" });
  await expect(checks).toContainText(/^\d+ words · 1 min read/);
  // Quiet: two at a time, the rest behind "1 more", in reading order.
  const found = checks.getByRole("button");
  await expect(found).toHaveText([
    "“Before you ask” skips a level: a ### after a #",
    "A link goes to /launch, which isn't published",
    "1 more",
  ]);
  await checks.getByRole("button", { name: "1 more" }).click();
  await expect(
    checks.getByRole("button", { name: "An image has no alt text" }),
  ).toBeVisible();
  // Each puts the cursor on what it's about.
  await checks.getByRole("button", { name: /skips a level/ }).click();
  await expect(field).toBeFocused();
  expect(
    await page.evaluate(() => {
      const node = getSelection()?.anchorNode;
      const element = node instanceof Element ? node : node?.parentElement;
      return element?.closest("h1, h2, h3, h4, p")?.textContent;
    }),
  ).toBe("Before you ask");
  await checks.getByRole("button", { name: /isn't published/ }).click();
  expect(await page.evaluate(() => getSelection()?.toString())).toBe(
    "the launch",
  );
});

test("a video from the library goes in from the slash menu and shows as it will play", async ({
  page,
}) => {
  const { state, field } = await openAnswer(page, "Intro.");
  await stubVideos(page);
  await toEnd(page, field);
  await page.keyboard.press("Enter");
  await page.keyboard.type("/video");
  const menu = page.getByRole("listbox", { name: "Add a block" });
  await expect(menu.getByRole("option")).toHaveText([/^Video/]);
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Choose a video" });
  await dialog.getByRole("button", { name: /^tour\.mp4/ }).click();
  await dialog.getByRole("button", { name: "Use video" }).click();
  await expect(dialog).toHaveCount(0);
  // The docs' player, with the library's description as its title.
  await expect(field.locator("figure.doc-video video")).toHaveCount(1);
  await expect
    .poll(savedBody(state))
    .toBe(
      'Intro.\n\n::video{src="media:asset_tour" title="A tour of the editor"}',
    );
  // One undo takes it out again.
  await page.keyboard.press("ControlOrMeta+z");
  await expect(field.locator("figure.doc-video")).toHaveCount(0);
  await expect.poll(savedBody(state)).toBe("Intro.");
});

test("a public page never loads the editor", async ({ page }) => {
  const slug = "guides/write-an-article";
  const stored = (name: string) => {
    const found = siteTemplate.find((item) => item.slug === name);
    if (!found) throw new Error(`No template page ${name}`);
    return {
      slug: name,
      title: found.title,
      description: found.description ?? "",
      content: templateContent(found),
      publishedAt: now,
    };
  };
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ contentType: "application/json", body: "null" }),
  );
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) =>
      route.fulfill({
        json: {
          page: stored(slug),
          header: stored("site-header"),
          footer: stored("site-footer"),
          experiments: [],
        },
      }),
  );
  const loaded: string[] = [];
  page.on("request", (request) => loaded.push(request.url()));
  await page.goto(`/${slug}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.waitForLoadState("networkidle");
  expect(
    loaded.filter((url) => /tiptap|prosemirror|rich-text\/editor/i.test(url)),
  ).toEqual([]);
});
