import { type Page as BrowserPage, expect, test } from "@playwright/test";
import {
  type Cart,
  type PageContent,
  type ProductList,
  type PublicProduct,
  type ReviewList,
  type SiteStore,
  type StorePagePreview,
  siteTemplate,
  storePageSlugs,
  templateContent,
} from "@repo/contracts";
import { stubShell } from "./shell";

// Product pages designed like any page (PRD 156, part A1), against a
// stubbed API. The template's Product page is built from the product's
// fields and its blocks (Gallery, Price, Stock, Buy box, Bundle contents,
// Reviews), and leaves out what a product lacks: no pictures, no Gallery.
// Picking a colour in the Buy box changes the Gallery's picture and the
// Price, and a button linked to the product's Add to cart puts what's
// picked in. A product block on any other page shows the product picked
// in its panel, its words filled in from that one. In the editor the
// Product page previews any product, drafts too, and a block the previewed
// product hides shows faded with the reason; Insert has the blocks in a
// Product group.
const now = "2026-12-10T10:00:00.000Z";

const errorsOf = new WeakMap<BrowserPage, string[]>();
test.beforeEach(async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 375, height: 812 });
  const errors: string[] = [];
  errorsOf.set(page, errors);
  page.on("pageerror", (error) => errors.push(error.message));
});
test.afterEach(async ({ page }) => {
  expect(errorsOf.get(page) ?? []).toEqual([]);
});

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

/** Pictures, options, a sale, a category and reviews. */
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
    { name: "Size", values: ["S", "M"] },
    { name: "Colour", values: ["Sand", "Ink"] },
  ],
  variants: [
    variant("s-sand", ["S", "Sand"], { left: 3 }),
    variant("s-ink", ["S", "Ink"], {
      price: 2700,
      image: "/site/corridor.webp",
    }),
    variant("m-sand", ["M", "Sand"]),
    variant("m-ink", ["M", "Ink"]),
  ],
  tags: [],
  seoTitle: "",
  seoDescription: "Linen, cut loose, for warm days.",
  shareImage: "",
  sellWhenOut: false,
  categories: [{ id: "c_tops", slug: "tops", title: "Tops", parent: null }],
  updatedAt: now,
};

/** Only a name, a price and one way to buy it. */
const mug: PublicProduct = {
  ...tee,
  id: "p_mug",
  slug: "plain-mug",
  title: "Plain mug",
  description: "",
  media: [],
  price: 1200,
  compareAtPrice: null,
  options: [],
  variants: [variant("mug", [])],
  seoDescription: "",
  categories: [],
};

/** A draft: only admins see it, and the editor previews it. */
const lamp: PublicProduct = {
  ...mug,
  id: "p_lamp",
  slug: "desk-lamp",
  title: "Desk lamp",
  status: "draft",
  price: 4500,
  variants: [variant("lamp", [])],
};

const teeReviews: ReviewList = {
  target: {
    kind: "product",
    id: tee.id,
    title: tee.title,
    path: `/products/${tee.slug}`,
  },
  summary: { count: 2, average: 4.5, stars: [0, 0, 0, 1, 1] },
  reviews: [
    {
      id: "r_1",
      rating: 5,
      body: "Kept its shape after ten washes.",
      author: "Lena K.",
      verified: { by: "purchase", days: 12, reason: "Bought this" },
      createdAt: now,
    },
    {
      id: "r_2",
      rating: 4,
      body: "Runs a little big.",
      author: "Tom W.",
      verified: { by: "purchase", days: 12, reason: "Bought this" },
      createdAt: now,
    },
  ],
};

const productPage = (() => {
  const found = siteTemplate.find(
    (each) => each.slug === storePageSlugs.product,
  );
  if (!found) throw new Error("No Product page in the template");
  return found;
})();

const node = (
  type: string,
  props: Record<string, unknown>,
  parent: string | null,
  nodes: string[] = [],
  name?: string,
) => ({
  type: { resolvedName: type },
  isCanvas: nodes.length > 0 || type === "Stack",
  props,
  displayName: type,
  custom: name ? { displayName: name } : {},
  parent,
  hidden: false,
  nodes,
  linkedNodes: {},
});

const published = (slug: string, title: string, content: unknown) => ({
  slug,
  title,
  description: "",
  content: content as PageContent,
  publishedAt: now,
});

const storeOf = (
  product: PublicProduct,
  more: Partial<SiteStore> = {},
): SiteStore => ({
  kind: "product",
  currency: "GBP",
  pricesIncludeTax: true,
  checkout: false,
  checkoutPreview: false,
  product,
  ...(product === tee ? { reviews: teeReviews } : {}),
  ...more,
});

