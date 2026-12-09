import type { ServerEventName } from "@repo/contracts";
import { PostHog } from "posthog-node";
import type { Environment } from "../../config/env.js";
import type { Logger } from "../../lib/logger.js";
import type { EventStore } from "./store.js";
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
// Server events go to our own table (when a store is given) and to PostHog
// (when a key is set). Either can be missing; neither can fail a request.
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
    sinks.push({
      capture: (event, distinctId, properties) =>
        client.capture({ event, distinctId, properties }),
      identify: (distinctId) => client.identify({ distinctId }),
      shutdown: () => client.shutdown(5000),
    });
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
        const safeProperties: AnalyticsProperties = {};
        if (typeof properties?.organizationId === "string")
          safeProperties.organizationId = properties.organizationId;
        if (typeof properties?.role === "string")
          safeProperties.role = properties.role;
        if (typeof properties?.plan === "string")
          safeProperties.plan = properties.plan;
        if (typeof properties?.affiliateId === "string")
          safeProperties.affiliateId = properties.affiliateId;
        if (typeof properties?.currency === "string")
          safeProperties.currency = properties.currency;
        if (Number.isInteger(properties?.amount))
          safeProperties.amount = properties?.amount;
        // A paywall's attribution (PRD 94), on its own events only, with
        // the course it started on and its subscription (PRD 135).
        if (event.startsWith("paywall_")) {
          for (const key of [
            "paywall",
            "path",
            "device",
            "source",
            "course",
            "subscription",
          ] as const)
            if (typeof properties?.[key] === "string")
              safeProperties[key] = properties[key];
          if (typeof properties?.trial === "boolean")
            safeProperties.trial = properties.trial;
        }
        sink.capture(
          event,
          userId,
          properties === undefined ? undefined : safeProperties,
        );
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
