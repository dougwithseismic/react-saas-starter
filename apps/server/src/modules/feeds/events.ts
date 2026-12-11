/*
 * The ad platforms' events (PRD 103, parts A and C2): Meta's pixel, and
 * server events to Meta's Conversions API, Pinterest's Conversions API and
 * TikTok's Events API. The browser says what it saw (a product, an add to
 * the cart, checkout opening); the server works out the ids, prices and
 * contents from its own records, queues each connected platform's copy and
 * answers with the pixel's, all under one event id so Meta counts it once.
 * Purchase comes only from Stripe's webhook, once per order. Nothing is
 * sent for a visitor who hasn't said yes to the opt-in cookie banner, a
 * bot, or the site's own staff, and nothing to a platform until its keys
 * are set. Events are queued and sent in the background (queue.ts): a
 * platform being down never slows a page or a checkout, and a token one
 * refuses pauses that platform alone, keeping every event.
 */
import { randomUUID } from "node:crypto";
import {
  type AdPlatform,
  adPlatformLabels,
  adPlatforms,
  type ConsentMode,
  type EventPlatform,
  type EventPlatformSettingsInput,
  type EventPlatformStatus,
  eventPlatforms,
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
  minorToMajor,
  type OrderStatus,
  orderPaid,
  siteConsentInputSchema,
  toConversionEvent,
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
  or,
  schema,
  sql,
} from "@repo/db";
import type { Logger } from "../../lib/logger.js";
import type { StoredEvent } from "../analytics/store.js";
import type {
  BillingHooks,
  BillingTransaction,
  StoreSessionEvent,
} from "../billing/hooks.js";
import { majorUnits } from "./build.js";
import { type Ga4Config, ga4Event, missingGa4Settings } from "./ga4.js";
import {
  type MetaConfig,
  type MetaGraph,
  type MetaServerEvent,
  missingMetaSettings,
} from "./meta.js";
import {
  countryCode,
  hashEmail,
  hashPhone,
  type Person,
  type ServerEvent,
  sha256,
} from "./person.js";
import {
  missingPinterestSettings,
  type PinterestConfig,
  pinterestEvent,
} from "./pinterest.js";
import { createEventQueue, type EventSender } from "./queue.js";
import { missingSgtmSettings, type SgtmConfig, sgtmEvent } from "./sgtm.js";
import {
  missingTiktokSettings,
  type TiktokConfig,
  tiktokEvent,
} from "./tiktok.js";

export { hashEmail, hashPhone, sha256 };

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
  /** Pinterest's, TikTok's, and Google's click/client ids, kept from the landing page. */
  epik?: string | null;
  ttclid?: string | null;
  gclid?: string | null;
  gaClientId?: string | null;
  visitorId: string | null;
  email: string | null;
};

// Meta refuses a whole request holding an event older than this.
const maxAgeMs = 7 * 24 * 60 * 60 * 1000;
const keepDays = 30;
const shown = 50;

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
export function userData(input: Person) {
  const data: Record<string, unknown> = {};
  if (input.email) data.em = [hashEmail(input.email)];
  const phone = input.phone ? hashPhone(input.phone) : null;
  if (phone) data.ph = [phone];
  const country = countryCode(input.country);
  if (country) data.country = [sha256(country)];
  if (input.visitorId) data.external_id = [sha256(input.visitorId)];
  if (input.ip) data.client_ip_address = input.ip;
  if (input.userAgent) data.client_user_agent = input.userAgent.slice(0, 500);
  if (input.fbp) data.fbp = input.fbp.slice(0, 200);
  if (input.fbc) data.fbc = input.fbc.slice(0, 600);
  return data;
}

