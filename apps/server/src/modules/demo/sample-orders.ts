/*
 * Sample orders for the demo tour (PRD 93, part C), part of the demo sample
 * data (see sample-data.ts): eight orders of the sample products over the
 * last three weeks, so Admin → Store → Orders, an order's page and the
 * store's funnel have something to show. Two wait to be fulfilled, four are
 * fulfilled (two with tracking), one is partly refunded, and one was
 * cancelled and refunded.
 *
 * Stripe's webhook is the only writer of an order's payment, so each order
 * is put in as a checkout waiting for payment, then paid (and refunded)
 * through the same code as Stripe's webhook (applyStripeEvent with the
 * store's order writer) as sample events. Fulfilling and cancelling are an
 * admin's changes, which never touch the payment, so they're written as
 * an admin's would be, with their timeline. Nothing calls Stripe, no email
 * is sent and no stock is taken (the sample lines don't count stock).
 *
 * The orders need the sample products (Admin → Store → Add sample
 * products); any whose products are missing are left out. Every order's id
 * starts `sample_order_`, its Stripe ids `cs_sample_order_`, `pi_sample_
 * order_` and `evt_sample_order_`, so a second run inserts nothing and
 * --remove finds all of it.
 */
import {
  formatPrice,
  storeSettingsDefaults,
  storeSettingsSchema,
} from "@repo/contracts";
import {
  and,
  asc,
  type Database,
  eq,
  inArray,
  isNotNull,
  isNull,
  like,
  ne,
  schema,
} from "@repo/db";
import type Stripe from "stripe";
import type { Environment } from "../../config/env.js";
import { planPrices } from "../billing/config.js";
import { applyStripeEvent } from "../billing/webhook.js";
import {
  addSampleActivations,
  addSampleLicenseSetting,
} from "../licenses/samples.js";
import { createLicenses } from "../licenses/service.js";
import { storeOrderHooks } from "../store/orders.js";

const dayMs = 24 * 60 * 60 * 1000;
const minuteMs = 60 * 1000;
const prefix = "sample_order_";
/** The shipping a physical order pays: the sample store's standard rate. */
const shippingAmount = 450;

type OrderRow = typeof schema.storeOrders.$inferInsert;
type ItemRow = typeof schema.storeOrderItems.$inferInsert;

type Line = {
  /** The sample product's key: sample_product_<key>. */
  product: string;
  /** Its variant's position, from 0. */
  variant: number;
  quantity: number;
};
type Buyer = {
  name: string;
  email: string;
  line1: string;
  city: string;
  postalCode: string;
};
type Spec = {
  key: number;
  daysAgo: number;
  buyer: Buyer;
  lines: Line[];
  note?: string;
  fulfilled?: { after: number; tracking?: string };
  /** A refund an admin asked Stripe for, and Stripe made, in minor units. */
  refunded?: { after: number; amount: number | "rest" };
  cancelled?: { after: number; reason: string };
};

