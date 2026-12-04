import { type Page as BrowserPage, expect, test } from "@playwright/test";
import {
  type ComparePageSideData,
  type CompareShare,
  defaultSiteStyles,
  type Page,
  type PageContent,
  type PageEdit,
  type PagePreviewLink,
  type PublicProduct,
  type SiteStylesState,
  starterPageContent,
  storePageSlugs,
} from "@repo/contracts";
import { expectControlsApart } from "./layout";
import { stubShell } from "./shell";

// Compare's other sources (PRD 110, part B): an experiment's variant against
// its control, an agent's suggested edit against the draft, a compare shared
// with a link someone signed out opens, and on a local checkout a component
// against the same one on main. Part C: a header test drawn on a real page,
// and a product test's sides showing its product. The API is stubbed; who may read or share a
// side, what each side holds and what a link can't be made to show are
// tested against a database in
// apps/server/tests/integration/compare-sources.test.ts.
const now = "2026-12-03T10:00:00.000Z";
const day = 24 * 60 * 60_000;
const later = (ms: number) => new Date(Date.now() + ms).toISOString();
const token = "tok_Cmp7mXc2LkR4pZt8NwYb3HsJd6FgUaVo1iKlEr5Cqx";
const errors = new WeakMap<BrowserPage, string[]>();

function contentWith(heading: string): PageContent {
  const content = structuredClone(starterPageContent(heading));
  (content.ROOT as { props: object }).props = {
    background: "#ffffff",
    color: "#111111",
    nav: "light",
  };
  return content;
}

const draftPage: Page = {
  id: "page_pricing",
  slug: "pricing",
  title: "Pricing and plans",
  status: "published",
  hasUnpublishedChanges: true,
  publishedAt: now,
  updatedAt: now,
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
  content: contentWith("Simple pricing"),
};

const side = (
  kind: ComparePageSideData["kind"],
  heading: string,
): ComparePageSideData => ({
  kind,
  page: {
    slug: "pricing",
    title: "Pricing",
    description: "",
    content: contentWith(heading),
    publishedAt: now,
    noindex: true,
  },
  header: null,
  footer: null,
  styles: defaultSiteStyles,
});
const sides: Record<string, ComparePageSideData> = {
  draft: side("draft", "Simple pricing"),
  live: side("live", "Plans for teams"),
  "e.edit_1": side("proposal", "Plans for growing teams"),
  "x.exp_1.a": side("variant", "Plans for teams"),
  "x.exp_1.b": side("variant", "Pricing, simply"),
};

const experiment = {
  id: "exp_1",
  name: "Shorter headline",
  kind: "page",
  status: "running",
  allocation: "split",
  goal: { type: "click", value: "/sign-up" },
  pageId: draftPage.id,
  pageSlug: "pricing",
  pageTitle: "Pricing",
  variantCount: 2,
  visitors: 640,
  conversions: 58,
  winnerVariantId: null,
  startedAt: now,
  endedAt: null,
  startsAt: null,
  endsAt: null,
  createdAt: now,
  updatedAt: now,
  hypothesis: "",
  variants: [
    { id: "var_a", key: "a", name: "Control", weight: 50, content: null },
    {
      id: "var_b",
      key: "b",
      name: "Shorter headline",
      weight: 50,
      content: contentWith("Pricing, simply"),
    },
  ],
};

const edit: PageEdit = {
  id: "edit_1",
  pageId: draftPage.id,
  page: { title: "Pricing", slug: "pricing", path: "/pricing" },
  note: "Names the Team plan and says who it's for.",
  status: "pending",
  baseUpdatedAt: now,
  stale: false,
  fields: [
    {
      key: "heading:text",
      label: "Hero heading",
      sectionId: "hero",
      sectionLabel: "Hero",
      before: "Simple pricing",
      text: "Plans for growing teams",
      current: "Simple pricing",
      status: "pending",
    },
  ],
  user: { id: "agent", name: "Claude Code", email: "agent@example.com" },
  decidedBy: null,
  decidedAt: null,
  createdAt: now,
  updatedAt: now,
};

function session(role: string | null) {
  return role
    ? {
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
          role,
          createdAt: now,
          updatedAt: now,
        },
      }
    : null;
}

