import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import {
  emptyFeedLabels,
  type FeedProductDetails,
  feedItemId,
  feedRulesSchema,
  metaTrackSchema,
} from "@repo/contracts";
import {
  buildFeed,
  type Catalogue,
  type CatalogueProduct,
  campaignOf,
  csvCell,
  escapeXml,
  type FeedConfig,
  feedFiles,
  metaPrice,
  noDetails,
  renderTemplate,
  toCsv,
  toTsv,
  toXml,
  tsvCell,
} from "../../src/modules/feeds/build.js";
import {
  destinations,
  gtinChecks,
} from "../../src/modules/feeds/destinations.js";
import {
  fbcFrom,
  hashEmail,
  hashPhone,
  orderContentsOf,
  sitePage,
  userData,
} from "../../src/modules/feeds/events.js";
import {
  batchStatusOf,
  createMetaGraph,
  MetaGraphError,
  metaErrorKind,
  missingMetaSettings,
} from "../../src/modules/feeds/meta.js";
import {
  parseCsv,
  parseTsv,
  previewRows,
} from "../../src/modules/feeds/service.js";

const sha = (text: string) => createHash("sha256").update(text).digest("hex");

function tee(changes: Partial<CatalogueProduct> = {}): CatalogueProduct {
  return {
    id: "prod_tee",
    slug: "default-alive-tee",
    title: "Default alive tee",
    description: "A **heavy** cotton tee. [Care guide](/care)",
    status: "active",
    kind: "physical",
    media: [
      { src: "/media/tee/original.webp", alt: "Tee" },
      { src: "https://cdn.example.com/back,1.webp", alt: "Back" },
    ],
    price: 2500,
    compareAtPrice: null,
    tags: ["season:summer", "cotton"],
    options: [
      { name: "Colour", values: ["Bone", "Ink"] },
      { name: "Size", values: ["M", "L"] },
    ],
    trackStock: true,
    sellWhenOut: false,
    variants: [
      {
        id: "var_bone_m",
        sku: "TEE-BONE-M",
        options: ["Bone", "M"],
        price: null,
        compareAtPrice: 3000,
        stock: 4,
        image: null,
        available: true,
      },
      {
        id: "var_ink_l",
        sku: "",
        options: ["Ink", "L"],
        price: 2700,
        compareAtPrice: null,
        stock: 0,
        image: "/media/ink/original.webp",
        available: true,
      },
    ],
    categoryIds: ["cat_tees"],
    ...changes,
  };
}

/** One of the tee's variants (M or L), to build another from. */
function teeVariant(index: number) {
  const variant = tee().variants[index];
  assert.ok(variant);
  return variant;
}

function catalogue(
  products: CatalogueProduct[],
  details: Record<string, Partial<FeedProductDetails>> = {},
): Catalogue {
  return {
    products,
    categories: new Map([
      [
        "cat_clothing",
        {
          id: "cat_clothing",
          title: "Clothing",
          parentId: null,
          googleCategory: "Apparel & Accessories > Clothing",
        },
      ],
      [
        "cat_tees",
        {
          id: "cat_tees",
          title: "Tees",
          parentId: "cat_clothing",
          googleCategory: "",
        },
      ],
    ]),
    details: new Map(
      Object.entries(details).map(([id, value]) => [
        id,
        { ...noDetails, ...value },
      ]),
    ),
    currency: "GBP",
    siteName: "Alive Goods",
    origin: "https://shop.example.com",
    sales: new Map([[30, new Map([["prod_tee", 12]])]]),
  };
}

function feed(changes: Partial<FeedConfig> = {}): FeedConfig {
  return {
    id: "feed_1",
    name: "Meta: summer",
    destination: "meta",
    rules: feedRulesSchema.parse({}),
    titleTemplate: "{product}",
    descriptionTemplate: "{description}",
    labels: emptyFeedLabels,
    ...changes,
  };
}

test("titles from a template: the PRD's example and empty placeholders", () => {
  const values = { product: "Default alive tee", colour: "Bone", size: "M" };
  assert.equal(
    renderTemplate("{product}, {colour}, {size}", values),
    "Default alive tee, Bone, M",
  );
  // Case doesn't matter; an empty one drops out with its comma.
  assert.equal(
    renderTemplate("{Product}, {COLOUR}, {material}, {size}", values),
    "Default alive tee, Bone, M",
  );
  assert.equal(
    renderTemplate("{brand} {product}", values),
    "Default alive tee",
  );
  assert.equal(renderTemplate("{size} | {product}", { product: "Tee" }), "Tee");
});

