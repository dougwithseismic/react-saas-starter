import { type Page as BrowserPage, expect, test } from "@playwright/test";
import {
  defaultSiteStyles,
  type PageContent,
  type SiteFont,
  type SiteStyles,
  type SiteStylesSave,
  type SiteStylesState,
  type SiteStylesUsage,
  siteTemplate,
  starterPageContent,
  templateContent,
} from "@repo/contracts";

// Site styles (PRD 77, part B): the Styles tab changes Primary on every
// layer of the canvas, says where a colour is used before removing it, and
// stops saving when someone else changed the styles; a section hides on
// phones only, and the live site loads a picked font from the site itself.
// The API is stubbed: saving and publishing are tested in apps/server.
const now = "2026-12-01T10:00:00.000Z";

async function signedIn(page: BrowserPage) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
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
  return errors;
}

// The starter page, then the template's "Let's talk" section.
const content = (() => {
  const page = starterPageContent("Pricing");
  const pricing = siteTemplate.find((each) => each.slug === "pricing");
  const talk = pricing && templateContent(pricing)["letstalk-1"];
  if (!talk) throw new Error("The pricing template has no Let's talk");
  page.talk = { ...talk, parent: "ROOT", nodes: [] };
  page.ROOT = {
    ...(page.ROOT as PageContent[string]),
    nodes: ["hero", "talk"],
  };
  return page;
})();

/**
 * The editor's reads, answered; saves and publishes are kept. A save made
 * on an older version of the styles is refused, as the server does.
 */
async function stubEditor(
  page: BrowserPage,
  { draft: initial = defaultSiteStyles }: { draft?: SiteStyles } = {},
) {
  let state: SiteStylesState = {
    draft: initial,
    published: defaultSiteStyles,
    changed: JSON.stringify(initial) !== JSON.stringify(defaultSiteStyles),
    publishedAt: null,
    updatedAt: null,
  };
  let version = 0;
  const stamp = () =>
    new Date(Date.parse(now) + ++version * 1000).toISOString();
  let usage: SiteStylesUsage = { colors: {} };
  const calls: string[] = [];
  let saved: PageContent = content;
  // Whatever else the editor asks (comments, presence, the schedule) finds
  // nothing. Routes added later win over this one.
  await page.route("**/api/admin/**", (route) =>
    route.fulfill({ status: 404, json: { error: "Not found" } }),
  );
  const draft = () => ({
    id: "page_pricing",
    slug: "pricing",
    title: "Pricing",
    description: "",
    status: "draft",
    hasUnpublishedChanges: true,
    publishedAt: null,
    updatedAt: now,
    updatedBy: "user_e2e",
    content: saved,
  });
  await page.route("**/api/admin/pages", (route) =>
    route.fulfill({ json: { pages: [draft()] } }),
  );
  await page.route("**/api/admin/pages/page_pricing", (route) => {
    if (route.request().method() !== "GET") {
      const body = route.request().postDataJSON() as { content?: PageContent };
      if (body.content) saved = body.content;
    }
    return route.fulfill({ json: draft() });
  });
  await page.route("**/api/admin/site/languages", (route) =>
    route.fulfill({
      json: { defaultLanguage: "en", languages: [], updatedAt: null },
    }),
  );
  await page.route("**/api/admin/page-edits?*", (route) =>
    route.fulfill({ json: { edits: [], pending: 0 } }),
  );
  await page.route("**/api/admin/site/styles", (route) => {
    const method = route.request().method();
    calls.push(method);
    if (method === "PUT") {
      const { baseUpdatedAt, ...next } = route
        .request()
        .postDataJSON() as SiteStylesSave;
      if (baseUpdatedAt !== undefined && baseUpdatedAt !== state.updatedAt)
        return route.fulfill({
          status: 409,
          json: {
            error: {
              code: "CONFLICT",
              message:
                "Someone else changed the site's styles. Reload to see their version.",
            },
          },
        });
      state = {
        ...state,
        draft: next,
        changed: JSON.stringify(next) !== JSON.stringify(state.published),
        updatedAt: stamp(),
      };
    }
    return route.fulfill({ json: state });
  });
  await page.route("**/api/admin/site/styles/usage", (route) => {
    calls.push("usage");
    return route.fulfill({ json: usage });
  });
  await page.route("**/api/admin/site/styles/publish", (route) => {
    calls.push("publish");
    state = {
      ...state,
      published: state.draft,
      changed: false,
      publishedAt: now,
    };
    return route.fulfill({ json: state });
  });
  return {
    calls,
    content: () => saved,
    styles: () => state,
    usedOn: (next: SiteStylesUsage) => {
      usage = next;
    },
    /** Another admin's save, from another tab. */
    savedElsewhere: (next: SiteStyles) => {
      state = { ...state, draft: next, changed: true, updatedAt: stamp() };
    },
  };
}