test.beforeEach(async ({ page }) => {
  const seen: string[] = [];
  errors.set(page, seen);
  page.on("pageerror", (error) => {
    // WebKit reports a fetch cut short, by a navigation or a frame going
    // away, as an access-control failure; it isn't one.
    if (!error.message.endsWith("due to access control checks."))
      seen.push(error.message);
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
});
test.afterEach(async ({ page }) => {
  expect(errors.get(page) ?? []).toEqual([]);
});

/** Signed in, with the page, its sides, its experiment and its edit. */
async function stubAdmin(page: BrowserPage, role = "admin") {
  await stubShell(page);
  // Every frame runs the app and asks too: the routes cover them as well.
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ json: session(role) }),
  );
  await page.route("**/api/admin/site/styles", (route) =>
    route.fulfill({
      json: {
        draft: defaultSiteStyles,
        published: defaultSiteStyles,
        changed: false,
        publishedAt: now,
        updatedAt: now,
      } satisfies SiteStylesState,
    }),
  );
  await page.route("**/api/admin/pages", (route) =>
    route.fulfill({ json: { pages: [draftPage], folderPasswords: [] } }),
  );
  await page.route("**/api/admin/pages/page_pricing", (route) =>
    route.fulfill({ json: draftPage }),
  );
  await page.route("**/api/admin/pages/page_pricing/versions", (route) =>
    route.fulfill({ json: { versions: [], keep: 100 } }),
  );
  await page.route("**/api/admin/experiments/exp_1", (route) =>
    route.fulfill({ json: experiment }),
  );
  await page.route("**/api/admin/compare/pages/page_pricing/*", (route) => {
    const found = sides[route.request().url().split("/").at(-1) ?? ""];
    return found
      ? route.fulfill({ json: found })
      : route.fulfill({
          status: 404,
          json: { error: { message: "That side doesn't exist" } },
        });
  });
  // What the page editor reads besides the page.
  await page.route("**/api/admin/site/languages", (route) =>
    route.fulfill({
      json: { defaultLanguage: "en", languages: [], updatedAt: null },
    }),
  );
  await page.route("**/api/admin/page-edits?*", (route) =>
    route.fulfill({ json: { edits: [edit], pending: 1 } }),
  );
  await page.route("**/api/admin/page-rules?*", (route) =>
    route.fulfill({ json: { rules: [] } }),
  );
  await page.route("**/api/admin/page-templates", (route) =>
    route.fulfill({ json: { templates: [] } }),
  );
  await page.route("**/api/admin/pages/*/translations", (route) =>
    route.fulfill({ json: { translations: [] } }),
  );
}

/** The share link the stubbed API answers, signed out. */
async function stubShare(page: BrowserPage) {
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ contentType: "application/json", body: "null" }),
  );
  await page.route(`**/api/preview/compare/${token}`, (route) =>
    route.fulfill({
      json: {
        title: "Pricing and plans",
        before: { kind: "live", label: "Live" },
        after: { kind: "draft", label: "Draft" },
        expiresAt: later(6 * day),
        dark: false,
      } satisfies CompareShare,
    }),
  );
  for (const [slot, data] of [
    ["before", sides.live],
    ["after", sides.draft],
  ] as const)
    await page.route(`**/api/preview/compare/${token}/${slot}`, (route) =>
      route.fulfill({ json: data }),
    );
}

const box = (page: BrowserPage, which: "before" | "after") =>
  page.locator(`[data-compare-box="${which}"]`);
/** Both sides drawn; named, it's those sides' frames that are waited for. */
async function ready(
  page: BrowserPage,
  sides: { before?: string; after?: string } = {},
) {
  const booted = { timeout: 15_000 };
  for (const which of ["before", "after"] as const) {
    const label = sides[which];
    const title = `${which === "before" ? "Before" : "After"}: ${label}`;
    const shown = label
      ? box(page, which).filter({
          has: page.locator(`iframe[title="${title}"]`),
        })
      : box(page, which);
    await expect(shown).toHaveAttribute("data-status", "ready", booted);
  }
}

