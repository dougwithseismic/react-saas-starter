import { type Page as BrowserPage, expect, test } from "@playwright/test";
import {
  type AdminBundleItem,
  type AdminProduct,
  type BundleCandidates,
  type Cart,
  type CartBundleItem,
  type CartLine,
  type PublicBundleItem,
  type PublicProduct,
  type SiteStore,
  siteTemplate,
  storePageSlugs,
  storeSettingsDefaults,
  templateContent,
} from "@repo/contracts";
import { stubShell } from "./shell";

// Bundles (PRD 93, part D1) as a buyer and an admin use them: a product's
// page offers the bundles that hold it; the bundle's page lists what's
// included, shows what it costs bought separately, and holds Add to cart
// back until the buyer picks the tee's size; the cart line shows the
// items and changes the pick; a cart with a bundle still to pick says so;
// and the admin's bundle editor adds items by search, sets quantities and
// a fixed variant, and works out "if bought separately" as it goes. The
// API is stubbed; granting, taking back and who may call what are tested
// against a database in apps/server.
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

const noSideScroll = (page: BrowserPage) =>
  page.evaluate(
    () => document.documentElement.scrollWidth <= window.innerWidth,
  );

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

const variant = (
  id: string,
  options: string[],
  extra: Partial<PublicProduct["variants"][number]> = {},
): PublicProduct["variants"][number] => ({
  id,
  options,
  sku: "",
  price: null,
  compareAtPrice: null,
  image: null,
  available: true,
  inStock: true,
  left: null,
  ...extra,
});

const base: Pick<
  PublicProduct,
  | "description"
  | "status"
  | "compareAtPrice"
  | "tags"
  | "seoTitle"
  | "seoDescription"
  | "shareImage"
  | "sellWhenOut"
  | "categories"
  | "updatedAt"
> = {
  description: "",
  status: "active",
  compareAtPrice: null,
  tags: [],
  seoTitle: "",
  seoDescription: "",
  shareImage: "",
  sellWhenOut: false,
  categories: [],
  updatedAt: now,
};

const size = { name: "Size", values: ["S", "M"] };
const tee: PublicProduct = {
  ...base,
  id: "p_tee",
  slug: "linen-tee",
  title: "Linen tee",
  kind: "physical",
  media: [{ src: "/site/desk.webp", alt: "The tee on a desk" }],
  price: 2500,
  options: [size],
  variants: [variant("v_s", ["S"]), variant("v_m", ["M"])],
  inBundles: [{ slug: "starter-kit", title: "Starter kit", price: 3000 }],
};

const included: PublicBundleItem[] = [
  {
    id: "bi_tee",
    kind: "product",
    title: "Linen tee",
    quantity: 1,
    image: "/site/desk.webp",
    path: "/products/linen-tee",
    productKind: "physical",
    options: [size],
    variants: tee.variants,
    price: 2500,
  },
  {
    id: "bi_mug",
    kind: "product",
    title: "Stoneware mug",
    quantity: 2,
    image: null,
    path: "/products/stoneware-mug",
    productKind: "physical",
    options: [],
    variants: [variant("v_mug", [])],
    price: 1200,
  },
  {
    id: "bi_guide",
    kind: "product",
    title: "Field guide",
    quantity: 1,
    image: null,
    path: "/products/field-guide",
    productKind: "digital",
    options: [],
    variants: [variant("v_guide", [])],
    price: 900,
  },
  {
    id: "bi_course",
    kind: "course",
    title: "Zero to one",
    quantity: 1,
    image: null,
    path: "/courses/zero-to-one",
    productKind: null,
    options: [],
    variants: [],
    price: null,
  },
];

const kit: PublicProduct = {
  ...base,
  id: "p_kit",
  slug: "starter-kit",
  title: "Starter kit",
  kind: "bundle",
  media: [{ src: "/site/lounge.webp", alt: "The kit" }],
  price: 3000,
  options: [],
  variants: [variant("v_kit", [], { left: 2 })],
  bundle: { items: included, needsAccount: true },
};

