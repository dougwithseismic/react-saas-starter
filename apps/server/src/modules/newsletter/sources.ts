/*
 * The newsletter in the sitemap, llms files and the site's own search
 * (PRD 100): every published web post and the archive at /newsletter, only
 * while the system page that shows them is published. A post's words are
 * the part above its paywall break: the paid part is never indexed.
 */
import {
  newsletterPageSlugs,
  newsletterPath,
  plainText,
  postPath,
} from "@repo/contracts";
import type { SeoEntry, SeoSource } from "../seo/files.js";
import type { NewsletterPosts } from "./service.js";

export function newsletterSources(
  posts: Pick<NewsletterPosts, "catalogue" | "livePages">,
): SeoSource[] {
  return [
    {
      name: "newsletter",
      async entries(): Promise<SeoEntry[]> {
        const [live, catalogue] = await Promise.all([
          posts.livePages(),
          posts.catalogue(),
        ]);
        const entries: SeoEntry[] = [];
        if (live.has(newsletterPageSlugs.archive))
          entries.push({
            path: newsletterPath,
            title: "Newsletter",
            description: "Every post from the newsletter.",
            lastmod: (
              catalogue[0]?.row.publishedAt ?? new Date(0)
            ).toISOString(),
            hub: true,
          });
        if (live.has(newsletterPageSlugs.post))
          for (const { row, topics } of catalogue)
            entries.push({
              path: postPath(row.slug),
              title: row.seoTitle || row.title,
              description:
                row.seoDescription ||
                row.subtitle ||
                plainText(row.body).slice(0, 160) ||
                row.title,
              lastmod: row.updatedAt.toISOString(),
              text: [
                row.subtitle,
                plainText(row.body),
                topics.map((topic) => topic.name).join(" "),
              ]
                .filter(Boolean)
                .join("\n"),
            });
        return entries;
      },
    },
  ];
}
