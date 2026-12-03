import { z } from "zod";
import { headingId } from "./handbook.js";
import { languageTag } from "./languages.js";
import { linkTermSchema } from "./link-term.js";
import { checkMarkdownLinks } from "./markdown.js";
import { mediaManifestSchema } from "./media.js";
import { isSafeUrl, pageAlternateSchema, sitePaywallSchema } from "./pages.js";
import {
  answerAccessSchema,
  pageMeterSchema,
  sealedAnswerSchema,
} from "./paywalls.js";
import { absoluteUrl, breadcrumbs, lockedPartClass } from "./seo.js";
import {
  checkShortText,
  shortMarkdownCap,
  shortTextPlain,
  textFormatSchema,
} from "./short-text.js";

// The answers library (PRD 34): one real buyer question per page, answered in
// the first lines, written by a named person, grouped by topic. Public
// addresses are /answers, /answers/<slug>, /topics/<slug> and
// /authors/<slug>; the feed is /answers/rss.xml.

export const answerLimits = {
  question: 200,
  shortAnswer: 800,
  body: 60_000,
  name: 120,
  description: 400,
  bio: 1200,
  links: 6,
  topicsPerAnswer: 6,
  related: 4,
  search: 200,
  sources: 20,
} as const;

/** The snippet reads best between these word counts. */
export const snippetWords = { min: 40, max: 60 } as const;

/** Where every answer leads when it doesn't set its own next step. */
export const defaultNextStep = {
  label: "See pricing",
  href: "/pricing",
  text: "See what each plan includes, start on the one that fits and change it any time.",
} as const;

export const answersPath = "/answers";
export const answersFeedPath = "/answers/rss.xml";
export const answerPath = (slug: string) => `/answers/${slug}`;
export const topicPath = (slug: string) => `/topics/${slug}`;
export const authorPath = (slug: string) => `/authors/${slug}`;

/** One lowercase segment: words and numbers joined by single hyphens. */
export const answerSlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(
    z
      .string()
      .min(1, "Enter an address")
      .max(100)
      .regex(
        /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
        "Use lowercase letters, numbers and single hyphens",
      ),
  );

const safeHref = z
  .string()
  .trim()
  .max(500)
  .refine(isSafeUrl, "Use a web address, a path on this site or mailto:");

export const authorLinkSchema = z.object({
  label: z.string().trim().min(1, "Name the link").max(60),
  href: safeHref.refine((value) => value !== "", "Enter an address"),
});
export type AuthorLink = z.infer<typeof authorLinkSchema>;

export const nextStepSchema = z.object({
  label: z.string().trim().min(1, "Name the button").max(60),
  href: safeHref.refine((value) => value !== "", "Enter an address"),
  text: z.string().trim().max(300),
});
export type NextStep = z.infer<typeof nextStepSchema>;

/**
 * What an answer was researched from (PRD 59). An agent's draft may link
 * only to these and to the site's own pages; the page lists them at the end.
 */
export const answerSourceSchema = z.object({
  title: z.string().trim().min(1, "Name the source").max(200),
  url: z
    .string()
    .trim()
    .max(500)
    .regex(/^https?:\/\/[^\s]+$/i, "Use a web address starting https://")
    .refine((url) => URL.canParse(url), "Use a web address starting https://"),
});
export type AnswerSource = z.infer<typeof answerSourceSchema>;
export const answerSourcesSchema = z
  .array(answerSourceSchema)
  .max(answerLimits.sources);

export const answerStatusSchema = z.enum(["draft", "published"]);
export type AnswerStatus = z.infer<typeof answerStatusSchema>;

/* Text helpers, shared by the editor, the page and the server ---------- */

export function countWords(text: string) {
  const words = text.trim().match(/\S+/g);
  return words ? words.length : 0;
}

