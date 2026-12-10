// What search engines, assistants and share cards read about a page (PRD 33):
// the head tags, the structured data and the page's plain text. The browser
// and the server build them with the same functions, so the HTML the server
// sends and the head the browser keeps after navigating always agree.

import { z } from "zod";
import { planCurrency, plans, priceParts } from "./billing.js";
import { siteConsentInputSchema } from "./consent.js";
import { demoClipId } from "./demo-clip.js";
import {
  isLibraryVideo,
  parseVideoUrl,
  type VideoSource,
  videoPlayerOrigins,
  videoPoster,
} from "./embeds.js";
import { plainTextOf } from "./inline-markdown.js";
import { type MediaManifest, mediaIdOf } from "./media.js";
import { timeZoneSchema } from "./overlay-rules.js";
import { livePlanProps } from "./plan-facts.js";
import { homeSlug, notFoundSlug, pagePath } from "./site.js";
import { siteStylesSchema } from "./site-styles.js";
import { supportPlacementSchema } from "./support.js";

/** A head entry in TanStack Router's `head` format. */
export type HeadMeta =
  | { title: string }
  | { name: string; content: string }
  | { property: string; content: string }
  | { "script:ld+json": Record<string, unknown> };
export type HeadLink = {
  rel: string;
  href: string;
  type?: string;
  title?: string;
  /** A language alternate's BCP 47 tag or "x-default" (PRD 54). */
  hrefLang?: string;
};
export type Head = { meta: HeadMeta[]; links: HeadLink[] };

/** The site's own name and summary, until Admin → Site settings sets them. */
export const siteDefaults = {
  name: "WithSeismic Starter",
  // What the product was called before (PRD 144), as `alternateName` in the
  // home page's structured data while the site still goes by `name`, so
  // search engines join the old names to the new one. Empty it in your copy.
  alternateNames: ["Operator Stack", "React SaaS Starter"],
  summary:
    "A React SaaS starter with accounts, billing, affiliates, an admin panel, a page editor and A/B tests.",
} as const;

/**
 * The app's own screens: served as the plain shell with `noindex` and kept
 * out of robots.txt. Public sections that reserve a slug (like `tools`) stay
 * out of this list, so they render and get crawled.
 */
export const appPaths = [
  "account",
  "admin",
  "affiliates",
  "api",
  // Paid one-to-one sessions (PRD 153): the booking pages, and each
  // booking's page, whose link is a secret.
  "book",
  "bookings",
  // The store's cart and checkout (PRD 93, part B): a visitor's own.
  "cart",
  "checkout",
  "dashboard",
  // The door page (PRD 147, part C1): staff letting people in; a staff
  // link is a key.
  "door",
  "email",
  // An attendee's answer after an event (PRD 147, part C2): its link is
  // theirs.
  "feedback",
  "forgot-password",
  // Gift memberships (PRD 121): buying one, the giver's list, and a
  // gift's link, which is a secret.
  "gift",
  "gifts",
  "invitations",
  // An order's invoice (PRD 147, part C3): its link shows the buyer.
  "invoices",
  "onboarding",
  // Organisation settings (PRD 90); the old address redirects to them.
  "organisation",
  "organisations",
  "p",
  // Preview links (PRD 81, part B): a draft, never indexed.
  "preview",
  "reset-password",
  "sign-in",
  "sign-up",
  // A ticket's page (PRD 147, part B): its link is a secret.
  "tickets",
  "two-factor",
  // The UI kit's frames (PRD 108, part C2): what /ui-kit draws in, not a page.
  "ui-kit-frame",
] as const;

/**
 * The addresses people guess for signing in and up, sent on for good (301)
 * to the real ones, with the query kept. A redirect an admin made for one
 * of them comes first, and a page published there before they were
 * reserved keeps answering at its address.
 */
export const appAliases: Readonly<Record<string, string>> = {
  "/login": "/sign-in",
  "/signup": "/sign-up",
};

/** Bots the default robots.txt welcomes by name (search and assistants). */
export const welcomedBots = [
  "Googlebot",
  "Bingbot",
  "GPTBot",
  "OAI-SearchBot",
  "ChatGPT-User",
  "ClaudeBot",
  "Claude-SearchBot",
  "PerplexityBot",
] as const;