test("one row per variant with every field Meta asks for", () => {
  const built = buildFeed(
    feed({ titleTemplate: "{product}, {colour}, {size}" }),
    catalogue([tee()]),
  );
  assert.equal(built.rows.length, 2);
  const [bone, ink] = built.rows;
  assert.ok(bone && ink);
  // The id is the SKU, else the variant's id; both share the product's group.
  assert.equal(bone.id, "TEE-BONE-M");
  assert.equal(ink.id, "var_ink_l");
  assert.equal(feedItemId({ sku: " ", id: "var_x" }), "var_x");
  assert.equal(bone.item_group_id, "prod_tee");
  assert.equal(ink.item_group_id, "prod_tee");
  assert.equal(bone.title, "Default alive tee, Bone, M");
  assert.equal(bone.description, "A heavy cotton tee. Care guide");
  // A "was" price goes as price, the selling price as sale_price.
  assert.equal(bone.price, "30.00 GBP");
  assert.equal(bone.sale_price, "25.00 GBP");
  assert.equal(ink.price, "27.00 GBP");
  assert.equal(ink.sale_price, undefined);
  // Stock decides availability; a sold-out variant still goes.
  assert.equal(bone.availability, "in stock");
  assert.equal(ink.availability, "out of stock");
  assert.equal(bone.status, "active");
  // The link lands on the variant, tagged for Analytics' sources.
  const link = new URL(bone.link ?? "");
  assert.equal(
    link.origin + link.pathname,
    "https://shop.example.com/products/default-alive-tee",
  );
  assert.equal(link.searchParams.get("variant"), "var_bone_m");
  assert.equal(link.searchParams.get("utm_source"), "meta");
  assert.equal(link.searchParams.get("utm_medium"), "catalog");
  assert.equal(link.searchParams.get("utm_campaign"), "meta-summer");
  // The variant's own image first; the others after, commas escaped.
  assert.equal(
    bone.image_link,
    "https://shop.example.com/media/tee/original.webp",
  );
  assert.equal(
    ink.image_link,
    "https://shop.example.com/media/ink/original.webp",
  );
  assert.match(bone.additional_image_link ?? "", /back%2C1\.webp/);
  assert.equal(bone.brand, "Alive Goods");
  assert.equal(bone.condition, "new");
  assert.equal(bone.color, "Bone");
  assert.equal(bone.size, "M");
  // Inherited from the parent category; the trail as product_type.
  assert.equal(
    bone.google_product_category,
    "Apparel & Accessories > Clothing",
  );
  assert.equal(bone.product_type, "Clothing > Tees");
  assert.equal(bone.identifier_exists, "no");
  assert.deepEqual(built.counts, { rows: 2, held: 0, excluded: 0 });
  assert.equal(built.report[0]?.status, "in");
});

test("bad rows are held back with reasons and the rest still go", () => {
  const noImage = tee({
    id: "prod_bare",
    slug: "bare",
    title: "Bare",
    media: [],
    variants: [{ ...teeVariant(0), id: "var_bare", sku: "BARE", image: null }],
  });
  const free = tee({
    id: "prod_free",
    slug: "free",
    title: "Free",
    price: 0,
    variants: [{ ...teeVariant(1), id: "var_free", sku: "FREE", price: 0 }],
  });
  const broken = tee({
    id: "prod_broken",
    slug: "broken",
    title: "Broken",
    media: [{ src: "javascript:alert(1)", alt: "" }],
    variants: [
      { ...teeVariant(1), id: "var_broken", sku: "BROKEN", image: null },
    ],
  });
  const twin = tee({
    id: "prod_twin",
    slug: "twin",
    title: "Twin",
    variants: [{ ...teeVariant(0), id: "var_twin" }],
  });
  const built = buildFeed(
    feed(),
    catalogue([tee(), noImage, free, broken, twin]),
  );
  const report = new Map(built.report.map((each) => [each.productId, each]));
  assert.equal(report.get("prod_bare")?.status, "held");
  assert.match(report.get("prod_bare")?.reasons.join() ?? "", /No image/);
  assert.match(report.get("prod_free")?.reasons.join() ?? "", /Price is zero/);
  assert.match(
    report.get("prod_broken")?.reasons.join() ?? "",
    /Broken image address/,
  );
  // Two variants with one SKU: that id goes for neither; the tee's other
  // variant still goes, the held one noted.
  assert.equal(report.get("prod_twin")?.status, "held");
  assert.match(
    report.get("prod_twin")?.reasons.join() ?? "",
    /same SKU \(TEE-BONE-M\)/,
  );
  assert.equal(report.get("prod_tee")?.status, "in");
  assert.match(
    report.get("prod_tee")?.warnings.join() ?? "",
    /Held back: Bone, M: Another variant/,
  );
  assert.deepEqual(
    built.rows.map((row) => row.id),
    ["var_ink_l"],
  );
  assert.equal(built.counts.held, 4);
});

test("rules: drafts, digital opt-in, categories, tags, stock and price", () => {
  const ebook = tee({
    id: "prod_ebook",
    slug: "ebook",
    title: "Ebook",
    kind: "digital",
    trackStock: false,
    options: [],
    variants: [
      { ...teeVariant(1), id: "var_ebook", sku: "EBOOK", options: [] },
    ],
    categoryIds: [],
  });
  const draft = tee({ id: "prod_draft", slug: "draft", status: "draft" });
  const archived = tee({
    id: "prod_old",
    slug: "old",
    status: "archived",
    variants: [{ ...teeVariant(0), id: "var_old", sku: "OLD" }],
  });
  const all = [tee(), ebook, draft, archived];
  const plain = buildFeed(feed(), catalogue(all));
  const status = (built: typeof plain, id: string) =>
    built.report.find((each) => each.productId === id);
  // Digital stays out by default, saying why; drafts aren't on sale.
  assert.equal(status(plain, "prod_ebook")?.status, "excluded");
  assert.match(
    status(plain, "prod_ebook")?.reasons[0] ?? "",
    /Digital: left out/,
  );
  assert.match(status(plain, "prod_draft")?.reasons[0] ?? "", /draft/);
  // Archived goes as archived, not dropped.
  assert.equal(plain.rows.find((row) => row.id === "OLD")?.status, "archived");
  assert.equal(
    plain.rows.find((row) => row.id === "OLD")?.availability,
    "out of stock",
  );
  // Opted in on the product but off in the rules, then on in both.
  const optedIn = catalogue(all, { prod_ebook: { allowDigital: true } });
  assert.match(
    status(buildFeed(feed(), optedIn), "prod_ebook")?.reasons[0] ?? "",
    /off in this feed's rules/,
  );
  const digital = buildFeed(
    feed({ rules: feedRulesSchema.parse({ digital: true }) }),
    optedIn,
  );
  assert.equal(status(digital, "prod_ebook")?.status, "in");
  // A parent category takes in the ones under it; tags must match.
  const inClothing = buildFeed(
    feed({
      rules: feedRulesSchema.parse({
        categories: ["cat_clothing"],
        tags: ["COTTON"],
      }),
    }),
    catalogue([tee()]),
  );
  assert.equal(inClothing.rows.length, 2);
  const otherTag = buildFeed(
    feed({ rules: feedRulesSchema.parse({ tags: ["wool"] }) }),
    catalogue([tee()]),
  );
  assert.match(otherTag.report[0]?.reasons[0] ?? "", /tagged/);
  // In stock only drops the sold-out variant; a price range too.
  const inStock = buildFeed(
    feed({ rules: feedRulesSchema.parse({ inStockOnly: true }) }),
    catalogue([tee()]),
  );
  assert.deepEqual(
    inStock.rows.map((row) => row.id),
    ["TEE-BONE-M"],
  );
  const pricey = buildFeed(
    feed({ rules: feedRulesSchema.parse({ minPrice: 2600 }) }),
    catalogue([tee()]),
  );
  assert.deepEqual(
    pricey.rows.map((row) => row.id),
    ["var_ink_l"],
  );
});

