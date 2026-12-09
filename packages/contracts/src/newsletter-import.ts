/*
 * Newsletter import (PRD 100, part C1): posts and subscribers brought over
 * from Substack, beehiiv, Ghost and Kit. The files are read here, so the
 * dry run and the import read them the same way.
 *
 * Posts come from Substack's export (posts.csv and a file of HTML per
 * post), beehiiv's posts CSV, Ghost's JSON export, or a feed (RSS) for Kit,
 * whose export carries no post bodies. Each keeps where it came from (`key`), so a
 * second import of the same export adds only what's new. A paid post is
 * split at the platform's paywall marker into the free part and the paid
 * part, locked to paid plans.
 *
 * Subscribers come from each platform's CSV. Anyone still subscribed
 * there comes over subscribed; anyone who unsubscribed, bounced or
 * complained comes over kept off the list; anyone who never confirmed
 * there doesn't come over at all. A paying subscriber's Stripe customer id
 * comes too (Substack's `stripe_connected_customer_id`, Ghost's and
 * beehiiv's `stripe_customer_id`), so their subscription can move (part C3).
 */
import { z } from "zod";
import { subscriptionClaimCountsSchema } from "./billing.js";
import {
  courseImportProblemSchema,
  decodeEntities,
  htmlToMarkdown,
  type ImportProblem,
  readDate,
  readEmail,
  readYes,
} from "./course-import.js";
import { slugify } from "./courses.js";
import { type CsvRow, cellOf, columns, parseCsv } from "./csv.js";
import {
  defaultPostAccess,
  newsletterLimits,
  type PostAccess,
} from "./newsletter.js";

export const newsletterImportPlatforms = [
  "substack",
  "beehiiv",
  "ghost",
  "kit",
] as const;
export const newsletterImportPlatformSchema = z.enum(newsletterImportPlatforms);
export type NewsletterImportPlatform = z.infer<
  typeof newsletterImportPlatformSchema
>;
export const newsletterImportPlatformNames: Record<
  NewsletterImportPlatform,
  string
> = {
  substack: "Substack",
  beehiiv: "beehiiv",
  ghost: "Ghost",
  kit: "Kit",
};

export const newsletterImportKinds = ["posts", "subscribers"] as const;
export const newsletterImportKindSchema = z.enum(newsletterImportKinds);
export type NewsletterImportKind = z.infer<typeof newsletterImportKindSchema>;

export const newsletterImportLimits = {
  /** The files' characters together: a large archive, or ~250,000 subscribers. */
  bytes: 24 * 1024 * 1024,
  /** Files in one import (Substack's posts.csv and a file per post). */
  files: 5_000,
  posts: 3_000,
  subscribers: 250_000,
  /** Rows a dry run lists, and problems it names. */
  sample: 50,
  problems: 200,
} as const;

/** Said of files over `newsletterImportLimits.bytes`, wherever it's caught. */
export const newsletterImportTooLarge = `Those files are over ${newsletterImportLimits.bytes / 1024 / 1024} MB together: import the posts and the subscribers separately, or split the list`;

export const newsletterImportFileSchema = z.object({
  /** The name inside the export, with its folder ("posts/123.my-post.html"). */
  name: z.string().min(1).max(500),
  text: z.string(),
});
export type NewsletterImportFile = z.infer<typeof newsletterImportFileSchema>;

export const newsletterImportInputSchema = z
  .object({
    platform: newsletterImportPlatformSchema,
    kind: newsletterImportKindSchema,
    /** The export's files, read in the browser (a zip unpacked there). */
    files: z
      .array(newsletterImportFileSchema)
      .min(1, "Choose the export")
      .max(newsletterImportLimits.files, "That export has too many files"),
    /**
     * Subscribers: the admin's word that these people subscribed to this
     * newsletter on the platform. Without it nobody is added.
     */
    consent: z.boolean().default(false),
    /**
     * Ghost posts: the old site's address. Ghost's export writes its own
     * images as `__GHOST_URL__/content/images/…`; this puts them back.
     */
    siteUrl: z.string().trim().max(300).optional(),
  })
  .superRefine((input, ctx) => {
    const size = input.files.reduce((sum, file) => sum + file.text.length, 0);
    if (size > newsletterImportLimits.bytes)
      ctx.addIssue({
        code: "custom",
        path: ["files"],
        message: newsletterImportTooLarge,
      });
  });
