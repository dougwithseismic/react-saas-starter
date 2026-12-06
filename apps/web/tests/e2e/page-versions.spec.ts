import { type Page as BrowserPage, expect, test } from "@playwright/test";
import {
  type MediaRestored,
  type Page,
  type PageContent,
  type PageVersion,
  pageVersionSummarySchema,
  starterPageContent,
} from "@repo/contracts";
import { stubShell } from "./shell";

// A page's history (PRD 81, part A): the list, a version compared with the
// draft with its changed blocks marked, restoring into the draft and the
// undo, in the editor and in Admin → Pages. The API is stubbed and applies
// what the dialog sends; versions being kept on publish, the summaries,
// retention and the server's checks are tested against a database in
// apps/server.
const ago = (minutes: number) =>
  new Date(Date.now() - minutes * 60_000).toISOString();
// Minutes since local midnight, so "Today" and "Yesterday" hold whatever
// time the suite runs: a fixed "30 minutes ago" is yesterday at 00:10.
const sinceMidnight = () => {
  const midnight = new Date();
  midnight.setHours(0, 0, 0, 0);
  return (Date.now() - midnight.getTime()) / 60_000;
};
const runtimeErrors = new WeakMap<BrowserPage, string[]>();
test.afterEach(async ({ page }) => {
  expect(runtimeErrors.get(page) ?? []).toEqual([]);
});

/** The starter page with its heading set and blocks added or left out. */
function contentWith(
  heading: string,
  { note = false, cta = true }: { note?: boolean; cta?: boolean } = {},
): PageContent {
  const content = structuredClone(starterPageContent("Plans for every team"));
  // As the editor saves it, with the page's defaults filled in.
  (content.ROOT as { props: object }).props = {
    background: "#ffffff",
    color: "#111111",
    nav: "light",
  };
  const hero = content.hero as { nodes: string[] };
  (content.heading?.props as { text: string }).text = heading;
  if (note) {
    content.note = {
      ...structuredClone(content.intro),
      props: { text: "Prices include tax.", tag: "p", preset: "sm" },
    } as PageContent[string];
    hero.nodes = [...hero.nodes, "note"];
  }
  if (!cta) {
    delete content.cta;
    hero.nodes = hero.nodes.filter((id) => id !== "cta");
  }
  return content;
}

const settings = {
  description: "",
  headCode: "",
  shareImage: "",
  noindex: false,
  inSiteSearch: true,
};

// A version as the detail returns it, with whether it's live from the list.
type Version = PageVersion & { live: boolean };

function version(
  number: number,
  minutes: number,
  title: string,
  content: PageContent,
  extra: Partial<Version>,
): Version {
  return {
    id: `version_${number}`,
    number,
    title,
    slug: "pricing",
    createdAt: ago(minutes),
    publishedBy: { id: "user_e2e", name: "Grace" },
    changes: { added: 0, changed: 0, removed: 0, moved: 0, fields: [] },
    summary: "",
    live: false,
    ...settings,
    content,
    ...extra,
  };
}

const versions = [
  version(
    3,
    Math.min(30, sinceMidnight() / 2),
    "Pricing and plans",
    contentWith("Plans for growing teams", { note: true }),
    {
      changes: {
        added: 1,
        changed: 0,
        removed: 0,
        moved: 0,
        fields: ["title"],
      },
      summary: "Added 1 block, title",
      live: true,
    },
  ),
  version(
    2,
    sinceMidnight() + 60 * 12,
    "Pricing",
    contentWith("Plans for growing teams"),
    {
      changes: { added: 0, changed: 1, removed: 0, moved: 0, fields: [] },
      summary: "Changed 1 block",
    },
  ),
  version(1, 60 * 24 * 9, "Pricing", contentWith("Plans for every team"), {
    changes: {
      added: 0,
      changed: 0,
      removed: 0,
      moved: 0,
      fields: [],
      baseline: true,
    },
    summary: "Live before history began",
    publishedBy: null,
  }),
];

// The list leaves each version's content out.
const summaryOf = (item: Version) => pageVersionSummarySchema.parse(item);

/**
 * The page's draft and history, as the stubbed API keeps them. `media` is
 * what a restore says became of the version's library files (PRD 131).
 */