test("product details, labels and identifiers", () => {
  const built = buildFeed(
    feed({
      labels: [
        { source: "text", text: "Spring drop" },
        { source: "category" },
        { source: "tag", prefix: "season:" },
        { source: "price_band", bands: [2000, 2600] },
        { source: "bestseller", top: 5, days: 30 },
      ],
    }),
    catalogue([tee()], {
      prod_tee: {
        brand: "Alive",
        condition: "refurbished",
        gender: "unisex",
        ageGroup: "adult",
        googleCategory: "212",
        titleTemplate: "{brand} {product} ({size})",
        identifiers: { var_bone_m: { gtin: "5012345678900", mpn: "" } },
      },
    }),
  );
  const [bone, ink] = built.rows;
  assert.equal(bone?.title, "Alive Default alive tee (M)");
  assert.equal(bone?.brand, "Alive");
  assert.equal(bone?.condition, "refurbished");
  assert.equal(bone?.gender, "unisex");
  assert.equal(bone?.age_group, "adult");
  assert.equal(bone?.google_product_category, "212");
  assert.equal(bone?.gtin, "5012345678900");
  assert.equal(bone?.identifier_exists, undefined);
  assert.equal(ink?.identifier_exists, "no");
  assert.equal(bone?.custom_label_0, "Spring drop");
  assert.equal(bone?.custom_label_1, "Clothing");
  assert.equal(bone?.custom_label_2, "summer");
  assert.equal(bone?.custom_label_3, "£20 to £26");
  assert.equal(ink?.custom_label_3, "£26 and over");
  assert.equal(bone?.custom_label_4, "bestseller");
});

test("XML and CSV carry any text safely", () => {
  const nasty = tee({
    title: "Tee <b>&</b> \"quotes\", 'apos'\u0001",
    description: "Line one\r\nLine two, with = and \u0007bell",
    options: [],
    variants: [{ ...teeVariant(0), options: [] }],
  });
  const built = buildFeed(feed({ name: "Feed </title>" }), catalogue([nasty]));
  const xml = toXml(built.rows, {
    title: "Feed </title>",
    link: "https://shop.example.com",
    description: "Alive's products",
  });
  assert.match(xml, /^<\?xml version="1.0" encoding="UTF-8"\?>/);
  assert.match(xml, /<title>Feed &lt;\/title&gt;<\/title>/);
  assert.match(
    xml,
    /<g:title>Tee &lt;b&gt;&amp;&lt;\/b&gt; &quot;quotes&quot;, &apos;apos&apos;<\/g:title>/,
  );
  assert.equal(xml.includes("\u0001") || xml.includes("\u0007"), false);
  assert.equal(escapeXml("a\u0000b&"), "ab&amp;");
  assert.equal((xml.match(/<item>/g) ?? []).length, 1);

  const csv = toCsv(built.rows);
  const lines = csv.split("\r\n").filter(Boolean);
  assert.equal(lines.length, 2, "one header, one row: no line breaks inside");
  assert.equal(lines[0]?.split(",")[0], "id");
  const parsed = parseCsv(csv);
  const header = parsed[0] ?? [];
  const row = parsed[1] ?? [];
  assert.equal(row[header.indexOf("title")], "Tee <b>&</b> \"quotes\", 'apos'");
  assert.equal(
    row[header.indexOf("description")],
    "Line one Line two, with = and bell",
  );
  // A spreadsheet never runs a cell as a formula, in any column.
  assert.equal(csvCell("=HYPERLINK(1)"), '" =HYPERLINK(1)"');
  assert.equal(csvCell("-SKU"), '" -SKU"');
  assert.equal(csvCell("+44"), '" +44"');
  assert.equal(csvCell("@sum"), '" @sum"');
  assert.equal(csvCell("SKU-1"), "SKU-1");
  assert.deepEqual(previewRows(csv, 5)[0]?.title, row[header.indexOf("title")]);
  assert.equal(metaPrice(1250, "gbp"), "12.50 GBP");
  assert.equal(metaPrice(1250, "JPY"), "1250 JPY");
  assert.equal(campaignOf({ id: "x", name: "  " }), "x");
});

