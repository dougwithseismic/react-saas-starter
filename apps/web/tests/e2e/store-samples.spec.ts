import { type Page as BrowserPage, expect, test } from "@playwright/test";
import {
  type AdminProductRow,
  fitForBusinessChapters,
  type ProductList,
  type PublicProduct,
  priceRange,
  productInputSchema,
  productSummary,
  type SampleProduct,
  type SiteStore,
  type StoreOverview,
  type StoreSamplesRemoved,
  siteTemplate,
  storeLimits,
  storePageSlugs,
  storeSettingsDefaults,
  templateContent,
  templateStore,
  variantInStock,
} from "@repo/contracts";
import { stubShell } from "./shell";

// The site template's sample store (PRD 98, part A), as a visitor and an
// admin see it: /shop with the samples in it, Fit for Business with its
// three editions, their prices and contents, the tee's sold-out Bone XXL,
// and Admin → Store's Sample badges and Remove sample products. The data is
// the template's own, shaped as the server would send it; the API is
// stubbed. Installing, the site patch and removal are tested against a
// database in apps/server.
const now = new Date().toISOString();
const errorsOf = new WeakMap<BrowserPage, string[]>();
test.beforeEach(async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 375, height: 812 });
  const errors: string[] = [];
  errorsOf.set(page, errors);
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (
      message.type() === "error" &&
      !message.text().startsWith("Failed to load resource:")
    )
      errors.push(message.text());
  });
});
test.afterEach(async ({ page }) => {
  expect(errorsOf.get(page) ?? []).toEqual([]);
});

/** A sample as the pages API sends it. */
function publicSample(found: SampleProduct): PublicProduct {
  const input = productInputSchema.parse(found.input);
  const inCategories = templateStore.categories.filter((category) =>
    category.input.productIds.includes(found.id),
  );
  return {
    id: found.id,
    slug: input.slug,
    title: input.title,
    description: input.description,
    kind: input.kind,
    status: input.status,
    media: input.media,
    price: input.price,
    compareAtPrice: input.compareAtPrice,
    options: input.options,
    variants: input.variants.map((variant, index) => ({
      id: found.input.variants[index]?.id ?? `v_${index}`,
      options: variant.options,
      sku: variant.sku,
      price: variant.price,
      compareAtPrice: variant.compareAtPrice,
      image: variant.image || null,
      available: variant.available,
      inStock: variantInStock(input, variant),
      left:
        input.trackStock && variant.stock <= storeLimits.lowStock
          ? variant.stock
          : null,
    })),
    tags: input.tags,
    seoTitle: input.seoTitle,
    seoDescription: input.seoDescription,
    shareImage: input.shareImage,
    sellWhenOut: input.sellWhenOut,
    // Under a parent first, as the server sorts them for the trail.
    categories: inCategories
      .sort((a, b) => Number(!!b.input.parentId) - Number(!!a.input.parentId))
      .map((category) => {
        const parent = templateStore.categories.find(
          (each) => each.id === category.input.parentId,
        );
        return {
          id: category.id,
          slug: category.input.slug,
          title: category.input.title,
          parent: parent
            ? { slug: parent.input.slug, title: parent.input.title }
            : null,
        };
      }),
    updatedAt: now,
  };
}

const active = templateStore.products
  .filter((product) => product.input.status === "active")
  .map(publicSample);

function stored(slug: string) {
  const page = siteTemplate.find((entry) => entry.slug === slug);
  if (!page) throw new Error(`No template page ${slug}`);
  return {
    slug: page.slug,
    title: page.title,
    description: page.description,
    content: templateContent(page),
    publishedAt: now,
  };
}

/** A visitor's stubbed site, its store pages and the store's lists. */
async function visit(page: BrowserPage) {
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ contentType: "application/json", body: "null" }),
  );
  await page.route("**/api/site/consent", (route) =>
    route.fulfill({ json: { mode: "off", regional: false, required: false } }),
  );
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) => {
      const path = new URL(route.request().url()).searchParams.get("path");
      const base = { header: null, footer: null, experiments: [] };
      // As the pages API sends it on a site without Stripe's keys: checkout
      // off, so the product page asks nothing more and shows no buttons.
      const store = {
        currency: "GBP",
        pricesIncludeTax: true,
        checkout: false,
      };
      if (path === "/shop")
        return route.fulfill({
          json: {
            ...base,
            page: stored(storePageSlugs.category),
            path,
            store: { ...store, kind: "category", category: null },
          },
        });
      const product = active.find((each) => path === `/products/${each.slug}`);
      if (product)
        return route.fulfill({
          json: {
            ...base,
            page: stored(storePageSlugs.product),
            path,
            store: {
              ...store,
              kind: "product",
              product,
            } satisfies SiteStore,
          },
        });
      return route.fulfill({ status: 404, json: { error: "Not found" } });
    },
  );
  await page.route(
    (url) => url.pathname === "/api/store/products",
    (route) => {
      const params = new URL(route.request().url()).searchParams;
      const exclude = params.get("exclude");
      const limit = Number(params.get("limit") ?? 12);
      const items = active
        .filter((product) => product.id !== exclude)
        .map((product) => productSummary(product, product.variants));
      const list: ProductList = {
        currency: "GBP",
        items: items.slice(0, limit),
        total: items.length,
        next: items.length > limit ? limit : null,
        sort: "newest",
        facets: { options: [], price: { min: 900, max: 14900 } },
      };
      return route.fulfill({ json: list });
    },
  );
  await page.route(
    (url) => url.pathname === "/api/store/categories",
    (route) =>
      route.fulfill({
        json: {
          categories: templateStore.categories
            .filter((category) => !category.input.parentId)
            .map((category) => ({
              id: category.id,
              slug: category.input.slug,
              title: category.input.title,
              description: category.input.description ?? "",
              image: category.input.image ?? "",
              parentId: null,
              count: category.input.productIds.length,
            })),
        },
      }),
  );
}

