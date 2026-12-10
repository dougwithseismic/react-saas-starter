/*
 * License keys in the demo's sample data (PRD 150): the sample spreadsheet
 * model issues a key, allowing three activations, so the sample order that
 * bought it (see demo/sample-orders.ts) is paid with one, through the
 * store's order writer like any other. Its key's id starts `sample_`, so
 * the read-only demo account reads it whole, and it's active on one sample
 * device. Removing the sample orders removes their keys with them.
 */
import { sampleDataPrefix } from "@repo/contracts";
import { type Database, eq, schema } from "@repo/db";

const { licenseActivations, licenseKeys, licenseProducts, storeProducts } =
  schema;
type Executor = Pick<Database, "select" | "insert">;

export const sampleLicenseProductId = `${sampleDataPrefix}product_unit_economics_model`;

/** The sample product's setting, if the sample products are there. */
export async function addSampleLicenseSetting(runner: Executor) {
  const [product] = await runner
    .select({ id: storeProducts.id })
    .from(storeProducts)
    .where(eq(storeProducts.id, sampleLicenseProductId));
  if (!product) return false;
  await runner
    .insert(licenseProducts)
    .values({ productId: product.id, enabled: true, activationLimit: 3 })
    .onConflictDoNothing({ target: licenseProducts.productId });
  return true;
}

/** One sample device on each sample key, once. */
export async function addSampleActivations(runner: Executor) {
  const keys = await runner
    .select({ id: licenseKeys.id, createdAt: licenseKeys.createdAt })
    .from(licenseKeys)
    .where(eq(licenseKeys.productId, sampleLicenseProductId));
  const samples = keys.filter((key) => key.id.startsWith(sampleDataPrefix));
  if (!samples.length) return 0;
  const added = await runner
    .insert(licenseActivations)
    .values(
      samples.map((key) => ({
        id: `${sampleDataPrefix}activation_${key.id.slice(sampleDataPrefix.length)}`,
        licenseId: key.id,
        name: "Office MacBook Pro",
        createdAt: new Date(key.createdAt.getTime() + 20 * 60_000),
      })),
    )
    .onConflictDoNothing({ target: licenseActivations.id })
    .returning({ id: licenseActivations.id });
  return added.length;
}
