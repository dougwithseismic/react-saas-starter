/*
 * "Unlock this page" (PRD 94, part C): a page sold once, as its own store
 * product of kind `page`, linked by store_products.page_id. The page's
 * Access settings make it the first time (one product per page, never
 * listed in the shop, sold as its one variant at the product's price) and
 * lock the page to "Bought a product" naming it. Paying opens the page for
 * the buyer through their order line (ownedProducts), and a refund in full
 * closes it again. Locking the page to anything else takes the product off
 * sale (a draft, its price kept for next time); its buyers keep what they
 * bought should the page be sold again.
 */
import { type ProductPage, storeLimits, unlistedKinds } from "@repo/contracts";
import {
  and,
  count,
  type Database,
  eq,
  inArray,
  isNull,
  like,
  notInArray,
  or,
  schema,
  type Transaction,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import { owningStatuses } from "./owned.js";

const {
  pages,
  storeProducts: products,
  storeVariants: variants,
  storeOrders: orders,
  storeOrderItems: items,
} = schema;
type Reader = Pick<Database, "select">;
type ProductRow = typeof products.$inferSelect;

/**
 * A product the shop lists: on sale, and not a page's own (sold from its
 * page alone, with no product page, feed entry or search result).
 */
export const listedProduct = and(
  eq(products.status, "active"),
  notInArray(products.kind, [...unlistedKinds]),
);

/** Refused: a page given away has a free lock instead. */
export const freePage = () =>
  new HTTPException(400, {
    message:
      "A page can't be sold for nothing: to give it away, choose Signed in or Free with your email in its Access settings",
  });

/** A page's own product, if it has been sold. */
export async function pageProductOf(
  reader: Reader,
  pageId: string,
): Promise<ProductRow | undefined> {
  const [row] = await reader
    .select()
    .from(products)
    .where(eq(products.pageId, pageId))
    .limit(1);
  return row;
}

/** The page a page product sells, for its editor in Admin → Store. */
export async function productPage(
  reader: Reader,
  pageId: string | null,
): Promise<ProductPage | undefined> {
  if (!pageId) return undefined;
  const [row] = await reader
    .select({
      id: pages.id,
      title: pages.title,
      slug: pages.slug,
      published: pages.published,
    })
    .from(pages)
    .where(eq(pages.id, pageId));
  return row ? { ...row, published: row.published !== null } : undefined;
}

/** The first of the page's address, then `-unlock`, `-unlock-2`… free among products. */
async function freeSlug(reader: Reader, slug: string) {
  // A nested page's last part: "guides/pricing" sells as "pricing".
  const base = (slug.split("/").at(-1) || "page").slice(
    0,
    storeLimits.slug - 10,
  );
  const taken = new Set(
    (
      await reader
        .select({ slug: products.slug })
        .from(products)
        .where(or(eq(products.slug, base), like(products.slug, `${base}-%`)))
    ).map((row) => row.slug),
  );
  const options = [`${base}-unlock`];
  for (let n = 2; options.length < 50; n++) options.push(`${base}-unlock-${n}`);
  const free = options.find((each) => !taken.has(each));
  if (!free)
    throw new HTTPException(409, {
      message: "Every address for this page's product is taken",
    });
  return free;
}

/**
 * Puts a page on sale at a price, inside the caller's transaction (which
 * holds the page's row): makes its product the first time, else prices it
 * and makes it active again. Returns the product's id.
 */
export async function sellPage(
  tx: Transaction,
  actorId: string,
  page: { id: string; slug: string; title: string; description: string },
  price: number,
  at: Date,
): Promise<string> {
  const existing = await pageProductOf(tx, page.id);
  if (existing) {
    await tx
      .update(products)
      .set({
        price,
        status: "active",
        updatedBy: actorId,
        updatedAt: at,
        publishedAt: existing.publishedAt ?? at,
      })
      .where(eq(products.id, existing.id));
    return existing.id;
  }
  const id = crypto.randomUUID();
  await tx.insert(products).values({
    id,
    slug: await freeSlug(tx, page.slug),
    title: page.title,
    description: page.description,
    kind: "page",
    pageId: page.id,
    status: "active",
    price,
    createdBy: actorId,
    updatedBy: actorId,
    createdAt: at,
    updatedAt: at,
    publishedAt: at,
  });
  // It sells as its one variant, at the product's price.
  await tx.insert(variants).values({
    id: crypto.randomUUID(),
    productId: id,
    position: 0,
    createdAt: at,
    updatedAt: at,
  });
  return id;
}

/**
 * Takes a page's product off sale when its lock no longer names it (`named`,
 * the products the lock names now): back to a draft (an archived one stays
 * archived), price and orders kept.
 */
export async function stopSellingPage(
  tx: Transaction,
  actorId: string,
  pageId: string,
  named: readonly string[],
  at: Date,
) {
  await tx
    .update(products)
    .set({ status: "draft", updatedBy: actorId, updatedAt: at })
    .where(
      and(
        eq(products.pageId, pageId),
        eq(products.status, "active"),
        named.length ? notInArray(products.id, [...named]) : undefined,
      ),
    );
}

/** How many paid orders bought a product, refunds left out. */
export async function soldCount(reader: Reader, productId: string) {
  const [row] = await reader
    .select({ sold: count(orders.id) })
    .from(items)
    .innerJoin(orders, eq(orders.id, items.orderId))
    .where(
      and(
        eq(items.productId, productId),
        isNull(items.revokedAt),
        isNull(orders.cancelledAt),
        inArray(orders.status, [...owningStatuses]),
      ),
    );
  return row?.sold ?? 0;
}