/** An absolute URL on the site, without a query or trailing slash. */
export function absoluteUrl(origin: string, path: string) {
  const clean = path.split(/[?#]/)[0] || "/";
  const trimmed = clean.length > 1 ? clean.replace(/\/+$/, "") : clean;
  return `${origin.replace(/\/+$/, "")}${trimmed}`;
}

/*
 * Admin → Site settings. Empty means "use the default": the home page's
 * title and description, generated share cards, no extra robots lines and
 * no verification tag.
 */
// Search Console hands out a whole tag; keep only its content.
const verificationToken = z.preprocess(
  (value) =>
    typeof value === "string"
      ? (/content=["']([^"']*)["']/i.exec(value)?.[1] ?? value).trim()
      : value,
  z
    .string()
    .max(200)
    .regex(
      /^[\w-]*$/,
      "Paste the token or the whole meta tag Search Console gives you",
    ),
);
/** An image's address: a path on this site, an https:// address, or none. */
export const imageAddressSchema = z
  .string()
  .trim()
  .max(500)
  .refine(
    (value) =>
      value === "" ||
      /^\/(?!\/)\S*$/.test(value) ||
      /^https:\/\/\S+$/.test(value),
    "Use an https:// address or a path on this site such as /share.png",
  );
export const siteSettingsInputSchema = z.object({
  name: z.string().trim().max(80),
  summary: z.string().trim().max(300),
  shareImage: imageAddressSchema,
  // The browser tab's icon and the home-screen icon (PRD 80). Left out,
  // they stay as they are.
  favicon: imageAddressSchema.optional(),
  appIcon: imageAddressSchema.optional(),
  robots: z
    .string()
    .max(4000)
    .transform((value) => value.replace(/\r\n?/g, "\n").trim()),
  googleVerification: verificationToken,
  // The site's time zone, for overlay rules' dates, days and hours (PRD 88,
  // part B). Left out, it stays as it is.
  timeZone: timeZoneSchema.optional(),
});
export type SiteSettingsInput = z.infer<typeof siteSettingsInputSchema>;
export const siteSettingsSchema = siteSettingsInputSchema.extend({
  favicon: z.string().default(""),
  appIcon: z.string().default(""),
  timeZone: z.string().default("UTC"),
  updatedAt: z.string().nullable(),
  /** What empty fields fall back to, shown as placeholders. */
  defaults: z.object({ name: z.string(), summary: z.string() }),
});
export type SiteSettings = z.infer<typeof siteSettingsSchema>;
/** An old address of a published page, answered with a 301 to its new one. */
export const pageRedirectSchema = z.object({
  from: z.string(),
  to: z.string(),
  title: z.string(),
  createdAt: z.string(),
});
export const pageRedirectListSchema = z.array(pageRedirectSchema);
export type PageRedirect = z.infer<typeof pageRedirectSchema>;

/** The settings every public page needs for its head, already resolved. */
export const publicSiteSchema = z.object({
  name: z.string(),
  shareImage: z.string(),
  googleVerification: z.string(),
  // The cookie banner (PRD 80, part D), when it's on.
  consent: siteConsentInputSchema.optional(),
  // The site's published styles (PRD 77, part B), when they differ from
  // the template's.
  styles: siteStylesSchema.optional(),
  // Where the support bubble shows (PRD 140), so a public page loads the
  // bubble only when chat on the site is on.
  support: supportPlacementSchema.optional(),
});
export type PublicSite = z.infer<typeof publicSiteSchema>;

type HeadInput = {
  origin: string;
  path: string;
  title: string;
  description: string;
  siteName?: string;
  /** A share image; defaults to the generated card for the path. */
  image?: string;
  type?: "website" | "article" | "profile";
  noindex?: boolean;
  /** Search Console's verification token, as a meta tag. */
  googleVerification?: string;
  structuredData?: Record<string, unknown>[];
  /** The page's Open Graph locale (`ll_CC`), for `og:locale` (PRD 54). */
  locale?: string;
  /**
   * The page in every language it's published in, this one included, as
   * `hreflang` alternates (see `hreflangLinks`).
   */
  alternates?: { hreflang: string; path: string }[];
};

/** The server's generated share card for a page path: `/og/home.png` for `/`. */
export const shareCardPath = (path: string) =>
  `/og${path === "/" ? "/home" : path}.png`;

/** Title, description, canonical, Open Graph, Twitter and JSON-LD for a page. */
export function headFor(input: HeadInput): Head {
  const url = absoluteUrl(input.origin, input.path);
  const path = new URL(url).pathname;
  const siteName = input.siteName ?? siteDefaults.name;
  // A path on this site (a default share image) is made absolute; share
  // previews need a full address.
  const image = input.image
    ? input.image.startsWith("/")
      ? `${input.origin.replace(/\/+$/, "")}${input.image}`
      : input.image
    : absoluteUrl(input.origin, shareCardPath(path));
  const meta: HeadMeta[] = [
    { title: input.title },
    { name: "description", content: input.description },
    { property: "og:title", content: input.title },
    { property: "og:description", content: input.description },
    { property: "og:type", content: input.type ?? "website" },
    { property: "og:url", content: url },
    { property: "og:site_name", content: siteName },
    { property: "og:image", content: image },
    // The server's own share cards are always 1200×630.
    ...(input.image
      ? []
      : [
          { property: "og:image:width", content: "1200" },
          { property: "og:image:height", content: "630" },
        ]),
    { property: "og:image:alt", content: input.title },
    ...(input.locale ? [{ property: "og:locale", content: input.locale }] : []),
    { name: "twitter:card", content: "summary_large_image" },
    ...(input.googleVerification
      ? [
          {
            name: "google-site-verification",
            content: input.googleVerification,
          },
        ]
      : []),
    { name: "twitter:title", content: input.title },
    { name: "twitter:description", content: input.description },
    { name: "twitter:image", content: image },
  ];
  if (input.noindex) meta.push({ name: "robots", content: "noindex" });
  for (const data of input.structuredData ?? [])
    meta.push({ "script:ld+json": data });
  const links: HeadLink[] = input.noindex
    ? []
    : [
        { rel: "canonical", href: url },
        ...(input.alternates ?? []).map((alternate) => ({
          rel: "alternate",
          hrefLang: alternate.hreflang,
          href: absoluteUrl(input.origin, alternate.path),
        })),
      ];
  return { meta, links };
}

/** Breadcrumbs from the home page down to this path, for BreadcrumbList. */
export function breadcrumbs(
  origin: string,
  trail: { name: string; path: string }[],
): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: trail.map((crumb, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: crumb.name,
      item: absoluteUrl(origin, crumb.path),
    })),
  };
}

