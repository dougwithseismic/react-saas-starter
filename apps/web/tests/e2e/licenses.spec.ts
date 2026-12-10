import { type Page as BrowserPage, expect, test } from "@playwright/test";
import type {
  AccountOrder,
  AdminLicense,
  AdminLicenseRow,
  AdminOrder,
  AdminProduct,
  BuyerLicense,
  LicensePlan,
  LicenseSetting,
  StoreOverview,
} from "@repo/contracts";
import { storeSettingsDefaults } from "@repo/contracts";
import { stubShell } from "./shell";

// License keys (PRD 150, part A): Admin → Store → Licenses with its search
// and status filter in the URL, a key's page (disable, turn back on, remove
// an activation, Copy), a viewer reading keys cut to their last group
// without the actions, an order's keys on its admin page, a product's
// setting saved on its own, and the buyer's keys with Copy in Account →
// Orders. Part B: the plans that give a workspace a key, ticked and
// stopped above the list, and a plan's key with its workspace. The API is
// stubbed; issuing, the public calls, refunds, limits, plans' keys and the
// demo's masking are tested against a database in apps/server.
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

async function signedIn(
  page: BrowserPage,
  role: "admin" | "viewer" | "user" = "admin",
) {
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
          email: "grace@example.com",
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

const adaKey = "K7QF2-9XHMA-4D2RT-W8NPE-4FQ2K";
const row = (changes: Partial<AdminLicenseRow>): AdminLicenseRow => ({
  id: "lic_x",
  key: "22222-33333-44444-55555-66666",
  status: "active",
  product: { id: "prod_app", title: "Focus app" },
  source: "order",
  order: { id: "ord_ada", number: 1042 },
  organization: null,
  plan: null,
  buyer: { userId: "user_ada", name: "Ada Lovelace", email: "ada@example.com" },
  activations: { used: 0, limit: 3 },
  expiresAt: null,
  disabledAt: null,
  revokedAt: null,
  checkedAt: null,
  createdAt: now,
  ...changes,
});
const adaRow = row({
  id: "lic_ada",
  key: adaKey,
  activations: { used: 2, limit: 3 },
  checkedAt: now,
});
const teamKey = "TEAMK-EY234-56789-ABCDE-FGHJK";
const teamRow = row({
  id: "lic_team",
  key: teamKey,
  product: { id: null, title: "Team" },
  source: "plan",
  order: null,
  organization: { id: "org_acme", name: "Acme" },
  plan: "team",
  buyer: { userId: null, name: null, email: null },
  activations: { used: 1, limit: 10 },
});
const rows = [
  adaRow,
  row({
    id: "lic_alan",
    key: "ABCDE-FGHJK-LMNPQ-RSTUV-WXYZ2",
    status: "expired",
    product: { id: "prod_year", title: "Focus app, a year" },
    order: { id: "ord_alan", number: 1041 },
    buyer: { userId: null, name: "Alan Turing", email: "alan@example.com" },
    activations: { used: 0, limit: null },
    expiresAt: "2026-01-01T00:00:00.000Z",
  }),
  row({
    id: "lic_mary",
    key: "MNPQR-23456-789AB-CDEFG-HJKLM",
    status: "refunded",
    order: { id: "ord_mary", number: 1040 },
    buyer: {
      userId: "user_mary",
      name: "Mary Somerville",
      email: "mary@example.com",
    },
    revokedAt: now,
  }),
];
const license = (changes: Partial<AdminLicense> = {}): AdminLicense => ({
  ...adaRow,
  instances: [
    {
      id: "act_laptop",
      name: "Ada's laptop",
      activatedAt: now,
      deactivatedAt: null,
      removedBy: null,
    },
    {
      id: "act_desktop",
      name: "Ada's desktop",
      activatedAt: now,
      deactivatedAt: null,
      removedBy: null,
    },
  ],
  ...changes,
});

/** Masked as the server masks it for the read-only demo account. */
const masked = (key: string) => `•••••-…-${key.slice(-5)}`;

type Sent = { method: string; path: string; body: unknown };

/** The licenses API as the stub keeps it. */
async function stubLicenses(page: BrowserPage, viewer = false) {
  const sent: Sent[] = [];
  let current = license();
  const shown = <T extends AdminLicenseRow>(item: T): T =>
    viewer
      ? {
          ...item,
          key: masked(item.key),
          buyer: { ...item.buyer, name: "A. L.", email: "a•••@e•••.com" },
        }
      : item;
  await page.route("**/api/admin/store/license-plans", (route) =>
    route.fulfill({ json: { plans: [] } }),
  );
  await page.route(
    (url) => url.pathname === "/api/admin/store/licenses",
    (route) => {
      const url = new URL(route.request().url());
      const q = url.searchParams.get("q")?.toLowerCase() ?? "";
      const status = url.searchParams.get("status");
      const items = rows.filter(
        (each) =>
          (!q ||
            `${each.key} ${each.product.title} ${each.buyer.name} ${each.buyer.email}`
              .toLowerCase()
              .includes(q)) &&
          (!status || each.status === status),
      );
      return route.fulfill({
        json: {
          items: items.map(shown),
          total: items.length,
          pageSize: 25,
          counts: { all: 3, active: 1, expired: 1, disabled: 0, refunded: 1 },
        },
      });
    },
  );
  await page.route("**/api/admin/store/licenses/*", (route) =>
    route.fulfill({ json: shown(current) }),
  );
  await page.route("**/api/admin/store/licenses/*/*", (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.split("/").at(-1) ?? "";
    sent.push({ method: request.method(), path, body: null });
    if (path === "disable") {
      current = { ...current, status: "disabled", disabledAt: now };
      return route.fulfill({
        json: {
          license: current,
          message:
            "Disabled …-4FQ2K. Your app's next check says it's disabled.",
        },
      });
    }
    if (path === "enable") {
      current = { ...current, status: "active", disabledAt: null };
      return route.fulfill({
        json: { license: current, message: "Turned …-4FQ2K back on." },
      });
    }
    return route.fulfill({ status: 404, json: {} });
  });
  await page.route("**/api/admin/store/licenses/*/activations/*", (route) => {
    const request = route.request();
    const id = new URL(request.url()).pathname.split("/").at(-1) ?? "";
    sent.push({
      method: request.method(),
      path: `activations/${id}`,
      body: null,
    });
    current = {
      ...current,
      activations: { ...current.activations, used: 1 },
      instances: current.instances.map((instance) =>
        instance.id === id
          ? {
              ...instance,
              deactivatedAt: now,
              removedBy: { id: "user_e2e", name: "Grace" },
            }
          : instance,
      ),
    };
    return route.fulfill({
      json: {
        license: current,
        message: "Removed Ada's desktop. That app's next check says it's off.",
      },
    });
  });
  return sent;
}

test("an admin finds license keys by search and status, and opens one", async ({
  page,
  isMobile,
}) => {
  if (isMobile) await page.setViewportSize({ width: 375, height: 812 });
  await signedIn(page);
  await stubLicenses(page);
  await page.goto("/admin/store/licenses");
  await expect(page.getByRole("link", { name: "Licenses" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(page.getByText(adaKey)).toBeVisible();
  await expect(
    page.getByText("Expired", { exact: true }).first(),
  ).toBeVisible();
  // Searched by part of a key: the URL keeps it.
  await page
    .getByRole("searchbox", { name: "Search license keys" })
    .fill("lmnpq");
  await expect(page).toHaveURL(/q=lmnpq/);
  await expect(page.getByText("ABCDE-FGHJK-LMNPQ-RSTUV-WXYZ2")).toBeVisible();
  await expect(page.getByText(adaKey)).toHaveCount(0);
  await page.getByRole("searchbox", { name: "Search license keys" }).fill("");
  await expect(page).not.toHaveURL(/q=/);
  // Filtered by status.
  await page.getByRole("radio", { name: /Refunded/ }).click();
  await expect(page).toHaveURL(/status=refunded/);
  await expect(page.getByText("MNPQR-23456-789AB-CDEFG-HJKLM")).toBeVisible();
  await expect(page.getByText(adaKey)).toHaveCount(0);
  await page.getByRole("radio", { name: /All/ }).click();
  await expect(page).not.toHaveURL(/status=/);
  // A key opens its page.
  await page.getByRole("link", { name: adaKey }).click();
  await expect(page).toHaveURL(/\/admin\/store\/licenses\/lic_ada$/);
  await expect(
    page.getByRole("heading", { name: "License key for Focus app" }),
  ).toBeVisible();
  await expect(page.getByText("2 of 3 activations")).toBeVisible();
  await expect(page.getByText("Ada's laptop")).toBeVisible();
  await expect(page.getByRole("link", { name: "#1042" })).toHaveAttribute(
    "href",
    "/admin/store/orders/ord_ada",
  );
});

test("an admin copies a key, disables it, turns it back on and removes an activation", async ({
  page,
  context,
  browserName,
  isMobile,
}) => {
  if (isMobile) await page.setViewportSize({ width: 375, height: 812 });
  const clipboard = browserName === "chromium";
  if (clipboard)
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await signedIn(page);
  const sent = await stubLicenses(page);
  await page.goto("/admin/store/licenses/lic_ada");
  await expect(page.getByText(adaKey)).toBeVisible();
  if (clipboard) {
    await page.getByRole("button", { name: "Copy the key" }).click();
    await expect(page.getByRole("button", { name: "Copied" })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
      adaKey,
    );
  }
  expect(sent).toEqual([]);
  await page.getByRole("button", { name: "Disable" }).click();
  await expect(
    page.getByText(/Your app's next check says it's disabled/),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Turn back on" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Turn back on" }).click();
  await expect(page.getByRole("button", { name: "Disable" })).toBeVisible();
  await page.getByRole("button", { name: "Remove Ada's desktop" }).click();
  await expect(page.getByText(/Removed by Grace/)).toBeVisible();
  await expect(page.getByText("1 of 3 activations")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Remove Ada's desktop" }),
  ).toHaveCount(0);
  expect(sent).toEqual([
    { method: "POST", path: "disable", body: null },
    { method: "POST", path: "enable", body: null },
    { method: "DELETE", path: "activations/act_desktop", body: null },
  ]);
});

test("a viewer reads keys cut to their last group, without the actions", async ({
  page,
  isMobile,
}) => {
  if (isMobile) await page.setViewportSize({ width: 375, height: 812 });
  await signedIn(page, "viewer");
  await stubLicenses(page, true);
  await page.goto("/admin/store/licenses");
  await expect(page.getByText(masked(adaKey))).toBeVisible();
  await expect(page.getByText(adaKey)).toHaveCount(0);
  await page.getByRole("link", { name: masked(adaKey) }).click();
  await expect(
    page.getByRole("heading", { name: "License key for Focus app" }),
  ).toBeVisible();
  await expect(page.getByText(masked(adaKey))).toBeVisible();
  await expect(page.getByRole("button", { name: "Disable" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Remove/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Copy the key" })).toHaveCount(
    0,
  );
});

test("an admin ticks a plan, sets its limit, and stops its keys after asking", async ({
  page,
  isMobile,
}) => {
  if (isMobile) await page.setViewportSize({ width: 375, height: 812 });
  await signedIn(page);
  await stubLicenses(page);
  const saved: unknown[] = [];
  let settings: LicensePlan[] = [
    {
      planId: "pro",
      name: "Pro",
      enabled: false,
      activationLimit: null,
      issued: 0,
      subscribed: 3,
    },
    {
      planId: "team",
      name: "Team",
      enabled: true,
      activationLimit: 10,
      issued: 2,
      subscribed: 2,
    },
  ];
  await page.route("**/api/admin/store/license-plans", (route) =>
    route.fulfill({ json: { plans: settings } }),
  );
  await page.route("**/api/admin/store/license-plans/*", (route) => {
    const request = route.request();
    const planId = new URL(request.url()).pathname.split("/").at(-1);
    const body = request.postDataJSON() as {
      enabled: boolean;
      activationLimit: number | null;
    };
    saved.push({ planId, ...body });
    settings = settings.map((plan) =>
      plan.planId === planId
        ? {
            ...plan,
            ...body,
            issued: body.enabled ? plan.subscribed : 0,
          }
        : plan,
    );
    const plan = settings.find((each) => each.planId === planId);
    return route.fulfill({
      json: {
        plan,
        message: body.enabled
          ? `${plan?.name} gives a license key.`
          : `${plan?.name} no longer gives a license key. 2 workspaces' keys stopped working.`,
      },
    });
  });
  await page.goto("/admin/store/licenses");
  // A plan's key in the list, by its workspace.
  await expect(page.getByText("Plans' license keys")).toBeVisible();
  const pro = page.getByRole("switch", { name: "Pro gives a license key" });
  await expect(pro).toHaveAttribute("aria-checked", "false");
  await expect(page.getByText("3 workspaces on it now")).toBeVisible();
  await pro.click();
  await expect(pro).toHaveAttribute("aria-checked", "true");
  await expect(
    page.getByText("3 workspaces of 3 on it have a key"),
  ).toBeVisible();
  // The limit saves with its own button.
  const limits = page.getByLabel("Activation limit");
  await limits.first().fill("5");
  await page.getByRole("button", { name: "Save limit" }).click();
  await expect(page.getByRole("button", { name: "Save limit" })).toHaveCount(0);
  // Turning off a plan with keys asks first.
  const team = page.getByRole("switch", { name: "Team gives a license key" });
  await team.click();
  await expect(
    page.getByRole("alertdialog", { name: "Stop Team's license keys?" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Stop the keys" }).click();
  await expect(team).toHaveAttribute("aria-checked", "false");
  expect(saved).toEqual([
    { planId: "pro", enabled: true, activationLimit: null },
    { planId: "pro", enabled: true, activationLimit: 5 },
    { planId: "team", enabled: false, activationLimit: 10 },
  ]);
});

test("a plan's key names its workspace and plan", async ({
  page,
  isMobile,
}) => {
  if (isMobile) await page.setViewportSize({ width: 375, height: 812 });
  await signedIn(page);
  await stubLicenses(page);
  await page.route("**/api/admin/store/licenses/lic_team", (route) =>
    route.fulfill({ json: { ...teamRow, instances: [] } }),
  );
  await page.goto("/admin/store/licenses/lic_team");
  await expect(page.getByText(teamKey)).toBeVisible();
  await expect(page.getByText("While the plan lasts")).toBeVisible();
  await expect(page.getByRole("link", { name: "Acme" })).toHaveAttribute(
    "href",
    "/admin/organisations?selected=org_acme",
  );
  await expect(page.getByRole("link", { name: /^#/ })).toHaveCount(0);
});

const adminOrder: AdminOrder = {
  id: "ord_ada",
  number: 1042,
  status: "paid",
  stage: "fulfilled",
  currency: "GBP",
  items: [
    {
      id: "item_1",
      title: "Focus app",
      variantTitle: "",
      image: null,
      slug: "focus-app",
      kind: "digital",
      unitPrice: 2900,
      quantity: 1,
      total: 2900,
      sku: "",
      productId: "prod_app",
      variantId: "var_app",
      download: true,
    },
  ],
  subtotal: 2900,
  shipping: 0,
  discount: 0,
  tax: 0,
  total: 2900,
  amountRefunded: 0,
  amountDisputed: 0,
  refundable: 2900,
  refundPending: 0,
  pricesIncludeTax: true,
  customer: {
    userId: "user_ada",
    name: "Ada Lovelace",
    email: "ada@example.com",
    phone: null,
    country: "GB",
    orders: 1,
  },
  shippingAddress: null,
  shippingRate: null,
  promotionCodes: [],
  note: "",
  payment: { paymentIntent: "pi_e2e", stripeUrl: null },
  oversold: false,
  fulfilledAt: now,
  trackingNumber: "",
  trackingUrl: "",
  cancelledAt: null,
  paidAt: now,
  refundedAt: null,
  createdAt: now,
  timeline: [],
  actions: {
    fulfil: false,
    cancel: false,
    refund: true,
    resendDownloads: false,
  },
};

test("an order's page lists its keys", async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 375, height: 812 });
  await signedIn(page);
  await page.route("**/api/admin/store/orders/ord_ada", (route) =>
    route.fulfill({ json: adminOrder }),
  );
  await page.route("**/api/admin/store/orders/ord_ada/licenses", (route) =>
    route.fulfill({ json: { licenses: [adaRow] } }),
  );
  await page.goto("/admin/store/orders/ord_ada");
  await expect(
    page.getByRole("heading", { name: "License key" }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: adaKey })).toHaveAttribute(
    "href",
    "/admin/store/licenses/lic_ada",
  );
  await expect(page.getByText("2 of 3 activations")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Copy the key for Focus app" }),
  ).toBeVisible();
});

const overview: StoreOverview = {
  settings: { ...storeSettingsDefaults, currency: "GBP" },
  pages: [
    { kind: "product", slug: "store/product", id: "page_p", published: true },
    { kind: "category", slug: "store/category", id: "page_c", published: true },
  ],
  counts: { products: 1, active: 1, categories: 0 },
  shadowingPages: [],
};
const app: AdminProduct = {
  id: "prod_app",
  title: "Focus app",
  slug: "focus-app",
  description: "",
  status: "active",
  kind: "digital",
  media: [{ src: "/site/desk.webp", alt: "On a desk" }],
  price: 2900,
  compareAtPrice: null,
  seoTitle: "",
  seoDescription: "",
  shareImage: "",
  tags: [],
  options: [],
  variants: [
    {
      id: "var_app",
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
  download: "media_app",
  suggestion: null,
  createdAt: now,
  updatedAt: now,
  publishedAt: now,
};

test("a download's license key setting saves on its own", async ({
  page,
  isMobile,
}) => {
  if (isMobile) await page.setViewportSize({ width: 375, height: 812 });
  await signedIn(page);
  await page.route("**/api/admin/store", (route) =>
    route.fulfill({ json: overview }),
  );
  await page.route("**/api/admin/store/categories", (route) =>
    route.fulfill({ json: { items: [] } }),
  );
  await page.route("**/api/admin/store/products/prod_app", (route) =>
    route.fulfill({ json: app }),
  );
  const saved: unknown[] = [];
  let setting: LicenseSetting = {
    productId: "prod_app",
    enabled: false,
    activationLimit: null,
    days: null,
    issued: 4,
  };
  await page.route("**/api/admin/store/products/prod_app/license", (route) => {
    const request = route.request();
    if (request.method() === "PUT") {
      const body = request.postDataJSON() as Omit<
        LicenseSetting,
        "productId" | "issued"
      >;
      saved.push(body);
      setting = { ...setting, ...body };
    }
    return route.fulfill({ json: setting });
  });
  await page.goto("/admin/store/products/prod_app");
  const issue = page.getByRole("switch", { name: /Issue a license key/ });
  await expect(issue).toHaveAttribute("aria-checked", "false");
  await issue.click();
  await expect(issue).toHaveAttribute("aria-checked", "true");
  expect(saved).toEqual([{ enabled: true, activationLimit: null, days: null }]);
  await page.getByLabel("Activation limit").fill("3");
  await page.getByRole("radio", { name: /A number of days/ }).click();
  await page.getByLabel("Days from the order").fill("30");
  await page.getByRole("button", { name: "Save license keys" }).click();
  await expect(
    page.getByRole("button", { name: "Save license keys" }),
  ).toHaveCount(0);
  expect(saved).toEqual([
    { enabled: true, activationLimit: null, days: null },
    { enabled: true, activationLimit: 3, days: 30 },
  ]);
  // The product's own form wasn't saved, or left dirty.
  await expect(page.getByText("All changes saved.")).toBeVisible();
  await expect(page.getByRole("link", { name: "4 keys issued" })).toBeVisible();
});

const buyerKeys: BuyerLicense[] = [
  {
    key: adaKey,
    product: "Focus app",
    status: "active",
    expiresAt: null,
    activations: { used: 1, limit: 3 },
  },
];
const accountOrder: AccountOrder = {
  id: "ord_ada",
  number: 1042,
  status: "paid",
  stage: "fulfilled",
  currency: "GBP",
  items: [
    {
      title: "Focus app",
      variantTitle: "",
      image: null,
      slug: "focus-app",
      kind: "digital",
      unitPrice: 2900,
      quantity: 1,
      total: 2900,
    },
  ],
  subtotal: 2900,
  shipping: 0,
  discount: 0,
  tax: 0,
  total: 2900,
  pricesIncludeTax: true,
  email: "grace@example.com",
  shippingAddress: null,
  shippingRate: null,
  promotionCodes: [],
  paidAt: now,
  createdAt: now,
  amountRefunded: 0,
  fulfilledAt: now,
  trackingNumber: "",
  trackingUrl: "",
  cancelledAt: null,
  downloads: [],
};

test("Account → Orders shows the buyer's license keys with Copy", async ({
  page,
  context,
  browserName,
  isMobile,
}) => {
  if (isMobile) await page.setViewportSize({ width: 375, height: 812 });
  const clipboard = browserName === "chromium";
  if (clipboard)
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await signedIn(page, "user");
  await page.route("**/api/account/orders/ord_ada", (route) =>
    route.fulfill({ json: accountOrder }),
  );
  await page.route("**/api/account/orders/ord_ada/licenses", (route) =>
    route.fulfill({ json: { licenses: buyerKeys } }),
  );
  await page.goto("/account?tab=orders&order=ord_ada");
  await expect(page.getByText("Order #1042")).toBeVisible();
  await expect(page.getByText("Your license key")).toBeVisible();
  await expect(page.getByText(adaKey)).toBeVisible();
  await expect(page.getByText("1 of 3 activations")).toBeVisible();
  const copy = page.getByRole("button", {
    name: "Copy the key for Focus app",
  });
  await expect(copy).toBeVisible();
  if (clipboard) {
    await copy.click();
    await expect(page.getByRole("button", { name: "Copied" })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
      adaKey,
    );
  }
});