async function stubHistory(
  page: BrowserPage,
  { media }: { media?: MediaRestored } = {},
) {
  let draft: Page = {
    id: "page_pricing",
    slug: "pricing",
    title: "Pricing and plans",
    status: "published",
    hasUnpublishedChanges: true,
    publishedAt: ago(30),
    updatedAt: ago(5),
    updatedBy: "user_e2e",
    draftedByAgent: false,
    passwordProtected: false,
    passwordFolder: null,
    importedFrom: null,
    ...settings,
    // Since the live version: a new heading and the button taken out.
    content: contentWith("Simple pricing", { note: true, cta: false }),
  };
  const sent: { path: string; body: unknown }[] = [];
  let saves = 0;
  const save = (change: Partial<Page>) => {
    saves += 1;
    draft = {
      ...draft,
      ...change,
      updatedAt: new Date(Date.now() + saves * 1000).toISOString(),
    };
    return draft;
  };
  await page.route("**/api/admin/pages", (route) =>
    route.fulfill({ json: { pages: [draft], folderPasswords: [] } }),
  );
  await page.route("**/api/admin/pages/page_pricing", (route) => {
    if (route.request().method() === "GET")
      return route.fulfill({ json: draft });
    const body = route.request().postDataJSON() as Partial<Page> & {
      baseUpdatedAt?: string;
    };
    sent.push({ path: "update", body });
    const { baseUpdatedAt, ...change } = body;
    if (baseUpdatedAt && baseUpdatedAt !== draft.updatedAt)
      return route.fulfill({
        status: 409,
        json: { error: { code: "CONFLICT", message: "Changed elsewhere" } },
      });
    return route.fulfill({ json: save(change) });
  });
  await page.route("**/api/admin/pages/page_pricing/versions", (route) =>
    route.fulfill({ json: { versions: versions.map(summaryOf), keep: 100 } }),
  );
  await page.route("**/api/admin/pages/page_pricing/versions/*", (route) => {
    const id = route.request().url().split("/").at(-1);
    const found = versions.find((item) => item.id === id);
    return found
      ? route.fulfill({ json: found })
      : route.fulfill({
          status: 404,
          json: { error: { message: "Not found" } },
        });
  });
  await page.route(
    "**/api/admin/pages/page_pricing/versions/*/restore",
    (route) => {
      const id = route.request().url().split("/").at(-2);
      const found = versions.find((item) => item.id === id);
      const body = route.request().postDataJSON() as { baseUpdatedAt?: string };
      sent.push({ path: "restore", body: { id, ...body } });
      if (!found || body.baseUpdatedAt !== draft.updatedAt)
        return route.fulfill({
          status: 409,
          json: { error: { code: "CONFLICT", message: "Changed elsewhere" } },
        });
      const {
        title,
        description,
        content,
        headCode,
        shareImage,
        noindex,
        inSiteSearch,
      } = found;
      return route.fulfill({
        json: {
          ...save({
            title,
            description,
            content: content as PageContent,
            headCode,
            shareImage,
            noindex,
            inSiteSearch,
          }),
          ...(media ? { media } : {}),
        },
      });
    },
  );
  await page.route("**/api/admin/pages/*/translations", (route) =>
    route.fulfill({ json: { translations: [] } }),
  );
  return { sent, draft: () => draft };
}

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
  const now = ago(0);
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