const frame = (page: BrowserPage) => page.locator(".page-editor-frame");
const panel = (page: BrowserPage) =>
  page.getByRole("complementary", { name: "Style" });

test("changing Primary in the Styles tab changes every layer that uses it", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "The Styles tab is the wide editor's");
  const errors = await signedIn(page);
  const stub = await stubEditor(page);
  await page.goto("/admin/pages/page_pricing/edit");
  await expect(frame(page).getByRole("heading", { level: 1 })).toBeVisible();
  // "Let's talk" paints with Primary.
  const site = frame(page).locator(".site").first();
  const primary = () =>
    site.evaluate((element) =>
      getComputedStyle(element).getPropertyValue("--primary").trim(),
    );
  expect(await primary()).toBe("#2f6bff");

  await page.getByRole("tab", { name: "Styles" }).click();
  await page.getByRole("button", { name: "Primary", exact: true }).click();
  const hex = page.getByRole("textbox", { name: "Colour", exact: true });
  await hex.fill("#0055ff");
  await hex.press("Enter");
  // On the canvas at once, and saved to the draft.
  await expect.poll(primary).toBe("#0055ff");
  await expect
    .poll(
      () =>
        stub.styles().draft.colors.find((color) => color.id === "primary")
          ?.light,
    )
    .toBe("#0055ff");
  await expect(
    page.getByText(/Publish to put them on the live site/),
  ).toBeVisible();
  await page.getByRole("button", { name: "Publish styles" }).click();
  await expect(page.locator("[data-sonner-toast]")).toContainText(
    "Styles published",
  );
  expect(stub.calls).toContain("publish");
  expect(stub.styles().changed).toBe(false);

  // Dark mode: the canvas shows the dark colours on request.
  await page
    .getByRole("switch", { name: "Follow the visitor's setting" })
    .click();
  await page.getByRole("button", { name: "Page", exact: true }).click();
  const dark = page.getByRole("textbox", { name: "Dark", exact: true });
  await dark.fill("#101010");
  await dark.press("Enter");
  await page
    .getByRole("radiogroup", { name: "Canvas colours" })
    .getByRole("radio", { name: "Dark" })
    .click();
  await expect(frame(page)).toHaveAttribute("data-scheme", "dark");
  await expect
    .poll(() =>
      site.evaluate((element) =>
        getComputedStyle(element).getPropertyValue("--page").trim(),
      ),
    )
    .toBe("#101010");
  expect(errors).toEqual([]);
});

