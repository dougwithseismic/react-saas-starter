/*
 * Product feeds for agents (PRD 103, parts A and C1): start a feed for Meta,
 * Google Merchant Center, Pinterest or TikTok, change which products go in
 * and how their titles read, read each feed's health, and see whether
 * Meta's events are flowing. The writes are off until an admin turns
 * them on in Admin → Agent tools, and each is audited as the admin's change
 * would be. Meta's keys are never readable here: only which are set. A new
 * feed never sends to Meta's catalogue, and a push held for an admin (a
 * refusal, or a large archive) is theirs to send: no tool switches pushing
 * on or confirms a hold.
 */
import {
  type Feed,
  type FeedDestination,
  feedDestinations,
  feedInputSchema,
  feedLimits,
  feedUpdateSchema,
} from "@repo/contracts";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import type { MetaEventsService } from "../feeds/events.js";
import type { Feeds } from "../feeds/service.js";
import { type AgentTool, AgentToolFailure, defineTool } from "./registry.js";

const readOnly = { readOnlyHint: true, destructiveHint: false } as const;
const writes = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
} as const;

const createInputSchema = feedInputSchema
  .omit({ push: true })
  .partial({
    rules: true,
    titleTemplate: true,
    descriptionTemplate: true,
    labels: true,
  })
  .strict();

const updateInputSchema = feedUpdateSchema
  .omit({ push: true })
  .extend({ feedId: z.string().min(1).max(100).describe("The feed's id") })
  .strict();

const healthInputSchema = z
  .object({
    feed: z
      .string()
      .min(1)
      .max(100)
      .optional()
      .describe("A feed's id. Leave out to list every feed."),
  })
  .strict();

/** Each destination's feeds and their rows in, held back and left out. */
function byDestination(list: Feed[]) {
  return Object.fromEntries(
    feedDestinations.flatMap((destination: FeedDestination) => {
      const mine = list.filter((feed) => feed.destination === destination);
      if (!mine.length) return [];
      const total = (key: "rows" | "held" | "excluded") =>
        mine.reduce((sum, feed) => sum + feed[key], 0);
      return [
        [
          destination,
          {
            feeds: mine.length,
            rows: total("rows"),
            held: total("held"),
            excluded: total("excluded"),
          },
        ],
      ];
    }),
  );
}

/** Turns the service's refusals into the tool's. */
async function asTool<T>(run: () => Promise<T>) {
  try {
    return await run();
  } catch (error) {
    if (error instanceof HTTPException)
      throw new AgentToolFailure(
        error.status === 404 ? "NOT_FOUND" : "INVALID_INPUT",
        error.message,
        error.status === 404 ? 404 : 400,
      );
    throw error;
  }
}

