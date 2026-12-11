import {
  type EventProperties,
  eventProperties,
  type ServerEventName,
} from "@repo/contracts";
import { PostHog } from "posthog-node";
import type { Environment } from "../../config/env.js";
import type { Logger } from "../../lib/logger.js";
import type { EventStore, StoredEvent } from "./store.js";
// Every server event is named in the registry (packages/contracts/src/analytics.ts).
export type AnalyticsEvent = ServerEventName;
export type AnalyticsProperties = {
  organizationId?: string;
  role?: string;
  plan?: string;
  affiliateId?: string;
  currency?: string;
  // In the currency's smallest unit.
  amount?: number;
  // A subscription that started from a paywall (PRD 94): the paywall's id,
  // the page it was on, and the visitor's device and source; and whether
  // it started as a trial, which brings no revenue yet.
  paywall?: string;
  path?: string;
  device?: string;
  source?: string;
  trial?: boolean;
  // The course whose page or lesson it started on, and the Stripe
  // subscription it started (PRD 135).
  course?: string;
  subscription?: string;
  // Extended module properties (PRD 162: bookings, events, community, gifts, newsletter).
  type?: string;
  package?: string;
  event?: string;
  kind?: string;
  order?: string;
  quantity?: number;
  referrer?: string;
  how?: string;
  space?: string;
};
export interface AnalyticsSink {
  capture(
    event: AnalyticsEvent,
    userId: string,
    properties?: AnalyticsProperties,
  ): void;
  identify(userId: string): void;
  shutdown(): Promise<void>;
}
export const noopAnalytics: AnalyticsSink = {
  capture() {},
  identify() {},
  async shutdown() {},
};

export type PostHogClientLike = {
  capture(payload: {
    event: string;
    distinctId: string;
    properties?: Record<string, unknown>;
  }): void;
  identify(payload: { distinctId: string }): void;
  shutdown(timeout?: number): Promise<void>;
};

/**
 * Forwards any stored server event to PostHog (PRD 162): ensures events written
 * directly to `eventStore` (`store.*`, `form.submitted`, `course.*`, etc.) reach
 * PostHog with the same parity as `analytics.capture(...)`, without duplicating
 * browser events that the client PostHog plugin already captures.
 */
export function posthogServerListener(
  client: Pick<PostHogClientLike, "capture">,
) {
  return (event: StoredEvent) => {
    if (event.source !== "server") return;
    const distinctId =
      event.userId ??
      event.visitorId ??
      (typeof event.properties.organizationId === "string"
        ? `organization:${event.properties.organizationId}`
        : "server");
    client.capture({
      event: event.name,
      distinctId,
      properties: { ...event.properties, source: "server" },
    });
  };
}

// Server events go to our own table (when a store is given) and to PostHog
// (when a key is set). When a store is present, PostHog listens to `onRecorded`
// so every server event — whether sent via `analytics.capture` or `events.enqueue`
// — reaches PostHog exactly once.
export function createAnalytics(
  env: Environment,
  logger: Logger,
  store?: EventStore,
): AnalyticsSink {
  const sinks: AnalyticsSink[] = [];
  if (store) sinks.push(store.sink);
  if (env.POSTHOG_PROJECT_KEY) {
    const client = new PostHog(env.POSTHOG_PROJECT_KEY, {
      host: env.POSTHOG_HOST ?? "https://us.i.posthog.com",
      requestTimeout: 10_000,
      disableGeoip: true,
    });
    client.on("error", () =>
      logger.warn({ provider: "posthog" }, "Analytics delivery failed"),
    );
    if (store) {
      store.onRecorded(posthogServerListener(client));
      sinks.push({
        capture() {},
        identify: (distinctId) => client.identify({ distinctId }),
        shutdown: () => client.shutdown(5000),
      });
    } else {
      sinks.push({
        capture: (event, distinctId, properties) =>
          client.capture({ event, distinctId, properties }),
        identify: (distinctId) => client.identify({ distinctId }),
        shutdown: () => client.shutdown(5000),
      });
    }
  }
  if (!sinks.length) return noopAnalytics;
  return protectAnalytics(fanOut(sinks, logger), logger);
}

function fanOut(sinks: AnalyticsSink[], logger: Pick<Logger, "warn">) {
  const each = (callback: (sink: AnalyticsSink) => void) => {
    for (const sink of sinks) {
      try {
        callback(sink);
      } catch {
        logger.warn({ provider: "analytics" }, "Analytics delivery failed");
      }
    }
  };
  return {
    capture: (event, userId, properties) =>
      each((sink) => sink.capture(event, userId, properties)),
    identify: (userId) => each((sink) => sink.identify(userId)),
    shutdown: async () => {
      await Promise.allSettled(sinks.map((sink) => sink.shutdown()));
    },
  } satisfies AnalyticsSink;
}

export function protectAnalytics(
  sink: AnalyticsSink,
  logger: Pick<Logger, "warn">,
): AnalyticsSink {
  const report = () =>
    logger.warn({ provider: "analytics" }, "Analytics delivery failed");
  return {
    capture(event, userId, properties) {
      try {
        let safeProperties: AnalyticsProperties | undefined;
        if (properties !== undefined) {
          const filtered: EventProperties = eventProperties(event, properties);
          if ("amount" in filtered && !Number.isInteger(filtered.amount)) {
            delete filtered.amount;
          }
          safeProperties = filtered as AnalyticsProperties;
        }
        sink.capture(event, userId, safeProperties);
      } catch {
        report();
      }
    },
    identify(userId) {
      try {
        sink.identify(userId);
      } catch {
        report();
      }
    },
    async shutdown() {
      try {
        await sink.shutdown();
      } catch {
        report();
      }
    },
  };
}
