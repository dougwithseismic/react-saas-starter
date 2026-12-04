import { expect, type Page, test } from "@playwright/test";
import {
  appBlockName,
  type PageContent,
  starterPageContent,
} from "@repo/contracts";
import { stubShell } from "./shell";

// Page-editor blocks registered in code (PRD 105, part C2), in the editor:
// the example quote is in Insert under Your blocks, its Style panel is made
// from its props' schema and the canvas draws it as visitors will, and a
// block taken out of code says so instead of breaking the page. The API is
// stubbed; saving against the schema, Admin → Developers' list and agents'
// list_blocks are tested against a database in apps/server
// (tests/integration/app-blocks.test.ts), drawing on the server in
// tests/ssr-app-blocks.test.tsx.
const now = "2026-12-04T10:00:00.000Z";

/** An admin's editor on one draft page; returns the draft as last saved. */
async function stubEditor(page: Page, content: PageContent) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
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
  const saved = {
    draft: {
      id: "page_customers",
      slug: "customers",
      title: "Customers",
      description: "",
      status: "draft",
      hasUnpublishedChanges: true,
      publishedAt: null as string | null,
      updatedAt: now,
      updatedBy: "user_e2e",
      content,
    },
  };
  await page.route("**/api/admin/pages", (route) =>
    route.fulfill({ json: { pages: [saved.draft], folderPasswords: [] } }),
  );
  await page.route(`**/api/admin/pages/${saved.draft.id}`, (route) => {
    if (route.request().method() === "PATCH")
      saved.draft = { ...saved.draft, ...route.request().postDataJSON() };
    return route.fulfill({ json: saved.draft });
  });
  await page.route("**/api/admin/components", (route) =>
    route.fulfill({ json: { components: [] } }),
  );
  return { saved, errors };
}

/** The draft's block layers' props. */
const blocksOf = (content: PageContent) =>
  Object.values(content)
    .filter((node) => node.type.resolvedName === appBlockName)
    .map((node) => node.props);

test("an admin inserts a block from code and edits it in its Style panel", async ({
  page,
}) => {
  test.skip(
    test.info().project.name !== "desktop",
    "The Insert and Layers panels need a wide screen",
  );
  const { saved, errors } = await stubEditor(
    page,
    starterPageContent("Customers"),
  );
  await page.goto(`/admin/pages/${saved.draft.id}/edit`);
  await expect(page.getByRole("status")).toHaveText("Saved");
  const layers = page.getByRole("navigation", { name: "Layers" });
  await layers.getByRole("button", { name: /^Section/ }).click();

  // Insert → Your blocks → Quote adds the block's example.
  await page.getByRole("tab", { name: "Insert" }).click();
  await expect(page.getByText("Your blocks", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: /^Quote$/ }).click();
  const canvas = page.locator(".page-editor-frame");
  const quote = canvas.locator("figure");
  await expect(quote).toContainText("We moved our marketing site over");
  await expect(quote).toContainText("Priya Shah");
  await expect(
    quote.getByRole("img", { name: "5 out of 5 stars" }),
  ).toBeVisible();

  // Its Style panel is its props, and the canvas follows each change.
  const panel = page.getByRole("complementary", { name: "Style" });
  await expect(panel.getByText("Quote", { exact: true }).first()).toBeVisible();
  const name = panel.getByRole("textbox", { name: "Name" });
  await name.fill("Sam Okafor");
  await name.press("Tab");
  await expect(quote).toContainText("Sam Okafor");
  await panel
    .getByRole("radiogroup", { name: "Tone" })
    .getByRole("radio", { name: "Dark" })
    .click();
  await expect(quote).toHaveCSS("background-color", "rgb(17, 17, 17)");
  // Stars are whole numbers from 0 to 5: what's typed is rounded and held
  // to them.
  const stars = panel.getByRole("textbox", { name: "Stars" });
  await stars.fill("2.6");
  await stars.press("Enter");
  await expect(
    quote.getByRole("img", { name: "3 out of 5 stars" }),
  ).toBeVisible();
  await stars.fill("9");
  await stars.press("Enter");
  await expect(
    quote.getByRole("img", { name: "5 out of 5 stars" }),
  ).toBeVisible();
  await page.getByRole("tab", { name: "Layers" }).click();
  await expect(layers.getByRole("button", { name: /^Quote/ })).toBeVisible();

  // Saved as the block's name and its props.
  await expect(page.getByRole("status")).toHaveText("Saved");
  expect(blocksOf(saved.draft.content)).toEqual([
    {
      block: "app_quote",
      props: {
        quote:
          "We moved our marketing site over in an afternoon, and the team has shipped a page a week since.",
        name: "Sam Okafor",
        role: "Head of growth, Northwind",
        photo: "",
        tone: "dark",
        rating: 5,
      },
    },
  ]);
  await page.screenshot({
    path: test.info().outputPath("app-block-quote.png"),
  });
  expect(errors).toEqual([]);
});

test("a block taken out of code says so in the editor, and keeps its layer", async ({
  page,
}) => {
  test.skip(
    test.info().project.name !== "desktop",
    "The Layers panel needs a wide screen",
  );
  const content = starterPageContent("Customers");
  content.gone = {
    type: { resolvedName: appBlockName },
    isCanvas: false,
    props: { block: "app_old_banner", props: { text: "Launch week" } },
    displayName: appBlockName,
    custom: {},
    hidden: false,
    nodes: [],
    linkedNodes: {},
    parent: "ROOT",
  };
  content.ROOT?.nodes.push("gone");
  const { saved, errors } = await stubEditor(page, content);
  await page.goto(`/admin/pages/${saved.draft.id}/edit`);
  const canvas = page.locator(".page-editor-frame");
  const note = canvas.getByRole("note");
  await expect(note).toContainText(
    "app_old_banner isn't in your code any more. Visitors see nothing here",
  );
  // The rest of the page is there.
  await expect(canvas.getByRole("heading").first()).toBeVisible();
  const layers = page.getByRole("navigation", { name: "Layers" });
  const layer = layers.getByRole("button", { name: /^Missing block/ });
  await expect(layer).toBeVisible();
  await layer.click();
  await expect(
    page
      .getByRole("complementary", { name: "Style" })
      .getByText(/isn't in your code any more/),
  ).toBeVisible();
  // Its props are kept, for when the block's back.
  expect(blocksOf(saved.draft.content)).toEqual([
    { block: "app_old_banner", props: { text: "Launch week" } },
  ]);
  expect(errors).toEqual([]);
});