const specs: Spec[] = [
  {
    key: 1,
    daysAgo: 0.3,
    buyer: {
      name: "Amara Okafor",
      email: "amara.okafor@example.com",
      line1: "14 Wharf Road",
      city: "Manchester",
      postalCode: "M4 6BF",
    },
    lines: [{ product: "fit_for_business_hardback", variant: 0, quantity: 1 }],
  },
  {
    key: 2,
    daysAgo: 1.4,
    buyer: {
      name: "Tom Hughes",
      email: "tom.hughes@example.com",
      line1: "3 Castle Street",
      city: "Cardiff",
      postalCode: "CF10 1BS",
    },
    lines: [
      { product: "default_alive_tee", variant: 2, quantity: 2 },
      { product: "ship_it_mug", variant: 0, quantity: 1 },
    ],
    note: "It's a birthday present, so no receipt in the parcel, please.",
  },
  {
    key: 3,
    daysAgo: 4.6,
    buyer: {
      name: "Priya Shah",
      email: "priya.shah@example.com",
      line1: "27 Queen's Drive",
      city: "Glasgow",
      postalCode: "G42 8BT",
    },
    lines: [{ product: "founders_notebook", variant: 0, quantity: 1 }],
    fulfilled: { after: 0.8, tracking: "RM482913506GB" },
  },
  {
    key: 4,
    daysAgo: 6.2,
    buyer: {
      name: "Jonas Berg",
      email: "jonas.berg@example.com",
      line1: "8 Mill Lane",
      city: "York",
      postalCode: "YO1 7HH",
    },
    lines: [{ product: "pricing_playbook", variant: 0, quantity: 1 }],
    fulfilled: { after: 0.05 },
  },
  {
    key: 5,
    daysAgo: 9.1,
    buyer: {
      name: "Grace Lin",
      email: "grace.lin@example.com",
      line1: "51 Park Row",
      city: "Bristol",
      postalCode: "BS1 5LJ",
    },
    lines: [{ product: "fit_for_business", variant: 1, quantity: 1 }],
    fulfilled: { after: 0.05 },
    refunded: { after: 1.2, amount: 1000 },
  },
  {
    key: 6,
    daysAgo: 12.3,
    buyer: {
      name: "Sam Patel",
      email: "sam.patel@example.com",
      line1: "2 Harbour View",
      city: "Brighton",
      postalCode: "BN2 1TW",
    },
    lines: [{ product: "ship_it_mug", variant: 0, quantity: 2 }],
    cancelled: { after: 0.4, reason: "Ordered twice by mistake" },
    refunded: { after: 0.45, amount: "rest" },
  },
  {
    key: 7,
    daysAgo: 15.8,
    buyer: {
      name: "Elena Rossi",
      email: "elena.rossi@example.com",
      line1: "19 Bridge Street",
      city: "Edinburgh",
      postalCode: "EH1 1QS",
    },
    lines: [
      { product: "fit_for_business_hardback", variant: 0, quantity: 1 },
      { product: "default_alive_tee", variant: 7, quantity: 1 },
    ],
    fulfilled: { after: 1.1, tracking: "RM551208734GB" },
  },
  {
    key: 8,
    daysAgo: 19.5,
    buyer: {
      name: "Kwame Mensah",
      email: "kwame.mensah@example.com",
      line1: "40 Church Road",
      city: "Leeds",
      postalCode: "LS6 2AA",
    },
    lines: [
      { product: "unit_economics_model", variant: 0, quantity: 1 },
      { product: "launch_week_checklist", variant: 0, quantity: 1 },
    ],
    fulfilled: { after: 0.05 },
  },
];

export type SampleOrder = {
  spec: Spec;
  order: OrderRow;
  items: ItemRow[];
  paidAt: Date;
};

export type SampleOrdersPlan = {
  currency: string;
  orders: SampleOrder[];
  /** Sample products the store doesn't have: their orders are left out. */
  missing: string[];
  /** Sample orders already stored. */
  existing: number;
};

const orderId = (key: number) => `${prefix}${key}`;
const trackingUrl = (number: string) =>
  `https://www.royalmail.com/track-your-item#/tracking-results/${number}`;

