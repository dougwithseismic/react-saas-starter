import assert from "node:assert/strict";
import { statSync } from "node:fs";
import test from "node:test";
import {
  activationIssues,
  bumpPriceProblem,
  categoryInputSchema,
  fitForBusinessChapters,
  instalmentProblem,
  instalmentTotal,
  isBumpKind,
  productInputSchema,
  sampleIdPrefix,
  storeArt,
  storeImages,
  templateStore,
  variantCombinations,
} from "@repo/contracts";
import {
  createStoreSamples,
  sampleCategoryRow,
  sampleProductRow,
  sampleState,
  untouchedSamples,
} from "../../src/modules/store/samples.js";

// The site template's sample store (PRD 98, part A): the catalogue itself,
// and which samples count as untouched (the badge, and what Remove sample
// products deletes). The database half is in tests/integration.

const { products, categories } = templateStore;
const at = new Date("2026-12-01T12:00:00Z");
const publicDir = new URL("../../../web/public", import.meta.url);
const byKey = (key: string) => {
  const found = products.find((p) => p.id === `sample_product_${key}`);
  assert.ok(found, key);
  return found;
};

test("the catalogue: twelve products in five categories, each valid", () => {
  assert.equal(products.length, 12);
  assert.equal(categories.length, 5);
  const ids = [...products, ...categories].map((row) => row.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids) assert.ok(id.startsWith(sampleIdPrefix), id);
  const slugs = products.map((p) => p.input.slug);
  assert.equal(new Set(slugs).size, slugs.length);
  const variantIds = products.flatMap((p) => p.input.variants.map((v) => v.id));
  assert.equal(new Set(variantIds).size, variantIds.length);

  for (const product of products) {
    const input = productInputSchema.parse(product.input);
    // One variant per combination, in the combinations' order.
    assert.deepEqual(
      input.variants.map((variant) => variant.options),
      variantCombinations(input.options),
      product.id,
    );
    for (const variant of product.input.variants)
      assert.ok(variant.id?.startsWith("sample_variant_"), product.id);
    // On sale means it could go on sale: a price and a cover.
    if (input.status === "active")
      assert.deepEqual(activationIssues(input), [], product.id);
    // Two to five images, all the template's own, all described.
    assert.ok(input.media.length >= 2 && input.media.length <= 5, product.id);
    for (const item of input.media) {
      assert.ok(storeImages.includes(item.src), item.src);
      assert.ok(item.alt.length > 20, `${item.src} has alt text`);
    }
    for (const variant of input.variants)
      if (variant.image) assert.ok(storeImages.includes(variant.image));
    if (input.shareImage) assert.ok(storeImages.includes(input.shareImage));
    assert.ok(product.daysAgo > 0, product.id);
  }
  for (const category of categories) {
    categoryInputSchema.parse(category.input);
    assert.ok(storeImages.includes(category.input.image ?? ""), category.id);
    for (const id of category.input.productIds)
      assert.ok(
        products.some((p) => p.id === id),
        `${category.id} lists ${id}`,
      );
    if (category.input.parentId)
      assert.ok(categories.some((c) => c.id === category.input.parentId));
  }
  // A product's categories are exactly the ones that list it.
  for (const product of products)
    assert.deepEqual(
      [...product.input.categoryIds].sort(),
      categories
        .filter((c) => c.input.productIds.includes(product.id))
        .map((c) => c.id)
        .sort(),
    );
});

test("every store image is on disk, a WebP under 200 KB, with alt text", () => {
  assert.equal(new Set(storeImages).size, storeImages.length);
  for (const src of storeImages) {
    const size = statSync(new URL(`.${src}`, `${publicDir.href}/`)).size;
    assert.ok(src.endsWith(".webp"), src);
    assert.ok(size < 200 * 1024, `${src} is ${size} bytes`);
  }
  assert.deepEqual(
    storeArt.map((image) => image.src),
    storeImages,
  );
  for (const image of storeArt) assert.ok(image.alt, image.src);
});

