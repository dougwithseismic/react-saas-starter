import {
  type Page as BrowserPage,
  expect,
  type Route,
  test,
} from "@playwright/test";
import {
  type EventPlatformStatus,
  emptyFeedLabels,
  type Feed,
  type FeedDestination,
  type FeedDetail,
  type FeedProduct,
  feedDestinationFormats,
  feedIdField,
  type MerchantStatus,
  type MetaEvents,
  type MetaStatus,
  type SiteConsentInput,
  starterPageContent,
  storeSettingsDefaults,
} from "@repo/contracts";
import { stubShell } from "./shell";

// Admin → Store → Feeds and Meta's pixel (PRD 103, parts A, C1 and C2): a
// first feed made from the empty state, a Google and a TikTok feed picked
// when made (their addresses, their platform's setup steps and rows in its
// words), its rows previewed, a product held back with its reason and
// fixed in Feed details, the builder's templates and labels saved, a push
// held for an admin to send (Meta's, and Google's through the Merchant
// API), the Events page naming the server's missing variables (and saying
// the platforms stay off until the banner asks, and when a platform
// refused its token), Pinterest's test mode and TikTok's test code, a
// viewer reading without changing or seeing the private address, and the
// pixel (with Pinterest's and TikTok's click ids) only after a yes in
// opt-in, never with the banner off or a notice, and never for the site's
// staff. The API is stubbed; the feed's rows, its validation, the
// platforms' APIs and who may call what are tested against a database in
// apps/server.
const now = "2026-12-02T10:00:00.000Z";
const errorsOf = new WeakMap<BrowserPage, string[]>();
// A site page the test rewrites (to add the consent tag) is treated as
// public by Chrome, which then blocks the dev server's reload socket on
// 127.0.0.1: the dev server's noise, not the app's.
const viteSocket = (text: string) =>
  /^WebSocket connection to 'ws:\/\/127\.0\.0\.1|^\[vite\]|^Failed to send error to Vite server/.test(
    text,
  );
test.beforeEach(async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 375, height: 812 });
  const errors: string[] = [];
  errorsOf.set(page, errors);
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (
      message.type() === "error" &&
      !message.text().startsWith("Failed to load resource:") &&
      !viteSocket(message.text())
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

const session = (role: "admin" | "viewer" | "user") => ({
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
});

async function signedIn(page: BrowserPage, role: "admin" | "viewer") {
  await stubShell(page);
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ json: session(role) }),
  );
  await page.route("**/api/admin/store", (route) =>
    route.fulfill({
      json: {
        settings: { ...storeSettingsDefaults, currency: "GBP" },
        pages: [],
        counts: { products: 3, active: 2, categories: 1 },
        shadowingPages: [],
      },
    }),
  );
  await page.route("**/api/admin/store/categories", (route) =>
    route.fulfill({
      json: {
        categories: [
          {
            id: "cat_tops",
            title: "Tops",
            slug: "tops",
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
          },
        ],
      },
    }),
  );
}

const status = (changes: Partial<MetaStatus> = {}): MetaStatus => ({
  pixel: false,
  events: false,
  catalog: false,
  graphVersion: "v23.0",
  missing: ["META_CAPI_ACCESS_TOKEN", "META_CATALOG_ID", "META_DATASET_ID"],
  testEventCode: "",
  limitedDataUse: false,
  consentMode: "opt-in",
  paused: null,
  ...changes,
});

const platformStatus = (
  platform: EventPlatformStatus["platform"],
  changes: Partial<EventPlatformStatus> = {},
): EventPlatformStatus => ({
  platform,
  connected: false,
  missing:
    platform === "pinterest"
      ? ["PINTEREST_AD_ACCOUNT_ID", "PINTEREST_CONVERSIONS_TOKEN"]
      : ["TIKTOK_PIXEL_CODE", "TIKTOK_EVENTS_ACCESS_TOKEN"],
  testEventCode: "",
  paused: null,
  counts: { queued: 0, sent: 0, failed: 0 },
  ...changes,
});
const merchantOff: MerchantStatus = {
  connected: false,
  missing: [
    "GOOGLE_MERCHANT_ACCOUNT_ID",
    "GOOGLE_MERCHANT_DATA_SOURCE_ID",
    "GOOGLE_MERCHANT_SERVICE_ACCOUNT",
    "GOOGLE_MERCHANT_FEED_LABEL",
  ],
};

