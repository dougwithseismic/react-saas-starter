import { type Page as BrowserPage, expect, test } from "@playwright/test";
import {
  type AccountOrder,
  type AccountOrderRow,
  type AdminOrder,
  type Cart,
  type CartLine,
  type PublicOrder,
  type PublicProduct,
  type SiteStore,
  storePageSlugs,
} from "@repo/contracts";
import { stored } from "./clip-fixtures";
import { stubShell } from "./shell";

// Payment plans (PRD 126) as a buyer and an admin meet them: the product's
// page offers 3 monthly payments under its price; the cart offers "How to
// pay" and, once the plan is chosen, shows what's due today and that codes
// don't apply; the paid order says what was paid today and what's to come.
// A missed payment shows as paused, with "Pay it now", in Account → Orders,
// and as a Paused badge, an alert and each payment in Admin → Store →
// Orders, whose refund says it cancels the payment still to come. Nothing
// scrolls sideways on a phone. The API is stubbed: the subscription, its
// schedule, each payment, pausing and refunds are tested against a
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

const noSideScroll = (page: BrowserPage) =>
  page.evaluate(
    () => document.documentElement.scrollWidth <= window.innerWidth,
  );

const email = "ada@example.com";
const account = (role: "user" | "admin") => ({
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
    name: role === "admin" ? "Grace" : "Ada Lovelace",
    email: role === "admin" ? "grace@example.com" : email,
    emailVerified: true,
    onboardedAt: "2026-01-01T00:00:00.000Z",
    role,
    createdAt: now,
    updatedAt: now,
  },
});

/** A field guide at £22, or 3 monthly payments of £8. */
const guide: PublicProduct = {
  id: "p_guide",
  slug: "field-guide",
  title: "Field guide",
  kind: "digital",
  description: "",
  status: "active",
  media: [{ src: "/site/lounge.webp", alt: "The guide" }],
  price: 2200,
  compareAtPrice: null,
  options: [],
  variants: [
    {
      id: "v_guide",
      options: [],
      sku: "",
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
  instalments: { payments: 3, price: 800 },
};

const line: CartLine = {
  variantId: "v_guide",
  productId: guide.id,
  slug: guide.slug,
  title: guide.title,
  variantTitle: "",
  image: "/site/lounge.webp",
  kind: "digital",
  unitPrice: 2200,
  quantity: 1,
  total: 2200,
  wasPrice: null,
  available: null,
  issue: null,
};

function cartOf(lines: CartLine[], chosen: boolean): Cart {
  return {
    lines,
    count: lines.length,
    subtotal: lines.reduce((sum, each) => sum + each.total, 0),
    currency: "GBP",
    pricesIncludeTax: true,
    note: "",
    checkout: true,
    checkoutPreview: false,
    shipping: false,
    codes: true,
    discount: null,
    instalments:
      lines.length > 0
        ? { payments: 3, price: 800, total: 2400, chosen }
        : null,
  };
}

/** The guide's order once Stripe took the first payment. */
const paidOrder: PublicOrder = {
  id: "order_plan",
  number: 1078,
  status: "paid",
  currency: "GBP",
  items: [
    {
      title: "Field guide",
      variantTitle: "",
      image: null,
      slug: "field-guide",
      kind: "digital",
      unitPrice: 2400,
      quantity: 1,
      total: 2400,
    },
  ],
  subtotal: 800,
  shipping: 0,
  discount: 0,
  tax: 0,
  total: 800,
  plan: { payments: 3, paid: 1, amount: 800, state: "paying", payUrl: null },
  pricesIncludeTax: true,
  email,
  shippingAddress: null,
  shippingRate: null,
  promotionCodes: [],
  paidAt: now,
  createdAt: now,
};

const payUrl = "https://invoice.stripe.com/i/test_plan_3";
const paused = {
  payments: 3,
  paid: 2,
  amount: 800,
  state: "paused" as const,
  payUrl,
};

async function signedIn(page: BrowserPage, role: "user" | "admin") {
  await stubShell(page);
  await page
    .context()
    .route("**/api/events", (route) => route.fulfill({ status: 204 }));
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ json: account(role) }),
  );
  if (role === "admin")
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