test("the states the store shows: first in Guides, compare-at, sold out, low stock, a draft", () => {
  const guides = categories.find((c) => c.id === "sample_category_guides");
  assert.equal(guides?.input.productIds[0], "sample_product_fit_for_business");
  assert.equal(guides?.input.sort, "manual");

  const ffb = byKey("fit_for_business");
  assert.equal(ffb.input.kind, "digital");
  assert.deepEqual(
    ffb.input.variants.map((v) => [
      v.options[0],
      v.price ?? null,
      v.compareAtPrice ?? null,
    ]),
    [
      ["Guide", null, null],
      ["Guide + workbook", 4900, 5800],
      ["Team licence, up to 10 people", 14900, null],
    ],
  );
  assert.equal(ffb.input.price, 2900);
  for (const [index, chapter] of fitForBusinessChapters.entries())
    assert.ok(
      (ffb.input.description ?? "").includes(`${index + 1}. ${chapter}`),
      chapter,
    );

  const tee = byKey("default_alive_tee");
  const bone = tee.input.variants.find(
    (v) => v.options[0] === "Bone" && v.options[1] === "XXL",
  );
  assert.equal(bone?.stock, 0);
  assert.equal(tee.input.trackStock, true);
  assert.equal(tee.input.sellWhenOut, false);

  const notebook = byKey("founders_notebook");
  const lined = notebook.input.variants.find((v) => v.options[0] === "Lined");
  const linedStock = lined?.stock ?? 0;
  assert.ok(linedStock > 0 && linedStock <= 5);

  const mug = byKey("ship_it_mug");
  assert.equal(mug.input.variants[0]?.stock, 0);
  assert.equal(mug.input.sellWhenOut, false);

  assert.equal(byKey("hiring_handbook").input.status, "draft");
});

test("two samples show PRD 126: a payment plan that adds up to the price, and an order bump at less than its own", () => {
  // Investor Update Templates: three monthly payments, its price in all.
  const planned = products.filter((p) => p.input.instalments);
  assert.deepEqual(
    planned.map((p) => p.id),
    ["sample_product_investor_update_templates"],
  );
  for (const product of planned) {
    const input = productInputSchema.parse(product.input);
    assert.ok(input.instalments);
    assert.equal(input.status, "active");
    assert.equal(
      instalmentProblem(input.instalments, {
        kind: input.kind,
        variants: input.variants.length,
        price: input.price,
      }),
      null,
    );
    assert.deepEqual(input.instalments, { payments: 3, price: 300 });
    assert.equal(instalmentTotal(input.instalments), input.price);
  }

  // The Pricing Playbook offers The Retention Field Manual: a download
  // with one variant, on sale, for less than it costs on its own.
  const offering = products.filter((p) => p.input.bump);
  assert.deepEqual(
    offering.map((p) => p.id),
    ["sample_product_pricing_playbook"],
  );
  for (const product of offering) {
    const input = productInputSchema.parse(product.input);
    assert.ok(input.bump);
    assert.equal(input.status, "active");
    const offered = products.find((p) => p.id === input.bump?.productId);
    assert.ok(offered && offered.id !== product.id);
    assert.equal(offered.id, "sample_product_retention_field_manual");
    assert.ok(isBumpKind(offered.input.kind ?? ""));
    assert.equal(offered.input.status, "active");
    assert.equal(offered.input.variants.length, 1);
    assert.equal(offered.input.price, 1900);
    assert.equal(input.bump.price, 1200);
    assert.equal(
      bumpPriceProblem(input.bump.price, offered.input.price ?? null),
      null,
    );
    assert.ok(input.bump.text.includes(offered.input.title));
    // No bundle holds it, so a cart with a bundle never has it already.
    for (const bundle of templateStore.bundles)
      assert.ok(
        !(bundle.input.bundleItems ?? []).some(
          (item) => item.productId === offered.id,
        ),
      );
  }
  // As the store holds them.
  const playbook = sampleProductRow(byKey("pricing_playbook")).product;
  assert.deepEqual(
    [playbook.bumpProductId, playbook.bumpPrice, playbook.bumpText],
    [
      "sample_product_retention_field_manual",
      1200,
      "Add The Retention Field Manual: why customers leave, and what to do before they do",
    ],
  );
  const templates = sampleProductRow(
    byKey("investor_update_templates"),
  ).product;
  assert.deepEqual(
    [templates.instalments, templates.instalmentPrice],
    [3, 300],
  );
});

