import {
  type AnalyticsIngest,
  analyticsEventDefinition,
  analyticsLimits,
  type EventProperties,
  eventProperties,
} from "@repo/contracts";
import { type Database, lt, schema } from "@repo/db";
import type { Logger } from "../../lib/logger.js";
import type { AnalyticsSink } from "./analytics.js";

// First-party event storage (PRD 31). Everything the product captures lands
// in analytics_events; listeners (experiment goals) see each stored event.

export type StoredEvent = {
  name: string;
  source: "client" | "server";
  visitorId: string | null;
  userId: string | null;
  sessionId: string | null;
  path: string | null;
  referrer: string | null;
  properties: EventProperties;
  occurredAt: Date;
};
export type EventListener = (event: StoredEvent) => Promise<unknown> | unknown;
export type EventStore = ReturnType<typeof createEventStore>;

const cut = (value: string) => value.slice(0, analyticsLimits.text);

/** A path with ids replaced and no query or hash; null if it isn't a path. */
export function cleanPath(path: string | undefined | null) {
  if (!path) return null;
  const bare = path.split(/[?#]/)[0] ?? "";
  if (!bare.startsWith("/")) return null;
  return cut(
    bare
      .replace(/\/invitations\/[^/]+/, "/invitations/:id")
      .replace(/\/organisations\/[^/]+/, "/organisations/:id"),
  );
}

/** The referring site's host, or null when it is this site or not a URL. */
export function referrerHost(referrer: string | undefined, ownHost: string) {
  if (!referrer) return null;
  try {
    const host = new URL(referrer).hostname.replace(/^www\./, "");
    return host && host !== ownHost ? cut(host) : null;
  } catch {
    return null;
  }
}

/** A link address without query, hash or ids: a path on this site, else origin and path. */
export function cleanHref(href: unknown, origin: string) {
  if (typeof href !== "string" || !href) return null;
  try {
    const url = new URL(href, origin);
    if (url.origin === origin) return cleanPath(url.pathname);
    if (!/^https?:$/.test(url.protocol)) return cut(url.protocol);
    return cut(`${url.origin}${url.pathname}`);
  } catch {
    return null;
  }
}

/**
 * Turns what a browser sent into rows: registered client events only, with
 * properties, paths and addresses cleaned. Unknown events are dropped.
 */
export function clientEvents(
  input: AnalyticsIngest,
  visitor: { visitorId: string; userId: string | null },
  appOrigin: string,
  now = new Date(),
): StoredEvent[] {
  const ownHost = new URL(appOrigin).hostname.replace(/^www\./, "");
  const rows: StoredEvent[] = [];
  const maxAge = 10 * 60 * 1000;
  let previous = 0;
  for (const event of input.events) {
    if (analyticsEventDefinition(event.name)?.source !== "client") continue;
    const properties = eventProperties(event.name, event.properties);
    if ("href" in properties) {
      const href = cleanHref(properties.href, appOrigin);
      if (href === null) continue;
      properties.href = href;
      properties.external = !href.startsWith("/");
    }
    // Queued events keep their order, a millisecond apart at least; none
    // claims to be more than ten minutes old.
    previous = Math.min(
      now.getTime(),
      Math.max(previous + 1, now.getTime() - Math.min(event.age ?? 0, maxAge)),
    );
    rows.push({
      name: event.name,
      source: "client",
      visitorId: visitor.visitorId,
      userId: visitor.userId,
      sessionId: event.sessionId ?? null,
      path: cleanPath(event.path),
      referrer: referrerHost(event.referrer, ownHost),
      properties,
      occurredAt: new Date(previous),
    });
  }
  return rows;
}

export function createEventStore(
  db: Database,
  options: { logger?: Pick<Logger, "warn"> } = {},
) {
  const listeners: EventListener[] = [];
  const pending = new Set<Promise<void>>();

  async function insert(events: StoredEvent[]) {
    await db
      .insert(schema.analyticsEvents)
      .values(events.map((event) => ({ id: crypto.randomUUID(), ...event })));
  }

  async function record(events: StoredEvent[]) {
    if (!events.length) return;
    try {
      await insert(events);
    } catch (error) {
      // A server event can name a user deleted a moment ago (account.deleted,
      // and the sessions it ends): keep the event without the user.
      if (
        (error as { cause?: { code?: string } }).cause?.code !== "23503" &&
        (error as { code?: string }).code !== "23503"
      )
        throw error;
      await insert(events.map((event) => ({ ...event, userId: null })));
    }
    for (const event of events)
      for (const listener of listeners) {
        try {
          await listener(event);
        } catch (error) {
          options.logger?.warn(
            {
              event: event.name,
              errorName: error instanceof Error ? error.name : "Error",
            },
            "An analytics listener failed",
          );
        }
      }
  }

  // Writes in the background: analytics never holds up or fails a request.
  // Pending writes are awaited on shutdown and in tests.
  function enqueue(events: StoredEvent[]) {
    const write = record(events).catch((error) =>
      options.logger?.warn(
        { errorName: error instanceof Error ? error.name : "Error" },
        "Storing analytics events failed",
      ),
    );
    pending.add(write);
    void write.finally(() => pending.delete(write));
    return write;
  }

  const sink: AnalyticsSink = {
    capture(event, userId, properties) {
      // Synthetic distinct IDs without a matching user row (organization:<id>,
      // booking:<id>, gift:<id>, event:<id>, etc.) store userId: null in Postgres.
      const user = userId.includes(":") ? null : userId;
      void enqueue([
        {
          name: event,
          source: "server",
          visitorId: null,
          userId: user,
          sessionId: null,
          path: null,
          referrer: null,
          properties: eventProperties(event, properties),
          occurredAt: new Date(),
        },
      ]);
    },
    identify() {},
    async shutdown() {
      await flush();
    },
  };

  async function flush() {
    await Promise.allSettled([...pending]);
  }

  return {
    record,
    enqueue,
    flush,
    sink,
    /** Called for each stored event, after it is written. */
    onRecorded(listener: EventListener) {
      listeners.push(listener);
    },
    /** Deletes events older than the retention window. */
    async prune(now = new Date()) {
      const cutoff = new Date(
        now.getTime() - analyticsLimits.retentionDays * 24 * 60 * 60 * 1000,
      );
      const removed = await db
        .delete(schema.analyticsEvents)
        .where(lt(schema.analyticsEvents.occurredAt, cutoff))
        .returning({ id: schema.analyticsEvents.id });
      return removed.length;
    },
  };
}
