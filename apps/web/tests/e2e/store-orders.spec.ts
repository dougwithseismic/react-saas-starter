import { type Page as BrowserPage, expect, test } from "@playwright/test";
import type {
  AccountOrder,
  AccountOrderRow,
  AdminOrder,
  AdminOrderInvoice,
  AdminOrderRow,
  StoreFunnel,
  StoreInvoice,
} from "@repo/contracts";
import { stubShell } from "./shell";

// The store's orders (PRD 93, part C): Admin → Store → Orders with its
// search and filters, an order's page, marking it fulfilled with tracking, a
// refund that states its amount before anything is sent (then shows as
// pending until Stripe confirms), a guest's download links sent again, a
// viewer reading without the actions, the buyer's own orders in Account →
// Orders and the store funnel in Admin → Analytics. The API is stubbed; who may call it,
// the refund through Stripe's adapter, the emails, the download links and
// the audit log are tested against a database in apps/server. An order's
// invoice (PRD 147, part C3) opens from its page, where an admin corrects
// the buyer's business details, and prints from its own link;
// store-invoices.test.ts tests its number, token and masking.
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

const row = (changes: Partial<AdminOrderRow>): AdminOrderRow => ({
  id: "ord_x",
  number: 1000,
  status: "paid",
  stage: "unfulfilled",
  name: "Buyer",
  email: "buyer@example.com",
  currency: "GBP",
  total: 2500,
  amountRefunded: 0,
  items: 1,
  oversold: false,
  paidAt: now,
  createdAt: now,
  ...changes,
});
const rows = [
  row({
    id: "ord_ada",
    number: 1042,
    name: "Ada Lovelace",
    email: "ada@example.com",
    total: 5450,
    items: 3,
  }),
  row({
    id: "ord_alan",
    number: 1041,
    name: "Alan Turing",
    email: "alan@example.com",
    stage: "fulfilled",
  }),
  row({
    id: "ord_mary",
    number: 1040,
    name: "Mary Somerville",
    email: "mary@example.com",
    status: "refunded",
    stage: "cancelled",
    amountRefunded: 2500,
  }),
];

const order = (changes: Partial<AdminOrder> = {}): AdminOrder => ({
  id: "ord_ada",
  number: 1042,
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
      unitPrice: 2500,
      quantity: 2,
      total: 5000,
      sku: "TEE-M",
      productId: "prod_tee",
      variantId: "var_m",
      download: false,
    },
  ],
  subtotal: 5000,
  shipping: 450,
  discount: 0,
  tax: 0,
  total: 5450,
  amountRefunded: 0,
  amountDisputed: 0,
  refundable: 5450,
  refundPending: 0,
  pricesIncludeTax: true,
  customer: {
    userId: "user_ada",
    name: "Ada Lovelace",
    email: "ada@example.com",
    phone: null,
    country: "GB",
    orders: 2,
  },
  shippingAddress: {
    name: "Ada Lovelace",
    line1: "12 St James's Square",
    line2: "",
    city: "London",
    state: "",
    postalCode: "SW1Y 4JH",
    country: "GB",
  },
  shippingRate: "Standard",
  promotionCodes: [],
  note: "Please gift wrap",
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
  timeline: [
    {
      id: "ev_1",
      kind: "placed",
      message: "Order placed",
      actor: null,
      createdAt: now,
    },
    {
      id: "ev_2",
      kind: "paid",
      message: "Paid £54.50",
      actor: null,
      createdAt: now,
    },
  ],
  actions: { fulfil: true, cancel: true, refund: true, resendDownloads: false },
  ...changes,
});

type Sent = { path: string; body: unknown };