test("an experiment's variant compares with its control, named as the test names them", async ({
  page,
}) => {
  await stubAdmin(page);
  await page.goto(
    "/admin/design/compare?page=page_pricing&before=x.exp_1.a&after=x.exp_1.b",
  );
  await ready(page, { before: "Control", after: "Shorter headline" });
  await expect(
    page
      .frameLocator('iframe[title="Before: Control"]')
      .getByRole("heading", { level: 1, name: "Plans for teams" }),
  ).toBeVisible();
  await expect(
    page
      .frameLocator('iframe[title="After: Shorter headline"]')
      .getByRole("heading", { level: 1, name: "Pricing, simply" }),
  ).toBeVisible();

  // The picker offers the test's variants beside the draft and live.
  await page.getByRole("combobox", { name: "After" }).click();
  await expect(page.getByRole("option", { name: "Control" })).toBeVisible();
  await expect(
    page.getByRole("option", { name: "Shorter headline" }),
  ).toBeVisible();
  await page.getByRole("option", { name: "Draft" }).click();
  await expect(page).toHaveURL(/after=draft/);
  await ready(page, { after: "Draft" });
  await expect(
    page
      .frameLocator('iframe[title="After: Draft"]')
      .getByRole("heading", { level: 1, name: "Simple pricing" }),
  ).toBeVisible();
});

/** A test's variant drawn on a page, the header around it if it has one. */
function testSide(
  page: Pick<Page, "slug" | "title">,
  heading: string,
  header?: string,
): ComparePageSideData {
  const drawn = side("variant", heading);
  return {
    ...drawn,
    page: { ...drawn.page, slug: page.slug, title: page.title },
    header: header
      ? {
          slug: "site-header",
          title: "Header",
          description: "",
          content: contentWith(header),
          publishedAt: now,
          noindex: true,
        }
      : null,
  };
}

test("a header test opens on the home page, and draws on any page picked", async ({
  page,
}) => {
  await stubAdmin(page);
  const home: Page = {
    ...draftPage,
    id: "page_home",
    slug: "home",
    title: "Home",
  };
  const header: Page = {
    ...draftPage,
    id: "page_header",
    slug: "site-header",
    title: "Header",
  };
  const headerTest = {
    ...experiment,
    id: "exp_head",
    name: "Offer in the header",
    kind: "block",
    pageId: header.id,
    pageSlug: header.slug,
    pageTitle: header.title,
    variants: [
      {
        id: "var_ha",
        key: "a",
        name: "Header control",
        weight: 50,
        content: null,
      },
      {
        id: "var_hb",
        key: "b",
        name: "Header with offer",
        weight: 50,
        content: null,
      },
    ],
  };
  await page.route("**/api/admin/pages", (route) =>
    route.fulfill({
      json: { pages: [header, draftPage, home], folderPasswords: [] },
    }),
  );
  for (const each of [home, header]) {
    await page.route(`**/api/admin/pages/${each.id}`, (route) =>
      route.fulfill({ json: each }),
    );
    await page.route(`**/api/admin/pages/${each.id}/versions`, (route) =>
      route.fulfill({ json: { versions: [], keep: 100 } }),
    );
  }
  await page.route("**/api/admin/experiments/exp_head", (route) =>
    route.fulfill({ json: headerTest }),
  );
  // Each variant's header, around whichever page it's drawn on.
  const headers: Record<string, string> = {
    "x.exp_head.a": "Header control",
    "x.exp_head.b": "Header with offer",
  };
  const asked: string[] = [];
  for (const [shown, heading] of [
    [home, "Welcome home"],
    [draftPage, "Plans for teams"],
    [header, ""],
  ] as const)
    await page.route(`**/api/admin/compare/pages/${shown.id}/*`, (route) => {
      const key = route.request().url().split("/").at(-1) ?? "";
      asked.push(`${shown.id}/${key}`);
      return route.fulfill({ json: testSide(shown, heading, headers[key]) });
    });

  await page.goto(
    "/admin/design/compare?page=page_header&before=x.exp_head.a&after=x.exp_head.b",
  );
  // Never drawn on the header alone: the home page, with the header round it.
  await expect(page).toHaveURL(/page=page_home/);
  await ready(page, { before: "Header control", after: "Header with offer" });
  const after = page.frameLocator('iframe[title="After: Header with offer"]');
  await expect(
    after.getByRole("heading", { level: 1, name: "Header with offer" }),
  ).toBeVisible();
  await expect(
    after.getByRole("heading", { level: 1, name: "Welcome home" }),
  ).toBeVisible();
  expect(asked.filter((each) => each.startsWith("page_header/"))).toEqual([]);

  // Any published page that isn't a part, the home page first.
  const picker = page.getByRole("combobox", { name: "Page it's drawn on" });
  await expect(picker).toHaveText("Home");
  await picker.click();
  await expect(page.getByRole("option")).toHaveText([
    "Home",
    "Pricing and plans",
  ]);
  await page.getByRole("option", { name: "Pricing and plans" }).click();
  await expect(page).toHaveURL(/page=page_pricing/);
  await expect(page).toHaveURL(/before=x\.exp_head\.a/);
  await ready(page, { after: "Header with offer" });
  await expect(
    page
      .frameLocator('iframe[title="After: Header with offer"]')
      .getByRole("heading", { level: 1, name: "Plans for teams" }),
  ).toBeVisible();
});