test("Meta's user data is hashed as Meta asks; ids and clicks aren't", () => {
  assert.equal(hashEmail("  Ada@Example.COM "), sha("ada@example.com"));
  assert.equal(hashPhone("+44 (0)7700 900123"), sha("4407700900123"));
  assert.equal(hashPhone("12"), null);
  const data = userData({
    email: "ada@example.com",
    phone: "+447700900123",
    country: "GB",
    visitorId: "v1",
    ip: "203.0.113.9",
    userAgent: "Mozilla/5.0",
    fbp: "fb.1.1.42",
    fbc: null,
  });
  assert.deepEqual(data.em, [sha("ada@example.com")]);
  assert.deepEqual(data.ph, [sha("447700900123")]);
  assert.deepEqual(data.country, [sha("gb")]);
  assert.deepEqual(data.external_id, [sha("v1")]);
  assert.equal(data.client_ip_address, "203.0.113.9");
  assert.equal(data.fbp, "fb.1.1.42");
  assert.equal(data.fbc, undefined);
  assert.equal(
    fbcFrom("https://shop.example.com/p?fbclid=AbC_1", new Date(1000)),
    "fb.1.1000.AbC_1",
  );
  assert.equal(fbcFrom("https://shop.example.com/p", new Date()), null);
  // The browser can't ask for a Purchase.
  assert.equal(
    metaTrackSchema.safeParse({
      name: "Purchase",
      eventId: "abcdefgh",
      pageUrl: "/",
    }).success,
    false,
  );
});

test("only the site's own pages go to Meta as where an event happened", () => {
  const origin = "https://shop.example.com";
  assert.equal(
    sitePage("https://shop.example.com/p/tee?fbclid=abc", origin),
    "https://shop.example.com/p/tee?fbclid=abc",
  );
  assert.equal(sitePage("https://evil.example/p/tee", origin), null);
  assert.equal(sitePage("http://shop.example.com/p/tee", origin), null);
  assert.equal(sitePage("not a url", origin), null);
  assert.equal(sitePage("https://shop.example.com/", undefined), null);
  assert.equal(sitePage(null, origin), null);
});

test("what kind of no Meta gave", () => {
  const kind = (status: number, code: number | null, subcode?: number) =>
    metaErrorKind({ status, code, subcode });
  // The token: wrong, expired, or missing a permission.
  assert.equal(kind(400, 190), "auth");
  assert.equal(kind(400, 102), "auth");
  assert.equal(kind(403, 10), "auth");
  assert.equal(kind(403, 200), "auth");
  assert.equal(kind(403, 299), "auth");
  assert.equal(kind(401, null), "auth");
  // An id the token can't reach.
  assert.equal(kind(400, 100, 33), "auth");
  // One bad event in a batch.
  assert.equal(kind(400, 100), "event");
  // Later may work.
  assert.equal(kind(400, 17), "transient");
  assert.equal(kind(400, 80014), "transient");
  assert.equal(kind(503, null), "transient");
  assert.equal(kind(429, null), "transient");
  assert.equal(
    metaErrorKind({ status: 400, code: 1234, transient: true }),
    "transient",
  );
  assert.equal(kind(400, 1234), "permanent");
});

test("a catalogue batch's status, read defensively", () => {
  const waiting = { done: false, errors: [], errorCount: 0, warningCount: 0 };
  assert.deepEqual(batchStatusOf(undefined), waiting);
  assert.deepEqual(batchStatusOf([]), waiting);
  assert.deepEqual(batchStatusOf([{ status: "started" }]), waiting);
  assert.deepEqual(
    batchStatusOf([
      {
        status: "finished",
        errors_total_count: 3,
        warnings_total_count: 1,
        errors: [
          { id: "TEE-M", message: "Invalid price" },
          { id: 12, message: "Bad image" },
          { message: "Something" },
          { id: "x" },
        ],
      },
    ]),
    {
      done: true,
      errors: [
        { id: "TEE-M", message: "Invalid price" },
        { id: "12", message: "Bad image" },
        { id: null, message: "Something" },
      ],
      errorCount: 3,
      warningCount: 1,
    },
  );
  assert.deepEqual(batchStatusOf([{ status: "canceled" }]), {
    done: true,
    errors: [],
    errorCount: 0,
    warningCount: 0,
  });
});

