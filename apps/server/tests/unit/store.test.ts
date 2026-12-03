import assert from "node:assert/strict";
import test from "node:test";
import {
  activationIssues,
  activationMessage,
  anyPageSlugSchema,
  combinationCount,
  currencySymbol,
  currencyWords,
  formatPrice,
  isStorePageSlug,
  mergeVariants,
  moneyInput,
  moneyProblem,
  normaliseVariants,
  type ProductVariantInput,
  type PublicProduct,
  pageHasAddress,
  pageSlugSchema,
  parseMoney,
  parseOptionFilter,
  priceRange,
  productInputSchema,
  productStructuredData,
  productSummary,
  type SiteStore,
  storeAddress,
  storeCurrencies,
  storeHead,
  storePageSlugs,
  storeStructuredData,
  storeTrail,
  variantCombinations,
  variantCompareAt,
  variantInStock,
} from "@repo/contracts";

// The store's catalogue (PRD 93, part A): the rules that need no database.

const variant = (
  options: string[],
  extra: Partial<ProductVariantInput> = {},
): ProductVariantInput => ({
  options,
  sku: "",
  price: null,
  compareAtPrice: null,
  stock: 0,
  weight: null,
  image: null,
  available: true,
  ...extra,
});

test("a product has one variant per combination of its options' values, in order", () => {
  assert.deepEqual(variantCombinations([]), [[]]);
  assert.deepEqual(
    variantCombinations([
      { values: ["S", "M"] },
      { values: ["Red", "Blue", "Green"] },
    ]),
    [
      ["S", "Red"],
      ["S", "Blue"],
      ["S", "Green"],
      ["M", "Red"],
      ["M", "Blue"],
      ["M", "Green"],
    ],
  );
  const options = [
    { name: "Size", values: ["S", "M"] },
    { name: "Colour", values: ["Red"] },
  ];
  const made = normaliseVariants(options, []);
  assert.deepEqual(
    made.map((each) => each.options),
    [
      ["S", "Red"],
      ["M", "Red"],
    ],
  );
  assert.ok(made.every((each) => each.price === null && each.available));
  // No options: the product sells as its one variant.
  assert.equal(normaliseVariants([], []).length, 1);
});

test("a variant keeps its id, SKU, price and stock as values come and go", () => {
  const options = [{ name: "Size", values: ["S", "M"] }];
  const variants = [
    variant(["S"], { id: "v-s", sku: "TEE-S", price: 1200, stock: 4 }),
    variant(["M"], { id: "v-m", sku: "TEE-M", price: 1300, stock: 0 }),
  ];
  // A value added: the others keep theirs, the new one starts blank.
  const more = normaliseVariants(
    [{ name: "Size", values: ["S", "M", "L"] }],
    variants,
  );
  assert.deepEqual(
    more.map((each) => [each.id, each.sku, each.price, each.stock]),
    [
      ["v-s", "TEE-S", 1200, 4],
      ["v-m", "TEE-M", 1300, 0],
      [undefined, "", null, 0],
    ],
  );
  // A value taken away: its variant goes.
  const fewer = normaliseVariants([{ name: "Size", values: ["M"] }], variants);
  assert.deepEqual(
    fewer.map((each) => each.id),
    ["v-m"],
  );
  // Values matched in any case.
  const cased = normaliseVariants(
    [{ name: "Size", values: ["s", "m"] }],
    variants,
  );
  assert.deepEqual(
    cased.map((each) => [each.id, each.options]),
    [
      ["v-s", ["s"]],
      ["v-m", ["m"]],
    ],
  );

  // An option added: each variant carries over to its first combination,
  // and the others it agrees with start from its prices.
  const colours = normaliseVariants(
    [...options, { name: "Colour", values: ["Red", "Blue"] }],
    variants,
    options,
  );
  assert.deepEqual(
    colours.map((each) => [
      each.options.join("/"),
      each.id,
      each.sku,
      each.price,
    ]),
    [
      ["S/Red", "v-s", "TEE-S", 1200],
      ["S/Blue", undefined, "", 1200],
      ["M/Red", "v-m", "TEE-M", 1300],
      ["M/Blue", undefined, "", 1300],
    ],
  );
  // And taken away again: the first of each size keeps its id.
  const back = normaliseVariants(options, colours, [
    ...options,
    { name: "Colour", values: ["Red", "Blue"] },
  ]);
  assert.deepEqual(
    back.map((each) => [each.options.join("/"), each.id]),
    [
      ["S", "v-s"],
      ["M", "v-m"],
    ],
  );
});