type ContentNode = {
  type: { resolvedName: string };
  props: Record<string, unknown>;
  nodes: string[];
  linkedNodes?: Record<string, string>;
  hidden?: boolean;
};
type Content = Record<string, ContentNode>;

/**
 * Nodes from ROOT in reading order, skipping hidden ones, with their props as
 * visitors see them: plan tokens and pricing cards filled in from billing.ts.
 */
function walk(content: Content) {
  return walkStored(content).map((node) => ({
    ...node,
    props: livePlanProps(node.type.resolvedName, node.props ?? {}),
  }));
}

function walkStored(content: Content) {
  const order: ContentNode[] = [];
  const seen = new Set<string>();
  const visit = (id: string) => {
    if (seen.has(id)) return;
    seen.add(id);
    const node = content[id];
    if (!node || node.hidden) return;
    order.push(node);
    for (const child of [
      ...node.nodes,
      ...Object.values(node.linkedNodes ?? {}),
    ])
      visit(child);
  };
  visit("ROOT");
  return order;
}

// Props that hold settings rather than words.
const settingKeys = new Set([
  "href",
  "src",
  "icon",
  "tone",
  "anchor",
  "variant",
  "style",
  "nav",
  "tag",
  "motion",
  "effect",
  "layout",
  "align",
  "kind",
  "id",
  "type",
  "preset",
  "image",
  "logo",
  "video",
  "joined",
  "experimentId",
  "key",
  // An HTML embed's code, a video's link and an embed's shape (PRD 79).
  "html",
  "url",
  "ratio",
]);
const notWords = /^(#|\/|https?:|mailto:|[a-z]+(-[a-z]+)*$|\d+(px|%|rem)?$)/;

function collect(value: unknown, out: string[], depth = 0) {
  if (depth > 8) return;
  if (typeof value === "string") {
    const text = value.trim();
    if (text.length > 1 && !notWords.test(text)) out.push(text);
  } else if (Array.isArray(value)) {
    for (const item of value) collect(item, out, depth + 1);
  } else if (value && typeof value === "object") {
    for (const [key, item] of Object.entries(value))
      if (!settingKeys.has(key)) collect(item, out, depth + 1);
  }
}

/**
 * A page's words in reading order, one block per line (for llms-full.txt,
 * the site's search and the glossary's mentions). A formatted Text gives its
 * words, not its Markdown (PRD 97 part B).
 */
export function pageText(content: Content): string {
  const lines: string[] = [];
  for (const node of walk(content)) {
    const words: string[] = [];
    const { text, format } = node.props;
    collect(
      typeof text === "string"
        ? { ...node.props, text: plainTextOf(text, format) }
        : node.props,
      words,
    );
    lines.push(...words);
  }
  return [...new Set(lines)].join("\n");
}

// The blocks of questions and answers: the FAQ, and the Operator Stack's
// questions (PRD 133).
const faqBlocks = new Set(["FaqList", "QuestionStack"]);

/** Question and answer pairs from every FAQ on the page. */
export function faqItems(content: Content) {
  const items: { question: string; answer: string }[] = [];
  for (const node of walk(content)) {
    if (!faqBlocks.has(node.type.resolvedName)) continue;
    const list = node.props.items;
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      const { question, answer } = (item ?? {}) as Record<string, unknown>;
      if (typeof question === "string" && typeof answer === "string")
        items.push({ question, answer });
    }
  }
  return items;
}