/** Markdown down to its words: no code fences, links, images or marks. */
export function markdownText(markdown: string) {
  return (
    markdown
      .replace(/```[\s\S]*?```/g, " ")
      // A docs video line (PRD 89) is a player, not words.
      .replace(/^::video\b.*$/gm, " ")
      .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
      .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+\.)\s+/gm, "")
      .replace(/[`*_~|]/g, "")
      .replace(/\s+/g, " ")
      .trim()
  );
}

/** Minutes to read at 230 words a minute, never less than one. */
export function readingMinutes(shortAnswer: string, body: string) {
  return Math.max(
    1,
    Math.round(countWords(`${shortAnswer} ${markdownText(body)}`) / 230),
  );
}

export type OutlineItem = { id: string; text: string; depth: 2 | 3 };
/**
 * The body's ## and ### headings, in order, with the ids the page gives them.
 * Anchors come from the handbook's `headingId`, so repeats get -1, -2 like
 * GitHub and every anchor is unique.
 */
export function answerOutline(body: string): OutlineItem[] {
  const seen = new Map<string, number>();
  const items: OutlineItem[] = [];
  let fenced = false;
  for (const line of body.split("\n")) {
    if (/^\s{0,3}```/.test(line)) fenced = !fenced;
    if (fenced) continue;
    const match = /^\s{0,3}(#{2,3})\s+(.+?)\s*#*\s*$/.exec(line);
    if (!match?.[1] || !match[2]) continue;
    const text = markdownText(match[2]);
    items.push({
      id: headingId(text, seen),
      text,
      depth: match[1].length as 2 | 3,
    });
  }
  return items;
}

/** The first sentence or line of the short answer, for list rows. */
export function firstSentence(text: string, max = 180) {
  const line = text.trim().split(/\n/)[0] ?? "";
  const sentence = /^(.+?[.!?])(\s|$)/.exec(line)?.[1] ?? line;
  return sentence.length > max
    ? `${sentence.slice(0, max - 1).trimEnd()}…`
    : sentence;
}