test("a section hides on phones and stays on desktops", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "Layers is the wide editor's");
  const errors = await signedIn(page);
  const stub = await stubEditor(page);
  await page.goto("/admin/pages/page_pricing/edit");
  await expect(frame(page).getByRole("heading", { level: 1 })).toBeVisible();
  await page
    .getByRole("navigation", { name: "Layers" })
    .getByRole("button", { name: /Let.s talk/i })
    .first()
    .click();
  await page.getByRole("button", { name: "Phone width" }).click();
  await expect(panel(page)).toContainText("Layout on Phone");
  await page
    .getByRole("radiogroup", { name: "Visible on Phone" })
    .getByRole("radio", { name: "Hide" })
    .click();
  await expect
    .poll(() => stub.content().talk?.props.style, { timeout: 10_000 })
    .toEqual({ phone: { display: "none" } });
  // Hidden in the phone frame, back on the desktop one.
  const talk = frame(page).locator(".site section").last();
  await expect(talk).toBeHidden();
  await page.getByRole("button", { name: "Desktop width" }).click();
  await expect(talk).toBeVisible();
  expect(errors).toEqual([]);
});

const anton: SiteFont = {
  id: "f-anton1",
  family: "Anton",
  source: "google",
  category: "sans-serif",
  faces: [
    {
      weight: 400,
      style: "normal",
      src: `/media/${"a".repeat(32)}/original.woff2?v=1a2b3c4d`,
    },
  ],
};

test("the live site loads a picked Google font from the site itself", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const requested: string[] = [];
  page.on("request", (request) => requested.push(request.url()));
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ contentType: "application/json", body: "null" }),
  );
  const styles: SiteStyles = {
    ...defaultSiteStyles,
    colors: defaultSiteStyles.colors.map((color) =>
      color.id === "primary" ? { ...color, light: "#0055ff" } : color,
    ),
    fonts: [anton],
    roles: { display: anton.id, body: "" },
  };
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) =>
      route.fulfill({
        json: {
          page: {
            slug: "pricing",
            title: "Pricing",
            description: "Pricing",
            content: starterPageContent("Pricing"),
            publishedAt: now,
          },
          header: null,
          footer: null,
          site: {
            name: "Acme",
            shareImage: "",
            googleVerification: "",
            styles,
          },
        },
      }),
  );
  await page.route(
    (url) => url.pathname.startsWith("/media/"),
    (route) =>
      route.fulfill({ status: 200, contentType: "font/woff2", body: "" }),
  );
  await page.goto("/pricing");
  const heading = page.getByRole("heading", { level: 1, name: "Pricing" });
  await expect(heading).toBeVisible();
  const sheet = page.locator("style[data-site-styles]");
  await expect(sheet).toHaveCount(1);
  expect(await sheet.textContent()).toContain(
    `@font-face{font-family:"Anton";src:url("${anton.faces[0]?.src}")`,
  );
  expect(
    await heading.evaluate((element) => getComputedStyle(element).fontFamily),
  ).toMatch(/^"?Anton"?,/);
  // The browser asks the site for the file, never Google.
  await expect
    .poll(() =>
      requested.some((url) => url.includes(`/media/${"a".repeat(32)}/`)),
    )
    .toBe(true);
  expect(
    requested.filter((url) => /fonts\.(googleapis|gstatic)\.com/.test(url)),
  ).toEqual([]);
  expect(
    await page
      .locator(".site")
      .first()
      .evaluate((element) =>
        getComputedStyle(element).getPropertyValue("--primary").trim(),
      ),
  ).toBe("#0055ff");
  expect(errors).toEqual([]);
});

const withColors = (
  ...colors: [id: string, name: string, light: string][]
) => ({
  ...defaultSiteStyles,
  colors: [
    ...defaultSiteStyles.colors,
    ...colors.map(([id, name, light]) => ({ id, name, light, dark: "" })),
  ],
});