/** The orders API as the stub keeps it. */
async function stubOrders(page: BrowserPage, first = order()) {
  const sent: Sent[] = [];
  let current = first;
  await page.route(
    (url) => url.pathname === "/api/admin/store/orders",
    (route) => {
      const url = new URL(route.request().url());
      const q = url.searchParams.get("q")?.toLowerCase() ?? "";
      const status = url.searchParams.get("status");
      const items = rows.filter(
        (each) =>
          (!q ||
            `#${each.number} ${each.name} ${each.email}`
              .toLowerCase()
              .includes(q)) &&
          (!status ||
            (status === "paid" && each.stage === "unfulfilled") ||
            (status === "fulfilled" && each.stage === "fulfilled") ||
            (status === "refunded" && each.status === "refunded") ||
            (status === "cancelled" && each.stage === "cancelled")),
      );
      return route.fulfill({
        json: {
          items,
          total: items.length,
          pageSize: 25,
          counts: { all: 3, paid: 1, fulfilled: 1, refunded: 1, cancelled: 1 },
        },
      });
    },
  );
  await page.route("**/api/admin/store/orders/*", (route) =>
    route.fulfill({ json: current }),
  );
  await page.route("**/api/admin/store/orders/*/*", (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.split("/").at(-1) ?? "";
    const body = request.postDataJSON();
    sent.push({ path, body });
    if (path === "fulfil") {
      current = order({
        ...current,
        stage: "fulfilled",
        fulfilledAt: now,
        trackingNumber: body.trackingNumber,
        trackingUrl: body.trackingUrl,
        actions: {
          fulfil: false,
          cancel: false,
          refund: true,
          resendDownloads: false,
        },
        timeline: [
          ...current.timeline,
          {
            id: "ev_f",
            kind: "fulfilled",
            message: `Marked fulfilled, tracking ${body.trackingNumber}`,
            actor: { id: "user_e2e", name: "Grace" },
            createdAt: now,
          },
        ],
      });
      return route.fulfill({
        json: { order: current, message: "Marked fulfilled. Ada was emailed." },
      });
    }
    if (path === "refund") {
      // Asked, not confirmed: Stripe's webhook marks it refunded later.
      current = order({
        ...current,
        refundPending: body.amount,
        refundable: current.refundable - body.amount,
        timeline: [
          ...current.timeline,
          {
            id: "ev_r",
            kind: "refund_requested",
            message: "Asked Stripe to refund £10.00",
            actor: { id: "user_e2e", name: "Grace" },
            createdAt: now,
          },
        ],
      });
      return route.fulfill({
        json: {
          order: current,
          message:
            "Stripe is refunding £10.00. The order shows it once Stripe confirms.",
        },
      });
    }
    if (path === "downloads") {
      current = order({
        ...current,
        timeline: [
          ...current.timeline,
          {
            id: "ev_d",
            kind: "email",
            message: `Emailed fresh download links to ${current.customer.email}`,
            actor: null,
            createdAt: now,
          },
        ],
      });
      return route.fulfill({
        json: {
          order: current,
          message: `We emailed fresh download links to ${current.customer.email}. They work for 7 days.`,
        },
      });
    }
    return route.fulfill({ status: 404, json: {} });
  });
  // The order's license keys (PRD 150): none here; licenses.spec.ts has them.
  await page.route("**/api/admin/store/orders/*/licenses", (route) =>
    route.fulfill({ json: { licenses: [] } }),
  );
  return sent;
}

