/*
 * A subscription that started from a paywall (PRD 94): the paywall's
 * checkout puts the paywall, page, device and source in the subscription's
 * metadata, and Stripe's webhook turns the subscription's start into one
 * paywall_converted, with its plan and its monthly amount (new MRR). It
 * starts when Stripe first calls it active or trialing: at creation, or
 * when an incomplete one's first payment goes through. A trial counts
 * with `trial: true` and no MRR until it's paid for.
 *
 * A store order a "Bought a product" paywall's Buy started (part C) makes
 * one too, when it's paid: plan "product", with what the paywall's
 * products sold for as its `sale` (not MRR: it's paid once).
 *
 * A subscription's carries the course whose page or lesson the checkout
 * started on (PRD 135): its id, found here from the path when checkout
 * starts, so a course's revenue follows it through a new address or another
 * language; and Stripe's subscription id, so the course's Analytics tab can
 * tell which of them were cancelled or renewed. A store sale needs neither:
 * a course's sales are its order lines.
 */
import {
  courseAddress,
  coursePath,
  lessonAddress,
  paywallMetadataKeys,
  paywallSalePlan,
  paywallSaleSchema,
  planCurrency,
  reservedCourseSlugs,
  siteLanguages,
  splitLanguage,
} from "@repo/contracts";
import { type Database, eq, schema } from "@repo/db";
import type Stripe from "stripe";
import { type PlanPrices, planItem } from "../billing/config.js";

/* The course a checkout started on (PRD 135) ------------------------------ */

const languageCodes = siteLanguages.map((language) => language.code);
const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** An address's optional language prefix: `/fr`, `/pt-br`. */
const languagePrefix = `(/(${languageCodes.map(escaped).join("|")}))?`;

/**
 * The slug of the course an address is on: the course's page or one of
 * its lessons', with or without a language prefix (`/fr/courses/intro`,
 * `/courses/intro/lesson-two`), query and hash aside. Null for any other.
 */