const feed = (changes: Partial<Feed> = {}): Feed => ({
  id: "feed_1",
  name: "Meta catalogue",
  destination: "meta",
  rules: {
    categories: [],
    tags: [],
    inStockOnly: false,
    minPrice: null,
    maxPrice: null,
    digital: false,
  },
  titleTemplate: "{product}",
  descriptionTemplate: "{description}",
  labels: emptyFeedLabels,
  push: false,
  urls: {
    xml: "https://shop.example/feeds/feed_1/0123456789abcdef0123456789abcdef.xml",
    csv: "https://shop.example/feeds/feed_1/0123456789abcdef0123456789abcdef.csv",
    hidden: false,
  },
  builtAt: now,
  rows: 2,
  held: 1,
  excluded: 1,
  pushedAt: null,
  pushStatus: null,
  pushHold: null,
  pushRetryAt: null,
  lastFetchedAt: null,
  createdAt: now,
  updatedAt: now,
  ...changes,
});

/** A feed's addresses: one per file its destination reads. */
const urlsOf = (destination: FeedDestination): Feed["urls"] => ({
  ...Object.fromEntries(
    feedDestinationFormats[destination].map((format) => [
      format,
      `https://shop.example/feeds/feed_1/0123456789abcdef0123456789abcdef.${format}`,
    ]),
  ),
  hidden: false,
});

const detailOf = (current: Feed): FeedDetail => ({
  feed: current,
  building: false,
  products: [
    {
      productId: "prod_tee",
      title: "Linen tee",
      status: "in",
      rows: 2,
      reasons: [],
      warnings: [],
    },
    {
      productId: "prod_bare",
      title: "Bare tee",
      status: "held",
      rows: 0,
      reasons: ["No image: add one to the product"],
      warnings: [],
    },
    {
      productId: "prod_guide",
      title: "Styling guide",
      status: "excluded",
      rows: 0,
      reasons: ["Digital: the feed leaves digital products out"],
      warnings: [],
    },
  ],
  // The rows in the destination's own words, as the server writes them.
  preview: ["M", "L"].map((size) => ({
    [feedIdField(current.destination)]: `TEE-${size}`,
    item_group_id: "prod_tee",
    title:
      current.titleTemplate === "{product}"
        ? "Linen tee"
        : `Linen tee, ${size}`,
    price: "25.00 GBP",
    availability: current.destination === "google" ? "in_stock" : "in stock",
    size,
    image_link: "/site/desk.webp",
  })),
  fetches: [],
});

const bare: FeedProduct = {
  productId: "prod_bare",
  title: "Bare tee",
  kind: "physical",
  variants: [{ id: "var_bare", title: "One size", feedId: "BARE-1" }],
  inherited: "212",
  details: {
    brand: "",
    condition: "new",
    gender: "",
    ageGroup: "",
    googleCategory: "",
    allowDigital: false,
    titleTemplate: "",
    descriptionTemplate: "",
    identifiers: {},
  },
};

type Sent = { method: string; path: string; body: unknown };