test("an admin finds orders by search and filter, and opens one", async ({
  page,
  isMobile,
}) => {
  if (isMobile) await page.setViewportSize({ width: 375, height: 812 });
  await signedIn(page);
  await stubOrders(page);
  await page.goto("/admin/store/orders");
  const table = page.getByRole("table");
  await expect(table.getByText("#1042")).toBeVisible();
  await expect(table.getByRole("row")).toHaveCount(4);
  await page.getByRole("radio", { name: /To fulfil/ }).click();
  await expect(page).toHaveURL(/status=paid/);
  await expect(table.getByRole("row")).toHaveCount(2);
  await page.getByRole("radio", { name: /All/ }).click();
  await page.getByRole("searchbox", { name: "Search orders" }).fill("alan");
  await expect(page).toHaveURL(/q=alan/);
  await expect(table.getByText("#1041")).toBeVisible();
  await expect(table.getByText("#1042")).toHaveCount(0);
  await page.getByRole("searchbox", { name: "Search orders" }).fill("");
  await table.getByRole("link", { name: /#1042/ }).click();
  await expect(page).toHaveURL(/\/admin\/store\/orders\/ord_ada$/);
  await expect(
    page.getByRole("heading", { name: "Order #1042" }),
  ).toBeVisible();
  await expect(page.getByText("M / Sand")).toBeVisible();
  await expect(page.getByText("Please gift wrap")).toBeVisible();
  await expect(page.getByText("12 St James's Square")).toBeVisible();
  await expect(page.getByText("2 paid orders · has an account")).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Open in Stripe" }),
  ).toHaveAttribute(
    "href",
    "https://dashboard.stripe.com/test/payments/pi_e2e",
  );
  await expect(page.getByText("Paid £54.50")).toBeVisible();
});

test("marking an order fulfilled sends its tracking; a refund states its amount before it's sent", async ({
  page,
  isMobile,
}) => {
  if (isMobile) await page.setViewportSize({ width: 375, height: 812 });
  await signedIn(page);
  const sent = await stubOrders(page);
  await page.goto("/admin/store/orders/ord_ada");
  await page.getByRole("button", { name: "Mark fulfilled" }).click();
  const fulfil = page.getByRole("dialog");
  await expect(fulfil.getByText("Mark order #1042 fulfilled")).toBeVisible();
  await fulfil.getByLabel("Tracking number").fill("RM123456789GB");
  await fulfil.getByLabel("Tracking link").fill("not a link");
  await fulfil.getByRole("button", { name: "Mark fulfilled" }).click();
  await expect(fulfil.getByText("Use a web address (https://…)")).toBeVisible();
  expect(sent).toEqual([]);
  await fulfil
    .getByLabel("Tracking link")
    .fill("https://track.example.com/RM123456789GB");
  await fulfil.getByRole("button", { name: "Mark fulfilled" }).click();
  await expect(
    page.getByText("Marked fulfilled. Ada was emailed."),
  ).toBeVisible();
  await expect(fulfil).toBeHidden();
  expect(sent[0]).toEqual({
    path: "fulfil",
    body: {
      trackingNumber: "RM123456789GB",
      trackingUrl: "https://track.example.com/RM123456789GB",
      notify: true,
    },
  });
  await expect(
    page.getByRole("link", { name: "Track the parcel" }),
  ).toHaveAttribute("href", "https://track.example.com/RM123456789GB");
  await expect(
    page.getByRole("button", { name: "Mark fulfilled" }),
  ).toHaveCount(0);

  await page.getByRole("button", { name: "Refund" }).click();
  const refund = page.getByRole("dialog");
  await expect(refund.getByText("Refund order #1042")).toBeVisible();
  await expect(refund.getByLabel("Amount")).toHaveValue("54.50");
  await refund.getByLabel("Amount").fill("60");
  await refund.getByRole("button", { name: "Review refund" }).click();
  await expect(refund.getByText("You can refund at most £54.50")).toBeVisible();
  await refund.getByLabel("Amount").fill("10");
  await refund.getByRole("button", { name: "Review refund" }).click();
  await expect(
    refund.getByText("Refund £10.00 to Ada Lovelace?"),
  ).toBeVisible();
  await expect(refund.getByText(/leaving £44.50 on the order/)).toBeVisible();
  expect(sent).toHaveLength(1);
  await refund.getByRole("button", { name: "Refund £10.00" }).click();
  await expect(
    page.getByText(
      "Stripe is refunding £10.00. The order shows it once Stripe confirms.",
    ),
  ).toBeVisible();
  expect(sent[1]).toEqual({
    path: "refund",
    body: {
      amount: 1000,
      reason: "requested_by_customer",
      note: "",
      // The refund's own id: the same refund if it's sent again.
      key: expect.stringMatching(/^[\w-]{8,64}$/),
    },
  });
  await expect(page.getByText("Asked Stripe to refund £10.00")).toBeVisible();
  // Until Stripe confirms, the £10 is pending and can't be refunded again.
  await expect(
    page.getByText(
      /Stripe is refunding £10.00\. The order shows it as refunded/,
    ),
  ).toBeVisible();
  await expect(page.getByText("Refund pending").first()).toBeVisible();
  await page.getByRole("button", { name: "Refund" }).click();
  const again = page.getByRole("dialog");
  await expect(again.getByLabel("Amount")).toHaveValue("44.50");
  await expect(
    again.getByText(/£10.00 is already on its way back/),
  ).toBeVisible();
});

test("an admin sends a guest's download links again; a viewer can't", async ({
  page,
  isMobile,
}) => {
  if (isMobile) await page.setViewportSize({ width: 375, height: 812 });
  const guest = order({
    stage: "fulfilled",
    items: [
      {
        id: "item_guide",
        title: "Field guide",
        variantTitle: "",
        image: null,
        slug: "field-guide",
        kind: "digital",
        unitPrice: 900,
        quantity: 1,
        total: 900,
        sku: "",
        productId: "prod_guide",
        variantId: "var_guide",
        download: true,
      },
    ],
    subtotal: 900,
    shipping: 0,
    total: 900,
    refundable: 900,
    customer: {
      userId: null,
      name: "Grace Hopper",
      email: "grace.h@example.com",
      phone: null,
      country: "GB",
      orders: 1,
    },
    shippingAddress: null,
    fulfilledAt: now,
    actions: {
      fulfil: false,
      cancel: false,
      refund: true,
      resendDownloads: true,
    },
  });
  await signedIn(page, "viewer");
  await stubOrders(page, guest);
  await page.goto("/admin/store/orders/ord_ada");
  await expect(page.getByText("Field guide")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Send download links" }),
  ).toHaveCount(0);

  await page.unrouteAll({ behavior: "ignoreErrors" });
  await signedIn(page);
  const sent = await stubOrders(page, guest);
  await page.goto("/admin/store/orders/ord_ada");
  await expect(
    page.getByText(/a guest has no account to get fresh ones from/),
  ).toBeVisible();
  await page.getByRole("button", { name: "Send download links" }).click();
  await expect(
    page.getByText(
      "We emailed fresh download links to grace.h@example.com. They work for 7 days.",
    ),
  ).toBeVisible();
  expect(sent).toEqual([{ path: "downloads", body: {} }]);
  await expect(
    page.getByText("Emailed fresh download links to grace.h@example.com", {
      exact: true,
    }),
  ).toBeVisible();
});

test("a viewer reads an order without its actions", async ({
  page,
  isMobile,
}) => {
  if (isMobile) await page.setViewportSize({ width: 375, height: 812 });
  await signedIn(page, "viewer");
  await stubOrders(page);
  await page.goto("/admin/store/orders/ord_ada");
  await expect(
    page.getByRole("heading", { name: "Order #1042" }),
  ).toBeVisible();
  await expect(page.getByText("Linen tee")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Mark fulfilled" }),
  ).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Refund" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Cancel order" })).toHaveCount(
    0,
  );
  await expect(page.getByLabel("Add a note")).toHaveCount(0);
});