export type NewsletterImportInput = z.infer<typeof newsletterImportInputSchema>;

/* Reading files ----------------------------------------------------------- */

/** A post as the export has it, ready to store. */
export type ImportedPost = {
  /** The row in posts.csv, or the post's place in the file. */
  line: number;
  /** "substack:142391205": where it came from, kept on the post. */
  key: string;
  title: string;
  subtitle: string;
  slug: string;
  /** Markdown: what everyone reads. */
  body: string;
  /** Markdown below the paywall break; empty for a free post. */
  paidBody: string;
  /** The break's lock; null for a free post. */
  access: PostAccess | null;
  status: "published" | "draft";
  publishedAt: Date | null;
  cover: { src: string; alt: string } | null;
};

/** Where a subscriber stands on the platform. */
export type ImportedStatus =
  | "subscribed"
  | "unsubscribed"
  | "bounced"
  | "complained";

export type ImportedSubscriber = {
  line: number;
  email: string;
  status: ImportedStatus;
  /** Paying there (comped included): their payments stay in Stripe. */
  paid: boolean;
  /** When they subscribed there, if the file says. */
  since: Date | null;
  /** Their customer in the creator's Stripe account, if the file says. */
  stripeCustomerId: string | null;
};

const fileName = (file: NewsletterImportFile) =>
  file.name.split(/[\\/]/).pop()?.toLowerCase() ?? "";
const isCsv = (file: NewsletterImportFile) =>
  /\.(csv|tsv|txt)$/i.test(file.name);