/** The feeds' admin API as the stub keeps it. */
async function stubFeeds(
  page: BrowserPage,
  {
    start = [] as Feed[],
    connected = status(),
    merchant = merchantOff,
    others = [platformStatus("pinterest"), platformStatus("tiktok")],
  } = {},
) {
  const sent: Sent[] = [];
  let feeds = start;
  let meta = connected;
  let platforms = others;
  const record = (route: Route) => {
    const request = route.request();
    if (request.method() !== "GET")
      sent.push({
        method: request.method(),
        path: new URL(request.url()).pathname,
        body: request.postDataJSON(),
      });
    return request;
  };
  await page.route("**/api/admin/store/feeds", (route) => {
    const request = record(route);
    if (request.method() === "POST") {
      const body = request.postDataJSON() as {
        name: string;
        destination: FeedDestination;
      };
      const made = feed({
        name: body.name,
        destination: body.destination,
        urls: urlsOf(body.destination),
      });
      feeds = [...feeds, made];
      return route.fulfill({ status: 201, json: made });
    }
    return route.fulfill({ json: { feeds, meta, merchant } });
  });
  await page.route("**/api/admin/store/feeds/feed_1", (route) => {
    const request = record(route);
    const current = feeds.find((each) => each.id === "feed_1") ?? feed();
    if (request.method() === "PUT") {
      const next = {
        ...current,
        ...(request.postDataJSON() as Partial<Feed>),
        updatedAt: new Date().toISOString(),
      };
      feeds = feeds.map((each) => (each.id === next.id ? next : each));
      return route.fulfill({ json: next });
    }
    return route.fulfill({ json: detailOf(current) });
  });
  await page.route("**/api/admin/store/feeds/feed_1/push", (route) => {
    record(route);
    feeds = feeds.map((each) =>
      each.id === "feed_1"
        ? { ...each, pushHold: null, pushStatus: "Sending…" }
        : each,
    );
    return route.fulfill({
      json: feeds.find((each) => each.id === "feed_1"),
    });
  });
  await page.route("**/api/admin/store/meta/resume", (route) => {
    record(route);
    meta = { ...meta, paused: null };
    return route.fulfill({ json: meta });
  });
  await page.route("**/api/admin/store/meta/platforms/**", (route) => {
    const request = record(route);
    const [, platform, resume] =
      /platforms\/(\w+)(\/resume)?$/.exec(new URL(request.url()).pathname) ??
      [];
    platforms = platforms.map((each) =>
      each.platform !== platform
        ? each
        : resume
          ? { ...each, paused: null }
          : {
              ...each,
              ...(request.postDataJSON() as { testEventCode: string }),
            },
    );
    return route.fulfill({
      json: platforms.find((each) => each.platform === platform),
    });
  });
  await page.route("**/api/admin/store/feed-products/prod_bare", (route) => {
    const request = record(route);
    if (request.method() === "PUT")
      return route.fulfill({
        json: { ...bare, details: request.postDataJSON() },
      });
    return route.fulfill({ json: bare });
  });
  await page.route("**/api/admin/store/feed-categories", (route) => {
    record(route);
    return route.fulfill({
      json: {
        categories: [
          {
            categoryId: "cat_tops",
            title: "Tops",
            parentId: null,
            googleCategory: "212",
          },
        ],
      },
    });
  });
  await page.route("**/api/admin/store/meta", (route) => {
    const request = record(route);
    if (request.method() === "PUT") {
      meta = { ...meta, ...(request.postDataJSON() as Partial<MetaStatus>) };
      return route.fulfill({ json: meta });
    }
    const events: MetaEvents = {
      status: meta,
      counts: { queued: 0, sent: 1, failed: 0 },
      platforms,
      events: [
        {
          id: "mev_2",
          platform: "tiktok",
          eventName: "Purchase",
          eventId: "fedcba9876543210",
          status: "queued",
          attempts: 0,
          lastError: null,
          test: false,
          contentIds: ["TEE-M"],
          value: 50,
          currency: "GBP",
          createdAt: now,
          sentAt: null,
        },
        {
          id: "mev_1",
          platform: "meta",
          eventName: "AddToCart",
          eventId: "0123456789abcdef",
          status: "sent",
          attempts: 1,
          lastError: null,
          test: false,
          contentIds: ["TEE-M"],
          value: 25,
          currency: "GBP",
          createdAt: now,
          sentAt: now,
        },
      ],
    };
    return route.fulfill({ json: events });
  });
  return { sent };
}