const invoiceLink = "http://localhost/invoices/ord_ada.signature";

const invoice = (changes: Partial<StoreInvoice> = {}): StoreInvoice => ({
  number: "INV-0007",
  title: "VAT invoice",
  issuedAt: "2026-12-10T09:00:00.000Z",
  suppliedAt: "2026-12-08T15:30:00.000Z",
  amendedAt: null,
  orderNumber: 1042,
  currency: "GBP",
  seller: {
    name: "Operator Stack Ltd",
    address: "1 High Street\nLondon\nEC1A 1AA",
    taxNumber: "GB123456789",
  },
  buyer: {
    name: "Ada Lovelace",
    email: "ada@example.com",
    company: "",
    taxId: "",
    address: "12 St James's Square\nLondon SW1Y 4JH\nGB",
  },
  lines: [
    {
      title: "Linen tee (M / Sand)",
      quantity: 2,
      unitPrice: 2500,
      amount: 5000,
    },
    { title: "Shipping: Standard", quantity: 1, unitPrice: 450, amount: 450 },
  ],
  subtotal: 5000,
  discount: 500,
  discountCodes: ["SPRING"],
  shipping: 450,
  tax: 825,
  total: 4950,
  pricesIncludeTax: true,
  paidWith: "online",
  refunded: 0,
  refundedAt: null,
  note: "Company number 01234567.",
  ...changes,
});

