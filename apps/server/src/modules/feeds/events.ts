/*
 * Meta's pixel and Conversions API events (PRD 103, part A). The browser
 * says what it saw (a product, an add to the cart, checkout opening); the
 * server works out the ids, prices and contents from its own records, queues
 * the server's copy and answers with the pixel's, both under one event id so
 * Meta counts it once. Purchase comes only from Stripe's webhook, once per
 * order. Nothing is sent for a visitor who hasn't said yes to the opt-in
 * cookie banner, a bot, or the site's own staff, and nothing at all until
 * Meta's ids are set. Events are queued and sent in the background with
 * backoff: Meta being down never slows a page or a checkout, and a token
 * Meta refuses pauses the queue (keeping every event) instead of failing it.
 */
import { createHash, randomUUID } from "node:crypto";
import {
  type ConsentMode,
  feedItemId,
  type MetaCustomData,
  type MetaEventName,
  type MetaEventStatus,
  type MetaEvents,
  type MetaPixel,
  type MetaPixelEvent,
  type MetaSettingsInput,
  type MetaStatus,
  type MetaTrack,
  metaEventNames,
  type OrderStatus,
  orderPaid,
  siteConsentInputSchema,
  variantPrice,
} from "@repo/contracts";
import {
  and,
  asc,
  type Database,
  desc,
  eq,
  inArray,
  lt,
  lte,
  or,
  schema,
  sql,
} from "@repo/db";
import type { Logger } from "../../lib/logger.js";
import type {
  BillingHooks,
  BillingTransaction,
  StoreSessionEvent,
} from "../billing/hooks.js";
import { majorUnits } from "./build.js";
import {
  type MetaConfig,
  type MetaGraph,
  MetaGraphError,
  type MetaServerEvent,
  missingMetaSettings,
} from "./meta.js";

const {
  metaEvents: events,
  metaSettings: settingsTable,
  storeOrders,
  storeOrderItems,
  storeProducts,
  storeVariants,
} = schema;

/** Who's behind a browser's event, from its request. */
export type MetaVisitor = {
  /**
   * The visitor said yes to marketing: the cookie banner is in opt-in and
   * they agreed (or the regional banner doesn't ask where they are).
   */
  tracked: boolean;
  /** A bot, or the site's own admins and viewers: never counted. */
  ignored: boolean;
  ip: string | null;
  userAgent: string | null;
  fbp: string | null;
  fbc: string | null;
  visitorId: string | null;
  email: string | null;
};

// Minutes to wait after each failed try; the last try gives up.
const backoffMinutes = [1, 5, 30, 120, 360];
const maxAttempts = backoffMinutes.length + 1;
// Meta refuses a whole request holding an event older than this.
const maxAgeMs = 7 * 24 * 60 * 60 * 1000;
const keepDays = 30;
const batchSize = 500;
const shown = 50;
// How long a token Meta refused stops sending, unless it changes first.
const pauseMs = 6 * 60 * 60 * 1000;

export const sha256 = (value: string) =>
  createHash("sha256").update(value).digest("hex");

/** Meta's normalised, hashed email: trimmed and lower case. */
export const hashEmail = (email: string) => sha256(email.trim().toLowerCase());
/** Meta's normalised, hashed phone: digits only, with the country code. */
export function hashPhone(phone: string) {
  const digits = phone.replace(/\D/g, "").replace(/^0+/, "");
  return digits.length >= 7 ? sha256(digits) : null;
}

/** The page's address, only when it's on the site itself; null otherwise. */
export function sitePage(pageUrl: string | null | undefined, origin?: string) {
  if (!pageUrl || !origin) return null;
  const url = URL.parse(pageUrl);
  const site = URL.parse(origin);
  if (!url || !site || url.origin !== site.origin) return null;
  return url.href.slice(0, 2000);
}

/** The click id as Meta's fbc, from a page's address, when there's no cookie. */
export function fbcFrom(pageUrl: string | null, at: Date) {
  if (!pageUrl) return null;
  const fbclid = URL.parse(pageUrl)?.searchParams.get("fbclid");
  return fbclid && /^[\w-]{1,500}$/.test(fbclid)
    ? `fb.1.${at.getTime()}.${fbclid}`
    : null;
}

