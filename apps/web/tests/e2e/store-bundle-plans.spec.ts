import { type Page as BrowserPage, expect, test } from "@playwright/test";
import {
  type BundleOwned,
  type Cart,
  type CartLine,
  type MembersHome,
  type MembersHomeSite,
  membersHomePageSlug,
  type PublicBundleItem,
  type PublicOrder,
  type PublicProduct,
  type SiteStore,
  storePageSlugs,
} from "@repo/contracts";
import { stored } from "./clip-fixtures";
import { stubShell } from "./shell";

// Plans in bundles (PRD 93, part D2) as a signed-in buyer meets them: the
// bundle's page says what three months of Pro are (prepaid, nothing
// renews) and, as they own its guide, their fair upgrade price; the cart
// line names the plan and that price; the paid order lists the plan on
// their workspace; and members' home shows Pro prepaid until its date.
// A bundle that starts the subscription says so on its page and in the
// cart, and its order shows the plan's first period. Nothing scrolls
// sideways on a phone. The API is stubbed: granting, taking back, the
// subscription checkout and commissions are tested against a database in
// apps/server.
const now = new Date().toISOString();
const endsAt = "2027-03-02T09:00:00.000Z";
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

const variant = (id: string): PublicProduct["variants"][number] => ({
  id,
  options: [],
  sku: "",
  price: null,
  compareAtPrice: null,
  image: null,
  available: true,
  inStock: true,
  left: null,
});

const guideItem: PublicBundleItem = {
  id: "bi_guide",
  kind: "product",
  title: "Field guide",
  quantity: 1,
  image: null,
  path: "/products/field-guide",
  productKind: "digital",
  options: [],
  variants: [variant("v_guide")],
  price: 900,
};
const planItem = (months: number | null): PublicBundleItem => ({
  id: "bi_plan",
  kind: "plan",
  title: months === null ? "Pro membership" : `${months} months of Pro`,
  quantity: 1,
  image: null,
  path: null,
  productKind: null,
  options: [],
  variants: [],
  price: null,
  plan: "pro",
  months,
});

/** A bundle of Pro (three months, or its subscription) and the guide. */
function bundleOf(months: number | null): PublicProduct {
  const slug = months === null ? "pro-club" : "pro-quarter";
  return {
    id: `p_${slug}`,
    slug,
    title: months === null ? "Pro club" : "Pro quarter",
    kind: "bundle",
    description: "",
    status: "active",
    media: [{ src: "/site/lounge.webp", alt: "The bundle" }],
    price: 4000,
    compareAtPrice: null,
    options: [],
    variants: [variant(`v_${slug}`)],
    tags: [],
    seoTitle: "",
    seoDescription: "",
    shareImage: "",
    sellWhenOut: false,
    categories: [],
    updatedAt: now,
    bundle: {
      items: [planItem(months), guideItem],
      needsAccount: true,
      startsSubscription: months === null,
    },
  };
}

/** The bundle's cart line, at the buyer's fair upgrade price or its own. */
function lineOf(product: PublicProduct, upgrade: boolean): CartLine {
  const unitPrice = upgrade ? 3100 : 4000;
  return {
    variantId: product.variants[0]?.id ?? "",
    productId: product.id,
    slug: product.slug,
    title: product.title,
    variantTitle: "",
    image: "/site/lounge.webp",
    kind: "bundle",
    unitPrice,
    quantity: 1,
    total: unitPrice,
    wasPrice: null,
    available: null,
    issue: null,
    bundle: {
      items: (product.bundle?.items ?? []).map((item) => ({
        id: item.id,
        kind: item.kind,
        title: item.title,
        quantity: 1,
        variantTitle: "",
        variantId: item.kind === "product" ? "v_guide" : null,
        choose: null,
        issue: null,
      })),
      needsAccount: true,
      startsSubscription: product.bundle?.startsSubscription,
    },
    ...(upgrade ? { upgrade: { price: 4000, owned: ["Field guide"] } } : {}),
  };
}

function cartOf(lines: CartLine[]): Cart {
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
  };
}

const email = "ada@example.com";
const account = {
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
    name: "Ada Lovelace",
    email,
    emailVerified: true,
    onboardedAt: "2026-01-01T00:00:00.000Z",
    role: "user",
    createdAt: now,
    updatedAt: now,
  },
};

