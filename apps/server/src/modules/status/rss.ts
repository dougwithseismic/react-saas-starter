import {
  absoluteUrl,
  type IncidentStatus,
  incidentAnchor,
  incidentStatusLabels,
  statusFeedPath,
  statusPagePath,
  escapeHtml as xml,
} from "@repo/contracts";
import { Hono } from "hono";
import type { AppEnv } from "../../lib/context.js";
import type { StatusService } from "./service.js";

type FeedItem = Awaited<ReturnType<StatusService["feed"]>>[number];

/** RSS 2.0 for the status page (PRD 72): one item per incident update. */
export function statusFeed(
  items: FeedItem[],
  { origin, siteName }: { origin: string; siteName: string },
) {
  const page = absoluteUrl(origin, statusPagePath);
  const entries = items.map((item) =>
    [
      "    <item>",
      `      <title>${xml(`${incidentStatusLabels[item.status as IncidentStatus] ?? item.status}: ${item.title}`)}</title>`,
      `      <link>${xml(`${page}#${incidentAnchor(item.incidentId)}`)}</link>`,
      `      <guid isPermaLink="false">${xml(`${page}#update-${item.id}`)}</guid>`,
      `      <pubDate>${item.createdAt.toUTCString()}</pubDate>`,
      `      <category>${xml(item.status)}</category>`,
      `      <description>${xml(item.message)}</description>`,
      "    </item>",
    ].join("\n"),
  );
  const latest = items[0]?.createdAt;
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    "  <channel>",
    `    <title>${xml(`${siteName} status`)}</title>`,
    `    <link>${xml(page)}</link>`,
    `    <atom:link href="${xml(absoluteUrl(origin, statusFeedPath))}" rel="self" type="application/rss+xml"/>`,
    `    <description>${xml(`Incidents and their updates for ${siteName}, newest first.`)}</description>`,
    "    <language>en</language>",
    ...(latest
      ? [`    <lastBuildDate>${latest.toUTCString()}</lastBuildDate>`]
      : []),
    ...entries,
    "  </channel>",
    "</rss>",
    "",
  ].join("\n");
}

/** GET /status/rss.xml, outside /api so feed readers find it at the site's address. */
export function statusFeedRoutes(
  status: StatusService,
  options: { origin: string; siteName: string },
) {
  return new Hono<AppEnv>().get(statusFeedPath, async (c) => {
    const feed = statusFeed(await status.feed(), options);
    c.header("Content-Type", "application/rss+xml; charset=utf-8");
    c.header("Cache-Control", "public, max-age=60");
    return c.body(feed, 200);
  });
}