const noSideScroll = (page: BrowserPage) =>
  page.evaluate(
    () => document.documentElement.scrollWidth <= window.innerWidth,
  );

test("a visitor shops the samples: Fit for Business's editions and contents, and the tee's sold-out Bone XXL", async ({
  page,
}) => {
  await visit(page);
  await page.goto("/shop");
  await expect(
    page.getByRole("heading", { level: 1, name: "Shop" }),
  ).toBeVisible();
  const cards = page.locator(".st-grid .st-card");
  await expect(cards).toHaveCount(active.length);
  const flagship = cards.filter({ hasText: "Fit for Business: grow" });
  await expect(flagship).toContainText("From £29.00");
  await expect(cards.filter({ hasText: "‘Ship it’ mug" })).toContainText(
    "Sold out",
  );
  // Every card fills its column, so the covers line up.
  const widths = await cards.evaluateAll((all) =>
    all
      .slice(0, 3)
      .map((card) => Math.round(card.getBoundingClientRect().width)),
  );
  expect(new Set(widths).size).toBe(1);
  // A visitor never sees that they're samples.
  await expect(page.getByText("Sample", { exact: true })).toHaveCount(0);
  expect(await noSideScroll(page)).toBe(true);

  // Fit for Business: the cover, each edition with its price, the
  // bundle's "was" price, and the contents.
  await flagship.click();
  await expect(page).toHaveURL(/\/products\/fit-for-business$/);
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "Fit for Business: grow a company that’s worth more every year",
    }),
  ).toBeVisible();
  await expect(page.locator(".st-stage img")).toHaveAttribute(
    "alt",
    /^Fit for Business standing against a wall/,
  );
  const crumbs = page.getByRole("navigation", { name: "Breadcrumb" });
  await expect(crumbs.getByRole("link")).toHaveText(["Home", "Shop", "Guides"]);
  const edition = page.getByRole("group", { name: /^Edition/ });
  await expect(edition.getByRole("radio")).toHaveCount(3);
  await expect(
    edition.getByRole("radio", { name: "Guide, £29.00", exact: true }),
  ).toBeChecked();
  await expect(
    edition.getByRole("radio", {
      name: "Guide + workbook, £49.00, was £58.00",
    }),
  ).toBeVisible();
  await expect(
    edition.getByRole("radio", {
      name: "Team licence, up to 10 people, £149.00",
    }),
  ).toBeVisible();
  // A download has no quantity and isn't "in stock".
  await expect(page.getByLabel("Quantity")).toHaveCount(0);
  await expect(page.locator(".st-stock")).toHaveCount(0);
  await edition
    .getByRole("radio", { name: "Guide + workbook, £49.00, was £58.00" })
    .check();
  await expect(page).toHaveURL(/variant=sample_variant_fit_for_business_2/);
  const price = page.locator(".st-info .st-price").first();
  await expect(price).toContainText("£49.00");
  await expect(price).toContainText("£58.00");
  await expect(page.getByRole("heading", { name: "Contents" })).toBeVisible();
  for (const chapter of fitForBusinessChapters)
    await expect(page.getByText(chapter, { exact: true })).toBeVisible();
  for (const image of await page.locator("main img").all())
    expect(await image.getAttribute("alt")).not.toBeNull();
  expect(await noSideScroll(page)).toBe(true);

  // The tee: Bone in XXL has sold out.
  await page.goto("/products/default-alive-tee");
  await expect(
    page.getByRole("heading", { level: 1, name: "‘Default alive’ tee" }),
  ).toBeVisible();
  await page
    .getByRole("group", { name: /^Colour/ })
    .getByRole("radio", { name: "Bone", exact: true })
    .check();
  const size = page.getByRole("group", { name: /^Size/ });
  await expect(
    size.getByRole("radio", { name: "XXL, sold out" }),
  ).toBeEnabled();
  await size.getByRole("radio", { name: "XXL, sold out" }).check();
  await expect(page).toHaveURL(/variant=sample_variant_default_alive_tee_12/);
  await expect(page.locator(".st-stock")).toHaveText("Sold out");
  expect(await noSideScroll(page)).toBe(true);
});

