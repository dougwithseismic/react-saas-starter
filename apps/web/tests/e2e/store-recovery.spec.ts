import { type Page as BrowserPage, expect, test } from "@playwright/test";
import {
  type AdminOrder,
  type AdminOrderRow,
  type Cart,
  type CheckoutInfo,
  type CheckoutResume,
  type CheckoutSession,
  type OrderRecovery,
  siteTemplate,
  templateContent,
} from "@repo/contracts";
import { stubShell } from "./shell";

// Winning back abandoned checkouts (PRD 151): Admin → Store → Orders shows
// the last 30 days' abandoned and recovered checkouts above the list (the
// people masked for a read-only account), a recovered order says where it
// came from, and a cart's resume link shows what comes back at today's
// prices before it's taken, says what's left out, and opens checkout; a
// used or expired link says so, as does one for someone who has ordered
// since. The API is stubbed: who's kept, the trigger, the link's single
// use and the code are tested against a database in apps/server.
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

/* Admin → Store → Orders ----------------------------------------------- */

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
}

const row: AdminOrderRow = {
  id: "ord_cat",
  number: 1044,
  status: "paid",
  stage: "unfulfilled",
  name: "Cat Hopper",
  email: "cat@example.com",
  currency: "GBP",
  total: 3000,
  amountRefunded: 0,
  items: 1,
  oversold: false,
  paidAt: now,
  createdAt: now,
};

const recovery = (masked: boolean): OrderRecovery => ({
  days: 30,
  currency: "GBP",
  abandoned: 12,
  askable: 7,
  recovered: 2,
  revenue: [{ currency: "GBP", amount: 8400 }],
  recent: [
    {
      orderId: "ord_abandoned_cat",
      email: masked ? "c••@e••••••.com" : "cat@example.com",
      total: 3300,
      currency: "GBP",
      abandonedAt: now,
      recovered: true,
    },
    {
      orderId: "ord_abandoned_gus",
      email: masked ? "g••@e••••••.com" : "gus@example.com",
      total: 800,
      currency: "GBP",
      abandonedAt: now,
      recovered: false,
    },
  ],
});

const order: AdminOrder = {
  id: "ord_cat",
  number: 1044,
  status: "paid",
  stage: "unfulfilled",
  currency: "GBP",
  items: [
    {
      id: "item_1",
      title: "Linen tee",
      variantTitle: "M / Sand",
      image: null,
      slug: "linen-tee",
      kind: "physical",
      unitPrice: 3000,
      quantity: 1,
      total: 3000,
      sku: "TEE-M",
      productId: "prod_tee",
      variantId: "var_m",
      download: false,
    },
  ],
  subtotal: 3000,
  shipping: 450,
  discount: 450,
  tax: 0,
  total: 3000,
  amountRefunded: 0,
  amountDisputed: 0,
  refundable: 3000,
  refundPending: 0,
  pricesIncludeTax: true,
  customer: {
    userId: null,
    name: "Cat Hopper",
    email: "cat@example.com",
    phone: null,
    country: "GB",
    orders: 1,
  },
  shippingAddress: null,
  shippingRate: "Standard",
  promotionCodes: ["COMEBACK-7Q2LX9KD"],
  note: "",
  payment: {
    paymentIntent: "pi_e2e",
    stripeUrl: "https://dashboard.stripe.com/test/payments/pi_e2e",
  },
  oversold: false,
  fulfilledAt: null,
  trackingNumber: "",
  trackingUrl: "",
  cancelledAt: null,
  paidAt: now,
  refundedAt: null,
  createdAt: now,
  timeline: [],
  actions: { fulfil: true, cancel: true, refund: true, resendDownloads: false },
  recovered: {
    fromOrder: { id: "ord_abandoned_cat", number: 1037 },
    sentAt: now,
    code: "COMEBACK-7Q2LX9KD",
  },
};

async function stubOrders(page: BrowserPage, masked: boolean) {
  await page.route(
    (url) => url.pathname === "/api/admin/store/orders",
    (route) => {
      const url = new URL(route.request().url());
      const first = (url.searchParams.get("page") ?? "1") === "1";
      return route.fulfill({
        json: {
          items: [row],
          total: 1,
          pageSize: 25,
          counts: { all: 1, paid: 1, fulfilled: 0, refunded: 0, cancelled: 0 },
          ...(first ? { recovery: recovery(masked) } : {}),
        },
      });
    },
  );
  await page.route("**/api/admin/store/orders/ord_cat", (route) =>
    route.fulfill({ json: order }),
  );
}

