/*
 * The newsletter in the sitemap, llms files and the site's own search
 * (PRD 100): every published web post and the archive at /newsletter, only
 * while the system page that shows them is published. A post's words are
 * the part above its paywall break: the paid part is never indexed. Each
 * published translation (part C2) is an entry of its own at
 * /<language>/newsletter/<slug>, every language listing the others for
 * hreflang.
 */
import {
  hreflangLinks,
  localisedPostPath,
  newsletterAlternates,
  newsletterPageSlugs,
  newsletterPath,
  plainEmailMarkdown,
  plainText,
  postPath,
} from "@repo/contracts";
import type { SeoEntry, SeoSource } from "../seo/files.js";
import type { NewsletterPosts } from "./service.js";
import type { PostTranslations } from "./translations.js";

/** A post's search description: its own, its subtitle, its opening, its title. */
const describe = (post: {
  seoDescription?: string;
  subtitle?: string;
  body?: string;
  title?: string;
}) =>
  post.seoDescription ||
  post.subtitle ||
  plainText(plainEmailMarkdown(post.body ?? "")).slice(0, 160) ||
  post.title ||
  "";

export function newsletterSources(
  posts: Pick<NewsletterPosts, "catalogue" | "livePages">,
  translations?: Pick<PostTranslations, "forSearch">,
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
        if (!live.has(newsletterPageSlugs.post)) return entries;
        const translated = translations
          ? await translations.forSearch(catalogue.map(({ row }) => row.id))
          : null;
        for (const { row, topics } of catalogue) {
          const topicWords = topics.map((topic) => topic.name).join(" ");
          const own = translated?.copies.get(row.id) ?? [];
          const languages = newsletterAlternates(
            postPath(row.slug),
            translated?.defaultLanguage ?? "",
            own.map((copy) => copy.language),
          );
          const alternates = languages && hreflangLinks(languages);
          entries.push({
            path: postPath(row.slug),
            title: row.seoTitle || row.title,
            description: describe(row),
            lastmod: row.updatedAt.toISOString(),
            text: [
              row.subtitle,
              plainText(plainEmailMarkdown(row.body)),
              topicWords,
            ]
              .filter(Boolean)
              .join("\n"),
            alternates,
          });
          for (const copy of own) {
            const fields = copy.fields;
            const title = fields.title || row.title;
            const body = fields.body || row.body;
            const subtitle = fields.subtitle || row.subtitle;
            entries.push({
              path: localisedPostPath(copy.language, row.slug),
              title: fields.seoTitle || title,
              description: describe({
                seoDescription: fields.seoDescription,
                subtitle,
                body,
                title,
              }),
              lastmod: copy.updatedAt.toISOString(),
              text: [subtitle, plainText(plainEmailMarkdown(body)), topicWords]
                .filter(Boolean)
                .join("\n"),
              alternates,
            });
          }
        }
        return entries;
      },
    },
  ];
}