test("Meta's adapter: nothing without a token, the token never in the address", async () => {
  const config = {
    datasetId: "123456",
    catalogId: "654321",
    accessToken: null,
    graphVersion: "v27.0",
  };
  assert.equal(createMetaGraph(config), null);
  assert.deepEqual(missingMetaSettings(config), ["META_CAPI_ACCESS_TOKEN"]);
  const calls: {
    url: string;
    method: string;
    body: Record<string, unknown>;
    authorization: string | null;
  }[] = [];
  let answer = new Response("{}", { status: 200 });
  const graph = createMetaGraph(
    { ...config, accessToken: "EAAB-secret-token-value" },
    {
      fetch: (async (url: string, init: RequestInit) => {
        calls.push({
          url,
          method: init.method ?? "GET",
          body: init.body ? JSON.parse(String(init.body)) : {},
          authorization: new Headers(init.headers).get("authorization"),
        });
        return answer;
      }) as typeof fetch,
    },
  );
  assert.ok(graph);
  await graph.sendEvents({ events: [], testEventCode: "TEST123" });
  assert.equal(calls[0]?.url, "https://graph.facebook.com/v27.0/123456/events");
  assert.doesNotMatch(calls[0]?.url ?? "", /secret/);
  assert.equal(calls[0]?.body.access_token, "EAAB-secret-token-value");
  assert.equal(calls[0]?.body.test_event_code, "TEST123");
  answer = new Response(JSON.stringify({ handles: ["h1", 2, "h2"] }), {
    status: 200,
  });
  assert.deepEqual(
    await graph.itemsBatch([
      { method: "UPDATE", data: { id: "SKU", status: "archived" } },
    ]),
    ["h1", "h2"],
  );
  assert.equal(
    calls[1]?.url,
    "https://graph.facebook.com/v27.0/654321/items_batch",
  );
  assert.equal(calls[1]?.body.item_type, "PRODUCT_ITEM");
  // Reading a batch back: a GET, the token in a header, never the address.
  answer = new Response(
    JSON.stringify({
      data: [{ status: "finished", errors: [], errors_total_count: 0 }],
    }),
    { status: 200 },
  );
  assert.deepEqual(await graph.batchStatus("h 1"), {
    done: true,
    errors: [],
    errorCount: 0,
    warningCount: 0,
  });
  assert.equal(calls[2]?.method, "GET");
  assert.equal(
    calls[2]?.url,
    "https://graph.facebook.com/v27.0/654321/check_batch_request_status?handle=h%201",
  );
  assert.doesNotMatch(calls[2]?.url ?? "", /secret/);
  assert.equal(calls[2]?.authorization, "Bearer EAAB-secret-token-value");
  answer = new Response(
    JSON.stringify({ error: { message: "Rate limited", code: 80014 } }),
    { status: 400 },
  );
  await assert.rejects(graph.itemsBatch([]), (error: unknown) => {
    assert.ok(error instanceof MetaGraphError);
    assert.equal(error.kind, "transient");
    assert.equal(error.retryable, true);
    assert.doesNotMatch(error.message, /secret/);
    return true;
  });
  answer = new Response(
    JSON.stringify({
      error: { message: "Error validating access token", code: 190 },
    }),
    { status: 400 },
  );
  await assert.rejects(graph.sendEvents({ events: [] }), (error: unknown) => {
    assert.ok(error instanceof MetaGraphError);
    assert.equal(error.kind, "auth");
    assert.equal(error.retryable, false);
    return true;
  });
  answer = new Response(
    JSON.stringify({ error: { message: "Invalid parameter", code: 100 } }),
    { status: 400 },
  );
  await assert.rejects(graph.sendEvents({ events: [] }), (error: unknown) => {
    assert.ok(error instanceof MetaGraphError);
    assert.equal(error.kind, "event");
    assert.equal(error.retryable, false);
    return true;
  });
});

// --- Destinations (part C1) -------------------------------------------------

const channel = {
  title: "Feed",
  link: "https://shop.example.com",
  description: "Alive's products",
};
// Google needs both for clothing; the tee is in Apparel & Accessories.
const dressed = { prod_tee: { gender: "unisex", ageGroup: "teen" } } as const;
const reasonsOf = (built: ReturnType<typeof buildFeed>, id: string) =>
  built.report.find((each) => each.productId === id)?.reasons.join(" | ") ?? "";
const warningsOf = (built: ReturnType<typeof buildFeed>, id: string) =>
  built.report.find((each) => each.productId === id)?.warnings.join(" | ") ??
  "";

test("Google: the variant tee in Google's words, as TSV and as XML", () => {
  const built = buildFeed(
    feed({
      destination: "google",
      titleTemplate: "{product}, {colour}, {size}",
    }),
    catalogue([tee()], dressed),
  );
  const [bone, ink] = built.rows;
  assert.ok(bone && ink);
  assert.deepEqual(bone, {
    id: "TEE-BONE-M",
    item_group_id: "prod_tee",
    title: "Default alive tee, Bone, M",
    description: "A heavy cotton tee. Care guide",
    link: "https://shop.example.com/products/default-alive-tee?variant=var_bone_m&utm_source=google&utm_medium=catalog&utm_campaign=meta-summer",
    image_link: "https://shop.example.com/media/tee/original.webp",
    additional_image_link: "https://cdn.example.com/back%2C1.webp",
    availability: "in_stock",
    // The compare-at price is the price; the selling one, sale_price.
    price: "30.00 GBP",
    sale_price: "25.00 GBP",
    brand: "Alive Goods",
    identifier_exists: "no",
    condition: "new",
    google_product_category: "Apparel & Accessories > Clothing",
    product_type: "Clothing > Tees",
    color: "Bone",
    size: "M",
    gender: "unisex",
    // Google's ages stop at adult, which takes teens.
    age_group: "adult",
  });
  assert.equal(ink.availability, "out_of_stock");
  assert.equal(ink.sale_price, undefined);
  assert.equal("status" in bone, false, "Google has no status field");

  const files = feedFiles(built.rows, channel, destinations.google);
  const lines = files.text.split("\r\n").filter(Boolean);
  assert.equal(lines.length, 3);
  assert.deepEqual(lines[0]?.split("\t"), [...destinations.google.fields]);
  const [header = [], first = []] = parseTsv(files.text);
  assert.equal(first[header.indexOf("price")], "30.00 GBP");
  assert.equal(first[header.indexOf("availability")], "in_stock");
  // XML repeats the element per image; TSV keeps them in one cell.
  assert.ok(files.xml);
  assert.match(files.xml, /xmlns:g="http:\/\/base.google.com\/ns\/1.0"/);
  const inkItem = files.xml.split("<item>")[2] ?? "";
  assert.equal(inkItem.match(/<g:additional_image_link>/g)?.length, 2);
  assert.equal(
    parseTsv(files.text)[2]?.[header.indexOf("additional_image_link")],
    "https://shop.example.com/media/tee/original.webp,https://cdn.example.com/back%2C1.webp",
  );
  assert.deepEqual(previewRows(files.text, 5, "\t")[0]?.id, "TEE-BONE-M");
});

