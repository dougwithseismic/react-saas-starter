/*
 * Order bumps (PRD 126, part A1): a product offers one more product at
 * checkout, with one tick box, in the same payment. The bump is a download
 * or a course with one variant (`bumpKinds`), so ticking it never changes
 * where or how the order goes, and one tick adds one. Ticked, it's a cart
 * line marked `bump`, priced at the offering product's bump price while a
 * line of that product is in the cart; from there it's sold, paid,
 * granted and refunded like any line.
 */
import {
  type AdminBump,
  type BumpCandidates,
  type BumpInput,
  bumpDefaultText,
  bumpPriceProblem,
  type CartBump,
  isBumpKind,
  variantPrice,
} from "@repo/contracts";
import {
  and,
  asc,
  desc,
  eq,
  ilike,
  inArray,
  ne,
  or,
  schema,
  sql,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import { courseGrants } from "../courses/service.js";
import type { Executor } from "./cart.js";

const { storeProducts: products, storeVariants: variants } = schema;
type ProductRow = typeof products.$inferSelect;
type BundleItemRow = Pick<
  typeof schema.storeBundleItems.$inferSelect,
  "courseId"
>;
type VariantRow = typeof variants.$inferSelect;
type Row = {
  item: { bump: boolean; variantId: string };
  product: ProductRow | null;
};
/** A cart line priced, with a bundle's items: what bumpOffer reads. */
type PricedLine = {
  row: Row;
  priced: { price: number };
  bundle: {
    items: { item: BundleItemRow; product: ProductRow | null }[];
  } | null;
  bump?: true;
};

/** The product offering checkout's bump: the first line's on sale that offers one. */
function offeringIn(rows: Row[]) {
  return (
    rows.find(
      ({ item, product }) =>
        !item.bump && product?.status === "active" && !!product.bumpProductId,
    )?.product ?? null
  );
}

/**
 * The cart's line sold as its order bump, with its bump price (null: its
 * own): the line ticked in for the product the cart offers now, while
 * that product can still be a bump (a download or a course with one
 * variant). Null when there's none: a line ticked in that no longer is
 * one sells at its own price like any line.
 */
export async function bumpLineIn(
  executor: Executor,
  rows: Row[],
): Promise<{ variantId: string; price: number | null } | null> {
  const offering = offeringIn(rows);
  const line = offering
    ? rows.find(
        ({ item, product }) =>
          item.bump && product?.id === offering.bumpProductId,
      )
    : undefined;
  if (!offering || !line?.product || !isBumpKind(line.product.kind))
    return null;
  const [{ count } = { count: 0 }] = await executor
    .select({ count: sql<number>`count(*)::int` })
    .from(variants)
    .where(eq(variants.productId, line.product.id));
  return Number(count) === 1
    ? { variantId: line.item.variantId, price: offering.bumpPrice }
    : null;
}

/** Why a product can't be an order bump, or null when it can. */
export function bumpProblem(
  product: Pick<ProductRow, "id" | "kind"> | null,
  variantCount: number,
  offeringId: string,
) {
  if (!product) return "That product isn't in the store any more";
  if (product.id === offeringId) return "A product can't be its own bump";
  if (!isBumpKind(product.kind))
    return "A bump is a download or a course: something that doesn't ship";
  if (variantCount !== 1)
    return "A bump has one variant, so one tick adds one: choose a product without options";
  return null;
}

/**
 * Checks a product's bump as it's saved (inside the save's transaction)
 * and returns the columns to write. Undefined leaves them as they are.
 */
export async function bumpColumns(
  tx: Executor,
  productId: string,
  input:
    | (Omit<BumpInput, "price" | "text"> & {
        price: number | null;
        text: string;
      })
    | null
    | undefined,
) {
  if (input === undefined) return {};
  if (input === null)
    return { bumpProductId: null, bumpPrice: null, bumpText: "" };
  const [product] = await tx
    .select()
    .from(products)
    .where(eq(products.id, input.productId))
    .for("share");
  const list = product
    ? await tx.select().from(variants).where(eq(variants.productId, product.id))
    : [];
  const variant = list[0];
  const problem =
    bumpProblem(product ?? null, list.length, productId) ??
    bumpPriceProblem(
      input.price,
      product && variant ? (variantPrice(product, variant) ?? null) : null,
    );
  if (problem) throw new HTTPException(400, { message: problem });
  return {
    bumpProductId: input.productId,
    bumpPrice: input.price,
    bumpText: input.text,
  };
}

/** Whether a course product's course is published (a draft isn't sold). */
async function coursePublished(executor: Executor, courseId: string | null) {
  if (!courseId) return false;
  const [row] = await executor
    .select({ id: schema.courses.id })
    .from(schema.courses)
    .where(
      and(
        eq(schema.courses.id, courseId),
        eq(schema.courses.status, "published"),
      ),
    );
  return !!row;
}

/** A product's bump as its editor shows it, with why it isn't offered now. */
export async function adminBumpOf(
  executor: Executor,
  row: Pick<ProductRow, "id" | "bumpProductId" | "bumpPrice" | "bumpText">,
): Promise<AdminBump | null> {
  if (!row.bumpProductId) return null;
  const [product] = await executor
    .select()
    .from(products)
    .where(eq(products.id, row.bumpProductId));
  if (!product) return null;
  const list = await executor
    .select()
    .from(variants)
    .where(eq(variants.productId, product.id));
  const variant = list[0] ?? null;
  const regularPrice = variant
    ? (variantPrice(product, variant) ?? null)
    : null;
  const issue =
    bumpProblem(product, list.length, row.id) ??
    (product.status !== "active"
      ? `${product.title} isn't on sale, so checkout doesn't offer it`
      : regularPrice === null
        ? `${product.title} has no price, so checkout doesn't offer it`
        : product.kind === "course" &&
            !(await coursePublished(executor, product.courseId))
          ? `Its course isn't published, so checkout doesn't offer it`
          : null);
  return {
    productId: product.id,
    title: product.title,
    slug: product.slug,
    kind: product.kind as AdminBump["kind"],
    image: variant?.image ?? product.media[0]?.src ?? null,
    regularPrice,
    price: row.bumpPrice,
    text: row.bumpText,
    issue,
  };
}

/** What the bump picker finds: downloads and courses with one variant. */
export async function bumpCandidates(
  executor: Executor,
  q: string | undefined,
  exclude?: string,
): Promise<BumpCandidates> {
  const term = q ? `%${q.replace(/[%_\\]/g, "\\$&")}%` : null;
  const rows = await executor
    .select()
    .from(products)
    .where(
      and(
        inArray(products.kind, ["digital", "course"]),
        ne(products.status, "archived"),
        exclude ? ne(products.id, exclude) : undefined,
        sql`(select count(*) from ${variants} where ${variants.productId} = ${products.id}) = 1`,
        term
          ? or(ilike(products.title, term), ilike(products.slug, term))
          : undefined,
      ),
    )
    .orderBy(desc(products.updatedAt))
    .limit(20);
  const variantRows = rows.length
    ? await executor
        .select()
        .from(variants)
        .where(
          inArray(
            variants.productId,
            rows.map((row) => row.id),
          ),
        )
        .orderBy(asc(variants.position))
    : [];
  return {
    products: rows.map((row) => {
      const variant = variantRows.find((each) => each.productId === row.id);
      return {
        id: row.id,
        title: row.title,
        slug: row.slug,
        kind: row.kind as BumpCandidates["products"][number]["kind"],
        status: row.status as BumpCandidates["products"][number]["status"],
        image: variant?.image ?? row.media[0]?.src ?? null,
        price: variant ? (variantPrice(row, variant) ?? null) : row.price,
      };
    }),
  };
}

/**
 * Whether another line already gets the buyer this product: a line of it
 * or of the same course, or a bundle holding either.
 */
function heldElsewhere(priced: PricedLine[], product: ProductRow) {
  const same = (other: Pick<ProductRow, "id" | "courseId"> | null) =>
    !!other &&
    (other.id === product.id ||
      (!!product.courseId && other.courseId === product.courseId));
  return priced.some(
    ({ row, bundle }) =>
      !row.item.bump &&
      (same(row.product) ||
        !!bundle?.items.some(
          (loaded) =>
            same(loaded.product) ||
            (!!product.courseId && loaded.item.courseId === product.courseId),
        )),
  );
}

/**
 * The order bump a cart is offered (PRD 126, part A1): the first line
 * whose product offers one, while that bump is on sale (a published
 * course's, in stock), no other line gets the buyer it already (bundles
 * included), and, for a course, the buyer is signed in and hasn't got it.
 * `added` when its line is in, so the box can take it out again.
 */
export async function bumpOffer(
  executor: Executor,
  rows: Row[],
  priced: PricedLine[],
  buyer: { userId: string | null },
  inStock: (product: ProductRow, variant: VariantRow) => Promise<boolean>,
): Promise<CartBump | null> {
  const offering = offeringIn(rows);
  if (!offering?.bumpProductId) return null;
  const [product] = await executor
    .select()
    .from(products)
    .where(eq(products.id, offering.bumpProductId));
  if (product?.status !== "active") return null;
  const list = await executor
    .select()
    .from(variants)
    .where(eq(variants.productId, product.id));
  const variant = list[0];
  if (!variant || bumpProblem(product, list.length, offering.id)) return null;
  const regularPrice = variantPrice(product, variant);
  if (regularPrice === null || regularPrice === undefined) return null;
  if (!variant.available) return null;
  const line = priced.find(
    (each) => each.bump && each.row.product?.id === product.id,
  );
  if (!line) {
    // Paid for twice otherwise, or, for a course, refused at checkout.
    if (heldElsewhere(priced, product)) return null;
    if (product.kind === "course") {
      if (!buyer.userId) return null;
      if (!(await coursePublished(executor, product.courseId))) return null;
      const [learner] = await executor
        .select({
          id: schema.user.id,
          email: schema.user.email,
          emailVerified: schema.user.emailVerified,
        })
        .from(schema.user)
        .where(eq(schema.user.id, buyer.userId));
      if (
        !learner ||
        (await courseGrants(executor, learner)).includes(product.courseId ?? "")
      )
        return null;
    }
    if (!(await inStock(product, variant))) return null;
  }
  return {
    variantId: variant.id,
    productId: product.id,
    title: product.title,
    image: variant.image ?? product.media[0]?.src ?? null,
    kind: product.kind as CartBump["kind"],
    // Never more than its own price, which a sale may have taken lower.
    price: line
      ? line.priced.price
      : Math.min(offering.bumpPrice ?? regularPrice, regularPrice),
    regularPrice,
    text: offering.bumpText || bumpDefaultText(product.title),
    added: !!line,
  };
}