export function courseSlugAt(path: string): string | null {
  const clean = path
    .replace(/[?#].*$/, "")
    .replace(/\/+$/, "")
    .toLowerCase();
  const under = splitLanguage(clean, languageCodes).path;
  const course = courseAddress(under);
  if (course) return course.kind === "course" ? course.slug : null;
  const slug = lessonAddress(under.replace(/^\/+/, ""))?.course;
  return slug && !reservedCourseSlugs.includes(slug) ? slug : null;
}

/** The id of the course an address is on (`courseSlugAt`), or null. */
export async function courseIdAt(
  reader: Pick<Database, "select">,
  path: string,
): Promise<string | null> {
  const slug = courseSlugAt(path);
  if (!slug) return null;
  const [row] = await reader
    .select({ id: schema.courses.id })
    .from(schema.courses)
    .where(eq(schema.courses.slug, slug))
    .limit(1);
  return row?.id ?? null;
}

/**
 * A Postgres regular expression (for `~*`) matching the addresses of a
 * course's page and lessons under any of these slugs, in any language:
 * how a conversion recorded before the course's id was kept is matched.
 */
export function courseAddressPattern(slugs: readonly string[]) {
  const names = slugs.map((slug) => escaped(coursePath(slug)));
  return `^${languagePrefix}(${names.join("|")})(/[^/]+)?/?$`;
}

const perMonth: Record<string, number> = {
  day: 365 / 12,
  week: 52 / 12,
  month: 1,
  year: 1 / 12,
};
/** How many of the price's periods fit in a month. */
const monthlyFactor = (recurring: Stripe.Price.Recurring | null | undefined) =>
  recurring
    ? (perMonth[recurring.interval] ?? 1) /
      Math.max(1, recurring.interval_count ?? 1)
    : 0;

/** Monthly, in the currency's smallest unit, from a recurring price. */
export function monthlyAmount(
  price: Pick<Stripe.Price, "unit_amount" | "recurring"> | null | undefined,
  quantity: number | null | undefined,
) {
  const unit = price?.unit_amount ?? 0;
  if (!unit || !price?.recurring) return 0;
  return Math.round(
    unit * Math.max(1, quantity ?? 1) * monthlyFactor(price.recurring),
  );
}

type Coupon = Pick<
  Stripe.Coupon,
  "percent_off" | "amount_off" | "currency" | "duration"
>;
/**
 * The coupons on the subscription that Stripe sent whole: the expanded
 * discounts, or the one `discount` older API versions carry. A discount
 * sent as an id alone can't be read without calling Stripe, so it isn't
 * taken off (the handbook says so).
 */
function couponsOf(subscription: Stripe.Subscription): Coupon[] {
  const legacy = (subscription as { discount?: unknown }).discount;
  const discounts = [
    ...(subscription.discounts ?? []),
    ...(legacy ? [legacy] : []),
  ];
  const out: Coupon[] = [];
  for (const discount of discounts) {
    if (!discount || typeof discount !== "object") continue;
    const shape = discount as {
      coupon?: unknown;
      source?: { coupon?: unknown };
    };
    const coupon = shape.source?.coupon ?? shape.coupon;
    if (coupon && typeof coupon === "object") out.push(coupon as Coupon);
  }
  return out;
}

/**
 * The monthly amount after the coupons that keep applying (forever, or
 * for some months); one taken off the first invoice only leaves MRR as it is.
 */
export function discountedAmount(
  amount: number,
  subscription: Stripe.Subscription,
  price: Pick<Stripe.Price, "currency" | "recurring"> | null | undefined,
) {
  let left = amount;
  for (const coupon of couponsOf(subscription)) {
    if (coupon.duration === "once") continue;
    if (coupon.percent_off)
      left = left * (1 - Math.min(100, coupon.percent_off) / 100);
    else if (
      coupon.amount_off &&
      (!coupon.currency || coupon.currency === price?.currency)
    )
      left = left - coupon.amount_off * monthlyFactor(price?.recurring);
  }
  return Math.max(0, Math.round(left));
}

const started = new Set<Stripe.Subscription.Status>(["active", "trialing"]);

/**
 * The paywall_converted a subscription's start makes, or null when no
 * paywall started it or it hasn't started (incomplete). `prices` picks the
 * plan's item as billing does.
 */
export function paywallConversion(
  subscription: Stripe.Subscription,
  prices: PlanPrices,
) {
  const metadata = subscription.metadata ?? {};
  const paywall = metadata[paywallMetadataKeys.paywall];
  const organizationId = metadata.organizationId;
  if (!paywall || !organizationId || !started.has(subscription.status))
    return null;
  const item = planItem(prices, subscription.items?.data ?? []);
  const trial = subscription.status === "trialing";
  const text = (key: string) => {
    const value = metadata[key];
    return value ? value.slice(0, 300) : undefined;
  };
  const course = text(paywallMetadataKeys.course);
  return {
    event: "paywall_converted" as const,
    userId: metadata.userId ?? `organization:${organizationId}`,
    properties: {
      organizationId,
      paywall: paywall.slice(0, 200),
      // The course it started on, and the subscription (PRD 135).
      ...(course ? { course } : {}),
      subscription: subscription.id,
      ...(metadata.plan ? { plan: metadata.plan } : {}),
      ...(text(paywallMetadataKeys.path)
        ? { path: text(paywallMetadataKeys.path) }
        : {}),
      ...(text(paywallMetadataKeys.device)
        ? { device: text(paywallMetadataKeys.device) }
        : {}),
      ...(text(paywallMetadataKeys.source)
        ? { source: text(paywallMetadataKeys.source) }
        : {}),
      currency: (
        item?.price?.currency ??
        subscription.currency ??
        planCurrency
      ).toLowerCase(),
      // A trial brings no revenue until it's paid for.
      amount: trial
        ? 0
        : discountedAmount(
            monthlyAmount(item?.price, item?.quantity),
            subscription,
            item?.price,
          ),
      trial,
    },
  };
}

type SaleLine = {
  productId: string | null;
  unitPrice: number;
  quantity: number;
  bundleLineId: string | null;
};

/**
 * The paywall_converted a paid store order makes, or null when no
 * paywall's Buy started its checkout or none of the products it offered
 * is in the order. Its sale is those products' lines less their share of
 * the order's discount: the rest of the cart, shipping and tax aren't the
 * paywall's.
 */
export function paywallSaleConversion(
  order: {
    id: string;
    currency: string;
    subtotal: number;
    discount: number;
    attribution: { paywall?: unknown } | null;
  },
  lines: SaleLine[],
) {
  const read = paywallSaleSchema.safeParse(order.attribution?.paywall);
  if (!read.success) return null;
  const sale = read.data;
  const offered = new Set(sale.products);
  // Charged lines only: a bundle's items are inside its line, at 0.
  const sold = lines.filter(
    (line) =>
      !line.bundleLineId && line.productId && offered.has(line.productId),
  );
  if (!sold.length) return null;
  const gross = sold.reduce(
    (sum, line) => sum + line.unitPrice * line.quantity,
    0,
  );
  const off =
    order.subtotal > 0
      ? Math.min(1, Math.max(0, order.discount) / order.subtotal)
      : 0;
  return {
    paywall: sale.paywall ?? "default",
    plan: paywallSalePlan,
    path: sale.path,
    ...(sale.device ? { device: sale.device } : {}),
    ...(sale.source ? { source: sale.source } : {}),
    order: order.id,
    currency: order.currency.toLowerCase(),
    sale: Math.max(0, Math.round(gross * (1 - off))),
  };
}
