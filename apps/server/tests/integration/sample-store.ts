import { templateStore } from "@repo/contracts";
import { type Database, inArray, schema } from "@repo/db";

/**
 * Installing the site template adds the sample store (PRD 98) to a store
 * with nothing in it. A suite that installs the template calls this first
 * and the function it returns last, which takes out the samples it added
 * (and leaves them if they were there before).
 */
export async function sampleStoreCleanup(db: Database) {
  // The sample bundle (PRD 93, part D1) goes with what it holds, first:
  // its items keep the products they name from being deleted.
  const bundleIds = templateStore.bundles.map((product) => product.id);
  // The sample course's product (PRD 99, part C1) is one of the products.
  const productIds = [
    ...templateStore.products,
    ...templateStore.courseProducts,
  ].map((product) => product.id);
  const categoryIds = templateStore.categories.map((category) => category.id);
  const [had] = await db
    .select({ id: schema.storeProducts.id })
    .from(schema.storeProducts)
    .where(inArray(schema.storeProducts.id, [...bundleIds, ...productIds]))
    .limit(1);
  return async () => {
    if (had) return;
    await db
      .delete(schema.storeProducts)
      .where(inArray(schema.storeProducts.id, bundleIds));
    await db
      .delete(schema.storeProducts)
      .where(inArray(schema.storeProducts.id, productIds));
    await db
      .delete(schema.storeCategories)
      .where(inArray(schema.storeCategories.id, categoryIds));
  };
}