test("a product on a payment plan: its page, the choice in the cart, then the paid order", async ({
  page,
}) => {
  await signedIn(page, "user");
  await page.route("**/api/site/consent", (route) =>
    route.fulfill({ json: { mode: "off", regional: false, required: false } }),
  );
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) => {
      const path = new URL(route.request().url()).searchParams.get("path");
      if (path !== `/products/${guide.slug}`)
        return route.fulfill({ status: 404, json: { error: "Not found" } });
      return route.fulfill({
        json: {
          header: null,
          footer: null,
          experiments: [],
          page: stored(storePageSlugs.product),
          path,
          store: {
            kind: "product",
            currency: "GBP",
            pricesIncludeTax: true,
            checkout: true,
            product: guide,
          } satisfies SiteStore,
        },
      });
    },
  );
  await page.route(`**/api/store/products/${guide.slug}/owned`, (route) =>
    route.fulfill({ json: { owned: [] } }),
  );
  let cart = cartOf([], false);
  const sent: { method: string; path: string; body: unknown }[] = [];
  await page.route(
    (url) => url.pathname.startsWith("/api/store/cart"),
    (route) => {
      const request = route.request();
      if (request.method() === "GET") return route.fulfill({ json: cart });
      const path = new URL(request.url()).pathname;
      const body = request.postDataJSON();
      sent.push({ method: request.method(), path, body });
      if (path === "/api/store/cart/instalments") {
        cart = cartOf([line], body.chosen);
        return route.fulfill({ json: cart });
      }
      cart = cartOf([line], false);
      return route.fulfill({ json: { cart, notice: null } });
    },
  );
  await page.route("**/api/store/orders/session/*", (route) =>
    route.fulfill({ json: paidOrder }),
  );

  await page.goto("/products/field-guide");
  await expect(
    page.getByRole("heading", { level: 1, name: "Field guide" }),
  ).toBeVisible();
  await expect(
    page.getByText("or 3 monthly payments of £8.00 (£24.00 in all)"),
  ).toBeVisible();
  expect(await noSideScroll(page)).toBe(true);

  await page.getByRole("button", { name: "Add to cart" }).click();
  const drawer = page.getByRole("dialog", { name: /Your cart/ });
  const howToPay = drawer.getByRole("group", { name: "How to pay" });
  await expect(
    howToPay.getByRole("radio", { name: "Pay in full £22.00" }),
  ).toBeChecked();
  const monthly = howToPay.getByRole("radio", {
    name: "3 monthly payments of £8.00 £24.00 in all",
  });
  await expect(drawer.getByLabel("Discount code")).toBeVisible();
  await monthly.check();
  expect(sent.at(-1)).toEqual({
    method: "PUT",
    path: "/api/store/cart/instalments",
    body: { chosen: true },
  });
  await expect(monthly).toBeChecked();
  await expect(
    drawer.locator(".ct-row", { hasText: "Due today" }),
  ).toContainText("£8.00");
  await expect(
    drawer.getByText(
      "Then 2 monthly payments of £8.00, £24.00 in all. It goes on your account, where each payment shows.",
    ),
  ).toBeVisible();
  // A code would only come off the first payment, so the field goes.
  await expect(drawer.getByLabel("Discount code")).toHaveCount(0);
  expect(await noSideScroll(page)).toBe(true);

  // Back to paying in full: the code field returns.
  await howToPay.getByRole("radio", { name: "Pay in full £22.00" }).check();
  expect(sent.at(-1)).toMatchObject({ body: { chosen: false } });
  await expect(drawer.getByText("Due today")).toHaveCount(0);
  await expect(drawer.getByLabel("Discount code")).toBeVisible();

  // Paid: the first payment today, the rest monthly from the same card.
  await page.goto("/checkout/complete?session=cs_test_plan");
  await expect(
    page.getByText("Thank you. Order #1078 is confirmed."),
  ).toBeVisible();
  await expect(
    page.locator(".ct-row", { hasText: "Paid today" }),
  ).toContainText("£8.00");
  await expect(
    page.getByText(
      "Then 2 monthly payments of £8.00, taken from the same card. Each one shows in your account, under Orders.",
    ),
  ).toBeVisible();
  expect(await noSideScroll(page)).toBe(true);
});