/** The kit's line as the server answers it, with the tee's pick (or none). */
function kitLine(pick: string | null, quantity = 1): CartLine {
  const items: CartBundleItem[] = [
    {
      id: "bi_tee",
      kind: "product",
      title: "Linen tee",
      quantity: 1,
      variantTitle: pick === "v_m" ? "M" : pick === "v_s" ? "S" : "",
      variantId: pick,
      choose: {
        options: [size],
        variants: [
          { id: "v_s", options: ["S"], available: true },
          { id: "v_m", options: ["M"], available: true },
        ],
      },
      issue: pick ? null : "choose",
    },
    {
      id: "bi_mug",
      kind: "product",
      title: "Stoneware mug",
      quantity: 2,
      variantTitle: "",
      variantId: "v_mug",
      choose: null,
      issue: null,
    },
    {
      id: "bi_course",
      kind: "course",
      title: "Zero to one",
      quantity: 1,
      variantTitle: "",
      variantId: null,
      choose: null,
      issue: null,
    },
  ];
  return {
    variantId: "v_kit",
    productId: "p_kit",
    slug: "starter-kit",
    title: "Starter kit",
    variantTitle: "",
    image: "/site/lounge.webp",
    kind: "bundle",
    unitPrice: 3000,
    quantity,
    total: 3000 * quantity,
    wasPrice: null,
    available: 2,
    issue: pick ? null : "choose",
    bundle: { items, needsAccount: true },
  };
}

function cartOf(lines: CartLine[]): Cart {
  return {
    lines,
    count: lines.reduce((sum, each) => sum + each.quantity, 0),
    subtotal: lines.reduce((sum, each) => sum + each.total, 0),
    currency: "GBP",
    pricesIncludeTax: true,
    note: "",
    checkout: true,
    checkoutPreview: false,
    shipping: true,
    codes: true,
    discount: null,
  };
}

const headerPage = siteTemplate.find((page) => page.slug === "site-header");
const header = headerPage && {
  slug: "site-header",
  title: "Header",
  description: "",
  content: templateContent(headerPage),
  publishedAt: now,
};

/** A visitor's stubbed shop: the tee's and the kit's pages, and the cart. */
async function shop(page: BrowserPage, lines: CartLine[] = []) {
  let cart = cartOf(lines);
  const sent: { method: string; path: string; body: unknown }[] = [];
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
      const pages = { header, footer: null, experiments: [] };
      const product =
        path === "/products/linen-tee"
          ? tee
          : path === "/products/starter-kit"
            ? kit
            : null;
      if (product)
        return route.fulfill({
          json: {
            ...pages,
            page: stored(storePageSlugs.product),
            path,
            store: {
              kind: "product",
              currency: "GBP",
              pricesIncludeTax: true,
              checkout: true,
              product,
            } satisfies SiteStore,
          },
        });
      if (path === "/")
        return route.fulfill({
          json: { ...pages, page: stored("home"), path },
        });
      return route.fulfill({ status: 404, json: { error: "Not found" } });
    },
  );
  await page.route("**/api/store/checkout", (route) =>
    route.fulfill({
      json: {
        enabled: true,
        publishableKey: "pk_test_e2e",
        countries: null,
        country: null,
      },
    }),
  );
  await page.route(
    (url) => url.pathname.startsWith("/api/store/cart"),
    (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      const body = request.postDataJSON() as {
        quantity?: number;
        choices?: Record<string, string>;
      } | null;
      if (request.method() === "GET") return route.fulfill({ json: cart });
      sent.push({ method: request.method(), path, body });
      const had = cart.lines[0];
      const pick =
        body?.choices?.bi_tee ??
        had?.bundle?.items.find((item) => item.id === "bi_tee")?.variantId ??
        null;
      const quantity =
        request.method() === "POST"
          ? (had?.quantity ?? 0) + (body?.quantity ?? 1)
          : (body?.quantity ?? 1);
      cart = cartOf(quantity ? [kitLine(pick, Math.min(quantity, 2))] : []);
      return route.fulfill({ json: { cart, notice: null } });
    },
  );
  return sent;
}

