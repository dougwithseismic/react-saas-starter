import { z } from "zod";
import { emailCardDataSchema, emailTreeSchema } from "./email-builder.js";
import { isMarkdownImageSrc } from "./markdown.js";
import { accessRuleSchema } from "./paywalls.js";
import { episodeLength, siteEpisodeSchema } from "./podcast.js";
import { pollSchema } from "./polls.js";

/*
 * The newsletter's public side (PRD 100): its addresses, its two system
 * pages and what they show. Kept free of answers.ts and pages.ts (which
 * imports this file), so the two don't import each other.
 */

/**
 * An author as a card shows them (the answers library's `/authors`). A
 * post's page carries their bio too, as plain words (PRD 156, part B).
 */
const authorRefSchema = z.object({
  slug: z.string(),
  name: z.string(),
  role: z.string(),
  photoUrl: z.string(),
  bio: z.string().optional(),
});
export type PostAuthor = z.infer<typeof authorRefSchema>;
const topicRefSchema = z.object({ slug: z.string(), name: z.string() });

/* Addresses ------------------------------------------------------------- */

export const newsletterPath = "/newsletter";
export const newsletterFeedPath = "/newsletter/rss.xml";
export const postPath = (slug: string) => `${newsletterPath}/${slug}`;
/** The archive showing one topic's posts (`archive` in a language). */
export const newsletterTopicPath = (slug: string, archive = newsletterPath) =>
  `${archive}?topic=${encodeURIComponent(slug)}`;

const postDayFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
/** A post's day as its page prints it, in UTC: "24 Nov 2026". */
export const postDay = (iso: string) => postDayFormat.format(new Date(iso));

/** How long it takes: "4 min read", or an episode's length (PRD 122). */
export const postReadingTime = (post: {
  readingMinutes: number;
  episodeSeconds?: number;
}) =>
  post.episodeSeconds
    ? `Episode, ${episodeLength(post.episodeSeconds)}`
    : `${post.readingMinutes} min read`;

/**
 * The two system pages (designed in the editor like the store's): how
 * every post looks, and the archive. Neither has an address of its own.
 */
export const newsletterPageSlugs = {
  post: "newsletter/post",
  archive: "newsletter/archive",
} as const;
export const newsletterPageSlugList = Object.values(newsletterPageSlugs);
export function isNewsletterPageSlug(slug: string) {
  return (newsletterPageSlugList as readonly string[]).includes(slug);
}

/** What a newsletter address shows, or null when it isn't one. */
export function newsletterAddress(
  path: string,
): { kind: "archive" } | { kind: "post"; slug: string } | null {
  const clean = path.replace(/\/+$/, "") || "/";
  if (clean === newsletterPath) return { kind: "archive" };
  const match = /^\/newsletter\/([a-z0-9]+(?:-[a-z0-9]+)*)$/.exec(clean);
  return match?.[1] ? { kind: "post", slug: match[1] } : null;
}

export const postCoverSchema = z.strictObject({
  src: z
    .string()
    .trim()
    .min(1, "Choose an image")
    .max(1000)
    .refine(
      isMarkdownImageSrc,
      "Use an image from the library or an https address",
    ),
  alt: z.string().trim().max(300),
});
export type PostCover = z.infer<typeof postCoverSchema>;

/* Public ---------------------------------------------------------------- */

export const postCardSchema = z.object({
  slug: z.string(),
  title: z.string(),
  subtitle: z.string(),
  cover: postCoverSchema.nullable(),
  authors: z.array(authorRefSchema),
  topics: z.array(topicRefSchema),
  publishedAt: z.string(),
  /** It has a part only paid subscribers read. */
  paid: z.boolean(),
  readingMinutes: z.number().int(),
  /** Its address in a language (part C2); /newsletter/<slug> without one. */
  path: z.string().optional(),
  /** A podcast episode's length in seconds (PRD 122); absent for a post. */
  episodeSeconds: z.number().int().optional(),
});
export type PostCard = z.infer<typeof postCardSchema>;

export const archiveQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  topic: z.string().trim().max(100).optional(),
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
});
export type ArchiveQuery = z.infer<typeof archiveQuerySchema>;

export const archiveSchema = z.object({
  posts: z.array(postCardSchema),
  /** Topics with published posts, and how many each has. */
  topics: z.array(topicRefSchema.extend({ count: z.number().int() })),
  /** Posts matching, for Load more. */
  matching: z.number().int(),
});
export type Archive = z.infer<typeof archiveSchema>;