async function signedIn(page: BrowserPage, role: "admin" | "viewer") {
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
          role,
          createdAt: now,
          updatedAt: now,
        },
      },
    }),
  );
  await page.route("**/api/admin/overview", (route) =>
    route.fulfill({
      json: {
        users: 1,
        admins: 1,
        newUsers30d: 1,
        organisations: 0,
        activeSubscriptions: 0,
        pastDueSubscriptions: 0,
        affiliates: 0,
        pendingApplications: 0,
        pages: 45,
        publishedPages: 45,
      },
    }),
  );
}

/** Admin → Store's rows for the samples, each marked as one. */
const sampleRows: AdminProductRow[] = templateStore.products.map((found) => {
  const input = productInputSchema.parse(found.input);
  const range = priceRange(input, input.variants);
  return {
    id: found.id,
    title: input.title,
    slug: input.slug,
    status: input.status,
    kind: input.kind,
    cover: input.media[0]?.src ?? null,
    minPrice: range?.min ?? input.price,
    maxPrice: range?.max ?? input.price,
    variants: input.variants.length,
    stock: input.trackStock
      ? input.variants.reduce((sum, variant) => sum + variant.stock, 0)
      : null,
    issues: [],
    updatedAt: now,
    sample: true,
  };
});

/** The store's admin API with the samples in it, until they're removed. */
async function stubSamples(page: BrowserPage) {
  const removals: string[] = [];
  let removed = false;
  const overview = (): StoreOverview => ({
    settings: { ...storeSettingsDefaults, currency: "GBP" },
    pages: [
      { kind: "product", slug: "store/product", id: "page_p", published: true },
      {
        kind: "category",
        slug: "store/category",
        id: "page_c",
        published: true,
      },
    ],
    counts: removed
      ? { products: 0, active: 0, categories: 0 }
      : { products: 12, active: 11, categories: 5 },
    shadowingPages: [],
    samples: removed
      ? { products: 0, categories: 0 }
      : { products: 12, categories: 5 },
  });
  await page.route("**/api/admin/store", (route) =>
    route.fulfill({ json: overview() }),
  );
  await page.route(
    (url) => url.pathname === "/api/admin/store/products",
    (route) => {
      const items = removed ? [] : sampleRows;
      const tally = (status: string) =>
        items.filter((row) => row.status === status).length;
      return route.fulfill({
        json: {
          items,
          total: items.length,
          pageSize: 25,
          counts: {
            all: items.length,
            draft: tally("draft"),
            active: tally("active"),
            archived: tally("archived"),
          },
        },
      });
    },
  );
  await page.route("**/api/admin/store/samples", (route) => {
    removals.push(route.request().method());
    removed = true;
    const result: StoreSamplesRemoved = {
      removed: { products: 12, categories: 5 },
      kept: { products: 0, categories: 0 },
    };
    return route.fulfill({ json: result });
  });
  return removals;
}

test("an admin sees the samples badged and removes them all, after a confirmation", async ({
  page,
}) => {
  await signedIn(page, "admin");
  const removals = await stubSamples(page);
  await page.goto("/admin/store");
  const notice = page.getByRole("status").filter({
    hasText: "Your store has sample products",
  });
  await expect(notice).toContainText("12 products and 5 categories");
  const table = page.getByRole("table");
  await expect(table.getByText("Sample", { exact: true })).toHaveCount(12);
  const draft = table
    .getByRole("row")
    .filter({ hasText: "The Hiring Handbook" });
  await expect(draft).toContainText("Draft");
  expect(await noSideScroll(page)).toBe(true);

  // It asks first, with the count; Cancel removes nothing.
  await notice.getByRole("button", { name: "Remove sample products" }).click();
  const dialog = page.getByRole("alertdialog", {
    name: "Remove 12 sample products?",
  });
  await expect(dialog).toContainText("12 products and 5 categories");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  expect(removals).toEqual([]);

  await notice.getByRole("button", { name: "Remove sample products" }).click();
  await dialog.getByRole("button", { name: "Remove sample products" }).click();
  await expect(
    page.getByText("Removed 12 products and 5 categories"),
  ).toBeVisible();
  expect(removals).toEqual(["DELETE"]);
  await expect(notice).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "Sell products on your site" }),
  ).toBeVisible();
});

test("a viewer sees the samples note without the button", async ({ page }) => {
  await signedIn(page, "viewer");
  await stubSamples(page);
  await page.goto("/admin/store");
  const notice = page.getByRole("status").filter({
    hasText: "Your store has sample products",
  });
  await expect(notice).toBeVisible();
  await expect(
    notice.getByRole("button", { name: "Remove sample products" }),
  ).toHaveCount(0);
});
