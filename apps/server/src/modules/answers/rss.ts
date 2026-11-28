import { answerPath, answersFeedPath, answersPath } from "@repo/contracts";
import { Hono } from "hono";
import type { AppEnv } from "../../lib/context.js";
import type { Answers, FeedItem } from "./service.js";

const xml = (text: string) =>
  text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

/** RSS 2.0 for the newest published answers. */
export function answersFeed(
  items: FeedItem[],
  { origin, siteName }: { origin: string; siteName: string },
) {
  const base = origin.replace(/\/+$/, "");
  const entries = items.map((item) => {
    const url = `${base}${answerPath(item.slug)}`;
    return [
      "    <item>",
      `      <title>${xml(item.question)}</title>`,
      `      <link>${xml(url)}</link>`,
      `      <guid isPermaLink="true">${xml(url)}</guid>`,
      `      <pubDate>${item.publishedAt.toUTCString()}</pubDate>`,
      ...(item.author
        ? [`      <dc:creator>${xml(item.author)}</dc:creator>`]
        : []),
      ...item.topics.map((topic) => `      <category>${xml(topic)}</category>`),
      `      <description>${xml(item.shortAnswer)}</description>`,
      "    </item>",
    ].join("\n");
  });
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/elements/1.1/">',
    "  <channel>",
    `    <title>${xml(`${siteName} answers`)}</title>`,
    `    <link>${xml(`${base}${answersPath}`)}</link>`,
    `    <atom:link href="${xml(`${base}${answersFeedPath}`)}" rel="self" type="application/rss+xml"/>`,
    `    <description>${xml(`Answers to the questions buyers ask ${siteName}.`)}</description>`,
    "    <language>en</language>",
    ...(items[0]
      ? [
          `    <lastBuildDate>${items[0].publishedAt.toUTCString()}</lastBuildDate>`,
        ]
      : []),
    ...entries,
    "  </channel>",
    "</rss>",
    "",
  ].join("\n");
}

/** GET /answers/rss.xml, outside /api so feed readers find it at the site's address. */
export function answersFeedRoutes(
  answers: Answers,
  options: { origin: string; siteName: string },
) {
  return new Hono<AppEnv>().get(answersFeedPath, async (c) => {
    const feed = answersFeed(await answers.feed(), options);
    c.header("Content-Type", "application/rss+xml; charset=utf-8");
    c.header("Cache-Control", "public, max-age=300");
    return c.body(feed, 200);
  });
}