/** Meta's user_data: hashed where Meta asks, plain where it says not to. */
export function userData(input: {
  email?: string | null;
  phone?: string | null;
  country?: string | null;
  visitorId?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  fbp?: string | null;
  fbc?: string | null;
}) {
  const data: Record<string, unknown> = {};
  if (input.email) data.em = [hashEmail(input.email)];
  const phone = input.phone ? hashPhone(input.phone) : null;
  if (phone) data.ph = [phone];
  if (input.country && /^[A-Za-z]{2}$/.test(input.country))
    data.country = [sha256(input.country.toLowerCase())];
  if (input.visitorId) data.external_id = [sha256(input.visitorId)];
  if (input.ip) data.client_ip_address = input.ip;
  if (input.userAgent) data.client_user_agent = input.userAgent.slice(0, 500);
  if (input.fbp) data.fbp = input.fbp.slice(0, 200);
  if (input.fbc) data.fbc = input.fbc.slice(0, 600);
  return data;
}

/**
 * An order's lines as Meta's custom data, by the feed's ids. A bundle's
 * own line is left out, as the feed leaves bundles out (PRD 93, part D1);
 * the products it held go in at their quantities, with no price of their
 * own (the order's value carries what was paid). A bundle of courses
 * names nothing, and still counts with its value.
 */
export function orderContentsOf(
  items: Pick<
    typeof storeOrderItems.$inferSelect,
    "kind" | "sku" | "variantId" | "quantity" | "unitPrice" | "bundleLineId"
  >[],
  order: { total: number; currency: string },
): MetaCustomData | null {
  const contents = items
    .filter((item) => item.variantId && item.kind !== "bundle")
    .map((item) => ({
      id: feedItemId({ sku: item.sku, id: item.variantId ?? "" }),
      quantity: item.quantity,
      ...(item.bundleLineId
        ? {}
        : { item_price: majorUnits(item.unitPrice, order.currency) }),
    }));
  if (!items.length) return null;
  return {
    content_ids: contents.map((item) => item.id),
    content_type: "product",
    contents,
    value: majorUnits(order.total, order.currency),
    currency: order.currency.toUpperCase(),
    num_items: contents.reduce((sum, item) => sum + item.quantity, 0),
  };
}

type Deps = {
  graph?: MetaGraph | null;
  logger?: Pick<Logger, "warn">;
  now?: () => Date;
  /** The cookie banner's mode; read from the site's settings by default. */
  consentMode?: () => Promise<ConsentMode>;
};

export type MetaEventsService = ReturnType<typeof createMetaEvents>;