/** Reads the sample products and builds every order it would write. */
export async function planSampleOrders(
  db: Database,
  { now }: { now: Date },
): Promise<SampleOrdersPlan> {
  const [settingsRow] = await db
    .select()
    .from(schema.storeSettings)
    .where(eq(schema.storeSettings.id, "store"));
  const settings =
    (settingsRow && storeSettingsSchema.safeParse(settingsRow).data) ??
    storeSettingsDefaults;
  const keys = [
    ...new Set(specs.flatMap((spec) => spec.lines.map((l) => l.product))),
  ];
  const ids = keys.map((key) => `sample_product_${key}`);
  const [productRows, variantRows, stored] = await Promise.all([
    db
      .select()
      .from(schema.storeProducts)
      .where(inArray(schema.storeProducts.id, ids)),
    db
      .select()
      .from(schema.storeVariants)
      .where(inArray(schema.storeVariants.productId, ids))
      .orderBy(asc(schema.storeVariants.position)),
    db
      .select({ id: schema.storeOrders.id })
      .from(schema.storeOrders)
      .where(like(schema.storeOrders.id, `${prefix}%`)),
  ]);
  const productOf = new Map(productRows.map((row) => [row.id, row]));
  const missing = new Set<string>();
  const orders: SampleOrder[] = [];
  for (const spec of specs) {
    const id = orderId(spec.key);
    const createdAt = new Date(now.getTime() - spec.daysAgo * dayMs);
    const items: ItemRow[] = [];
    for (const [position, line] of spec.lines.entries()) {
      const product = productOf.get(`sample_product_${line.product}`);
      const variant = variantRows.filter(
        (row) => row.productId === product?.id,
      )[line.variant];
      if (!product || !variant) {
        missing.add(`sample_product_${line.product}`);
        continue;
      }
      items.push({
        id: `${id}_${position}`,
        orderId: id,
        position,
        productId: product.id,
        variantId: variant.id,
        title: product.title,
        variantTitle: variant.options.join(" / "),
        sku: variant.sku,
        image: variant.image ?? product.media[0]?.src ?? null,
        kind: product.kind,
        unitPrice: variant.price ?? product.price ?? 0,
        quantity: line.quantity,
        // Sample lines don't count stock: the samples' stock stays as it is.
        tracked: false,
        holds: false,
      });
    }
    if (items.length !== spec.lines.length) continue;
    const physical = items.some((item) => item.kind === "physical");
    const subtotal = items.reduce(
      (sum, item) => sum + item.unitPrice * item.quantity,
      0,
    );
    const shipping = physical ? shippingAmount : 0;
    orders.push({
      spec,
      order: {
        id,
        status: "pending",
        currency: settings.currency,
        subtotal,
        shipping,
        total: subtotal + shipping,
        email: spec.buyer.email,
        name: spec.buyer.name,
        country: "GB",
        note: spec.note ?? "",
        createdAt,
        updatedAt: createdAt,
      },
      items,
      paidAt: new Date(createdAt.getTime() + 3 * minuteMs),
    });
  }
  return {
    currency: settings.currency,
    orders,
    missing: [...missing],
    existing: stored.length,
  };
}

/** Stripe's checkout session for a sample order, paid. */
function paidEvent(sample: SampleOrder): Stripe.Event {
  const { order, spec } = sample;
  const shipping = order.shipping ?? 0;
  const address = {
    line1: spec.buyer.line1,
    line2: null,
    city: spec.buyer.city,
    state: null,
    postal_code: spec.buyer.postalCode,
    country: "GB",
  };
  const created = Math.floor(sample.paidAt.getTime() / 1000);
  return {
    id: `evt_${order.id}_paid`,
    object: "event",
    api_version: "2026-10-28.endive",
    created,
    livemode: false,
    pending_webhooks: 0,
    request: { id: null, idempotency_key: null },
    type: "checkout.session.completed",
    data: {
      object: {
        id: `cs_${order.id}`,
        object: "checkout.session",
        mode: "payment",
        status: "complete",
        payment_status: "paid",
        amount_subtotal: order.subtotal,
        amount_total: order.total,
        currency: order.currency.toLowerCase(),
        customer: null,
        customer_details: {
          email: spec.buyer.email,
          name: spec.buyer.name,
          phone: null,
          address,
        },
        collected_information: shipping
          ? { shipping_details: { name: spec.buyer.name, address } }
          : null,
        shipping_cost: shipping
          ? {
              amount_subtotal: shipping,
              amount_tax: 0,
              amount_total: shipping,
              shipping_rate: "shr_sample",
            }
          : null,
        total_details: {
          amount_discount: 0,
          amount_shipping: shipping,
          amount_tax: 0,
        },
        discounts: [],
        payment_intent: `pi_${order.id}`,
        metadata: { storeOrderId: order.id },
        created: created - 60,
        livemode: false,
      },
    },
  } as unknown as Stripe.Event;
}

/** Stripe's charge for a sample order, with what's been refunded of it. */
function refundEvent(
  sample: SampleOrder,
  refunded: number,
  at: Date,
): Stripe.Event {
  const { order } = sample;
  return {
    id: `evt_${order.id}_refund`,
    object: "event",
    api_version: "2026-10-28.endive",
    created: Math.floor(at.getTime() / 1000),
    livemode: false,
    pending_webhooks: 0,
    request: { id: null, idempotency_key: null },
    type: "charge.refunded",
    data: {
      object: {
        id: `ch_${order.id}`,
        object: "charge",
        amount: order.total,
        amount_captured: order.total,
        amount_refunded: refunded,
        currency: order.currency.toLowerCase(),
        customer: null,
        invoice: null,
        payment_intent: `pi_${order.id}`,
        paid: true,
        refunded: refunded >= order.total,
        status: "succeeded",
        livemode: false,
        metadata: {},
      },
    },
  } as unknown as Stripe.Event;
}

