import { type Page as BrowserPage, expect, test } from "@playwright/test";
import type {
  AdminBump,
  AdminCategory,
  AdminProduct,
  AdminProductRow,
  BumpCandidates,
  Discount,
  StoreOverview,
} from "@repo/contracts";
import { storeSettingsDefaults } from "@repo/contracts";
import { stubShell } from "./shell";

// Admin → Store (PRD 93, part A): the products list with its search and
// status filter, a new product, the product editor (cover and image order,
// options that make the variants table, bulk set, the rule that an active
// product needs a price and a cover, unsaved-changes protection), the
// categories and the settings, for an admin and read-only for a viewer.
// A product's order bump (PRD 126, part A1) is found by search and saved
// with the product.
// The API is stubbed; who may call it, the audit log and what's stored are
// tested against a database in apps/server.
const now = new Date().toISOString();
const errorsOf = new WeakMap<BrowserPage, string[]>();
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
        users: 12,
        admins: 1,
        newUsers30d: 3,
        organisations: 4,
        activeSubscriptions: 2,
        pastDueSubscriptions: 0,
        affiliates: 1,
        pendingApplications: 0,
        pages: 9,
        publishedPages: 8,
      },
    }),
  );
}

const overview = (changes: Partial<StoreOverview> = {}): StoreOverview => ({
  settings: { ...storeSettingsDefaults, currency: "GBP" },
  pages: [
    { kind: "product", slug: "store/product", id: "page_p", published: true },
    { kind: "category", slug: "store/category", id: "page_c", published: true },
  ],
  counts: { products: 3, active: 1, categories: 2 },
  shadowingPages: [],
  ...changes,
});

const row = (changes: Partial<AdminProductRow>): AdminProductRow => ({
  id: "prod_x",
  title: "Product",
  slug: "product",
  status: "active",
  kind: "physical",
  cover: "/site/desk.webp",
  minPrice: 2500,
  maxPrice: 2500,
  variants: 1,
  stock: null,
  issues: [],
  updatedAt: now,
  ...changes,
});
const rows = [
  row({
    id: "prod_tee",
    title: "Linen tee",
    slug: "linen-tee",
    minPrice: 2500,
    maxPrice: 2700,
    variants: 2,
    stock: 3,
  }),
  row({
    id: "prod_mug",
    title: "Draft mug",
    slug: "draft-mug",
    status: "draft",
    cover: null,
    minPrice: null,
    maxPrice: null,
    issues: ["a price", "a cover image"],
  }),
  row({
    id: "prod_cap",
    title: "Old cap",
    slug: "old-cap",
    status: "archived",
    stock: 0,
  }),
];

const product = (changes: Partial<AdminProduct> = {}): AdminProduct => ({
  id: "prod_tote",
  title: "Everyday tote",
  slug: "everyday-tote",
  description: "",
  status: "draft",
  kind: "physical",
  media: [
    { src: "/site/desk.webp", alt: "On a desk" },
    { src: "/site/lounge.webp", alt: "In a lounge" },
  ],
  price: null,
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
  createdAt: now,
  updatedAt: now,
  publishedAt: null,
  ...changes,
});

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
  updatedAt: now,
  ...changes,
});

type Sent = { method: string; path: string; body: unknown };