test("a product's options can't repeat a name or a value, or make too many variants", () => {
  const base = { title: "Tee", slug: "tee" };
  assert.ok(productInputSchema.safeParse(base).success);
  const twice = productInputSchema.safeParse({
    ...base,
    options: [
      { name: "Size", values: ["S"] },
      { name: "size", values: ["M"] },
    ],
  });
  assert.equal(twice.success, false);
  assert.match(
    twice.error?.issues[0]?.message ?? "",
    /Each option needs its own name/,
  );
  const repeated = productInputSchema.safeParse({
    ...base,
    options: [{ name: "Size", values: ["S", "s"] }],
  });
  assert.match(
    repeated.error?.issues[0]?.message ?? "",
    /Each value can only be listed once/,
  );
  const values = (count: number) =>
    Array.from({ length: count }, (_, index) => `V${index}`);
  const many = productInputSchema.safeParse({
    ...base,
    options: [
      { name: "A", values: values(10) },
      { name: "B", values: values(11) },
    ],
  });
  assert.match(
    many.error?.issues[0]?.message ?? "",
    /more than 100 combinations/,
  );
  const slug = productInputSchema.safeParse({ ...base, slug: "Not a slug!" });
  assert.match(slug.error?.issues[0]?.message ?? "", /lowercase letters/);
  // Money is whole minor units.
  const fraction = productInputSchema.safeParse({ ...base, price: 12.5 });
  assert.match(fraction.error?.issues[0]?.message ?? "", /whole number/);
  const negative = productInputSchema.safeParse({ ...base, price: -1 });
  assert.match(negative.error?.issues[0]?.message ?? "", /negative/);
});

test("options with millions of combinations are refused without making them", () => {
  const values = (count: number) =>
    Array.from({ length: count }, (_, index) => `V${index}`);
  // 30^8: built, these would be 656 billion arrays.
  const options = Array.from({ length: 8 }, (_, index) => ({
    name: `O${index}`,
    values: values(30),
  }));
  assert.equal(combinationCount(options), 30 ** 8);
  assert.deepEqual(variantCombinations(options), []);
  const started = performance.now();
  const huge = productInputSchema.safeParse({
    title: "Tee",
    slug: "tee",
    options,
  });
  assert.ok(performance.now() - started < 500);
  assert.equal(huge.success, false);
  assert.match(huge.error?.issues[0]?.message ?? "", /at most three options/);
  // Too many values on one option says so, without the count check too.
  const wide = productInputSchema.safeParse({
    title: "Tee",
    slug: "tee",
    options: [
      { name: "A", values: values(31) },
      { name: "B", values: values(31) },
    ],
  });
  assert.equal(wide.success, false);
  assert.ok(
    wide.error?.issues.every((issue) => !/combinations/.test(issue.message)),
  );
});