test("Orders shows the abandoned and recovered checkouts, and a recovered order says where it came from", async ({
  page,
}) => {
  await signedIn(page, "admin");
  await stubOrders(page, false);
  await page.goto("/admin/store/orders");
  const strip = page.getByRole("region", { name: "Abandoned checkouts" });
  await expect(
    strip.getByText("Abandoned checkouts, last 30 days"),
  ).toBeVisible();
  const figures = strip.locator("dl");
  await expect(figures).toContainText("Abandoned12");
  await expect(figures).toContainText("May be emailed7");
  await expect(figures).toContainText("Recovered2");
  await expect(figures).toContainText("Recovered revenue£84.00");
  const recent = strip.getByRole("list", {
    name: "Latest abandoned checkouts",
  });
  await expect(recent.getByRole("listitem")).toHaveCount(2);
  await expect(recent.getByRole("listitem").first()).toContainText(
    "cat@example.com",
  );
  await expect(recent.getByRole("listitem").first()).toContainText("Recovered");
  await expect(recent.getByRole("listitem").nth(1)).not.toContainText(
    "Recovered",
  );
  await expect(
    strip.getByRole("link", { name: "Email them with an automation" }),
  ).toHaveAttribute("href", "/admin/automations");
  // A search hides the numbers: they're the whole store's.
  await page.getByRole("searchbox", { name: "Search orders" }).fill("cat");
  await expect(page).toHaveURL(/q=cat/);
  await expect(strip).toHaveCount(0);

  await page.goto("/admin/store/orders/ord_cat");
  await expect(
    page.getByRole("heading", { name: "Order #1044" }),
  ).toBeVisible();
  await expect(
    page.getByText(
      /From abandoned checkout #1037, emailed .+, with COMEBACK-7Q2LX9KD/,
    ),
  ).toBeVisible();
});

test("a viewer reads the abandoned checkouts' people masked", async ({
  page,
}) => {
  await signedIn(page, "viewer");
  await stubOrders(page, true);
  await page.goto("/admin/store/orders");
  const recent = page.getByRole("list", { name: "Latest abandoned checkouts" });
  await expect(recent.getByRole("listitem").first()).toContainText(
    "c••@e••••••.com",
  );
  await expect(recent.getByText("cat@example.com")).toHaveCount(0);
});

/* The resume link -------------------------------------------------------- */

const homePage = siteTemplate.find((entry) => entry.slug === "home");
const headerPage = siteTemplate.find((entry) => entry.slug === "site-header");
const stored = (entry: (typeof siteTemplate)[number] | undefined) =>
  entry && {
    slug: entry.slug,
    title: entry.title,
    description: entry.description,
    content: templateContent(entry),
    publishedAt: now,
  };

const ready = {
  status: "ready",
  currency: "GBP",
  lines: [
    {
      title: "Linen tee",
      variantTitle: "M / Sand",
      image: null,
      quantity: 1,
      price: 3000,
      note: "The price has changed since: it was £25.00.",
    },
    {
      title: "Field poster",
      variantTitle: "",
      image: null,
      quantity: 1,
      price: null,
      note: "No longer sold, so it's left out.",
    },
  ],
  code: { code: "COMEBACK-7Q2LX9KD", percentOff: 15 },
  expiresAt: "2027-01-09T12:00:00.000Z",
} satisfies CheckoutResume;

const cart: Cart = {
  lines: [
    {
      variantId: "var_m",
      productId: "prod_tee",
      slug: "linen-tee",
      title: "Linen tee",
      variantTitle: "M / Sand",
      image: null,
      kind: "physical",
      unitPrice: 3000,
      quantity: 1,
      total: 3000,
      wasPrice: null,
      available: null,
      issue: null,
    },
  ],
  count: 1,
  subtotal: 3000,
  currency: "GBP",
  pricesIncludeTax: true,
  note: "",
  checkout: true,
  checkoutPreview: false,
  shipping: true,
  codes: true,
  discount: { code: "COMEBACK-7Q2LX9KD", amount: 450, issue: null },
};

/**
 * A visitor's site with one resume link, which reads as `view` until it's
 * taken and as `after` once it is; what was posted to it.
 */