const textOf = (value: unknown) =>
  typeof value === "string" ? value.trim() : "";

/**
 * Structured data for the use-case and integration blocks (PRD 55): a
 * "Try it in the demo" block (DemoSteps), or the dark band of steps
 * (LaunchBand: a feature's "How it works", PRD 133), is a HowTo with its
 * steps, and a list of solution cards (SolutionCards) is an ItemList of the
 * pages it links to. Blocks with no steps or no linked cards add nothing.
 */
export function solutionStructuredData(
  content: Content,
  origin: string,
  pageUrl: string,
) {
  const data: Record<string, unknown>[] = [];
  for (const node of walk(content)) {
    const props = node.props;
    const block = node.type.resolvedName;
    if (block === "DemoSteps" || block === "LaunchBand") {
      // DemoSteps names a step `title`; LaunchBand, `name`.
      const steps = (Array.isArray(props.steps) ? props.steps : [])
        .map((step) => (step ?? {}) as Record<string, unknown>)
        .map((step) => ({
          name: textOf(step.title) || textOf(step.name),
          text: textOf(step.text),
        }))
        .filter((step) => step.name || step.text);
      if (steps.length === 0) continue;
      data.push({
        "@context": "https://schema.org",
        "@type": "HowTo",
        name:
          textOf(props.title).replace(/\s*\n\s*/g, " ") || "Try it in the demo",
        ...(textOf(props.text) ? { description: textOf(props.text) } : {}),
        url: pageUrl,
        step: steps.map((step, index) => ({
          "@type": "HowToStep",
          position: index + 1,
          name: step.name || step.text,
          text: step.text || step.name,
        })),
      });
    }
    if (node.type.resolvedName === "SolutionCards") {
      const items = (Array.isArray(props.cards) ? props.cards : [])
        .map((card) => (card ?? {}) as Record<string, unknown>)
        .map((card) => {
          const link = (card.link ?? {}) as Record<string, unknown>;
          return { name: textOf(card.title), href: textOf(link.href) };
        })
        .filter((card) => card.name && card.href.startsWith("/"));
      if (items.length === 0) continue;
      data.push({
        "@context": "https://schema.org",
        "@type": "ItemList",
        ...(textOf(props.title) ? { name: textOf(props.title) } : {}),
        itemListElement: items.map((item, index) => ({
          "@type": "ListItem",
          position: index + 1,
          name: item.name,
          url: absoluteUrl(origin, item.href),
        })),
      });
    }
  }
  return data;
}

function priceNumber(price: string) {
  const match = /([\d.]+)/.exec(price.replaceAll(",", ""));
  return match ? match[1] : "0";
}

type SitePageInput = {
  origin: string;
  slug: string;
  title: string;
  description: string;
  content: Content;
  siteName?: string;
  /** The page's last publish, for the sitemap and Article-like dates. */
  publishedAt?: string;
  /** The page's library assets, for its videos' VideoObject (PRD 89). */
  media?: MediaManifest;
  /**
   * Members-only content (PRD 94): the page or a block on it is locked, so
   * it's marked as Google asks for paywalled content, not cloaking.
   */
  paywalled?: boolean;
  /** Where the page is, when it isn't its slug's (a translation). */
  path?: string;
  /**
   * A lesson (PRD 128): its video is described with its chapters as the
   * video's parts, each a link to the lesson at that second.
   */
  lesson?: { chapters: readonly VideoChapter[] };
};