/** The paid order for the bundle, as its buyer sees it. */
function orderOf(product: PublicProduct, total: number): PublicOrder {
  const months = product.bundle?.items[0]?.months ?? null;
  return {
    id: "order_plan",
    number: 1077,
    status: "paid",
    currency: "GBP",
    items: [
      {
        title: product.title,
        variantTitle: "",
        image: null,
        slug: product.slug,
        kind: "bundle",
        unitPrice: total,
        quantity: 1,
        total,
        includes: [
          {
            title: months === null ? "Pro membership" : "3 months of Pro",
            variantTitle: "",
            kind: "plan",
            quantity: 1,
            revoked: false,
            href: null,
            ...(months === null ? {} : { endsAt }),
          },
          {
            title: "Field guide",
            variantTitle: "",
            kind: "digital",
            quantity: 1,
            revoked: false,
            href: null,
          },
        ],
      },
    ],
    subtotal: total + (months === null ? 1900 : 0),
    shipping: 0,
    discount: 0,
    tax: 0,
    total: total + (months === null ? 1900 : 0),
    ...(months === null ? { firstPeriod: { amount: 1900, plan: "pro" } } : {}),
    pricesIncludeTax: true,
    email,
    shippingAddress: null,
    shippingRate: null,
    promotionCodes: [],
    paidAt: now,
    createdAt: now,
  };
}

const membersHome: MembersHome = {
  path: "/home",
  member: { name: "Ada Lovelace", email },
  continue: null,
  courses: [],
  included: [],
  downloads: [],
  membership: {
    organization: { id: "org_ada", name: "Ada's workspace" },
    canManage: true,
    plan: "pro",
    status: null,
    renewsAt: null,
    endsAt: null,
    trialEndsAt: null,
    paymentFailed: false,
    includes: [],
    manage: false,
    cancel: false,
    upgrades: [],
    prepaid: { plan: "pro", endsAt },
  },
  orders: [],
  email: {
    address: email,
    verified: true,
    status: null,
    topics: null,
    available: [],
  },
  offers: { courses: [], products: [], newsletter: false },
};

/**
 * A signed-in buyer's stubbed site: the bundle's page, the cart, the
 * order after Stripe's form, and members' home.
 */
async function shop(
  page: BrowserPage,
  product: PublicProduct,
  owned: BundleOwned,
  order: PublicOrder,
) {
  let cart = cartOf([]);
  const sent: { method: string; path: string; body: unknown }[] = [];
  await stubShell(page, [{ id: "org_ada", name: "Ada's workspace" }]);
  await page
    .context()
    .route("**/api/events", (route) => route.fulfill({ status: 204 }));
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ json: account }),
  );
  await page.route("**/api/site/consent", (route) =>
    route.fulfill({ json: { mode: "off", regional: false, required: false } }),
  );
  const settings: MembersHomeSite = {
    path: "/home",
    landing: "home",
    ready: true,
  };
  await page.route("**/api/site/members-home", (route) =>
    route.fulfill({ json: settings }),
  );
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) => {
      const path = new URL(route.request().url()).searchParams.get("path");
      const pages = { header: null, footer: null, experiments: [] };
      if (path === `/products/${product.slug}`)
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
      if (path === "/home")
        return route.fulfill({
          json: { ...pages, page: stored(membersHomePageSlug), path },
        });
      return route.fulfill({ status: 404, json: { error: "Not found" } });
    },
  );
  await page.route(`**/api/store/products/${product.slug}/owned`, (route) =>
    route.fulfill({ json: owned }),
  );
  await page.route(
    (url) => url.pathname.startsWith("/api/store/cart"),
    (route) => {
      const request = route.request();
      if (request.method() === "GET") return route.fulfill({ json: cart });
      sent.push({
        method: request.method(),
        path: new URL(request.url()).pathname,
        body: request.postDataJSON(),
      });
      cart = cartOf([lineOf(product, !!owned.upgrade)]);
      return route.fulfill({ json: { cart, notice: null } });
    },
  );
  await page.route("**/api/store/orders/session/*", (route) =>
    route.fulfill({ json: order }),
  );
  await page.route("**/api/members/home", (route) =>
    route.fulfill({ json: membersHome }),
  );
  return sent;
}

