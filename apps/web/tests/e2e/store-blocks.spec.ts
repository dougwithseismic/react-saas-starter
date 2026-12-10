import { type Page as BrowserPage, expect, test } from "@playwright/test";
import {
  formerHomePage,
  liveSummary,
  type ProductList,
  type ProductSummary,
  type PublicProduct,
  type SiteStore,
  siteTemplate,
  storePageSlugs,
  templateContent,
} from "@repo/contracts";

// The store's blocks as visitors use them (PRD 93, part A): the Product
// page, built from the product's blocks since PRD 156 part A1 (gallery and
// option pickers by keyboard, each combination's price, stock and image,
// sold out and not offered greyed out, nothing to buy while checkout is
// off), the grid of more from its category with Sale and Sold out badges, and a category page's grid with filters,
// sort and Load more. Nothing scrolls sideways on a 375px phone. The API is
// stubbed; what the server sends is tested against a database in
// apps/server, and the server render in ssr-store.test.tsx.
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

// The home page is the one before the Operator Stack look, which sites from
// earlier releases still have: its ProductGrid shows the shop's newest
// products (today's home links the shop with fixed cards).
function stored(slug: string) {
  const page =
    slug === "home"
      ? formerHomePage
      : siteTemplate.find((entry) => entry.slug === slug);
  if (!page) throw new Error(`No template page ${slug}`);
  return {
    slug: page.slug,
    title: page.title,
    description: page.description,
    content: templateContent(page),
    publishedAt: now,
  };
}

const variant = (
  id: string,
  options: string[],
  extra: Partial<PublicProduct["variants"][number]> = {},
): PublicProduct["variants"][number] => ({
  id,
  options,
  sku: `TEE-${id}`,
  price: null,
  compareAtPrice: null,
  image: null,
  available: true,
  inStock: true,
  left: null,
  ...extra,
});

const tee: PublicProduct = {
  id: "p_tee",
  slug: "linen-tee",
  title: "Linen tee",
  description: "Soft **linen**, cut loose.",
  kind: "physical",
  status: "active",
  media: [
    { src: "/site/desk.webp", alt: "The tee on a desk" },
    { src: "/site/lounge.webp", alt: "The tee in a lounge" },
    { src: "/site/corridor.webp", alt: "The tee in a corridor" },
  ],
  price: 2500,
  compareAtPrice: 3000,
  options: [
    { name: "Size", values: ["S", "M", "L"] },
    { name: "Colour", values: ["Sand", "Ink"] },
  ],
  variants: [
    variant("s-sand", ["S", "Sand"], { left: 3 }),
    variant("s-ink", ["S", "Ink"], { image: "/site/corridor.webp" }),
    // Above the product's compare-at price: no "was" price for it.
    variant("m-sand", ["M", "Sand"], {
      price: 3200,
      compareAtPrice: null,
      inStock: false,
      left: 0,
    }),
    variant("m-ink", ["M", "Ink"]),
    variant("l-sand", ["L", "Sand"], { available: false }),
    variant("l-ink", ["L", "Ink"], { available: false }),
  ],
  tags: [],
  seoTitle: "",
  seoDescription: "",
  shareImage: "",
  sellWhenOut: false,
  categories: [{ id: "c_tops", slug: "tops", title: "Tops", parent: null }],
  updatedAt: now,
};

const summary = (index: number, changes: Partial<ProductSummary> = {}) => ({
  id: `p_${index}`,
  slug: `product-${index}`,
  title: `Product ${index}`,
  images: [
    { src: "/site/desk.webp", alt: `Product ${index}` },
    { src: "/site/lounge.webp", alt: "" },
  ],
  price: 1000 + index * 100,
  maxPrice: null,
  compareAtPrice: null,
  soldOut: false,
  variantId: `v_${index}`,
  ...changes,
});

const catalogue: ProductSummary[] = Array.from({ length: 14 }, (_, index) =>
  summary(index + 1, {
    ...(index === 0 ? { compareAtPrice: 2000 } : {}),
    ...(index === 1 ? { soldOut: true } : {}),
  }),
);