async function resumeSite(
  page: BrowserPage,
  view: CheckoutResume,
  taken: { status: number; json: unknown },
  after: CheckoutResume = { status: "used" },
) {
  const posts: string[] = [];
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ contentType: "application/json", body: "null" }),
  );
  await page.route("**/api/site/consent", (route) =>
    route.fulfill({ json: { mode: "off", regional: false, required: false } }),
  );
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) =>
      route.fulfill({
        json: {
          header: stored(headerPage),
          footer: null,
          experiments: [],
          page: stored(homePage),
          path: "/",
        },
      }),
  );
  await page.route("**/api/store/checkout/resume/*", (route) => {
    if (route.request().method() === "POST") {
      posts.push(new URL(route.request().url()).pathname);
      return route.fulfill(taken);
    }
    return route.fulfill({ json: posts.length ? after : view });
  });
  // Checkout, for when the cart comes back whole.
  await page.route("https://js.stripe.com/**", (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: `window.Stripe = Object.assign(function () {
        return {
          createEmbeddedCheckoutPage: async () => ({
            mount(host) { host.textContent = "Stripe's form"; },
            destroy() {},
          }),
        };
      }, { version: "endive" });`,
    }),
  );
  await page.route(
    (url) => url.pathname.startsWith("/api/store/cart"),
    (route) => route.fulfill({ json: cart }),
  );
  await page.route("**/api/store/checkout", (route) => {
    if (route.request().method() === "GET")
      return route.fulfill({
        json: {
          enabled: true,
          publishableKey: "pk_test_e2e",
          countries: null,
          country: null,
          checkoutPreview: false,
          missing: null,
        } satisfies CheckoutInfo,
      });
    return route.fulfill({
      json: {
        clientSecret: "cs_test_e2e_secret",
        publishableKey: "pk_test_e2e",
        orderId: "order_1",
        cart,
        country: "GB",
        rates: [{ name: "Standard", amount: 450 }],
        notices: [],
        reservedUntil: new Date(Date.now() + 31 * 60_000).toISOString(),
      } satisfies CheckoutSession,
    });
  });
  return posts;
}

const noSideScroll = (page: BrowserPage) =>
  page.evaluate(
    () => document.documentElement.scrollWidth <= window.innerWidth,
  );

test("a resume link shows the cart at today's prices, says what's left out, and fills the cart once", async ({
  page,
}) => {
  const posts = await resumeSite(page, ready, {
    status: 200,
    json: { notices: ["Field poster can't be bought now, so it's left out."] },
  });
  await page.goto("/checkout/resume/link_e2e.signature");
  await expect(page.getByText("You left these in your cart.")).toBeVisible();
  const items = page.getByRole("list", { name: "Items" });
  await expect(items.getByRole("listitem")).toHaveCount(2);
  await expect(
    items.getByText("The price has changed since: it was £25.00."),
  ).toBeVisible();
  await expect(
    items.getByText("No longer sold, so it's left out."),
  ).toBeVisible();
  await expect(page.getByText("Subtotal today")).toBeVisible();
  await expect(page.getByText("£30.00").first()).toBeVisible();
  await expect(
    page.getByText(/Your code COMEBACK-7Q2LX9KD takes 15% off/),
  ).toBeVisible();
  // Opening it took nothing.
  expect(posts).toEqual([]);
  expect(await noSideScroll(page)).toBe(true);
  await page.getByRole("button", { name: "Return to your cart" }).click();
  await expect(page.getByText("Your cart is back.")).toBeVisible();
  await expect(
    page.getByText("Field poster can't be bought now, so it's left out."),
  ).toBeVisible();
  expect(posts).toEqual(["/api/store/checkout/resume/link_e2e.signature"]);
  await expect(
    page.getByRole("link", { name: "Go to checkout" }),
  ).toHaveAttribute("href", "/checkout");
});

test("a cart that comes back whole goes straight to checkout", async ({
  page,
}) => {
  await resumeSite(
    page,
    { ...ready, lines: ready.lines.slice(0, 1) },
    {
      status: 200,
      json: { notices: [] },
    },
  );
  await page.goto("/checkout/resume/link_e2e.signature");
  await page.getByRole("button", { name: "Return to your cart" }).click();
  await expect(page).toHaveURL(/\/checkout$/);
});

test("a link taken in another tab meanwhile says it's been used", async ({
  page,
}) => {
  await resumeSite(page, ready, {
    status: 410,
    json: {
      error: { code: "gone", message: "This link has been used." },
    },
  });
  await page.goto("/checkout/resume/link_e2e.signature");
  await page.getByRole("button", { name: "Return to your cart" }).click();
  await expect(page.getByText("This link has been used.")).toBeVisible();
  await expect(page.getByText(/Each link opens a cart once/)).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Back to the shop" }),
  ).toBeVisible();
});

test("an expired link says how long links last", async ({ page }) => {
  await resumeSite(
    page,
    { status: "expired" },
    {
      status: 410,
      json: {},
    },
  );
  await page.goto("/checkout/resume/link_e2e.signature");
  await expect(page.getByText("This link has expired.")).toBeVisible();
  await expect(
    page.getByText("Links last 30 days.", { exact: false }),
  ).toBeVisible();
});

test("a link for someone who has ordered since says it has closed", async ({
  page,
}) => {
  await resumeSite(
    page,
    { status: "bought" },
    {
      status: 410,
      json: {},
    },
  );
  await page.goto("/checkout/resume/link_e2e.signature");
  await expect(page.getByText("You've ordered since.")).toBeVisible();
  await expect(
    page.getByText("Your order's confirmation email has the details.", {
      exact: false,
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Back to the shop" }),
  ).toBeVisible();
});