/** A chapter of a lesson's video (PRD 128): where it starts, and its title. */
export type VideoChapter = { at: number; title: string };

/**
 * The CSS class every lock's place on a page carries, which the paywalled
 * markup's `hasPart` points at (PRD 94).
 */
export const lockedPartClass = "site-locked";

/** A library video a page or doc plays, by id, with the title it gives it. */
export type VideoMention = { id: string; title?: string };

/** A file's address as crawlers fetch it: a bucket's as it is, ours absolute. */
const fileAddress = (origin: string, src: string) =>
  /^https?:\/\//i.test(src) ? src : absoluteUrl(origin, src);

/**
 * VideoObject for each library video a page or doc plays (PRD 89), from
 * its media manifest: the name the block gives it (else the video's
 * description), its description, poster, upload date and file. A video
 * without a poster is left out, since search engines need a thumbnail.
 */
export function videoStructuredData(
  origin: string,
  videos: VideoMention[],
  media: MediaManifest | undefined,
  fallback: { title: string; description: string },
  // A lesson's video and its chapters (PRD 128).
  parts?: { id: string; hasPart: Record<string, unknown>[] },
) {
  const data: Record<string, unknown>[] = [];
  const seen = new Set<string>();
  for (const video of videos) {
    if (seen.has(video.id)) continue;
    seen.add(video.id);
    const entry = media?.[video.id];
    const player = entry?.video;
    const posterId = mediaIdOf(player?.poster);
    const poster = posterId ? media?.[posterId] : undefined;
    if (!entry || !player || !poster) continue;
    const file =
      player.sources.find((source) => source.type === "video/mp4") ??
      player.sources[0];
    const name = video.title || entry.alt || fallback.title;
    data.push({
      "@context": "https://schema.org",
      "@type": "VideoObject",
      name: name.slice(0, 200),
      description: entry.alt || name || fallback.description,
      thumbnailUrl: fileAddress(origin, poster.src),
      uploadDate: player.uploadedAt,
      ...(file ? { contentUrl: fileAddress(origin, file.src) } : {}),
      ...(parts?.id === video.id && parts.hasPart.length
        ? { hasPart: parts.hasPart }
        : {}),
    });
  }
  return data;
}

/**
 * The video a lesson is about (PRD 128): its first Video block that plays
 * a library video (its own, or a demo clip's), or a YouTube or Vimeo one,
 * and isn't a muted clip. The player puts its controls and chapters under
 * the same one.
 */
export function lessonVideo(
  content: Content,
):
  | { kind: "library"; id: string }
  | { kind: "embed"; video: VideoSource; title: string; poster: string }
  | null {
  for (const node of walkStored(content)) {
    if (node.type.resolvedName !== "VideoEmbed") continue;
    const props = node.props ?? {};
    if (props.clip) continue;
    if (typeof props.demo === "string" && props.demo)
      return { kind: "library", id: demoClipId(props.demo) };
    if (isLibraryVideo(props.src)) {
      const id = mediaIdOf(props.src);
      if (id) return { kind: "library", id };
    }
    const video =
      typeof props.url === "string" && props.url
        ? parseVideoUrl(props.url)
        : null;
    if (video && video.provider !== "loom") {
      const poster = (props.poster ?? {}) as { src?: unknown };
      return {
        kind: "embed",
        video,
        title: typeof props.title === "string" ? props.title.trim() : "",
        poster: typeof poster.src === "string" ? poster.src : "",
      };
    }
  }
  return null;
}

/** A lesson's chapters as its video's parts, each linking to its second. */
function chapterClips(
  origin: string,
  path: string,
  chapters: readonly VideoChapter[],
) {
  return chapters.map((chapter, index) => {
    const next = chapters[index + 1];
    return {
      "@type": "Clip",
      name: chapter.title,
      startOffset: chapter.at,
      ...(next ? { endOffset: next.at } : {}),
      url: `${absoluteUrl(origin, path)}?t=${chapter.at}`,
    };
  });
}

/**
 * A lesson's YouTube or Vimeo video (PRD 128), with its chapters: search
 * engines need a thumbnail and a date, so it's left out without the
 * block's own poster (or YouTube's frame) or the page's publish date.
 */