test("a save keeps each variant's id, SKU and stock when the options change without every variant sent", () => {
  const stored = {
    options: [{ name: "Size", values: ["S", "M"] }],
    variants: [
      variant(["S"], { id: "v_s", sku: "TEE-S", stock: 4, price: 1000 }),
      variant(["M"], { id: "v_m", sku: "TEE-M", stock: 2, price: 1200 }),
    ],
  };
  // A Colour added, no variants sent: each size carries over to its first
  // colour; the second colour starts from its prices.
  const added = mergeVariants(
    [
      { name: "Size", values: ["S", "M"] },
      { name: "Colour", values: ["Red", "Blue"] },
    ],
    [],
    stored,
  );
  assert.deepEqual(
    added.map((each) => [
      each.options.join("/"),
      each.id,
      each.sku,
      each.stock,
    ]),
    [
      ["S/Red", "v_s", "TEE-S", 4],
      ["S/Blue", undefined, "", 0],
      ["M/Red", "v_m", "TEE-M", 2],
      ["M/Blue", undefined, "", 0],
    ],
  );
  assert.equal(added[1]?.price, 1000);
  // What was sent wins, keeping the stored id when sent without one.
  const sent = mergeVariants(
    stored.options,
    [variant(["M"], { sku: "NEW-M", stock: 9 })],
    stored,
  );
  assert.deepEqual(
    sent.map((each) => [each.id, each.sku, each.stock]),
    [
      ["v_s", "TEE-S", 4],
      ["v_m", "NEW-M", 9],
    ],
  );
  // A value renamed with its variant sent keeps the id; an option renamed
  // (same values, same place) keeps every variant.
  const renamed = mergeVariants(
    [{ name: "Size", values: ["Small", "M"] }],
    [variant(["Small"], { id: "v_s", sku: "TEE-S", stock: 4 })],
    stored,
  );
  assert.deepEqual(
    renamed.map((each) => each.id),
    ["v_s", "v_m"],
  );
  const option = mergeVariants(
    [{ name: "Fit", values: ["S", "M"] }],
    [],
    stored,
  );
  assert.deepEqual(
    option.map((each) => [each.id, each.sku]),
    [
      ["v_s", "TEE-S"],
      ["v_m", "TEE-M"],
    ],
  );
  // An id is used once, the sent one first.
  const twice = mergeVariants(
    stored.options,
    [variant(["S"], { id: "v_m" }), variant(["M"], { id: "v_m" })],
    stored,
  );
  assert.deepEqual(
    twice.map((each) => each.id),
    ["v_m", undefined],
  );
});

test("options put in another order keep each variant by its values, not its place", () => {
  const stored = {
    options: [
      { name: "Size", values: ["S", "M"] },
      { name: "Colour", values: ["Red", "Blue"] },
    ],
    variants: [
      variant(["S", "Red"], { id: "v_sr", sku: "S-RED", stock: 1 }),
      variant(["S", "Blue"], { id: "v_sb", sku: "S-BLUE", stock: 2 }),
      variant(["M", "Red"], { id: "v_mr", sku: "M-RED", stock: 3 }),
      variant(["M", "Blue"], { id: "v_mb", sku: "M-BLUE", stock: 4 }),
    ],
  };
  const swapped = mergeVariants(
    [
      { name: "colour", values: ["Blue", "Red"] },
      { name: "Size", values: ["M", "S"] },
    ],
    [],
    stored,
  );
  assert.deepEqual(
    swapped.map((each) => [
      each.options.join("/"),
      each.id,
      each.sku,
      each.stock,
    ]),
    [
      ["Blue/M", "v_mb", "M-BLUE", 4],
      ["Blue/S", "v_sb", "S-BLUE", 2],
      ["Red/M", "v_mr", "M-RED", 3],
      ["Red/S", "v_sr", "S-RED", 1],
    ],
  );
  // New names in the same places are a rename: by position.
  const renamed = mergeVariants(
    [
      { name: "Fit", values: ["S", "M"] },
      { name: "Shade", values: ["Red", "Blue"] },
    ],
    [],
    stored,
  );
  assert.deepEqual(
    renamed.map((each) => each.id),
    ["v_sr", "v_sb", "v_mr", "v_mb"],
  );
});

