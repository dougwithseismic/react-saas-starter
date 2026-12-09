import { type Page as BrowserPage, expect, test } from "@playwright/test";
import {
  type Cart,
  type CartBump,
  type CartLine,
  type CheckoutInfo,
  type CheckoutSession,
  checkoutPreviewLabel,
  type PublicOrder,
  type PublicProduct,
  type SiteStore,
  siteTemplate,
  storePageSlugs,
  templateContent,
} from "@repo/contracts";

// The store's cart and checkout as a buyer uses them (PRD 93, part B): Add
// to cart opens the drawer on the item and the header counts it, quantities
// change there (never past what's left), a sold-out combination can't be
// added, a sold-out item holds back checkout until the cart is updated,
// checkout asks where to ship and opens Stripe's form beside the order (and
// says so when payment can't start, or the page can't load), and the order
// page waits for the webhook before thanking the buyer. Nothing scrolls
// sideways on a 375px phone. Without Stripe's keys (PRD 104, part B) the
// basket works the same and checkout opens as a labelled preview that
// starts nothing, or, with the preview switched off, nothing is for sale.
// An order bump (PRD 126, part A1) is one tick box under the order: ticking
// it puts it in the order and opens a fresh form for the new total.
// The API and Stripe.js are stubbed: what the server does with a cart, an
// order and Stripe's webhook is tested against a database in apps/server.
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
  description: "Soft linen, cut loose.",
  kind: "physical",
  status: "active",
  media: [{ src: "/site/desk.webp", alt: "The tee on a desk" }],
  price: 2500,
  compareAtPrice: null,
  options: [{ name: "Size", values: ["S", "M"] }],
  variants: [
    variant("v_s", ["S"], { left: 3 }),
    variant("v_m", ["M"], { inStock: false, left: 0 }),
  ],
  tags: [],
  seoTitle: "",
  seoDescription: "",
  shareImage: "",
  sellWhenOut: false,
  categories: [],
  updatedAt: now,
};

/** A line as the server answers it: its total is always price × quantity. */
const line = (changes: Partial<CartLine> = {}): CartLine => {
  const each: CartLine = {
    variantId: "v_s",
    productId: "p_tee",
    slug: "linen-tee",
    title: "Linen tee",
    variantTitle: "S",
    image: "/site/desk.webp",
    kind: "physical",
    unitPrice: 2500,
    quantity: 1,
    total: 0,
    wasPrice: null,
    available: 3,
    issue: null,
    ...changes,
  };
  return { ...each, total: each.unitPrice * each.quantity };
};