test("a product test's sides show the product it's tested on", async ({
  page,
}) => {
  await stubAdmin(page);
  const productPage: Page = {
    ...draftPage,
    id: "page_product",
    slug: storePageSlugs.product,
    title: "Product",
  };
  const shoe: PublicProduct = {
    id: "p_shoe",
    slug: "trail-shoe",
    title: "Trail shoe",
    description: "Grips in mud.",
    kind: "physical",
    status: "active",
    media: [],
    price: 9000,
    compareAtPrice: null,
    options: [],
    variants: [
      {
        id: "v_shoe",
        options: [],
        sku: "SHOE-1",
        price: null,
        compareAtPrice: null,
        image: null,
        available: true,
        inStock: true,
        left: null,
      },
    ],
    tags: [],
    seoTitle: "",
    seoDescription: "",
    shareImage: "",
    sellWhenOut: false,
    categories: [],
    updatedAt: now,
  };
  const productTest = {
    ...experiment,
    id: "exp_shoe",
    name: "Shoe story",
    pageId: productPage.id,
    pageSlug: productPage.slug,
    pageTitle: productPage.title,
    productId: shoe.id,
  };
  // The Product page: a heading, then the product's details.
  const content = (heading: string) => {
    const tree = contentWith(heading) as Record<
      string,
      Record<string, unknown> & { nodes: string[] }
    >;
    tree.ROOT?.nodes.push("details");
    tree.details = {
      type: { resolvedName: "ProductDetails" },
      isCanvas: false,
      props: {},
      displayName: "ProductDetails",
      custom: {},
      hidden: false,
      nodes: [],
      linkedNodes: {},
      parent: "ROOT",
    };
    return tree as unknown as PageContent;
  };
  await page.route(`**/api/admin/pages/${productPage.id}`, (route) =>
    route.fulfill({ json: productPage }),
  );
  await page.route(`**/api/admin/pages/${productPage.id}/versions`, (route) =>
    route.fulfill({ json: { versions: [], keep: 100 } }),
  );
  await page.route("**/api/admin/experiments/exp_shoe", (route) =>
    route.fulfill({ json: productTest }),
  );
  await page.route(
    `**/api/admin/compare/pages/${productPage.id}/*`,
    (route) => {
      const key = route.request().url().split("/").at(-1) ?? "";
      const drawn = testSide(
        productPage,
        key.endsWith(".b") ? "Built for mud" : "Every product",
      );
      return route.fulfill({
        json: {
          ...drawn,
          page: { ...drawn.page, content: content(drawn.page.title) },
          store: {
            kind: "product",
            currency: "GBP",
            pricesIncludeTax: true,
            product: shoe,
          },
        } satisfies ComparePageSideData,
      });
    },
  );

  await page.goto(
    "/admin/design/compare?page=page_product&before=x.exp_shoe.a&after=x.exp_shoe.b",
  );
  await ready(page, { before: "Control", after: "Shorter headline" });
  for (const title of ["Before: Control", "After: Shorter headline"])
    await expect(
      page
        .frameLocator(`iframe[title="${title}"]`)
        .getByRole("heading", { name: "Trail shoe" }),
    ).toBeVisible();
});