/** The event as Meta's Conversions API takes it. */
export function metaEvent(
  event: ServerEvent,
  { limitedDataUse }: { limitedDataUse: boolean },
): MetaServerEvent {
  return {
    event_name: event.name,
    event_id: event.eventId,
    event_time: event.time,
    action_source: "website",
    ...(event.page ? { event_source_url: event.page } : {}),
    user_data: userData({
      ...event.person,
      fbc: event.person.fbc ?? fbcFrom(event.page, new Date(event.time * 1000)),
    }),
    custom_data: event.data as Record<string, unknown>,
    ...(limitedDataUse
      ? {
          data_processing_options: ["LDU"],
          data_processing_options_country: 0,
          data_processing_options_state: 0,
        }
      : { data_processing_options: [] }),
  };
}

/**
 * An order's lines as Meta's custom data, by the feed's ids. A bundle is
 * its own line at its price, as the feed carries bundles (PRD 93, part
 * D2); what it held is in it, so isn't named again.
 */
export function orderContentsOf(
  items: Pick<
    typeof storeOrderItems.$inferSelect,
    "kind" | "sku" | "variantId" | "quantity" | "unitPrice" | "bundleLineId"
  >[],
  order: { total: number; currency: string },
): MetaCustomData | null {
  const contents = items
    .filter((item) => item.variantId && !item.bundleLineId)
    .map((item) => ({
      id: feedItemId({ sku: item.sku, id: item.variantId ?? "" }),
      quantity: item.quantity,
      item_price: majorUnits(item.unitPrice, order.currency),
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

/** Pinterest's and TikTok's senders and keys; each off while its keys are unset. */
export type EventPlatformSetup = Record<
  EventPlatform,
  {
    sender: EventSender | null;
    /** The token, by its hash only: what a pause belongs to. */
    token: string | null;
    missing: string[];
  }
>;

/** The platforms beyond Meta, from their configs and senders. */
export function eventPlatformSetup(
  pinterest: { config: PinterestConfig; sender: EventSender | null },
  tiktok: { config: TiktokConfig; sender: EventSender | null },
  ga4: { config: Ga4Config; sender: EventSender | null } = {
    config: { measurementId: null, apiSecret: null },
    sender: null,
  },
  sgtm: { config: SgtmConfig; sender: EventSender | null } = {
    config: { endpoint: null, previewHeader: null },
    sender: null,
  },
): EventPlatformSetup {
  return {
    pinterest: {
      sender: pinterest.sender,
      token: pinterest.config.token,
      missing: missingPinterestSettings(pinterest.config),
    },
    tiktok: {
      sender: tiktok.sender,
      token: tiktok.config.token,
      missing: missingTiktokSettings(tiktok.config),
    },
    ga4: {
      sender: ga4.sender,
      token: ga4.config.apiSecret,
      missing: missingGa4Settings(ga4.config),
    },
    sgtm: {
      sender: sgtm.sender,
      token: sgtm.config.endpoint,
      missing: missingSgtmSettings(sgtm.config),
    },
  };
}

const offPlatforms: EventPlatformSetup = {
  pinterest: { sender: null, token: null, missing: [] },
  tiktok: { sender: null, token: null, missing: [] },
  ga4: { sender: null, token: null, missing: [] },
  sgtm: { sender: null, token: null, missing: [] },
};

// Each platform's copy of an event.
const payloadFor: Record<
  AdPlatform,
  (
    event: ServerEvent,
    options: { limitedDataUse: boolean; origin?: string },
  ) => Record<string, unknown>
> = {
  meta: metaEvent,
  pinterest: pinterestEvent,
  tiktok: tiktokEvent,
  ga4: ga4Event,
  sgtm: sgtmEvent,
};

type Deps = {
  graph?: MetaGraph | null;
  /** Pinterest and TikTok (PRD 103, part C2); off unless given. */
  platforms?: EventPlatformSetup;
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
    platforms = offPlatforms,
    logger,
    now = () => new Date(),
    consentMode = () => savedConsentMode(db),
  }: Deps = {},
) {
  const pixelOn = Boolean(config.datasetId);
  const eventsOn = Boolean(config.datasetId && config.accessToken && graph);
  const catalogOn = Boolean(config.catalogId && config.accessToken && graph);

  // One queue per platform, sharing the table under the platform's name.
  const metaSender: EventSender | null =
    eventsOn && graph
      ? {
          batchSize: 500,
          maxAgeMs,
          async send(payloads, testCode) {
            await graph.sendEvents({
              events: payloads as MetaServerEvent[],
              ...(testCode ? { testEventCode: testCode } : {}),
            });
            return undefined;
          },
        }
      : null;
  const queues = {
    meta: createEventQueue(db, {
      platform: "meta",
      label: "Meta",
      sender: metaSender,
      token: config.accessToken,
      logger,
      now,
    }),
    ...(Object.fromEntries(
      eventPlatforms.map((platform) => [
        platform,
        createEventQueue(db, {
          platform,
          label: adPlatformLabels[platform],
          sender: platforms[platform].sender,
          token: platforms[platform].token,
          logger,
          now,
        }),
      ]),
    ) as Record<EventPlatform, ReturnType<typeof createEventQueue>>),
  };
  const sending = adPlatforms.filter((platform) => queues[platform].on);

  async function savedRows(within: Database | BillingTransaction = db) {
    const rows = await within
      .select()
      .from(settingsTable)
      .where(inArray(settingsTable.id, [...adPlatforms]));
    return new Map(rows.map((row) => [row.id, row]));
  }

  async function settings() {
    const [row] = await db
      .select()
      .from(settingsTable)
      .where(eq(settingsTable.id, "meta"));
    return {
      testEventCode: row?.testEventCode ?? "",
      limitedDataUse: row?.limitedDataUse ?? true,
    };
  }

  async function status(): Promise<MetaStatus> {
    const [saved, mode, pause] = await Promise.all([
      settings(),
      consentMode(),
      queues.meta.paused(),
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

  /**
   * Each connected platform's copy of an event, queued once per platform,
   * name and id. Read and written where the event is: inside a webhook's
   * transaction for Purchase. Returns the platforms it was new to.
   */
  async function enqueue(
    within: Database | BillingTransaction,
    event: ServerEvent,
    orderId: string | null = null,
  ) {
    if (!sending.length) return [];
    const saved = await savedRows(within);
    // Meta's Limited Data Use stands for the store, on every platform.
    const limited = saved.get("meta")?.limitedDataUse ?? true;
    const rows = await within
      .insert(events)
      .values(
        sending.map((platform) => ({
          id: randomUUID(),
          platform,
          eventName: event.name,
          eventId: event.eventId,
          payload: payloadFor[platform](event, {
            limitedDataUse: limited,
            origin: config.appOrigin,
          }),
          testCode: saved.get(platform)?.testEventCode || null,
          orderId,
        })),
      )
      .onConflictDoNothing()
      .returning({ platform: events.platform });
    return rows.map((row) => row.platform as AdPlatform);
  }

  /** Sends what's due on every connected platform. */
  async function kick(only: readonly AdPlatform[] = sending) {
    await Promise.all(only.map((platform) => queues[platform].kick()));
  }

  function serverCopy(
    name: MetaEventName,
    eventId: string,
    data: MetaCustomData,
    visitor: MetaVisitor,
    pageUrl: string,
  ): ServerEvent {
    // Only a page on the site itself: anything else is left out.
    return {
      name,
      eventId,
      time: Math.floor(now().getTime() / 1000),
      page: sitePage(pageUrl, config.appOrigin),
      data,
      person: {
        email: visitor.email,
        visitorId: visitor.visitorId,
        ip: visitor.ip,
        userAgent: visitor.userAgent,
        fbp: visitor.fbp,
        fbc: visitor.fbc,
        epik: visitor.epik ?? null,
        ttclid: visitor.ttclid ?? null,
        gclid: visitor.gclid ?? null,
        gaClientId: visitor.gaClientId ?? null,
      },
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
    if (input.name === "PageView") {
      return { eventId: input.eventId, data: { content_ids: [] } };
    }
    if (input.name === "Lead") {
      return {
        eventId: input.eventId,
        data: {
          content_ids: [],
          ...(input.contentName ? { content_name: input.contentName } : {}),
          ...(input.contentCategory
            ? { content_category: input.contentCategory }
            : {}),
          ...(input.value !== undefined ? { value: input.value } : {}),
          ...(input.currency ? { currency: input.currency.toUpperCase() } : {}),
        },
      };
    }
    if (input.name === "CompleteRegistration") {
      return {
        eventId: input.eventId,
        data: {
          content_ids: [],
          ...(input.contentName ? { content_name: input.contentName } : {}),
          ...(input.status ? { status: input.status } : {}),
        },
      };
    }
    if (input.name === "Schedule") {
      return {
        eventId: input.eventId,
        data: {
          content_ids: [],
          ...(input.contentName ? { content_name: input.contentName } : {}),
        },
      };
    }
    if (input.name === "Search") {
      return {
        eventId: input.eventId,
        data: {
          content_ids: [],
          search_string: input.searchString,
        },
      };
    }
    if (input.name === "ViewContent" && !input.productId && !input.variantId) {
      return {
        eventId: input.eventId,
        data: {
          content_ids: [],
          ...(input.contentName ? { content_name: input.contentName } : {}),
          ...(input.contentCategory
            ? { content_category: input.contentCategory }
            : {}),
          ...(input.value !== undefined ? { value: input.value } : {}),
          ...(input.currency ? { currency: input.currency.toUpperCase() } : {}),
        },
      };
    }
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

  /** Pinterest's or TikTok's status, with its counts. */
  async function platformStatus(
    platform: EventPlatform,
    saved: Map<string, typeof settingsTable.$inferSelect>,
    counts: { platform: string; status: string; count: number }[],
  ): Promise<EventPlatformStatus> {
    const pause = await queues[platform].paused();
    return {
      platform,
      connected: queues[platform].on,
      missing: platforms[platform].missing,
      testEventCode: saved.get(platform)?.testEventCode ?? "",
      paused: pause
        ? { until: pause.until.toISOString(), reason: pause.reason }
        : null,
      counts: countsOf(counts, platform),
    };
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

    /** Pinterest's or TikTok's test code (for Pinterest, "test" or nothing). */
    async savePlatform(
      actorId: string,
      platform: EventPlatform,
      input: EventPlatformSettingsInput,
    ) {
      const values = { testEventCode: input.testEventCode };
      await db
        .insert(settingsTable)
        .values({ id: platform, ...values, updatedBy: actorId })
        .onConflictDoUpdate({
          target: settingsTable.id,
          set: { ...values, updatedBy: actorId, updatedAt: now() },
        });
      return platformStatus(
        platform,
        await savedRows(),
        await countRows(platform),
      );
    },

    /**
     * The browser's pixel: on once the dataset id is set and the cookie
     * banner asks for consent (opt-in). The browser still waits for the
     * visitor's yes. Without Meta's pixel, the browser still reports what
     * it sees while Pinterest's or TikTok's server events are on.
     */
    async pixel(): Promise<MetaPixel> {
      const [saved, mode] = await Promise.all([settings(), consentMode()]);
      const optIn = mode === "opt-in";
      return {
        pixelId: pixelOn && optIn ? config.datasetId : null,
        limitedDataUse: saved.limitedDataUse,
        serverEvents:
          optIn && eventPlatforms.some((platform) => queues[platform].on),
      };
    },

    /** Sends again now, after Meta refused the token (an admin's call). */
    async resume() {
      await queues.meta.resume();
      return status();
    },

    /** Sends again now, after Pinterest or TikTok refused the token. */
    async resumePlatform(platform: EventPlatform) {
      await queues[platform].resume();
      return platformStatus(
        platform,
        await savedRows(),
        await countRows(platform),
      );
    },

    /**
     * The pixel's payload for what the browser saw (null: send nothing),
     * with each connected platform's server copy queued under the same
     * event id.
     */
    async track(
      input: MetaTrack,
      visitor: MetaVisitor,
    ): Promise<MetaPixelEvent> {
      if (!visitor.tracked || visitor.ignored) return null;
      if (!pixelOn && !eventPlatforms.some((each) => queues[each].on))
        return null;
      const found = await contentsOf(input);
      if (!found) return null;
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
      if (added.length) void kick(added);
      return pixelOn
        ? { name: input.name, eventId: found.eventId, data: found.data }
        : null;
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

    /**
     * Admin → Store → Feeds → Events: what's connected on each platform
     * and the last 50 events, every platform's.
     */
    async list(): Promise<MetaEvents> {
      const [rows, counts, saved, meta] = await Promise.all([
        db.select().from(events).orderBy(desc(events.createdAt)).limit(shown),
        countRows(),
        savedRows(),
        status(),
      ]);
      return {
        status: meta,
        counts: countsOf(counts, "meta"),
        platforms: await Promise.all(
          eventPlatforms.map((platform) =>
            platformStatus(platform, saved, counts),
          ),
        ),
        events: rows
          .filter(
            (row) =>
              (metaEventNames as readonly string[]).includes(row.eventName) &&
              (adPlatforms as readonly string[]).includes(row.platform),
          )
          .map((row) => {
            const payload = row.payload as {
              custom_data?: unknown;
              properties?: unknown;
              events?: Array<{ params?: unknown }>;
              value?: unknown;
              currency?: unknown;
              items?: unknown;
            };
            // Meta/Pinterest custom_data, TikTok properties, GA4 events[0].params, or sGTM root.
            const data = (payload.custom_data ??
              payload.properties ??
              payload.events?.[0]?.params ??
              payload) as {
              content_ids?: unknown;
              contents?: unknown;
              items?: unknown;
              value?: unknown;
              currency?: unknown;
            };
            const ids = Array.isArray(data.content_ids)
              ? data.content_ids.map(String)
              : Array.isArray(data.contents)
                ? data.contents.flatMap((item: unknown) => {
                    const id = (item as { content_id?: unknown } | null)
                      ?.content_id;
                    return typeof id === "string" ? [id] : [];
                  })
                : Array.isArray(data.items)
                  ? data.items.flatMap((item: unknown) => {
                      const id = (item as { item_id?: unknown } | null)
                        ?.item_id;
                      return typeof id === "string" ? [id] : [];
                    })
                  : [];
            const value = Number(data.value);
            return {
              id: row.id,
              platform: row.platform as AdPlatform,
              eventName: row.eventName as MetaEventName,
              eventId: row.eventId,
              status: row.status as MetaEventStatus,
              attempts: row.attempts,
              lastError: row.lastError,
              test: Boolean(row.testCode),
              contentIds: ids,
              value:
                data.value !== undefined && Number.isFinite(value)
                  ? value
                  : null,
              currency:
                typeof data.currency === "string" ? data.currency : null,
              createdAt: row.createdAt.toISOString(),
              sentAt: row.sentAt?.toISOString() ?? null,
            };
          }),
      };
    },

    /**
     * Server-authoritative revenue & soft conversions (PRD 162, part B):
     * listens to `eventStore.onRecorded` and queues SaaS subscriptions
     * (`Subscribe`/`StartTrial`), leads (`Lead`), sign-ups/enrolments
     * (`CompleteRegistration`), bookings (`Schedule`), and non-store purchases
     * (`Purchase`) across all configured server platforms when opt-in consent
     * is active. Store order events are skipped here because `hooks.storeSession`
     * and browser store endpoints already send them with full SKU payloads.
     */
    async recordServerEvent(stored: StoredEvent) {
      if (stored.source !== "server" || !sending.length) return;
      if (
        stored.name === "store.purchased" ||
        stored.name === "store.added_to_cart" ||
        stored.name === "store.checkout_started"
      )
        return;
      const canonical = toConversionEvent(stored.name, stored.properties);
      if (!canonical) return;
      if ((await consentMode()) !== "opt-in") return;

      let email: string | null = null;
      if (stored.userId) {
        const [account] = await db
          .select({ email: schema.user.email })
          .from(schema.user)
          .where(eq(schema.user.id, stored.userId))
          .limit(1);
        email = account?.email ?? null;
      }

      const props = stored.properties;
      const curr =
        typeof props.currency === "string"
          ? props.currency.toUpperCase()
          : undefined;
      const value =
        typeof props.amount === "number"
          ? minorToMajor(props.amount, curr)
          : undefined;
      const contentName =
        typeof props.plan === "string"
          ? props.plan
          : typeof props.type === "string"
            ? props.type
            : typeof props.event === "string"
              ? props.event
              : typeof props.course === "string"
                ? props.course
                : typeof props.package === "string"
                  ? props.package
                  : typeof props.form === "string"
                    ? props.form
                    : stored.name;
      const orderId =
        typeof props.order === "string"
          ? props.order
          : typeof props.subscription === "string"
            ? props.subscription
            : undefined;
      const contentIds = contentName ? [contentName] : [];
      const eventId = `srv_${sha256(
        `${stored.name}:${stored.userId ?? stored.visitorId ?? ""}:${orderId ?? contentName}:${Math.floor(stored.occurredAt.getTime() / 1000)}`,
      ).slice(0, 24)}`;

      const added = await enqueue(db, {
        name: canonical,
        eventId,
        time: Math.floor(stored.occurredAt.getTime() / 1000),
        page:
          stored.path && config.appOrigin
            ? sitePage(`${config.appOrigin}${stored.path}`, config.appOrigin)
            : (config.appOrigin ?? null),
        data: {
          content_ids: contentIds,
          content_name: contentName,
          ...(curr ? { currency: curr } : {}),
          ...(value !== undefined ? { value } : {}),
          ...(orderId ? { order_id: orderId } : {}),
          ...(typeof props.quantity === "number"
            ? { num_items: props.quantity }
            : {}),
        },
        person: {
          email,
          visitorId: stored.visitorId ?? stored.userId,
        },
      });
      if (added.length) void kick(added);
    },

    kick,
    /** One run of every connected platform's queue, awaited. */
    async deliver() {
      await Promise.all(sending.map((platform) => queues[platform].deliver()));
    },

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
     * Runs after it, inside the webhook's transaction; one per order and
     * platform.
     */
    hooks: {
      storeSession: [
        async (event: StoreSessionEvent, tx: BillingTransaction, context) => {
          if (!sending.length) return;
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
              name: "Purchase",
              eventId: `purchase:${session.id}`,
              time: Math.floor(paidAt.getTime() / 1000),
              page,
              data: { ...data, order_id: String(order.number) },
              person: {
                email: order.email,
                phone: order.phone ?? session.customer_details?.phone ?? null,
                country: order.country,
                visitorId: order.visitorId,
                ip: attribution.ip,
                userAgent: attribution.userAgent,
                fbp: attribution.fbp,
                fbc: attribution.fbc ?? fbcFrom(page, order.createdAt),
                epik: attribution.epik ?? null,
                ttclid: attribution.ttclid ?? null,
              },
            },
            order.id,
          );
          if (added.length) context.afterCommit(() => void kick(added));
        },
      ],
    } satisfies BillingHooks,
  };

  /** Events by platform and status: one platform's, or all of them. */
  function countRows(platform?: AdPlatform) {
    return db
      .select({
        platform: events.platform,
        status: events.status,
        count: sql<number>`count(*)::int`,
      })
      .from(events)
      .where(platform ? eq(events.platform, platform) : undefined)
      .groupBy(events.platform, events.status);
  }
}

function countsOf(
  counts: { platform: string; status: string; count: number }[],
  platform: AdPlatform,
) {
  const count = (name: MetaEventStatus) =>
    counts.find((each) => each.platform === platform && each.status === name)
      ?.count ?? 0;
  return {
    queued: count("queued"),
    sent: count("sent"),
    failed: count("failed"),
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