test("Account → Orders shows a paused plan with Pay it now", async ({
  page,
}) => {
  await signedIn(page, "user");
  const row: AccountOrderRow = {
    id: "order_plan",
    number: 1078,
    status: "paid",
    stage: "unfulfilled",
    currency: "GBP",
    total: 1600,
    amountRefunded: 0,
    items: 1,
    title: "Field guide",
    image: null,
    plan: paused,
    paidAt: now,
    createdAt: now,
  };
  const order: AccountOrder = {
    ...paidOrder,
    stage: "unfulfilled",
    subtotal: 1600,
    total: 1600,
    plan: paused,
    amountRefunded: 0,
    fulfilledAt: null,
    trackingNumber: "",
    trackingUrl: "",
    cancelledAt: null,
    downloads: [],
  };
  await page.route("**/api/account/orders", (route) =>
    route.fulfill({ json: { items: [row] } }),
  );
  await page.route("**/api/account/orders/*", (route) =>
    route.fulfill({ json: order }),
  );
  await page.goto("/account?tab=orders");
  await expect(page.getByText("Field guide")).toBeVisible();
  await expect(page.getByText("Paused: a payment is due")).toBeVisible();
  await page.getByText("Field guide").click();
  await expect(page).toHaveURL(/tab=orders&order=order_plan/);
  await expect(page.getByText("Order #1078")).toBeVisible();
  await expect(
    page.getByText("2 of 3 payments made, £8.00 each"),
  ).toBeVisible();
  await expect(
    page.getByText(
      "A payment didn't go through, so what this order bought is paused until it's paid.",
    ),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Pay it now" })).toHaveAttribute(
    "href",
    payUrl,
  );
  await expect(page.getByText("Paid so far")).toBeVisible();
  expect(await noSideScroll(page)).toBe(true);
});

/** A guide's paused plan in Admin → Store → Orders: 2 of 3 paid, the third failed. */
const planOrder: AdminOrder = {
  id: "order_plan",
  number: 1078,
  status: "paid",
  stage: "unfulfilled",
  currency: "GBP",
  items: [
    {
      id: "item_1",
      title: "Field guide",
      variantTitle: "",
      image: null,
      slug: "field-guide",
      kind: "digital",
      unitPrice: 2400,
      quantity: 1,
      total: 2400,
      sku: "",
      productId: "p_guide",
      variantId: "v_guide",
      download: true,
    },
  ],
  subtotal: 1600,
  shipping: 0,
  discount: 0,
  tax: 0,
  total: 1600,
  amountRefunded: 0,
  amountDisputed: 0,
  refundable: 1600,
  refundPending: 0,
  pricesIncludeTax: true,
  customer: {
    userId: "user_ada",
    name: "Ada Lovelace",
    email,
    phone: null,
    country: "GB",
    orders: 1,
  },
  shippingAddress: null,
  shippingRate: null,
  promotionCodes: [],
  note: "",
  payment: {
    paymentIntent: "pi_plan_2",
    stripeUrl: "https://dashboard.stripe.com/test/payments/pi_plan_2",
  },
  plan: {
    ...paused,
    paidAfterStop: 0,
    instalments: [
      {
        invoiceId: "in_plan_1",
        status: "paid",
        amount: 800,
        paidAt: now,
        failedAt: null,
        stripeUrl: "https://dashboard.stripe.com/test/invoices/in_plan_1",
      },
      {
        invoiceId: "in_plan_2",
        status: "paid",
        amount: 800,
        paidAt: now,
        failedAt: null,
        stripeUrl: "https://dashboard.stripe.com/test/invoices/in_plan_2",
      },
      {
        invoiceId: "in_plan_3",
        status: "failed",
        amount: 800,
        paidAt: null,
        failedAt: now,
        stripeUrl: "https://dashboard.stripe.com/test/invoices/in_plan_3",
      },
    ],
  },
  oversold: false,
  fulfilledAt: null,
  trackingNumber: "",
  trackingUrl: "",
  cancelledAt: null,
  paidAt: now,
  refundedAt: null,
  createdAt: now,
  timeline: [
    {
      id: "ev_1",
      kind: "paid",
      message: "Paid £8.00",
      actor: null,
      createdAt: now,
    },
    {
      id: "ev_2",
      kind: "plan",
      message: "Payment 2 of 3 paid: £8.00",
      actor: null,
      createdAt: now,
    },
    {
      id: "ev_3",
      kind: "plan",
      message:
        "Payment 3 of 3 (£8.00) failed and Stripe has stopped retrying: what it bought is paused until it's paid",
      actor: null,
      createdAt: now,
    },
  ],
  actions: {
    fulfil: false,
    cancel: true,
    refund: true,
    resendDownloads: false,
  },
};