/** The store's admin API as the stub keeps it. */
async function stubStore(
  page: BrowserPage,
  {
    first = product(),
    categories = [
      category({ id: "cat_tops", title: "Tops", slug: "tops", position: 0 }),
      category({
        id: "cat_tees",
        title: "Tees",
        slug: "tees",
        parentId: "cat_tops",
        position: 1,
      }),
      category({
        id: "cat_hats",
        title: "Hats",
        slug: "hats",
        status: "draft",
        position: 2,
      }),
    ],
    settings = overview(),
  }: {
    first?: AdminProduct;
    categories?: AdminCategory[];
    settings?: StoreOverview;
  } = {},
) {
  const sent: Sent[] = [];
  let current = first;
  let listed = categories;
  let shown = settings;
  await page.route("**/api/admin/store", (route) =>
    route.fulfill({ json: shown }),
  );
  // Checkout is on: Stripe's keys are set.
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
  await page.route("**/api/admin/store/settings", (route) => {
    const body = route.request().postDataJSON();
    sent.push({ method: "PUT", path: "settings", body });
    shown = { ...shown, settings: body };
    return route.fulfill({ json: body });
  });
  await page.route(
    (url) => url.pathname === "/api/admin/store/products",
    (route) => {
      const request = route.request();
      if (request.method() === "POST") {
        const body = request.postDataJSON() as { title: string; slug: string };
        sent.push({ method: "POST", path: "products", body });
        if (body.slug === "linen-tee")
          return route.fulfill({
            status: 409,
            json: {
              error: {
                code: "CONFLICT",
                message: "Another product has that address",
              },
            },
          });
        current = product({ id: "prod_new", ...body });
        return route.fulfill({ status: 201, json: current });
      }
      const url = new URL(request.url());
      const q = url.searchParams.get("q")?.toLowerCase() ?? "";
      const status = url.searchParams.get("status");
      const items = rows.filter(
        (each) =>
          (!q || each.title.toLowerCase().includes(q)) &&
          (!status || each.status === status),
      );
      return route.fulfill({
        json: {
          items,
          total: items.length,
          pageSize: 25,
          counts: { all: 3, draft: 1, active: 1, archived: 1 },
        },
      });
    },
  );
  // A save made from an older copy than the stub's is refused, as the
  // server refuses it.
  const conflict = (what: string) => ({
    status: 409,
    json: {
      error: {
        code: "CONFLICT",
        message: `Someone else saved this ${what}. Reload to see their changes.`,
      },
    },
  });
  await page.route("**/api/admin/store/products/*", (route) => {
    const request = route.request();
    if (request.method() === "PUT") {
      const body = request.postDataJSON() as AdminProduct & {
        baseUpdatedAt?: string;
      };
      sent.push({ method: "PUT", path: `products/${current.id}`, body });
      if (body.baseUpdatedAt && body.baseUpdatedAt !== current.updatedAt)
        return route.fulfill(conflict("product"));
      current = {
        ...current,
        ...body,
        variants: body.variants.map((variant, index) => ({
          ...variant,
          id: variant.id ?? `var_new_${index}`,
        })),
        updatedAt: new Date().toISOString(),
      };
      return route.fulfill({ json: current });
    }
    if (request.method() === "DELETE") {
      sent.push({
        method: "DELETE",
        path: `products/${current.id}`,
        body: null,
      });
      return route.fulfill({ status: 204, body: "" });
    }
    return route.fulfill({ json: current });
  });
  await page.route("**/api/admin/store/categories", (route) => {
    const request = route.request();
    if (request.method() === "POST") {
      const body = request.postDataJSON() as AdminCategory;
      sent.push({ method: "POST", path: "categories", body });
      const made = category({
        ...body,
        id: "cat_new",
        position: listed.length,
      });
      listed = [...listed, made];
      return route.fulfill({ status: 201, json: made });
    }
    return route.fulfill({ json: { categories: listed } });
  });
  await page.route("**/api/admin/store/categories/*", (route) => {
    const request = route.request();
    const id = new URL(request.url()).pathname.split("/").pop() ?? "";
    const body = request.postDataJSON() as AdminCategory & {
      baseUpdatedAt?: string;
    };
    sent.push({ method: "PUT", path: `categories/${id}`, body });
    const found = listed.find((each) => each.id === id);
    if (!found) return route.fulfill({ status: 404, json: {} });
    if (body.baseUpdatedAt && body.baseUpdatedAt !== found.updatedAt)
      return route.fulfill(conflict("category"));
    const { baseUpdatedAt: _, ...change } = body;
    const saved = { ...found, ...change, updatedAt: new Date().toISOString() };
    listed = listed.map((each) => (each.id === id ? saved : each));
    return route.fulfill({ json: saved });
  });
  // One level's order: the others keep theirs.
  await page.route("**/api/admin/store/category-order", (route) => {
    const body = route.request().postDataJSON() as { ids: string[] };
    sent.push({ method: "PUT", path: "category-order", body });
    listed = listed
      .map((each) =>
        body.ids.includes(each.id)
          ? { ...each, position: body.ids.indexOf(each.id) }
          : each,
      )
      .sort((a, b) => a.position - b.position);
    return route.fulfill({ json: { categories: listed } });
  });
  // Someone else saving, in another tab: what the stub keeps moves on.
  const later = new Date(Date.now() + 60_000).toISOString();
  const elsewhere = {
    later,
    product(changes: Partial<AdminProduct>) {
      current = { ...current, ...changes, updatedAt: later };
    },
    category(id: string, changes: Partial<AdminCategory>) {
      listed = listed.map((each) =>
        each.id === id ? { ...each, ...changes, updatedAt: later } : each,
      );
    },
    // As the server deletes one: a product that was in it counts as saved.
    deleteCategory(id: string) {
      listed = listed.filter((each) => each.id !== id);
      if (current.categoryIds.includes(id))
        current = {
          ...current,
          categoryIds: current.categoryIds.filter((each) => each !== id),
          updatedAt: later,
        };
    },
  };
  return Object.assign(sent, { elsewhere });
}

const noSideScroll = (page: BrowserPage) =>
  page.evaluate(
    () => document.documentElement.scrollWidth <= window.innerWidth,
  );

test("an admin finds products by search and status, and a draft says what it needs", async ({
  page,
  isMobile,
}) => {
  if (isMobile) await page.setViewportSize({ width: 375, height: 812 });
  await signedIn(page, "admin");
  await stubStore(page);
  await page.goto("/admin/store");
  const table = page.getByRole("table");
  await expect(table.getByRole("link", { name: "Linen tee" })).toBeVisible();
  await expect(table).toContainText("£25.00–£27.00");
  await expect(table).toContainText("Needs a price and a cover image");
  expect(await noSideScroll(page)).toBe(true);
  // The store's tabs, the products' marked as the one shown.
  const tabs = page.getByRole("navigation", { name: "Store" });
  await expect(tabs.getByRole("link", { name: "Products" })).toHaveAttribute(
    "aria-current",
    "page",
  );

  await page.getByRole("radio", { name: /Draft/ }).click();
  await expect(page).toHaveURL(/status=draft/);
  await expect(table.getByRole("link")).toHaveText(["Draft mug"]);
  await page.getByRole("radio", { name: /All/ }).click();
  await expect(page).not.toHaveURL(/status=/);

  const search = page.getByLabel("Search products");
  await search.fill("cap");
  await expect(page).toHaveURL(/q=cap/);
  await expect(table.getByRole("link")).toHaveText(["Old cap"]);
  await expect(table).toContainText("Out of stock");

  // A row opens its product from the keyboard too.
  await search.fill("");
  await table.getByRole("link", { name: "Linen tee" }).focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/admin\/store\/products\/prod_tee$/);
});