test("a suggested edit opens from its review, over the draft", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "The editor's phone layout has its own tests");
  await stubAdmin(page);
  await page.goto("/admin/pages/page_pricing/edit");
  const review = page.getByRole("region", { name: "Suggested edits" });
  await expect(review).toBeVisible();
  await review.getByRole("button", { name: "Compare with the draft" }).click();

  await expect(page).toHaveURL(/\/admin\/design\/compare\?/);
  await expect(page).toHaveURL(/before=draft/);
  await expect(page).toHaveURL(/after=e\.edit_1/);
  await ready(page, { before: "Draft", after: "Suggested edit" });
  await expect(
    page
      .frameLocator('iframe[title="After: Suggested edit"]')
      .getByRole("heading", { level: 1, name: "Plans for growing teams" }),
  ).toBeVisible();
  await expect(page.getByRole("combobox", { name: "After" })).toHaveText(
    /Suggested edit/,
  );
});

test("a compare is shared with a link that names how it's shown and never which sides", async ({
  page,
}) => {
  await stubAdmin(page);
  let links: PagePreviewLink[] = [];
  const sent: unknown[] = [];
  await page.route("**/api/admin/pages/page_pricing/preview-links", (route) =>
    route.fulfill({ json: { links, limit: 20 } }),
  );
  await page.route("**/api/admin/compare/pages/page_pricing/links", (route) => {
    const body = route.request().postDataJSON() as {
      before: string;
      after: string;
      expiresInDays: number;
    };
    sent.push(body);
    const link: PagePreviewLink = {
      id: "link_1",
      createdAt: later(0),
      expiresAt: later(body.expiresInDays * day),
      createdBy: { id: "user_e2e", name: "Grace" },
      compare: { before: body.before, after: body.after },
    };
    links = [link];
    return route.fulfill({
      status: 201,
      json: { link, token, path: `/preview/compare/${token}` },
    });
  });
  await page.goto(
    "/admin/design/compare?page=page_pricing&before=live&after=draft&mode=overlay&width=768",
  );
  await ready(page);
  await page.getByRole("button", { name: "Share" }).click();
  const dialog = page.getByRole("dialog", { name: "Share this compare" });
  await expect(dialog).toContainText("Live and Draft");
  await dialog.getByRole("radio", { name: "30 days" }).click();
  await dialog.getByRole("button", { name: "Create link" }).click();

  const field = dialog.getByRole("textbox", { name: "Compare link" });
  await expect(field).toHaveValue(new RegExp(`/preview/compare/${token}\\?`));
  const address = new URL(await field.inputValue());
  expect(address.searchParams.get("mode")).toBe("overlay");
  expect(address.searchParams.get("width")).toBe("768");
  for (const name of ["page", "before", "after"])
    expect(address.searchParams.has(name)).toBe(false);
  expect(sent).toEqual([{ before: "live", after: "draft", expiresInDays: 30 }]);
  const live = dialog.getByRole("list", { name: "Live preview links" });
  await expect(live).toContainText("Compare");
  await expect(live).toContainText("Expires in 30 days");
});