test("an order's invoice opens from its page, and an admin corrects the buyer's business details", async ({
  page,
  isMobile,
}) => {
  if (isMobile) await page.setViewportSize({ width: 375, height: 812 });
  await signedIn(page);
  await stubOrders(page, order({ invoiceUrl: invoiceLink }));
  const saves: unknown[] = [];
  let current: AdminOrderInvoice = { url: invoiceLink, invoice: invoice() };
  // Registered after stubOrders, so it answers first.
  await page.route("**/api/admin/store/orders/*/invoice", (route) => {
    if (route.request().method() === "PUT") {
      const body = route.request().postDataJSON();
      saves.push(body);
      current = {
        url: invoiceLink,
        invoice: invoice({
          buyer: { ...invoice().buyer, ...body },
          amendedAt: now,
        }),
      };
    }
    return route.fulfill({ json: current });
  });
  await page.goto("/admin/store/orders/ord_ada");
  const card = page.locator("section", {
    has: page.getByRole("heading", { name: "Invoice", exact: true }),
  });
  await expect(
    card.getByRole("link", { name: "Open invoice" }),
  ).toHaveAttribute("href", invoiceLink);
  await card.getByRole("button", { name: "Correct buyer details" }).click();
  const dialog = page.getByRole("dialog");
  // Opening it reads the invoice, issued now if nobody had opened it.
  await expect(
    dialog.getByRole("heading", { name: "Correct invoice INV-0007" }),
  ).toBeVisible();
  await expect(dialog.getByLabel("Address")).toHaveValue(
    "12 St James's Square\nLondon SW1Y 4JH\nGB",
  );
  await dialog.getByLabel("Company").fill("Analytical Engines Ltd");
  await dialog.getByLabel("VAT number").fill("GB987654321");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Invoice INV-0007 corrected")).toBeVisible();
  await expect(dialog).toHaveCount(0);
  expect(saves).toEqual([
    {
      company: "Analytical Engines Ltd",
      taxId: "GB987654321",
      address: "12 St James's Square\nLondon SW1Y 4JH\nGB",
    },
  ]);
  // Opened again, it shows what was saved.
  await card.getByRole("button", { name: "Correct buyer details" }).click();
  await expect(page.getByRole("dialog").getByLabel("Company")).toHaveValue(
    "Analytical Engines Ltd",
  );
});

test("the demo viewer's order has no invoice to open or correct", async ({
  page,
}) => {
  await signedIn(page, "viewer");
  // The server sends a viewer no link, so nothing issues a number.
  await stubOrders(page, order({ invoiceUrl: null }));
  await page.goto("/admin/store/orders/ord_ada");
  await expect(page.getByText("Linen tee")).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Invoice", exact: true }),
  ).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Open invoice" })).toHaveCount(0);
});

