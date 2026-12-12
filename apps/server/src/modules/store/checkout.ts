/*
 * The store's checkout (PRD 93, part B): Stripe's embedded form on the
 * site's /checkout page. Starting checkout prices the cart on the server,
 * holds its stock for 30 minutes in a pending order, and opens a Checkout
 * Session for that order; from then on only Stripe's webhook changes the
 * order (see orders.ts). Without Stripe's keys checkout is off and says so.
 * Discounts are bare Stripe coupons made from Admin → Store → Discounts, with
 * no promotion code, so no Stripe form takes them. A shopper types the code
 * into the cart; checkout hands Stripe the coupon of the one it checked.
 *
 * A bundle with a plan (part D2) is checked out by a signed-in buyer for
 * the workspace a plan's checkout would bill. One that starts the plan's
 * subscription opens a subscription-mode session: the plan's first period
 * and the bundle's price on its first invoice, with no trial and no code.
 */
import {
  absoluteUrl,
  type BundleChoices,
  type Cart,
  type CheckoutInfo,
  type CheckoutSession,
  type CheckoutStart,
  cartChangedCode,
  cartReady,
  checkManagedPaymentsEligibility,
  checkoutCompletePath,
  countryName,
  type Discount,
  type DiscountList,
  type discountInputSchema,
  isAccountKind,
  type PaywallSale,
  paywallPayerCodes,
  planItemTitle,
  plans,
  type StoreSettings,
  shipCountries,
  shippableCountries,
  shippingRates,
  storeCheckoutBranding,
  zoneFor,
} from "@repo/contracts";
import {
  and,
  asc,
  type Database,
  desc,
  eq,
  gt,
  inArray,
  isNotNull,
  or,
  schema,
  sql,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { z } from "zod";
import type { Logger } from "../../lib/logger.js";
import { payingWorkspace } from "../billing/queries.js";
import type { Billing } from "../billing/service.js";
import type { StoreCheckoutGateway } from "../billing/stripe.js";
import { courseGrants } from "../courses/service.js";
import { orderTickets } from "../events/ticket-links.js";
import { loadBundles, planOf } from "./bundles.js";
import {
  type CartOwner,
  type CartService,
  planIn,
  priceNotices,
  priceRows,
  variantTitle,
} from "./cart.js";
import { grantLinks, publicOrder } from "./orders.js";
import { ownedProducts } from "./owned.js";
import { listedProduct } from "./page-sales.js";

const {
  storeCarts: carts,
  storeCartItems: cartItems,
  storeOrders: orders,
  storeOrderItems: orderItems,
  storeProducts: products,
  storeVariants: variants,
  storeDiscounts: discounts,
  communityEvents: events,
  eventTicketTiers: ticketTiers,
} = schema;

/** An abandoned order's line, as a resume link puts it back (PRD 151). */
export type RestartLine = {
  /** Null once the variant was deleted. */
  variantId: string | null;
  title: string;
  quantity: number;
  /** Added at checkout as an order bump: ticked again, not added. */
  bump: boolean;
  /** A bundle's picks, as its items were sold. */
  choices?: BundleChoices;
};

/** The browser that opened checkout, kept for a server-side Purchase (PRD 103). */
export type CheckoutVisitor = {
  visitorId: string | null;
  userId: string | null;
  email: string | null;
  attribution: {
    fbp: string | null;
    fbc: string | null;
    // Pinterest's and TikTok's click ids (PRD 103, part C2).
    epik?: string | null;
    ttclid?: string | null;
    ip: string | null;
    userAgent: string | null;
    pageUrl: string | null;
    consent: string | null;
    // The banner allowed tracking, and it isn't a bot or staff.
    tracked?: boolean;
    // The paywall whose Buy sent them, for its results once it's paid.
    paywall?: PaywallSale;
    // The visit it started in (PRD 147, part C3): the referrer's host and
    // the campaign tags, for where sales came from.
    visit?: { referrer: string | null; utm: Record<string, string> };
  };
  /**
   * The affiliate link it came through (its referral cookie), for a
   * commission on the courses the order sells (PRD 99, part C1).
   */
  referral?: { code: string; tag: string | null } | null;
  /**
   * The buyer's active workspace, which a bundle's plan goes to first when
   * they manage it (part D2).
   */
  activeOrganizationId?: string | null;
};

export type CheckoutDeps = {
  cart: CartService;
  settings: () => Promise<StoreSettings>;
  /** Stripe's store calls; null while billing's keys aren't set. */
  gateway: StoreCheckoutGateway | null;
  publishableKey: string | undefined;
  /** The server settings checkout still needs, by name (none once it's on). */
  missing: string[];
  appOrigin: string;
  /** The site's name, shown at the top of Stripe's form. */
  siteName: () => Promise<string>;
  logger?: Pick<Logger, "warn" | "error">;
  /**
   * Billing's side of a bundle that starts a plan's subscription (part
   * D2): the plan's price, and the workspace's Stripe customer and seats.
   * Unset, such a bundle can't be checked out.
   */
  storeSubscription?: Billing["storeSubscription"] | null;
  /**
   * Signs an event's tickets' links (PRD 147, part B) on the completion
   * page (BETTER_AUTH_SECRET); unset, a ticket line lists no links.
   */
  secret?: string;
  /**
   * Enable Stripe Managed Payments (MoR) for eligible digital carts (PRD 154).
   * Mixed carts, physical goods, tickets, or instalments fall back to standard Stripe.
   */
  managedPaymentsEnabled?: boolean;
  /** True when store checkout runs on a hosted MoR provider (Paddle, Lemon Squeezy, Whop — PRD 181). */
  hostedCheckout?: boolean;
  /** Active payment provider id for CheckoutInfo. */
  provider?: string;
};

/** How long checkout holds stock: Stripe's shortest session, and a minute. */
const holdFor = 31 * 60 * 1000;

/** Thrown inside checkout's transaction to undo it when the cart changed. */
class CartChanged extends Error {}
const alreadyPaid = () =>
  new HTTPException(409, {
    message:
      "You've just paid for this cart in another checkout. Check your email for the receipt.",
  });
const superseded = () =>
  new HTTPException(409, {
    message:
      "Checkout was opened again, in another tab or window. Carry on there, or reload this page.",
  });
const signInFirst = (what: "a course" | "a plan" | "a page" = "a course") =>
  new HTTPException(401, {
    message: `Your cart has ${what} in it, which goes on your account: sign in to check out.`,
  });
// A payment plan (PRD 126) goes on an account, where its payments show.
const signInForInstalments = () =>
  new HTTPException(401, {
    message:
      "Paying in instalments goes on your account, where each payment shows: sign in to check out.",
  });
const codeLeftOut = (code: string, issue: string) =>
  `${issue}, so the code ${code} isn't applied`;
const cartChanged = () =>
  new HTTPException(409, {
    message:
      "Something in your cart changed: some of it sold out or is no longer sold. Check your cart and try again.",
    cause: { code: cartChangedCode },
  });

/** An absolute https address for Stripe, or null. */
function stripeImage(origin: string, src: string | null) {
  if (!src) return null;
  const url = src.startsWith("/") ? absoluteUrl(origin, src) : src;
  return url.startsWith("https://") ? url : null;
}

export function createCheckout(db: Database, deps: CheckoutDeps) {
  const enabled = () =>
    Boolean(deps.gateway && (deps.publishableKey || deps.hostedCheckout));
  let toldOff = false;
  /** Checkout is off: visitors get a plain answer, the logs say what's missing. */
  const off = () => {
    if (!toldOff) {
      toldOff = true;
      deps.logger?.warn(
        { missing: deps.missing },
        "Store checkout is off until the active payment provider keys are set",
      );
    }
    return new HTTPException(503, {
      message: "This shop isn't taking payments online right now.",
    });
  };
  async function stripeCall<T>(work: () => Promise<T>) {
    try {
      return await work();
    } catch (error) {
      if (error instanceof HTTPException) throw error;
      deps.logger?.error(
        {
          provider: deps.provider ?? "stripe",
          errorName: error instanceof Error ? error.name : "Error",
          errorType:
            typeof error === "object" && error && "type" in error
              ? String(error.type)
              : undefined,
        },
        "Payment provider request failed",
      );
      // Stripe's own words when it refused what was sent (a taken code).
      if (
        typeof error === "object" &&
        error &&
        "type" in error &&
        error.type === "StripeInvalidRequestError" &&
        error instanceof Error
      )
        throw new HTTPException(400, { message: error.message });
      throw new HTTPException(502, {
        message: "The payment provider didn't answer. Try again in a moment.",
      });
    }
  }

  /** Ends a session, logging what Stripe said rather than failing. */
  async function endQuietly(session: string) {
    const gateway = deps.gateway;
    if (!gateway) return;
    try {
      if ((await gateway.expireSession(session)) === "complete")
        deps.logger?.warn(
          { session },
          "A superseded checkout session was paid before it could be ended",
        );
    } catch {
      deps.logger?.warn({ session }, "Ending a checkout session failed");
    }
  }

  /**
   * The cart's plan (part D2), checked before any stock is held: one
   * bundle with a plan, once, bought by a signed-in buyer for the workspace
   * a plan's checkout would bill (one they manage with no subscription
   * open). One that starts the subscription posts nothing, and its plan's
   * price is in the store's currency. Null when the cart has no plan.
   */
  async function cartPlan(
    cart: Cart,
    visitor: CheckoutVisitor,
    currency: string,
  ) {
    const lines = cart.lines.filter((line) =>
      line.bundle?.items.some((item) => item.kind === "plan"),
    );
    const [line] = lines;
    if (!line?.productId) return null;
    if (lines.length > 1 || line.quantity > 1)
      throw new HTTPException(409, {
        message:
          "One plan per checkout: keep one bundle with a plan in your cart, once.",
      });
    if (!visitor.userId) throw signInFirst("a plan");
    const loaded = (await loadBundles(db, [line.productId])).get(
      line.productId,
    );
    const plan = loaded?.map((each) => planOf(each.item)).find(Boolean);
    if (!plan) throw cartChanged();
    const paying = await payingWorkspace(
      db,
      visitor.userId,
      visitor.activeOrganizationId,
    );
    if (paying.reason || !paying.workspace)
      throw new HTTPException(409, {
        message:
          paying.reason === "already-subscribed" && paying.workspace
            ? `${paying.workspace.name} already has a subscription, so a bundle with a plan can't be bought for it. Change its plan in billing.`
            : "A plan goes to a workspace you manage: name one, then check out.",
        cause: { code: paywallPayerCodes[paying.reason ?? "no-workspace"] },
      });
    const workspace = paying.workspace;
    if (plan.months !== null)
      return {
        ...plan,
        bundleId: line.productId,
        workspace,
        subscription: null,
      };
    if (cart.shipping)
      throw new HTTPException(409, {
        message: `${line.title} starts a subscription, which can't be bought with things to post: check those out on their own.`,
      });
    if (!deps.storeSubscription)
      throw new HTTPException(503, {
        message: "Plans can't be bought in the shop right now.",
      });
    const subscription = await deps.storeSubscription(
      workspace.id,
      { id: visitor.userId, email: visitor.email ?? "" },
      plan.plan,
    );
    const priceCurrency = deps.gateway?.priceCurrency?.bind(deps.gateway);
    const charged = priceCurrency
      ? (
          await stripeCall(() => priceCurrency(subscription.priceId))
        ).toLowerCase()
      : currency.toLowerCase();
    if (charged !== currency.toLowerCase())
      throw new HTTPException(409, {
        message: `${plans[plan.plan].name} is priced in ${charged.toUpperCase()} and the shop sells in ${currency.toUpperCase()}, so this bundle can't be bought until they match.`,
      });
    return { ...plan, bundleId: line.productId, workspace, subscription };
  }

  /**
   * Events whose tickets a code can be limited to (PRD 147, part B2a):
   * those selling them that haven't ended, and those a code names.
   */
  async function ticketEvents(named: string[]) {
    const rows = await db
      .select({
        id: events.id,
        title: events.title,
        tierId: ticketTiers.id,
        tierName: ticketTiers.name,
      })
      .from(ticketTiers)
      .innerJoin(events, eq(events.id, ticketTiers.eventId))
      .innerJoin(
        products,
        and(eq(products.eventId, events.id), eq(products.kind, "ticket")),
      )
      .where(
        or(
          and(eq(products.status, "active"), gt(events.endsAt, sql`now()`)),
          named.length ? inArray(events.id, named) : sql`false`,
        ),
      )
      .orderBy(asc(events.startsAt), asc(ticketTiers.position));
    const byEvent = new Map<
      string,
      { id: string; title: string; tiers: { id: string; name: string }[] }
    >();
    for (const row of rows) {
      const event = byEvent.get(row.id) ?? {
        id: row.id,
        title: row.title,
        tiers: [],
      };
      event.tiers.push({ id: row.tierId, name: row.tierName });
      byEvent.set(row.id, event);
    }
    // A code's event that has no tiers now still has its name.
    const missing = named.filter((id) => !byEvent.has(id));
    if (missing.length)
      for (const row of await db
        .select({ id: events.id, title: events.title })
        .from(events)
        .where(inArray(events.id, missing)))
        byEvent.set(row.id, { ...row, tiers: [] });
    return [...byEvent.values()];
  }

  async function listDiscounts(): Promise<DiscountList> {
    const settings = await deps.settings();
    // Paid orders that used it, and free ticket checkouts it made free.
    const rows = await db
      .select({
        discount: discounts,
        used: sql<number>`(select count(*)::int from store_orders o where o.promotion_codes @> jsonb_build_array(${discounts.code}) and o.status in ('paid', 'partially_refunded', 'refunded')) + (select count(distinct (t.buyer_email, t.created_at))::int from event_tickets t where t.discount_code = store_discounts.code and t.order_id is null and t.status = 'valid')`,
      })
      .from(discounts)
      .orderBy(desc(discounts.createdAt));
    const named = [
      ...new Set(rows.flatMap(({ discount }) => discount.eventId ?? [])),
    ];
    const ticketed = await ticketEvents(named);
    // The ones a new code can be limited to.
    const open = named.length ? await ticketEvents([]) : ticketed;
    return {
      discounts: rows.map(({ discount, used }) =>
        discountDto(discount, used, ticketed),
      ),
      promotionCodes: settings.promotionCodes,
      enabled: enabled(),
      events: open,
    };
  }

  return {
    enabled,

    /**
     * What the checkout page needs first. While checkout is off it says
     * whether the store shows its preview (PRD 104), and tells an admin,
     * only, which settings Stripe still needs.
     */
    async info(
      country: string | null,
      { admin = false }: { admin?: boolean } = {},
    ): Promise<CheckoutInfo> {
      const settings = await deps.settings();
      const countries = shipCountries(settings);
      const on = enabled();
      return {
        enabled: on,
        mode: deps.hostedCheckout ? ("hosted" as const) : ("embedded" as const),
        ...(deps.provider ? { provider: deps.provider } : {}),
        publishableKey:
          on && !deps.hostedCheckout ? (deps.publishableKey ?? null) : null,
        countries,
        country:
          country &&
          (countries === null ||
            countries.some((each) => each.code === country))
            ? country
            : null,
        checkoutPreview: !on && settings.checkoutPreview,
        missing: !on && admin ? deps.missing : null,
      };
    },

    /**
     * A checkout started again from an abandoned order's lines (PRD 151),
     * for its resume link. Each line goes into the visitor's cart as a
     * shopper would add it, at today's price and stock, up to the quantity
     * it had (one still in the cart isn't doubled); one that's gone or sold
     * out is left out, and the notices say so. A bundle comes back with
     * its picks (a pick no longer sold is asked for again in the cart). An
     * order bump is ticked again only where the cart offers that same
     * product as its bump now. The link's code goes on the
     * cart, and the cart keeps the link, so the order checkout makes from
     * it counts as recovered once it's paid. The page then opens checkout
     * as for any cart.
     */
    async restart(
      given: CartOwner,
      lines: RestartLine[],
      link: { id: string; code: string | null },
    ) {
      let owner = given;
      const notices: string[] = [];
      let created = false;
      let forget = false;
      const before = await deps.cart.get(owner);
      forget ||= before.forget;
      if (before.cart) owner = { ...owner, cartId: before.cart.id };
      const had = new Map(
        before.value.lines.map((line) => [line.variantId, line.quantity]),
      );
      const leftOut = (title: string, error: unknown) => {
        if (!(error instanceof HTTPException) || error.status >= 500)
          throw error;
        notices.push(`${title} can't be bought now, so it's left out.`);
      };
      for (const line of lines.filter((each) => !each.bump)) {
        if (!line.variantId) {
          notices.push(`${line.title} isn't sold any more, so it's left out.`);
          continue;
        }
        const missing = line.quantity - (had.get(line.variantId) ?? 0);
        if (missing <= 0) continue;
        try {
          const added = await deps.cart.add(
            owner,
            line.variantId,
            missing,
            line.choices,
          );
          created ||= added.created;
          forget ||= added.forget;
          owner = { ...owner, cartId: added.cart?.id ?? owner.cartId };
          if (added.change.notice)
            notices.push(`${line.title}: ${added.change.notice}.`);
        } catch (error) {
          leftOut(line.title, error);
        }
      }
      for (const line of lines.filter((each) => each.bump)) {
        // The bump on offer now: ticked only when it's what they ticked.
        const { cart: row } = await deps.cart.find(owner);
        const offer = row ? (await deps.cart.read(row)).bump : null;
        if (!line.variantId || offer?.variantId !== line.variantId) {
          notices.push(
            `${line.title} isn't offered with this order now, so it's left out.`,
          );
          continue;
        }
        if (offer.added) continue;
        await deps.cart
          .bump(owner, true)
          .catch((error: unknown) => leftOut(line.title, error));
      }
      if (link.code)
        await deps.cart.applyCode(owner, link.code).catch((error: unknown) => {
          if (!(error instanceof HTTPException) || error.status >= 500)
            throw error;
          notices.push(
            `Your code ${link.code} couldn't go on: ${error.message}.`,
          );
        });
      const { cart: row } = await deps.cart.find(owner);
      if (row)
        await db
          .update(carts)
          .set({ recoveryLinkId: link.id, updatedAt: new Date() })
          .where(eq(carts.id, row.id));
      return { cart: row, created, forget, notices };
    },

    /**
     * Opens Stripe's form for the cart: holds its stock in a pending order
     * and starts a session for it. An earlier open checkout of the same
     * cart stops holding stock and its session is ended.
     */
    async start(
      owner: CartOwner,
      input: CheckoutStart,
      visitor: CheckoutVisitor,
    ): Promise<CheckoutSession> {
      const gateway = deps.gateway;
      const publishableKey = deps.publishableKey ?? "";
      if (!gateway || (!publishableKey && !deps.hostedCheckout)) throw off();
      const { cart: row } = await deps.cart.find(owner);
      const cart = await deps.cart.read(row);
      if (!row || !cart.lines.length)
        throw new HTTPException(409, { message: "Your cart is empty" });
      if (!cartReady(cart)) throw cartChanged();
      // A course goes on an account (part D1, and PRD 99 part C1 for one
      // sold alone): no account, no course.
      // A page sold once (PRD 94, part C) opens on an account too.
      if (
        !visitor.userId &&
        cart.lines.some(
          (line) => isAccountKind(line.kind) || line.bundle?.needsAccount,
        )
      )
        throw signInFirst(
          cart.lines.some((line) =>
            line.bundle?.items.some((item) => item.kind === "plan"),
          )
            ? "a plan"
            : cart.lines.some(
                  (line) => line.kind === "course" || line.bundle?.needsAccount,
                )
              ? "a course"
              : "a page",
        );
      const settings = await deps.settings();
      const plan = await cartPlan(cart, visitor, settings.currency);
      // Paid in instalments (PRD 126): checked again on what's charged.
      const instalments = cart.instalments?.chosen ? cart.instalments : null;
      if (instalments && deps.hostedCheckout) {
        throw new HTTPException(409, {
          message:
            "Payment plans (instalments) aren't supported on hosted Merchant of Record checkouts. Switch to paying in full in your cart.",
        });
      }
      if (instalments && !visitor.userId) throw signInForInstalments();
      // Where it ships, and the rates offered there.
      let country: string | null = null;
      let shipping: {
        countries: string[];
        rates: { name: string; amount: number }[];
      } | null = null;
      if (cart.shipping) {
        if (settings.shippingZones.length) {
          const zone = input.country
            ? zoneFor(settings.shippingZones, input.country)
            : null;
          if (!input.country)
            throw new HTTPException(400, { message: "Choose where to ship" });
          if (!zone)
            throw new HTTPException(400, {
              message: `The store doesn't ship to ${countryName(input.country)}`,
            });
          country = input.country;
          shipping = {
            countries: zone.countries,
            rates: shippingRates(zone, cart.subtotal),
          };
        } else shipping = { countries: [...shippableCountries], rates: [] };
      }
      // End the cart's earlier checkouts before their hold goes, so none can
      // still be paid for stock this one takes. One paid first stops this.
      const open = await db
        .select({ session: orders.stripeSessionId })
        .from(orders)
        .where(
          and(
            eq(orders.cartId, row.id),
            eq(orders.status, "pending"),
            isNotNull(orders.stripeSessionId),
            gt(orders.reservedUntil, sql`now()`),
          ),
        );
      const ended = new Set<string>();
      for (const { session } of open) {
        if (!session) continue;
        const state = await stripeCall(() => gateway.expireSession(session));
        if (state === "complete") throw alreadyPaid();
        ended.add(session);
      }
      const orderId = crypto.randomUUID();
      const notices = priceNotices(cart);
      // The cart's code, checked as the cart was read: one that no longer
      // applies is left out, and the page says so.
      const code = await deps.cart.discountOf(row, cart.subtotal, settings);
      if (code?.shown.issue)
        notices.push(codeLeftOut(code.row.code, code.shown.issue));
      // A subscription's checkout takes no code (part D2): a coupon would
      // go on the plan too.
      else if (code && plan?.subscription)
        notices.push(
          codeLeftOut(code.row.code, "Your plan's subscription starts here"),
        );
      // Nor does a payment plan: the coupon would come off the first
      // payment only.
      else if (code && instalments)
        notices.push(
          codeLeftOut(code.row.code, "You're paying in instalments"),
        );
      const coupon =
        code && !code.shown.issue && !plan?.subscription && !instalments
          ? code.row.stripeCouponId
          : null;
      // Hold the stock: the cart and its variants locked, so two checkouts
      // can't both take the last one.
      const placed = await db
        .transaction(async (tx) => {
          const [locked] = await tx
            .select({
              instalments: carts.instalments,
              recoveryLinkId: carts.recoveryLinkId,
            })
            .from(carts)
            .where(eq(carts.id, row.id))
            .for("update");
          // Paying in instalments was turned off since the read.
          if (instalments && !locked?.instalments) throw new CartChanged();
          // A resume link (PRD 151) recovers one paid order: the cart keeps
          // it for a retried checkout, not for what's bought later.
          const [recoveredBy] = locked?.recoveryLinkId
            ? await tx
                .select({ id: orders.id })
                .from(orders)
                .where(
                  and(
                    eq(orders.recoveryLinkId, locked.recoveryLinkId),
                    inArray(orders.status, [
                      "processing",
                      "paid",
                      "partially_refunded",
                      "refunded",
                    ]),
                  ),
                )
                .limit(1)
            : [];
          const recoveryLinkId = recoveredBy
            ? null
            : (locked?.recoveryLinkId ?? null);
          // The database's clock, as the check after Stripe uses.
          const earlier = await tx
            .update(orders)
            .set({ reservedUntil: sql`now()`, updatedAt: new Date() })
            .where(
              and(
                eq(orders.cartId, row.id),
                eq(orders.status, "pending"),
                gt(orders.reservedUntil, sql`now()`),
              ),
            )
            .returning({ session: orders.stripeSessionId });
          // The variants locked before anything about them is read, so the
          // stock and holds below are what this checkout takes from.
          const inCart = await tx
            .select({ variantId: cartItems.variantId })
            .from(cartItems)
            .where(eq(cartItems.cartId, row.id));
          // A bundle's items' variants are locked with it (part D1).
          const bundleIds = inCart.length
            ? await tx
                .select({ id: products.id })
                .from(variants)
                .innerJoin(products, eq(products.id, variants.productId))
                .where(
                  and(
                    inArray(
                      variants.id,
                      inCart.map((item) => item.variantId),
                    ),
                    eq(products.kind, "bundle"),
                  ),
                )
            : [];
          const bundled = await loadBundles(
            tx,
            bundleIds.map((each) => each.id),
          );
          const ids = [
            ...new Set([
              ...inCart.map((item) => item.variantId),
              ...[...bundled.values()].flatMap((list) =>
                list.flatMap((loaded) =>
                  loaded.variants.map((variant) => variant.id),
                ),
              ),
            ]),
          ].sort();
          if (ids.length)
            await tx
              .select({ id: variants.id })
              .from(variants)
              .where(inArray(variants.id, ids))
              .orderBy(asc(variants.id))
              .for("update");
          const lines = await deps.cart.rowsOf(tx, row.id);
          // Something added since: not locked, so start again.
          if (lines.some((line) => !ids.includes(line.item.variantId)))
            throw new CartChanged();
          const { lines: priced } = await priceRows(tx, lines, row.id, {
            userId: visitor.userId,
            currency: settings.currency,
          });
          // The plan as it is now: the same payments, or the cart changed.
          if (instalments) {
            const now = planIn(priced);
            if (
              now?.payments !== instalments.payments ||
              now.price !== instalments.price
            )
              throw new CartChanged();
          }
          let subtotal = 0;
          let position = 0;
          const sold: (typeof orderItems.$inferInsert)[] = [];
          for (const { row: line, priced: price, bundle, bump } of priced) {
            const { item, variant, product } = line;
            if (price.issue || !product || !variant) throw new CartChanged();
            subtotal += price.price * item.quantity;
            const lineId = crypto.randomUUID();
            sold.push({
              id: lineId,
              orderId,
              position: position++,
              productId: product.id,
              variantId: variant.id,
              title: product.title,
              variantTitle: variantTitle(variant),
              sku: variant.sku,
              image: variant.image ?? product.media[0]?.src ?? null,
              kind: product.kind,
              // On a payment plan (PRD 126), what its payments add up to.
              unitPrice: instalments ? instalments.total : price.price,
              quantity: item.quantity,
              tracked: product.trackStock,
              holds: product.trackStock && !product.sellWhenOut,
              // A course sold alone (PRD 99, part C1): paying opens it.
              courseId: product.kind === "course" ? product.courseId : null,
              // Added with the tick box at its bump price (PRD 126, part A1).
              bump: !!bump,
            });
            // A bundle's items: lines of their own under it, at 0, each
            // what paying grants (a product to ship or download, or a
            // course), so paying takes each one's stock.
            for (const { loaded, variant: picked } of bundle?.components ??
              []) {
              // A plan (part D2): the one checked above, or it changed.
              const given = planOf(loaded.item);
              if (given) {
                if (
                  given.plan !== plan?.plan ||
                  given.months !== plan.months ||
                  product.id !== plan.bundleId
                )
                  throw new CartChanged();
                sold.push({
                  id: crypto.randomUUID(),
                  orderId,
                  position: position++,
                  title: planItemTitle(given.plan, given.months),
                  kind: "plan",
                  unitPrice: 0,
                  quantity: 1,
                  tracked: false,
                  holds: false,
                  bundleLineId: lineId,
                  plan: given.plan,
                  months: given.months,
                });
                continue;
              }
              const part = loaded.product;
              const course = loaded.course;
              // Every item's variant was locked above, or it changed since.
              if (picked && !ids.includes(picked.id)) throw new CartChanged();
              sold.push({
                id: crypto.randomUUID(),
                orderId,
                position: position++,
                productId: part?.id ?? null,
                variantId: picked?.id ?? null,
                title: course?.title ?? part?.title ?? "",
                variantTitle: picked ? variantTitle(picked) : "",
                sku: picked?.sku ?? "",
                image: course
                  ? (course.cover?.src ?? null)
                  : (picked?.image ?? part?.media[0]?.src ?? null),
                kind: course ? "course" : (part?.kind ?? "physical"),
                unitPrice: 0,
                quantity: loaded.item.quantity * item.quantity,
                tracked: !!part?.trackStock,
                holds: !!part?.trackStock && !part.sellWhenOut,
                bundleLineId: lineId,
                courseId: course?.id ?? null,
              });
            }
          }
          // Free shipping and the code were worked out on the cart as it
          // was read: one changed since (a bump ticked or taken out in
          // another tab) is charged as it is now, or not at all.
          if (subtotal !== cart.subtotal) throw new CartChanged();
          // Checked again on what's charged: a bundle may have gained a
          // course since the cart was read, or lost its plan.
          const pagesSold = sold.filter((line) => line.kind === "page");
          if (!visitor.userId && sold.some((line) => line.courseId))
            throw signInFirst();
          if (!visitor.userId && pagesSold.length) throw signInFirst("a page");
          if (plan && !sold.some((line) => line.kind === "plan"))
            throw new CartChanged();
          // A course sold alone (part C1) is never charged for what the
          // buyer gets anyway: one their bundle in the cart opens too, or
          // one they have already. A plan's course doesn't count: a plan can
          // end, and buying it is how to keep it.
          const alone = sold.filter(
            (line) => line.courseId && !line.bundleLineId,
          );
          for (const line of alone)
            if (
              sold.some(
                (other) => other !== line && other.courseId === line.courseId,
              )
            )
              throw new HTTPException(409, {
                message: `${line.title} is in your cart twice, on its own and in a bundle: take the one on its own out.`,
              });
          // Nor a page they bought already (PRD 94, part C).
          if ((alone.length || pagesSold.length) && visitor.userId) {
            const [learner] = await tx
              .select({
                id: schema.user.id,
                email: schema.user.email,
                emailVerified: schema.user.emailVerified,
              })
              .from(schema.user)
              .where(eq(schema.user.id, visitor.userId));
            const [courses, products] = learner
              ? await Promise.all([
                  alone.length ? courseGrants(tx, learner) : [],
                  pagesSold.length ? ownedProducts(tx, learner) : [],
                ])
              : [[], []];
            const owned = new Set(courses);
            const bought = new Set(products);
            const have =
              alone.find((line) => owned.has(line.courseId ?? "")) ??
              pagesSold.find((line) => bought.has(line.productId ?? ""));
            if (have)
              throw new HTTPException(409, {
                message: `You have ${have.title} already: take it out of your cart.`,
              });
          }
          const [order] = await tx
            .insert(orders)
            .values({
              id: orderId,
              cartId: row.id,
              userId: visitor.userId,
              visitorId: visitor.visitorId,
              currency: settings.currency,
              // A payment plan's totals are what's been paid: the first
              // payment, until Stripe says more.
              subtotal: instalments ? instalments.price : subtotal,
              total: instalments ? instalments.price : subtotal,
              ...(deps.hostedCheckout && coupon && code
                ? { promotionCodes: [code.row.code] }
                : {}),
              instalments: instalments?.payments ?? null,
              instalmentAmount: instalments?.price ?? null,
              email: visitor.email,
              // The workspace its plan goes to (part D2).
              organizationId: plan?.workspace.id ?? null,
              country,
              // The buyer's note, for whoever packs it (part C).
              note: cart.note,
              // Held from now; set again to the session's expiry below.
              reservedUntil: new Date(Date.now() + holdFor),
              attribution: visitor.attribution,
              referral: visitor.referral ?? null,
              // Filled from an abandoned checkout's resume link (PRD 151):
              // paid, it's recovered.
              recoveryLinkId,
            })
            .returning({ number: orders.number });
          await tx.insert(orderItems).values(sold);
          // The prices shown here are the ones checkout charges: seen. An
          // order bump's is its bump price (PRD 126, part A1).
          await tx
            .update(cartItems)
            .set({
              seenPrice: sql`(select coalesce(v.price, p.price) from store_variants v join store_products p on p.id = v.product_id where v.id = ${cartItems.variantId})`,
            })
            .where(eq(cartItems.cartId, row.id));
          for (const { row: line, priced: price, bump } of priced)
            if (bump)
              await tx
                .update(cartItems)
                .set({ seenPrice: price.price })
                .where(
                  and(
                    eq(cartItems.cartId, row.id),
                    eq(cartItems.variantId, line.item.variantId),
                  ),
                );
          return {
            number: order?.number ?? 0,
            sold,
            released: earlier.flatMap((each) =>
              each.session ? [each.session] : [],
            ),
          };
        })
        .catch((error) => {
          throw error instanceof CartChanged ? cartChanged() : error;
        });
      // A session another checkout of this cart made since the check above.
      for (const session of placed.released)
        if (!ended.has(session)) await endQuietly(session);
      // Worked out now, after any wait for locks: Stripe wants a session to
      // last 30 minutes at least.
      const reservedUntil = new Date(Date.now() + holdFor);
      const charged = placed.sold.filter((line) => !line.bundleLineId);
      const subscription = plan?.subscription;
      const managedPaymentsEligibility = deps.managedPaymentsEnabled
        ? checkManagedPaymentsEligibility(
            placed.sold.map((line) => ({
              kind: line.kind,
              isInstalment: Boolean(instalments),
            })),
          )
        : null;
      const managedPayments = Boolean(managedPaymentsEligibility?.eligible);
      // When running on a hosted MoR (Paddle, Lemon Squeezy, Whop), apply any
      // server-checked store discount directly to the charged lines so no Stripe
      // coupon is needed (PRD 181).
      const rawLines = charged.map((line) => ({
        name: line.title,
        description: instalments
          ? `${instalments.payments} monthly payments`
          : bundleDescription(line, placed.sold),
        image: stripeImage(deps.appOrigin, line.image ?? null),
        unitAmount: instalments ? instalments.price : line.unitPrice,
        quantity: line.quantity,
      }));
      const checkoutLines =
        deps.hostedCheckout && coupon && code
          ? applyHostedDiscount(rawLines, {
              percentOff: code.row.percentOff,
              amountOff: code.row.amountOff,
            })
          : rawLines;
      const rawSubtotal = rawLines.reduce(
        (sum, line) => sum + line.unitAmount * line.quantity,
        0,
      );
      const discountedSubtotal = checkoutLines.reduce(
        (sum, line) => sum + line.unitAmount * line.quantity,
        0,
      );
      const hostedDiscountAmount =
        deps.hostedCheckout && coupon && code
          ? Math.max(0, rawSubtotal - discountedSubtotal)
          : 0;
      let session: { id: string; clientSecret: string; checkoutUrl?: string };
      try {
        session = await stripeCall(async () =>
          gateway.createSession({
            orderId,
            orderNumber: placed.number,
            currency: settings.currency,
            // What's charged: a bundle is one line, its items named in its
            // description. On a payment plan (PRD 126), each month's payment.
            lines: checkoutLines,
            ...(instalments
              ? { instalments: { payments: instalments.payments } }
              : {}),
            email: visitor.email,
            returnUrl: `${deps.appOrigin}${checkoutCompletePath}?session={CHECKOUT_SESSION_ID}`,
            expiresAt: reservedUntil,
            shipping,
            automaticTax: settings.taxMode === "stripe",
            pricesIncludeTax: settings.pricesIncludeTax,
            managedPayments,
            coupon,
            ...(deps.hostedCheckout && coupon && code
              ? {
                  discountCode: code.row.code,
                  discountAmount: hostedDiscountAmount,
                }
              : {}),
            phone: settings.collectPhone,
            taxIds: settings.collectTaxIds,
            // Who may be asked back if they leave it (PRD 151): Stripe's
            // box, shown only where the law needs one.
            promotionsConsent: true,
            // A bundle that starts its plan's subscription (part D2): the
            // workspace, buyer and plan, and the one-time part of the first
            // invoice, which the plan's commission leaves out.
            ...(subscription && plan
              ? {
                  subscription: {
                    customerId: subscription.customerId,
                    priceId: subscription.priceId,
                    quantity: subscription.quantity,
                    metadata: {
                      organizationId: plan.workspace.id,
                      userId: visitor.userId ?? "",
                      plan: plan.plan,
                      storeOneTime: String(
                        charged.reduce(
                          (sum, line) => sum + line.unitPrice * line.quantity,
                          0,
                        ),
                      ),
                    },
                  },
                }
              : {}),
            branding: {
              ...storeCheckoutBranding,
              displayName: (await deps.siteName()) || "Checkout",
            },
          }),
        );
      } catch (error) {
        // Nothing to pay: let the stock go.
        await db.delete(orders).where(eq(orders.id, orderId));
        throw error;
      }
      // Kept only while nothing has let its hold go: a checkout of the same
      // cart opened meanwhile (another tab) supersedes this one, and this
      // session ends so only one can be paid.
      const [kept] = await db
        .update(orders)
        .set({
          stripeSessionId: session.id,
          reservedUntil,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(orders.id, orderId),
            eq(orders.status, "pending"),
            gt(orders.reservedUntil, sql`now()`),
          ),
        )
        .returning({ id: orders.id });
      if (!kept) {
        await endQuietly(session.id);
        throw superseded();
      }
      return {
        clientSecret: session.clientSecret,
        publishableKey,
        ...(session.checkoutUrl ? { checkoutUrl: session.checkoutUrl } : {}),
        orderId,
        cart: {
          ...cart,
          lines: cart.lines.map((line) => ({ ...line, wasPrice: null })),
        },
        country,
        rates: shipping?.rates ?? [],
        notices,
        reservedUntil: reservedUntil.toISOString(),
      };
    },

    /** An order by its Stripe session, for the completion page. */
    async bySession(sessionId: string) {
      const [order] = await db
        .select()
        .from(orders)
        .where(eq(orders.stripeSessionId, sessionId))
        .limit(1);
      if (!order)
        throw new HTTPException(404, {
          message: "There's no order for that checkout",
        });
      const items = await db
        .select()
        .from(orderItems)
        .where(eq(orderItems.orderId, order.id))
        .orderBy(asc(orderItems.position));
      const settings = await deps.settings();
      const shown = publicOrder(
        order,
        items,
        settings.pricesIncludeTax,
        await grantLinks(db, items),
        undefined,
        null,
        await orderTickets(db, deps.secret, items),
      );
      // Links to products still on sale. The lines shown are the ones
      // charged: a bundle's items are inside its line.
      const top = items.filter((item) => !item.bundleLineId);
      const ids = top.flatMap((item) =>
        item.productId ? [item.productId] : [],
      );
      const live = ids.length
        ? await db
            .select({ id: products.id, slug: products.slug })
            .from(products)
            .where(and(inArray(products.id, ids), listedProduct))
        : [];
      return {
        ...shown,
        items: shown.items.map((item, index) => ({
          ...item,
          slug:
            live.find((each) => each.id === top[index]?.productId)?.slug ??
            null,
        })),
      };
    },

    // --- Admin → Store → Discounts ----------------------------------------

    discounts: listDiscounts,

    async createDiscount(
      actorId: string,
      input: z.output<typeof discountInputSchema>,
    ): Promise<Discount> {
      const gateway = deps.gateway;
      if (!gateway) throw off();
      const [taken] = await db
        .select({ id: discounts.id })
        .from(discounts)
        .where(eq(discounts.code, input.code));
      if (taken)
        throw new HTTPException(409, {
          message: "Another discount uses that code",
        });
      // Limited to an event's tickets: one selling them, and its tiers.
      if (input.eventId) {
        const event = (await ticketEvents([])).find(
          (each) => each.id === input.eventId,
        );
        if (!event)
          throw new HTTPException(400, {
            message: "That event isn't selling tickets",
          });
        if (
          input.tierIds.some(
            (tierId) => !event.tiers.some((tier) => tier.id === tierId),
          )
        )
          throw new HTTPException(400, {
            message: "Choose tickets of that event",
          });
      }
      const settings = await deps.settings();
      const id = crypto.randomUUID();
      const expiresAt = input.expiresAt ? new Date(input.expiresAt) : null;
      if (expiresAt && expiresAt <= new Date())
        throw new HTTPException(400, {
          message: "Pick an end date in the future",
        });
      // A coupon only: with no promotion code, plan checkout can't take it.
      const made = await stripeCall(() =>
        gateway.createDiscount({
          discountId: id,
          code: input.code,
          percentOff: input.kind === "percent" ? input.value : null,
          amountOff: input.kind === "amount" ? input.value : null,
          currency: settings.currency,
          maxRedemptions: input.maxRedemptions,
        }),
      );
      const [row] = await db
        .insert(discounts)
        .values({
          id,
          code: input.code,
          percentOff: input.kind === "percent" ? input.value : null,
          amountOff: input.kind === "amount" ? input.value : null,
          currency: settings.currency,
          minimum: input.minimum,
          maxRedemptions: input.maxRedemptions,
          expiresAt,
          stripeCouponId: made.couponId,
          eventId: input.eventId,
          tierIds: input.eventId ? [...new Set(input.tierIds)] : [],
          createdBy: actorId,
        })
        .returning();
      if (!row) throw new Error("The discount wasn't saved");
      return discountDto(
        row,
        0,
        row.eventId ? await ticketEvents([row.eventId]) : [],
      );
    },

    async setDiscountActive(id: string, active: boolean): Promise<Discount> {
      const gateway = deps.gateway;
      if (!gateway) throw off();
      const [row] = await db
        .select()
        .from(discounts)
        .where(eq(discounts.id, id));
      if (!row)
        throw new HTTPException(404, {
          message: "That discount doesn't exist",
        });
      // Switching one off is ours alone: the coupon can't be typed anywhere,
      // and the cart only takes active codes. A promotion code left from
      // before discounts were bare coupons is switched off at Stripe for
      // good on this save, so plan checkout can't take it.
      const legacy = row.stripePromotionCodeId;
      if (legacy) await stripeCall(() => gateway.retirePromotionCode(legacy));
      await db
        .update(discounts)
        .set({
          active,
          ...(legacy ? { stripePromotionCodeId: null } : {}),
          updatedAt: new Date(),
        })
        .where(eq(discounts.id, id));
      const saved = (await listDiscounts()).discounts.find(
        (each) => each.id === id,
      );
      if (!saved)
        throw new HTTPException(404, {
          message: "That discount doesn't exist",
        });
      return saved;
    },
  };
}
export type Checkout = ReturnType<typeof createCheckout>;

/**
 * Applies a server-validated store discount directly to checkout line unit
 * amounts for hosted MoR checkouts (Paddle, Lemon Squeezy, Whop — PRD 181).
 *
 * Preserves exact minor-unit totals across multi-quantity lines by splitting a
 * line when a fixed-amount discount does not divide evenly by `quantity`.
 */
export function applyHostedDiscount<
  T extends { unitAmount: number; quantity: number },
>(
  lines: readonly T[],
  discount: { percentOff: number | null; amountOff: number | null },
): T[] {
  if (discount.percentOff !== null && discount.percentOff > 0) {
    const keepRatio = Math.max(0, 100 - discount.percentOff) / 100;
    return lines.map((line) => ({
      ...line,
      unitAmount: Math.max(0, Math.round(line.unitAmount * keepRatio)),
    }));
  }
  if (discount.amountOff !== null && discount.amountOff > 0) {
    let remaining = Math.round(discount.amountOff);
    const out: T[] = [];
    for (const line of lines) {
      if (remaining <= 0 || line.quantity <= 0) {
        out.push(line);
        continue;
      }
      const lineTotal = line.unitAmount * line.quantity;
      const taken = Math.min(lineTotal, remaining);
      remaining -= taken;
      const targetTotal = Math.max(0, lineTotal - taken);
      const baseUnit = Math.floor(targetTotal / line.quantity);
      const remainder = targetTotal - baseUnit * line.quantity;
      if (remainder === 0) {
        out.push({ ...line, unitAmount: baseUnit });
      } else {
        // Split into exact-penny lines so sum(unitAmount * quantity) === targetTotal.
        out.push({ ...line, unitAmount: baseUnit + 1, quantity: remainder });
        out.push({
          ...line,
          unitAmount: baseUnit,
          quantity: line.quantity - remainder,
        });
      }
    }
    return out;
  }
  return [...lines];
}

/**
 * A charged line's description on Stripe's form: its options, or for a
 * bundle, what's in it ("Includes 1 × Guide, Zero to one").
 */
function bundleDescription(
  line: typeof orderItems.$inferInsert,
  sold: (typeof orderItems.$inferInsert)[],
) {
  const parts = sold.filter((each) => each.bundleLineId === line.id);
  if (!parts.length) return line.variantTitle || null;
  const text = `Includes ${parts
    .map((each) =>
      each.kind === "course"
        ? each.title
        : `${each.quantity / line.quantity} × ${each.title}${each.variantTitle ? ` (${each.variantTitle})` : ""}`,
    )
    .join(", ")}`;
  return text.length > 450 ? `${text.slice(0, 449)}…` : text;
}

function discountDto(
  row: typeof discounts.$inferSelect,
  used: number,
  ticketed: DiscountList["events"],
): Discount {
  const event = row.eventId
    ? ticketed.find((each) => each.id === row.eventId)
    : null;
  return {
    id: row.id,
    code: row.code,
    kind: row.percentOff !== null ? "percent" : "amount",
    value: row.percentOff ?? row.amountOff ?? 0,
    currency:
      row.amountOff !== null || row.minimum !== null ? row.currency : null,
    minimum: row.minimum,
    maxRedemptions: row.maxRedemptions,
    expiresAt: row.expiresAt?.toISOString() ?? null,
    active: row.active,
    used: Number(used),
    event: event ? { id: event.id, title: event.title } : null,
    tiers: event
      ? event.tiers.filter((tier) => row.tierIds.includes(tier.id))
      : [],
    createdAt: row.createdAt.toISOString(),
  };
}