/** A cart as the server answers it, from its lines. */
function cartOf(lines: CartLine[], changes: Partial<Cart> = {}): Cart {
  const buyable = lines.filter(
    (each) => each.issue !== "sold_out" && each.issue !== "unavailable",
  );
  return {
    lines,
    count: lines.reduce((sum, each) => sum + each.quantity, 0),
    subtotal: buyable.reduce((sum, each) => sum + each.total, 0),
    currency: "GBP",
    pricesIncludeTax: true,
    note: "",
    checkout: true,
    checkoutPreview: false,
    shipping: lines.some((each) => each.kind === "physical"),
    codes: true,
    discount: null,
    ...changes,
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

/**
 * The visitor's stubbed site, cart and checkout. The cart is kept here and
 * changed as the server would, never past what's left (3 of size S).
 */
async function shop(
  page: BrowserPage,
  {
    lines = [] as CartLine[],
    info = {
      enabled: true,
      publishableKey: "pk_test_e2e",
      countries: null,
      country: null,
      checkoutPreview: false,
      missing: null,
    } as CheckoutInfo,
    // The order bump the cart offers, if any (PRD 126, part A1).
    bump = null as CartBump | null,
  } = {},
) {
  // Without Stripe's keys the server says whether the cart opens the preview.
  const mode = {
    checkout: info.enabled,
    checkoutPreview: !info.enabled && info.checkoutPreview,
  };
  // The code applied, if any: TEN takes 10% off, as the server works it out.
  let code: string | null = null;
  const remake = (next: CartLine[]): Cart => {
    const made: Cart = {
      ...cartOf(next, mode),
      bump: bump && {
        ...bump,
        added: next.some((each) => each.variantId === bump.variantId),
      },
    };
    return code
      ? {
          ...made,
          discount: {
            code,
            amount: Math.round(made.subtotal / 10),
            issue: null,
          },
        }
      : made;
  };
  let cart = remake(lines);
  const sent: { method: string; path: string; body: unknown }[] = [];
  let stripeLoads = 0;
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ contentType: "application/json", body: "null" }),
  );
  await page.route("**/api/site/consent", (route) =>
    route.fulfill({ json: { mode: "off", regional: false, required: false } }),
  );
  // Stripe.js, standing in for Stripe's embedded form.
  await page.route("https://js.stripe.com/**", (route) => {
    stripeLoads += 1;
    return route.fulfill({
      contentType: "text/javascript",
      body: `window.Stripe = Object.assign(function () {
        return {
          createEmbeddedCheckoutPage: async ({ clientSecret }) => ({
            mount(host) {
              const form = document.createElement("div");
              form.setAttribute("data-testid", "stripe-form");
              form.textContent = "Stripe's form for " + clientSecret;
              host.appendChild(form);
            },
            destroy() {},
          }),
        };
      }, { version: "endive" });`,
    });
  });
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) => {
      const path = new URL(route.request().url()).searchParams.get("path");
      const base = { header, footer: null, experiments: [] };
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
              checkout: info.enabled,
              checkoutPreview: mode.checkoutPreview,
              product: tee,
            } satisfies SiteStore,
          },
        });
      // The cart and checkout pages borrow the home page's header.
      if (path === "/")
        return route.fulfill({
          json: { ...base, page: stored("home"), path },
        });
      return route.fulfill({ status: 404, json: { error: "Not found" } });
    },
  );
  await page.route(
    (url) => url.pathname.startsWith("/api/store/cart"),
    async (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      const body = request.postDataJSON() as Record<string, unknown> | null;
      if (request.method() !== "GET")
        sent.push({ method: request.method(), path, body });
      let notice: string | null = null;
      const setQuantity = (variantId: string, asked: number) => {
        const found = cart.lines.find((each) => each.variantId === variantId);
        const quantity = Math.min(asked, 3);
        if (asked > 3) notice = "Only 3 left: your cart has all of them.";
        cart = remake(
          quantity === 0
            ? cart.lines.filter((each) => each.variantId !== variantId)
            : found
              ? cart.lines.map((each) =>
                  each.variantId === variantId
                    ? line({ ...each, quantity })
                    : each,
                )
              : [...cart.lines, line({ quantity })],
        );
      };
      if (path === "/api/store/cart" && request.method() === "GET")
        return route.fulfill({ json: cart });
      if (path === "/api/store/cart/items" && request.method() === "POST") {
        const variantId = String(body?.variantId);
        const had =
          cart.lines.find((each) => each.variantId === variantId)?.quantity ??
          0;
        setQuantity(variantId, had + Number(body?.quantity ?? 1));
        return route.fulfill({ json: { cart, notice } });
      }
      if (path === "/api/store/cart/fix") {
        cart = remake(
          cart.lines
            .filter(
              (each) =>
                each.issue !== "sold_out" && each.issue !== "unavailable",
            )
            .map((each) => ({ ...each, issue: null })),
        );
        return route.fulfill({ json: cart });
      }
      if (path === "/api/store/cart/bump" && bump) {
        const rest = cart.lines.filter(
          (each) => each.variantId !== bump.variantId,
        );
        cart = remake(
          body?.added
            ? [
                ...rest,
                line({
                  variantId: bump.variantId,
                  productId: bump.productId,
                  slug: null,
                  title: bump.title,
                  variantTitle: "",
                  image: bump.image,
                  kind: bump.kind,
                  unitPrice: bump.price,
                  available: 1,
                  bump: true,
                }),
              ]
            : rest,
        );
        return route.fulfill({ json: cart });
      }
      if (path === "/api/store/cart/discount") {
        if (request.method() === "DELETE") code = null;
        else if (String(body?.code).trim().toUpperCase() === "TEN")
          code = "TEN";
        else
          return route.fulfill({
            status: 400,
            json: { error: { message: "That code isn't valid" } },
          });
        cart = remake(cart.lines);
        return route.fulfill({ json: cart });
      }
      const variantId = decodeURIComponent(path.split("/").pop() ?? "");
      setQuantity(
        variantId,
        request.method() === "DELETE" ? 0 : Number(body?.quantity),
      );
      return route.fulfill({ json: { cart, notice } });
    },
  );
  const failures: { status: number; json: unknown }[] = [];
  await page.route("**/api/store/checkout", (request) => {
    if (request.request().method() === "GET")
      return request.fulfill({ json: info });
    sent.push({
      method: "POST",
      path: "/api/store/checkout",
      body: request.request().postDataJSON(),
    });
    const failure = failures.shift();
    if (failure) return request.fulfill(failure);
    const session: CheckoutSession = {
      clientSecret: "cs_test_e2e_secret",
      publishableKey: "pk_test_e2e",
      orderId: "order_1",
      cart,
      country:
        (request.request().postDataJSON() as { country?: string }).country ??
        null,
      rates: [
        { name: "Standard", amount: 0 },
        { name: "Express", amount: 900 },
      ],
      notices: [],
      reservedUntil: new Date(Date.now() + 31 * 60_000).toISOString(),
    };
    return request.fulfill({ json: session });
  });
  return {
    sent,
    /** How many times Stripe.js was asked for. */
    stripeLoads: () => stripeLoads,
    /** The next checkout start's answer, instead of a session. */
    failNextStart: (status: number, message: string) =>
      failures.push({ status, json: { error: { message } } }),
  };
}