function embedVideoStructuredData(
  origin: string,
  found: { video: VideoSource; title: string; poster: string },
  page: { title: string; description: string; publishedAt?: string },
  hasPart: Record<string, unknown>[],
): Record<string, unknown>[] {
  const thumbnail = /^(\/|https:\/\/)/.test(found.poster)
    ? fileAddress(origin, found.poster)
    : (videoPoster(found.video)?.src ?? "");
  if (!thumbnail || !page.publishedAt) return [];
  const { video } = found;
  const name = found.title || page.title;
  return [
    {
      "@context": "https://schema.org",
      "@type": "VideoObject",
      name: name.slice(0, 200),
      description: page.description || name,
      thumbnailUrl: thumbnail,
      uploadDate: page.publishedAt,
      embedUrl:
        video.provider === "youtube"
          ? `${videoPlayerOrigins.youtube}/embed/${video.id}`
          : `${videoPlayerOrigins.vimeo}/video/${video.id}${video.provider === "vimeo" && video.hash ? `?h=${video.hash}` : ""}`,
      ...(hasPart.length ? { hasPart } : {}),
    },
  ];
}

// The blocks whose demo clip is what the page is about (PRD 104): a
// feature's page and clip, a Video block playing one, the tour, and the
// demos page. The home page's bands and /features show many clips as
// previews, and don't count; nor does a photo hero's card, which opens the
// clip the page plays below it. Each with the props that may name its clip,
// the first that's text winning.
const clipBlocks = new Map<string, string[]>([
  ["FeatureHero", ["title"]],
  ["FeatureClip", ["title"]],
  ["VideoEmbed", ["title"]],
  // The Operator Stack's (PRD 133): a feature's clip beside its points,
  // and the tour, which the media library names.
  ["FeatureSplit", ["clipTitle", "title"]],
  ["TourFilm", []],
]);
// The demos page's clips, each named by its feature.
const libraryBlocks = new Set(["DemoLibrary", "ClipLibrary"]);

// Without a title of its own, a clip is named by its description in the
// media library (videoStructuredData). Not by the feature catalogue: that
// imports the app's events, which import the store's schemas, which need
// this module's.
const demoMention = (key: unknown, title: unknown): VideoMention[] => {
  if (typeof key !== "string" || !key) return [];
  const name = typeof title === "string" ? title.trim() : "";
  return [{ id: demoClipId(key), ...(name ? { title: name } : {}) }];
};

/**
 * The library videos a page plays, in reading order: its Video blocks'
 * own, and the demo clips its feature blocks and the demos page name.
 */
export function pageVideos(content: Content): VideoMention[] {
  return walkStored(content).flatMap((node) => {
    const props = node.props ?? {};
    const block = node.type.resolvedName;
    if (libraryBlocks.has(block))
      return (Array.isArray(props.items) ? props.items : []).flatMap(
        (item: { demo?: unknown; name?: unknown }) =>
          demoMention(item?.demo, item?.name),
      );
    const naming = clipBlocks.get(block);
    if (naming && props.demo) {
      const title = naming
        .map((key) => props[key])
        .find((value) => typeof value === "string");
      return demoMention(
        props.demo,
        typeof title === "string" ? title.replace(/\n/g, " ") : "",
      );
    }
    if (block !== "VideoEmbed" || !isLibraryVideo(props.src)) return [];
    const id = mediaIdOf(props.src);
    const title = typeof props.title === "string" ? props.title.trim() : "";
    return id ? [{ id, ...(title ? { title } : {}) }] : [];
  });
}