/**
 * A visitor, signed out: each product's page drawn as `design` (the
 * template's own unless given), and `other` at /gift-guide.
 */
async function visit(
  page: BrowserPage,
  {
    design,
    other,
    checkout = false,
  }: { design?: unknown; other?: unknown; checkout?: boolean } = {},
) {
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
      const base = { header: null, footer: null, experiments: [], path };
      const product = [tee, mug].find(
        (each) => path === `/products/${each.slug}`,
      );
      if (product)
        return route.fulfill({
          json: {
            ...base,
            page: published(
              productPage.slug,
              productPage.title,
              design ?? templateContent(productPage),
            ),
            store: storeOf(product, { checkout }),
          },
        });
      if (path === "/gift-guide" && other)
        return route.fulfill({
          json: { ...base, page: published("gift-guide", "Gift guide", other) },
        });
      return route.fulfill({ status: 404, json: { error: "Not found" } });
    },
  );
  // A product block picking its product asks for it by id; a gone one
  // isn't found.
  await page.route(/\/api\/store\/products\/[^/?]+$/, (route) => {
    const ref = new URL(route.request().url()).pathname.split("/").pop();
    const product = [tee, mug].find(
      (each) => each.id === ref || each.slug === ref,
    );
    return product
      ? route.fulfill({
          json: { currency: "GBP", product, checkout, checkoutPreview: false },
        })
      : route.fulfill({ status: 404, json: { error: "Not found" } });
  });
  // More from the category: nothing else in it.
  await page.route(
    (url) => url.pathname === "/api/store/products",
    (route) => {
      const list: ProductList = {
        currency: "GBP",
        items: [],
        total: 0,
        next: null,
        sort: "manual",
        facets: { options: [], price: null },
      };
      return route.fulfill({ json: list });
    },
  );
  await page.route(/\/api\/reviews\/on\/product\/[^/?]+/, (route) => {
    const id = new URL(route.request().url()).pathname.split("/").pop();
    return id === tee.id
      ? route.fulfill({ json: teeReviews })
      : route.fulfill({
          json: {
            ...teeReviews,
            target: { ...teeReviews.target, id },
            summary: { count: 0, average: null, stars: [0, 0, 0, 0, 0] },
            reviews: [],
          },
        });
  });
}

const noSideScroll = (page: BrowserPage) =>
  page.evaluate(
    () => document.documentElement.scrollWidth <= window.innerWidth,
  );

test("the template's Product page fills in from the product and leaves out what it lacks", async ({
  page,
}) => {
  await visit(page);
  await page.goto(`/products/${tee.slug}`);
  await expect(
    page.getByRole("heading", { level: 1, name: tee.title }),
  ).toBeVisible();
  // The layers bound to its fields: on sale, its category, its rating.
  await expect(page.getByText("Sale", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Tops" })).toHaveAttribute(
    "href",
    "/shop/tops",
  );
  await expect(
    page.getByRole("link", { name: "★ 4.5 from 2 reviews" }),
  ).toHaveAttribute("href", "#reviews");
  await expect(page.getByText(tee.seoDescription)).toBeVisible();
  // The blocks: its pictures, price under the sale, stock, the Buy box's
  // options, the description and the reviews.
  await expect(page.locator(".st-stage img")).toHaveAttribute(
    "alt",
    "The tee on a desk",
  );
  const price = page.locator(".st-piece-price");
  await expect(price).toContainText("£25.00");
  await expect(price).toContainText("£30.00");
  await expect(price).toContainText("Tax included.");
  await expect(page.locator(".st-stock")).toHaveText("Only 3 left");
  await expect(page.getByRole("group", { name: /^Colour/ })).toBeVisible();
  await expect(page.locator("strong", { hasText: "linen" })).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Reviews", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Kept its shape after ten washes."),
  ).toBeVisible();
  // Nothing is faded or empty on the site, and a tee isn't a bundle.
  await expect(page.locator("[data-field-hidden]")).toHaveCount(0);
  await expect(page.locator("#included")).toHaveCount(0);
  expect(await noSideScroll(page)).toBe(true);

  // A product with only a name and a price: no gallery, no sale, no
  // category, no rating, no description, no reviews.
  await page.goto(`/products/${mug.slug}`);
  await expect(
    page.getByRole("heading", { level: 1, name: mug.title }),
  ).toBeVisible();
  await expect(page.locator(".st-piece-price")).toContainText("£12.00");
  await expect(page.locator(".st-stage")).toHaveCount(0);
  await expect(page.getByText("Sale", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("link", { name: /from \d+ review/ })).toHaveCount(
    0,
  );
  await expect(
    page.getByRole("heading", { name: "Reviews", exact: true }),
  ).toHaveCount(0);
  await expect(page.locator("[data-field-hidden]")).toHaveCount(0);
  expect(await noSideScroll(page)).toBe(true);
});