export function createMetaEvents(
  db: Database,
  config: MetaConfig,
  {
    graph = null,
    logger,
    now = () => new Date(),
    consentMode = () => savedConsentMode(db),
  }: Deps = {},
) {
  const pixelOn = Boolean(config.datasetId);
  const eventsOn = Boolean(config.datasetId && config.accessToken && graph);
  const catalogOn = Boolean(config.catalogId && config.accessToken && graph);
  // The token a pause belongs to, by a short hash: a new one sends at once.
  const tokenTag = config.accessToken
    ? sha256(config.accessToken).slice(0, 16)
    : null;

  async function settings(within: Database | BillingTransaction = db) {
    const [row] = await within
      .select()
      .from(settingsTable)
      .where(eq(settingsTable.id, "meta"));
    return {
      testEventCode: row?.testEventCode ?? "",
      limitedDataUse: row?.limitedDataUse ?? true,
    };
  }

  /** Meta refused this token: until when, and what it said. */
  async function paused() {
    const [row] = await db
      .select({
        until: settingsTable.pausedUntil,
        reason: settingsTable.pauseReason,
        token: settingsTable.pausedToken,
      })
      .from(settingsTable)
      .where(eq(settingsTable.id, "meta"));
    if (!row?.until || row.until <= now() || row.token !== tokenTag)
      return null;
    return { until: row.until, reason: row.reason ?? "" };
  }

  async function status(): Promise<MetaStatus> {
    const [saved, mode, pause] = await Promise.all([
      settings(),
      consentMode(),
      paused(),
    ]);
    return {
      pixel: pixelOn,
      events: eventsOn,
      catalog: catalogOn,
      graphVersion: config.graphVersion,
      missing: missingMetaSettings(config),
      ...saved,
      consentMode: mode,
      paused: pause
        ? { until: pause.until.toISOString(), reason: pause.reason }
        : null,
    };
  }

  /** The server's copy of an event, queued once per name and id. */
  async function enqueue(
    within: Database | BillingTransaction,
    event: Omit<MetaServerEvent, "action_source" | "data_processing_options">,
    orderId: string | null = null,
  ) {
    // Read where the event is written: inside a webhook's transaction.
    const saved = await settings(within);
    const payload: MetaServerEvent = {
      ...event,
      action_source: "website",
      ...(saved.limitedDataUse
        ? {
            data_processing_options: ["LDU"],
            data_processing_options_country: 0,
            data_processing_options_state: 0,
          }
        : { data_processing_options: [] }),
    };
    const added = await within
      .insert(events)
      .values({
        id: randomUUID(),
        eventName: event.event_name,
        eventId: event.event_id,
        payload,
        testCode: saved.testEventCode || null,
        orderId,
      })
      .onConflictDoNothing()
      .returning({ id: events.id });
    return added.length > 0;
  }

  function serverCopy(
    name: MetaEventName,
    eventId: string,
    data: MetaCustomData,
    visitor: MetaVisitor,
    pageUrl: string,
  ) {
    const at = now();
    // Only a page on the site itself: anything else is left out.
    const page = sitePage(pageUrl, config.appOrigin);
    return {
      event_name: name,
      event_id: eventId,
      event_time: Math.floor(at.getTime() / 1000),
      ...(page ? { event_source_url: page } : {}),
      user_data: userData({
        email: visitor.email,
        visitorId: visitor.visitorId,
        ip: visitor.ip,
        userAgent: visitor.userAgent,
        fbp: visitor.fbp,
        fbc: visitor.fbc ?? fbcFrom(page, at),
      }),
      custom_data: data as Record<string, unknown>,
    };
  }

  async function currency() {
    const [row] = await db
      .select({ currency: schema.storeSettings.currency })
      .from(schema.storeSettings)
      .limit(1);
    return row?.currency ?? "GBP";
  }

  /** The pixel's payload for what the browser saw, from the server's records. */
  async function contentsOf(
    input: MetaTrack,
  ): Promise<{ eventId: string; data: MetaCustomData } | null> {
    const money = await currency();
    if (input.name === "ViewContent" || input.name === "AddToCart") {
      const variantId = input.variantId;
      const productId = input.name === "ViewContent" ? input.productId : null;
      const [product] = await db
        .select()
        .from(storeProducts)
        .where(
          variantId
            ? sql`${storeProducts.id} = (select ${storeVariants.productId} from ${storeVariants} where ${storeVariants.id} = ${variantId})`
            : eq(storeProducts.id, productId ?? ""),
        );
      if (product?.status !== "active") return null;
      if (productId && product.id !== productId) return null;
      const variants = await db
        .select()
        .from(storeVariants)
        .where(eq(storeVariants.productId, product.id))
        .orderBy(asc(storeVariants.position));
      const variant = variantId
        ? variants.find((each) => each.id === variantId)
        : variants.length === 1
          ? variants[0]
          : undefined;
      if (variantId && !variant) return null;
      // Only a combination that's sold can go in a cart.
      if (input.name === "AddToCart" && !variant?.available) return null;
      if (!variant) {
        // Only the product is known: its group, as the feed's
        // item_group_id. Its lowest price stands for it.
        const prices = variants
          .map((each) => variantPrice(product, each))
          .filter((price): price is number => price !== null);
        const low = prices.length ? Math.min(...prices) : null;
        return {
          eventId: input.eventId,
          data: {
            content_ids: [product.id],
            content_type: "product_group",
            ...(low !== null
              ? { value: majorUnits(low, money), currency: money }
              : {}),
          },
        };
      }
      const id = feedItemId(variant);
      const price = variantPrice(product, variant);
      const quantity = input.name === "AddToCart" ? input.quantity : 1;
      return {
        eventId: input.eventId,
        data: {
          content_ids: [id],
          content_type: "product",
          contents: [
            {
              id,
              quantity,
              ...(price !== null
                ? { item_price: majorUnits(price, money) }
                : {}),
            },
          ],
          ...(price !== null
            ? { value: majorUnits(price * quantity, money), currency: money }
            : {}),
        },
      };
    }
    // Checkout opening: the pending order it made, by its unguessable id.
    const [order] = await db
      .select()
      .from(storeOrders)
      .where(eq(storeOrders.id, input.orderId));
    if (
      order?.status !== "pending" ||
      now().getTime() - order.createdAt.getTime() > 60 * 60 * 1000
    )
      return null;
    const data = await orderContents(db, order);
    return data ? { eventId: `checkout:${order.id}`, data } : null;
  }

  /** An order's contents as Meta's custom data, by the feed's ids. */
  async function orderContents(
    within: Database | BillingTransaction,
    order: typeof storeOrders.$inferSelect,
  ): Promise<MetaCustomData | null> {
    const items = await within
      .select()
      .from(storeOrderItems)
      .where(eq(storeOrderItems.orderId, order.id))
      .orderBy(asc(storeOrderItems.position));
    return orderContentsOf(items, order);
  }

  // --- Delivery ---------------------------------------------------------

  let running: Promise<void> | null = null;
  let again = false;

  /** Sends what's due, one run at a time; a call during a run runs again. */
  function kick() {
    if (!eventsOn) return Promise.resolve();
    if (running) {
      again = true;
      return running;
    }
    running = (async () => {
      do {
        again = false;
        await deliver().catch((error: unknown) => {
          logger?.warn(
            { errorName: error instanceof Error ? error.name : "Error" },
            "Sending Meta events failed; the next run retries",
          );
        });
      } while (again);
    })().finally(() => {
      running = null;
    });
    return running;
  }

  type Claimed = typeof events.$inferSelect;

  // Sent or given up on: the visitor's details aren't kept.
  const scrubbed = (payload: Record<string, unknown>) => {
    const { user_data: _, ...kept } = payload;
    return kept;
  };

  /**
   * Meta refused the token: nothing more goes until it changes, an admin
   * says try again, or the pause runs out. The events wait, untouched.
   */
  async function pause(error: MetaGraphError, rows: Claimed[]) {
    const until = new Date(now().getTime() + pauseMs);
    const values = {
      pausedUntil: until,
      pauseReason: error.message.slice(0, 300),
      pausedToken: tokenTag,
    };
    await db
      .insert(settingsTable)
      .values({ id: "meta", ...values })
      .onConflictDoUpdate({ target: settingsTable.id, set: values });
    // Not an attempt: they go as soon as the pause is over.
    if (rows.length)
      await db
        .update(events)
        .set({
          lastError: `Waiting: ${error.message}`.slice(0, 300),
          nextAttemptAt: now(),
        })
        .where(
          inArray(
            events.id,
            rows.map((row) => row.id),
          ),
        );
    logger?.warn(
      { errorName: error.name, code: error.code },
      "Meta refused the Conversions API token; sending is paused and events are kept",
    );
  }

  async function settle(row: Claimed, outcome: "sent" | Error) {
    const attempts = row.attempts + 1;
    if (outcome === "sent") {
      await db
        .update(events)
        .set({
          status: "sent",
          attempts,
          sentAt: now(),
          lastError: null,
          payload: scrubbed(row.payload),
        })
        .where(eq(events.id, row.id));
      return;
    }
    // A bad event fails at once; anything else tries again with backoff.
    const kind = outcome instanceof MetaGraphError ? outcome.kind : "transient";
    const giveUp = kind === "event" || attempts >= maxAttempts;
    await db
      .update(events)
      .set({
        status: giveUp ? "failed" : "queued",
        attempts,
        lastError: outcome.message.slice(0, 300),
        nextAttemptAt: new Date(
          now().getTime() +
            (backoffMinutes[attempts - 1] ?? backoffMinutes.at(-1) ?? 360) *
              60_000,
        ),
        ...(giveUp ? { payload: scrubbed(row.payload) } : {}),
      })
      .where(eq(events.id, row.id));
  }

  /** Sends a batch; "paused" when Meta refused the token, so stop. */
  async function send(
    rows: Claimed[],
    testEventCode: string | null,
  ): Promise<"done" | "paused"> {
    if (!graph || !rows.length) return "done";
    try {
      await graph.sendEvents({
        events: rows.map((row) => row.payload as MetaServerEvent),
        ...(testEventCode ? { testEventCode } : {}),
      });
      for (const row of rows) await settle(row, "sent");
      return "done";
    } catch (error) {
      const failure =
        error instanceof Error ? error : new Error("Meta refused the events");
      if (failure instanceof MetaGraphError && failure.kind === "auth") {
        await pause(failure, rows);
        return "paused";
      }
      // A bad parameter points at one event, which refuses the whole
      // request: halve the batch until it's alone, and the rest go.
      if (
        failure instanceof MetaGraphError &&
        failure.kind === "event" &&
        rows.length > 1
      ) {
        const half = Math.ceil(rows.length / 2);
        if ((await send(rows.slice(0, half), testEventCode)) === "paused")
          return "paused";
        return send(rows.slice(half), testEventCode);
      }
      for (const row of rows) await settle(row, failure);
      return "done";
    }
  }

  async function deliver() {
    if (!eventsOn) return;
    if (await paused()) return;
    const at = now();
    // Claimed for two minutes, so another run (or replica) skips them.
    const claimed = await db
      .update(events)
      .set({ nextAttemptAt: new Date(at.getTime() + 2 * 60_000) })
      .where(
        inArray(
          events.id,
          db
            .select({ id: events.id })
            .from(events)
            .where(
              and(eq(events.status, "queued"), lte(events.nextAttemptAt, at)),
            )
            .orderBy(asc(events.createdAt))
            .limit(batchSize)
            .for("update", { skipLocked: true }),
        ),
      )
      .returning();
    const fresh: Claimed[] = [];
    for (const row of claimed) {
      const time = Number((row.payload as { event_time?: unknown }).event_time);
      if (!Number.isFinite(time) || at.getTime() - time * 1000 > maxAgeMs)
        await db
          .update(events)
          .set({
            status: "failed",
            lastError: "Older than 7 days, which Meta refuses",
            payload: scrubbed(row.payload),
          })
          .where(eq(events.id, row.id));
      else fresh.push(row);
    }
    const byCode = new Map<string, Claimed[]>();
    for (const row of fresh) {
      const key = row.testCode ?? "";
      byCode.set(key, [...(byCode.get(key) ?? []), row]);
    }
    for (const [code, rows] of byCode)
      if ((await send(rows, code || null)) === "paused") return;
  }

  return {
    status,
    settings,
    configured: { pixel: pixelOn, events: eventsOn, catalog: catalogOn },
    /** Meta's API, shared with the feeds' catalogue pushes; null without a token. */
    graph,

    async saveSettings(actorId: string, input: MetaSettingsInput) {
      await db
        .insert(settingsTable)
        .values({ id: "meta", ...input, updatedBy: actorId })
        .onConflictDoUpdate({
          target: settingsTable.id,
          set: { ...input, updatedBy: actorId, updatedAt: now() },
        });
      return status();
    },

    /**
     * The browser's pixel: on once the dataset id is set and the cookie
     * banner asks for consent (opt-in). The browser still waits for the
     * visitor's yes.
     */
    async pixel(): Promise<MetaPixel> {
      const [saved, mode] = await Promise.all([settings(), consentMode()]);
      return {
        pixelId: pixelOn && mode === "opt-in" ? config.datasetId : null,
        limitedDataUse: saved.limitedDataUse,
      };
    },

    /** Sends again now, after Meta refused the token (an admin's call). */
    async resume() {
      await db
        .update(settingsTable)
        .set({ pausedUntil: null, pauseReason: null, pausedToken: null })
        .where(eq(settingsTable.id, "meta"));
      void kick();
      return status();
    },

    /**
     * The pixel's payload for what the browser saw (null: send nothing),
     * with the server's copy queued under the same event id.
     */
    async track(
      input: MetaTrack,
      visitor: MetaVisitor,
    ): Promise<MetaPixelEvent> {
      if (!pixelOn || !visitor.tracked || visitor.ignored) return null;
      const found = await contentsOf(input);
      if (!found) return null;
      if (eventsOn) {
        const added = await enqueue(
          db,
          serverCopy(
            input.name,
            found.eventId,
            found.data,
            visitor,
            input.pageUrl,
          ),
          input.name === "InitiateCheckout" ? input.orderId : null,
        );
        if (added) void kick();
      }
      return { name: input.name, eventId: found.eventId, data: found.data };
    },

    /**
     * The pixel's Purchase on the thank-you page: only for an order
     * Stripe's webhook has already marked paid, under the server's id.
     */
    async purchasePixel(
      sessionId: string,
      visitor: MetaVisitor,
    ): Promise<MetaPixelEvent> {
      if (!pixelOn || !visitor.tracked || visitor.ignored) return null;
      const [order] = await db
        .select()
        .from(storeOrders)
        .where(eq(storeOrders.stripeSessionId, sessionId));
      if (!order || !orderPaid(order.status as OrderStatus)) return null;
      const data = await orderContents(db, order);
      return data
        ? {
            name: "Purchase",
            eventId: `purchase:${sessionId}`,
            data: { ...data, order_id: String(order.number) },
          }
        : null;
    },

    /** Admin → Store → Feeds → Events: what's connected and the last 50. */
    async list(): Promise<MetaEvents> {
      const [rows, counts] = await Promise.all([
        db.select().from(events).orderBy(desc(events.createdAt)).limit(shown),
        db
          .select({ status: events.status, count: sql<number>`count(*)::int` })
          .from(events)
          .groupBy(events.status),
      ]);
      const count = (name: MetaEventStatus) =>
        counts.find((each) => each.status === name)?.count ?? 0;
      return {
        status: await status(),
        counts: {
          queued: count("queued"),
          sent: count("sent"),
          failed: count("failed"),
        },
        events: rows
          .filter((row) =>
            (metaEventNames as readonly string[]).includes(row.eventName),
          )
          .map((row) => {
            const data = ((row.payload as { custom_data?: unknown })
              .custom_data ?? {}) as {
              content_ids?: unknown;
              value?: unknown;
              currency?: unknown;
            };
            return {
              id: row.id,
              eventName: row.eventName as MetaEventName,
              eventId: row.eventId,
              status: row.status as MetaEventStatus,
              attempts: row.attempts,
              lastError: row.lastError,
              test: Boolean(row.testCode),
              contentIds: Array.isArray(data.content_ids)
                ? data.content_ids.map(String)
                : [],
              value: typeof data.value === "number" ? data.value : null,
              currency:
                typeof data.currency === "string" ? data.currency : null,
              createdAt: row.createdAt.toISOString(),
              sentAt: row.sentAt?.toISOString() ?? null,
            };
          }),
      };
    },

    kick,
    deliver,

    /** Sent and failed events past their month go. */
    async prune() {
      await db
        .delete(events)
        .where(
          and(
            or(eq(events.status, "sent"), eq(events.status, "failed")),
            lt(
              events.createdAt,
              new Date(now().getTime() - keepDays * 24 * 60 * 60 * 1000),
            ),
          ),
        );
    },

    /**
     * Purchase, from Stripe's webhook alone: once the store's order writer
     * has marked the order paid, for a buyer whose checkout was tracked.
     * Runs after it, inside the webhook's transaction; one per order.
     */
    hooks: {
      storeSession: [
        async (event: StoreSessionEvent, tx: BillingTransaction, context) => {
          if (!eventsOn) return;
          if (
            event.kind !== "completed" &&
            event.kind !== "async_payment_succeeded"
          )
            return;
          if (now().getTime() - event.at.getTime() > maxAgeMs) return;
          const session = event.session;
          const [order] = await tx
            .select()
            .from(storeOrders)
            .where(
              or(
                eq(storeOrders.id, session.metadata?.storeOrderId ?? ""),
                eq(storeOrders.stripeSessionId, session.id),
              ),
            )
            .limit(1);
          if (
            !order ||
            !orderPaid(order.status as OrderStatus) ||
            order.attribution?.tracked !== true
          )
            return;
          const data = await orderContents(tx, order);
          if (!data) return;
          const attribution = order.attribution;
          const paidAt = order.paidAt ?? event.at;
          const page = sitePage(attribution.pageUrl, config.appOrigin);
          const added = await enqueue(
            tx,
            {
              event_name: "Purchase",
              event_id: `purchase:${session.id}`,
              event_time: Math.floor(paidAt.getTime() / 1000),
              ...(page ? { event_source_url: page } : {}),
              user_data: userData({
                email: order.email,
                phone: order.phone ?? session.customer_details?.phone ?? null,
                country: order.country,
                visitorId: order.visitorId,
                ip: attribution.ip,
                userAgent: attribution.userAgent,
                fbp: attribution.fbp,
                fbc: attribution.fbc ?? fbcFrom(page, order.createdAt),
              }),
              custom_data: { ...data, order_id: String(order.number) },
            },
            order.id,
          );
          if (added) context.afterCommit(() => void kick());
        },
      ],
    } satisfies BillingHooks,
  };
}

/** The cookie banner's saved mode; off when it's never been saved. */
async function savedConsentMode(db: Database): Promise<ConsentMode> {
  const [row] = await db
    .select({ consent: schema.siteSettings.consent })
    .from(schema.siteSettings)
    .where(eq(schema.siteSettings.id, "site"));
  return siteConsentInputSchema.safeParse(row?.consent).data?.mode ?? "off";
}
