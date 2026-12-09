import {
  absoluteUrl,
  newsletterFeedPath,
  newsletterPageSlugs,
  newsletterPath,
  plainEmailMarkdown,
  plainText,
  postPath,
  escapeHtml as xml,
} from "@repo/contracts";
import { Hono } from "hono";
import type { AppEnv } from "../../lib/context.js";
import type { NewsletterPosts } from "./service.js";

type FeedPost = Awaited<ReturnType<NewsletterPosts["catalogue"]>>[number];

/**
 * RSS 2.0 for the newest posts on the web (PRD 100). Each item carries the
 * part above the paywall break only: a paid part never leaves the server
 * for someone who hasn't passed its lock.
 */
export function newsletterFeed(
  posts: FeedPost[],
  { origin, siteName }: { origin: string; siteName: string },
) {
  const entries = posts.map(({ row, authors, topics }) => {
    const url = absoluteUrl(origin, postPath(row.slug));
    const summary =
      row.subtitle || plainText(plainEmailMarkdown(row.body)).slice(0, 400);
    return [
      "    <item>",
      `      <title>${xml(row.title)}</title>`,
      `      <link>${xml(url)}</link>`,
      `      <guid isPermaLink="true">${xml(url)}</guid>`,
      ...(row.publishedAt
        ? [`      <pubDate>${row.publishedAt.toUTCString()}</pubDate>`]
        : []),
      ...authors.map(
        (author) => `      <dc:creator>${xml(author.name)}</dc:creator>`,
      ),
      ...topics.map((topic) => `      <category>${xml(topic.name)}</category>`),
      `      <description>${xml(summary)}</description>`,
      "    </item>",
    ].join("\n");
  });
  const newest = posts[0]?.row.publishedAt;
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/elements/1.1/">',
    "  <channel>",
    `    <title>${xml(`${siteName} newsletter`)}</title>`,
    `    <link>${xml(absoluteUrl(origin, newsletterPath))}</link>`,
    `    <atom:link href="${xml(absoluteUrl(origin, newsletterFeedPath))}" rel="self" type="application/rss+xml"/>`,
    `    <description>${xml(`Posts from ${siteName}.`)}</description>`,
    "    <language>en</language>",
    ...(newest
      ? [`    <lastBuildDate>${newest.toUTCString()}</lastBuildDate>`]
      : []),
    ...entries,
    "  </channel>",
    "</rss>",
    "",
  ].join("\n");
}

/**
 * GET /newsletter/rss.xml, outside /api so feed readers find it at the
 * site's address. Only while the post page is published: without it a
 * post's address answers 404.
 */
export function newsletterFeedRoutes(
  posts: Pick<NewsletterPosts, "catalogue" | "livePages">,
  options: { origin: string; siteName: string },
) {
  return new Hono<AppEnv>().get(newsletterFeedPath, async (c) => {
    const live = await posts.livePages();
    const shown = live.has(newsletterPageSlugs.post)
      ? await posts.catalogue(50)
      : [];
    c.header("Content-Type", "application/rss+xml; charset=utf-8");
    c.header("Cache-Control", "public, max-age=300");
    return c.body(newsletterFeed(shown, options), 200);
  });
}