test("the copy claims nothing the store can't back up", () => {
  const claims =
    /best[- ]?sell|most popular|\blove[sd]?\b|\brated\b|\bratings?\b|\breviews\b|testimonial|copies sold|\bstars?\b|\baward/i;
  const texts = [
    ...products.flatMap((p) => [
      p.input.title,
      p.input.description ?? "",
      p.input.seoTitle ?? "",
      p.input.seoDescription ?? "",
      p.input.bump?.text ?? "",
    ]),
    ...categories.flatMap((c) => [
      c.input.title,
      c.input.description ?? "",
      c.input.seoDescription ?? "",
    ]),
  ];
  for (const text of texts) assert.doesNotMatch(text, claims);
  // British spelling.
  for (const text of texts)
    assert.doesNotMatch(text, /\bcolor|organiz|optimiz|\bcenter\b|license\b/i);
});

/** The store's rows as the install writes them. */
function installedRows() {
  const productRows = products.map((sample) => {
    const row = sampleProductRow(sample);
    return {
      id: sample.id,
      ...row.product,
      createdBy: null,
      updatedBy: null,
      createdAt: at,
      updatedAt: at,
      publishedAt: at,
    };
  });
  const variantRows = products.flatMap((sample) =>
    sampleProductRow(sample).variants.map((variant) => ({
      ...variant,
      productId: sample.id,
      createdAt: at,
      updatedAt: at,
    })),
  );
  const categoryRows = categories.map((sample) => ({
    id: sample.id,
    position: sample.position,
    ...sampleCategoryRow(sample),
    parentId: sampleCategoryRow(sample).parentId ?? null,
    createdAt: at,
    updatedAt: at,
  }));
  const links = categories.flatMap((category) =>
    category.input.productIds.map((productId, position) => ({
      productId,
      categoryId: category.id,
      position,
    })),
  );
  return {
    products: productRows,
    variants: variantRows,
    categories: categoryRows,
    links,
  };
}

test("untouched samples: what an edit is, and what it takes with it", () => {
  const fresh = untouchedSamples(installedRows());
  assert.equal(fresh.products.size, 12);
  assert.equal(fresh.categories.size, 5);

  // A changed title is an edit; Guides, which holds it, is the admin's too.
  let rows = installedRows();
  const ffb = rows.products.find(
    (p) => p.id === "sample_product_fit_for_business",
  );
  assert.ok(ffb);
  ffb.title = "Fit for Business, second edition";
  let found = untouchedSamples(rows);
  assert.ok(!found.products.has("sample_product_fit_for_business"));
  assert.equal(found.products.size, 11);
  assert.ok(!found.categories.has("sample_category_guides"));
  assert.ok(found.categories.has("sample_category_merch"));

  // So is new stock; and a category under Merch holding it keeps Merch.
  rows = installedRows();
  const mug = rows.variants.find(
    (v) => v.productId === "sample_product_ship_it_mug",
  );
  assert.ok(mug);
  mug.stock = 40;
  found = untouchedSamples(rows);
  assert.ok(!found.products.has("sample_product_ship_it_mug"));
  assert.ok(!found.categories.has("sample_category_desk"));
  assert.ok(!found.categories.has("sample_category_merch"));
  assert.ok(found.categories.has("sample_category_apparel"));

  // Taken out of a category that's still there, the product and the
  // category are both the admin's; so is one put in another category.
  rows = installedRows();
  rows.links = rows.links.filter(
    (link) =>
      !(
        link.productId === "sample_product_fit_for_business_hardback" &&
        link.categoryId === "sample_category_desk"
      ),
  );
  found = untouchedSamples(rows);
  assert.ok(!found.products.has("sample_product_fit_for_business_hardback"));
  assert.ok(!found.categories.has("sample_category_desk"));
  rows = installedRows();
  rows.links.push({
    productId: "sample_product_ship_it_mug",
    categoryId: "sample_category_guides",
    position: 99,
  });
  found = untouchedSamples(rows);
  assert.ok(!found.products.has("sample_product_ship_it_mug"));
  assert.ok(!found.categories.has("sample_category_guides"));

  // Its products put in another order, a category is the admin's; the
  // products stay samples.
  rows = installedRows();
  const guides = rows.links.filter(
    (link) => link.categoryId === "sample_category_guides",
  );
  assert.ok(guides.length > 1);
  for (const link of guides) link.position = guides.length - link.position;
  found = untouchedSamples(rows);
  assert.ok(!found.categories.has("sample_category_guides"));
  assert.equal(found.products.size, 12);

  // A sample product deleted leaves its categories samples.
  rows = installedRows();
  const gone = "sample_product_pricing_playbook";
  rows.products = rows.products.filter((p) => p.id !== gone);
  rows.variants = rows.variants.filter((v) => v.productId !== gone);
  rows.links = rows.links.filter((link) => link.productId !== gone);
  found = untouchedSamples(rows);
  assert.ok(found.categories.has("sample_category_guides"));
  assert.equal(found.categories.size, 5);

  // An admin's own product in a sample category makes it theirs, not the
  // samples in it.
  rows = installedRows();
  rows.links.push({
    productId: "prod_mine",
    categoryId: "sample_category_desk",
    position: 99,
  });
  found = untouchedSamples(rows);
  assert.ok(!found.categories.has("sample_category_desk"));
  assert.equal(found.products.size, 12);

  // A renamed category is the admin's; what's in it stays a sample.
  rows = installedRows();
  const apparel = rows.categories.find(
    (c) => c.id === "sample_category_apparel",
  );
  assert.ok(apparel);
  apparel.title = "Clothing";
  found = untouchedSamples(rows);
  assert.ok(!found.categories.has("sample_category_apparel"));
  assert.ok(!found.categories.has("sample_category_merch"));
  assert.ok(found.products.has("sample_product_default_alive_tee"));

  // Merch deleted: its children move to the top level, which isn't an edit.
  rows = installedRows();
  rows.categories = rows.categories
    .filter((c) => c.id !== "sample_category_merch")
    .map((c) =>
      c.parentId === "sample_category_merch" ? { ...c, parentId: null } : c,
    );
  found = untouchedSamples(rows);
  assert.ok(found.categories.has("sample_category_apparel"));
  assert.ok(found.categories.has("sample_category_desk"));

  // A category of the admin's under Merch keeps Merch.
  rows = installedRows();
  rows.categories.push({
    ...rows.categories[0],
    id: "cat_mine",
    slug: "mine",
    parentId: "sample_category_merch",
  } as (typeof rows.categories)[number]);
  found = untouchedSamples(rows);
  assert.ok(!found.categories.has("sample_category_merch"));
  assert.ok(found.categories.has("sample_category_apparel"));

  // Opening and saving without a change moves only timestamps.
  rows = installedRows();
  for (const row of rows.products) row.updatedAt = new Date();
  for (const row of rows.categories) row.updatedAt = new Date();
  assert.equal(untouchedSamples(rows).products.size, 12);
});