const noSideScroll = (page: BrowserPage) =>
  page.evaluate(
    () => document.documentElement.scrollWidth <= window.innerWidth,
  );

test("Add to cart opens the drawer on the item, the header counts it, and quantities stop at what's left", async ({
  page,
}) => {
  const { sent } = await shop(page);
  await page.goto("/products/linen-tee");
  await expect(
    page.getByRole("heading", { level: 1, name: "Linen tee" }),
  ).toBeVisible();
  // Nothing in the cart yet: the header has no cart button.
  await expect(page.getByRole("button", { name: /^Cart,/ })).toHaveCount(0);
  const add = page.getByRole("button", { name: "Add to cart" });
  await add.click();
  const drawer = page.getByRole("dialog", { name: /Your cart/ });
  await expect(drawer).toBeVisible();
  await expect(drawer.getByRole("status").first()).toHaveText(
    "Added to your cart.",
  );
  await expect(drawer.getByRole("link", { name: "Linen tee" })).toBeVisible();
  expect(sent[0]).toMatchObject({
    method: "POST",
    path: "/api/store/cart/items",
    body: { variantId: "v_s", quantity: 1 },
  });
  expect(await noSideScroll(page)).toBe(true);

  // One more, then past the 3 that are left: the cart stops at 3 and says so.
  const quantity = drawer.getByRole("status", { name: /Quantity of/ });
  await drawer.getByRole("button", { name: "One more Linen tee, S" }).click();
  await expect(quantity).toHaveText("2");
  await expect(drawer.getByText("£50.00").first()).toBeVisible();
  await drawer.getByRole("button", { name: "One more Linen tee, S" }).click();
  await expect(quantity).toHaveText("3");
  await expect(
    drawer.getByRole("button", { name: "One more Linen tee, S" }),
  ).toBeDisabled();
  await expect(drawer.getByRole("button", { name: "Checkout" })).toBeEnabled();

  // Escape closes it and gives focus back; the header counts what's in it.
  await page.keyboard.press("Escape");
  await expect(drawer).toHaveCount(0);
  await expect(add).toBeFocused();
  await expect(
    page.getByRole("button", { name: "Cart, 3 items" }).first(),
  ).toBeVisible();

  // Adding more than is left says so in the drawer.
  await add.click();
  await expect(drawer.getByRole("status").first()).toHaveText(
    "Only 3 left: your cart has all of them.",
  );
  await page.keyboard.press("Escape");
  // Closing gives focus back to Add to cart, which can scroll the page down.
  await expect(drawer).toHaveCount(0);
  await expect(add).toBeFocused();

  // The header's button opens it too; Remove empties it. The header tucks
  // away once the page scrolls down (as reaching Add to cart can), and
  // comes back as it scrolls up. Scroll events land a frame late, and later
  // under load, so scroll down a little and back up until it's there.
  const cartButton = page
    .getByRole("button", { name: "Cart, 3 items" })
    .first();
  await expect(async () => {
    await page.evaluate(async () => {
      const frame = () => new Promise(requestAnimationFrame);
      window.scrollTo(0, 240);
      await frame();
      await frame();
      window.scrollTo(0, 0);
      await frame();
      await frame();
    });
    await expect(cartButton).toBeInViewport({ timeout: 1000 });
  }).toPass({ timeout: 15_000 });
  await cartButton.click();
  await drawer.getByRole("button", { name: "Remove Linen tee, S" }).click();
  await expect(drawer.getByText("Your cart is empty")).toBeVisible();
  await expect(drawer.getByRole("button", { name: "Shop now" })).toBeVisible();
});

test("a sold-out combination can't be added, and Buy now goes straight to checkout", async ({
  page,
}) => {
  const { sent } = await shop(page);
  await page.goto("/products/linen-tee");
  const size = page.getByRole("group", { name: /^Size/ });
  await size.getByRole("radio", { name: "M, sold out" }).check();
  await expect(
    page.getByRole("button", { name: "Add to cart" }),
  ).toBeDisabled();
  await expect(page.getByRole("button", { name: "Buy now" })).toBeDisabled();
  await size.getByRole("radio", { name: "S", exact: true }).check();
  await page.getByRole("button", { name: "Buy now" }).click();
  await expect(page).toHaveURL(/\/checkout$/);
  await expect(page.getByTestId("stripe-form")).toBeVisible();
  expect(sent.map((each) => each.path)).toEqual([
    "/api/store/cart/items",
    "/api/store/checkout",
  ]);
});

