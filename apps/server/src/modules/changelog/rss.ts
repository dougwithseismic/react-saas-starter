import {
  absoluteUrl,
  type Changelog,
  changelogFeedPath,
  escapeHtml as xml,
} from "@repo/contracts";
import { Hono } from "hono";
import type { AppEnv } from "../../lib/context.js";
import type { ChangelogService } from "./service.js";

const changelogPath = "/changelog";
// Inline Markdown reads as plain text in a feed reader.
const plain = (text: string) =>
  text.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/[*_`]/g, "");
const anchor = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/** RSS 2.0 for the changelog (PRD 41): one item per entry, newest first. */
export function changelogFeed(
  changelog: Changelog,
  {
    origin,
    siteName,
    limit = 50,
  }: { origin: string; siteName: string; limit?: number },
) {
  const page = absoluteUrl(origin, changelogPath);
  const items = changelog.days
    .flatMap((day) => day.entries.map((entry) => ({ day, entry })))
    .slice(0, limit);
  const date = (day: string) => new Date(`${day}T12:00:00Z`).toUTCString();
  const entries = items.map(({ day, entry }) => {
    const text = [
      ...entry.points,
      ...(entry.tryIt ? [`Try it: ${entry.tryIt}`] : []),
    ]
      .map(plain)
      .join(" ");
    return [
      "    <item>",
      `      <title>${xml(entry.title)}</title>`,
      `      <link>${xml(page)}</link>`,
      `      <guid isPermaLink="false">${xml(`${page}#${day.date}-${anchor(entry.title)}`)}</guid>`,
      `      <pubDate>${date(day.date)}</pubDate>`,
      `      <category>${xml(entry.kind)}</category>`,
      `      <description>${xml(text)}</description>`,
      "    </item>",
    ].join("\n");
  });
  const latest = changelog.days[0]?.date;
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    "  <channel>",
    `    <title>${xml(`${siteName} changelog`)}</title>`,
    `    <link>${xml(page)}</link>`,
    `    <atom:link href="${xml(absoluteUrl(origin, changelogFeedPath))}" rel="self" type="application/rss+xml"/>`,
    `    <description>${xml(`Every change to ${siteName} people can see, newest first.`)}</description>`,
    "    <language>en</language>",
    ...(latest ? [`    <lastBuildDate>${date(latest)}</lastBuildDate>`] : []),
    ...entries,
    "  </channel>",
    "</rss>",
    "",
  ].join("\n");
}

/** GET /changelog/rss.xml, outside /api so feed readers find it at the site's address. */
export function changelogFeedRoutes(
  changelog: ChangelogService,
  options: { origin: string; siteName: string },
) {
  return new Hono<AppEnv>().get(changelogFeedPath, async (c) => {
    const feed = changelogFeed(await changelog.get(), options);
    c.header("Content-Type", "application/rss+xml; charset=utf-8");
    c.header("Cache-Control", "public, max-age=300");
    return c.body(feed, 200);
  });
}