test("picking in the Buy box changes the Gallery and the Price, and the page's Add to cart link puts it in", async ({
  page,
}) => {
  // The template's blocks, and a button of the design's own linked to the
  // product's Add to cart.
  const design = {
    ROOT: node("Page", {}, null, ["gallery", "price", "buy", "add"]),
    gallery: node("ProductGallery", {}, "ROOT"),
    price: node("ProductPrice", {}, "ROOT"),
    buy: node("ProductBuyBox", {}, "ROOT"),
    add: node(
      "Button",
      { label: "Add {product.title}", href: "{product.addToCart}" },
      "ROOT",
    ),
  };
  await visit(page, { design, checkout: true });
  const sent: unknown[] = [];
  const cart: Cart = {
    lines: [],
    count: 0,
    subtotal: 0,
    currency: "GBP",
    pricesIncludeTax: true,
    note: "",
    checkout: true,
    checkoutPreview: false,
    shipping: true,
    codes: true,
    discount: null,
  };
  await page.route(
    (url) => url.pathname.startsWith("/api/store/cart"),
    (route) => {
      const request = route.request();
      if (request.method() === "POST") {
        sent.push(request.postDataJSON());
        return route.fulfill({ json: { cart, notice: null } });
      }
      return route.fulfill({ json: cart });
    },
  );
  await page.goto(`/products/${tee.slug}`);
  const price = page.locator(".st-piece-price");
  await expect(price).toContainText("£25.00");

  // Ink has its own picture and price: the Gallery and the Price follow.
  await page
    .getByRole("group", { name: /^Colour/ })
    .getByRole("radio", { name: "Ink", exact: true })
    .check();
  await expect(page).toHaveURL(/variant=s-ink/);
  await expect(price).toContainText("£27.00");
  await expect(page.locator(".st-stage img")).toHaveAttribute(
    "alt",
    "The tee in a corridor",
  );

  // The design's own button puts the picked one in the cart.
  await page.getByRole("link", { name: `Add ${tee.title}` }).click();
  await expect.poll(() => sent).toEqual([{ variantId: "s-ink", quantity: 1 }]);
  expect(await noSideScroll(page)).toBe(true);
});

test("a product block on another page shows the product picked for it, its words filled in from it", async ({
  page,
}) => {
  const other = {
    ROOT: node("Page", {}, null, ["price", "reviews", "gone"]),
    price: node("ProductPrice", { product: tee.id }, "ROOT"),
    reviews: node(
      "ProductReviews",
      { product: tee.id, heading: "What people say about {product.title}" },
      "ROOT",
    ),
    gone: node("ProductGallery", { product: "p_deleted" }, "ROOT"),
  };
  await visit(page, { other });
  await page.goto("/gift-guide");
  await expect(
    page.getByRole("heading", { name: `What people say about ${tee.title}` }),
  ).toBeVisible();
  await expect(page.getByText("Runs a little big.")).toBeVisible();
  await expect(page.locator(".st-piece-price")).toContainText("£25.00");
  // The gone product's gallery isn't drawn at all.
  await expect(page.locator(".st-stage")).toHaveCount(0);
  await expect(page.locator("[data-field-hidden]")).toHaveCount(0);
  expect(await noSideScroll(page)).toBe(true);
});

/* The editor ------------------------------------------------------------- */

const design = {
  id: "page_product",
  slug: storePageSlugs.product,
  title: "Product",
  description: "",
  status: "published" as const,
  hasUnpublishedChanges: false,
  publishedAt: now,
  updatedAt: now,
  updatedBy: "user_e2e",
  content: {
    ROOT: node("Page", {}, null, ["title", "gallery", "bundle"]),
    title: node(
      "Text",
      { text: "{product.title}", tag: "h1" },
      "ROOT",
      [],
      "Name",
    ),
    gallery: node("ProductGallery", {}, "ROOT", [], "Gallery"),
    bundle: node("ProductBundle", {}, "ROOT", [], "Bundle contents"),
  } as unknown as PageContent,
  access: null,
  accessFolder: null,
};