test("with the preview switched off, nothing is for sale until Stripe is connected", async ({
  page,
}) => {
  await shop(page, {
    lines: [line()],
    info: {
      enabled: false,
      publishableKey: null,
      countries: null,
      country: null,
      checkoutPreview: false,
      missing: null,
    },
  });
  await page.goto("/products/linen-tee");
  await expect(
    page.getByRole("heading", { level: 1, name: "Linen tee" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Add to cart" })).toHaveCount(
    0,
  );
  await expect(page.getByRole("button", { name: "Buy now" })).toHaveCount(0);
  // No quantity with nothing to buy it with, and no preview label.
  await expect(page.getByRole("spinbutton", { name: "Quantity" })).toHaveCount(
    0,
  );
  await expect(page.getByText(checkoutPreviewLabel)).toHaveCount(0);
  // A cart from before can't go to checkout, which says it's closed.
  await page.goto("/cart");
  await expect(
    page.getByText("This shop isn't taking payments online yet."),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Checkout" })).toHaveCount(0);
  await page.goto("/checkout");
  await expect(
    page.getByText("This shop isn't taking payments online yet."),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Preview only" })).toHaveCount(
    0,
  );
});

test("the cart page: a sold-out item holds back checkout until the cart is updated", async ({
  page,
}) => {
  await shop(page, {
    lines: [
      line({ quantity: 2 }),
      line({
        variantId: "v_gone",
        title: "Canvas tote",
        variantTitle: "",
        slug: null,
        issue: "sold_out",
        available: 0,
      }),
    ],
  });
  await page.goto("/cart");
  await expect(
    page.getByRole("heading", { level: 1, name: "Your cart" }),
  ).toBeVisible();
  await expect(page.getByRole("alert")).toContainText(
    "An item is sold out or no longer sold. Update your cart to carry on.",
  );
  await expect(page.getByRole("button", { name: "Checkout" })).toBeDisabled();
  expect(await noSideScroll(page)).toBe(true);
  await page.getByRole("button", { name: "Update cart" }).click();
  await expect(page.getByText("Canvas tote")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Checkout" })).toBeVisible();
  await expect(page.getByText("£50.00").first()).toBeVisible();
});

test("a discount code: the server says why it won't take one, and checkout starts again when it changes", async ({
  page,
}) => {
  const { sent } = await shop(page, { lines: [line({ quantity: 2 })] });
  await page.goto("/cart");
  const field = page.getByRole("textbox", { name: "Discount code" });
  await field.fill("friend20");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page.getByRole("alert")).toHaveText("That code isn't valid");
  await expect(field).toHaveAttribute("aria-invalid", "true");
  await field.fill("ten");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page.getByText("Discount (TEN)")).toBeVisible();
  await expect(page.getByText("−£5.00")).toBeVisible();
  await expect(page.getByText("£45.00")).toBeVisible();
  expect(
    sent.filter((each) => each.path === "/api/store/cart/discount"),
  ).toEqual([
    {
      method: "PUT",
      path: "/api/store/cart/discount",
      body: { code: "friend20" },
    },
    { method: "PUT", path: "/api/store/cart/discount", body: { code: "ten" } },
  ]);

  // At checkout the order shows it; removing it opens a fresh form.
  await page.goto("/checkout");
  await expect(page.getByTestId("stripe-form")).toBeVisible();
  const order = page.getByRole("complementary", { name: "Your order" });
  await expect(order.getByText("Charged in GBP (£).")).toBeVisible();
  await expect(order.getByText("Discount (TEN)")).toBeVisible();
  await order.getByRole("button", { name: "Remove code TEN" }).click();
  await expect(order.getByText("Discount (TEN)")).toHaveCount(0);
  await expect(
    order.getByRole("textbox", { name: "Discount code" }),
  ).toBeVisible();
  await expect(page.getByTestId("stripe-form")).toBeVisible();
  await expect
    .poll(
      () => sent.filter((each) => each.path === "/api/store/checkout").length,
    )
    .toBe(2);
});

test("an empty cart says so, on the page and at checkout", async ({ page }) => {
  await shop(page);
  await page.goto("/cart");
  await expect(page.getByText("Your cart is empty.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Shop now" })).toBeVisible();
  await page.goto("/checkout");
  await expect(page.getByText("Your cart is empty.")).toBeVisible();
});

test("checkout asks where to ship, says so when payment can't start, then opens Stripe's form beside the order", async ({
  page,
}) => {
  const { sent, failNextStart } = await shop(page, {
    lines: [line()],
    info: {
      enabled: true,
      publishableKey: "pk_test_e2e",
      countries: [
        { code: "IE", name: "Ireland" },
        { code: "GB", name: "United Kingdom" },
      ],
      country: "GB",
      checkoutPreview: false,
      missing: null,
    },
  });
  failNextStart(502, "Payment couldn't start. Try again in a moment.");
  await page.goto("/checkout");
  await expect(
    page.getByRole("heading", { level: 1, name: "Checkout" }),
  ).toBeVisible();
  const where = page.getByLabel("Where should we send it?");
  // The visitor's own country is picked for them.
  await expect(where).toHaveValue("GB");
  expect(await noSideScroll(page)).toBe(true);
  await page.getByRole("button", { name: "Continue to payment" }).click();
  await expect(page.getByRole("alert")).toContainText(
    "Payment couldn't start. Try again in a moment.",
  );
  // The question is still there to try again.
  await where.selectOption("IE");
  await page.getByRole("button", { name: "Continue to payment" }).click();
  await expect(page.getByTestId("stripe-form")).toHaveText(
    "Stripe's form for cs_test_e2e_secret",
  );
  await expect(
    page.getByText(/Shipping to Ireland: from £0\.00/),
  ).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(
    sent
      .filter((each) => each.path === "/api/store/checkout")
      .map((each) => each.body),
  ).toEqual([
    expect.objectContaining({ country: "GB" }),
    expect.objectContaining({ country: "IE" }),
  ]);
  expect(await noSideScroll(page)).toBe(true);
  // Change goes back to the question.
  await page.getByRole("button", { name: "Change" }).click();
  await expect(where).toBeVisible();
});

test("checkout that fails to load says so, and tries again", async ({
  page,
}) => {
  await shop(page, { lines: [line({ kind: "digital" })] });
  let failing = true;
  await page.route("**/api/store/checkout", (route) =>
    failing && route.request().method() === "GET"
      ? route.fulfill({ status: 500, json: { error: { message: "Down" } } })
      : route.fallback(),
  );
  await page.goto("/checkout");
  await expect(page.getByText("Checkout didn't load.")).toBeVisible();
  failing = false;
  await page.getByRole("button", { name: "Try again" }).click();
  // Nothing to post: no question, the form opens on its own.
  await expect(page.getByTestId("stripe-form")).toBeVisible();
});

test("the order page waits for the payment, then thanks the buyer", async ({
  page,
}) => {
  await shop(page);
  const order: PublicOrder = {
    id: "order_1",
    number: 1001,
    status: "pending",
    currency: "GBP",
    items: [
      {
        title: "Linen tee",
        variantTitle: "S",
        image: null,
        slug: "linen-tee",
        kind: "physical",
        unitPrice: 2500,
        quantity: 2,
        total: 5000,
      },
    ],
    subtotal: 5000,
    shipping: 450,
    discount: 500,
    tax: 0,
    total: 4950,
    pricesIncludeTax: true,
    email: "ada@example.com",
    shippingAddress: {
      name: "Ada Lovelace",
      line1: "1 High Street",
      line2: "",
      city: "Leeds",
      state: "",
      postalCode: "LS1 1AA",
      country: "GB",
    },
    shippingRate: "Standard",
    promotionCodes: ["WELCOME5"],
    paidAt: null,
    createdAt: now,
  };
  // Pending until Stripe's webhook (here, the test) says it's paid.
  let paid = false;
  await page.route("**/api/store/orders/session/*", (route) =>
    route.fulfill({
      json: paid ? { ...order, status: "paid", paidAt: now } : order,
    }),
  );
  await page.goto("/checkout/complete?session=cs_test_e2e");
  await expect(page.getByText("Confirming your payment…")).toBeVisible();
  paid = true;
  await expect(
    page.getByText("Thank you. Order #1001 is confirmed."),
  ).toBeVisible();
  await expect(
    page.getByText("A receipt is on its way to ada@example.com."),
  ).toBeVisible();
  await expect(page.getByText("−£5.00")).toBeVisible();
  await expect(page.getByText("£49.50")).toBeVisible();
  await expect(page.getByText("1 High Street")).toBeVisible();
  expect(await noSideScroll(page)).toBe(true);
});

test("a ticket order's page links the tickets still the buyer's, not one passed on", async ({
  page,
}) => {
  await shop(page);
  const order: PublicOrder = {
    id: "order_2",
    number: 1002,
    status: "paid",
    currency: "GBP",
    items: [
      {
        title: "Summit",
        variantTitle: "Standard",
        image: null,
        slug: null,
        kind: "ticket",
        unitPrice: 2150,
        quantity: 2,
        total: 4300,
        tickets: [
          {
            name: "Max Planck",
            tier: "Standard",
            status: "valid",
            passedOn: false,
            href: "/tickets/t1.sig",
          },
          // Passed on (PRD 147, part B2a): someone else's now, so no link and
          // no name.
          {
            name: "",
            tier: "Standard",
            status: "valid",
            passedOn: true,
            href: null,
          },
        ],
      },
    ],
    subtotal: 4300,
    shipping: 0,
    discount: 0,
    tax: 0,
    total: 4300,
    pricesIncludeTax: true,
    email: "max@example.com",
    shippingAddress: null,
    shippingRate: null,
    promotionCodes: [],
    paidAt: new Date().toISOString(),
    createdAt: new Date().toISOString(),
  };
  await page.route("**/api/store/orders/session/*", (route) =>
    route.fulfill({ json: order }),
  );
  await page.goto("/checkout/complete?session=cs_test_tickets");
  await expect(
    page.getByText("Thank you. Order #1002 is confirmed."),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Max Planck's ticket" }),
  ).toHaveAttribute("href", "/tickets/t1.sig");
  await expect(
    page.getByText("a Standard ticket, passed to someone else"),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: /'s ticket$/ })).toHaveCount(1);
  expect(await noSideScroll(page)).toBe(true);
});

// --- Without Stripe: the checkout preview (PRD 104, part B) -----------------

const previewInfo: CheckoutInfo = {
  enabled: false,
  publishableKey: null,
  countries: null,
  country: "GB",
  checkoutPreview: true,
  missing: null,
};

test("without Stripe, the basket works and checkout opens as a labelled preview nobody can pay through", async ({
  page,
  isMobile,
}) => {
  const { sent, stripeLoads } = await shop(page, { info: previewInfo });
  // An empty cart has no checkout to preview.
  await page.goto("/checkout");
  await expect(page.getByText("Your cart is empty.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Preview only" })).toHaveCount(
    0,
  );

  // The product: both buttons, labelled, and the real stock.
  await page.goto("/products/linen-tee");
  await expect(
    page.getByRole("heading", { level: 1, name: "Linen tee" }),
  ).toBeVisible();
  await expect(page.getByText(checkoutPreviewLabel)).toBeVisible();
  // Each button says so to a screen reader, as the label does.
  for (const name of ["Add to cart", "Buy now"])
    await expect(
      page.getByRole("button", { name }),
    ).toHaveAccessibleDescription(checkoutPreviewLabel);
  await expect(page.getByText("Only 3 left")).toBeVisible();
  const size = page.getByRole("group", { name: /^Size/ });
  await size.getByRole("radio", { name: "M, sold out" }).check();
  await expect(
    page.getByRole("button", { name: "Add to cart" }),
  ).toBeDisabled();
  await expect(page.getByRole("button", { name: "One more" })).toBeDisabled();
  await size.getByRole("radio", { name: "S", exact: true }).check();
  await page.getByRole("button", { name: "One more" }).click();
  await expect(page.getByLabel("Quantity")).toHaveValue("2");
  await page.getByRole("button", { name: "Add to cart" }).click();

  // The drawer: the real cart, quantities and subtotal, labelled.
  const drawer = page.getByRole("dialog", { name: /Your cart/ });
  await expect(drawer.getByRole("link", { name: "Linen tee" })).toBeVisible();
  const quantity = drawer.getByRole("status", { name: /Quantity of/ });
  await expect(quantity).toHaveText("2");
  await drawer.getByRole("button", { name: "One fewer Linen tee, S" }).click();
  await expect(quantity).toHaveText("1");
  await drawer.getByRole("button", { name: "One more Linen tee, S" }).click();
  await expect(quantity).toHaveText("2");
  await expect(drawer.getByText("£50.00").first()).toBeVisible();
  await expect(drawer.getByText(checkoutPreviewLabel)).toBeVisible();
  await expect(
    drawer.getByRole("button", { name: "Checkout" }),
  ).toHaveAccessibleDescription(checkoutPreviewLabel);
  expect(await noSideScroll(page)).toBe(true);
  await drawer.getByRole("button", { name: "Checkout" }).click();

  // Checkout's layout: the order, the label, the lookalike form, disabled.
  await expect(page).toHaveURL(/\/checkout$/);
  const heading = page.getByRole("heading", { level: 1, name: "Checkout" });
  await expect(heading).toBeFocused();
  await expect(
    page.getByRole("region", { name: checkoutPreviewLabel }),
  ).toContainText("nothing here can be paid for");
  const form = page.getByRole("form", { name: "Payment, a preview" });
  await expect(form).toHaveAccessibleDescription(checkoutPreviewLabel);
  for (const field of [
    "Email",
    "Full name",
    "Address",
    "City",
    "Postcode",
    "Card number",
    "Expiry",
    "Security code",
  ])
    await expect(
      form.getByRole("textbox", { name: field, exact: true }),
    ).toBeDisabled();
  await expect(
    form.getByRole("textbox", { name: "Address line 2 (optional)" }),
  ).toBeDisabled();
  const countries = form.getByRole("combobox", { name: "Country or region" });
  await expect(countries).toHaveCount(2);
  await expect(countries.first()).toBeDisabled();
  await expect(countries.first()).toHaveValue("GB");
  const pay = form.getByRole("button", { name: "Preview only" });
  await expect(pay).toHaveAttribute("aria-disabled", "true");
  await expect(pay).toHaveAccessibleDescription(
    /nothing is charged and no order is made/,
  );
  if (!isMobile) {
    // From the heading, the keyboard skips the disabled fields and reaches
    // Pay, which says why it does nothing.
    await page.keyboard.press("Tab");
    await expect(pay).toBeFocused();
  }
  // aria-disabled, so it stays in the tab order: pressing it does nothing.
  await pay.click({ force: true });
  await expect(page).toHaveURL(/\/checkout$/);
  const order = page.getByRole("complementary", { name: "Your order" });
  await expect(order).toContainText("Linen tee, S × 2");
  await expect(order).toContainText("£50.00");
  // A visitor never sees the server's settings.
  await expect(page.getByText(/STRIPE_/)).toHaveCount(0);
  await expect(page.getByText("Connect Stripe")).toHaveCount(0);
  expect(await noSideScroll(page)).toBe(true);

  // Nothing started a payment: no checkout session, no Stripe.js.
  expect(sent.map((each) => each.path)).not.toContain("/api/store/checkout");
  expect(stripeLoads()).toBe(0);
});

const guide = line({
  variantId: "v_guide",
  productId: "p_guide",
  slug: "the-guide",
  title: "The guide",
  variantTitle: "",
  image: null,
  kind: "digital",
  unitPrice: 2900,
  available: null,
});

const workbook: CartBump = {
  variantId: "v_workbook",
  productId: "p_workbook",
  title: "The workbook",
  image: null,
  kind: "digital",
  price: 900,
  regularPrice: 1900,
  text: "Add the workbook for £9",
  added: false,
};

test("checkout offers the order bump as one tick box, and ticking it opens a fresh form for the new total", async ({
  page,
}) => {
  const { sent } = await shop(page, { lines: [guide], bump: workbook });
  await page.goto("/checkout");
  await expect(page.getByTestId("stripe-form")).toBeVisible();
  const order = page.getByRole("complementary", { name: "Your order" });
  // The order's subtotal row: the toggle above it shows on phones only.
  const subtotal = order.locator(".ck-subtotal");
  const box = order.getByRole("checkbox", { name: "Add the workbook for £9" });
  await expect(box).not.toBeChecked();
  await expect(box).toHaveAccessibleDescription(
    "£9.00 (was £19.00) · in the same payment",
  );
  await expect(subtotal).toContainText("£29.00");
  expect(await noSideScroll(page)).toBe(true);

  // The box follows the server, so it's clicked, not checked: it ticks
  // once the cart has the bump in it.
  await box.click();
  await expect(box).toBeChecked();
  await expect(order.getByText("The workbook × 1")).toBeVisible();
  await expect(subtotal).toContainText("£38.00");
  await expect(page.getByTestId("stripe-form")).toBeVisible();
  await expect
    .poll(
      () => sent.filter((each) => each.path === "/api/store/checkout").length,
    )
    .toBe(2);

  // Unticking takes it out, and the form starts again for the old total.
  await box.click();
  await expect(box).not.toBeChecked();
  await expect(order.getByText("The workbook × 1")).toHaveCount(0);
  await expect(subtotal).toContainText("£29.00");
  await expect
    .poll(
      () => sent.filter((each) => each.path === "/api/store/checkout").length,
    )
    .toBe(3);
  expect(sent.filter((each) => each.path === "/api/store/cart/bump")).toEqual([
    { method: "PUT", path: "/api/store/cart/bump", body: { added: true } },
    { method: "PUT", path: "/api/store/cart/bump", body: { added: false } },
  ]);
  expect(await noSideScroll(page)).toBe(true);
});

test("the checkout preview offers the order bump too, and starts no payment", async ({
  page,
}) => {
  const { sent, stripeLoads } = await shop(page, {
    lines: [guide],
    bump: workbook,
    info: previewInfo,
  });
  await page.goto("/checkout");
  const order = page.getByRole("complementary", { name: "Your order" });
  // The order's subtotal row: the toggle above it shows on phones only.
  const subtotal = order.locator(".ck-subtotal");
  const box = order.getByRole("checkbox", { name: "Add the workbook for £9" });
  await box.click();
  await expect(box).toBeChecked();
  await expect(subtotal).toContainText("£38.00");
  expect(sent.map((each) => each.path)).toEqual(["/api/store/cart/bump"]);
  expect(stripeLoads()).toBe(0);
});

test("Buy now opens the checkout preview, and the cart page goes there too", async ({
  page,
}) => {
  const { sent } = await shop(page, { info: previewInfo });
  await page.goto("/products/linen-tee");
  await page.getByRole("button", { name: "Buy now" }).click();
  await expect(page).toHaveURL(/\/checkout$/);
  await expect(
    page.getByRole("button", { name: "Preview only" }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Edit cart" }).click();
  await expect(page).toHaveURL(/\/cart$/);
  const summary = page.getByRole("complementary", { name: "Summary" });
  await expect(summary.getByText(checkoutPreviewLabel)).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Checkout" }),
  ).toHaveAccessibleDescription(checkoutPreviewLabel);
  await page.getByRole("link", { name: "Checkout" }).click();
  await expect(page).toHaveURL(/\/checkout$/);
  await expect(
    page.getByRole("button", { name: "Preview only" }),
  ).toBeVisible();
  expect(sent.map((each) => each.path)).toEqual(["/api/store/cart/items"]);
});

test("an admin's checkout preview says which settings connect Stripe", async ({
  page,
}) => {
  await shop(page, {
    lines: [line({ kind: "digital" })],
    info: {
      ...previewInfo,
      missing: [
        "STRIPE_SECRET_KEY",
        "STRIPE_WEBHOOK_SECRET",
        "STRIPE_PUBLISHABLE_KEY",
      ],
    },
  });
  await page.goto("/checkout");
  const connect = page.getByRole("region", { name: "Connect Stripe" });
  await expect(connect).toBeVisible();
  for (const name of [
    "STRIPE_SECRET_KEY",
    "STRIPE_WEBHOOK_SECRET",
    "STRIPE_PUBLISHABLE_KEY",
  ])
    await expect(connect.getByText(name, { exact: true })).toBeVisible();
  // Nothing posted: no delivery to ask for.
  await expect(page.getByRole("heading", { name: "Delivery" })).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Preview only" }),
  ).toBeVisible();
});

test("an admin with an empty cart still sees what connects Stripe", async ({
  page,
}) => {
  await shop(page, {
    info: { ...previewInfo, missing: ["STRIPE_PUBLISHABLE_KEY"] },
  });
  await page.goto("/checkout");
  await expect(page.getByText("Your cart is empty.")).toBeVisible();
  const connect = page.getByRole("region", { name: "Connect Stripe" });
  await expect(connect).toBeVisible();
  await expect(
    connect.getByText("STRIPE_PUBLISHABLE_KEY", { exact: true }),
  ).toBeVisible();
  await expect(connect.getByRole("link", { name: "Open Setup" })).toBeVisible();
  // No basket, so no preview's notice to read.
  await expect(
    page.getByRole("region", { name: checkoutPreviewLabel }),
  ).toHaveCount(0);
});

for (const width of [390, 360])
  test(`the checkout preview fits a ${width}px phone, with 44px targets`, async ({
    page,
    isMobile,
  }) => {
    test.skip(!isMobile, "A phone's widths");
    await page.setViewportSize({ width, height: 800 });
    await shop(page, { info: previewInfo });
    await page.goto("/products/linen-tee");
    await expect(page.getByText(checkoutPreviewLabel)).toBeVisible();
    expect(await noSideScroll(page)).toBe(true);
    for (const target of [
      page.getByRole("button", { name: "One fewer" }),
      page.getByLabel("Quantity"),
      page.getByRole("button", { name: "One more" }),
      page.getByRole("button", { name: "Add to cart" }),
      page.getByRole("button", { name: "Buy now" }),
    ]) {
      const box = await target.boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
      expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(width);
    }
    await page.getByRole("button", { name: "Add to cart" }).click();
    const drawer = page.getByRole("dialog", { name: /Your cart/ });
    await expect(drawer.getByText(checkoutPreviewLabel)).toBeVisible();
    // Measured where it comes to rest, not partway through sliding in.
    await drawer.evaluate((panel) =>
      Promise.all(
        panel.getAnimations({ subtree: true }).map((each) => each.finished),
      ),
    );
    expect(await noSideScroll(page)).toBe(true);
    for (const target of [
      drawer.getByRole("button", { name: "Close cart" }).last(),
      drawer.getByRole("button", { name: "One more Linen tee, S" }),
      drawer.getByRole("button", { name: "Remove Linen tee, S" }),
      drawer.getByRole("button", { name: "Checkout" }),
    ]) {
      const box = await target.boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
      expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(width);
    }
    await drawer.getByRole("button", { name: "Checkout" }).click();
    const form = page.getByRole("form", { name: "Payment, a preview" });
    await expect(form).toBeVisible();
    expect(await noSideScroll(page)).toBe(true);
    for (const target of [
      form.getByRole("textbox", { name: "Card number" }),
      form.getByRole("textbox", { name: "Expiry" }),
      form.getByRole("textbox", { name: "Security code" }),
      form.getByRole("combobox").first(),
      form.getByRole("button", { name: "Preview only" }),
    ]) {
      const box = await target.boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
      expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(width);
    }
  });
