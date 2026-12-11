/*
 * Product feeds and the ad platforms' events (PRD 103, parts A and C2), made
 * from the server's environment: Meta's, Pinterest's, TikTok's and Google's
 * ids and keys, unset by default, which leave the pixel, the server events
 * and the feeds' pushes off and the feeds serving.
 */
import type { Database } from "@repo/db";
import type { Environment } from "../../config/env.js";
import type { Logger } from "../../lib/logger.js";
import {
  createMetaEvents,
  eventPlatformSetup,
  type MetaEventsService,
} from "./events.js";
import { createGa4, ga4Config } from "./ga4.js";
import {
  createMerchant,
  merchantConfig,
  missingMerchantSettings,
} from "./google.js";
import { createMetaGraph, metaConfig } from "./meta.js";
import { createPinterest, pinterestConfig } from "./pinterest.js";
import { createFeeds } from "./service.js";
import { createSgtm, sgtmConfig } from "./sgtm.js";
import { createTiktok, tiktokConfig } from "./tiktok.js";

export function metaEventsFromEnv(
  db: Database,
  env: Environment,
  logger?: Pick<Logger, "warn">,
) {
  const config = metaConfig(env);
  const pinterest = pinterestConfig(env);
  const tiktok = tiktokConfig(env);
  const ga4 = ga4Config(env);
  const sgtm = sgtmConfig(env);
  return createMetaEvents(db, config, {
    graph: createMetaGraph(config),
    platforms: eventPlatformSetup(
      { config: pinterest, sender: createPinterest(pinterest) },
      { config: tiktok, sender: createTiktok(tiktok) },
      { config: ga4, sender: createGa4(ga4) },
      { config: sgtm, sender: createSgtm(sgtm) },
    ),
    logger,
  });
}

/**
 * The feeds, pushing to Meta's catalogue through the events' API and to
 * Google through the Merchant API.
 */
export function feedsFor(
  db: Database,
  env: Environment,
  meta: Pick<MetaEventsService, "graph" | "configured">,
  options: { siteName: () => Promise<string>; logger?: Pick<Logger, "warn"> },
) {
  const merchant = merchantConfig(env);
  return createFeeds(db, {
    siteName: options.siteName,
    origin: env.APP_ORIGIN,
    graph: meta.graph,
    catalog: meta.configured.catalog,
    merchant: createMerchant(merchant),
    merchantConfig: merchant,
    merchantMissing: missingMerchantSettings(merchant),
    logger: options.logger,
  });
}