test("Admin → Store → Orders shows a paused plan, each payment, and a refund that cancels what's to come", async ({
  page,
}) => {
  await signedIn(page, "admin");
  const order = planOrder;
  await page.route(
    (url) => url.pathname === "/api/admin/store/orders",
    (route) =>
      route.fulfill({
        json: {
          items: [
            {
              id: order.id,
              number: order.number,
              status: order.status,
              stage: order.stage,
              name: "Ada Lovelace",
              email,
              currency: "GBP",
              total: order.total,
              amountRefunded: 0,
              items: 1,
              oversold: false,
              plan: "paused",
              paidAt: now,
              createdAt: now,
            },
          ],
          total: 1,
          pageSize: 25,
          counts: { all: 1, paid: 1, fulfilled: 0, refunded: 0, cancelled: 0 },
        },
      }),
  );
  await page.route("**/api/admin/store/orders/*", (route) =>
    route.fulfill({ json: order }),
  );

  await page.goto("/admin/store/orders");
  const table = page.getByRole("table");
  await expect(table.getByText("#1078")).toBeVisible();
  await expect(table.getByText("Paused: a payment is due")).toBeVisible();
  await table.getByRole("link", { name: /#1078/ }).click();
  await expect(
    page.getByRole("heading", { name: "Order #1078" }),
  ).toBeVisible();
  await expect(
    page.getByText(
      /Payment 3 of 3 failed and Stripe has stopped retrying, so what the order bought is closed\./,
    ),
  ).toBeVisible();
  await expect(
    page.getByText("2 of 3 payments made, £8.00 each"),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Payment 3 in Stripe" }),
  ).toHaveAttribute(
    "href",
    "https://dashboard.stripe.com/test/invoices/in_plan_3",
  );
  await expect(page.getByText("Paid so far")).toBeVisible();
  await expect(page.getByText("Payment 2 of 3 paid: £8.00")).toBeVisible();

  await page.getByRole("button", { name: "Refund" }).click();
  const refund = page.getByRole("dialog");
  await expect(refund.getByLabel("Amount")).toHaveValue("16.00");
  await refund.getByRole("button", { name: "Review refund" }).click();
  await expect(
    refund.getByText(
      /It also cancels the payment still to come, so no more is taken; it comes off the newest payments first\./,
    ),
  ).toBeVisible();
  expect(await noSideScroll(page)).toBe(true);
});

test("Admin → Store → Orders: a partial refund taking the course back ends the plan; a payment after a stop is flagged", async ({
  page,
}) => {
  await signedIn(page, "admin");
  const [item] = planOrder.items;
  const plan = planOrder.plan;
  if (!item || !plan)
    throw new Error("The plan order fixture has an item and a plan");
  // A course on a plan, paying: 2 of 3 paid, the course granted.
  let order: AdminOrder = {
    ...planOrder,
    items: [
      {
        ...item,
        title: "Field course",
        kind: "course",
        download: false,
        grants: [
          {
            id: "item_1",
            kind: "course",
            title: "Field course",
            variantTitle: "",
            sku: "",
            quantity: 1,
            productId: null,
            variantId: null,
            courseId: "course_field",
            download: false,
            stockTaken: null,
            revokedAt: null,
          },
        ],
      },
    ],
    plan: {
      ...plan,
      state: "paying",
      payUrl: null,
      instalments: plan.instalments.slice(0, 2),
    },
    timeline: planOrder.timeline.slice(0, 2),
  };
  await page.route("**/api/admin/store/orders/*", (route) =>
    route.fulfill({ json: order }),
  );
  await page.goto(`/admin/store/orders/${order.id}`);
  await expect(
    page.getByRole("heading", { name: "Order #1078" }),
  ).toBeVisible();

  // Part of it back, the course kept: the plan carries on.
  await page.getByRole("button", { name: "Refund" }).click();
  const refund = page.getByRole("dialog");
  await refund.getByLabel("Amount").fill("5.00");
  await refund.getByRole("button", { name: "Review refund" }).click();
  await expect(
    refund.getByText(
      /The plan carries on, and the payment still to come is taken as planned\./,
    ),
  ).toBeVisible();
  // The course ticked to take back: the plan ends with it.
  await refund.getByRole("button", { name: "Back" }).click();
  await refund.getByRole("checkbox", { name: /Field course/ }).check();
  await refund.getByRole("button", { name: "Review refund" }).click();
  await expect(
    refund.getByText(
      /It takes back 1 thing the order granted\. It also cancels the payment still to come, so no more is taken; it comes off the newest payments first\./,
    ),
  ).toBeVisible();
  await page.keyboard.press("Escape");

  // Stripe stopped it short, then a payment landed anyway: flagged to refund.
  order = {
    ...order,
    plan: {
      ...order.plan,
      ...plan,
      state: "stopped",
      payUrl: null,
      paidAfterStop: 1,
    },
  };
  await page.reload();
  await expect(
    page.getByText(
      "2 of 3 paid, but Stripe had already stopped the plan, so what the order bought stays closed. Refund the payment taken after the stop.",
    ),
  ).toBeVisible();
  expect(await noSideScroll(page)).toBe(true);
});