/** The visitor's stubbed site and the store's public lists. */
async function visit(
  page: BrowserPage,
  { products = catalogue }: { products?: ProductSummary[] } = {},
) {
  const asked: URLSearchParams[] = [];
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
      if (path === "/")
        return route.fulfill({ json: { ...base, page: stored("home"), path } });
      if (path === "/products/linen-tee")
        return route.fulfill({
          json: {
            ...base,
            page: stored(storePageSlugs.product),
            path,
            store: {
              kind: "product",
              currency: "GBP",
              pricesIncludeTax: true,
              // No Stripe and no checkout preview, as the server says.
              checkout: false,
              checkoutPreview: false,
              product: tee,
            } satisfies SiteStore,
          },
        });
      if (path === "/shop/tops")
        return route.fulfill({
          json: {
            ...base,
            page: stored(storePageSlugs.category),
            path,
            store: {
              kind: "category",
              currency: "GBP",
              pricesIncludeTax: true,
              category: {
                id: "c_tops",
                slug: "tops",
                title: "Tops",
                description: "Shirts and tees for every day.",
                image: "",
                parentId: null,
                count: catalogue.length,
                seoTitle: "",
                seoDescription: "",
                sort: "manual",
                parent: null,
                children: [],
              },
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
      asked.push(params);
      const offset = Number(params.get("offset") ?? 0);
      const limit = Number(params.get("limit") ?? 12);
      let items = products;
      if (params.get("stock") === "in")
        items = items.filter((item) => !item.soldOut);
      if (params.get("sort") === "price-desc")
        items = [...items].sort((a, b) => (b.price ?? 0) - (a.price ?? 0));
      const page = items.slice(offset, offset + limit);
      const list: ProductList = {
        currency: "GBP",
        items: page,
        total: items.length,
        next: offset + limit < items.length ? offset + limit : null,
        sort: (params.get("sort") as ProductList["sort"]) ?? "manual",
        facets: {
          options: [{ name: "Size", values: ["S", "M", "L"] }],
          price: { min: 1100, max: 2400 },
        },
      };
      return route.fulfill({ json: list });
    },
  );
  return asked;
}

const noSideScroll = (page: BrowserPage) =>
  page.evaluate(
    () => document.documentElement.scrollWidth <= window.innerWidth,
  );

test("a product's page: gallery and options by keyboard, each combination's price and stock, nothing to buy while checkout is off", async ({
  page,
}) => {
  const asked = await visit(page);
  await page.goto("/products/linen-tee");
  await expect(
    page.getByRole("heading", { level: 1, name: "Linen tee" }),
  ).toBeVisible();
  await expect(page).toHaveTitle(/Linen tee/);
  const crumbs = page.locator("main nav").first();
  await expect(crumbs.getByRole("link")).toHaveText(["Home", "Shop", "Tops"]);
  await expect(crumbs.getByRole("link", { name: "Tops" })).toHaveAttribute(
    "href",
    "/shop/tops",
  );
  // The first combination on offer, its price under the product's sale.
  const price = page.locator(".st-piece-price");
  await expect(price).toContainText("£25.00");
  await expect(price).toContainText("£30.00");
  await expect(price).toContainText("Tax included.");
  await expect(page.locator(".st-stock")).toHaveText("Only 3 left");
  await expect(page.getByText("Add to cart")).toHaveCount(0);
  await expect(page.getByText("Buy now")).toHaveCount(0);
  expect(await noSideScroll(page)).toBe(true);

  // Each option is a radio group: a sold-out value says so, one that isn't
  // offered with the others can't be picked.
  const size = page.getByRole("group", { name: /^Size/ });
  await expect(
    size.getByRole("radio", { name: "S", exact: true }),
  ).toBeChecked();
  await expect(size.getByRole("radio", { name: "M, sold out" })).toBeEnabled();
  await expect(
    size.getByRole("radio", { name: "L, not available" }),
  ).toBeDisabled();
  await size.getByRole("radio", { name: "S", exact: true }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(size.getByRole("radio", { name: "M, sold out" })).toBeChecked();
  await expect(price).toContainText("£32.00");
  await expect(price).not.toContainText("£30.00");
  await expect(page.locator(".st-stock")).toHaveText("Sold out");
  await expect(page).toHaveURL(/variant=m-sand/);

  // A combination with its own image shows it.
  const colour = page.getByRole("group", { name: /^Colour/ });
  await colour.getByRole("radio", { name: "Ink", exact: true }).check();
  await size.getByRole("radio", { name: "S", exact: true }).check();
  await expect(page).toHaveURL(/variant=s-ink/);
  const thumbs = page.getByRole("list", { name: "Linen tee: images" });
  await expect(
    thumbs.getByRole("button", { name: /Show image 3 of 3/ }),
  ).toHaveAttribute("aria-current", "true");
  await expect(page.locator(".st-stock")).toHaveText("In stock");

  // The gallery from the keyboard: one tab stop, arrows between images.
  await thumbs.getByRole("button", { name: /Show image 3 of 3/ }).focus();
  await page.keyboard.press("Home");
  const first = thumbs.getByRole("button", { name: /Show image 1 of 3/ });
  await expect(first).toBeFocused();
  await expect(first).toHaveAttribute("aria-current", "true");
  await page.keyboard.press("ArrowRight");
  await expect(
    thumbs.getByRole("button", { name: /Show image 2 of 3/ }),
  ).toBeFocused();
  await expect(page.getByText("Image 2 of 3")).toBeAttached();
  await expect(page.locator(".st-stage img")).toHaveAttribute(
    "alt",
    "The tee in a lounge",
  );

  // A swipe on a touch screen moves along; a press opens it full screen,
  // and closing gives focus back.
  const stage = page.locator(".st-stage");
  await stage.dispatchEvent("pointerdown", {
    pointerType: "touch",
    clientX: 240,
    bubbles: true,
  });
  await stage.dispatchEvent("pointerup", {
    pointerType: "touch",
    clientX: 120,
    bubbles: true,
  });
  await expect(page.getByText("Image 3 of 3")).toBeAttached();
  const zoom = page.getByRole("button", {
    name: "Open image full screen: The tee in a corridor",
  });
  await zoom.click();
  const full = page.getByRole("dialog", { name: "Images" });
  await expect(full).toBeVisible();
  await expect(full.locator("img")).toHaveAttribute(
    "alt",
    "The tee in a corridor",
  );
  await page.keyboard.press("Escape");
  await expect(full).toBeHidden();
  await expect(zoom).toBeFocused();

  // Nothing to buy it with (no Stripe, no checkout preview): no quantity.
  await expect(page.getByLabel("Quantity")).toHaveCount(0);

  // More from its category, this product left out, with its badges.
  const more = page.getByRole("heading", { name: "You might also like" });
  await more.scrollIntoViewIfNeeded();
  await expect(more).toBeVisible();
  const grid = asked.find((params) => params.get("exclude") === "p_tee");
  expect(grid?.get("source")).toBe("category");
  expect(grid?.get("category")).toBe("c_tops");
  const cards = page.locator(".st-grid .st-card");
  await expect(cards).toHaveCount(4);
  await expect(cards.nth(0)).toContainText("Sale");
  await expect(cards.nth(1)).toContainText("Sold out");
  await expect(cards.nth(0)).toHaveAttribute("href", "/products/product-1");
  expect(await noSideScroll(page)).toBe(true);
});

test("a category's page: filters, sort and Load more, by keyboard", async ({
  page,
}) => {
  const asked = await visit(page);
  await page.goto("/shop/tops");
  await expect(
    page.getByRole("heading", { level: 1, name: "Tops" }),
  ).toBeVisible();
  await expect(page.getByText("Shirts and tees for every day.")).toBeVisible();
  const cards = page.locator(".st-grid .st-card");
  await expect(cards).toHaveCount(12);
  await expect(page.getByText("Showing 12 of 14")).toBeVisible();
  expect(await noSideScroll(page)).toBe(true);

  // Load more: the next page, and focus on its first card.
  await page.getByRole("button", { name: "Load more" }).focus();
  await page.keyboard.press("Enter");
  await expect(cards).toHaveCount(14);
  await expect(cards.nth(12)).toBeFocused();
  await expect(page.getByRole("button", { name: "Load more" })).toHaveCount(0);

  // In stock only: the address keeps it, and the list asks for it.
  await page.getByRole("checkbox", { name: "In stock" }).check();
  await expect(page).toHaveURL(/stock=in/);
  await expect(page.getByText("13 products")).toBeVisible();
  expect(asked.some((params) => params.get("stock") === "in")).toBe(true);

  // An option filter, from the keyboard.
  await page.locator(".st-filter summary", { hasText: "Size" }).focus();
  await page.keyboard.press("Enter");
  await page.getByRole("checkbox", { name: "M", exact: true }).check();
  await expect(page).toHaveURL(/options=Size%3AM/);

  await page.getByLabel("Sort by").selectOption("price-desc");
  await expect(page).toHaveURL(/sort=price-desc/);
  await page.getByRole("button", { name: "Clear filters" }).first().click();
  await expect(page).not.toHaveURL(/stock=in/);
  expect(await noSideScroll(page)).toBe(true);
});

test("the home page shows the shop's newest products, and nothing of the shop, its Built with mark included, while it has none", async ({
  page,
}) => {
  const store = liveSummary("store");
  test.skip(!store, "The catalogue lists the store as live");
  const asked = await visit(page);
  await page.goto("/");
  const heading = page.getByRole("heading", {
    name: "From the shop on this site",
  });
  const mark = page.getByRole("link", {
    name: `Built with ${store?.name}`,
    exact: true,
  });
  await expect(heading).toBeVisible();
  await expect(page.locator(".st-grid .st-card")).toHaveCount(4);
  await expect(mark).toBeVisible();
  // Whatever the shop sells, newest first: no products named in advance.
  expect(
    asked.some(
      (params) => params.get("source") === "all" && !params.get("ids"),
    ),
  ).toBe(true);

  // A shop with nothing in it: the page draws (another feature's mark is
  // there), with neither the grid nor its mark.
  await page.unrouteAll({ behavior: "wait" });
  await visit(page, { products: [] });
  await page.goto("/");
  await expect(
    page.locator(".site-built-with a:visible").first(),
  ).toBeVisible();
  await expect(heading).toHaveCount(0);
  await expect(mark).toBeHidden();
});