export type SampleOrdersResult = {
  orders: number;
  paid: number;
  refunds: number;
  fulfilled: number;
  cancelled: number;
};

/**
 * Writes the plan: the orders as checkouts waiting for payment, then paid
 * and refunded through the webhook's code, then fulfilled or cancelled as
 * an admin would. Each step skips what's stored, so a second run writes
 * nothing.
 */
export async function applySampleOrders(
  db: Database,
  plan: SampleOrdersPlan,
  env: Environment,
): Promise<SampleOrdersResult> {
  const result: SampleOrdersResult = {
    orders: 0,
    paid: 0,
    refunds: 0,
    fulfilled: 0,
    cancelled: 0,
  };
  if (!plan.orders.length) return result;
  await db.transaction(async (tx) => {
    // The sample spreadsheet model issues license keys (PRD 150).
    await addSampleLicenseSetting(tx);
    for (const sample of plan.orders) {
      const inserted = await tx
        .insert(schema.storeOrders)
        .values(sample.order)
        .onConflictDoNothing({ target: schema.storeOrders.id })
        .returning({ id: schema.storeOrders.id });
      if (!inserted.length) continue;
      result.orders += 1;
      await tx.insert(schema.storeOrderItems).values(sample.items);
    }
  });
  // The webhook's code with the store's order writer and nothing else:
  // no email, analytics or app events, and the after-commit tasks never run.
  const problems: string[] = [];
  const note = (fallback: string) => (_details: unknown, message?: string) => {
    problems.push(message ?? fallback);
  };
  const billing = {
    prices: planPrices(env),
    hooks: storeOrderHooks({
      appOrigin: env.APP_ORIGIN,
      logger: { info() {}, warn: note("warning") },
      licenses: createLicenses(db).orderSide,
    }),
    logger: { warn: note("warning") },
  };
  const at = (sample: SampleOrder, days: number) =>
    new Date(
      (sample.order.createdAt ?? sample.paidAt).getTime() + days * dayMs,
    );
  for (const sample of plan.orders) {
    const paid = await applyStripeEvent(db, paidEvent(sample), billing);
    if (paid.applied) result.paid += 1;
  }
  // A paid order stored before the spreadsheet model issued keys (PRD 150
  // came after the sample orders) gets its keys now, once, as the webhook
  // would have made them; an order that has them gets none again.
  const licenses = createLicenses(db).orderSide;
  for (const sample of plan.orders) {
    const id = sample.order.id as string;
    await db.transaction(async (tx) => {
      const [order] = await tx
        .select({ id: schema.storeOrders.id })
        .from(schema.storeOrders)
        .where(
          and(
            eq(schema.storeOrders.id, id),
            isNotNull(schema.storeOrders.paidAt),
            isNull(schema.storeOrders.cancelledAt),
            ne(schema.storeOrders.status, "refunded"),
          ),
        )
        .for("update");
      if (!order) return;
      const items = await tx
        .select()
        .from(schema.storeOrderItems)
        .where(eq(schema.storeOrderItems.orderId, id));
      await licenses.issue(tx, order, items, sample.paidAt);
    });
  }
  await addSampleActivations(db);
  // An admin's changes: fulfilled (with tracking) or cancelled, each once.
  for (const sample of plan.orders) {
    const { spec, order } = sample;
    const id = order.id as string;
    await db.transaction(async (tx) => {
      if (spec.fulfilled) {
        const when = at(sample, spec.fulfilled.after);
        const tracking = spec.fulfilled.tracking ?? "";
        const done = await tx
          .update(schema.storeOrders)
          .set({
            fulfilledAt: when,
            trackingNumber: tracking,
            trackingUrl: tracking ? trackingUrl(tracking) : "",
            updatedAt: when,
          })
          .where(
            and(
              eq(schema.storeOrders.id, id),
              eq(schema.storeOrders.status, "paid"),
              isNull(schema.storeOrders.fulfilledAt),
            ),
          )
          .returning({ id: schema.storeOrders.id });
        if (done.length) {
          result.fulfilled += 1;
          await tx.insert(schema.storeOrderEvents).values([
            {
              id: `${id}_fulfilled`,
              orderId: id,
              kind: "fulfilled",
              message: tracking
                ? `Marked fulfilled, tracking ${tracking}`
                : "Marked fulfilled",
              createdAt: when,
            },
            ...(tracking
              ? [
                  {
                    id: `${id}_shipped_email`,
                    orderId: id,
                    kind: "email",
                    message: `Emailed ${spec.buyer.email} that it's on its way`,
                    createdAt: new Date(when.getTime() + minuteMs),
                  },
                ]
              : []),
          ]);
        }
      }
      if (spec.cancelled) {
        const when = at(sample, spec.cancelled.after);
        const done = await tx
          .update(schema.storeOrders)
          .set({ cancelledAt: when, updatedAt: when })
          .where(
            and(
              eq(schema.storeOrders.id, id),
              isNull(schema.storeOrders.cancelledAt),
              isNull(schema.storeOrders.fulfilledAt),
            ),
          )
          .returning({ id: schema.storeOrders.id });
        if (done.length) {
          result.cancelled += 1;
          await tx.insert(schema.storeOrderEvents).values({
            id: `${id}_cancelled`,
            orderId: id,
            kind: "cancelled",
            message: `Cancelled: ${spec.cancelled.reason}`,
            createdAt: when,
          });
        }
      }
      if (spec.refunded) {
        const amount =
          spec.refunded.amount === "rest"
            ? (order.total as number)
            : spec.refunded.amount;
        await tx
          .insert(schema.storeOrderEvents)
          .values({
            id: `${id}_refund_requested`,
            orderId: id,
            kind: "refund_requested",
            message: `Asked Stripe to refund ${formatPrice(amount, order.currency)}`,
            createdAt: at(sample, spec.refunded.after),
          })
          .onConflictDoNothing({ target: schema.storeOrderEvents.id });
      }
    });
  }
  // Stripe's answer to each refund, a few minutes after it was asked for.
  for (const sample of plan.orders) {
    const refund = sample.spec.refunded;
    if (!refund) continue;
    const amount =
      refund.amount === "rest" ? (sample.order.total as number) : refund.amount;
    const when = new Date(at(sample, refund.after).getTime() + 4 * minuteMs);
    const applied = await applyStripeEvent(
      db,
      refundEvent(sample, amount, when),
      billing,
    );
    if (applied.applied) result.refunds += 1;
  }
  if (problems.length)
    throw new Error(
      `The order writer skipped part of the sample: ${problems.join("; ")}`,
    );
  return result;
}