/** Search snippets are cut at 155 characters, on a word. */
export function snippetOf(text: string, max = 155) {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max - 1).replace(/\s+\S*$/, "")}…`;
}

/* Public DTOs ---------------------------------------------------------- */

export const topicRefSchema = z.object({ slug: z.string(), name: z.string() });
export type TopicRef = z.infer<typeof topicRefSchema>;

export const authorRefSchema = z.object({
  slug: z.string(),
  name: z.string(),
  role: z.string(),
  photoUrl: z.string(),
});
export type AuthorRef = z.infer<typeof authorRefSchema>;

export const answerCardSchema = z.object({
  slug: z.string(),
  question: z.string(),
  shortAnswer: z.string(),
  topics: z.array(topicRefSchema),
  author: authorRefSchema.nullable(),
  publishedAt: z.string(),
  updatedAt: z.string(),
  readingMinutes: z.number().int(),
});
export type AnswerCard = z.infer<typeof answerCardSchema>;

export const topicCountSchema = topicRefSchema.extend({
  description: z.string(),
  // "markdown" once it's formatted (PRD 97 part B); absent, plain text.
  descriptionFormat: textFormatSchema.optional(),
  count: z.number().int(),
});
export type TopicCount = z.infer<typeof topicCountSchema>;

export const answerLibraryQuerySchema = z.object({
  q: z.string().trim().max(answerLimits.search).optional(),
  topic: z.string().trim().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});
export type AnswerLibraryQuery = z.infer<typeof answerLibraryQuerySchema>;

export const answerLibrarySchema = z.object({
  answers: z.array(answerCardSchema),
  // Every topic with published answers, and how many each has.
  topics: z.array(topicCountSchema),
  // Published answers in the whole library, before the search.
  total: z.number().int(),
});
export type AnswerLibrary = z.infer<typeof answerLibrarySchema>;

export const authorSchema = authorRefSchema.extend({
  bio: z.string(),
  // "markdown" once it's formatted (PRD 97 part B); absent, plain text.
  bioFormat: textFormatSchema.optional(),
  links: z.array(authorLinkSchema),
});
export type Author = z.infer<typeof authorSchema>;

export const answerPageSchema = z.object({
  answer: answerCardSchema.extend({
    body: z.string(),
    author: authorSchema.nullable(),
    // Its own, or the site default: never a dead end.
    nextStep: nextStepSchema,
    sources: z.array(answerSourceSchema).default([]),
    // The glossary (PRD 96): whether its explanation links terms, and the
    // terms it doesn't ("Don't link this term here").
    termLinks: z.boolean().default(true),
    termLinkSkips: z.array(z.string()).default([]),
  }),
  related: z.array(answerCardSchema),
  // Translated answers (PRD 60): the language the page is in, its address
  // in that language, and every language it's published in when there's
  // more than one. Related answers on a translation are in its language.
  language: z.string().optional(),
  path: z.string().optional(),
  alternates: z.array(pageAlternateSchema).optional(),
  // The glossary terms its explanation mentions or links (PRD 96), for its
  // term links and their cards. None on a translation.
  terms: z.array(linkTermSchema).optional(),
  // Locks on answers (PRD 94, part B): the answer has one, whoever's
  // looking, and whether it was decided for someone signed in.
  paywalled: z.boolean().optional(),
  signedIn: z.boolean().optional(),
  // Its lock didn't pass this visitor: `body` is empty, and this says what
  // it asks for, with the paywall it shows (in `paywalls`).
  sealed: sealedAnswerSchema.optional(),
  paywalls: z.array(sitePaywallSchema).optional(),
  // Free reads: where this visitor stands, when its lock allows one.
  meter: pageMeterSchema.optional(),
  // With paywalled: the site's time zone, for those dates.
  timeZone: z.string().optional(),
  // The library videos its body plays (PRD 97 part B) and the images it
  // shows (PRD 75), by id.
  media: mediaManifestSchema.optional(),
});
export type AnswerPage = z.infer<typeof answerPageSchema>;

export const topicPageSchema = z.object({
  topic: topicCountSchema,
  answers: z.array(answerCardSchema),
  // Every topic (this one included) and the library's total, for the chips.
  topics: z.array(topicCountSchema),
  total: z.number().int(),
});
export type TopicPage = z.infer<typeof topicPageSchema>;

export const authorPageSchema = z.object({
  author: authorSchema,
  answers: z.array(answerCardSchema),
  topics: z.array(topicRefSchema),
});
export type AuthorPage = z.infer<typeof authorPageSchema>;

/* Admin DTOs ----------------------------------------------------------- */

export const adminAuthorSchema = authorSchema.extend({
  id: z.string(),
  userId: z.string().nullable(),
  answers: z.number().int(),
  updatedAt: z.string(),
});
export type AdminAuthor = z.infer<typeof adminAuthorSchema>;
export const adminAuthorListSchema = z.object({
  authors: z.array(adminAuthorSchema),
});

/**
 * A schema's fields with their defaults taken off, for an update: `.partial()`
 * alone still fills a missing field with its default, so renaming an author
 * would empty their bio, role, photo and links.
 */
function withoutDefaults<Shape extends z.ZodRawShape>(shape: Shape) {
  return Object.fromEntries(
    Object.entries(shape).map(([key, field]) => [
      key,
      field instanceof z.ZodDefault ? field.removeDefault() : field,
    ]),
  ) as {
    [K in keyof Shape]: Shape[K] extends z.ZodDefault<infer Inner>
      ? Inner
      : Shape[K];
  };
}

const authorFields = z.object({
  name: z.string().trim().min(1, "Enter a name").max(answerLimits.name),
  slug: answerSlugSchema,
  role: z.string().trim().max(answerLimits.name).default(""),
  bio: z.string().trim().max(shortMarkdownCap(answerLimits.bio)).default(""),
  // Null: plain text again.
  bioFormat: textFormatSchema.nullable().optional(),
  photoUrl: safeHref.default(""),
  links: z.array(authorLinkSchema).max(answerLimits.links).default([]),
});
const checkBio = (
  value: { bio?: string; bioFormat?: string | null },
  ctx: z.RefinementCtx,
) => checkShortText(value.bio, value.bioFormat, ctx, ["bio"], answerLimits.bio);
export const authorInputSchema = authorFields.superRefine(checkBio);
export type AuthorInput = z.input<typeof authorInputSchema>;
export const authorUpdateSchema = z
  .object(withoutDefaults(authorFields.shape))
  .partial()
  .refine((value) => Object.keys(value).length > 0, "Nothing to change")
  .superRefine(checkBio);
export type AuthorUpdate = z.input<typeof authorUpdateSchema>;

export const adminTopicSchema = topicRefSchema.extend({
  id: z.string(),
  description: z.string(),
  descriptionFormat: textFormatSchema.optional(),
  answers: z.number().int(),
  published: z.number().int(),
});
export type AdminTopic = z.infer<typeof adminTopicSchema>;
export const adminTopicListSchema = z.object({
  topics: z.array(adminTopicSchema),
});

const topicFields = z.object({
  name: z.string().trim().min(1, "Enter a name").max(60),
  slug: answerSlugSchema,
  description: z
    .string()
    .trim()
    .max(shortMarkdownCap(answerLimits.description))
    .default(""),
  // Null: plain text again.
  descriptionFormat: textFormatSchema.nullable().optional(),
});
const checkDescription = (
  value: { description?: string; descriptionFormat?: string | null },
  ctx: z.RefinementCtx,
) =>
  checkShortText(
    value.description,
    value.descriptionFormat,
    ctx,
    ["description"],
    answerLimits.description,
  );
export const topicInputSchema = topicFields.superRefine(checkDescription);
export type TopicInput = z.input<typeof topicInputSchema>;
export const topicUpdateSchema = z
  .object(withoutDefaults(topicFields.shape))
  .partial()
  .refine((value) => Object.keys(value).length > 0, "Nothing to change")
  .superRefine(checkDescription);
export type TopicUpdate = z.input<typeof topicUpdateSchema>;

export const adminAnswerSummarySchema = z.object({
  id: z.string(),
  slug: z.string(),
  question: z.string(),
  status: answerStatusSchema,
  authorName: z.string().nullable(),
  topics: z.array(topicRefSchema),
  words: z.number().int(),
  publishedAt: z.string().nullable(),
  updatedAt: z.string(),
  // An agent wrote the draft and no person has edited or published it since,
  // or an agent's revision of the live answer is waiting (PRD 59).
  draftedByAgent: z.boolean().default(false),
  revisionWaiting: z.boolean().default(false),
  // A published answer not edited for contentLimits.staleAfterDays: the days
  // since. Falling: its new visitors halved against the previous 28 days.
  staleDays: z.number().int().nullable().default(null),
  falling: z.boolean().default(false),
});
export type AdminAnswerSummary = z.infer<typeof adminAnswerSummarySchema>;

/** The list's other views: agents' drafts, and answers that need a refresh. */
export const answerViewSchema = z.enum(["agent", "stale"]);
export type AnswerListView = z.infer<typeof answerViewSchema>;

export const adminAnswerListQuerySchema = z.object({
  q: z.string().trim().max(answerLimits.search).optional(),
  status: answerStatusSchema.optional(),
  show: answerViewSchema.optional(),
});
export const adminAnswerListSchema = z.object({
  answers: z.array(adminAnswerSummarySchema),
  // Before the filters and search.
  counts: z.object({
    all: z.number().int(),
    draft: z.number().int(),
    published: z.number().int(),
    agent: z.number().int(),
    stale: z.number().int(),
  }),
});
export type AdminAnswerList = z.infer<typeof adminAnswerListSchema>;

/** An agent's rewrite of a published answer (PRD 59), kept beside it. */
export const answerRevisionSchema = z.object({
  question: z.string(),
  shortAnswer: z.string(),
  body: z.string(),
  topicIds: z.array(z.string()),
  sources: z.array(answerSourceSchema),
  // What the agent says it changed, for the reviewer.
  note: z.string(),
  // The answer's updatedAt the agent read; publishing it is refused once the
  // live answer has changed since.
  baseUpdatedAt: z.string(),
  draftedAt: z.string(),
});
export type AnswerRevision = z.infer<typeof answerRevisionSchema>;

export const adminAnswerSchema = z.object({
  id: z.string(),
  slug: z.string(),
  question: z.string(),
  shortAnswer: z.string(),
  body: z.string(),
  status: answerStatusSchema,
  authorId: z.string().nullable(),
  topicIds: z.array(z.string()),
  nextStep: nextStepSchema.nullable(),
  // PRD 59's fields have defaults, so a response from before it still reads.
  sources: z.array(answerSourceSchema).default([]),
  publishedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  // When an agent wrote this draft; null once a person edits or publishes it.
  agentDraftedAt: z.string().nullable().default(null),
  // An agent's revision of the live answer, waiting for a person.
  revision: answerRevisionSchema.nullable().default(null),
  staleDays: z.number().int().nullable().default(null),
  // The glossary (PRD 96): term links in its explanation.
  termLinks: z.boolean().default(true),
  termLinkSkips: z.array(z.string()).default([]),
  // Who can read its explanation (PRD 94, part B); null is everyone. Set
  // at once, not with the draft.
  access: answerAccessSchema.nullable().default(null),
});
export type AdminAnswer = z.infer<typeof adminAnswerSchema>;

export const answerCreateSchema = z.object({
  question: z
    .string()
    .trim()
    .min(1, "Type the question")
    .max(answerLimits.question),
  slug: answerSlugSchema,
});
export type AnswerCreate = z.infer<typeof answerCreateSchema>;

export const answerUpdateSchema = z
  .object({
    question: z
      .string()
      .trim()
      .min(1, "Type the question")
      .max(answerLimits.question),
    slug: answerSlugSchema,
    shortAnswer: z.string().max(answerLimits.shortAnswer),
    body: z.string().max(answerLimits.body).superRefine(checkMarkdownLinks),
    authorId: z.string().max(200).nullable(),
    topicIds: z
      .array(z.string().max(200))
      .max(answerLimits.topicsPerAnswer)
      .refine(
        (ids) => new Set(ids).size === ids.length,
        "A topic is listed twice",
      ),
    nextStep: nextStepSchema.nullable(),
    sources: answerSourcesSchema,
    // The glossary (PRD 96): off stops its explanation linking terms.
    termLinks: z.boolean(),
    termLinkSkips: z
      .array(z.string().max(200))
      .max(200)
      .refine(
        (ids) => new Set(ids).size === ids.length,
        "A term is listed twice",
      ),
  })
  .partial()
  .extend({
    // The updatedAt the editor last loaded or saved. When the answer changed
    // since (an agent redrafted it), the save is refused with CONFLICT
    // instead of overwriting it. Left out, the save always goes.
    baseUpdatedAt: z.string().datetime({ offset: true }).optional(),
  });
export type AnswerUpdate = z.infer<typeof answerUpdateSchema>;

/** What an answer needs before it can go live. */
export function publishIssues(answer: {
  question: string;
  shortAnswer: string;
}) {
  const issues: string[] = [];
  if (!answer.question.trim()) issues.push("Type the question");
  if (!answer.shortAnswer.trim())
    issues.push("Write the short answer: it's what search results show");
  return issues;
}

/** A title, name or question as an address: "How much?" is "how-much". */
export function slugFrom(text: string, max = 80) {
  return text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, max)
    .replace(/-+$/, "");
}

/* Structured data ------------------------------------------------------ */

function personData(
  origin: string,
  author: AuthorRef & { links?: AuthorLink[] },
) {
  return {
    "@type": "Person",
    name: author.name,
    url: absoluteUrl(origin, authorPath(author.slug)),
    ...(author.role ? { jobTitle: author.role } : {}),
    ...(author.photoUrl
      ? {
          // A photo may be hosted elsewhere already.
          image: /^https?:\/\//i.test(author.photoUrl)
            ? author.photoUrl
            : absoluteUrl(origin, author.photoUrl),
        }
      : {}),
    ...(author.links?.length
      ? {
          sameAs: author.links
            .map((link) => link.href)
            .filter((href) => /^https?:\/\//i.test(href)),
        }
      : {}),
  };
}

/** Article, FAQPage and BreadcrumbList for an answer page. */
export function answerStructuredData(origin: string, page: AnswerPage) {
  const { answer } = page;
  // A translation's own address and language (PRD 60).
  const path = page.path ?? answerPath(answer.slug);
  const url = absoluteUrl(origin, path);
  const article = {
    "@context": "https://schema.org",
    "@type": "Article",
    ...(page.language ? { inLanguage: languageTag(page.language) } : {}),
    headline: answer.question.slice(0, 110),
    description: snippetOf(answer.shortAnswer),
    url,
    mainEntityOfPage: url,
    datePublished: answer.publishedAt,
    dateModified: answer.updatedAt,
    ...(answer.author ? { author: personData(origin, answer.author) } : {}),
    ...(answer.topics.length
      ? {
          articleSection: answer.topics[0]?.name,
          keywords: answer.topics.map((t) => t.name).join(", "),
        }
      : {}),
    wordCount: countWords(`${answer.shortAnswer} ${markdownText(answer.body)}`),
    // Google's markup for paywalled content (PRD 94, part B): the
    // explanation is locked, where the class says.
    ...(page.paywalled
      ? {
          isAccessibleForFree: false,
          hasPart: {
            "@type": "WebPageElement",
            isAccessibleForFree: false,
            cssSelector: `.${lockedPartClass}`,
          },
        }
      : {}),
  };
  const faq = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: [
      {
        "@type": "Question",
        name: answer.question,
        acceptedAnswer: { "@type": "Answer", text: answer.shortAnswer },
      },
    ],
  };
  const topic = answer.topics[0];
  const crumbs = breadcrumbs(origin, [
    { name: "Answers", path: answersPath },
    ...(topic ? [{ name: topic.name, path: topicPath(topic.slug) }] : []),
    { name: answer.question, path },
  ]);
  return [article, faq, crumbs];
}

/** CollectionPage and BreadcrumbList for a topic. */
export function topicStructuredData(origin: string, page: TopicPage) {
  const { topic } = page;
  return [
    {
      "@context": "https://schema.org",
      "@type": "CollectionPage",
      name: topic.name,
      description:
        shortTextPlain(topic.description, topic.descriptionFormat) || undefined,
      url: absoluteUrl(origin, topicPath(topic.slug)),
      mainEntity: {
        "@type": "ItemList",
        itemListElement: page.answers.map((answer, index) => ({
          "@type": "ListItem",
          position: index + 1,
          url: absoluteUrl(origin, answerPath(answer.slug)),
          name: answer.question,
        })),
      },
    },
    breadcrumbs(origin, [
      { name: "Answers", path: answersPath },
      { name: topic.name, path: topicPath(topic.slug) },
    ]),
  ];
}

/** ProfilePage and BreadcrumbList for an author. */
export function authorStructuredData(origin: string, page: AuthorPage) {
  const { author } = page;
  return [
    {
      "@context": "https://schema.org",
      "@type": "ProfilePage",
      url: absoluteUrl(origin, authorPath(author.slug)),
      mainEntity: {
        ...personData(origin, author),
        ...(author.bio
          ? { description: shortTextPlain(author.bio, author.bioFormat) }
          : {}),
      },
    },
    breadcrumbs(origin, [
      { name: "Answers", path: answersPath },
      { name: author.name, path: authorPath(author.slug) },
    ]),
  ];
}

/** CollectionPage for the library itself. */
export function libraryStructuredData(
  origin: string,
  library: AnswerLibrary,
  name: string,
) {
  return [
    {
      "@context": "https://schema.org",
      "@type": "CollectionPage",
      name,
      url: absoluteUrl(origin, answersPath),
      mainEntity: {
        "@type": "ItemList",
        itemListElement: library.answers.map((answer, index) => ({
          "@type": "ListItem",
          position: index + 1,
          url: absoluteUrl(origin, answerPath(answer.slug)),
          name: answer.question,
        })),
      },
    },
  ];
}