export function feedTools({
  feeds,
  meta,
}: {
  feeds?: Feeds;
  meta?: MetaEventsService;
}): AgentTool[] {
  const service = () => {
    if (!feeds)
      throw new AgentToolFailure(
        "TOOL_ERROR",
        "Feeds aren't available here",
        503,
      );
    return feeds;
  };
  const admin = (id: string) => `/admin/store/feeds/${encodeURIComponent(id)}`;
  return [
    defineTool({
      name: "create_feed",
      title: "Create a product feed",
      description:
        "Starts a product feed for one destination: `meta` (the default; Commerce Manager's scheduled fetch), `google` (a Merchant Center product source, XML or TSV), `pinterest` (a catalogue data source, CSV) or `tiktok` (a catalogue's data feed schedule, CSV). One row per variant in that platform's fields, at a private address to paste into it; rows it would refuse are held back with its reason. Rules choose which products go in (categories, tags, in stock only, a price range, opted-in digital products, which never go to Google); templates shape titles and descriptions ({product}, {colour}, {size}, {brand}, {category}, {description} and any option's name); up to five custom labels (text, top category, tag by prefix, price band, bestseller from real sales). Returns its id, destination, addresses and its first build's counts. Sending changes straight to Meta's catalogue is an admin's switch.",
      audience: "admin",
      input: createInputSchema,
      annotations: writes,
      async handler(input, { session, auditAlso }) {
        return asTool(async () => {
          const feed = await service().create(session.user.id, input);
          auditAlso({
            action: "store.feed_created",
            targetType: "feed",
            targetId: feed.id,
            targetLabel: feed.name,
            details: { name: feed.name, destination: feed.destination },
          });
          return {
            id: feed.id,
            name: feed.name,
            destination: feed.destination,
            urls: feed.urls,
            rows: feed.rows,
            held: feed.held,
            excluded: feed.excluded,
            admin: admin(feed.id),
          };
        });
      },
    }),
    defineTool({
      name: "update_feed_rules",
      title: "Change a product feed",
      description:
        "Changes a feed's name, destination (`meta`, `google`, `pinterest` or `tiktok`: the address stays, so paste it into the new platform; a feed sending changes to Meta's catalogue keeps its destination until an admin switches sending off), rules, title or description template, or custom labels (give only what changes; labels are all five, in order). It's built again at once: returns the new counts of rows in, products held back and products left out. Read feed_health for why.",
      audience: "admin",
      input: updateInputSchema,
      annotations: writes,
      async handler(input, { session, auditAlso }) {
        return asTool(async () => {
          const { feedId, ...changes } = input;
          const feed = await service().update(session.user.id, feedId, changes);
          auditAlso({
            action: "store.feed_updated",
            targetType: "feed",
            targetId: feed.id,
            targetLabel: feed.name,
            details: {
              changed: Object.keys(changes),
              destination: feed.destination,
            },
          });
          return {
            id: feed.id,
            name: feed.name,
            destination: feed.destination,
            rows: feed.rows,
            held: feed.held,
            excluded: feed.excluded,
            builtAt: feed.builtAt,
            admin: admin(feed.id),
          };
        });
      },
    }),
    defineTool({
      name: "feed_health",
      title: "Read a product feed's health",
      description:
        "Without a feed: every feed with its destination, last build, rows in, products held back and left out, last fetch by its platform and (Meta only) catalogue push status (and, when sending stopped, why: only an admin can send it again, on the feed's page), plus the totals per destination. With one: each product's place (in, held back with that destination's reasons, or left out by a rule, with a link to fix it), the first rows exactly as its platform reads them, and recent fetches.",
      audience: "admin",
      input: healthInputSchema,
      annotations: readOnly,
      async handler(input) {
        return asTool(async () => {
          if (!input.feed) {
            const list = await service().list();
            return {
              feeds: list.map((feed) => ({
                id: feed.id,
                name: feed.name,
                destination: feed.destination,
                builtAt: feed.builtAt,
                rows: feed.rows,
                held: feed.held,
                excluded: feed.excluded,
                lastFetchedAt: feed.lastFetchedAt,
                push: feed.push,
                pushStatus: feed.pushStatus,
                pushHold: feed.pushHold,
                admin: admin(feed.id),
              })),
              byDestination: byDestination(list),
            };
          }
          const detail = await service().get(input.feed);
          return {
            feed: {
              id: detail.feed.id,
              name: detail.feed.name,
              destination: detail.feed.destination,
              rules: detail.feed.rules,
              titleTemplate: detail.feed.titleTemplate,
              descriptionTemplate: detail.feed.descriptionTemplate,
              labels: detail.feed.labels,
              builtAt: detail.feed.builtAt,
              rows: detail.feed.rows,
              held: detail.feed.held,
              excluded: detail.feed.excluded,
              pushStatus: detail.feed.pushStatus,
              pushHold: detail.feed.pushHold,
              admin: admin(detail.feed.id),
            },
            products: detail.products.map((product) => ({
              ...product,
              fix: `/admin/store/products/${encodeURIComponent(product.productId)}`,
            })),
            preview: detail.preview.slice(0, 10),
            fetches: detail.fetches.slice(0, 10),
          };
        });
      },
    }),
    defineTool({
      name: "events_status",
      title: "Read the ad platforms' event status",
      description: `Whether Meta's pixel, Conversions API and catalogue are connected, and Pinterest's Conversions API and TikTok's Events API (which environment variables are still unset, never their values), each one's test code and whether it's paused, Limited Data Use, counts of events queued, sent and failed, and the last ${feedLimits.events} events across them (platform, name, event id, content ids, value, status, error).`,
      audience: "admin",
      input: z.object({}).strict(),
      annotations: readOnly,
      async handler() {
        if (!meta)
          throw new AgentToolFailure(
            "TOOL_ERROR",
            "Meta's events aren't available here",
            503,
          );
        return meta.list();
      },
    }),
  ];
}