/** Structured data for a site page, by what the page is and holds. */
export function sitePageStructuredData(input: SitePageInput) {
  const siteName = input.siteName ?? siteDefaults.name;
  const origin = input.origin;
  const data: Record<string, unknown>[] = [];
  if (input.slug === homeSlug) {
    // The product's former names, only while the site goes by the product's
    // own name (Site settings' name, else the home page's title, which
    // starts with it): a copy with its own name says nothing of them.
    const formerNames =
      siteName.startsWith(siteDefaults.name) &&
      siteDefaults.alternateNames.length > 0
        ? { alternateName: [...siteDefaults.alternateNames] }
        : {};
    data.push(
      {
        "@context": "https://schema.org",
        "@type": "Organization",
        name: siteName,
        ...formerNames,
        url: absoluteUrl(origin, "/"),
      },
      {
        "@context": "https://schema.org",
        "@type": "WebSite",
        name: siteName,
        ...formerNames,
        url: absoluteUrl(origin, "/"),
        description: input.description,
      },
    );
  } else if (input.slug !== notFoundSlug) {
    const trail = [{ name: "Home", path: "/" }];
    const parts = input.slug.split("/");
    parts.forEach((part, index) => {
      const path = `/${parts.slice(0, index + 1).join("/")}`;
      trail.push({
        name:
          index === parts.length - 1 ? input.title : part.replaceAll("-", " "),
        path,
      });
    });
    data.push(breadcrumbs(origin, trail));
  }
  const faqs = faqItems(input.content);
  if (faqs.length > 0)
    data.push({
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: faqs.map((faq) => ({
        "@type": "Question",
        name: faq.question,
        acceptedAnswer: { "@type": "Answer", text: faq.answer },
      })),
    });
  if (
    walkStored(input.content).some(
      (node) => node.type.resolvedName === "PricingPlans",
    )
  )
    data.push({
      "@context": "https://schema.org",
      "@type": "SoftwareApplication",
      name: siteName,
      applicationCategory: "BusinessApplication",
      operatingSystem: "Web",
      url: absoluteUrl(origin, pagePath(input.slug)),
      // Straight from billing.ts, like the cards: a per-seat plan's price
      // is for each seat, every month.
      offers: Object.values(plans).map((plan) => ({
        "@type": "Offer",
        name: plan.name,
        description: plan.description,
        price: priceNumber(plan.price),
        priceCurrency: planCurrency,
        priceSpecification: {
          "@type": "UnitPriceSpecification",
          price: priceNumber(plan.price),
          priceCurrency: planCurrency,
          unitText: priceParts(plan).unit.slice(1).replaceAll("/", " per "),
        },
      })),
    });
  // Google's markup for paywalled content (PRD 94): the page isn't free,
  // and the locked parts are where the class says.
  if (input.paywalled)
    data.push({
      "@context": "https://schema.org",
      "@type": "WebPage",
      name: input.title,
      url: absoluteUrl(origin, pagePath(input.slug)),
      isAccessibleForFree: false,
      hasPart: {
        "@type": "WebPageElement",
        isAccessibleForFree: false,
        cssSelector: `.${lockedPartClass}`,
      },
    });
  const path = input.path ?? pagePath(input.slug);
  const fallback = { title: input.title, description: input.description };
  // A lesson's video carries its chapters (PRD 128).
  const lesson = input.lesson ? lessonVideo(input.content) : null;
  const hasPart = lesson
    ? chapterClips(origin, path, input.lesson?.chapters ?? [])
    : [];
  data.push(
    ...solutionStructuredData(
      input.content,
      origin,
      absoluteUrl(origin, pagePath(input.slug)),
    ),
    ...videoStructuredData(
      origin,
      pageVideos(input.content),
      input.media,
      fallback,
      lesson?.kind === "library" ? { id: lesson.id, hasPart } : undefined,
    ),
    ...(lesson?.kind === "embed"
      ? embedVideoStructuredData(
          origin,
          lesson,
          { ...fallback, publishedAt: input.publishedAt },
          hasPart,
        )
      : []),
  );
  return data;
}

/** Escapes text for HTML element content and attribute values. */
export function escapeHtml(text: string) {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/** Head entries as HTML, for the server's first response. */
export function headHtml(head: Head, marker = "data-ssr-head") {
  const out: string[] = [];
  for (const entry of head.meta) {
    if ("title" in entry)
      out.push(`<title ${marker}>${escapeHtml(entry.title)}</title>`);
    else if ("script:ld+json" in entry)
      out.push(
        `<script type="application/ld+json" ${marker}>${JSON.stringify(entry["script:ld+json"]).replaceAll("<", "\\u003c")}</script>`,
      );
    else if ("name" in entry)
      out.push(
        `<meta ${marker} name="${escapeHtml(entry.name)}" content="${escapeHtml(entry.content)}">`,
      );
    else
      out.push(
        `<meta ${marker} property="${escapeHtml(entry.property)}" content="${escapeHtml(entry.content)}">`,
      );
  }
  for (const link of head.links)
    out.push(
      `<link ${marker} ${Object.entries(link)
        .map(
          ([key, value]) =>
            `${key === "hrefLang" ? "hreflang" : key}="${escapeHtml(String(value))}"`,
        )
        .join(" ")}>`,
    );
  return out.join("");
}