test("the editor's history compares a version with the draft and restores it, with an undo", async ({
  page,
}) => {
  const { sent } = await stubHistory(page);
  await page.goto("/admin/pages/page_pricing/edit");
  const heading = page.getByRole("heading", {
    level: 1,
    name: "Simple pricing",
  });
  await expect(heading).toBeVisible();

  await page.getByRole("button", { name: "History" }).click();
  const dialog = page.getByRole("dialog", { name: "History" });
  await expect(dialog).toBeVisible();
  await expect(page).toHaveURL(/history=true/);
  const list = dialog.getByRole("listbox", { name: "Versions" });
  const options = list.getByRole("option");
  await expect(options).toHaveCount(3);
  await expect(options.first()).toContainText("Version 3");
  await expect(options.first()).toContainText("Live");
  await expect(options.first()).toContainText("Added 1 block, title");
  await expect(list).toContainText("Today");
  await expect(list).toContainText("Yesterday");
  await expect(options.last()).toContainText("Before history");

  // The oldest one, against the draft: its heading changed, the note is
  // only in the draft, the button only in the version, and the title moved.
  await options.last().click();
  await expect(page).toHaveURL(/version=version_1/);
  const compare = dialog.getByRole("region", {
    name: "Version 1 compared with the draft",
  });
  await expect(compare).toBeVisible();
  await expect(
    compare.locator('.version-preview [data-version-change="changed"]'),
  ).not.toHaveCount(0);
  await expect(
    compare.locator('.version-preview [data-version-change="added"]'),
  ).toHaveCount(1);
  await expect(
    compare.locator('.version-preview [data-version-change="removed"]'),
  ).toHaveCount(1);

  const desktop = test.info().project.name === "desktop";
  if (desktop) {
    const changes = compare.getByRole("complementary", { name: "Changes" });
    await expect(changes).toContainText("Title");
    await expect(changes).toContainText("Pricing");
    await expect(changes).toContainText("Pricing and plans");
    await expect(changes).toContainText("Blocks (3)");
    await expect(
      changes.getByRole("button", { name: /Simple pricing/ }),
    ).toContainText("Changed");
    await page.screenshot({
      path: test.info().outputPath("page-history.png"),
    });
    // Live: only what's been published since.
    await compare.getByRole("radio", { name: "Live" }).click();
    await expect(page).toHaveURL(/against=live/);
    await expect(
      dialog.getByRole("region", {
        name: "Version 1 compared with the live page",
      }),
    ).toBeVisible();
    await dialog.getByRole("radio", { name: "Draft" }).click();
  }

  await dialog.getByRole("button", { name: "Restore to draft" }).click();
  await expect(dialog).toBeHidden();
  await expect(
    page.getByText("Restored to draft — publish to make it live"),
  ).toBeVisible();
  await expect(page).not.toHaveURL(/history=/);
  expect(sent.find((item) => item.path === "restore")?.body).toMatchObject({
    id: "version_1",
  });
  // The canvas shows the restored draft; nothing went live.
  await expect(
    page.getByRole("heading", { level: 1, name: "Plans for every team" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Publish" })).toBeEnabled();

  // Undo puts the draft back as it was.
  await page
    .locator("[data-sonner-toast]")
    .getByRole("button", { name: "Undo" })
    .click();
  await expect(page.getByText("Draft put back as it was")).toBeVisible();
  await expect(heading).toBeVisible();
  expect(sent.at(-1)).toMatchObject({
    path: "update",
    body: { title: "Pricing and plans" },
  });
});

test("restoring a version says which of its files were deleted, replaced or brought back from the bin since", async ({
  page,
}) => {
  const gone = `/media/${"c".repeat(32)}/original.jpg`;
  await stubHistory(page, {
    media: {
      replaced: [
        { from: "a".repeat(32), to: "b".repeat(32), filename: "team-2026.jpg" },
      ],
      unbinned: [{ id: "d".repeat(32), filename: "chart.png" }],
      missing: [gone],
    },
  });
  // The oldest version names a file that was replaced since.
  await page.route(
    "**/api/admin/pages/page_pricing/versions/version_1",
    (route) =>
      route.fulfill({
        json: {
          ...versions.find((item) => item.id === "version_1"),
          replacedSince: 1,
        },
      }),
  );
  await page.goto("/admin/pages/page_pricing/edit?history=true");
  const dialog = page.getByRole("dialog", { name: "History" });
  await dialog
    .getByRole("listbox", { name: "Versions" })
    .getByRole("option")
    .last()
    .click();
  // Its preview shows the old file, so the list of changes says a restore
  // won't bring it back.
  if (test.info().project.name === "desktop")
    await expect(
      dialog.getByRole("complementary", { name: "Changes" }).getByRole("note"),
    ).toHaveText(
      "1 file here was replaced since; restoring keeps the replacement.",
    );
  await dialog.getByRole("button", { name: "Restore to draft" }).click();
  await expect(dialog).toBeHidden();
  // The restore went through, and says so as before.
  await expect(
    page.getByText("Restored to draft — publish to make it live"),
  ).toBeVisible();
  // A notice of its own for the file that's gone, with its address, and
  // what happened to the others.
  const notice = page
    .locator("[data-sonner-toast]")
    .filter({ hasText: "1 file this version used has been deleted" });
  await expect(notice).toBeVisible();
  await expect(notice).toContainText(
    `It shows nothing until you pick another: ${gone}.`,
  );
  await expect(notice).toContainText(
    "1 file replaced since shows as its replacement, and 1 file came back from the media bin.",
  );
  await expect(
    page.getByRole("heading", { level: 1, name: "Plans for every team" }),
  ).toBeVisible();
});

test("a restore whose files were only replaced since says so, without a warning", async ({
  page,
}) => {
  await stubHistory(page, {
    media: {
      replaced: [
        { from: "a".repeat(32), to: "b".repeat(32), filename: "team-2026.jpg" },
        { from: "e".repeat(32), to: "f".repeat(32), filename: "logo.svg" },
      ],
      unbinned: [],
      missing: [],
    },
  });
  await page.goto("/admin/pages/page_pricing/edit?history=true");
  const dialog = page.getByRole("dialog", { name: "History" });
  await dialog
    .getByRole("listbox", { name: "Versions" })
    .getByRole("option")
    .last()
    .click();
  await dialog.getByRole("button", { name: "Restore to draft" }).click();
  await expect(
    page.getByText("2 files replaced since show as their replacements"),
  ).toBeVisible();
  await expect(page.getByText("been deleted")).toHaveCount(0);
});

test("Admin → Pages shows a page's latest versions and opens its history", async ({
  page,
}) => {
  await stubHistory(page);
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
  await page.goto("/admin/pages?selected=page_pricing");
  const recent = page.getByRole("list", { name: "Recent versions" });
  await expect(recent.getByRole("listitem")).toHaveCount(3);
  await expect(recent.getByRole("listitem").first()).toContainText("Live");

  await recent.getByRole("button", { name: /Version 2/ }).click();
  const dialog = page.getByRole("dialog", { name: "History" });
  await expect(dialog).toBeVisible();
  await expect(page).toHaveURL(/version=version_2/);
  await expect(
    dialog.getByRole("region", { name: "Version 2 compared with the draft" }),
  ).toBeVisible();

  // The list sits beside the versions on wide screens; arrow keys move
  // through it.
  if (test.info().project.name === "desktop") {
    const option = dialog.getByRole("option", { name: /Version 2/ });
    await expect(option).toHaveAttribute("aria-selected", "true");
    await option.focus();
    await page.keyboard.press("ArrowDown");
    await expect(page).toHaveURL(/version=version_1/);
  }

  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(page).not.toHaveURL(/history=/);
  await expect(page).toHaveURL(/selected=page_pricing/);
});