async function admin(page: BrowserPage) {
  // Whatever the editor asks that this test doesn't answer finds nothing.
  await page.route("**/api/admin/**", (route) =>
    route.fulfill({ status: 404, json: { error: "Not found" } }),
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
          onboardedAt: now,
          role: "admin",
          createdAt: now,
          updatedAt: now,
        },
      },
    }),
  );
  await page.route(/\/api\/admin\/pages\/[^/]+$/, (route) => {
    if (route.request().method() === "PATCH")
      Object.assign(design, route.request().postDataJSON());
    return route.fulfill({ json: design });
  });
  const asked: (string | null)[] = [];
  await page.route("**/api/admin/store/page-preview*", (route) => {
    const slug = new URL(route.request().url()).searchParams.get("slug");
    asked.push(slug);
    const shown = slug === lamp.slug ? lamp : tee;
    const preview: StorePagePreview = {
      items: [tee, lamp].map(({ id, slug, title, status, media }) => ({
        id,
        slug,
        title,
        status,
        image: media[0]?.src ?? null,
      })),
      shown: storeOf(shown, { preview: shown === lamp }),
    };
    return route.fulfill({ json: preview });
  });
  await page.route(/\/api\/reviews\/on\/product\/[^/?]+/, (route) =>
    route.fulfill({ json: teeReviews }),
  );
  return { asked };
}

test("an admin designs the Product page with any product's fields, drafts too, and finds the product blocks in Insert", async ({
  page,
}) => {
  test.skip(
    test.info().project.name !== "desktop",
    "The editor's panels need a wide screen",
  );
  const { asked } = await admin(page);
  await page.goto(`/admin/pages/${design.id}/edit`);
  // The first spec to open the editor may wait for the dev server to
  // build it.
  await expect(page.getByRole("status")).toHaveText("Saved", {
    timeout: 15_000,
  });
  const canvas = page.locator(".page-editor-frame");

  // The first product fills the design in; it isn't a bundle, so Bundle
  // contents shows faded with why it's hidden on the site.
  await expect(
    page.getByRole("button", { name: `Previewing: ${tee.title}` }),
  ).toBeVisible();
  await expect(canvas.getByText(tee.title, { exact: true })).toBeVisible();
  await expect(canvas.locator(".st-stage img").first()).toBeVisible();
  const hidden = canvas.locator("[data-field-hidden]");
  await expect(hidden).toHaveCount(1);
  await expect(hidden).toHaveAttribute(
    "title",
    "Hidden on the site: this product isn't a bundle.",
  );

  // Previewing the draft: no pictures, so the Gallery is faded too, and
  // the address keeps the choice.
  await page.getByRole("button", { name: `Previewing: ${tee.title}` }).click();
  await page.getByRole("combobox", { name: "Search products" }).fill("lamp");
  await page.getByRole("option", { name: /^Desk lamp/ }).click();
  await expect(page).toHaveURL(/[?&]product=desk-lamp/);
  await expect(canvas.getByText(lamp.title, { exact: true })).toBeVisible();
  await expect(
    canvas.getByText("Hidden on the site: this product has no pictures."),
  ).toBeVisible();
  await expect(hidden).toHaveCount(2);
  expect(asked).toContain(lamp.slug);

  // Insert field lists the product's fields with the draft's values.
  const layers = page.getByRole("navigation", { name: "Layers" });
  await layers.getByRole("button", { name: /^Name/ }).click();
  const panel = page.getByRole("complementary", { name: "Style" });
  const words = panel.getByRole("textbox", { name: "Text", exact: true });
  await words.click();
  await words.evaluate((field: HTMLTextAreaElement) =>
    field.setSelectionRange(field.value.length, field.value.length),
  );
  await panel.getByRole("button", { name: "Insert a field into text" }).click();
  const priceField = page.getByRole("option", { name: /^Price/ }).first();
  await expect(priceField).toContainText("£45.00");
  await priceField.click();
  await expect
    .poll(() => design.content.title?.props.text)
    .toBe("{product.title} {product.price}");

  // A product block's panel picks this page's product by default.
  await layers.getByRole("button", { name: /^Gallery/ }).click();
  await expect(
    panel.getByRole("button", { name: "Product: This page's product" }),
  ).toBeVisible();

  // Insert has the product's blocks in their own group.
  await page.getByRole("tab", { name: "Insert" }).click();
  for (const name of [
    "Gallery",
    "Buy box",
    "Price",
    "Stock",
    "Product reviews",
    "Bundle contents",
  ])
    await expect(
      page.getByRole("button", { name: new RegExp(`^${name}`) }).first(),
    ).toBeVisible();
});
