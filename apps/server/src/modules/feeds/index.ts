/*
 * Product feeds and Meta's events (PRD 103, part A), made from the server's
 * environment: Meta's ids and token, unset by default, which leave the
 * pixel, the Conversions API and catalogue pushes off and the feeds serving.
 */
import type { Database } from "@repo/db";
import type { Environment } from "../../config/env.js";
import type { Logger } from "../../lib/logger.js";
import { createMetaEvents, type MetaEventsService } from "./events.js";
import { createMetaGraph, metaConfig } from "./meta.js";
import { createFeeds } from "./service.js";

export function metaEventsFromEnv(
  db: Database,
  env: Environment,
  logger?: Pick<Logger, "warn">,
) {
  const config = metaConfig(env);
  return createMetaEvents(db, config, {
    graph: createMetaGraph(config),
    logger,
  });
}

/** The feeds, pushing to Meta's catalogue through the events' API. */
export function feedsFor(
  db: Database,
  env: Environment,
  meta: Pick<MetaEventsService, "graph" | "configured">,
  options: { siteName: () => Promise<string>; logger?: Pick<Logger, "warn"> },
) {
  return createFeeds(db, {
    siteName: options.siteName,
    origin: env.APP_ORIGIN,
    graph: meta.graph,
    catalog: meta.configured.catalog,
    logger: options.logger,
  });
}