test("Google: what it would refuse is held back, with Google's reason", () => {
  // Clothing without a gender and an age group.
  const bare = buildFeed(feed({ destination: "google" }), catalogue([tee()]));
  assert.equal(bare.counts.held, 1);
  assert.match(
    reasonsOf(bare, "prod_tee"),
    /Google needs a gender, an age group \(newborn to adult\) and a colour for clothing, and this has no gender or age group/,
  );
  // A tee with only sizes has no colour, which Google needs for clothing.
  const sized = buildFeed(
    feed({ destination: "google" }),
    catalogue(
      [
        tee({
          options: [{ name: "Size", values: ["M", "L"] }],
          variants: [
            { ...teeVariant(0), options: ["M"] },
            { ...teeVariant(1), options: ["L"] },
          ],
        }),
      ],
      dressed,
    ),
  );
  assert.equal(sized.counts.held, 1);
  assert.match(
    reasonsOf(sized, "prod_tee"),
    /this has no colour: .*colour as a Colour option on the product/,
  );
  // "All ages" isn't one of Google's.
  const allAges = buildFeed(
    feed({ destination: "google" }),
    catalogue([tee()], { prod_tee: { gender: "male", ageGroup: "all ages" } }),
  );
  assert.equal(allAges.counts.held, 1);
  // No brand and no site name; then a brand Google refuses.
  const noBrand: Catalogue = {
    ...catalogue([tee()], dressed),
    siteName: "",
  };
  assert.match(
    reasonsOf(buildFeed(feed({ destination: "google" }), noBrand), "prod_tee"),
    /Missing brand/,
  );
  const generic = buildFeed(
    feed({ destination: "google" }),
    catalogue([tee()], { prod_tee: { ...dressed.prod_tee, brand: "Generic" } }),
  );
  assert.match(reasonsOf(generic, "prod_tee"), /Google refuses "Generic"/);
  // The site's name fills an empty brand, so it may be the refused word:
  // the advice is a real brand, never "leave it empty".
  const siteNamedNa = buildFeed(feed({ destination: "google" }), {
    ...catalogue([tee()], dressed),
    siteName: "NA",
  });
  const naReason = reasonsOf(siteNamedNa, "prod_tee");
  assert.match(
    naReason,
    /Google refuses "NA" as a brand: set the product's real brand/,
  );
  assert.doesNotMatch(naReason, /empty|site's name/);
  // An id over Google's 50 characters.
  const long = buildFeed(
    feed({ destination: "google" }),
    catalogue(
      [tee({ variants: [{ ...teeVariant(0), sku: "S".repeat(51) }] })],
      dressed,
    ),
  );
  assert.match(reasonsOf(long, "prod_tee"), /over Google's 50 characters/);
  // A GTIN with the wrong check digit goes, marked down; a right one, quietly.
  const gtins = buildFeed(
    feed({ destination: "google" }),
    catalogue([tee()], {
      prod_tee: {
        ...dressed.prod_tee,
        identifiers: {
          var_bone_m: { gtin: "5012345678901", mpn: "" },
          var_ink_l: { gtin: "5012345678900", mpn: "" },
        },
      },
    }),
  );
  assert.equal(gtins.counts.rows, 2);
  assert.match(
    warningsOf(gtins, "prod_tee"),
    /GTIN 5012345678901 has the wrong check digit/,
  );
  assert.doesNotMatch(warningsOf(gtins, "prod_tee"), /5012345678900/);
  assert.equal(gtins.rows[0]?.identifier_exists, undefined);
  for (const good of ["5012345678900", "96385074", "036000291452"])
    assert.equal(gtinChecks(good), true, good);
  for (const bad of ["5012345678901", "1234567", "50123456789a0", ""])
    assert.equal(gtinChecks(bad), false, bad);
});

test("digital products: never Google's, Pinterest's and TikTok's with a warning", () => {
  const ebook = tee({
    id: "prod_ebook",
    slug: "ebook",
    title: "Ebook",
    kind: "digital",
    trackStock: false,
    options: [],
    variants: [
      { ...teeVariant(1), id: "var_ebook", sku: "EBOOK", options: [] },
    ],
    categoryIds: [],
  });
  const optedIn = catalogue([ebook], { prod_ebook: { allowDigital: true } });
  const digital = feedRulesSchema.parse({ digital: true });
  const google = buildFeed(
    feed({ destination: "google", rules: digital }),
    optedIn,
  );
  assert.equal(google.rows.length, 0);
  assert.equal(google.report[0]?.status, "excluded");
  assert.match(reasonsOf(google, "prod_ebook"), /Google's Shopping policy/);
  for (const destination of ["pinterest", "tiktok"] as const) {
    const built = buildFeed(feed({ destination, rules: digital }), optedIn);
    assert.equal(built.rows.length, 1, destination);
    assert.match(
      warningsOf(built, "prod_ebook"),
      /doesn't say whether its catalogue takes digital products/,
    );
  }
  const meta = buildFeed(feed({ rules: digital }), optedIn);
  assert.equal(meta.rows.length, 1);
  assert.doesNotMatch(warningsOf(meta, "prod_ebook"), /Digital/);
});

test("Pinterest: every cell quoted, its lengths, and no brand still goes", () => {
  const long = tee({
    options: [
      { name: "Colour", values: ["Bone", "Ink"] },
      { name: "Size", values: ["M", "L"] },
    ],
    variants: [{ ...teeVariant(0), options: ["B".repeat(40), "M"] }],
  });
  const built = buildFeed(feed({ destination: "pinterest" }), {
    ...catalogue([long], dressed),
    siteName: "",
  });
  const [row] = built.rows;
  assert.ok(row);
  assert.equal(row.availability, "in stock");
  assert.equal(row.price, "30.00 GBP");
  assert.equal(row.sale_price, "25.00 GBP");
  assert.equal(row.age_group, "adult");
  assert.equal(row.color?.length, 30, "colour cut to Pinterest's 30");
  assert.equal(row.brand, undefined, "optional on Pinterest: the row goes");
  assert.equal(row.identifier_exists, undefined, "not a Pinterest field");
  const files = feedFiles(built.rows, channel, destinations.pinterest);
  assert.equal(files.xml, null, "CSV only");
  const [header, line] = files.text.split("\r\n");
  assert.equal(header?.startsWith('"id","item_group_id","title"'), true);
  assert.match(line ?? "", /^"TEE-BONE-M","prod_tee",/);
  const [fields = [], cells = []] = parseCsv(files.text);
  assert.equal(cells[fields.indexOf("price")], "30.00 GBP");
  assert.equal(cells[fields.indexOf("brand")], "");
});

test("TikTok: sku_id, three category levels, discontinued, and its image ask", () => {
  const archived = tee({
    id: "prod_old",
    slug: "old",
    status: "archived",
    variants: [{ ...teeVariant(0), id: "var_old", sku: "OLD" }],
  });
  const built = buildFeed(
    feed({ destination: "tiktok" }),
    catalogue([tee(), archived], {
      prod_tee: {
        ...dressed.prod_tee,
        googleCategory:
          "Apparel & Accessories > Clothing > Shirts & Tops > T-Shirts",
      },
    }),
  );
  const bone = built.rows.find((row) => row.sku_id === "TEE-BONE-M");
  assert.ok(bone);
  assert.equal("id" in bone, false, "TikTok's id column is sku_id");
  assert.equal(bone.availability, "in stock");
  assert.equal(
    bone.google_product_category,
    "Apparel & Accessories > Clothing > Shirts & Tops",
  );
  assert.equal(bone.age_group, "adult");
  // An archived product goes as discontinued; TikTok has no status field.
  const old = built.rows.find((row) => row.sku_id === "OLD");
  assert.equal(old?.availability, "discontinued");
  assert.equal("status" in (old ?? {}), false);
  // The store's images are WebP: a warning, not a hold.
  assert.match(warningsOf(built, "prod_tee"), /TikTok asks for a JPG or PNG/);
  const files = feedFiles(built.rows, channel, destinations.tiktok);
  assert.equal(files.xml, null);
  assert.match(files.text, /^sku_id,item_group_id,title,/);
  // No brand: TikTok requires one.
  const noBrand = buildFeed(feed({ destination: "tiktok" }), {
    ...catalogue([tee()]),
    siteName: "",
  });
  assert.match(reasonsOf(noBrand, "prod_tee"), /Missing brand/);
});

test("a stopped variant: Meta archives it, Google and Pinterest leave it out", () => {
  const off = tee({
    variants: [teeVariant(0), { ...teeVariant(1), available: false }],
  });
  const archived = tee({
    id: "prod_old",
    slug: "old",
    status: "archived",
    variants: [{ ...teeVariant(0), id: "var_old", sku: "OLD" }],
  });
  const meta = buildFeed(feed(), catalogue([off, archived], dressed));
  assert.deepEqual(
    meta.rows.map((row) => [row.id, row.status]),
    [
      ["TEE-BONE-M", "active"],
      ["var_ink_l", "archived"],
      ["OLD", "archived"],
    ],
  );
  for (const destination of ["google", "pinterest"] as const) {
    const built = buildFeed(
      feed({ destination }),
      catalogue([off, archived], dressed),
    );
    assert.deepEqual(
      built.rows.map((row) => row.id),
      ["TEE-BONE-M"],
      destination,
    );
    assert.match(
      reasonsOf(built, "prod_old"),
      /Archived or switched off: left out, so (Google|Pinterest) drops it/,
    );
    // Its sibling goes in, so the switched-off one is named, not dropped
    // without a word.
    assert.match(
      warningsOf(built, "prod_tee"),
      /Switched off, so left out and (Google|Pinterest) drops it at its next fetch: Ink \/ L/,
    );
  }
  assert.doesNotMatch(warningsOf(meta, "prod_tee"), /Switched off/);
});

test("a TSV cell is never a formula, a leading quote included", () => {
  // Spreadsheets strip a wrapping quote on import and run what's inside.
  const sneaky = '"=HYPERLINK(""https://evil.example"",""Open"")"';
  assert.equal(tsvCell(sneaky), ` ${sneaky}`);
  for (const formula of ["=1+1", "+44", "-SKU", "@sum"])
    assert.equal(tsvCell(formula), ` ${formula}`);
  // Tabs and line breaks become spaces, so a cell can't open with one.
  assert.equal(tsvCell("\t=1+1"), " =1+1");
  assert.equal(tsvCell("\r\n=1+1"), " =1+1");
  assert.equal(tsvCell("Linen tee"), "Linen tee");
  // C1 controls go too: NEL (U+0085) is a line break to some parsers.
  assert.equal(tsvCell("Linen\u0085tee\u009f"), "Linentee");
  assert.equal(csvCell("Linen\u0085tee"), "Linentee");
  // Written and read back as it was.
  const built = buildFeed(
    feed({ destination: "google", titleTemplate: sneaky }),
    catalogue([tee()], dressed),
  );
  const text = toTsv(built.rows, destinations.google);
  const [header = [], first = []] = parseTsv(text);
  assert.equal(first[header.indexOf("title")], sneaky);
  assert.match(text, /\t "=HYPERLINK/);
  assert.doesNotMatch(text, /\t"=HYPERLINK/);
});

test("Google leaves out item_group_id for a product with one variant", () => {
  const single = tee({ variants: [teeVariant(0)] });
  const google = buildFeed(
    feed({ destination: "google" }),
    catalogue([single], dressed),
  );
  assert.equal(google.rows[0]?.id, "TEE-BONE-M");
  assert.equal("item_group_id" in (google.rows[0] ?? {}), false);
  // Variants keep it; so do the other destinations for one.
  const variants = buildFeed(
    feed({ destination: "google" }),
    catalogue([tee()], dressed),
  );
  assert.equal(variants.rows[0]?.item_group_id, "prod_tee");
  for (const destination of ["meta", "pinterest", "tiktok"] as const)
    assert.equal(
      buildFeed(feed({ destination }), catalogue([single], dressed)).rows[0]
        ?.item_group_id,
      "prod_tee",
      destination,
    );
});

test("bundles go in feeds: their own price, their items' stock and kind (PRD 93, part D2)", () => {
  const kit = (bundle: CatalogueProduct["bundle"]) =>
    tee({
      id: "prod_kit",
      slug: "starter-kit",
      title: "Starter kit",
      kind: "bundle",
      price: 3900,
      options: [],
      trackStock: false,
      variants: [
        {
          ...teeVariant(0),
          id: "kit_0",
          sku: "",
          options: [],
          price: null,
          compareAtPrice: null,
          stock: 0,
        },
      ],
      ...(bundle ? { bundle } : {}),
    });
  // A bundle with something to post goes in like a physical product, in
  // stock while its items are.
  const posted = buildFeed(
    feed(),
    catalogue([kit({ physical: true, units: 3, subscribes: false })]),
  );
  assert.equal(posted.rows.length, 1);
  assert.equal(posted.rows[0]?.id, "kit_0");
  assert.equal(posted.rows[0]?.price, "39.00 GBP");
  assert.equal(posted.rows[0]?.availability, "in stock");
  const soldOut = buildFeed(
    feed(),
    catalogue([kit({ physical: true, units: 0, subscribes: false })]),
  );
  assert.equal(soldOut.rows[0]?.availability, "out of stock");
  assert.equal(
    buildFeed(
      feed({ rules: feedRulesSchema.parse({ inStockOnly: true }) }),
      catalogue([kit({ physical: true, units: 0, subscribes: false })]),
    ).rows.length,
    0,
  );
  // Nothing to post: digital, so opted in and never in Google's.
  const digital = kit({ physical: false, units: null, subscribes: false });
  const out = buildFeed(feed(), catalogue([digital]));
  assert.equal(out.rows.length, 0);
  assert.match(
    out.report[0]?.reasons[0] ?? "",
    /Digital \(a bundle with nothing to post\): left out/,
  );
  const digitalOn = feedRulesSchema.parse({ digital: true });
  assert.equal(
    buildFeed(
      feed({ rules: digitalOn }),
      catalogue([digital], { prod_kit: { allowDigital: true } }),
    ).rows.length,
    1,
  );
  assert.equal(
    buildFeed(
      feed({ destination: "google", rules: digitalOn }),
      catalogue([digital], { prod_kit: { allowDigital: true } }),
    ).rows.length,
    0,
  );
  // One that starts a subscription has no one-time price to carry.
  const subscribes = buildFeed(
    feed(),
    catalogue([kit({ physical: false, units: null, subscribes: true })], {
      prod_kit: { allowDigital: true },
    }),
  );
  assert.equal(subscribes.rows.length, 0);
  assert.match(subscribes.report[0]?.reasons[0] ?? "", /starts a subscription/);
});

test("Meta's order contents name a bundle, not what it holds, as the feed does", () => {
  const line = {
    kind: "physical",
    sku: "",
    variantId: "v1",
    quantity: 1,
    unitPrice: 1000,
    bundleLineId: null,
  };
  const data = orderContentsOf(
    [
      { ...line, sku: "MUG", variantId: "mug_0", quantity: 2 },
      // A bundle, bought twice: its own line, then what it holds at 0.
      {
        ...line,
        kind: "bundle",
        variantId: "bundle_0",
        quantity: 2,
        unitPrice: 3900,
      },
      {
        ...line,
        kind: "digital",
        variantId: "guide_0",
        quantity: 2,
        unitPrice: 0,
        bundleLineId: "b",
      },
      {
        ...line,
        sku: "TEE-M",
        variantId: "tee_1",
        quantity: 2,
        unitPrice: 0,
        bundleLineId: "b",
      },
      // A course it holds has no variant, so no catalogue id.
      {
        ...line,
        kind: "course",
        variantId: null,
        quantity: 2,
        unitPrice: 0,
        bundleLineId: "b",
      },
    ],
    { total: 9800, currency: "gbp" },
  );
  assert.deepEqual(data, {
    content_ids: ["MUG", "bundle_0"],
    content_type: "product",
    contents: [
      { id: "MUG", quantity: 2, item_price: 10 },
      { id: "bundle_0", quantity: 2, item_price: 39 },
    ],
    value: 98,
    currency: "GBP",
    num_items: 4,
  });
  // A bundle of courses only is named too (PRD 93, part D2).
  assert.deepEqual(
    orderContentsOf(
      [
        { ...line, kind: "bundle", variantId: "bundle_0" },
        {
          ...line,
          kind: "course",
          variantId: null,
          unitPrice: 0,
          bundleLineId: "b",
        },
      ],
      { total: 3900, currency: "gbp" },
    ),
    {
      content_ids: ["bundle_0"],
      content_type: "product",
      contents: [{ id: "bundle_0", quantity: 1, item_price: 10 }],
      value: 39,
      currency: "GBP",
      num_items: 1,
    },
  );
  assert.equal(orderContentsOf([], { total: 0, currency: "gbp" }), null);
});
