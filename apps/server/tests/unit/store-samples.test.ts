import assert from "node:assert/strict";
import { statSync } from "node:fs";
import test from "node:test";
import {
  activationIssues,
  categoryInputSchema,
  fitForBusinessChapters,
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

test("the copy claims nothing the store can't back up", () => {
  const claims =
    /best[- ]?sell|most popular|\blove[sd]?\b|\brated\b|\bratings?\b|\breviews\b|testimonial|copies sold|\bstars?\b|\baward/i;
  const texts = [
    ...products.flatMap((p) => [
      p.input.title,
      p.input.description ?? "",
      p.input.seoTitle ?? "",
      p.input.seoDescription ?? "",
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
});