/** Deletes the sample orders (their lines and timelines go with them). */
export async function removeSampleOrders(
  db: Pick<Database, "delete">,
): Promise<{ orders: number }> {
  const orders = await db
    .delete(schema.storeOrders)
    .where(like(schema.storeOrders.id, `${prefix}%`))
    .returning({ id: schema.storeOrders.id });
  await db
    .delete(schema.storePaymentRefunds)
    .where(like(schema.storePaymentRefunds.paymentIntentId, `pi_${prefix}%`));
  await db
    .delete(schema.billingEvents)
    .where(like(schema.billingEvents.id, `evt_${prefix}%`));
  return { orders: orders.length };
}

/** What a run would write, for the dry run's output. */
export function describeSampleOrders(plan: SampleOrdersPlan) {
  const money = (amount: number) => formatPrice(amount, plan.currency);
  const lines = [
    `Store orders: ${plan.orders.length} sample order(s) of the sample products, paid through the webhook's code`,
    ...plan.orders.map(({ spec, order, items }) => {
      const what = [
        spec.cancelled ? "cancelled" : null,
        spec.refunded
          ? spec.refunded.amount === "rest"
            ? "refunded"
            : `${money(spec.refunded.amount)} refunded`
          : null,
        spec.fulfilled
          ? spec.fulfilled.tracking
            ? `fulfilled, tracking ${spec.fulfilled.tracking}`
            : "fulfilled"
          : null,
      ].filter(Boolean);
      return `  ${order.id}: ${spec.buyer.name}, ${items.map((item) => `${item.quantity} × ${item.title}`).join(", ")}, ${money(order.total as number)}${what.length ? ` (${what.join(", ")})` : " (to fulfil)"}`;
    }),
    ...(plan.missing.length
      ? [
          `  Left out: the store has no ${plan.missing.join(", ")}. Add the sample products in Admin → Store first.`,
        ]
      : []),
    `  Already stored: ${plan.existing} sample order(s)`,
  ];
  return lines.join("\n");
}
