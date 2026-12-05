/*
 * A course sold alone in the store (PRD 99, part C1). The course's page in
 * Admin → Courses puts it on sale: that makes (the first time) or updates
 * one store product of kind `course`, linked by store_products.course_id.
 * The price lives on that product and nowhere else; Admin → Store edits the
 * same row, and shows a link back to the course. Paying for it opens the
 * course through its order line, as a bundle's course does (courseGrants),
 * and a refund in full closes it again.
 */
import {
  type AdminCourseSale,
  activationIssues,
  type CourseSale,
  type CourseSaleInput,
  type ProductCourse,
  type PublicCourseSale,
  storeLimits,
} from "@repo/contracts";
import {
  and,
  asc,
  type Database,
  eq,
  isNull,
  like,
  or,
  schema,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import { planOnSale } from "./instalments.js";

const { storeProducts: products, storeVariants: variants, courses } = schema;
type Reader = Pick<Database, "select">;
type ProductRow = typeof products.$inferSelect;

export const unpublishedCourse = () =>
  new HTTPException(400, {
    message: "Publish the course before you put it on sale",
  });
export const freeCourse = () =>
  new HTTPException(400, {
    message:
      "A course can't be sold for nothing: to give it away, make it Free with an account on its Access tab instead",
  });

/** Whether a course is on the site, which selling it needs. */
export async function coursePublished(reader: Reader, courseId: string) {
  const [row] = await reader
    .select({ status: courses.status })
    .from(courses)
    .where(eq(courses.id, courseId));
  return row?.status === "published";
}

/** A course product's course, as Admin → Store and its page show it. */
export async function productCourse(
  reader: Reader,
  courseId: string | null,
): Promise<ProductCourse | undefined> {
  if (!courseId) return undefined;
  const [row] = await reader
    .select({
      id: courses.id,
      title: courses.title,
      slug: courses.slug,
      status: courses.status,
    })
    .from(courses)
    .where(eq(courses.id, courseId));
  return row
    ? {
        id: row.id,
        title: row.title,
        slug: row.slug,
        published: row.status === "published",
      }
    : undefined;
}

/** The first of the course's address, then `-course`, `-course-2`… free among products. */
async function freeSlug(reader: Reader, slug: string) {
  const base = slug.slice(0, storeLimits.slug - 10);
  const taken = new Set(
    (
      await reader
        .select({ slug: products.slug })
        .from(products)
        .where(or(eq(products.slug, base), like(products.slug, `${base}-%`)))
    ).map((row) => row.slug),
  );
  const options = [base, `${base}-course`];
  for (let n = 2; options.length < 50; n++) options.push(`${base}-course-${n}`);
  const free = options.find((each) => !taken.has(each));
  if (!free)
    throw new HTTPException(409, {
      message: "Every address for this course's product is taken",
    });
  return free;
}

const saleOf = (row: ProductRow, published: boolean): CourseSale => ({
  productId: row.id,
  slug: row.slug,
  status: row.status as CourseSale["status"],
  price: row.price,
  compareAtPrice: row.compareAtPrice,
  onSale: row.status === "active" && published && row.price !== null,
});

export function createCourseSales(
  db: Database,
  deps: {
    currency: () => Promise<string>;
    buying: () => Promise<{ checkout: boolean; checkoutPreview: boolean }>;
  },
) {
  async function courseRow(reader: Reader, courseId: string) {
    const [row] = await reader
      .select()
      .from(courses)
      .where(eq(courses.id, courseId));
    if (!row)
      throw new HTTPException(404, { message: "That course doesn't exist" });
    return row;
  }
  const productFor = async (reader: Reader, courseId: string) =>
    (
      await reader
        .select()
        .from(products)
        .where(eq(products.courseId, courseId))
        .limit(1)
    )[0];

  async function adminSale(courseId: string): Promise<AdminCourseSale> {
    const [course, product, currency] = await Promise.all([
      courseRow(db, courseId),
      productFor(db, courseId),
      deps.currency(),
    ]);
    const published = course.status === "published";
    return {
      sale: product ? saleOf(product, published) : null,
      currency,
      coursePublished: published,
    };
  }

  return {
    adminSale,

    /**
     * Puts a course on sale at a price (making its product the first time)
     * or takes it off, which makes the product a draft: its orders, and
     * its price for next time, stay. The course row is locked, so two saves
     * at once make one product.
     */
    async sell(actorId: string, courseId: string, input: CourseSaleInput) {
      await db.transaction(async (tx) => {
        const [course] = await tx
          .select()
          .from(courses)
          .where(eq(courses.id, courseId))
          .for("update");
        if (!course)
          throw new HTTPException(404, {
            message: "That course doesn't exist",
          });
        if (input.onSale && course.status !== "published")
          throw unpublishedCourse();
        // Free goes through its access, which needs no checkout.
        if (input.price <= 0) throw freeCourse();
        const existing = await productFor(tx, courseId);
        const media = existing?.media.length
          ? existing.media
          : course.cover
            ? [{ src: course.cover.src, alt: course.cover.alt }]
            : [];
        if (
          input.onSale &&
          activationIssues({ media, price: input.price, variants: [] }).length
        )
          throw new HTTPException(400, {
            message:
              "Give the course a cover image (or its product one, in Admin → Store) before you put it on sale",
          });
        const at = new Date();
        // Taking it off sale leaves an archived product archived.
        const status = input.onSale
          ? "active"
          : existing?.status === "archived"
            ? "archived"
            : "draft";
        if (existing) {
          await tx
            .update(products)
            .set({
              price: input.price,
              status,
              media,
              updatedBy: actorId,
              updatedAt: at,
              publishedAt:
                status === "active" && !existing.publishedAt
                  ? at
                  : existing.publishedAt,
            })
            .where(eq(products.id, existing.id));
          return;
        }
        const id = crypto.randomUUID();
        await tx.insert(products).values({
          id,
          slug: await freeSlug(tx, course.slug),
          title: course.title,
          description: course.summary,
          kind: "course",
          courseId,
          status,
          media,
          price: input.price,
          seoTitle: course.seoTitle,
          seoDescription: course.seoDescription,
          createdBy: actorId,
          updatedBy: actorId,
          createdAt: at,
          updatedAt: at,
          publishedAt: status === "active" ? at : null,
        });
        // It sells as its one variant, at the product's price.
        await tx.insert(variants).values({
          id: crypto.randomUUID(),
          productId: id,
          position: 0,
          createdAt: at,
          updatedAt: at,
        });
      });
      return adminSale(courseId);
    },

    /**
     * What a course's page needs to sell it, by course id: null unless its
     * product is active, priced and the course published.
     */
    async publicSale(courseId: string): Promise<PublicCourseSale | null> {
      const [row] = await db
        .select({ product: products, variantId: variants.id })
        .from(products)
        .innerJoin(courses, eq(courses.id, products.courseId))
        .innerJoin(variants, eq(variants.productId, products.id))
        .where(
          and(
            eq(products.courseId, courseId),
            eq(products.status, "active"),
            eq(courses.status, "published"),
          ),
        )
        .orderBy(asc(variants.position))
        .limit(1);
      if (!row || row.product.price === null) return null;
      const [currency, buying] = await Promise.all([
        deps.currency(),
        deps.buying(),
      ]);
      return {
        productId: row.product.id,
        slug: row.product.slug,
        variantId: row.variantId,
        price: row.product.price,
        compareAtPrice: row.product.compareAtPrice,
        currency,
        ...buying,
        instalments: planOnSale(row.product, row.product.price),
      };
    },
  };
}
export type CourseSales = ReturnType<typeof createCourseSales>;

/**
 * The part of a paid order that bought courses sold alone, for an
 * affiliate's commission on it (affiliates' course sale listeners): the
 * courses' share of the lines, applied to what was paid less shipping, and
 * to its tax less shipping's (`shippingTax`, from the paid event's
 * session). Bundles earn nothing, so their lines don't count. Null when
 * the order bought no course.
 *
 * What has come back (refunds and lost chargebacks, which the order counts
 * together) comes off the rest of the order first: refunding a mug or the
 * shipping leaves the courses' part alone. Once every course line is taken
 * back (a full refund, or an admin picking the course in a refund), all of
 * the courses' part has come back. Chargebacks count first within it.
 */
export async function courseSaleOf(
  reader: Reader,
  order: Pick<
    typeof schema.storeOrders.$inferSelect,
    | "id"
    | "subtotal"
    | "shipping"
    | "tax"
    | "total"
    | "amountRefunded"
    | "amountDisputed"
  >,
  shippingTax = 0,
) {
  const items = schema.storeOrderItems;
  const lines = await reader
    .select({
      unitPrice: items.unitPrice,
      quantity: items.quantity,
      revokedAt: items.revokedAt,
    })
    .from(items)
    .where(
      and(
        eq(items.orderId, order.id),
        eq(items.kind, "course"),
        isNull(items.bundleLineId),
      ),
    );
  if (lines.length === 0 || order.subtotal <= 0 || order.total <= 0)
    return null;
  const sold = lines.reduce(
    (sum, line) => sum + line.unitPrice * line.quantity,
    0,
  );
  const share = Math.min(1, sold / order.subtotal);
  const amountPaid = Math.round(
    Math.max(0, order.total - order.shipping) * share,
  );
  const back = Math.min(order.total, order.amountRefunded);
  const coursesBack = lines.every((line) => line.revokedAt)
    ? amountPaid
    : Math.min(amountPaid, Math.max(0, back - (order.total - amountPaid)));
  const disputed = Math.min(coursesBack, order.amountDisputed);
  return {
    amountPaid,
    tax: Math.min(
      amountPaid,
      Math.round(Math.max(0, order.tax - shippingTax) * share),
    ),
    refunded: coursesBack - disputed,
    disputed,
  };
}

/**
 * One payment of a payment plan's course (PRD 126), for the commission on
 * it: what that payment paid, its tax, and what's come back of it (its own
 * refunds and lost chargebacks, chargebacks first; all of it once the
 * course is taken back). A plan buys one course alone, so all of each
 * payment is the course's. Null when the order bought no course, or the
 * payment isn't one of its paid ones.
 */
export async function planSaleOf(
  reader: Reader,
  orderId: string,
  paymentIntentId: string,
) {
  const items = schema.storeOrderItems;
  const payments = schema.storeOrderInstalments;
  const refunds = schema.storePaymentRefunds;
  const [line] = await reader
    .select({ revokedAt: items.revokedAt })
    .from(items)
    .where(
      and(
        eq(items.orderId, orderId),
        eq(items.kind, "course"),
        isNull(items.bundleLineId),
      ),
    )
    .limit(1);
  const [payment] = await reader
    .select({
      amount: payments.amount,
      tax: payments.tax,
      refunded: refunds.refunded,
      fullyRefunded: refunds.fullyRefunded,
      disputed: refunds.disputed,
    })
    .from(payments)
    .leftJoin(refunds, eq(refunds.paymentIntentId, payments.paymentIntentId))
    .where(
      and(
        eq(payments.orderId, orderId),
        eq(payments.paymentIntentId, paymentIntentId),
        eq(payments.status, "paid"),
      ),
    )
    .limit(1);
  if (!line || !payment || payment.amount <= 0) return null;
  const amountPaid = payment.amount;
  const back = line.revokedAt
    ? amountPaid
    : Math.min(
        amountPaid,
        (payment.fullyRefunded ? amountPaid : (payment.refunded ?? 0)) +
          (payment.disputed ?? 0),
      );
  const disputed = Math.min(back, payment.disputed ?? 0);
  return {
    amountPaid,
    tax: Math.min(amountPaid, payment.tax),
    refunded: back - disputed,
    disputed,
  };
}