test("a product's card shows its lowest price on sale, the was price and whether it's sold out", () => {
  const product = {
    id: "p",
    slug: "tee",
    title: "Tee",
    media: [
      { src: "/a.webp", alt: "" },
      { src: "/b.webp", alt: "" },
      { src: "/c.webp", alt: "" },
    ],
    price: 2000,
    compareAtPrice: 2500,
  };
  const card = productSummary(product, [
    {
      id: "a",
      price: 1500,
      compareAtPrice: null,
      available: true,
      inStock: false,
    },
    {
      id: "b",
      price: null,
      compareAtPrice: null,
      available: true,
      inStock: true,
    },
    {
      id: "c",
      price: 900,
      compareAtPrice: null,
      available: false,
      inStock: true,
    },
  ]);
  assert.equal(card.price, 1500);
  assert.equal(card.maxPrice, 2000);
  assert.equal(card.compareAtPrice, 2500);
  assert.equal(card.soldOut, false);
  assert.equal(card.images.length, 2);
  assert.equal(card.variantId, null);
  const sold = productSummary(product, [
    {
      id: "a",
      price: null,
      compareAtPrice: null,
      available: true,
      inStock: false,
    },
  ]);
  assert.equal(sold.soldOut, true);
  assert.equal(sold.variantId, "a");
  assert.equal(sold.maxPrice, null);
});

test("money is shown in the currency's own decimals, in one locale on the server and in the browser", () => {
  assert.equal(formatPrice(1250, "GBP"), "£12.50");
  assert.equal(formatPrice(0, "GBP"), "£0.00");
  // en-GB, whatever the machine's own locale, so a server render in one
  // and a browser in another hydrate the same text; each currency with the
  // symbol its own shoppers know, where they'd write it.
  const shown = Object.fromEntries(
    storeCurrencies.map((currency) => [
      currency,
      formatPrice(currency === "JPY" ? 125050 : 12505000, currency),
    ]),
  );
  assert.deepEqual(shown, {
    GBP: "£125,050.00",
    EUR: "€125,050.00",
    USD: "$125,050.00",
    CAD: "$125,050.00",
    AUD: "$125,050.00",
    NZD: "$125,050.00",
    CHF: "CHF\u00a0125,050.00",
    SEK: "125,050.00\u00a0kr",
    NOK: "125,050.00\u00a0kr",
    DKK: "125,050.00\u00a0kr",
    PLN: "125,050.00\u00a0zł",
    CZK: "125,050.00\u00a0Kč",
    JPY: "¥125,050",
    SGD: "$125,050.00",
    HKD: "$125,050.00",
    INR: "₹125,050.00",
    ZAR: "R\u00a0125,050.00",
    MXN: "$125,050.00",
    BRL: "R$125,050.00",
    AED: "AED\u00a0125,050.00",
  });
  for (const value of Object.values(shown))
    assert.doesNotMatch(value, /US\$|CA\$|A\$|JP¥|SEK|NOK|DKK|PLN|CZK/);
  assert.equal(currencySymbol("USD"), "$");
  assert.equal(currencySymbol("EUR"), "€");
  assert.equal(currencySymbol("SEK"), "kr");
  // Checkout names the currency it charges by its code: "$" alone could be
  // any dollar.
  assert.equal(currencyWords("GBP"), "GBP (£)");
  assert.equal(currencyWords("usd"), "USD ($)");
  assert.equal(currencyWords("SEK"), "SEK (kr)");
  assert.equal(currencyWords("AED"), "AED");
  assert.equal(moneyInput(1250, "GBP"), "12.50");
  assert.equal(moneyInput(1250, "JPY"), "1250");
  assert.equal(moneyInput(null, "GBP"), "");
});

test("an amount an admin types becomes minor units, or says it isn't one", () => {
  assert.equal(parseMoney("12.50", "GBP"), 1250);
  assert.equal(parseMoney("12.5", "GBP"), 1250);
  assert.equal(parseMoney("12", "GBP"), 1200);
  assert.equal(parseMoney(".99", "GBP"), 99);
  assert.equal(parseMoney("£1,250.00", "GBP"), 125000);
  assert.equal(parseMoney(" 3 ", "GBP"), 300);
  assert.equal(parseMoney("", "GBP"), null);
  assert.equal(parseMoney("   ", "GBP"), null);
  assert.equal(parseMoney("12.505", "GBP"), undefined);
  assert.equal(parseMoney("twelve", "GBP"), undefined);
  assert.equal(parseMoney(".", "GBP"), undefined);
  assert.equal(parseMoney("1250", "JPY"), 1250);
  assert.equal(parseMoney("12.5", "JPY"), undefined);
  // Over the highest price.
  assert.equal(parseMoney("1000000.01", "GBP"), undefined);
  assert.equal(parseMoney("1000000.00", "GBP"), 100_000_000);
  assert.equal(moneyProblem("twelve", "GBP"), "Enter an amount, like 12.50");
  assert.equal(moneyProblem("twelve", "JPY"), "Enter an amount, like 1250");
});