test("removing a colour a page uses says where, and asks first", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "The Styles tab is the wide editor's");
  const errors = await signedIn(page);
  const stub = await stubEditor(page, {
    draft: withColors(
      ["c-brand1", "Brand", "#ff0055"],
      ["c-spare1", "Spare", "#00aa55"],
    ),
  });
  stub.usedOn({
    colors: {
      "c-brand1": [
        {
          kind: "page",
          id: "page_about",
          title: "About",
          path: "/about",
          edit: "/admin/pages/page_about/edit",
        },
        {
          kind: "component",
          id: "cmp_card",
          title: "Card (component)",
          path: "",
          edit: "/admin/pages",
        },
      ],
    },
  });
  await page.goto("/admin/pages/page_pricing/edit");
  await expect(frame(page).getByRole("heading", { level: 1 })).toBeVisible();
  await page.getByRole("tab", { name: "Styles" }).click();
  const colorIds = () => stub.styles().draft.colors.map((color) => color.id);
  // A colour's row shows its hex after the name.
  const brand = page.getByRole("button", { name: /^Brand\b/ });

  // Used: where, and how many, before anything goes.
  await brand.click();
  await page.getByRole("button", { name: "Remove Brand" }).click();
  const dialog = page.getByRole("alertdialog", { name: "Remove Brand?" });
  await expect(dialog).toContainText("2 places use it");
  const places = dialog.getByRole("list", { name: "Where Brand is used" });
  await expect(places.getByRole("listitem")).toHaveText([
    "About",
    "Card (component)",
  ]);
  await expect(places.getByRole("link", { name: "About" })).toHaveAttribute(
    "href",
    "/admin/pages/page_about/edit",
  );
  await dialog.getByRole("button", { name: "Keep it" }).click();
  await expect(dialog).toBeHidden();
  await expect(brand).toBeVisible();
  expect(colorIds()).toContain("c-brand1");
  // Removed anyway, once asked.
  await page.getByRole("button", { name: "Remove Brand" }).click();
  await dialog.getByRole("button", { name: "Remove anyway" }).click();
  await expect(brand).toBeHidden();
  await expect.poll(colorIds).not.toContain("c-brand1");

  // Unused: removed at once, as before.
  await page.getByRole("button", { name: /^Spare\b/ }).click();
  await page.getByRole("button", { name: "Remove Spare" }).click();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect.poll(colorIds).not.toContain("c-spare1");
  expect(stub.calls.filter((call) => call === "usage")).toHaveLength(3);
  expect(errors).toEqual([]);
});

test("a change made after someone else's is refused, and Reload carries on from theirs", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "The Styles tab is the wide editor's");
  const errors = await signedIn(page);
  const stub = await stubEditor(page);
  await page.goto("/admin/pages/page_pricing/edit");
  await expect(frame(page).getByRole("heading", { level: 1 })).toBeVisible();
  await page.getByRole("tab", { name: "Styles" }).click();
  const primary = () =>
    stub.styles().draft.colors.find((color) => color.id === "primary")?.light;

  // The tab's own saves follow one another.
  await page.getByRole("button", { name: "Primary", exact: true }).click();
  const hex = page.getByRole("textbox", { name: "Colour", exact: true });
  await hex.fill("#0055ff");
  await hex.press("Enter");
  await expect.poll(primary).toBe("#0055ff");
  await hex.fill("#0066ff");
  await hex.press("Enter");
  await expect.poll(primary).toBe("#0066ff");

  // Another admin saves; this tab's next change isn't written over theirs.
  stub.savedElsewhere({
    ...defaultSiteStyles,
    colors: defaultSiteStyles.colors.map((color) =>
      color.id === "primary" ? { ...color, light: "#aa0000" } : color,
    ),
  });
  await hex.fill("#0077ff");
  await hex.press("Enter");
  const alert = page.getByRole("status").filter({
    hasText: "Someone else changed the site's styles",
  });
  await expect(alert).toBeVisible();
  expect(primary()).toBe("#aa0000");
  await expect(
    page.getByRole("button", { name: "Publish styles" }),
  ).toHaveCount(0);

  // Reload: their version, on the canvas and in the tab, and saving again.
  await page.getByRole("button", { name: "Reload", exact: true }).click();
  await expect(alert).toBeHidden();
  await expect(hex).toHaveValue(/aa0000/i);
  await hex.fill("#0088ff");
  await hex.press("Enter");
  await expect.poll(primary).toBe("#0088ff");
  expect(errors).toEqual([]);
});