/** The store's rows as a site that had the samples before PRD 126's has them. */
function rowsBeforeOffers() {
  const rows = installedRows();
  for (const row of rows.products)
    Object.assign(row, {
      bumpProductId: null,
      bumpPrice: null,
      bumpText: "",
      instalments: null,
      instalmentPrice: null,
    });
  return rows;
}

test("a sample from before its payment plan or order bump is a sample until it's had them", () => {
  const playbookId = "sample_product_pricing_playbook";
  const templatesId = "sample_product_investor_update_templates";
  const manualId = "sample_product_retention_field_manual";
  type Rows = Parameters<typeof sampleState>[1];
  const state = (id: string, rows: Rows) => {
    const sample = products.find((p) => p.id === id);
    assert.ok(sample);
    return sampleState(sample, rows);
  };

  // As the template has them now.
  const now = installedRows();
  assert.equal(state(playbookId, now), "template");
  assert.equal(state(templatesId, now), "template");
  assert.equal(state(manualId, now), "template");

  // As they were added before: samples still, every one, and their
  // categories.
  let rows: Rows = rowsBeforeOffers();
  assert.equal(state(playbookId, rows), "added");
  assert.equal(state(templatesId, rows), "added");
  assert.equal(state(manualId, rows), "template");
  let found = untouchedSamples(rows);
  assert.equal(found.products.size, 12);
  assert.equal(found.categories.size, 5);

  // Edited as well, it's the admin's.
  rows = rowsBeforeOffers();
  const edited = rows.products.find((p) => p.id === templatesId);
  assert.ok(edited);
  edited.price = 1100;
  assert.equal(state(templatesId, rows), null);

  // Once it has had them (the audit log says so), a product without them
  // is one an admin took them off: theirs, with the categories holding it.
  rows = { ...rowsBeforeOffers(), offered: [playbookId, templatesId] };
  assert.equal(state(playbookId, rows), null);
  assert.equal(state(templatesId, rows), null);
  found = untouchedSamples(rows);
  assert.equal(found.products.size, 10);
  assert.ok(!found.categories.has("sample_category_guides"));
  assert.ok(!found.categories.has("sample_category_templates_and_tools"));
  // With them, it's the template's whatever the log says.
  rows = { ...installedRows(), offered: [playbookId, templatesId] };
  assert.equal(untouchedSamples(rows).products.size, 12);

  // A plan or a bump of the admin's own is an edit.
  rows = installedRows();
  const planned = rows.products.find((p) => p.id === templatesId);
  assert.ok(planned);
  planned.instalmentPrice = 350;
  assert.equal(state(templatesId, rows), null);
  rows = installedRows();
  let playbook = rows.products.find((p) => p.id === playbookId);
  assert.ok(playbook);
  playbook.bumpPrice = 900;
  assert.equal(state(playbookId, rows), null);
  rows = rowsBeforeOffers();
  playbook = rows.products.find((p) => p.id === playbookId);
  assert.ok(playbook);
  playbook.bumpProductId = "sample_product_launch_week_checklist";
  assert.equal(state(playbookId, rows), null);

  // The bump product deleted takes the offer with it, which isn't an edit
  // of the product that offered it: neither as the database leaves the
  // row (the price and the line kept), nor once it's saved without them.
  const kept = installedRows();
  rows = {
    ...kept,
    products: kept.products
      .filter((p) => p.id !== manualId)
      .map((p) => (p.id === playbookId ? { ...p, bumpProductId: null } : p)),
    variants: kept.variants.filter((v) => v.productId !== manualId),
    links: kept.links.filter((link) => link.productId !== manualId),
    offered: [playbookId, templatesId],
  };
  assert.equal(state(playbookId, rows), "template");
  found = untouchedSamples(rows);
  assert.equal(found.products.size, 11);
  assert.ok(found.categories.has("sample_category_guides"));
  playbook = rows.products.find((p) => p.id === playbookId);
  assert.ok(playbook);
  Object.assign(playbook, { bumpPrice: null, bumpText: "" });
  assert.equal(state(playbookId, rows), "template");
  // Pointed at another product instead, it's the admin's.
  playbook.bumpProductId = "sample_product_launch_week_checklist";
  assert.equal(state(playbookId, rows), null);
});