test("a dot or comma is a decimal mark or groups thousands, and an amount it could be either is refused", () => {
  // One dot or comma before one or two digits is the decimal mark.
  assert.equal(parseMoney("12,50", "GBP"), 1250);
  assert.equal(parseMoney("12,5", "GBP"), 1250);
  assert.equal(parseMoney("12,50 €", "EUR"), 1250);
  // With both, the last one is the decimal mark; the same mark twice, or
  // spaces, group thousands.
  assert.equal(parseMoney("1.250,50", "GBP"), 125050);
  assert.equal(parseMoney("1,250.50", "GBP"), 125050);
  assert.equal(parseMoney("1 250,50", "EUR"), 125050);
  assert.equal(parseMoney("1 250", "GBP"), 125000);
  assert.equal(parseMoney("1250", "GBP"), 125000);
  assert.equal(parseMoney("1,250,000", "JPY"), 1_250_000);
  assert.equal(parseMoney("1.250.000", "JPY"), 1_250_000);
  assert.equal(parseMoney("250.000,00", "GBP"), 25_000_000);
  assert.equal(parseMoney("1234,567", "KWD"), 1234567);
  // One dot or comma before exactly three digits could be either, in
  // every currency: refused, and the field says both readings.
  for (const text of [
    "1,250",
    "12,500",
    "250,000",
    "1.250",
    "12.500",
    "£1,250",
  ])
    for (const currency of ["GBP", "EUR", "JPY", "KWD"])
      assert.equal(
        parseMoney(text, currency),
        undefined,
        `${text} ${currency}`,
      );
  assert.equal(moneyProblem("1,250", "GBP"), "Could be 1250 or 1.25: check it");
  assert.equal(moneyProblem("1.250", "EUR"), "Could be 1250 or 1.25: check it");
  assert.equal(moneyProblem("£1,000", "GBP"), "Could be 1000 or 1: check it");
  assert.equal(
    moneyProblem("12,505", "JPY"),
    "Could be 12505 or 12.505: check it",
  );
  // Groups that aren't threes or two decimal marks say so rather than guess.
  assert.equal(parseMoney("1,2,3", "GBP"), undefined);
  assert.equal(parseMoney("12,345,67", "GBP"), undefined);
  assert.equal(parseMoney("1.250.50,00", "GBP"), undefined);
  assert.equal(parseMoney("1,250.50.00", "GBP"), undefined);
  assert.equal(parseMoney("12,5", "JPY"), undefined);
  assert.equal(parseMoney("1,25", "KWD"), 1250);
});

test("a minus of any kind, or brackets, is never a price", () => {
  for (const text of [
    "-5",
    "−5",
    "£−12.50",
    "‐5",
    "‒5",
    "–5",
    "—5",
    "﹣5",
    "－5",
    "⁻5",
    "5-",
    "12.50 −",
    "(12.50)",
    "£(12.50)",
    "[5]",
    "（5）",
  ]) {
    assert.equal(parseMoney(text, "GBP"), undefined, text);
    assert.equal(
      moneyProblem(text, "GBP"),
      "Enter an amount, like 12.50",
      text,
    );
  }
});