test("a first feed: made from the empty state, a held product fixed, and the builder saved", async ({
  page,
}) => {
  await signedIn(page, "admin");
  const { sent } = await stubFeeds(page);
  await page.goto("/admin/store/feeds");
  await expect(
    page.getByRole("navigation", { name: "Store" }).getByRole("link", {
      name: "Feeds",
    }),
  ).toHaveAttribute("aria-current", "page");
  await expect(
    page.getByRole("heading", {
      name: "Put your products on Meta, Google, Pinterest and TikTok",
    }),
  ).toBeVisible();
  // Meta isn't connected: the variables to set, by name.
  await expect(page.getByText("Meta isn't connected yet")).toBeVisible();
  await expect(page.getByText(/META_DATASET_ID/)).toBeVisible();

  await page.getByRole("button", { name: "New feed" }).last().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Name")).toHaveValue("Meta catalogue");
  await dialog.getByRole("button", { name: "Make feed" }).click();
  await expect(page).toHaveURL(/\/admin\/store\/feeds\/feed_1$/);
  expect(sent[0]).toEqual({
    method: "POST",
    path: "/api/admin/store/feeds",
    body: { name: "Meta catalogue", destination: "meta" },
  });

  // The addresses to paste, the first rows as Meta reads them, and why a
  // product is held back.
  await expect(page.getByLabel("XML address")).toHaveValue(/\.xml$/);
  await expect(page.getByRole("cell", { name: "TEE-M" })).toBeVisible();
  await expect(page.getByText("Some products are held back")).toBeVisible();
  await expect(
    page.getByText("No image: add one to the product"),
  ).toBeVisible();
  await page.getByRole("radio", { name: /Left out/ }).click();
  await expect(page.getByText("Styling guide")).toBeVisible();
  await page.getByRole("radio", { name: /Held back/ }).click();

  // Feed details: a bad barcode is refused, a good one saved.
  await page.getByRole("button", { name: "Feed details" }).click();
  const details = page.getByRole("dialog");
  await expect(details.getByLabel("Google product category")).toHaveAttribute(
    "placeholder",
    "212 (from its category)",
  );
  await details.getByLabel("GTIN for One size").fill("123");
  await details.getByRole("button", { name: "Save" }).click();
  await expect(
    details.getByText("A GTIN is 8, 12, 13 or 14 digits"),
  ).toBeVisible();
  await details.getByLabel("GTIN for One size").fill("5012345678900");
  await details.getByLabel("Brand").fill("Linen & Co");
  await details.getByRole("button", { name: "Save" }).click();
  await expect(details).toBeHidden();
  expect(sent.at(-1)).toMatchObject({
    method: "PUT",
    path: "/api/admin/store/feed-products/prod_bare",
    body: {
      brand: "Linen & Co",
      identifiers: { var_bare: { gtin: "5012345678900", mpn: "" } },
    },
  });

  // The builder: a title template and a custom label, saved together.
  await expect(
    page.getByRole("button", { name: "Save and build" }),
  ).toBeDisabled();
  await page.getByLabel("Title", { exact: true }).fill("{product}, {size}");
  await page.getByRole("combobox", { name: "custom_label_0" }).click();
  await page
    .getByRole("option", { name: "The same text on every row" })
    .click();
  // An empty text label can't be saved.
  await expect(
    page.getByRole("button", { name: "Save and build" }),
  ).toBeDisabled();
  await page.getByLabel("custom_label_0 text").fill("Summer");
  // Sending changes needs Meta's catalogue, which isn't connected.
  await expect(
    page.getByRole("switch", { name: /Send changes to Meta/ }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "Save and build" }).click();
  await expect(page.getByRole("cell", { name: "Linen tee, M" })).toBeVisible();
  const saved = sent.at(-1);
  expect(saved?.method).toBe("PUT");
  expect(saved?.path).toBe("/api/admin/store/feeds/feed_1");
  expect(saved?.body).toMatchObject({
    titleTemplate: "{product}, {size}",
    push: false,
  });
  const labels = (saved?.body as Feed | undefined)?.labels ?? [];
  expect(labels).toHaveLength(5);
  expect(labels[0]).toEqual({ source: "text", text: "Summer" });
  expect(await noSideScroll(page)).toBe(true);
});

test("a Google feed: picked when made, its two addresses, Merchant Center's steps, and rows in Google's words", async ({
  page,
}) => {
  await signedIn(page, "admin");
  const { sent } = await stubFeeds(page);
  await page.goto("/admin/store/feeds");
  await page.getByRole("button", { name: "New feed" }).last().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("radio", { name: /Google Merchant Center/ }).click();
  // The name follows the platform until it's typed over.
  await expect(dialog.getByLabel("Name")).toHaveValue("Google Merchant Center");
  expect(await noSideScroll(page)).toBe(true);
  await dialog.getByRole("button", { name: "Make feed" }).click();
  await expect(page).toHaveURL(/\/admin\/store\/feeds\/feed_1$/);
  expect(sent[0]?.body).toEqual({
    name: "Google Merchant Center",
    destination: "google",
  });

  // XML and TSV, never CSV, and how to paste them into Merchant Center.
  await expect(page.getByLabel("XML address")).toHaveValue(/\.xml$/);
  await expect(page.getByLabel("TSV address")).toHaveValue(/\.tsv$/);
  await expect(page.getByLabel("CSV address")).toHaveCount(0);
  await expect(page.getByText("Set it up in Merchant Center")).toBeVisible();
  await expect(
    page.getByText(/Add product source → Add products from a file/),
  ).toBeVisible();
  // Rows as Google reads them; nothing about Meta's catalogue or pixel.
  await expect(page.getByText("as Google reads them")).toBeVisible();
  await expect(
    page.getByRole("cell", { name: "in_stock" }).first(),
  ).toBeVisible();
  await expect(
    page.getByRole("switch", { name: /Send changes to Meta/ }),
  ).toHaveCount(0);
  await expect(page.getByText("Meta isn't connected yet")).toHaveCount(0);
  // Sending to Google waits for the Merchant API's variables.
  await expect(
    page.getByRole("switch", { name: /Send changes to Google/ }),
  ).toBeDisabled();
  await expect(
    page.getByText(/Needs GOOGLE_MERCHANT_ACCOUNT_ID, .* on the server/),
  ).toBeVisible();
  // Digital products never go to Google: the switch says why, and is off.
  const digital = page.getByRole("switch", { name: /Digital products/ });
  await expect(digital).toBeDisabled();
  await expect(digital).not.toBeChecked();
  await expect(
    page.getByText(/Google's Shopping policy doesn't allow digital products/),
  ).toBeVisible();
  expect(await noSideScroll(page)).toBe(true);
});