test("a bundle's page: what's included, bought separately, the tee's size, then the cart", async ({
  page,
}) => {
  const sent = await shop(page);
  // The tee's page offers the bundle it's in.
  await page.goto("/products/linen-tee");
  await expect(page.getByText("Get it in a bundle")).toBeVisible();
  await page.getByRole("link", { name: "Starter kit" }).click();
  await expect(page).toHaveURL(/\/products\/starter-kit$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "Starter kit" }),
  ).toBeVisible();

  const includes = page.getByRole("region", { name: "What's included" });
  await expect(includes.getByRole("listitem")).toHaveCount(4);
  await expect(includes.getByRole("listitem").nth(1)).toContainText(
    "2 × Stoneware mug",
  );
  await expect(includes.getByText("Download")).toBeVisible();
  await expect(
    includes.getByText("Course, on your account for good"),
  ).toBeVisible();
  await expect(
    includes.getByRole("link", { name: "Zero to one" }),
  ).toHaveAttribute("href", "/courses/zero-to-one");
  // Worked out from the items: £25 + 2 × £12 + £9.
  await expect(includes.getByText("If bought separately")).toContainText(
    "£58.00",
  );
  await expect(
    includes.getByText(
      "The course goes on your account, so sign in before you check out.",
    ),
  ).toBeVisible();
  expect(await noSideScroll(page)).toBe(true);

  // The tee's size first: until then the bundle can't be bought.
  const add = page.getByRole("button", { name: "Add to cart" });
  await expect(add).toBeDisabled();
  await expect(
    page.getByText("Choose for Linen tee to buy the bundle."),
  ).toBeVisible();
  await includes.getByLabel("Linen tee: size").selectOption("v_m");
  await expect(
    page.getByText("Choose for Linen tee to buy the bundle."),
  ).toHaveCount(0);
  await add.click();
  expect(sent[0]).toMatchObject({
    method: "POST",
    path: "/api/store/cart/items",
    body: { variantId: "v_kit", quantity: 1, choices: { bi_tee: "v_m" } },
  });

  // The cart's line shows the items, and the size changes there.
  const drawer = page.getByRole("dialog", { name: /Your cart/ });
  await expect(drawer).toBeVisible();
  const items = drawer.getByRole("list", { name: "In Starter kit" });
  await expect(items).toContainText("2 × Stoneware mug");
  await expect(items).toContainText("Zero to one (course)");
  const pick = items.getByLabel("Linen tee: size");
  await expect(pick).toHaveValue("v_m");
  await pick.selectOption("v_s");
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1]).toMatchObject({
    method: "PATCH",
    path: "/api/store/cart/items/v_kit",
    body: { quantity: 1, choices: { bi_tee: "v_s" } },
  });
  await expect(pick).toHaveValue("v_s");
  await expect(
    drawer.getByText(
      "The course goes on your account, so you sign in at checkout.",
    ),
  ).toBeVisible();
  expect(await noSideScroll(page)).toBe(true);
});