/**
 * A post as a reader may see it. `paidBody` is null when there's no break
 * or when the reader doesn't pass its lock: then `sealed` says what opens
 * it, and the server never sent the words.
 */
export const publicPostSchema = postCardSchema.extend({
  /** Its id, for its comments (PRD 101, part B). */
  id: z.string(),
  body: z.string(),
  paidBody: z.string().nullable(),
  sealed: z
    .object({
      rule: accessRuleSchema,
      /** The paywall's id; empty for the fallback. */
      paywall: z.string(),
    })
    .nullable(),
  updatedAt: z.string(),
  seoTitle: z.string(),
  seoDescription: z.string(),
  /** Its podcast episode and player (PRD 122, part A); null for a post. */
  episode: siteEpisodeSchema.nullable().optional(),
  /** Its poll, after the free part (PRD 120); counts come from its own route. */
  poll: pollSchema.nullable(),
  /**
   * Designed on the canvas (PRD 146, part C): the site draws it in place
   * of the body, in its own styles. Lazy, as email-builder.ts reaches this
   * file through email-cards.ts.
   */
  design: z
    .lazy(() => emailTreeSchema)
    .nullable()
    .optional(),
  /** What the design's cards show, by their key; one that's gone is left out. */
  cards: z
    .record(
      z.string(),
      z.lazy(() => emailCardDataSchema),
    )
    .optional(),
  /** The email brand's social links, for the design's social block. */
  socials: z.array(z.object({ label: z.string(), url: z.string() })).optional(),
});
export type PublicPost = z.infer<typeof publicPostSchema>;

/** What a newsletter system page shows, beside its page. */
export const siteNewsletterSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("archive"), archive: archiveSchema }),
  z.object({
    kind: z.literal("post"),
    post: publicPostSchema,
    /** A draft or scheduled post an admin is looking at. */
    preview: z.boolean(),
  }),
]);
export type SiteNewsletter = z.infer<typeof siteNewsletterSchema>;

/* Head and structured data ---------------------------------------------- */

export function newsletterHead(site: SiteNewsletter) {
  if (site.kind === "archive")
    return {
      title: "Newsletter",
      description: "Every issue of the newsletter, newest first.",
      image: undefined,
    };
  const { post } = site;
  return {
    title: post.seoTitle || post.title,
    description: post.seoDescription || post.subtitle || post.title,
    image: post.cover?.src || undefined,
  };
}

const absolute = (origin: string, path: string) =>
  /^https?:\/\//.test(path) ? path : `${origin.replace(/\/$/, "")}${path}`;

/**
 * An `Article` for a post (with its paid part marked as not free, Google's
 * way for paywalled content), or a `Blog` listing the newest posts for the
 * archive.
 */
export function newsletterStructuredData({
  origin,
  siteName,
  site,
}: {
  origin: string;
  siteName: string;
  site: SiteNewsletter;
}): Record<string, unknown>[] {
  const publisher = {
    "@type": "Organization",
    name: siteName,
    url: absolute(origin, "/"),
  };
  if (site.kind === "archive")
    return [
      {
        "@context": "https://schema.org",
        "@type": "Blog",
        name: `${siteName} newsletter`,
        url: absolute(origin, newsletterPath),
        publisher,
        blogPost: site.archive.posts.map((post) => ({
          "@type": "BlogPosting",
          headline: post.title,
          url: absolute(origin, postPath(post.slug)),
          datePublished: post.publishedAt,
        })),
      },
    ];
  const { post } = site;
  const paid = post.paidBody !== null || post.sealed !== null;
  return [
    {
      "@context": "https://schema.org",
      "@type": "Article",
      headline: post.title,
      description: post.seoDescription || post.subtitle || undefined,
      image: post.cover ? [absolute(origin, post.cover.src)] : undefined,
      datePublished: post.publishedAt,
      dateModified: post.updatedAt,
      author: post.authors.length
        ? post.authors.map((author) => ({
            "@type": "Person",
            name: author.name,
            url: absolute(origin, `/authors/${author.slug}`),
          }))
        : publisher,
      publisher,
      mainEntityOfPage: absolute(origin, postPath(post.slug)),
      ...(paid
        ? {
            isAccessibleForFree: false,
            hasPart: {
              "@type": "WebPageElement",
              isAccessibleForFree: false,
              cssSelector: ".nl-paid",
            },
          }
        : {}),
    },
  ];
}