test("a TikTok feed: a name of its own kept, one CSV address, TikTok's steps and sku_id", async ({
  page,
}) => {
  await signedIn(page, "admin");
  const { sent } = await stubFeeds(page);
  await page.goto("/admin/store/feeds");
  await page.getByRole("button", { name: "New feed" }).last().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("radio", { name: /TikTok/ }).click();
  await expect(dialog.getByLabel("Name")).toHaveValue("TikTok catalogue");
  await dialog.getByLabel("Name").fill("Spring on TikTok");
  await dialog.getByRole("radio", { name: /Pinterest/ }).click();
  await expect(dialog.getByLabel("Name")).toHaveValue("Spring on TikTok");
  await dialog.getByRole("radio", { name: /TikTok/ }).click();
  await dialog.getByRole("button", { name: "Make feed" }).click();
  await expect(page).toHaveURL(/\/admin\/store\/feeds\/feed_1$/);
  expect(sent[0]?.body).toEqual({
    name: "Spring on TikTok",
    destination: "tiktok",
  });
  await expect(page.getByLabel("CSV address")).toHaveValue(/\.csv$/);
  await expect(page.getByLabel("XML address")).toHaveCount(0);
  await expect(page.getByText("Set it up in TikTok's catalogue")).toBeVisible();
  await expect(page.getByText(/Data Feed Schedule/)).toBeVisible();
  await expect(
    page.getByRole("columnheader", { name: "sku_id" }),
  ).toBeVisible();
  await expect(page.getByRole("cell", { name: "TEE-M" })).toBeVisible();
  await expect(
    page.getByText(/TikTok doesn't say whether its catalogue takes digital/),
  ).toBeVisible();
  await expect(
    page.getByRole("switch", { name: /Digital products/ }),
  ).toBeEnabled();
  // The list says where each feed goes.
  await page.getByRole("link", { name: "All feeds" }).click();
  await expect(
    page
      .getByRole("row", { name: /Spring on TikTok/ })
      .getByText("TikTok", { exact: true }),
  ).toBeVisible();
  expect(await noSideScroll(page)).toBe(true);
});

test("a push held back: Meta's catalogue says why, and an admin sends it", async ({
  page,
}) => {
  await signedIn(page, "admin");
  const { sent } = await stubFeeds(page, {
    start: [
      feed({
        push: true,
        pushHold: { kind: "archive", archive: 30, of: 100 },
        pushStatus: "Held: this would archive 30 of the 100 rows Meta shows.",
      }),
    ],
    connected: status({ catalog: true, events: true, missing: [] }),
  });
  await page.goto("/admin/store/feeds/feed_1");
  await expect(
    page.getByText("This would archive 30 of the 100 rows Meta shows"),
  ).toBeVisible();
  // Said once: the switch's line points to it rather than repeating it.
  await expect(page.getByText("Sending waits for you.")).toBeVisible();
  await expect(page.getByText(/^Held: /)).toHaveCount(0);
  await page.getByRole("button", { name: "Archive and send" }).click();
  await page.getByRole("button", { name: "Archive 30 and send" }).click();
  await expect
    .poll(() => sent.at(-1))
    .toEqual({
      method: "POST",
      path: "/api/admin/store/feeds/feed_1/push",
      body: {},
    });
  await expect(
    page.getByText("This would archive 30 of the 100 rows Meta shows"),
  ).toHaveCount(0);
  expect(await noSideScroll(page)).toBe(true);
});

test("Events: Meta waits for the banner to ask, and a refused token pauses sending", async ({
  page,
}) => {
  await signedIn(page, "admin");
  const { sent } = await stubFeeds(page, {
    start: [feed()],
    connected: status({
      events: true,
      missing: [],
      consentMode: "notice",
      paused: {
        until: "2026-12-02T16:00:00.000Z",
        reason: "Error validating access token (190)",
      },
    }),
  });
  await page.goto("/admin/store/feeds/events");
  await expect(
    page.getByText(
      "The ad platforms stay off until the cookie banner asks for consent",
    ),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Cookie banner settings" }),
  ).toHaveAttribute("href", "/admin/site/cookies");
  await expect(
    page.getByText("Meta refused the token, so sending to Meta is paused"),
  ).toBeVisible();
  await expect(
    page.getByText(/Error validating access token \(190\)/),
  ).toBeVisible();
  await page.getByRole("button", { name: "Try again now" }).click();
  await expect(
    page.getByText("Meta refused the token, so sending to Meta is paused"),
  ).toHaveCount(0);
  expect(sent.at(-1)?.path).toBe("/api/admin/store/meta/resume");
  expect(await noSideScroll(page)).toBe(true);
});

test("Events: what's connected, the variables still to set, a test code and the last events", async ({
  page,
}) => {
  await signedIn(page, "admin");
  const { sent } = await stubFeeds(page, { start: [feed()] });
  await page.goto("/admin/store/feeds");
  await page.getByRole("link", { name: "Ad platforms' events" }).click();
  await expect(page).toHaveURL(/\/admin\/store\/feeds\/events$/);
  await expect(
    page.getByText(
      "The ad platforms stay off until the cookie banner asks for consent",
    ),
  ).toHaveCount(0);
  await expect(page.getByText("Pixel: off")).toBeVisible();
  await expect(page.getByText("Conversions API: off")).toBeVisible();
  await expect(page.getByText("META_CAPI_ACCESS_TOKEN").first()).toBeVisible();
  await expect(page.getByRole("cell", { name: "AddToCart" })).toBeVisible();

  await page.getByLabel(/^Test event code/).fill("TEST 1");
  await expect(
    page.getByText("Paste the code from Events Manager"),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Save", exact: true }),
  ).toBeDisabled();
  await page.getByLabel(/^Test event code/).fill("TEST12345");
  await page.getByRole("switch", { name: /Limited Data Use/ }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect
    .poll(() => sent.at(-1)?.body)
    .toEqual({
      testEventCode: "TEST12345",
      limitedDataUse: true,
    });
  expect(await noSideScroll(page)).toBe(true);
});

test("Events: Pinterest's test mode, TikTok's test code and paused token, and every platform's rows", async ({
  page,
}) => {
  await signedIn(page, "admin");
  const { sent } = await stubFeeds(page, {
    start: [feed()],
    others: [
      platformStatus("pinterest", {
        connected: true,
        missing: [],
        counts: { queued: 0, sent: 4, failed: 1 },
      }),
      platformStatus("tiktok", {
        connected: true,
        missing: [],
        paused: {
          until: "2026-12-02T16:00:00.000Z",
          reason: "Access token is invalid (40105)",
        },
        counts: { queued: 1, sent: 0, failed: 0 },
      }),
    ],
  });
  await page.goto("/admin/store/feeds/events");
  // Every platform's counts, together: Meta's 1 sent and Pinterest's 4.
  await expect(page.getByText("4 sent, 0 waiting, 1 failed")).toBeVisible();
  await expect(page.getByText("Server events: on")).toHaveCount(2);
  await expect(page.getByRole("cell", { name: "TikTok" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "Purchase" })).toBeVisible();

  // TikTok refused its token: Meta and Pinterest keep sending.
  await expect(
    page.getByText("TikTok refused the token, so sending to TikTok is paused"),
  ).toBeVisible();
  await expect(page.getByText("TIKTOK_EVENTS_ACCESS_TOKEN")).toBeVisible();
  await page.getByRole("button", { name: "Try again now" }).click();
  await expect(
    page.getByText("TikTok refused the token, so sending to TikTok is paused"),
  ).toHaveCount(0);
  expect(sent.at(-1)?.path).toBe(
    "/api/admin/store/meta/platforms/tiktok/resume",
  );

  // Pinterest's test mode is a switch; TikTok's is the code it gives.
  await page.getByRole("switch", { name: /Test mode/ }).click();
  await expect
    .poll(() => sent.at(-1))
    .toEqual({
      method: "PUT",
      path: "/api/admin/store/meta/platforms/pinterest",
      body: { testEventCode: "test" },
    });
  await expect(page.getByRole("switch", { name: /Test mode/ })).toBeChecked();
  const code = page.getByRole("textbox", {
    name: /^TikTok's test event code/,
  });
  const save = page.getByRole("button", {
    name: "Save TikTok's test event code",
  });
  await code.fill("TEST 1");
  await expect(save).toBeDisabled();
  await code.fill("TEST98765");
  await save.click();
  await expect
    .poll(() => sent.at(-1))
    .toEqual({
      method: "PUT",
      path: "/api/admin/store/meta/platforms/tiktok",
      body: { testEventCode: "TEST98765" },
    });
  expect(await noSideScroll(page)).toBe(true);
});

test("a Google feed sends its changes through the Merchant API once it's connected", async ({
  page,
}) => {
  await signedIn(page, "admin");
  const google = (changes: Partial<Feed> = {}) =>
    feed({
      name: "Google Merchant Center",
      destination: "google",
      urls: urlsOf("google"),
      ...changes,
    });
  const { sent } = await stubFeeds(page, {
    start: [google()],
    merchant: { connected: true, missing: [] },
  });
  await page.goto("/admin/store/feeds/feed_1");
  await expect(page.getByText("Google's Merchant API")).toBeVisible();
  await expect(
    page.getByText(/take the scheduled fetch of this address out/),
  ).toBeVisible();
  await page.getByRole("switch", { name: /Send changes to Google/ }).click();
  await page.getByRole("button", { name: "Save and build" }).click();
  await expect.poll(() => sent.at(-1)?.body).toMatchObject({ push: true });
  expect(await noSideScroll(page)).toBe(true);
});

test("a Google push held back names Merchant Center, and an admin sends it", async ({
  page,
}) => {
  await signedIn(page, "admin");
  const { sent } = await stubFeeds(page, {
    start: [
      feed({
        name: "Google Merchant Center",
        destination: "google",
        urls: urlsOf("google"),
        push: true,
        pushHold: { kind: "archive", archive: 30, of: 100 },
        pushStatus: "Held: this would remove 30 of the 100 rows Google has.",
      }),
    ],
    merchant: { connected: true, missing: [] },
  });
  await page.goto("/admin/store/feeds/feed_1");
  await expect(
    page.getByText("This would remove 30 of the 100 rows Google has"),
  ).toBeVisible();
  await page.getByRole("button", { name: "Remove and send" }).click();
  await expect(
    page.getByText("Remove 30 rows from Merchant Center?"),
  ).toBeVisible();
  await page.getByRole("button", { name: "Remove 30 and send" }).click();
  await expect
    .poll(() => sent.at(-1)?.path)
    .toBe("/api/admin/store/feeds/feed_1/push");
  await expect(
    page.getByText("This would remove 30 of the 100 rows Google has"),
  ).toHaveCount(0);
});

test("a viewer reads a feed without changing it or seeing its address", async ({
  page,
}) => {
  await signedIn(page, "viewer");
  // The server masks the token for anyone but an admin.
  await stubFeeds(page, {
    start: [
      feed({
        urls: {
          xml: "https://shop.example/feeds/feed_1/••••••••.xml",
          csv: "https://shop.example/feeds/feed_1/••••••••.csv",
          hidden: true,
        },
      }),
    ],
  });
  await page.goto("/admin/store/feeds");
  await expect(
    page.getByRole("link", { name: "Meta catalogue" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "New feed" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Copy address" })).toHaveCount(
    0,
  );
  await page.getByRole("link", { name: "Meta catalogue" }).click();
  await expect(page.getByLabel("Name")).toBeDisabled();
  await expect(
    page.getByText("Only admins can see a feed's private address"),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Copy XML" })).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Save and build" }),
  ).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Delete" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "New address" })).toHaveCount(
    0,
  );
  await expect(page.getByRole("button", { name: "Feed details" })).toHaveCount(
    0,
  );
});

// --- The pixel ---------------------------------------------------------------

async function site(
  page: BrowserPage,
  {
    role,
    mode = "opt-in",
  }: { role?: "admin" | "user"; mode?: SiteConsentInput["mode"] } = {},
) {
  const consent: SiteConsentInput = {
    mode,
    regional: false,
    text: "",
    policyUrl: "/privacy",
  };
  const loads: string[] = [];
  page.on("request", (request) => {
    if (request.url().startsWith("https://connect.facebook.net/"))
      loads.push(request.url());
  });
  await page.route("https://connect.facebook.net/**", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: "window.fbeventsRan = (window.fbeventsRan || 0) + 1;",
    }),
  );
  await page.route(
    (url) => url.pathname === "/pricing",
    async (route) => {
      if (route.request().resourceType() !== "document")
        return route.fallback();
      const response = await route.fetch();
      const html = (await response.text()).replace(
        "</head>",
        `<meta name="site-consent" content="${mode}"></head>`,
      );
      return route.fulfill({ response, body: html });
    },
  );
  await stubShell(page);
  await page.route("**/api/auth/get-session*", (route) =>
    role
      ? route.fulfill({ json: session(role) })
      : route.fulfill({ contentType: "application/json", body: "null" }),
  );
  await page.route("**/api/events", (route) => route.fulfill({ status: 204 }));
  await page.route("**/api/experiments/assign", (route) =>
    route.fulfill({ json: { assignments: {} } }),
  );
  await page.route("**/api/store/meta/pixel", (route) =>
    route.fulfill({
      json: {
        pixelId: "1234567890123",
        limitedDataUse: true,
        serverEvents: true,
      },
    }),
  );
  await page.route("**/api/site/consent", async (route) => {
    if (route.request().method() === "POST") {
      const body = route.request().postDataJSON() as { choice: string };
      await page.context().addCookies([
        {
          name: "site_consent",
          value: body.choice,
          url: new URL(page.url()).origin,
        },
      ]);
      return route.fulfill({ status: 204 });
    }
    return route.fulfill({
      json: { mode, regional: false, required: mode !== "off" },
    });
  });
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) =>
      route.fulfill({
        json: {
          page: {
            slug: "pricing",
            title: "Pricing",
            description: "Pricing",
            content: starterPageContent("Pricing"),
            publishedAt: now,
          },
          header: null,
          footer: null,
          code: { siteHead: "", siteBodyEnd: "", pageHead: "" },
          site: {
            name: "Starter",
            shareImage: "",
            googleVerification: "",
            consent,
          },
        },
      }),
  );
  return { loads };
}

