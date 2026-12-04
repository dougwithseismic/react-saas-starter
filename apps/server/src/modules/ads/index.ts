/*
 * Ad spend and return on ad spend (PRD 103, part B), made from the
 * server's environment: without an ad account and a token with ads_read
 * nothing is imported, and Analytics → Ads says how to connect one.
 */
import type { Database } from "@repo/db";
import type { Environment } from "../../config/env.js";
import type { Logger } from "../../lib/logger.js";
import { createMetaInsights, metaAdsConfig } from "./meta-insights.js";
import { createFrankfurter } from "./rates.js";
import { createAds } from "./service.js";

export function adsFromEnv(
  db: Database,
  env: Environment,
  logger?: Pick<Logger, "warn" | "info">,
) {
  const config = metaAdsConfig(env);
  const insights = createMetaInsights(config);
  return createAds(db, {
    config,
    insights,
    // Rates are only fetched by an import, so only once Meta is connected.
    rates: insights ? createFrankfurter() : null,
    logger,
  });
}
