import { expect, type Page, test } from "@playwright/test";
import type {
  AdminCategory,
  AdminProduct,
  CategoryDesignList,
  PageContent,
  ProductDesignList,
  PublicCategory,
  SiteStore,
  StoreOverview,
  StorePagePreview,
} from "@repo/contracts";
import { storeSettingsDefaults } from "@repo/contracts";
import { sampleProduct } from "../../src/features/store/blocks/sample";
import { signedIn } from "./email-editor-stubs";

// A design per product and per category (PRD 156, part A2), against a
// stubbed API. Admin → Store → Designs draws the product designs filled in
// with the newest product, and `?kind=category` the category designs with
// the newest category; each says how many use it, and sets the default,
// duplicates, renames and deletes one (naming what moves to the default).
// New design starts from the default and opens in the page editor. A
// product's Page design card and a category's dialog choose a design and
// open it in the editor previewing this one. The demo viewer sees them all
// and changes nothing. What the server does with each is tested against a
// database in apps/server (store-designs.test.ts); the event designs it
// shares its screens with, in event-design-choices.spec.ts.
const now = "2026-12-10T10:00:00.000Z";
const errorsOf = new WeakMap<Page, string[]>();
test.beforeEach(async ({ page }) => {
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

const product: AdminProduct = {
  id: "prod_tee",
  title: "Linen tee",
  slug: "linen-tee",
  description: "",
  status: "active",
  kind: "physical",
  media: [{ src: "/site/desk.webp", alt: "On a desk" }],
  price: 2500,
  compareAtPrice: null,
  seoTitle: "",
  seoDescription: "",
  shareImage: "",
  tags: [],
  options: [],
  variants: [
    {
      id: "var_1",
      options: [],
      sku: "",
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
  designId: null,
  createdAt: now,
  updatedAt: now,
  publishedAt: now,
};

const category = (changes: Partial<AdminCategory>): AdminCategory => ({
  id: "cat_x",
  title: "Category",
  slug: "category",
  description: "",
  image: "",
  parentId: null,
  position: 0,
  status: "active",
  sort: "manual",
  seoTitle: "",
  seoDescription: "",
  productIds: [],
  designId: null,
  updatedAt: now,
  ...changes,
});
const categories = [
  category({ id: "cat_tops", title: "Tops", slug: "tops" }),
  category({ id: "cat_hats", title: "Hats", slug: "hats", position: 1 }),
];

const overview: StoreOverview = {
  settings: { ...storeSettingsDefaults, currency: "GBP" },
  pages: [
    { kind: "product", slug: "store/product", id: "page_p", published: true },
    { kind: "category", slug: "store/category", id: "page_c", published: true },
  ],
  counts: { products: 3, active: 2, categories: 2 },
  shadowingPages: [],
};

/** The tee and Tops, as their pages show them. */
const productStore: SiteStore = {
  kind: "product",
  currency: "GBP",
  pricesIncludeTax: true,
  product: {
    ...sampleProduct,
    id: product.id,
    slug: "linen-tee",
    title: "Linen tee",
  },
};
const tops: PublicCategory = {
  id: "cat_tops",
  slug: "tops",
  title: "Tops",
  description: "",
  image: "",
  parentId: null,
  count: 2,
  seoTitle: "",
  seoDescription: "",
  sort: "manual",
  parent: null,
  children: [],
};
const categoryStore: SiteStore = {
  kind: "category",
  currency: "GBP",
  pricesIncludeTax: true,
  category: tops,
};

const design = (
  id: string,
  slug: string,
  title: string,
  changes: { published?: boolean; isDefault?: boolean; uses?: number } = {},
) => ({
  id,
  slug,
  title,
  published: changes.published ?? true,
  updatedAt: now,
  isDefault: changes.isDefault ?? false,
  uses: changes.uses ?? 0,
});

const productList = (): ProductDesignList => ({
  designs: [
    {
      ...design("page_product", "store/product", "Product", {
        isDefault: true,
      }),
      products: [],
    },
    {
      ...design("page_photo", "store/product/big-photo", "Big photo", {
        uses: 2,
      }),
      products: [
        { id: "prod_mug", title: "Stoneware mug", status: "active" },
        { id: "prod_cap", title: "Canvas cap", status: "draft" },
      ],
    },
    {
      ...design("page_course", "store/product/course", "Course", {
        published: false,
      }),
      products: [],
    },
  ],
  following: 12,
  starters: [],
});

const categoryList = (): CategoryDesignList => ({
  designs: [
    {
      ...design("page_category", "store/category", "Category", {
        isDefault: true,
      }),
      categories: [],
    },
    {
      ...design("page_lookbook", "store/category/lookbook", "Lookbook", {
        uses: 1,
      }),
      categories: [{ id: "cat_hats", title: "Hats", status: "active" }],
    },
  ],
  following: 3,
  starters: [],
});

/** A design's draft: its name over the product's or category's title. */
function draftOf(id: string, title: string, slug: string) {
  const field = slug.startsWith("store/category")
    ? "{category.title}"
    : "{product.title}";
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
  return {
    page: {
      slug,
      title,
      description: "",
      content: {
        ROOT: layer("Page", {}, null, ["name", "title"]),
        name: layer("Text", { text: `${title} design`, tag: "p" }, "ROOT"),
        title: layer("Text", { text: field, tag: "h2" }, "ROOT"),
      } as unknown as PageContent,
      publishedAt: now,
    },
    header: null,
    footer: null,
    id,
  };
}

type Call = { method: string; path: string; body: unknown };

async function stubStore(page: Page, role: "admin" | "viewer") {
  await signedIn(page, role);
  const calls: Call[] = [];
  const lists = { product: productList(), category: categoryList() } as {
    product: ProductDesignList;
    category: CategoryDesignList;
  };
  let tee = { ...product };
  let listed = categories;
  const record = (route: Parameters<Parameters<Page["route"]>[1]>[0]) => {
    const request = route.request();
    calls.push({
      method: request.method(),
      path: new URL(request.url()).pathname,
      body: request.postDataJSON(),
    });
  };
  await page.route("**/api/admin/store", (route) =>
    route.fulfill({ json: overview }),
  );
  await page.route("**/api/store/checkout", (route) =>
    route.fulfill({
      json: {
        enabled: true,
        publishableKey: "pk_test_e2e",
        countries: null,
        country: null,
        checkoutPreview: false,
        missing: null,
      },
    }),
  );
  await page.route("**/api/admin/store/products/prod_tee", (route) =>
    route.fulfill({ json: tee }),
  );
  await page.route("**/api/admin/store/categories", (route) =>
    route.fulfill({ json: { categories: listed } }),
  );
  // The newest product or category, and the one asked for.
  await page.route("**/api/admin/store/page-preview*", (route) => {
    const url = new URL(route.request().url());
    const kind = url.searchParams.get("kind");
    const preview: StorePagePreview =
      kind === "category"
        ? {
            items: listed.map(({ id, slug, title, status }) => ({
              id,
              slug,
              title,
              status,
              image: null,
            })),
            shown: categoryStore,
          }
        : {
            items: [
              {
                id: tee.id,
                slug: tee.slug,
                title: tee.title,
                status: tee.status,
                image: null,
              },
            ],
            shown: productStore,
          };
    return route.fulfill({ json: preview });
  });
  await page.route("**/api/admin/design/pages/*/draft", (route) => {
    const id = new URL(route.request().url()).pathname.split("/").at(-2);
    const found = [...lists.product.designs, ...lists.category.designs].find(
      (each) => each.id === id,
    );
    return route.fulfill(
      found
        ? { json: draftOf(found.id, found.title, found.slug) }
        : { status: 404, json: { error: { message: "Not found" } } },
    );
  });
  for (const kind of ["product", "category"] as const) {
    const usersOf = (each: object) =>
      ("products" in each
        ? each.products
        : "categories" in each
          ? each.categories
          : []) as {
        id: string;
        title: string;
      }[];
    await page.route(`**/api/admin/store/${kind}-designs`, (route) => {
      if (route.request().method() === "GET")
        return route.fulfill({ json: lists[kind] });
      record(route);
      return route.fulfill({
        json: {
          id: "page_new",
          slug: `store/${kind}/gallery`,
          title: "Gallery",
        },
      });
    });
    await page.route(`**/api/admin/store/${kind}-designs/**`, (route) => {
      record(route);
      const method = route.request().method();
      const id = new URL(route.request().url()).pathname.split("/")[5] ?? "";
      const list = lists[kind] as ProductDesignList;
      if (method === "DELETE") {
        const gone = list.designs.find((each) => each.id === id);
        const moved = gone ? usersOf(gone) : [];
        lists[kind] = {
          ...list,
          designs: list.designs.filter((each) => each.id !== id),
          following: list.following + moved.length,
        } as never;
        return route.fulfill({ json: { moved } });
      }
      if (method === "PUT")
        lists[kind] = {
          ...list,
          designs: list.designs.map((each) => ({
            ...each,
            isDefault: each.id === id,
          })),
        } as never;
      if (method === "PATCH") {
        const { title } = route.request().postDataJSON() as { title: string };
        lists[kind] = {
          ...list,
          designs: list.designs.map((each) =>
            each.id === id ? { ...each, title } : each,
          ),
        } as never;
      }
      if (method === "POST")
        return route.fulfill({
          json: {
            id: "page_copy",
            slug: `store/${kind}/copy`,
            title: "Big photo (copy)",
          },
        });
      return route.fulfill({ json: lists[kind] });
    });
  }
  await page.route("**/api/admin/store/products/*/design", (route) => {
    record(route);
    const { designId } = route.request().postDataJSON() as {
      designId: string | null;
    };
    tee = { ...tee, designId };
    return route.fulfill({ json: { designId } });
  });
  await page.route("**/api/admin/store/categories/*/design", (route) => {
    record(route);
    const id = new URL(route.request().url()).pathname.split("/")[5];
    const { designId } = route.request().postDataJSON() as {
      designId: string | null;
    };
    listed = listed.map((each) =>
      each.id === id ? { ...each, designId } : each,
    );
    return route.fulfill({ json: { designId } });
  });
  return calls;
}

test("Admin → Store → Designs: product and category designs, drawn with the newest of each, set as default, renamed, duplicated and deleted", async ({
  page,
}) => {
  const calls = await stubStore(page, "admin");
  await page.goto("/admin/store/categories");
  await page.getByRole("link", { name: "Designs" }).click();
  await expect(page).toHaveURL(/\/admin\/store\/designs$/);
  const designs = page.locator("[data-product-designs]");
  const card = (name: string) =>
    designs.getByRole("listitem", { name, exact: true });
  const actions = async (name: string) => {
    await page.getByRole("button", { name: `${name} actions` }).click();
    return page.getByRole("menu");
  };

  // Each design, drawn with the newest product; the default first.
  await expect(designs.getByRole("listitem")).toHaveCount(3);
  await expect(designs.getByRole("listitem").first()).toHaveAccessibleName(
    "Product",
  );
  await expect(card("Product")).toContainText("Default");
  await expect(card("Product")).toContainText("12 products on Default");
  await expect(card("Big photo")).toContainText("2 products");
  await expect(card("Course")).toContainText("Draft");
  const drawn = card("Big photo").locator("[data-draft-preview]");
  await drawn.scrollIntoViewIfNeeded();
  await expect(drawn.getByText("Big photo design")).toBeAttached();
  await expect(drawn.getByText("Linen tee")).toBeAttached();

  // The Product page stays, the default or not.
  let menu = await actions("Product");
  await expect(
    menu.getByRole("menuitem", { name: "Delete (the Product page stays)" }),
  ).toHaveAttribute("aria-disabled", "true");
  await page.keyboard.press("Escape");

  // Set as default, duplicated, renamed.
  menu = await actions("Big photo");
  await menu.getByRole("menuitem", { name: "Set as default" }).click();
  await expect(card("Big photo")).toContainText("Default");
  expect(calls.at(-1)).toMatchObject({
    method: "PUT",
    path: "/api/admin/store/product-designs/page_photo/default",
  });
  menu = await actions("Big photo");
  await menu.getByRole("menuitem", { name: "Duplicate" }).click();
  await expect(page.getByText("Duplicated as Big photo (copy)")).toBeVisible();
  expect(calls.at(-1)).toMatchObject({
    method: "POST",
    path: "/api/admin/store/product-designs/page_photo/duplicate",
  });
  menu = await actions("Product");
  await menu.getByRole("menuitem", { name: "Set as default" }).click();
  await expect(card("Product")).toContainText("Default");
  menu = await actions("Course");
  await menu.getByRole("menuitem", { name: "Rename" }).click();
  const rename = page.getByRole("dialog", { name: "Rename design" });
  await rename.getByLabel("Name").fill("Online course");
  await rename.getByRole("button", { name: "Rename" }).click();
  await expect(card("Online course")).toBeVisible();
  expect(calls.at(-1)).toMatchObject({
    method: "PATCH",
    path: "/api/admin/store/product-designs/page_course",
    body: { title: "Online course" },
  });

  // Deleted: the dialog names the products that move to the default, a
  // draft's status beside it.
  menu = await actions("Big photo");
  await menu.getByRole("menuitem", { name: "Delete" }).click();
  const confirm = page.getByRole("alertdialog", { name: "Delete Big photo?" });
  await expect(confirm).toContainText(
    "2 products use it and will show the default, Product, instead",
  );
  const moving = confirm.getByRole("list", {
    name: "Products moving to the default",
  });
  await expect(moving).toContainText("Stoneware mug");
  await expect(moving).toContainText("Canvas cap");
  await expect(moving).toContainText("Draft");
  await confirm.getByRole("button", { name: "Delete design" }).click();
  await expect(
    page.getByText("Deleted Big photo: 2 products moved to the default"),
  ).toBeVisible();
  await expect(card("Big photo")).toHaveCount(0);

  // The category designs, drawn with the newest category.
  await page.getByRole("radio", { name: "Category pages" }).click();
  await expect(page).toHaveURL(/kind=category/);
  const categoryDesigns = page.locator("[data-category-designs]");
  await expect(categoryDesigns.getByRole("listitem")).toHaveCount(2);
  const lookbook = categoryDesigns.getByRole("listitem", {
    name: "Lookbook",
    exact: true,
  });
  await expect(
    categoryDesigns.getByRole("listitem", { name: "Category", exact: true }),
  ).toContainText("3 categories on Default");
  await expect(lookbook).toContainText("1 category");
  await expect(
    page.getByText("So does the shop's own page, /shop."),
  ).toBeVisible();
  const drawnCategory = lookbook.locator("[data-draft-preview]");
  await drawnCategory.scrollIntoViewIfNeeded();
  await expect(drawnCategory.getByText("Lookbook design")).toBeAttached();
  await expect(drawnCategory.getByText("Tops")).toBeAttached();

  // New design: from the default, opened in the editor.
  await page.getByRole("button", { name: "New design" }).click();
  const create = page.getByRole("dialog", { name: "New category design" });
  await expect(create).toContainText("It starts as a copy of Category");
  await create.getByLabel("Name").fill("Gallery");
  await create.getByRole("button", { name: "Create and edit" }).click();
  await expect(page).toHaveURL(/\/admin\/pages\/page_new\/edit/);
  expect(calls.at(-1)).toMatchObject({
    method: "POST",
    path: "/api/admin/store/category-designs",
    body: { title: "Gallery" },
  });
});

test("a product's Page design card chooses its design and opens it previewing this product", async ({
  page,
}) => {
  const calls = await stubStore(page, "admin");
  await page.goto(`/admin/store/products/${product.id}`);
  const card = page.locator("[data-product-design-card]");
  const select = card.getByLabel("Design");
  await expect(select).toHaveValue("");
  // The Product page isn't offered by name: Default offers it.
  await expect(select.locator("option")).toHaveText([
    "Default (Product)",
    "Big photo",
    "Course (draft)",
  ]);
  // The default, drawn with this product. A preview draws near the
  // screen, and on a phone the card is below the fold.
  await card.scrollIntoViewIfNeeded();
  await expect(
    card.locator("[data-draft-preview]").getByText("Product design"),
  ).toBeAttached();
  await expect(card.getByRole("link", { name: "Edit design" })).toHaveAttribute(
    "href",
    "/admin/pages/page_product/edit?product=linen-tee",
  );
  await expect(card.getByRole("link", { name: /Preview/ })).toHaveAttribute(
    "href",
    "/products/linen-tee",
  );
  await expect(card.getByRole("link", { name: "All designs" })).toHaveAttribute(
    "href",
    "/admin/store/designs",
  );

  // Chosen: saved at once, on its own, not with the product.
  await select.selectOption({ label: "Big photo" });
  await expect(
    page.getByText("This product uses Big photo now", { exact: true }),
  ).toBeVisible();
  expect(calls.at(-1)).toEqual({
    method: "PUT",
    path: `/api/admin/store/products/${product.id}/design`,
    body: { designId: "page_photo" },
  });
  await expect(select).toHaveValue("page_photo");
  await expect(card.getByRole("link", { name: "Edit design" })).toHaveAttribute(
    "href",
    "/admin/pages/page_photo/edit?product=linen-tee",
  );
  // A draft design: the product shows the default until it's published.
  await select.selectOption({ label: "Course (draft)" });
  await expect(card).toContainText(
    "Course is a draft: this product shows Product until it's published.",
  );
  // Back to Default.
  await select.selectOption({ label: "Default (Product)" });
  await expect(
    page.getByText("This product uses the default now", { exact: true }),
  ).toBeVisible();
  expect(calls.at(-1)?.body).toEqual({ designId: null });
});

test("a category's dialog chooses its page design, and a new category starts on the default", async ({
  page,
}) => {
  const calls = await stubStore(page, "admin");
  await page.goto("/admin/store/categories?category=cat_tops");
  const dialog = page.getByRole("dialog", { name: "Edit “Tops”" });
  const card = dialog.locator("[data-category-design-card]");
  const select = card.getByLabel("Design");
  await card.scrollIntoViewIfNeeded();
  await expect(select).toHaveValue("");
  await expect(
    card.locator("[data-draft-preview]").getByText("Category design"),
  ).toBeAttached();
  await expect(card.getByRole("link", { name: "Edit design" })).toHaveAttribute(
    "href",
    "/admin/pages/page_category/edit?category=tops",
  );
  await expect(card.getByRole("link", { name: /Preview/ })).toHaveAttribute(
    "href",
    "/shop/tops",
  );
  await expect(card.getByRole("link", { name: "All designs" })).toHaveAttribute(
    "href",
    "/admin/store/designs?kind=category",
  );
  await select.selectOption({ label: "Lookbook" });
  await expect(
    page.getByText("This category uses Lookbook now", { exact: true }),
  ).toBeVisible();
  expect(calls.at(-1)).toEqual({
    method: "PUT",
    path: "/api/admin/store/categories/cat_tops/design",
    body: { designId: "page_lookbook" },
  });
  await expect(select).toHaveValue("page_lookbook");
  // Saved on its own: the dialog has nothing unsaved and closes.
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();

  // A new category is chosen for once it's saved.
  await page.getByRole("button", { name: "New category" }).click();
  const added = page.getByRole("dialog", { name: "New category" });
  await expect(added.getByLabel("Design")).toBeDisabled();
  await expect(added).toContainText(
    "Save the category first, then choose its design. It starts on the default.",
  );
});

test("the demo viewer sees the store's designs and a product's design, and changes neither", async ({
  page,
}) => {
  await stubStore(page, "viewer");
  await page.goto("/admin/store/designs");
  const designs = page.locator("[data-product-designs]");
  await expect(designs.getByRole("listitem")).toHaveCount(3);
  await expect(page.getByRole("button", { name: "New design" })).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Big photo actions" }),
  ).toHaveCount(0);

  await page.goto(`/admin/store/products/${product.id}`);
  const card = page.locator("[data-product-design-card]");
  await expect(card.getByLabel("Design")).toBeDisabled();
  await expect(card.getByRole("link", { name: "Edit design" })).toBeVisible();
});