const fbqCalls = (page: BrowserPage) =>
  page.evaluate(
    () =>
      (window as { fbq?: { queue: unknown[] } }).fbq?.queue.map((call) =>
        JSON.stringify(call),
      ) ?? null,
  );

const clickIdCookies = async (page: BrowserPage) =>
  (await page.context().cookies())
    .filter((cookie) => ["_epik", "_ttclid"].includes(cookie.name))
    .map((cookie) => `${cookie.name}=${cookie.value}`)
    .sort();

test("Meta's pixel loads only after a yes, with Limited Data Use, and sends the page view", async ({
  page,
}) => {
  const { loads } = await site(page);
  // From a Pinterest or TikTok ad: their click ids wait for the yes too.
  await page.goto("/pricing?epik=dj0yJnU9abc&ttclid=E.C.P.tt456");
  const banner = page.getByRole("region", { name: "Cookies" });
  await expect(banner).toBeVisible();
  await expect(
    page.getByRole("heading", { level: 1, name: "Pricing" }),
  ).toBeVisible();
  await page.waitForTimeout(300);
  expect(loads).toEqual([]);
  expect(await fbqCalls(page)).toBeNull();
  expect(await clickIdCookies(page)).toEqual([]);

  await banner.getByRole("button", { name: "Accept" }).click();
  await expect.poll(() => loads.length).toBe(1);
  await expect
    .poll(() => clickIdCookies(page))
    .toEqual(["_epik=dj0yJnU9abc", "_ttclid=E.C.P.tt456"]);
  await expect
    .poll(() => fbqCalls(page))
    .toEqual([
      JSON.stringify(["set", "autoConfig", false, "1234567890123"]),
      JSON.stringify(["dataProcessingOptions", ["LDU"], 0, 0]),
      JSON.stringify(["init", "1234567890123"]),
      JSON.stringify(["track", "PageView"]),
    ]);
});