test("a cart with a bundle still to pick holds checkout until it's chosen in the line", async ({
  page,
}) => {
  const sent = await shop(page, [kitLine(null)]);
  await page.goto("/cart");
  await expect(
    page.getByRole("heading", { level: 1, name: "Your cart" }),
  ).toBeVisible();
  await expect(page.getByRole("alert")).toHaveText(
    "A bundle needs its options chosen before you check out.",
  );
  await expect(
    page.getByText("Choose the options below to check out"),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Checkout" })).toBeDisabled();
  // Picking it is enough: no Update button for this.
  await expect(page.getByRole("button", { name: "Update cart" })).toHaveCount(
    0,
  );
  expect(await noSideScroll(page)).toBe(true);
  await page.getByLabel("Linen tee: size").selectOption("v_s");
  await expect(page.getByRole("link", { name: "Checkout" })).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(sent).toEqual([
    {
      method: "PATCH",
      path: "/api/store/cart/items/v_kit",
      body: { quantity: 1, choices: { bi_tee: "v_s" } },
    },
  ]);
});

// --- The admin's bundle editor ---------------------------------------------

const editorItem = (changes: Partial<AdminBundleItem>): AdminBundleItem => ({
  id: "bi_x",
  kind: "product",
  productId: null,
  variantId: null,
  courseId: null,
  quantity: 1,
  title: "Item",
  variantTitle: "",
  productKind: "physical",
  status: "active",
  image: null,
  price: null,
  choice: false,
  variants: [],
  ...changes,
});
const teeItem = editorItem({
  id: "bi_tee",
  productId: "p_tee",
  title: "Linen tee",
  image: "/site/desk.webp",
  price: 2500,
  choice: true,
  variants: [
    { id: "v_s", title: "S", price: 2500, available: true },
    { id: "v_m", title: "M", price: 2500, available: true },
  ],
});
const courseItem = editorItem({
  id: "bi_course",
  kind: "course",
  courseId: "c_zero",
  title: "Zero to one",
  productKind: null,
  status: "published",
});
const mugCandidate: BundleCandidates["products"][number] = {
  id: "p_mug",
  title: "Stoneware mug",
  slug: "stoneware-mug",
  kind: "physical",
  status: "active",
  image: null,
  price: 1200,
  variants: [{ id: "v_mug", title: "", price: 1200, available: true }],
};

const kitProduct: AdminProduct = {
  id: "p_kit",
  title: "Starter kit",
  slug: "starter-kit",
  description: "",
  status: "draft",
  kind: "bundle",
  media: [{ src: "/site/lounge.webp", alt: "The kit" }],
  price: 3000,
  compareAtPrice: null,
  seoTitle: "",
  seoDescription: "",
  shareImage: "",
  tags: [],
  options: [],
  variants: [
    {
      id: "v_kit",
      options: [],
      sku: "KIT",
      price: null,
      compareAtPrice: null,
      stock: 0,
      weight: null,
      image: null,
      available: true,
    },
  ],
  trackStock: false,
  sellWhenOut: false,
  categoryIds: [],
  download: "",
  suggestion: null,
  bundle: { items: [teeItem, courseItem], separately: 2500 },
  createdAt: now,
  updatedAt: now,
  publishedAt: null,
};

async function signedInAdmin(page: BrowserPage) {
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
  await page.route("**/api/admin/overview", (route) =>
    route.fulfill({
      json: {
        users: 1,
        admins: 1,
        newUsers30d: 0,
        organisations: 0,
        activeSubscriptions: 0,
        pastDueSubscriptions: 0,
        affiliates: 0,
        pendingApplications: 0,
        pages: 1,
        publishedPages: 1,
      },
    }),
  );
  await page.route("**/api/admin/store", (route) =>
    route.fulfill({
      json: {
        settings: { ...storeSettingsDefaults, currency: "GBP" },
        pages: [
          {
            kind: "product",
            slug: "store/product",
            id: "page_p",
            published: true,
          },
        ],
        counts: { products: 4, active: 3, categories: 0 },
        shadowingPages: [],
      },
    }),
  );
  await page.route("**/api/admin/store/categories", (route) =>
    route.fulfill({ json: { categories: [] } }),
  );
  await page.route("**/api/store/checkout", (route) =>
    route.fulfill({
      json: {
        enabled: true,
        publishableKey: "pk_test_e2e",
        countries: null,
        country: null,
      },
    }),
  );
}

test("the bundle editor: items by search, a quantity, a fixed size and a live 'if bought separately'", async ({
  page,
}) => {
  await signedInAdmin(page);
  const searches: string[] = [];
  await page.route(
    (url) => url.pathname === "/api/admin/store/bundle-items",
    (route) => {
      const url = new URL(route.request().url());
      searches.push(url.search);
      const q = url.searchParams.get("q")?.toLowerCase() ?? "";
      // The server never offers a bundle, nor the bundle itself.
      return route.fulfill({
        json: {
          products: "stoneware mug".includes(q) ? [mugCandidate] : [],
          courses: [],
        } satisfies BundleCandidates,
      });
    },
  );
  let current = kitProduct;
  const saves: Record<string, unknown>[] = [];
  await page.route("**/api/admin/store/products/p_kit", (route) => {
    const request = route.request();
    if (request.method() !== "PUT") return route.fulfill({ json: current });
    const body = request.postDataJSON() as Record<string, unknown> & {
      bundleItems: {
        productId: string | null;
        variantId: string | null;
        courseId: string | null;
        quantity: number;
      }[];
    };
    saves.push(body);
    // As the server answers: the items saved, with what the editor shows.
    const known = [
      teeItem,
      courseItem,
      editorItem({
        id: "bi_mug",
        productId: "p_mug",
        title: "Stoneware mug",
        price: 1200,
        variants: mugCandidate.variants,
      }),
    ];
    const items = body.bundleItems.map((each, index) => {
      const found = known.find(
        (item) =>
          (each.productId && item.productId === each.productId) ||
          (each.courseId && item.courseId === each.courseId),
      );
      return editorItem({
        ...found,
        ...each,
        id: `bi_saved_${index}`,
        choice: !each.variantId && (found?.variants.length ?? 0) > 1,
      });
    });
    current = {
      ...current,
      ...(body as Partial<AdminProduct>),
      variants: current.variants,
      bundle: { items, separately: 0 },
      updatedAt: new Date().toISOString(),
    };
    return route.fulfill({ json: current });
  });

  await page.goto("/admin/store/products/p_kit");
  await expect(
    page.getByRole("heading", { level: 1, name: "Starter kit" }),
  ).toBeVisible();
  // A bundle has its items instead of options, stock and a compare-at price.
  await expect(page.getByLabel("Compare-at price")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Add an option" })).toHaveCount(
    0,
  );
  await expect(page.getByRole("switch", { name: "Track stock" })).toHaveCount(
    0,
  );
  const list = page.getByRole("list", { name: "Items in the bundle" });
  await expect(list.getByRole("listitem")).toHaveCount(2);
  await expect(page.getByText("If bought separately: £25.00")).toBeVisible();
  expect(await noSideScroll(page)).toBe(true);

  // A mug, found by search (never the bundle itself), then two of them.
  await page.getByLabel("Add an item").fill("mug");
  const found = page.getByRole("list", { name: "Products and courses to add" });
  await found.getByRole("button", { name: "Add Stoneware mug" }).click();
  expect(searches.at(-1)).toContain("exclude=p_kit");
  await expect(list.getByRole("listitem")).toHaveCount(3);
  await expect(page.getByText("If bought separately: £37.00")).toBeVisible();
  await page.getByLabel("Stoneware mug: quantity").fill("2");
  await expect(page.getByText("If bought separately: £49.00")).toBeVisible();
  await expect(
    page.getByText(
      "Buyers see it struck through by the bundle's price: they save £19.00.",
    ),
  ).toBeVisible();

  // The tee comes in M only; the course comes out.
  await page.getByRole("combobox", { name: "Linen tee: variant" }).click();
  await page.getByRole("option", { name: "M", exact: true }).click();
  await page
    .getByRole("button", { name: "Take Zero to one out of the bundle" })
    .click();
  await expect(list.getByRole("listitem")).toHaveCount(2);

  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("All changes saved.")).toBeVisible();
  expect(saves[0]).toMatchObject({
    kind: "bundle",
    compareAtPrice: null,
    bundleItems: [
      { productId: "p_tee", variantId: "v_m", courseId: null, quantity: 1 },
      { productId: "p_mug", variantId: null, courseId: null, quantity: 2 },
    ],
  });
});