test("a new product takes its address from the title and opens in the editor", async ({
  page,
}) => {
  await signedIn(page, "admin");
  const sent = await stubStore(page);
  await page.goto("/admin/store");
  await page.getByRole("button", { name: "New product" }).click();
  const dialog = page.getByRole("dialog", { name: "New product" });
  await dialog.getByLabel("Title").fill("Linen Tee!");
  await expect(dialog.getByLabel("Address")).toHaveValue("linen-tee");
  await dialog.getByRole("button", { name: "Create product" }).click();
  // That address is taken: said under it, and the dialog stays open.
  await expect(dialog).toContainText("Another product has that address");
  await dialog.getByLabel("Address").fill("linen-tee-2");
  await dialog.getByRole("button", { name: "Create product" }).click();
  await expect(page).toHaveURL(/\/admin\/store\/products\/prod_new$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "Linen Tee!" }),
  ).toBeVisible();
  expect(sent.filter((each) => each.method === "POST")).toEqual([
    {
      method: "POST",
      path: "products",
      body: { title: "Linen Tee!", slug: "linen-tee" },
    },
    {
      method: "POST",
      path: "products",
      body: { title: "Linen Tee!", slug: "linen-tee-2" },
    },
  ]);
});

test("the product editor: cover, options into variants, bulk set, activation and unsaved changes", async ({
  page,
  isMobile,
}) => {
  if (isMobile) await page.setViewportSize({ width: 375, height: 812 });
  await signedIn(page, "admin");
  const sent = await stubStore(page);
  await page.goto("/admin/store/products/prod_tote");
  await expect(
    page.getByRole("heading", { level: 1, name: "Everyday tote" }),
  ).toBeVisible();
  expect(await noSideScroll(page)).toBe(true);

  // Active without a price: said at once, and saving is refused.
  await page.getByRole("radio", { name: /Active/ }).click();
  await expect(page.getByRole("alert").first()).toHaveText(
    "Add a price before making this product active.",
  );
  await page.getByRole("button", { name: "Save" }).click();
  expect(sent.filter((each) => each.method === "PUT")).toEqual([]);
  // Off the toast: on a phone it lands over Save, and a pointer resting on
  // a toast keeps it open.
  await page.mouse.move(0, 0);
  await page.getByLabel("Price", { exact: true }).fill("25");
  await expect(
    page.getByText("Add a price before making this product active."),
  ).toHaveCount(0);

  // The second image becomes the cover, from the keyboard.
  const images = page.getByRole("list", {
    name: "Images, the first is the cover",
  });
  await images.getByRole("button", { name: "Make image 2 the cover" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("Alt text for image 1")).toHaveValue(
    "In a lounge",
  );
  await expect(page.getByText("Image 2 is now the cover")).toBeAttached();

  // Two options: every combination becomes a variant.
  await page.getByRole("button", { name: "Add an option" }).click();
  const size = page.getByRole("group", { name: "Option 1" });
  await size.getByLabel("Name").fill("Size");
  await size.getByLabel("Values").fill("S");
  await page.keyboard.press("Enter");
  await size.getByLabel("Values").fill("M,");
  await page.getByRole("button", { name: "Add an option" }).click();
  const colour = page.getByRole("group", { name: "Option 2" });
  await colour.getByLabel("Name").fill("Colour");
  await colour.getByLabel("Values").fill("Sand");
  await page.keyboard.press("Enter");
  const variants = page.getByRole("table", { name: "Variants" });
  await expect(variants.getByRole("rowheader")).toHaveText([
    "S / Sand",
    "M / Sand",
  ]);
  await expect(page.getByText("2 variants, 2 on sale.")).toBeVisible();

  // Bulk set: M costs more; then stock, tracked, per variant.
  await page.getByRole("checkbox", { name: "Pick M / Sand" }).click();
  const bulk = page.getByRole("group", { name: "Set on several variants" });
  await bulk.getByLabel("To").fill("27");
  await bulk.getByRole("button", { name: "Apply to 1 picked" }).click();
  await expect(
    page.getByLabel("Price for M / Sand", { exact: true }),
  ).toHaveValue("27.00");
  await expect(
    page.getByLabel("Price for S / Sand", { exact: true }),
  ).toHaveValue("");
  await page.getByRole("switch", { name: "Track stock" }).click();
  await page.getByLabel("Stock for S / Sand").fill("3");
  await page.getByLabel("Price for S / Sand", { exact: true }).fill("twelve");
  await page.getByLabel("Price for S / Sand", { exact: true }).blur();
  await expect(
    page.getByLabel("Price for S / Sand", { exact: true }),
  ).toHaveAttribute("aria-invalid", "true");
  await page.getByLabel("Price for S / Sand", { exact: true }).fill("");

  // Leaving with unsaved changes asks first.
  await page.getByRole("link", { name: "All products" }).click();
  const leave = page.getByRole("alertdialog", {
    name: "Leave without saving?",
  });
  await expect(leave).toBeVisible();
  await leave.getByRole("button", { name: "Keep editing" }).click();
  await expect(page).toHaveURL(/prod_tote$/);

  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("All changes saved.")).toBeVisible();
  const saved = sent.find((each) => each.method === "PUT")?.body as Record<
    string,
    unknown
  >;
  expect(saved).toMatchObject({
    status: "active",
    price: 2500,
    trackStock: true,
    media: [
      { src: "/site/lounge.webp", alt: "In a lounge" },
      { src: "/site/desk.webp", alt: "On a desk" },
    ],
    options: [
      { name: "Size", values: ["S", "M"] },
      { name: "Colour", values: ["Sand"] },
    ],
  });
  expect(
    (
      saved.variants as { options: string[]; price: number; stock: number }[]
    ).map((variant) => [
      variant.options.join("/"),
      variant.price,
      variant.stock,
    ]),
  ).toEqual([
    ["S/Sand", null, 3],
    ["M/Sand", 2700, 0],
  ]);
  // Saved: leaving asks nothing.
  await page.getByRole("link", { name: "All products" }).click();
  await expect(page).toHaveURL(/\/admin\/store$/);
});