test("with the banner off, Meta's pixel never loads", async ({ page }) => {
  const off = await site(page, { mode: "off" });
  await page.goto("/pricing");
  await expect(
    page.getByRole("heading", { level: 1, name: "Pricing" }),
  ).toBeVisible();
  await expect(page.getByRole("region", { name: "Cookies" })).toHaveCount(0);
  await page.waitForTimeout(500);
  expect(off.loads).toEqual([]);
  expect(await fbqCalls(page)).toBeNull();
});

test("with only a notice, Meta's pixel never loads, even once it's seen", async ({
  page,
}) => {
  const notice = await site(page, { mode: "notice" });
  await page.goto("/pricing");
  const banner = page.getByRole("region", { name: "Cookies" });
  await expect(banner).toContainText("We use cookies");
  await page.waitForTimeout(300);
  await banner.getByRole("button", { name: "OK" }).click();
  await expect(banner).toBeHidden();
  await page.reload();
  await expect(
    page.getByRole("heading", { level: 1, name: "Pricing" }),
  ).toBeVisible();
  await page.waitForTimeout(500);
  expect(notice.loads).toEqual([]);
  expect(await fbqCalls(page)).toBeNull();
});

test("the site's own staff never load the pixel, even after a yes", async ({
  page,
}) => {
  const { loads } = await site(page, { role: "admin" });
  await page.goto("/pricing?epik=dj0yJnU9abc");
  const banner = page.getByRole("region", { name: "Cookies" });
  await banner.getByRole("button", { name: "Accept" }).click();
  await expect(banner).toBeHidden();
  await page.waitForTimeout(500);
  expect(loads).toEqual([]);
  expect(await fbqCalls(page)).toBeNull();
  expect(await clickIdCookies(page)).toEqual([]);
});