test("a product can't go on sale without a price or a cover image, and says which it needs", () => {
  const priced = { media: [{ src: "/a.webp" }], price: 1000 };
  assert.deepEqual(activationIssues({ ...priced, variants: [] }), []);
  assert.deepEqual(activationIssues({ media: [], price: null, variants: [] }), [
    "a price",
    "a cover image",
  ]);
  assert.equal(
    activationMessage(["a price", "a cover image"]),
    "Add a price and a cover image before making this product active.",
  );
  assert.equal(
    activationMessage(["a cover image"]),
    "Add a cover image before making this product active.",
  );
  assert.equal(activationMessage([]), "");
  // A variant's own price stands in for the product's.
  const sized = [variant(["S"], { price: 900 }), variant(["M"])];
  assert.deepEqual(
    activationIssues({ media: priced.media, price: null, variants: sized }),
    ["a price for 1 combination"],
  );
  assert.deepEqual(activationIssues({ ...priced, variants: sized }), []);
  // A page's own product shows no cover anywhere, so it needs none.
  assert.deepEqual(
    activationIssues({ media: [], price: 900, variants: [], kind: "page" }),
    [],
  );
  assert.deepEqual(
    activationIssues({ media: [], price: null, variants: [], kind: "page" }),
    ["a price"],
  );
  // A combination not on sale needs no price; every one off is an issue.
  assert.deepEqual(
    activationIssues({
      media: priced.media,
      price: null,
      variants: [
        variant(["S"], { price: 900 }),
        variant(["M"], { available: false }),
      ],
    }),
    [],
  );
  assert.deepEqual(
    activationIssues({
      ...priced,
      variants: [variant(["S"], { available: false })],
    }),
    ["at least one combination on sale"],
  );
  assert.equal(
    activationMessage([
      "a price",
      "a cover image",
      "at least one combination on sale",
    ]),
    "Add a price, a cover image and at least one combination on sale before making this product active.",
  );
});

test("prices, compare-at prices and stock read through to the product", () => {
  const product = {
    price: 2000,
    compareAtPrice: 2500,
    trackStock: true,
    sellWhenOut: false,
  };
  assert.equal(
    variantCompareAt(product, { price: null, compareAtPrice: null }),
    2500,
  );
  // A compare-at price at or below the price isn't a sale.
  assert.equal(
    variantCompareAt(product, { price: 2600, compareAtPrice: null }),
    null,
  );
  assert.equal(variantInStock(product, { stock: 0 }), false);
  assert.equal(variantInStock(product, { stock: 1 }), true);
  assert.equal(
    variantInStock({ ...product, sellWhenOut: true }, { stock: 0 }),
    true,
  );
  assert.equal(
    variantInStock({ ...product, trackStock: false }, { stock: 0 }),
    true,
  );
  assert.deepEqual(
    priceRange(product, [
      { price: null, available: true },
      { price: 3000, available: true },
      { price: 100, available: false },
    ]),
    { min: 2000, max: 3000 },
  );
  assert.equal(
    priceRange({ price: null }, [{ price: null, available: true }]),
    null,
  );
});

test("store addresses name a product, a category or the whole shop", () => {
  assert.deepEqual(storeAddress("/products/linen-tee"), {
    kind: "product",
    slug: "linen-tee",
  });
  assert.deepEqual(storeAddress("/shop/Shirts/"), {
    kind: "category",
    slug: "shirts",
  });
  assert.deepEqual(storeAddress("/shop?sort=newest"), {
    kind: "category",
    slug: null,
  });
  assert.equal(storeAddress("/products"), null);
  assert.equal(storeAddress("/products/a/b"), null);
  assert.equal(storeAddress("/products/not_a_slug"), null);
  assert.equal(storeAddress("/about"), null);
  // The system pages have no address of their own; a page someone made at
  // /store/… before the store reserved it isn't one of them.
  assert.ok(isStorePageSlug(storePageSlugs.product));
  assert.ok(isStorePageSlug(storePageSlugs.category));
  assert.equal(isStorePageSlug("store/locations"), false);
  assert.equal(pageHasAddress("store/locations"), true);
  // New pages can't take the store's addresses; one made before can be
  // found there.
  for (const slug of ["shop", "products/tee", "store/locations"]) {
    assert.equal(pageSlugSchema.safeParse(slug).success, false);
    assert.equal(anyPageSlugSchema.safeParse(slug).data, slug);
  }
  assert.equal(pageHasAddress(storePageSlugs.product), false);
  assert.equal(pageHasAddress(storePageSlugs.category), false);
  assert.deepEqual(parseOptionFilter("Size:S,M;Colour:Red;broken"), [
    { name: "Size", values: ["S", "M"] },
    { name: "Colour", values: ["Red"] },
  ]);
});