test("an invoice's link opens it to print, with the buyer's company, VAT and what's been refunded", async ({
  page,
  isMobile,
}) => {
  if (isMobile) await page.setViewportSize({ width: 375, height: 812 });
  await stubShell(page);
  await page.route("**/api/store/invoices/*", (route) => {
    const token = decodeURIComponent(
      new URL(route.request().url()).pathname.split("/").at(-1) ?? "",
    );
    if (token !== "ord_ada.signature")
      return route.fulfill({ status: 404, json: { message: "Not found" } });
    return route.fulfill({
      json: invoice({
        buyer: {
          ...invoice().buyer,
          company: "Analytical Engines Ltd",
          taxId: "GB987654321",
        },
        amendedAt: "2026-12-10T10:00:00.000Z",
        refunded: 1000,
        refundedAt: "2026-12-09T12:00:00.000Z",
      }),
    });
  });
  await page.addInitScript(() => {
    (window as unknown as { printed: number }).printed = 0;
    window.print = () => {
      (window as unknown as { printed: number }).printed += 1;
    };
  });
  await page.goto("/invoices/ord_ada.signature");
  const sheet = page.getByRole("article", { name: "VAT invoice" });
  await expect(sheet.getByText("INV-0007")).toBeVisible();
  await expect(sheet.getByText("Operator Stack Ltd")).toBeVisible();
  await expect(sheet.getByText("VAT number: GB123456789")).toBeVisible();
  await expect(sheet.getByText("Analytical Engines Ltd")).toBeVisible();
  await expect(sheet.getByText("VAT number: GB987654321")).toBeVisible();
  await expect(
    sheet.getByRole("row", {
      name: /Linen tee \(M \/ Sand\) 2 £25\.00 £50\.00/,
    }),
  ).toBeVisible();
  await expect(sheet.getByText("Discount (SPRING)")).toBeVisible();
  await expect(sheet.getByText("Includes VAT")).toBeVisible();
  await expect(sheet.getByText("£8.25")).toBeVisible();
  await expect(sheet.getByText(/£10\.00 refunded on/)).toBeVisible();
  await expect(sheet.getByText("Company number 01234567.")).toBeVisible();
  await expect(
    sheet.getByText(/The buyer's details were corrected on/),
  ).toBeVisible();
  await expect(page).toHaveTitle(/Invoice/);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
    "content",
    /noindex/,
  );
  await page.getByRole("button", { name: "Print or save as PDF" }).click();
  await expect
    .poll(() =>
      page.evaluate(() => (window as unknown as { printed: number }).printed),
    )
    .toBe(1);

  // A link that's been cut short says so.
  await page.goto("/invoices/ord_ada.wrong");
  await expect(page.getByText("This invoice can't be opened")).toBeVisible();
  await expect(
    page.getByText(/Copy the whole link from your email/),
  ).toBeVisible();
});

const accountRow = (changes: Partial<AccountOrderRow>): AccountOrderRow => ({
  id: "ord_x",
  number: 1000,
  status: "paid",
  stage: "fulfilled",
  currency: "GBP",
  total: 2500,
  amountRefunded: 0,
  items: 1,
  title: "Product",
  image: null,
  paidAt: now,
  createdAt: now,
  ...changes,
});

const accountOrder: AccountOrder = {
  invoiceUrl: "http://localhost/invoices/ord_tee.signature",
  id: "ord_tee",
  number: 1042,
  status: "paid",
  stage: "fulfilled",
  currency: "GBP",
  items: [
    {
      title: "Linen tee",
      variantTitle: "M / Sand",
      image: null,
      slug: "linen-tee",
      kind: "physical",
      unitPrice: 2500,
      quantity: 2,
      total: 5000,
    },
    {
      title: "Field guide",
      variantTitle: "",
      image: null,
      slug: "field-guide",
      kind: "digital",
      unitPrice: 900,
      quantity: 1,
      total: 900,
    },
  ],
  subtotal: 5900,
  shipping: 450,
  discount: 0,
  tax: 0,
  total: 6350,
  pricesIncludeTax: true,
  email: "grace@example.com",
  shippingAddress: {
    name: "Grace",
    line1: "1 High Street",
    line2: "",
    city: "Leeds",
    state: "",
    postalCode: "LS1 1AA",
    country: "GB",
  },
  shippingRate: "Standard",
  promotionCodes: [],
  paidAt: now,
  createdAt: now,
  amountRefunded: 0,
  fulfilledAt: now,
  trackingNumber: "RM123456789GB",
  trackingUrl: "https://track.example.com/RM123456789GB",
  cancelledAt: null,
  downloads: [
    {
      title: "Field guide",
      url: "/api/store/downloads/token_e2e",
      expiresAt: now,
    },
  ],
};