test("the patch's one line about the store", () => {
  const samples = createStoreSamples(null as never);
  const counts = { products: 12, categories: 5 };
  assert.equal(
    samples.describe({ added: counts, reason: null }, false),
    "Store: adds 12 sample products in 5 categories. Admin → Store can remove them.",
  );
  assert.equal(
    samples.describe({ added: counts, reason: null }, true),
    "Store: added 12 sample products in 5 categories. Admin → Store can remove them.",
  );
  assert.equal(
    samples.describe(
      { added: null, reason: "the store already has products" },
      false,
    ),
    "Store: no sample products added, because the store already has products.",
  );
  // The sample bundle (PRD 93, part D1) and the sample course sold alone
  // (PRD 99, part C1) count as products.
  assert.deepEqual(samples.counts, { products: 14, categories: 5 });
  // A sample's payment plan or order bump (PRD 126): given, or left and why.
  const before = { added: null, reason: "they were added before" };
  const plan = {
    id: "sample_product_investor_update_templates",
    title: "Investor Update Templates",
    offer: "a payment plan of 3 monthly payments",
  };
  assert.equal(
    samples.describe(before, false, [], [{ ...plan, reason: null }]),
    "Store: no sample products added, because they were added before. Gives the sample product Investor Update Templates a payment plan of 3 monthly payments.",
  );
  assert.equal(
    samples.describe(
      before,
      true,
      ["The Fit for Business bundle"],
      [{ ...plan, reason: null }],
    ),
    "Store: no sample products added, because they were added before. Added the sample product The Fit for Business bundle. Gave the sample product Investor Update Templates a payment plan of 3 monthly payments.",
  );
  assert.equal(
    samples.describe(before, true, [], [{ ...plan, reason: "it was edited" }]),
    "Store: no sample products added, because they were added before. Left the sample product Investor Update Templates without a payment plan of 3 monthly payments, because it was edited.",
  );
});