test("categories nest one level, reorder and take products", async ({
  page,
}) => {
  await signedIn(page, "admin");
  const sent = await stubStore(page);
  await page.goto("/admin/store/categories");
  const table = page.getByRole("table");
  await expect(table.getByRole("row")).toHaveCount(4);
  await expect(table).toContainText("/shop/tops");
  // Tees is under Tops; Hats moves above Tops among the top level, and
  // only the top level's order is sent.
  await page.getByRole("button", { name: "Move Hats up" }).click();
  await expect
    .poll(() => sent.find((each) => each.path === "category-order")?.body)
    .toEqual({ ids: ["cat_hats", "cat_tops"] });
  await expect(table.getByRole("row").nth(1)).toContainText("Hats");

  await page.getByRole("button", { name: "New category" }).click();
  const dialog = page.getByRole("dialog", { name: "New category" });
  await dialog.getByLabel("Title", { exact: true }).fill("Bags & totes");
  await expect(dialog.getByLabel("Address")).toHaveValue("bags-totes");
  await dialog.getByRole("button", { name: "Add category" }).click();
  await expect(dialog).toBeHidden();
  expect(sent.find((each) => each.path === "categories")?.body).toMatchObject({
    title: "Bags & totes",
    slug: "bags-totes",
    parentId: null,
    status: "active",
  });
});

test("in the category dialog the description's slash menu takes clicks, and Escape closes only it", async ({
  page,
}) => {
  await signedIn(page, "admin");
  const sent = await stubStore(page);
  await page.goto("/admin/store/categories");
  await page.getByRole("button", { name: "New category" }).click();
  const dialog = page.getByRole("dialog", { name: "New category" });
  await dialog.getByLabel("Title", { exact: true }).fill("Bags");
  const description = dialog.getByRole("textbox", {
    name: "Description",
    exact: true,
  });
  await description.click();
  await page.keyboard.type("/");
  const menu = page.getByRole("listbox", { name: "Add a block" });
  await expect(menu).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Backspace");
  await page.keyboard.type("/quo");
  await menu.getByRole("option", { name: /Quote/ }).click();
  await page.keyboard.type("Carry it all");
  await dialog.getByRole("button", { name: "Add category" }).click();
  await expect(dialog).toBeHidden();
  expect(sent.find((each) => each.path === "categories")?.body).toMatchObject({
    title: "Bags",
    description: "> Carry it all",
  });
});

test("renaming an option's value keeps its variants; taking one out drops only its own", async ({
  page,
}) => {
  await signedIn(page, "admin");
  const variant = (id: string, value: string, stock: number) => ({
    id,
    options: [value],
    sku: `TOTE-${value}`,
    price: null,
    compareAtPrice: null,
    stock,
    weight: null,
    image: null,
    available: true,
  });
  const sent = await stubStore(page, {
    first: product({
      options: [{ name: "Size", values: ["S", "M"] }],
      trackStock: true,
      variants: [variant("var_s", "S", 3), variant("var_m", "M", 5)],
    }),
  });
  await page.goto("/admin/store/products/prod_tote");
  const size = page.getByRole("group", { name: "Option 1" });
  await size.getByRole("button", { name: "Rename value S" }).click();
  await size.getByRole("textbox", { name: "Rename value S" }).fill("Small");
  await page.keyboard.press("Enter");
  const variants = page.getByRole("table", { name: "Variants" });
  await expect(variants.getByRole("rowheader")).toHaveText(["Small", "M"]);
  await expect(page.getByLabel("Stock for Small")).toHaveValue("3");
  await size.getByRole("button", { name: "Remove value M" }).click();
  await expect(variants.getByRole("rowheader")).toHaveText(["Small"]);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("All changes saved.")).toBeVisible();
  const body = sent.find((each) => each.method === "PUT")?.body as {
    options: unknown;
    variants: {
      id: string;
      options: string[];
      sku: string;
      stock: number;
      baseStock?: number;
    }[];
  };
  expect(body.options).toEqual([{ name: "Size", values: ["Small"] }]);
  // Each variant carries the stock it was loaded with, so the server can
  // apply a change on top of sales made meanwhile.
  expect(
    body.variants.map((each) => [
      each.id,
      each.options.join("/"),
      each.sku,
      each.stock,
      each.baseStock,
    ]),
  ).toEqual([["var_s", "Small", "TOTE-S", 3, 3]]);
});

test("a product saved elsewhere since it was opened isn't overwritten: Reload brings it in", async ({
  page,
}) => {
  await signedIn(page, "admin");
  const sent = await stubStore(page);
  await page.goto("/admin/store/products/prod_tote");
  const title = page.getByLabel("Title", { exact: true });
  await title.fill("Everyday tote bag");
  sent.elsewhere.product({ title: "Tote, saved elsewhere" });
  await page.getByRole("button", { name: "Save" }).click();
  const notice = page.getByText(/Reloading replaces your unsaved changes/);
  await expect(notice).toContainText(
    "Someone else saved this product. Reload to see their changes.",
  );
  // The edit is still unsaved: leaving asks.
  await page.getByRole("link", { name: "All products" }).click();
  const leave = page.getByRole("alertdialog", {
    name: "Leave without saving?",
  });
  await leave.getByRole("button", { name: "Keep editing" }).click();
  await page.getByRole("button", { name: "Reload" }).click();
  await expect(title).toHaveValue("Tote, saved elsewhere");
  await expect(notice).toHaveCount(0);
  // From their copy a save goes.
  await title.fill("Everyday tote");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("All changes saved.")).toBeVisible();
  expect(
    sent
      .filter((each) => each.method === "PUT")
      .map((each) => (each.body as { baseUpdatedAt?: string }).baseUpdatedAt),
  ).toEqual([now, sent.elsewhere.later]);
});

