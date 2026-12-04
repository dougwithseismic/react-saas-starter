import {
  absoluteUrl,
  type DocsChanges,
  docPath,
  docsChangesCopy,
  docsChangesFeedPath,
  docsChangesListed,
  docsChangesPath,
  escapeHtml as xml,
} from "@repo/contracts";
import { Hono } from "hono";
import type { AppEnv } from "../../lib/context.js";
import type { PublicDocs } from "./service.js";

/**
 * RSS 2.0 of the docs' changes (PRD 117): one item per change to a page,
 * newest first, linking to the page.
 */
export function docsChangesFeed(
  { changes, updatedAt }: DocsChanges,
  { origin, siteName }: { origin: string; siteName: string },
) {
  const page = absoluteUrl(origin, docsChangesPath);
  const entries = changes.slice(0, docsChangesListed).map((change) => {
    const url = absoluteUrl(origin, docPath(change.slug));
    return [
      "    <item>",
      `      <title>${xml(`${change.added ? "New: " : ""}${change.title}`)}</title>`,
      `      <link>${xml(url)}</link>`,
      `      <guid isPermaLink="false">${xml(`${url}#${change.date}`)}</guid>`,
      `      <pubDate>${new Date(change.date).toUTCString()}</pubDate>`,
      `      <category>${xml(change.section)}</category>`,
      `      <description>${xml(change.line)}</description>`,
      "    </item>",
    ].join("\n");
  });
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    "  <channel>",
    `    <title>${xml(`${siteName}: ${docsChangesCopy.title.toLowerCase()}`)}</title>`,
    `    <link>${xml(page)}</link>`,
    `    <atom:link href="${xml(absoluteUrl(origin, docsChangesFeedPath))}" rel="self" type="application/rss+xml"/>`,
    `    <description>${xml(docsChangesCopy.lead)}</description>`,
    "    <language>en</language>",
    ...(updatedAt
      ? [
          `    <lastBuildDate>${new Date(updatedAt).toUTCString()}</lastBuildDate>`,
        ]
      : []),
    ...entries,
    "  </channel>",
    "</rss>",
    "",
  ].join("\n");
}

/** GET /docs/changes/rss.xml, outside /api so feed readers find it at the site's address. */
export function docsChangesFeedRoutes(
  docs: PublicDocs,
  options: { origin: string; siteName: string },
) {
  return new Hono<AppEnv>().get(docsChangesFeedPath, async (c) => {
    const feed = docsChangesFeed(await docs.changes(), options);
    c.header("Content-Type", "application/rss+xml; charset=utf-8");
    // The docs change only with a deploy.
    c.header("Cache-Control", "public, max-age=300");
    return c.body(feed, 200);
  });
}