test("three months of Pro in a bundle: its page, the cart, the paid order, then members' home", async ({
  page,
}) => {
  const quarter = bundleOf(3);
  const sent = await shop(
    page,
    quarter,
    {
      owned: [{ id: "bi_guide", title: "Field guide" }],
      upgrade: { price: 3100, was: 4000 },
    },
    orderOf(quarter, 3100),
  );
  await page.goto("/products/pro-quarter");
  await expect(
    page.getByRole("heading", { level: 1, name: "Pro quarter" }),
  ).toBeVisible();
  const includes = page.getByRole("region", { name: "What's included" });
  await expect(includes.getByRole("listitem")).toHaveCount(2);
  await expect(includes.getByRole("listitem").first()).toContainText(
    "3 months of Pro",
  );
  await expect(
    includes.getByText(
      "On your workspace, prepaid: nothing renews, it just ends",
    ),
  ).toBeVisible();
  // They own the guide: the fair upgrade price, worked out by the server.
  await expect(includes.getByRole("note")).toContainText(
    "You already have: Field guide.",
  );
  await expect(includes.getByRole("note")).toContainText(
    "Your price is £31.00: its £40.00 less what you paid for them.",
  );
  await expect(
    includes.getByText(
      "The plan goes on your workspace, so sign in before you check out.",
    ),
  ).toBeVisible();
  expect(await noSideScroll(page)).toBe(true);

  await page.getByRole("button", { name: "Add to cart" }).click();
  expect(sent[0]).toMatchObject({
    method: "POST",
    path: "/api/store/cart/items",
    body: { variantId: "v_pro-quarter", quantity: 1 },
  });
  const drawer = page.getByRole("dialog", { name: /Your cart/ });
  await expect(drawer).toBeVisible();
  await expect(
    drawer.getByRole("list", { name: "In Pro quarter" }),
  ).toContainText("3 months of Pro (plan)");
  await expect(
    drawer.getByText(
      "Your upgrade price: it's £40.00, less what you paid for Field guide.",
    ),
  ).toBeVisible();
  await expect(
    drawer.getByText(
      "The plan goes on your workspace, so you sign in at checkout.",
    ),
  ).toBeVisible();
  expect(await noSideScroll(page)).toBe(true);

  // Paid: the order lists the plan on their workspace.
  await page.goto("/checkout/complete?session=cs_test_plan");
  await expect(
    page.getByText("Thank you. Order #1077 is confirmed."),
  ).toBeVisible();
  await expect(page.getByRole("list", { name: "Items" })).toContainText(
    "With 3 months of Pro (on your workspace); Field guide",
  );
  expect(await noSideScroll(page)).toBe(true);

  // Members' home: Pro, prepaid until its date, and nothing renews.
  await page.goto("/home");
  await expect(
    page.getByRole("heading", { name: "Welcome back, Ada", level: 1 }),
  ).toBeVisible();
  await expect(page.getByText("Pro plan")).toBeVisible();
  await expect(
    page.getByText(
      "Pro prepaid until 2 Mar 2027, from a bundle. It won't renew.",
    ),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Manage billing" }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Cancel membership" }),
  ).toHaveCount(0);
  expect(await noSideScroll(page)).toBe(true);
});

test("a bundle that starts the subscription says so, and its order shows the plan's first period", async ({
  page,
}) => {
  const club = bundleOf(null);
  await shop(page, club, { owned: [] }, orderOf(club, 4000));
  await page.goto("/products/pro-club");
  const includes = page.getByRole("region", { name: "What's included" });
  await expect(
    includes.getByText(
      "Starts your Pro subscription (£15 a month), on your workspace until you cancel",
    ),
  ).toBeVisible();
  await expect(
    includes.getByText(
      "Paying starts your Pro subscription: the first payment is the bundle with the plan's first month, then the plan renews until you cancel.",
    ),
  ).toBeVisible();
  await page.getByRole("button", { name: "Add to cart" }).click();
  const drawer = page.getByRole("dialog", { name: /Your cart/ });
  await expect(drawer.getByRole("list", { name: "In Pro club" })).toContainText(
    "Pro membership (plan)",
  );
  await expect(
    drawer.getByText(
      "Checkout starts the plan's subscription: you pay the bundle with the plan's first month, then the plan renews until you cancel.",
    ),
  ).toBeVisible();
  expect(await noSideScroll(page)).toBe(true);

  await page.goto("/checkout/complete?session=cs_test_club");
  await expect(
    page.getByText("Thank you. Order #1077 is confirmed."),
  ).toBeVisible();
  await expect(page.getByRole("list", { name: "Items" })).toContainText(
    "With Pro membership (on your workspace); Field guide",
  );
  const firstPeriod = page.locator(".ct-row", {
    hasText: "Pro, first period",
  });
  await expect(firstPeriod).toContainText("£19.00");
  await expect(page.locator(".ct-row", { hasText: "Subtotal" })).toContainText(
    "£59.00",
  );
  expect(await noSideScroll(page)).toBe(true);
});