test("a deleted category drops out of the product editor instead of holding back its saves", async ({
  page,
}) => {
  await signedIn(page, "admin");
  // Opened with a category that's already gone: it isn't a change, and
  // it isn't sent.
  const sent = await stubStore(page, {
    first: product({ categoryIds: ["cat_tops", "cat_gone"] }),
  });
  await page.goto("/admin/store/products/prod_tote");
  await expect(page.getByLabel("Tops", { exact: true })).toBeChecked();
  await expect(page.getByText("All changes saved.")).toBeVisible();
  await page.getByLabel("Hats", { exact: true }).check();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("All changes saved.")).toBeVisible();
  const puts = () =>
    sent
      .filter((each) => each.method === "PUT")
      .map((each) => (each.body as { categoryIds: string[] }).categoryIds);
  expect(puts()).toEqual([["cat_tops", "cat_hats"]]);
  // Deleted while it's open: the save is refused as stale, and Reload
  // brings the product and the categories as they are now.
  sent.elsewhere.deleteCategory("cat_hats");
  await page.getByLabel("Title", { exact: true }).fill("Everyday tote bag");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(
    page.getByText(/Reloading replaces your unsaved changes/),
  ).toBeVisible();
  await page.getByRole("button", { name: "Reload" }).click();
  await expect(page.getByLabel("Hats", { exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Tops", { exact: true })).toBeChecked();
  // Typed only once Reload has put the saved title back, or it's undone.
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue(
    "Everyday tote",
  );
  await page.getByLabel("Title", { exact: true }).fill("Everyday tote bag");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("All changes saved.")).toBeVisible();
  expect(puts().at(-1)).toEqual(["cat_tops"]);
});

test("a category opens from its address, and a save from an older copy is refused until reloaded", async ({
  page,
}) => {
  await signedIn(page, "admin");
  const sent = await stubStore(page);
  await page.goto("/admin/store/categories?category=cat_tops");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toHaveAccessibleName("Edit “Tops”");
  await dialog
    .getByRole("textbox", { name: /^Description/ })
    .first()
    .fill("Shirts and tees.");
  sent.elsewhere.category("cat_tops", { title: "Tops & tees" });
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(
    dialog.getByText(/Reloading replaces your unsaved changes/),
  ).toBeVisible();
  await dialog.getByRole("button", { name: "Reload" }).click();
  await expect(dialog.getByLabel("Title", { exact: true })).toHaveValue(
    "Tops & tees",
  );
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  await expect(page).not.toHaveURL(/category=/);
  expect(
    sent
      .filter((each) => each.path === "categories/cat_tops")
      .map((each) => (each.body as { baseUpdatedAt?: string }).baseUpdatedAt),
  ).toEqual([now, sent.elsewhere.later]);
});

test("pages made at store addresses first are listed, each linking to its settings", async ({
  page,
}) => {
  await signedIn(page, "admin");
  await stubStore(page, {
    settings: overview({
      shadowingPages: [
        { id: "page_old", slug: "shop", title: "Our old shop", path: "/shop" },
        {
          id: "page_tee",
          slug: "products/linen-tee",
          title: "The tee's story",
          path: "/products/linen-tee",
        },
      ],
    }),
  });
  await page.goto("/admin/store");
  await expect(
    page.getByText(
      "2 pages are at store addresses, so the store doesn't show there",
    ),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Our old shop" }),
  ).toHaveAttribute("href", "/admin/pages/page_old/edit");
  await expect(
    page.getByRole("link", { name: "The tee's story" }),
  ).toHaveAttribute("href", "/admin/pages/page_tee/edit");
});

test("settings: the currency relabels prices, and a viewer reads everything without changing it", async ({
  page,
}) => {
  await signedIn(page, "admin");
  const sent = await stubStore(page);
  await page.goto("/admin/store/settings");
  await expect(page.getByText("Prices", { exact: true })).toBeVisible();
  // The shop sells in pounds, like the plans: nothing to warn about.
  await expect(page.getByTestId("plan-currency")).toHaveCount(0);
  await page.getByRole("combobox", { name: "Currency" }).click();
  await page.getByRole("option", { name: /^EUR/ }).click();
  // Another currency from the plans' says so.
  await expect(page.getByTestId("plan-currency")).toContainText(
    "Plans are billed in GBP (Pro is £15 a month)",
  );
  await expect(page.getByText(/£12\.50 becomes €12\.50/)).toBeVisible();
  await page.getByRole("switch", { name: /Prices include tax/ }).click();
  await page
    .locator("section", { has: page.getByRole("heading", { name: "Prices" }) })
    .getByRole("button", { name: "Save" })
    .click();
  await expect
    .poll(() => sent.find((each) => each.path === "settings")?.body)
    .toEqual({
      ...storeSettingsDefaults,
      currency: "EUR",
      pricesIncludeTax: false,
    });
  await expect(page.getByRole("link", { name: "Design it" })).toHaveCount(2);
});

test("checkout settings: a shipping zone with its rates, Stripe Tax and discount codes", async ({
  page,
}) => {
  await signedIn(page, "admin");
  const sent = await stubStore(page);
  await page.goto("/admin/store/settings");
  const checkout = page.locator("section", {
    has: page.getByRole("heading", { name: "Checkout" }),
  });
  await expect(checkout.getByText(/No zones: checkout asks/)).toBeVisible();
  // Stripe is connected, so the preview's switch has nothing to do.
  await expect(
    checkout.getByRole("switch", {
      name: /Show a checkout preview while payments are off/,
    }),
  ).toBeDisabled();
  await expect(
    checkout.getByText("Stripe is connected: checkout takes payments."),
  ).toBeVisible();
  await expect(checkout.getByText("Payments aren't connected")).toHaveCount(0);
  const save = checkout.getByRole("button", { name: "Save" });
  await expect(save).toBeDisabled();
  await checkout.getByRole("button", { name: "Add shipping zone" }).click();
  await checkout.getByRole("textbox", { name: "Zone" }).fill("United Kingdom");
  await checkout.getByRole("combobox").click();
  await page.getByPlaceholder("Search countries").fill("United Kingdom");
  await page.getByRole("option", { name: /United Kingdom/ }).click();
  await expect(
    checkout.getByRole("list", { name: "United Kingdom countries" }),
  ).toContainText("United Kingdom");
  await checkout.getByLabel("Costs").fill("4.50");
  await checkout.getByLabel(/Free over/).fill("50");
  await checkout
    .getByRole("switch", { name: /Work out tax with Stripe Tax/ })
    .click();
  await checkout.getByRole("switch", { name: /Discount codes/ }).click();
  await save.click();
  await expect
    .poll(() => sent.find((each) => each.path === "settings")?.body)
    .toEqual({
      ...storeSettingsDefaults,
      currency: "GBP",
      shippingZones: [
        {
          name: "United Kingdom",
          countries: ["GB"],
          rates: [{ name: "Standard", amount: 450, freeOver: 5000 }],
        },
      ],
      taxMode: "stripe",
      promotionCodes: true,
    });
});

test("invoice settings: the seller's details and asking business buyers for a VAT number; a viewer reads them", async ({
  page,
  isMobile,
}) => {
  if (isMobile) await page.setViewportSize({ width: 375, height: 812 });
  await signedIn(page, "admin");
  const sent = await stubStore(page);
  await page.goto("/admin/store/settings");
  // PRD 147, part C3: what every invoice prints about the seller.
  const invoices = page.locator("section", {
    has: page.getByRole("heading", { name: "Invoices" }),
  });
  await expect(invoices.getByText(/Every order paid in one go/)).toBeVisible();
  const save = invoices.getByRole("button", { name: "Save" });
  await expect(save).toBeDisabled();
  await invoices.getByLabel("Seller name").fill("Operator Stack Ltd");
  await invoices.getByLabel("Address").fill("1 High Street\nLondon EC1A 1AA");
  await invoices.getByLabel("VAT number", { exact: true }).fill("GB123456789");
  await invoices
    .getByLabel("Note on every invoice")
    .fill("Company number 01234567.");
  await expect(
    invoices.getByText("Checkout asks for no business details."),
  ).toBeVisible();
  await invoices
    .getByRole("switch", { name: /Ask for a company and VAT number/ })
    .click();
  await expect(
    invoices.getByText(/Checkout lets a business buyer give its name/),
  ).toBeVisible();
  await save.click();
  await expect(page.getByText("Invoice settings saved")).toBeVisible();
  await expect
    .poll(() => sent.find((each) => each.path === "settings")?.body)
    .toEqual({
      ...storeSettingsDefaults,
      currency: "GBP",
      invoiceName: "Operator Stack Ltd",
      invoiceAddress: "1 High Street\nLondon EC1A 1AA",
      taxNumber: "GB123456789",
      invoiceNote: "Company number 01234567.",
      collectTaxIds: true,
    });
  // Saved, there's nothing left to save.
  await expect(save).toBeDisabled();

  await page.unrouteAll({ behavior: "ignoreErrors" });
  await signedIn(page, "viewer");
  await stubStore(page, {
    settings: overview({
      settings: {
        ...storeSettingsDefaults,
        currency: "GBP",
        invoiceName: "Operator Stack Ltd",
        collectTaxIds: true,
      },
    }),
  });
  await page.goto("/admin/store/settings");
  const read = page.locator("section", {
    has: page.getByRole("heading", { name: "Invoices" }),
  });
  await expect(read.getByLabel("Seller name")).toHaveValue(
    "Operator Stack Ltd",
  );
  await expect(read.getByLabel("Seller name")).toBeDisabled();
  await expect(
    read.getByRole("switch", { name: /Ask for a company and VAT number/ }),
  ).toBeDisabled();
  await expect(read.getByRole("button", { name: "Save" })).toHaveCount(0);
});

test("checkout settings: without Stripe, the checkout preview is on until it's switched off", async ({
  page,
}) => {
  await signedIn(page, "admin");
  const sent = await stubStore(page);
  // No Stripe keys: checkout is off and shows its preview.
  await page.route("**/api/store/checkout", (route) =>
    route.fulfill({
      json: {
        enabled: false,
        publishableKey: null,
        countries: null,
        country: null,
        checkoutPreview: true,
        missing: ["STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET"],
      },
    }),
  );
  await page.goto("/admin/store/settings");
  const checkout = page.locator("section", {
    has: page.getByRole("heading", { name: "Checkout" }),
  });
  await expect(checkout.getByText("Payments aren't connected")).toBeVisible();
  await expect(
    checkout.getByText(/^Visitors can fill a basket and see checkout/),
  ).toBeVisible();
  const preview = checkout.getByRole("switch", {
    name: /Show a checkout preview while payments are off/,
  });
  await expect(preview).toBeChecked();
  await preview.click();
  await expect(
    checkout.getByText(/products show no Add to cart or Buy now/),
  ).toBeVisible();
  await checkout.getByRole("button", { name: "Save" }).click();
  await expect
    .poll(() => sent.find((each) => each.path === "settings")?.body)
    .toEqual({
      ...storeSettingsDefaults,
      currency: "GBP",
      checkoutPreview: false,
    });
});

test("discount codes: made in a dialog, a taken code says so, and each switches off", async ({
  page,
}) => {
  await signedIn(page, "admin");
  await stubStore(page);
  const made: unknown[] = [];
  const launch: Discount = {
    id: "disc_1",
    code: "LAUNCH20",
    kind: "percent",
    value: 20,
    currency: null,
    minimum: null,
    maxRedemptions: null,
    expiresAt: null,
    active: true,
    used: 3,
    event: null,
    tiers: [],
    createdAt: now,
  };
  let discounts = [launch];
  await page.route("**/api/admin/store/discounts", (route) => {
    const request = route.request();
    if (request.method() === "POST") {
      const body = request.postDataJSON() as { code: string; value: number };
      made.push(body);
      if (body.code === "LAUNCH20")
        return route.fulfill({
          status: 409,
          json: {
            error: { code: "CONFLICT", message: "That code is taken" },
          },
        });
      const discount: Discount = {
        ...launch,
        ...body,
        id: "disc_2",
        kind: "amount",
        currency: "GBP",
        used: 0,
      };
      discounts = [discount, ...discounts];
      return route.fulfill({ status: 201, json: discount });
    }
    return route.fulfill({
      json: { discounts, promotionCodes: false, enabled: true, events: [] },
    });
  });
  await page.route("**/api/admin/store/discounts/*", (route) => {
    const body = route.request().postDataJSON() as { active: boolean };
    discounts = discounts.map((each) =>
      each.id === "disc_1" ? { ...each, active: body.active } : each,
    );
    return route.fulfill({
      json: discounts.find((each) => each.id === "disc_1"),
    });
  });
  await page.goto("/admin/store/discounts");
  await expect(page.getByText("The cart doesn't take codes")).toBeVisible();
  await expect(
    page.getByRole("cell", { name: "LAUNCH20", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "New code" }).click();
  const dialog = page.getByRole("dialog", { name: "New discount code" });
  await dialog.getByLabel("Code").fill("launch20");
  await dialog.getByRole("button", { name: "Make code" }).click();
  await expect(dialog.getByText("That code is taken")).toBeVisible();
  await dialog.getByLabel("Code").fill("friends 5");
  await dialog.getByRole("radio", { name: "An amount" }).click();
  await dialog.getByLabel("Amount").fill("5");
  await dialog.getByRole("button", { name: "Make code" }).click();
  await expect(dialog).toBeHidden();
  await expect(
    page.getByRole("cell", { name: "FRIENDS5", exact: true }),
  ).toBeVisible();
  expect(made.at(-1)).toMatchObject({
    code: "FRIENDS5",
    kind: "amount",
    value: 500,
  });
  await page.getByRole("switch", { name: "LAUNCH20 is on" }).click();
  await expect(
    page.getByRole("switch", { name: "LAUNCH20 is on" }),
  ).not.toBeChecked();
});

test("a digital product takes its file from Media, and an agent's description is used or dismissed", async ({
  page,
  isMobile,
}) => {
  if (isMobile) await page.setViewportSize({ width: 375, height: 812 });
  await signedIn(page, "admin");
  const suggestion = {
    description: "A roomy tote for every day, in heavy canvas.",
    at: now,
  };
  const sent = await stubStore(page, {
    first: product({ kind: "digital", suggestion }),
  });
  const guide = "/media/0123456789abcdef0123456789abcdef/field-guide.pdf";
  await page.route("**/api/admin/media?*", (route) =>
    route.fulfill({
      json: {
        assets: [
          {
            id: "0123456789abcdef0123456789abcdef",
            kind: "document",
            visibility: "private",
            filename: "field-guide.pdf",
            mime: "application/pdf",
            bytes: 245_000,
            width: null,
            height: null,
            alt: "",
            focus: null,
            folder: "",
            renditions: [],
            placeholder: null,
            color: null,
            url: guide,
            src: guide,
            thumb: "",
            revision: "1",
            uploadedBy: null,
            usedOn: [],
            video: null,
            createdAt: now,
            updatedAt: now,
          },
        ],
        storage: { ready: true, kind: "disk", problem: null },
        total: 1,
        page: 1,
        pageSize: 60,
        folders: [],
        counts: {
          all: 1,
          image: 0,
          video: 0,
          document: 1,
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
  let dismissed = false;
  await page.route(
    "**/api/admin/store/products/prod_tote/suggestion",
    (route) => {
      dismissed = true;
      return route.fulfill({ json: product({ kind: "digital" }) });
    },
  );
  await page.goto("/admin/store/products/prod_tote");
  await expect(
    page.getByText("An agent suggested a description"),
  ).toBeVisible();
  await expect(page.getByText(suggestion.description)).toBeVisible();

  // Its file, chosen from the library's documents.
  await expect(page.getByText("No file yet")).toBeVisible();
  await page.getByRole("button", { name: "Choose a PDF" }).click();
  const picker = page.getByRole("dialog");
  await picker.getByRole("button", { name: /^field-guide\.pdf/ }).click();
  await picker.getByRole("button", { name: "Use document" }).click();
  await expect(picker).toBeHidden();
  await expect(page.getByText("field-guide.pdf")).toBeVisible();

  // Using the suggestion puts it in the editor; saving sends both.
  await page.getByRole("button", { name: "Use it" }).click();
  await expect(page.getByText("An agent suggested a description")).toBeHidden();
  await page.getByRole("button", { name: "Save" }).click();
  await expect
    .poll(() => sent.filter((each) => each.method === "PUT").length)
    .toBe(1);
  expect(sent.find((each) => each.method === "PUT")?.body).toMatchObject({
    download: guide,
    description: suggestion.description,
  });
  expect(dismissed).toBe(false);
});

test("dismissing an agent's description keeps the product's own", async ({
  page,
}) => {
  await signedIn(page, "admin");
  await stubStore(page, {
    first: product({
      description: "Our own words.",
      suggestion: { description: "An agent's words.", at: now },
    }),
  });
  let dismissed = 0;
  await page.route(
    "**/api/admin/store/products/prod_tote/suggestion",
    (route) => {
      expect(route.request().method()).toBe("DELETE");
      dismissed += 1;
      return route.fulfill({
        json: product({ description: "Our own words.", suggestion: null }),
      });
    },
  );
  await page.goto("/admin/store/products/prod_tote");
  await page.getByRole("button", { name: "Dismiss" }).click();
  await expect(page.getByText("An agent suggested a description")).toBeHidden();
  expect(dismissed).toBe(1);
  // A physical product has no file to choose.
  await expect(page.getByRole("button", { name: "Choose a PDF" })).toHaveCount(
    0,
  );
});

test("the order bump: a download found by search, a lower price and its tick box line, saved with the product", async ({
  page,
  isMobile,
}) => {
  if (isMobile) await page.setViewportSize({ width: 375, height: 812 });
  await signedIn(page, "admin");
  await stubStore(page);
  const searches: string[] = [];
  await page.route(
    (url) => url.pathname === "/api/admin/store/bump-items",
    (route) => {
      const url = new URL(route.request().url());
      searches.push(url.search);
      const q = url.searchParams.get("q")?.toLowerCase() ?? "";
      return route.fulfill({
        json: {
          products: "field guide".includes(q)
            ? [
                {
                  id: "prod_guide",
                  title: "Field guide",
                  slug: "field-guide",
                  kind: "digital",
                  status: "draft",
                  image: null,
                  price: 1900,
                },
              ]
            : [],
        } satisfies BumpCandidates,
      });
    },
  );
  // Saves answer as the server does: the bump with what the editor shows,
  // and why checkout won't offer it while it's a draft.
  const saves: Record<string, unknown>[] = [];
  let saved = product();
  await page.route("**/api/admin/store/products/prod_tote", (route) => {
    const request = route.request();
    if (request.method() !== "PUT") return route.fallback();
    const body = request.postDataJSON() as AdminProduct & {
      bump: { productId: string; price: number | null; text: string } | null;
    };
    saves.push(body);
    const bump: AdminBump | null = body.bump && {
      ...body.bump,
      title: "Field guide",
      slug: "field-guide",
      kind: "digital",
      image: null,
      regularPrice: 1900,
      issue: "Field guide isn't on sale, so checkout doesn't offer it",
    };
    saved = {
      ...saved,
      ...body,
      bump,
      updatedAt: new Date().toISOString(),
    };
    return route.fulfill({ json: saved });
  });

  await page.goto("/admin/store/products/prod_tote");
  await expect(
    page.getByRole("heading", { level: 1, name: "Everyday tote" }),
  ).toBeVisible();
  await page.getByLabel("Offer a product").fill("guide");
  await page
    .getByRole("list", { name: "Products to offer" })
    .getByRole("button", { name: "Offer Field guide" })
    .click();
  // Never the product itself.
  expect(searches.at(-1)).toContain("exclude=prod_tote");
  await expect(page.getByText("Download · £19.00 on its own")).toBeVisible();
  await expect(page.getByLabel("Tick box line")).toHaveAttribute(
    "placeholder",
    "Add Field guide to your order",
  );
  await page.getByLabel("Bump price").fill("9");
  await page.getByLabel("Tick box line").fill("Add the field guide for £9");
  expect(await noSideScroll(page)).toBe(true);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("All changes saved.")).toBeVisible();
  expect(saves[0]?.bump).toEqual({
    productId: "prod_guide",
    price: 900,
    text: "Add the field guide for £9",
  });
  // The server says checkout won't offer a draft.
  await expect(page.getByText("Checkout doesn't offer it now")).toBeVisible();

  // Removing it saves no bump at all.
  await page.getByRole("button", { name: "Stop offering Field guide" }).click();
  await expect(page.getByLabel("Offer a product")).toBeVisible();
  await page.getByRole("button", { name: "Save" }).click();
  await expect.poll(() => saves.length).toBe(2);
  expect(saves[1]?.bump).toBeNull();
});

test("a viewer sees the store read-only", async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 375, height: 812 });
  await signedIn(page, "viewer");
  await stubStore(page);
  await page.goto("/admin/store");
  await expect(page.getByRole("link", { name: "Linen tee" })).toBeVisible();
  await expect(page.getByRole("button", { name: "New product" })).toHaveCount(
    0,
  );
  await page.goto("/admin/store/products/prod_tote");
  await expect(page.getByLabel("Title", { exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Save" })).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Delete product" }),
  ).toHaveCount(0);
  expect(await noSideScroll(page)).toBe(true);
  await page.goto("/admin/store/settings");
  await expect(page.getByRole("combobox", { name: "Currency" })).toBeDisabled();
});

test("a store missing its pages offers to add them", async ({ page }) => {
  await signedIn(page, "admin");
  await stubStore(page, {
    settings: overview({
      pages: [
        { kind: "product", slug: "store/product", id: null, published: false },
        {
          kind: "category",
          slug: "store/category",
          id: "page_c",
          published: true,
        },
      ],
    }),
  });
  let added = false;
  await page.route("**/api/admin/store/pages", (route) => {
    added = true;
    return route.fulfill({ json: overview() });
  });
  await page.goto("/admin/store");
  await page.getByRole("button", { name: "Add it" }).click();
  await expect.poll(() => added).toBe(true);
});