test("the demo account looks, but has no Share", async ({ page }) => {
  await stubAdmin(page, "viewer");
  await page.goto(
    "/admin/design/compare?page=page_pricing&before=live&after=draft",
  );
  await ready(page);
  await expect(
    page.getByRole("button", { name: "Swap before and after" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Share" })).toHaveCount(0);
});

test("a shared compare opens signed out, shows its two sides only, and records nothing", async ({
  page,
  isMobile,
}) => {
  await stubShare(page);
  const asked: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname.startsWith("/api/")) asked.push(url.pathname);
  });
  // Someone added sides to the address: the link decides them, not it.
  await page.goto(`/preview/compare/${token}?before=v.version_1&page=other`);
  await expect(page).toHaveURL(isMobile ? /mode=slider/ : /mode=side/);
  await expect(page).toHaveURL(isMobile ? /width=390/ : /width=1280/);
  await ready(page, { before: "Live", after: "Draft" });
  await expect(page.getByRole("heading", { name: /Compare/ })).toBeVisible();
  await expect(
    page
      .frameLocator('iframe[title="Before: Live"]')
      .getByRole("heading", { level: 1, name: "Plans for teams" }),
  ).toBeVisible();
  await expect(
    page
      .frameLocator('iframe[title="After: Draft"]')
      .getByRole("heading", { level: 1, name: "Simple pricing" }),
  ).toBeVisible();
  await expect(
    page.locator('meta[name="robots"][content*="noindex"]'),
  ).not.toHaveCount(0);

  // How they're shown changes; which they are doesn't.
  await page.keyboard.press("3");
  await expect(page).toHaveURL(/mode=overlay/);
  await expect(page).not.toHaveURL(/before=|after=|page=/);
  await expect(page.getByRole("combobox", { name: "Before" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Share" })).toHaveCount(0);

  // Only the link's own reads: nothing of the admin's, and nothing tracked.
  expect(asked.filter((path) => path.startsWith("/api/admin/"))).toEqual([]);
  expect(
    asked.filter(
      (path) =>
        path === "/api/events" ||
        path === "/api/vitals" ||
        path.startsWith("/api/experiments/"),
    ),
  ).toEqual([]);
  expect(asked).toContain(`/api/preview/compare/${token}/before`);
  expect(asked).toContain(`/api/preview/compare/${token}/after`);

  if (isMobile) {
    const overflowsSideways = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(overflowsSideways).toBe(false);
    await expectControlsApart(page.locator("header[data-slot=top-bar]"));
  }
});

test("a shared compare that's expired, turned off or wrong says so", async ({
  page,
}) => {
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ contentType: "application/json", body: "null" }),
  );
  const answers: Record<string, [number, string, string, string]> = {
    expired: [
      410,
      "PREVIEW_EXPIRED",
      "This preview link has expired.",
      "This preview has expired",
    ],
    revoked: [
      410,
      "PREVIEW_REVOKED",
      "This preview link was revoked.",
      "This preview link was turned off",
    ],
    unknown: [
      404,
      "PREVIEW_NOT_FOUND",
      "No preview at that link.",
      "This preview link doesn't work",
    ],
  };
  for (const [name, [status, code, message]] of Object.entries(answers))
    await page.route(`**/api/preview/compare/${name}`, (route) =>
      route.fulfill({ status, json: { error: { code, message } } }),
    );
  for (const [name, [, , , title]] of Object.entries(answers)) {
    await page.goto(`/preview/compare/${name}`);
    await expect(page.getByRole("heading", { name: title })).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Go to the site" }),
    ).toBeVisible();
  }
});

test("on a local checkout, a component compares with main once main is built", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "The workshop's phone layout has its own tests");
  await stubAdmin(page);
  await page.route("**/api/admin/design/manifest", (route) =>
    route.fulfill({ status: 503, json: { error: "No design manifest" } }),
  );
  let built = false;
  await page.route("**/api/admin/design/main", (route) =>
    built
      ? route.fulfill({
          json: { ref: "origin/main", sha: "509f9c08aa11", builtAt: now },
        })
      : route.fulfill({
          status: 404,
          json: {
            error: {
              message:
                "Main isn't built on this machine. Run pnpm design:main, then try again.",
            },
          },
        }),
  );
  // Main's workshop frame, as the build would draw it: it says its size.
  await page.route("**/api/admin/design/main/frame?*", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><html><body><main><button>Main's button</button></main><script>parent.postMessage({ source: "workshop", type: "size", height: 120 }, location.origin);</script></body></html>`,
    }),
  );

  // Until main is built, the component's view offers nothing, and the
  // address says how to build it.
  await page.goto("/admin/design/c/ui:Button");
  await expect(page.getByRole("heading", { name: "Button" })).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Compare with main" }),
  ).toHaveCount(0);
  await page.goto("/admin/design/compare?component=ui:Button");
  await expect(
    page.getByRole("heading", { name: "Main isn't built on this machine" }),
  ).toBeVisible();
  await expect(page.getByText("pnpm design:main")).toBeVisible();

  built = true;
  await page.getByRole("button", { name: "Try again" }).click();
  await ready(page, { before: "main · 509f9c0", after: "This branch" });
  await expect(
    page
      .frameLocator('iframe[title="Before: main · 509f9c0"]')
      .getByRole("button", { name: "Main's button" }),
  ).toBeVisible();

  // Once it's built, the component's view links to it.
  await page.goto("/admin/design/c/ui:Button");
  await expect(
    page.getByRole("link", { name: "Compare with main" }),
  ).toHaveAttribute("href", "/admin/design/compare?component=ui%3AButton");
});