/** An https address, or null: no script, data or http links come over. */
function httpsUrl(value: string | null | undefined) {
  const text = (value ?? "").trim();
  if (/^https:\/\/[^\s"'<>]+$/i.test(text)) return text;
  if (/^http:\/\/[^\s"'<>]+$/i.test(text)) return `https://${text.slice(7)}`;
  return null;
}

/** A slug for the post: the platform's, else from its title. */
function slugOf(value: string, title: string) {
  return slugify(value, 100) || slugify(title, 100) || "post";
}

/** Platform furniture that means nothing here: subscribe forms and buttons. */
function stripFurniture(html: string) {
  return html
    .replace(/<form\b[\s\S]*?<\/form>/gi, "")
    .replace(
      /<p\b[^>]*class="[^"]*button-wrapper[^"]*"[^>]*>[\s\S]*?<\/p>/gi,
      "",
    )
    .replace(/<div\b[^>]*class="[^"]*subscription-widget[^"]*"[^>]*>/gi, "");
}

/**
 * Where the platform marks its paywall: Substack's `paywall-jump` element,
 * Ghost's `<!--members-only-->` comment.
 */
const paywallMarker =
  /<div\b[^>]*class="[^"]*paywall-jump[^"]*"[^>]*>(?:\s*<\/div>)?|<!--\s*members-only\s*-->/i;

/** A post's HTML as its free and paid parts, as Markdown. */
function splitAtPaywall(html: string, locked: boolean) {
  const clean = stripFurniture(html);
  const at = locked ? clean.search(paywallMarker) : -1;
  if (at < 0)
    return {
      body: locked ? "" : htmlToMarkdown(clean),
      paidBody: locked ? htmlToMarkdown(clean) : "",
      marker: false,
    };
  const rest = clean.slice(at).replace(paywallMarker, "");
  return {
    body: htmlToMarkdown(clean.slice(0, at)),
    paidBody: htmlToMarkdown(rest),
    marker: true,
  };
}

/** A lock for a post the platform keeps to paid or signed-up readers. */
const lockFor = (audience: "paid" | "members" | null): PostAccess | null =>
  audience === "paid"
    ? defaultPostAccess
    : audience === "members"
      ? { rule: { email: true }, paywall: null }
      : null;

type Posts = {
  posts: ImportedPost[];
  problems: ImportProblem[];
  /** Posts the files hold, before any was skipped. */
  rows: number;
};

/** Checks a post against the editor's limits; a problem when it's over. */
function fits(post: ImportedPost, problems: ImportProblem[]) {
  if (!post.title) {
    problems.push({
      line: post.line,
      message: "No title: skipped",
      skipped: true,
    });
    return false;
  }
  if (
    post.body.length > newsletterLimits.body ||
    post.paidBody.length > newsletterLimits.body
  ) {
    problems.push({
      line: post.line,
      message: `"${post.title.slice(0, 60)}" is longer than a post can be: skipped`,
      skipped: true,
    });
    return false;
  }
  return true;
}

function trimmed(post: ImportedPost): ImportedPost {
  return {
    ...post,
    title: post.title.slice(0, newsletterLimits.title),
    subtitle: post.subtitle.slice(0, newsletterLimits.subtitle),
  };
}

/* Substack: posts.csv and posts/<post_id>.html. */

const substackPostColumns = {
  id: ["postid", "id"],
  date: ["postdate", "date", "publishedat"],
  published: ["ispublished", "published"],
  type: ["type"],
  audience: ["audience"],
  title: ["title"],
  subtitle: ["subtitle"],
} as const;

function substackPosts(files: NewsletterImportFile[]): Posts {
  const list = files.find((file) => fileName(file) === "posts.csv");
  if (!list)
    throw new NewsletterImportError(
      "No posts.csv in the export: choose the zip from Substack's Settings → Exports",
    );
  const html = new Map<string, string>();
  for (const file of files) {
    const name = fileName(file);
    if (name.endsWith(".html")) html.set(name.slice(0, -5), file.text);
  }
  const { header, rows } = parseCsv(list.text);
  const at = columns(header, substackPostColumns);
  if (at.id < 0 || at.title < 0)
    throw new NewsletterImportError(
      "posts.csv has no post_id or title column: is it Substack's export?",
    );
  const posts: ImportedPost[] = [];
  const problems: ImportProblem[] = [];
  for (const row of rows) {
    const id = cellOf(row, at.id);
    const title = cellOf(row, at.title);
    const type = cellOf(row, at.type).toLowerCase();
    if (type && type !== "newsletter") {
      problems.push({
        line: row.line,
        message: `"${title.slice(0, 60) || id}" is a ${type}, not a post: skipped`,
        skipped: true,
      });
      continue;
    }
    // "142391205.my-first-post": the id, then the slug.
    const [number = id, ...slug] = id.split(".");
    const page = html.get(id.toLowerCase()) ?? html.get(number);
    const audience = cellOf(row, at.audience).toLowerCase();
    const locked = audience.includes("paid") || audience === "founding";
    const members = audience === "only_free";
    const parts = splitAtPaywall(page ?? "", locked);
    // An untitled row is skipped (below), with that one reason.
    if (title && !page)
      problems.push({
        line: row.line,
        message: `No HTML file for "${title.slice(0, 60)}": only its title comes over`,
        skipped: false,
      });
    else if (title && locked && !parts.marker)
      problems.push({
        line: row.line,
        message: `"${title.slice(0, 60)}" has no paywall break: all of it is for paid subscribers`,
        skipped: false,
      });
    const published = at.published < 0 || readYes(cellOf(row, at.published));
    const post = trimmed({
      line: row.line,
      key: `substack:${number}`,
      title,
      subtitle: cellOf(row, at.subtitle),
      slug: slugOf(slug.join("."), title),
      body: members ? "" : parts.body,
      paidBody: members ? parts.body || parts.paidBody : parts.paidBody,
      access: lockFor(locked ? "paid" : members ? "members" : null),
      status: published ? "published" : "draft",
      publishedAt: published ? readDate(cellOf(row, at.date)) : null,
      cover: null,
    });
    if (fits(post, problems)) posts.push(post);
  }
  return { posts, problems, rows: rows.length };
}

/* Ghost: the JSON export (Settings → Migration → Export content). */

type GhostPost = {
  id?: string;
  title?: string;
  slug?: string;
  html?: string | null;
  plaintext?: string | null;
  feature_image?: string | null;
  feature_image_alt?: string | null;
  status?: string;
  visibility?: string;
  type?: string;
  published_at?: string | null;
  custom_excerpt?: string | null;
};

function ghostData(text: string) {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new NewsletterImportError("That file isn't Ghost's JSON export");
  }
  const root = parsed as {
    db?: { data?: { posts?: GhostPost[] } }[];
    data?: { posts?: GhostPost[] };
  };
  const posts = root.db?.[0]?.data?.posts ?? root.data?.posts;
  if (!Array.isArray(posts))
    throw new NewsletterImportError(
      "No posts in that file: choose the JSON from Ghost's Settings → Migration → Export",
    );
  return posts;
}

/** Ghost's own address in its export, where its images live. */
const ghostUrl = /__GHOST_URL__/g;

function ghostPosts(files: NewsletterImportFile[], siteUrl?: string): Posts {
  const file = files.find((one) => /\.json$/i.test(one.name));
  if (!file)
    throw new NewsletterImportError(
      "Choose the JSON file from Ghost's Settings → Migration → Export",
    );
  const all = ghostData(file.text);
  const posts: ImportedPost[] = [];
  const problems: ImportProblem[] = [];
  const site = httpsUrl(siteUrl)?.replace(/\/+$/, "") ?? null;
  // Without the old address its images can't be found: they're left out.
  const resolve = (text: string) =>
    site
      ? text.replace(ghostUrl, site)
      : text.replace(/<img\b[^>]*__GHOST_URL__[^>]*>/gi, "");
  let missingImages = false;
  all.forEach((item, index) => {
    const line = index + 1;
    if (item.type && item.type !== "post") return;
    const title = (item.title ?? "").trim();
    const visibility = (item.visibility ?? "public").toLowerCase();
    const locked = visibility === "paid" || visibility === "tiers";
    const members = visibility === "members";
    if (
      !site &&
      (item.html?.includes("__GHOST_URL__") ||
        item.feature_image?.includes("__GHOST_URL__"))
    )
      missingImages = true;
    const html =
      (item.html && resolve(item.html)) ||
      (item.plaintext
        ? item.plaintext
            .split(/\n{2,}/)
            .map(
              (para) =>
                `<p>${para.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")}</p>`,
            )
            .join("")
        : "");
    if (!html)
      problems.push({
        line,
        message: `"${title.slice(0, 60)}" has no HTML in the export: only its title comes over`,
        skipped: false,
      });
    const parts = splitAtPaywall(html, locked || members);
    if ((locked || members) && !parts.marker && html)
      problems.push({
        line,
        message: `"${title.slice(0, 60)}" has no public preview: all of it is for ${locked ? "paid subscribers" : "subscribers"}`,
        skipped: false,
      });
    const published = item.status === "published";
    if (item.status === "sent")
      problems.push({
        line,
        message: `"${title.slice(0, 60)}" was sent by email only: it comes over as a draft`,
        skipped: false,
      });
    const cover = httpsUrl(item.feature_image && resolve(item.feature_image));
    const post = trimmed({
      line,
      key: `ghost:${item.id ?? item.slug ?? line}`,
      title,
      subtitle: (item.custom_excerpt ?? "").trim(),
      slug: slugOf(item.slug ?? "", title),
      body: parts.body,
      paidBody: parts.paidBody,
      access: lockFor(locked ? "paid" : members ? "members" : null),
      status: published ? "published" : "draft",
      publishedAt: published ? readDate(item.published_at ?? "") : null,
      cover: cover ? { src: cover, alt: item.feature_image_alt ?? "" } : null,
    });
    if (fits(post, problems)) posts.push(post);
  });
  if (missingImages)
    problems.unshift({
      line: 0,
      message:
        "Images on your Ghost site are left out: add the site's address to bring them over",
      skipped: false,
    });
  return { posts, problems, rows: all.length };
}

/*
 * beehiiv: the posts CSV (Settings → Export data → Posts). Each row holds
 * the post's email HTML, whose own words sit in the `content-blocks` row.
 */

const beehiivPostColumns = {
  id: ["id", "postid"],
  title: ["webtitle", "title"],
  subtitle: ["websubtitle", "subtitle"],
  status: ["status"],
  audience: ["audience", "webaudiences"],
  url: ["url", "weburl"],
  html: ["contenthtml", "html", "content"],
  cover: ["thumbnailurl", "thumbnail"],
  date: ["publishdate", "publishedat", "displayedat", "createdat"],
} as const;

/** beehiiv's image host, for the export's relative thumbnails. */
const beehiivMedia = "https://media.beehiiv.com/cdn-cgi/image/quality=100/";

/**
 * The inside of the first element whose opening tag matches `opening`,
 * counting nested elements of its kind; null when there's none.
 */
function innerOf(html: string, opening: RegExp) {
  const start = opening.exec(html);
  if (!start) return null;
  const open = html.lastIndexOf("<", start.index);
  const name = /^<([a-z0-9]+)/i.exec(html.slice(open))?.[1];
  if (!name) return null;
  const from = html.indexOf(">", start.index) + 1;
  const tags = new RegExp(`<(/?)${name}\\b[^>]*>`, "gi");
  tags.lastIndex = from;
  let depth = 1;
  for (let match = tags.exec(html); match; match = tags.exec(html)) {
    depth += match[1] ? -1 : 1;
    if (depth === 0) return html.slice(from, match.index);
  }
  return html.slice(from);
}

function beehiivPosts(files: NewsletterImportFile[]): Posts | null {
  const list = files
    .filter(isCsv)
    .map((file) => parseCsv(file.text))
    .find((csv) => {
      const at = columns(csv.header, beehiivPostColumns);
      return at.title >= 0 && at.html >= 0;
    });
  if (!list) return null;
  const at = columns(list.header, beehiivPostColumns);
  const posts: ImportedPost[] = [];
  const problems: ImportProblem[] = [];
  for (const row of list.rows) {
    const title = cellOf(row, at.title);
    const url = cellOf(row, at.url);
    const audience = cellOf(row, at.audience).toLowerCase();
    // "premium", or "All paid subscribers": only paid tiers. "both" is free.
    const locked = /premium|paid/.test(audience) && !/free|both/.test(audience);
    const email = cellOf(row, at.html);
    const html = innerOf(email, /id=["']?content-blocks\b/i) ?? email;
    const parts = splitAtPaywall(html, locked);
    if (locked && !parts.marker && html)
      problems.push({
        line: row.line,
        message: `"${title.slice(0, 60)}" is for paid subscribers: all of it is locked`,
        skipped: false,
      });
    const status = cellOf(row, at.status).toLowerCase();
    const published = status === "confirmed" || status === "published";
    const thumbnail = cellOf(row, at.cover);
    const cover = httpsUrl(
      thumbnail && !/^https?:/i.test(thumbnail)
        ? `${beehiivMedia}${thumbnail.replace(/^\/+/, "")}`
        : thumbnail,
    );
    const slug = /\/p\/([^/?#]+)/.exec(url)?.[1] ?? "";
    const post = trimmed({
      line: row.line,
      key: `beehiiv:${cellOf(row, at.id) || slug || slugOf("", title)}`,
      title,
      subtitle: cellOf(row, at.subtitle),
      slug: slugOf(slug, title),
      body: parts.body,
      paidBody: parts.paidBody,
      access: lockFor(locked ? "paid" : null),
      status: published ? "published" : "draft",
      publishedAt: published ? readDate(cellOf(row, at.date)) : null,
      cover: cover ? { src: cover, alt: "" } : null,
    });
    if (fits(post, problems)) posts.push(post);
  }
  return { posts, problems, rows: list.rows.length };
}

/* Kit (and beehiiv, without the CSV): the publication's feed, saved as a file. */

function cdata(text: string) {
  return text.replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/, "$1").trim();
}
function xmlText(text: string) {
  const inner = cdata(text);
  return /^<!\[CDATA\[/.test(text.trim()) ? inner : decodeEntities(inner);
}
function tag(item: string, name: string) {
  const match = new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`, "i").exec(
    item,
  );
  return match ? xmlText(match[1] ?? "") : "";
}
function tagAttr(item: string, name: string, attr: string) {
  const match = new RegExp(`<${name}\\b[^>]*\\b${attr}="([^"]*)"`, "i").exec(
    item,
  );
  return match?.[1] ?? "";
}

function feedPosts(
  platform: NewsletterImportPlatform,
  files: NewsletterImportFile[],
): Posts {
  const file = files.find(
    (one) => /\.(xml|rss)$/i.test(one.name) || /<rss\b|<feed\b/i.test(one.text),
  );
  if (!file)
    throw new NewsletterImportError(
      platform === "beehiiv"
        ? "Choose the posts CSV from beehiiv's Settings → Export data, or your publication's RSS feed saved as a file"
        : "Kit's export has no posts: save your public posts' RSS feed as a file and choose that",
    );
  const items = [
    ...file.text.matchAll(/<(item|entry)\b[^>]*>([\s\S]*?)<\/\1>/gi),
  ].map((match) => match[2] ?? "");
  if (!items.length) throw new NewsletterImportError("No posts in that feed");
  const posts: ImportedPost[] = [];
  const problems: ImportProblem[] = [];
  items.forEach((item, index) => {
    const line = index + 1;
    const title = tag(item, "title");
    const link = tag(item, "link") || tagAttr(item, "link", "href");
    const guid = tag(item, "guid") || tag(item, "id") || link;
    const html =
      tag(item, "content:encoded") ||
      tag(item, "content") ||
      tag(item, "description") ||
      tag(item, "summary");
    const path = (() => {
      try {
        return new URL(link).pathname;
      } catch {
        return "";
      }
    })();
    const cover = httpsUrl(
      tagAttr(item, "enclosure", "url") ||
        tagAttr(item, "media:content", "url") ||
        tagAttr(item, "media:thumbnail", "url"),
    );
    const parts = splitAtPaywall(html, false);
    const post = trimmed({
      line,
      key: `${platform}:${guid || slugOf("", title)}`.slice(0, 500),
      title,
      subtitle: "",
      slug: slugOf(path.split("/").filter(Boolean).pop() ?? "", title),
      body: parts.body,
      paidBody: "",
      access: null,
      status: "published",
      publishedAt: readDate(
        tag(item, "pubDate") || tag(item, "published") || tag(item, "updated"),
      ),
      cover: cover ? { src: cover, alt: "" } : null,
    });
    if (fits(post, problems)) posts.push(post);
  });
  return { posts, problems, rows: items.length };
}

/**
 * An export's posts. Throws `NewsletterImportError` when the files aren't
 * the platform's export; each post it can't use is a problem, by line.
 */
export function parseNewsletterPosts(
  platform: NewsletterImportPlatform,
  files: NewsletterImportFile[],
  siteUrl?: string,
): Posts {
  const read =
    platform === "substack"
      ? substackPosts(files)
      : platform === "ghost"
        ? ghostPosts(files, siteUrl)
        : ((platform === "beehiiv" ? beehiivPosts(files) : null) ??
          feedPosts(platform, files));
  // A post that appears twice comes over once.
  const keys = new Set<string>();
  const posts = read.posts.filter((post) => {
    if (keys.has(post.key)) {
      read.problems.push({
        line: post.line,
        message: `"${post.title}" is the same post as an earlier one: skipped`,
        skipped: true,
      });
      return false;
    }
    keys.add(post.key);
    return true;
  });
  if (posts.length > newsletterImportLimits.posts)
    throw new NewsletterImportError(
      `That export has more than ${newsletterImportLimits.posts.toLocaleString("en-GB")} posts: import the newest first`,
    );
  return { ...read, posts };
}

/* Subscribers ------------------------------------------------------------- */

/**
 * The names each subscriber field takes, as header keys, the platform's own
 * first. Every platform's file has an address; the rest say where each
 * person stands there.
 */
const subscriberColumns = {
  email: ["email", "emailaddress", "subscriberemail"],
  since: [
    "createdat",
    "subscribedat",
    "subscriptiondate",
    "created",
    "datesubscribed",
    "signupdate",
    "startdate",
  ],
  // Substack.
  disabled: ["emaildisabled"],
  active: ["activesubscription"],
  plan: ["plan", "stripeplan", "subscriptiontype"],
  kind: ["type"],
  // Ghost.
  emails: ["subscribedtoemails"],
  comp: ["complimentaryplan"],
  // Substack's own name for it, and Ghost's and beehiiv's.
  stripe: ["stripeconnectedcustomerid", "stripecustomerid"],
  deleted: ["deletedat"],
  // beehiiv and Kit (Ghost's newer exports too).
  status: ["status", "state", "subscriberstatus"],
  tier: ["subscriptiontier", "tier", "tiers"],
} as const;

type SubscriberAt = Record<keyof typeof subscriberColumns, number>;

const freeTiers = new Set(["", "free", "none", "basic"]);

/** Where a row's person stands, or a reason they don't come over. */
function standing(
  platform: NewsletterImportPlatform,
  row: CsvRow,
  at: SubscriberAt,
): { status: ImportedStatus; paid: boolean } | { skip: string } {
  const cell = (field: keyof SubscriberAt) =>
    cellOf(row, at[field]).toLowerCase();
  if (platform === "substack") {
    // The list in the export says `active_subscription`; the older paid
    // list says `type` (paid, comp, gift); the dashboard's, `Stripe plan`.
    const paid =
      at.active >= 0
        ? readYes(cell("active"))
        : at.kind >= 0
          ? /paid|comp|gift|founding|ios/.test(cell("kind"))
          : /paid|comp|gift|founding|month|year|annual/.test(cell("plan"));
    return {
      status: readYes(cell("disabled")) ? "unsubscribed" : "subscribed",
      paid,
    };
  }
  if (platform === "ghost") {
    if (cell("deleted")) return { skip: "Deleted in Ghost" };
    // Members CSV: a comped plan, a paid tier, or a Stripe customer.
    const status = cell("status");
    const tier = cell("tier");
    const paid =
      readYes(cell("comp")) ||
      status === "paid" ||
      status === "comped" ||
      (!!tier && !freeTiers.has(tier)) ||
      (!!cell("stripe") && status !== "free");
    const emails = cell("emails");
    return {
      status: emails && !readYes(emails) ? "unsubscribed" : "subscribed",
      paid,
    };
  }
  // beehiiv and Kit say where each person stands in one column.
  const status = cell("status");
  const tier = cell("tier");
  const paid = !freeTiers.has(tier) && !tier.includes("free");
  if (!status || status === "active" || status === "subscribed")
    return { status: "subscribed", paid };
  if (/bounc|invalid|undeliverable/.test(status))
    return { status: "bounced", paid };
  if (/complain|spam/.test(status)) return { status: "complained", paid };
  if (/unsubscrib|cancel|inactive/.test(status) && !/pending/.test(status))
    return platform === "kit" && status === "inactive"
      ? { skip: "Never confirmed on Kit" }
      : { status: "unsubscribed", paid };
  if (/pending|validating|unconfirmed/.test(status))
    return {
      skip: `Never confirmed on ${newsletterImportPlatformNames[platform]}`,
    };
  return { status: "subscribed", paid };
}

/** A Stripe customer id: `cus_` and letters and digits. */
const stripeCustomerPattern = /^cus_[A-Za-z0-9]{4,}$/;

type Subscribers = {
  subscribers: ImportedSubscriber[];
  problems: ImportProblem[];
  rows: number;
};

/**
 * An export's subscribers: the first CSV among the files with an address
 * column (Substack's zip holds email_list.<name>.csv beside the posts).
 * Each address once, the first row winning.
 */
export function parseNewsletterSubscribers(
  platform: NewsletterImportPlatform,
  files: NewsletterImportFile[],
): Subscribers {
  const candidates = files.filter(isCsv).map((file) => ({
    file,
    ...parseCsv(file.text),
  }));
  const list =
    candidates.find(
      (one) =>
        /email_list|members|subscribers/i.test(fileName(one.file)) &&
        columns(one.header, subscriberColumns).email >= 0,
    ) ??
    candidates.find((one) => columns(one.header, subscriberColumns).email >= 0);
  if (!list)
    throw new NewsletterImportError(
      "No list of subscribers in that file: it needs an email column",
    );
  if (list.rows.length > newsletterImportLimits.subscribers)
    throw new NewsletterImportError(
      `That list has more than ${newsletterImportLimits.subscribers.toLocaleString("en-GB")} people: split it in two`,
    );
  const at = columns(list.header, subscriberColumns);
  const seen = new Set<string>();
  const subscribers: ImportedSubscriber[] = [];
  const problems: ImportProblem[] = [];
  for (const row of list.rows) {
    const raw = cellOf(row, at.email);
    const email = readEmail(raw);
    if (!email) {
      problems.push({
        line: row.line,
        message: raw ? "Not an email address: skipped" : "No address: skipped",
        skipped: true,
      });
      continue;
    }
    if (seen.has(email)) {
      problems.push({
        line: row.line,
        message: "The same address as an earlier row: skipped",
        skipped: true,
      });
      continue;
    }
    seen.add(email);
    const where = standing(platform, row, at);
    if ("skip" in where) {
      problems.push({
        line: row.line,
        message: `${where.skip}: skipped`,
        skipped: true,
      });
      continue;
    }
    const customer = cellOf(row, at.stripe).trim();
    const stripeCustomerId = stripeCustomerPattern.test(customer)
      ? customer
      : null;
    if (customer && !stripeCustomerId && where.paid)
      problems.push({
        line: row.line,
        message: `"${customer.slice(0, 40)}" isn't a Stripe customer id: their subscription can't move`,
        skipped: false,
      });
    subscribers.push({
      line: row.line,
      email,
      status: where.status,
      paid: where.paid,
      since: readDate(cellOf(row, at.since)),
      stripeCustomerId,
    });
  }
  return { subscribers, problems, rows: list.rows.length };
}

/** Files that aren't the platform's export, or can't be read. */
export class NewsletterImportError extends Error {
  override name = "NewsletterImportError";
}

/* Results ----------------------------------------------------------------- */

export const newsletterImportCountsSchema = z.object({
  /** Posts added, of them drafts and paid ones. */
  posts: z.number().int().default(0),
  drafts: z.number().int().default(0),
  paidPosts: z.number().int().default(0),
  /** People added to the list, of them paying there. */
  subscribers: z.number().int().default(0),
  paid: z.number().int().default(0),
  /** People added but kept off the list: they'd unsubscribed there. */
  unsubscribed: z.number().int().default(0),
  /** People added and suppressed: they'd bounced or complained there. */
  suppressed: z.number().int().default(0),
  /** Posts or people already here. */
  unchanged: z.number().int().default(0),
  skipped: z.number().int().default(0),
  /**
   * Part C3: paying subscribers' Stripe subscriptions that move here
   * (linked when they sign in), and paying subscribers whose can't.
   */
  subscriptions: z.number().int().default(0),
  unmatched: z.number().int().default(0),
});
export type NewsletterImportCounts = z.infer<
  typeof newsletterImportCountsSchema
>;
export const emptyNewsletterImportCounts = (): NewsletterImportCounts =>
  newsletterImportCountsSchema.parse({});

export const newsletterImportProblemSchema = courseImportProblemSchema;

/** One row of a dry run: what it is and what happens to it. */
export const newsletterImportRowSchema = z.object({
  line: z.number().int(),
  /** A post's title, or an address (masked for the demo's viewer). */
  label: z.string(),
  action: z.enum(["create", "unchanged", "skip"]),
  detail: z.string(),
});
export type NewsletterImportRow = z.infer<typeof newsletterImportRowSchema>;

/** A dry run: what importing would do. Nothing has been written. */
export const newsletterImportCheckSchema = z.object({
  platform: newsletterImportPlatformSchema,
  kind: newsletterImportKindSchema,
  rows: z.number().int(),
  counts: newsletterImportCountsSchema,
  sample: z.array(newsletterImportRowSchema),
  problems: z.array(newsletterImportProblemSchema),
  /** Problems past the list's cap. */
  moreProblems: z.number().int(),
  /** What applies to the whole list: billing off, paying people without a Stripe customer. */
  notes: z.array(z.string()).default([]),
});
export type NewsletterImportCheck = z.infer<typeof newsletterImportCheckSchema>;

/** An import done: what it brought. */
export const newsletterImportSchema = z.object({
  id: z.string(),
  platform: newsletterImportPlatformSchema,
  kind: newsletterImportKindSchema,
  rows: z.number().int(),
  counts: newsletterImportCountsSchema,
  createdAt: z.string(),
});
export type NewsletterImport = z.infer<typeof newsletterImportSchema>;

export const newsletterImportDoneSchema = newsletterImportSchema.extend({
  problems: z.array(newsletterImportProblemSchema),
  moreProblems: z.number().int(),
  notes: z.array(z.string()).default([]),
});
export type NewsletterImportDone = z.infer<typeof newsletterImportDoneSchema>;

export const newsletterImportListSchema = z.object({
  imports: z.array(newsletterImportSchema),
  /** Part C3: imported subscriptions, by where each stands. */
  subscriptions: subscriptionClaimCountsSchema,
});
export type NewsletterImportList = z.infer<typeof newsletterImportListSchema>;