const tee: PublicProduct = {
  id: "p1",
  slug: "linen-tee",
  title: "Linen tee",
  description: "Soft **linen**, cut loose.",
  kind: "physical",
  status: "active",
  media: [{ src: "/media/tee.webp", alt: "The tee" }],
  price: 2500,
  compareAtPrice: null,
  options: [{ name: "Size", values: ["S", "M"] }],
  variants: [
    {
      id: "v1",
      options: ["S"],
      sku: "TEE-S",
      price: null,
      compareAtPrice: null,
      image: null,
      available: true,
      inStock: true,
      left: null,
    },
    {
      id: "v2",
      options: ["M"],
      sku: "TEE-M",
      price: 2700,
      compareAtPrice: null,
      image: null,
      available: true,
      inStock: false,
      left: 0,
    },
  ],
  tags: [],
  seoTitle: "",
  seoDescription: "",
  shareImage: "",
  sellWhenOut: false,
  categories: [{ id: "c1", slug: "tops", title: "Tops", parent: null }],
  updatedAt: "2026-12-01T00:00:00.000Z",
};

const productStore: SiteStore = {
  kind: "product",
  currency: "GBP",
  pricesIncludeTax: true,
  product: tee,
};

test("a product's page describes it as a Product with its offers, and its trail", () => {
  const data = storeStructuredData({
    origin: "https://shop.example",
    store: productStore,
  }) as Record<string, unknown>[];
  const product = data.find((item) => item["@type"] === "Product") as Record<
    string,
    unknown
  >;
  assert.ok(product);
  assert.equal(product.name, "Linen tee");
  assert.equal(product.url, "https://shop.example/products/linen-tee");
  assert.deepEqual(product.image, ["https://shop.example/media/tee.webp"]);
  assert.equal(product.description, "Soft linen, cut loose.");
  const offers = product.offers as Record<string, unknown>;
  assert.equal(offers["@type"], "AggregateOffer");
  assert.equal(offers.lowPrice, "25.00");
  assert.equal(offers.highPrice, "27.00");
  assert.equal(offers.priceCurrency, "GBP");
  const trail = data.find((item) => item["@type"] === "BreadcrumbList") as {
    itemListElement: { name: string; item: string }[];
  };
  assert.deepEqual(
    trail.itemListElement.map((item) => item.name),
    ["Home", "Shop", "Tops", "Linen tee"],
  );
  assert.deepEqual(
    storeTrail(productStore).map((step) => step.path),
    ["/", "/shop", "/shop/tops", "/products/linen-tee"],
  );
  // One price: a single Offer.
  const single = productStructuredData({
    origin: "https://shop.example",
    currency: "GBP",
    product: {
      ...tee,
      variants: tee.variants.slice(0, 1),
    },
  }) as Record<string, unknown>;
  const offer = single.offers as Record<string, unknown>;
  assert.equal(offer["@type"], "Offer");
  assert.equal(offer.price, "25.00");
  assert.equal(offer.availability, "https://schema.org/InStock");
});

test("a product's page takes its title, description and image from the product", () => {
  const head = storeHead(productStore);
  assert.equal(head.title, "Linen tee");
  assert.equal(head.description, "Soft linen, cut loose.");
  assert.equal(head.image, "/media/tee.webp");
  const named = storeHead({
    ...productStore,
    product: {
      ...tee,
      seoTitle: "Linen tee in four sizes",
      seoDescription: "Cut loose.",
      shareImage: "/media/share.webp",
    },
  });
  assert.deepEqual(
    [named.title, named.description, named.image],
    ["Linen tee in four sizes", "Cut loose.", "/media/share.webp"],
  );
});