test("Account → Orders lists the buyer's orders and opens one with tracking and downloads", async ({
  page,
  isMobile,
}) => {
  if (isMobile) await page.setViewportSize({ width: 375, height: 812 });
  await signedIn(page, "user");
  await page.route("**/api/account/orders", (route) =>
    route.fulfill({
      json: {
        items: [
          accountRow({
            id: "ord_tee",
            number: 1042,
            title: "Linen tee",
            items: 3,
            total: 6350,
          }),
          accountRow({
            id: "ord_mug",
            number: 1030,
            title: "Mug",
            status: "refunded",
            stage: "cancelled",
            amountRefunded: 2500,
          }),
        ],
      },
    }),
  );
  await page.route("**/api/account/orders/*", (route) =>
    route.fulfill({ json: accountOrder }),
  );
  await page.goto("/account?tab=orders");
  await expect(page.getByRole("tab", { name: "Orders" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(page.getByText("Linen tee and 2 more")).toBeVisible();
  await expect(page.getByText("Refunded")).toBeVisible();
  await page.getByText("Linen tee and 2 more").click();
  await expect(page).toHaveURL(/tab=orders&order=ord_tee/);
  await expect(page.getByText("Order #1042")).toBeVisible();
  await expect(page.getByText("Tracking number RM123456789GB")).toBeVisible();
  await expect(page.getByRole("link", { name: "Track it" })).toHaveAttribute(
    "href",
    "https://track.example.com/RM123456789GB",
  );
  await expect(page.getByRole("link", { name: "Download" })).toHaveAttribute(
    "href",
    "/api/store/downloads/token_e2e",
  );
  // Its invoice (PRD 147, part C3), to view and print.
  await expect(page.getByRole("link", { name: "Invoice" })).toHaveAttribute(
    "href",
    "http://localhost/invoices/ord_tee.signature",
  );
  await expect(page.getByText("1 High Street")).toBeVisible();
  await page.getByRole("link", { name: "All orders" }).click();
  await expect(page).not.toHaveURL(/order=/);
  await expect(page.getByText("Linen tee and 2 more")).toBeVisible();
});

test("Admin → Analytics → Store shows the funnel, takings and products", async ({
  page,
  isMobile,
}) => {
  if (isMobile) await page.setViewportSize({ width: 375, height: 812 });
  await signedIn(page);
  const funnel: StoreFunnel = {
    days: 30,
    steps: { viewed: 200, added: 50, started: 20, purchased: 10 },
    orders: 12,
    revenue: [{ currency: "GBP", amount: 60000 }],
    bundles: {
      orders: 3,
      attachRate: 0.4,
      revenue: [{ currency: "GBP", amount: 11700 }],
    },
    products: [
      { id: "prod_tee", title: "Linen tee", views: 150, added: 30, sold: 8 },
    ],
  };
  const asked: string[] = [];
  await page.route("**/api/admin/analytics/store*", (route) => {
    asked.push(new URL(route.request().url()).search);
    return route.fulfill({ json: funnel });
  });
  await page.goto("/admin/analytics?view=store");
  const steps = page.getByRole("list", {
    name: "From a product page to paying",
  });
  await expect(steps.getByText("Viewed a product")).toBeVisible();
  await expect(steps.getByText("200")).toBeVisible();
  await expect(steps.getByText("25%")).toBeVisible();
  await expect(page.getByText("£600.00")).toBeVisible();
  await expect(page.getByText("£50.00")).toBeVisible();
  await expect(page.getByText("5.0%")).toBeVisible();
  // Bundles (part D1): the orders with one, their share and their sales.
  const bundles = page.getByRole("region", { name: "Bundles" });
  await expect(bundles.getByText("40.0%")).toBeVisible();
  await expect(bundles.getByText("£117.00")).toBeVisible();
  await expect(page.getByRole("cell", { name: "Linen tee" })).toBeVisible();
  await page.getByRole("radio", { name: "7 days" }).click();
  await expect(page).toHaveURL(/days=7/);
  await expect.poll(() => asked.at(-1)).toBe("?days=7");
  await expect(page).toHaveURL(/view=store/);
});
