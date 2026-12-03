import type {
  Nodes as MdNodes,
  Parents as MdParents,
  PhrasingContent as MdPhrasing,
  Root as MdRoot,
  Text as MdText,
} from "mdast";
import { z } from "zod";
import {
  answerCardSchema,
  answerLimits,
  answerSlugSchema,
  answerSourceSchema,
  answerSourcesSchema,
  answerStatusSchema,
  authorSchema,
  countWords,
  markdownText,
  nextStepSchema,
  snippetOf,
  topicRefSchema,
} from "./answers.js";
import { isDocVideoLine } from "./doc-video.js";
import { isMarkdownFormat } from "./inline-markdown.js";
import { languageTag } from "./languages.js";
import { isTranslation, type LinkTerm, linkTermSchema } from "./link-term.js";
import { checkMarkdownLinks, markdownTree } from "./markdown.js";
import { pageAlternateSchema } from "./pages.js";
import { resolvePlanTokens } from "./plan-facts.js";
import { absoluteUrl, breadcrumbs } from "./seo.js";

// The glossary (PRD 96): one term per page at /glossary/<slug>, an A–Z index
// at /glossary, and every mention of a published term across the site linked
// to its definition, with a card on hover, focus or tap. The linker below is
// pure: the server and the browser run it on the same published terms, so
// the links are in the server's HTML and hydration matches.

export const glossaryLimits = {
  name: 120,
  alias: 80,
  aliases: 10,
  shortDefinition: 600,
  body: 60_000,
  topicsPerTerm: 6,
  relatedTerms: 8,
  relatedAnswers: 6,
  sources: answerLimits.sources,
  search: 200,
  // Term links on one page, the first mention of each.
  linksPerPage: 10,
  // Terms listed on a term page beside the ones it picks.
  related: 6,
} as const;

/** The short definition reads best between these word counts. */
export const definitionWords = { min: 15, max: 45 } as const;

export const glossaryPath = "/glossary";
/**
 * A term's address, or with a language its translation's (part B):
 * `/glossary/churn-rate`, `/fr/glossary/churn-rate`.
 */
export const glossaryTermPath = (slug: string, language?: string | null) =>
  `${language ? `/${language}` : ""}${glossaryPath}/${slug}`;
/** The index's address in a language: `/glossary`, `/fr/glossary`. */
export const glossaryIndexPath = (language?: string | null) =>
  `${language ? `/${language}` : ""}${glossaryPath}`;

/**
 * Whether a site page's address is the glossary's: /glossary and every
 * address under it. A page made there before the glossary can't be seen.
 */
export const isGlossaryAddress = (slug: string) =>
  slug === "glossary" || slug.startsWith("glossary/");

/**
 * The slug a link to a term page points at, or null: `/glossary/<slug>`, or
 * a translation's `/<language>/glossary/<slug>` (part B).
 */
export function glossarySlugOf(href: string) {
  const match =
    /^(?:\/[a-z]{2,3}(?:-[a-z0-9]{2,8})?)?\/glossary\/([a-z0-9]+(?:-[a-z0-9]+)*)\/?(?:[?#].*)?$/.exec(
      href,
    );
  return match?.[1] ?? null;
}

export const glossaryStatusSchema = answerStatusSchema;
export type GlossaryStatus = z.infer<typeof glossaryStatusSchema>;

/**
 * A name or alias as the glossary compares them: whitespace collapsed,
 * lower case. "Churn  Rate" and "churn rate" are the same name.
 */
export function termKey(text: string) {
  return text.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();
}

/** The index's letters, then # for terms that start with anything else. */
export const glossaryLetters = [
  "A",
  "B",
  "C",
  "D",
  "E",
  "F",
  "G",
  "H",
  "I",
  "J",
  "K",
  "L",
  "M",
  "N",
  "O",
  "P",
  "Q",
  "R",
  "S",
  "T",
  "U",
  "V",
  "W",
  "X",
  "Y",
  "Z",
  "#",
] as const;
export type GlossaryLetter = (typeof glossaryLetters)[number];

/** The letter a term is filed under: its first letter, accents dropped. */
export function glossaryLetter(name: string): GlossaryLetter {
  const first = name
    .trim()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .charAt(0)
    .toUpperCase();
  return /^[A-Z]$/.test(first) ? (first as GlossaryLetter) : "#";
}

/** A–Z by name, ignoring case and accents, the way the index lists terms. */
export const byTermName = (a: { name: string }, b: { name: string }) =>
  a.name.localeCompare(b.name, "en", { sensitivity: "base" }) ||
  (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);

/** "What is churn rate?": the term page's FAQ question. */
export function whatIs(name: string) {
  const clean = name.trim();
  const first = clean.split(/\s+/)[0] ?? "";
  // A capital that's only the sentence's ("Churn rate") drops; an acronym
  // or a name ("MRR", "A/B test", "Stripe Checkout") keeps it.
  const sentenceCase =
    /^[A-Z][a-z]+$/.test(first) &&
    clean.slice(first.length) === clean.slice(first.length).toLowerCase();
  return `What is ${sentenceCase ? clean.charAt(0).toLowerCase() + clean.slice(1) : clean}?`;
}

const aliasSchema = z
  .string()
  .trim()
  .min(1, "An alias can't be empty")
  .max(glossaryLimits.alias);

/** Up to 10 abbreviations and synonyms, each once, ignoring case. */
export const glossaryAliasesSchema = z
  .array(aliasSchema)
  .max(glossaryLimits.aliases, `Up to ${glossaryLimits.aliases} aliases a term`)
  .refine(
    (aliases) => new Set(aliases.map(termKey)).size === aliases.length,
    "An alias is listed twice",
  );

const nameSchema = z
  .string()
  .trim()
  .min(1, "Name the term")
  .max(glossaryLimits.name);

const idList = (max: number, what: string) =>
  z
    .array(z.string().max(200))
    .max(max)
    .refine(
      (ids) => new Set(ids).size === ids.length,
      `A ${what} is listed twice`,
    );

/* What the linker reads ------------------------------------------------ */

export { isTranslation, type LinkTerm, linkTermSchema };

/** Every published term, for the editors' linkers. */
export const glossaryLinksSchema = z.object({
  terms: z.array(linkTermSchema),
});
export type GlossaryLinks = z.infer<typeof glossaryLinksSchema>;

/* Public DTOs ---------------------------------------------------------- */

export const glossaryCardSchema = z.object({
  slug: z.string(),
  name: z.string(),
  aliases: z.array(z.string()),
  shortDefinition: z.string(),
  topics: z.array(topicRefSchema),
  // First published, for the Glossary block's latest terms.
  publishedAt: z.string(),
  updatedAt: z.string(),
});
export type GlossaryCard = z.infer<typeof glossaryCardSchema>;

export const glossaryTopicCountSchema = topicRefSchema.extend({
  count: z.number().int(),
});
export type GlossaryTopicCount = z.infer<typeof glossaryTopicCountSchema>;

export const glossaryIndexQuerySchema = z.object({
  q: z.string().trim().max(glossaryLimits.search).optional(),
  topic: z.string().trim().max(100).optional(),
});
export type GlossaryIndexQuery = z.infer<typeof glossaryIndexQuerySchema>;

export const glossaryIndexSchema = z.object({
  // A–Z by name.
  terms: z.array(glossaryCardSchema),
  // Every topic with published terms, and how many each has.
  topics: z.array(glossaryTopicCountSchema),
  // Published terms in the whole glossary, before the search.
  total: z.number().int(),
  // A translated index's language (part B); none for the original.
  language: z.string().optional(),
  // Every language with translated terms, the default first, for the
  // language switcher and hreflang (part B). Empty with one language.
  alternates: z.array(pageAlternateSchema).optional(),
});
export type GlossaryIndex = z.infer<typeof glossaryIndexSchema>;

const termRefSchema = z.object({ slug: z.string(), name: z.string() });

export const glossaryTermPageSchema = z.object({
  term: glossaryCardSchema.extend({
    // Its id, so the page never links the term to itself.
    id: z.string(),
    body: z.string(),
    author: authorSchema.nullable(),
    // Its own, or the site default: never a dead end.
    nextStep: nextStepSchema,
    sources: z.array(answerSourceSchema),
    publishedAt: z.string(),
    // Terms its explanation doesn't link ("Don't link this term here").
    linkSkips: z.array(z.string()),
  }),
  // The terms it picks, then the ones its explanation mentions, then terms
  // that share a topic.
  related: z.array(glossaryCardSchema),
  answers: z.array(answerCardSchema),
  // A–Z neighbours, so the page reads on.
  previous: termRefSchema.nullable(),
  next: termRefSchema.nullable(),
  // The terms its explanation mentions or links, for its links and cards.
  terms: z.array(linkTermSchema).optional(),
  // A translation's language (part B); none for the original.
  language: z.string().optional(),
  // Every language the term is published in, the default first (part B).
  alternates: z.array(pageAlternateSchema).optional(),
});
export type GlossaryTermPage = z.infer<typeof glossaryTermPageSchema>;

/**
 * Terms that match a search: by name, alias or short definition, every word
 * somewhere. Names that start with the search come first, then names and
 * aliases that hold it, then the rest, each A–Z. The index filters with this
 * as the visitor types, and the server's ?q= uses it too.
 */
export function searchGlossary<
  T extends { name: string; aliases: string[]; shortDefinition: string },
>(terms: readonly T[], q: string | undefined): T[] {
  const query = termKey(q ?? "");
  if (!query) return [...terms];
  const words = query.split(" ").slice(0, 8);
  const scored: { term: T; rank: number }[] = [];
  for (const term of terms) {
    const names = [term.name, ...term.aliases].map(termKey);
    const text = `${names.join(" ")} ${termKey(term.shortDefinition)}`;
    if (!words.every((word) => text.includes(word))) continue;
    const rank = names.some((name) => name.startsWith(query))
      ? 0
      : names.some((name) => name.includes(query))
        ? 1
        : 2;
    scored.push({ term, rank });
  }
  return scored
    .sort((a, b) => a.rank - b.rank || byTermName(a.term, b.term))
    .map((item) => item.term);
}

/* Admin DTOs ----------------------------------------------------------- */

/** The list's other views: agents' drafts, and terms that need a refresh. */
export const glossaryViewSchema = z.enum(["agent", "stale"]);
export type GlossaryListView = z.infer<typeof glossaryViewSchema>;

export const adminGlossarySummarySchema = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  aliases: z.array(z.string()),
  status: glossaryStatusSchema,
  autoLink: z.boolean(),
  authorName: z.string().nullable(),
  topics: z.array(topicRefSchema),
  // Words in the short definition.
  words: z.number().int(),
  publishedAt: z.string().nullable(),
  updatedAt: z.string(),
  draftedByAgent: z.boolean(),
  revisionWaiting: z.boolean(),
  staleDays: z.number().int().nullable(),
  falling: z.boolean(),
});
export type AdminGlossarySummary = z.infer<typeof adminGlossarySummarySchema>;

export const adminGlossaryListQuerySchema = z.object({
  q: z.string().trim().max(glossaryLimits.search).optional(),
  status: glossaryStatusSchema.optional(),
  show: glossaryViewSchema.optional(),
  letter: z.enum(glossaryLetters).optional(),
});
export type AdminGlossaryListQuery = z.infer<
  typeof adminGlossaryListQuerySchema
>;

export const adminGlossaryListSchema = z.object({
  terms: z.array(adminGlossarySummarySchema),
  // Before the filters and search.
  counts: z.object({
    all: z.number().int(),
    draft: z.number().int(),
    published: z.number().int(),
    agent: z.number().int(),
    stale: z.number().int(),
  }),
  // The letters any term is filed under, for the letter filter.
  letters: z.array(z.enum(glossaryLetters)),
});
export type AdminGlossaryList = z.infer<typeof adminGlossaryListSchema>;

/** An agent's rewrite of a published term, kept beside it. */
export const glossaryRevisionSchema = z.object({
  name: z.string(),
  aliases: z.array(z.string()),
  shortDefinition: z.string(),
  body: z.string(),
  topicIds: z.array(z.string()),
  sources: z.array(answerSourceSchema),
  note: z.string(),
  baseUpdatedAt: z.string(),
  draftedAt: z.string(),
});
export type GlossaryRevision = z.infer<typeof glossaryRevisionSchema>;

export const adminGlossaryTermSchema = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  aliases: z.array(z.string()),
  shortDefinition: z.string(),
  body: z.string(),
  status: glossaryStatusSchema,
  autoLink: z.boolean(),
  authorId: z.string().nullable(),
  topicIds: z.array(z.string()),
  relatedTermIds: z.array(z.string()),
  relatedAnswerIds: z.array(z.string()),
  nextStep: nextStepSchema.nullable(),
  sources: z.array(answerSourceSchema),
  // Terms its own explanation doesn't link ("Don't link this term here").
  linkSkips: z.array(z.string()),
  publishedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  agentDraftedAt: z.string().nullable(),
  revision: glossaryRevisionSchema.nullable(),
  staleDays: z.number().int().nullable(),
});
export type AdminGlossaryTerm = z.infer<typeof adminGlossaryTermSchema>;

export const glossaryCreateSchema = z.object({
  name: nameSchema,
  slug: answerSlugSchema,
});
export type GlossaryCreate = z.infer<typeof glossaryCreateSchema>;

export const glossaryUpdateSchema = z
  .object({
    name: nameSchema,
    slug: answerSlugSchema,
    aliases: glossaryAliasesSchema,
    shortDefinition: z.string().max(glossaryLimits.shortDefinition),
    body: z.string().max(glossaryLimits.body).superRefine(checkMarkdownLinks),
    autoLink: z.boolean(),
    authorId: z.string().max(200).nullable(),
    topicIds: idList(glossaryLimits.topicsPerTerm, "topic"),
    relatedTermIds: idList(glossaryLimits.relatedTerms, "term"),
    relatedAnswerIds: idList(glossaryLimits.relatedAnswers, "answer"),
    nextStep: nextStepSchema.nullable(),
    sources: answerSourcesSchema,
    linkSkips: idList(200, "term"),
  })
  .partial()
  .extend({
    // The updatedAt the editor last loaded or saved; a save is refused with
    // CONFLICT when the term changed since. Left out, the save always goes.
    baseUpdatedAt: z.string().datetime({ offset: true }).optional(),
  });
export type GlossaryUpdate = z.infer<typeof glossaryUpdateSchema>;

/** What a term needs before it can go live. */
export function glossaryPublishIssues(term: {
  name: string;
  shortDefinition: string;
}) {
  const issues: string[] = [];
  if (!term.name.trim()) issues.push("Name the term");
  if (!term.shortDefinition.trim())
    issues.push(
      "Write the short definition: it's what search results and the hover card show",
    );
  return issues;
}

/** How the short definition's length reads, for the editor's count. */
export function definitionLength(text: string) {
  const words = countWords(text);
  const range = `${definitionWords.min} to ${definitionWords.max}`;
  return {
    words,
    fits: words >= definitionWords.min && words <= definitionWords.max,
    hint:
      words === 0
        ? `Aim for ${range} words`
        : words < definitionWords.min
          ? `${words} ${words === 1 ? "word" : "words"}: a little short, aim for ${range}`
          : words > definitionWords.max
            ? `${words} words: trim it to ${definitionWords.max} or fewer`
            : `${words} words`,
  };
}

/**
 * A name or alias this term would share with another, and the term that
 * owns it: each mention must link to exactly one term.
 */
export function termClash(
  term: { id?: string; name: string; aliases: string[] },
  others: readonly { id: string; name: string; aliases: string[] }[],
) {
  const owners = new Map<string, { id: string; name: string }>();
  for (const other of others) {
    if (other.id === term.id) continue;
    for (const text of [other.name, ...other.aliases])
      owners.set(termKey(text), { id: other.id, name: other.name });
  }
  for (const text of [term.name, ...term.aliases]) {
    const owner = owners.get(termKey(text));
    if (owner) return { text, owner };
  }
  return null;
}

/**
 * The refusal for a clash, naming the term that owns it. An agent is told
 * to leave the name out, since moving it is a person's call.
 */
export function termClashMessage(
  clash: { text: string; owner: { name: string } },
  { agent = false }: { agent?: boolean } = {},
) {
  if (termKey(clash.text) === termKey(clash.owner.name))
    return agent
      ? `"${clash.text}" is already a term. Redraft "${clash.owner.name}" instead, or pick another name.`
      : `"${clash.text}" is already a term. Edit "${clash.owner.name}" instead, or pick another name.`;
  return `"${clash.text}" already belongs to "${clash.owner.name}". Each name and alias links to one term, so ${agent ? "leave it out or ask a person to move it" : "remove it from one of them"}.`;
}

/** A term's views, the clicks its links earned and the pages that link to it. */
export const glossaryResultsSchema = z.object({
  days: z.number().int(),
  views: z.number().int(),
  clicks: z.number().int(),
  linkedFrom: z.array(
    z.object({
      path: z.string(),
      title: z.string(),
      kind: z.enum(["answer", "term", "doc", "page"]),
    }),
  ),
});
export type GlossaryResults = z.infer<typeof glossaryResultsSchema>;

/**
 * Glossary searches that found nothing: terms visitors expected. Visitors
 * typed them, so they're shown as their words, never followed.
 */
export const glossaryMissingSchema = z.object({
  days: z.number().int(),
  searches: z.array(
    z.object({
      q: z.string(),
      // Different visitors who searched for it.
      visitors: z.number().int(),
      lastSearchedAt: z.string(),
    }),
  ),
});
export type GlossaryMissing = z.infer<typeof glossaryMissingSchema>;

/* Agent drafts --------------------------------------------------------- */

export const glossaryDraftInputSchema = z
  .object({
    termId: z
      .string()
      .min(1)
      .max(200)
      .optional()
      .describe(
        "To redraft an existing term: its id from list_glossary_terms. Leave out to start a new one.",
      ),
    updatedAt: z
      .string()
      .datetime({ offset: true })
      .optional()
      .describe(
        "Required with termId: the updatedAt get_glossary_term returned, so a person's newer edit isn't overwritten.",
      ),
    name: nameSchema.describe(
      'The term as people say it, in sentence case: "Churn rate", "Monthly recurring revenue".',
    ),
    slug: answerSlugSchema
      .optional()
      .describe(
        "New terms only: the address after /glossary/. Made from the name when left out.",
      ),
    aliases: glossaryAliasesSchema
      .default([])
      .describe(
        'Abbreviations and synonyms, up to 10: ["MRR"]. Each must be free across the glossary.',
      ),
    shortDefinition: z
      .string()
      .trim()
      .min(1)
      .max(glossaryLimits.shortDefinition)
      .describe(
        "One or two sentences, 15 to 45 words, that define the term on their own. Search results, assistants and the hover card quote it.",
      ),
    body: z
      .string()
      .max(glossaryLimits.body)
      .superRefine(checkMarkdownLinks)
      .default("")
      .describe(
        "The explanation in Markdown, with ## sections and a formula or worked example where one helps. No raw HTML.",
      ),
    topics: z
      .array(z.string().trim().min(1).max(60))
      .max(glossaryLimits.topicsPerTerm)
      .optional()
      .describe(
        "Topic names or slugs, shared with Answers. A new name adds a topic. Left out on a redraft, the topics stay.",
      ),
    sources: answerSourcesSchema
      .default([])
      .describe(
        "What you read to write it: [{ title, url }]. Links to other sites must be one of these.",
      ),
    note: z
      .string()
      .trim()
      .max(500)
      .default("")
      .describe("For the reviewer: what you changed and why, in a sentence."),
  })
  .strict();
export type GlossaryDraftInput = z.infer<typeof glossaryDraftInputSchema>;

/** What an agent reads before drafting a term. */
export const glossaryDraftInstructions = [
  `Define the term for a buyer, in plain English: the short definition first (${definitionWords.min} to ${definitionWords.max} words, able to stand on its own), then the explanation in Markdown with ## sections and a formula or worked example where one helps.`,
  "Name it as people say it, in sentence case, and put abbreviations and synonyms in aliases. A name or alias another term has is refused: each one links to a single term.",
  "Check facts against the sources you list. Link only to addresses from list_site_pages, list_answers and list_glossary_terms, or to those sources.",
  "To redraft a term, read it with get_glossary_term and send its id and updatedAt to draft_glossary_term. A published term's redraft waits beside it as a revision.",
  "Nothing is published: a person reviews the draft in Admin → Glossary.",
].join(" ");

/* Structured data ------------------------------------------------------ */

// A translation's (part B) addresses are its language's, and it says
// which language it's in.
function definedTermSet(origin: string, name: string, language?: string) {
  return {
    "@type": "DefinedTermSet",
    name,
    url: absoluteUrl(origin, glossaryIndexPath(language)),
    ...(language ? { inLanguage: languageTag(language) } : {}),
  };
}

function definedTerm(
  origin: string,
  term: {
    slug: string;
    name: string;
    aliases: string[];
    shortDefinition: string;
  },
  language?: string,
) {
  return {
    "@type": "DefinedTerm",
    name: term.name,
    ...(term.aliases.length
      ? {
          alternateName:
            term.aliases.length === 1 ? term.aliases[0] : term.aliases,
        }
      : {}),
    description: term.shortDefinition,
    url: absoluteUrl(origin, glossaryTermPath(term.slug, language)),
    ...(language ? { inLanguage: languageTag(language) } : {}),
  };
}

/** DefinedTermSet with every term as a DefinedTerm, for the index. */
export function glossaryIndexStructuredData(
  origin: string,
  index: GlossaryIndex,
  name: string,
) {
  return [
    {
      "@context": "https://schema.org",
      ...definedTermSet(origin, name, index.language),
      hasDefinedTerm: index.terms.map((term) =>
        definedTerm(origin, term, index.language),
      ),
    },
  ];
}

/** DefinedTerm, BreadcrumbList and FAQPage ("What is …?") for a term page. */
export function glossaryTermStructuredData(
  origin: string,
  page: GlossaryTermPage,
  setName: string,
) {
  const { term, language } = page;
  const path = glossaryTermPath(term.slug, language);
  return [
    {
      "@context": "https://schema.org",
      ...definedTerm(origin, term, language),
      inDefinedTermSet: definedTermSet(origin, setName, language),
    },
    breadcrumbs(origin, [
      { name: setName, path: glossaryIndexPath(language) },
      { name: term.name, path },
    ]),
    {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: [
        {
          "@type": "Question",
          name: whatIs(term.name),
          acceptedAnswer: { "@type": "Answer", text: term.shortDefinition },
        },
      ],
    },
  ];
}

/** A term's words for search, the llms files and its share card. */
export function glossaryText(term: {
  name: string;
  aliases: string[];
  shortDefinition: string;
  body: string;
}) {
  return [
    term.name,
    term.aliases.length ? `Also known as ${term.aliases.join(", ")}` : "",
    term.shortDefinition,
    markdownText(term.body),
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** The description search results show for a term. */
export const glossaryDescription = (term: { shortDefinition: string }) =>
  snippetOf(term.shortDefinition);

/* The linker ------------------------------------------------------------ */

// Words as the linker reads them: letters, digits, marks, _ and -, joined
// by a . or @ between them, so an email or a domain is one word and
// "stripe" isn't found in stripe.com; or any other single character.
// Whitespace only separates. A name matches whole words, so "rate" isn't
// found in "rated", "pro-rate" or "rate_limit".
const wordPattern =
  /[\p{L}\p{N}\p{M}_-]+(?:[.@][\p{L}\p{N}\p{M}_-]+)*|[^\s\p{L}\p{N}\p{M}_-]/gu;
const plainAscii = /^[\x21-\x7e]*$/;

/** A word as written, in its compatibility form ("ﬁ" is "fi"). */
const normalWord = (word: string) =>
  plainAscii.test(word) ? word : word.normalize("NFKC");

/** A name or alias, split into the words a mention must have. */
type Phrase = {
  term: LinkTerm;
  // In lower case, or as written for a name in capitals.
  words: string[];
  // Whether whitespace comes before each word (the first's is unused).
  spaced: boolean[];
  // All capitals ("MRR", "B2B"): matched as written, so "arr" in a
  // sentence isn't ARR.
  exact: boolean;
  // Characters, the tie-break between two names as long in words.
  size: number;
};

/** Names and aliases word by word, in lower case: a trie. */
type PhraseNode = { next: Map<string, PhraseNode>; ends: Phrase[] };
const phraseNode = (): PhraseNode => ({ next: new Map(), ends: [] });

/**
 * Published terms ready to match: each name and alias of the terms that
 * link automatically, word by word. Build it once per set of terms and
 * share it: matching a page is one pass over its words, however many
 * terms there are.
 */
export type TermMatcher = {
  terms: readonly LinkTerm[];
  bySlug: ReadonlyMap<string, LinkTerm>;
  /** Each name and alias by termKey. */
  byKey: ReadonlyMap<string, LinkTerm>;
  root: PhraseNode;
  /** How many names and aliases it matches. */
  size: number;
};

/** "MRR", "B2B": two letters or more, all capitals. */
function inCapitals(text: string) {
  const letters = text.match(/\p{L}/gu) ?? [];
  return (
    letters.length >= 2 &&
    letters.every((letter) => letter === letter.toUpperCase()) &&
    letters.some((letter) => letter !== letter.toLowerCase())
  );
}

function phraseOf(text: string, term: LinkTerm): Phrase | null {
  const exact = inCapitals(text);
  const words: string[] = [];
  const spaced: boolean[] = [];
  let end = 0;
  for (const match of text.matchAll(wordPattern)) {
    const word = normalWord(match[0]);
    words.push(exact ? word : word.toLowerCase());
    spaced.push(match.index > end);
    end = match.index + match[0].length;
  }
  if (!words.length) return null;
  return { term, words, spaced, exact, size: text.trim().length };
}

export function termMatcher(terms: readonly LinkTerm[]): TermMatcher {
  const bySlug = new Map<string, LinkTerm>();
  const byKey = new Map<string, LinkTerm>();
  const root = phraseNode();
  let size = 0;
  for (const term of terms) {
    bySlug.set(term.slug, term);
    if (!term.autoLink) continue;
    for (const text of [term.name, ...term.aliases]) {
      const key = termKey(text);
      // One letter is never a term worth linking.
      if (key.length < 2 || byKey.has(key)) continue;
      byKey.set(key, term);
      // Patterns come from the name as written, so a name whose lower
      // case is longer ("İstanbul") still finds itself.
      const phrase = phraseOf(text, term);
      if (!phrase) continue;
      let node = root;
      for (const word of phrase.words) {
        const key = word.toLowerCase();
        let next = node.next.get(key);
        if (!next) {
          next = phraseNode();
          node.next.set(key, next);
        }
        node = next;
      }
      node.ends.push(phrase);
      node.ends.sort((a, b) => b.size - a.size);
      size += 1;
    }
  }
  return { terms, bySlug, byKey, root, size };
}

/** A word in the text: where it is, as written and in lower case. */
type Words = {
  start: number[];
  end: number[];
  normal: string[];
  lower: string[];
  spaced: boolean[];
};

function wordsOf(text: string): Words {
  const words: Words = {
    start: [],
    end: [],
    normal: [],
    lower: [],
    spaced: [],
  };
  let end = 0;
  for (const match of text.matchAll(wordPattern)) {
    const normal = normalWord(match[0]);
    words.start.push(match.index);
    words.end.push(match.index + match[0].length);
    words.normal.push(normal);
    words.lower.push(normal.toLowerCase());
    words.spaced.push(match.index > end);
    end = match.index + match[0].length;
  }
  return words;
}

/** The word, or its plural ("rates", "businesses"), when it ends a name. */
const sameWord = (word: string, wanted: string, last: boolean) =>
  word === wanted ||
  (last &&
    word.length > wanted.length &&
    word.startsWith(wanted) &&
    (word.length === wanted.length + 1
      ? word.endsWith("s")
      : word.length === wanted.length + 2 && word.endsWith("es")));

/** Whether a phrase the trie reached at word i keeps its spacing and case. */
function fits(phrase: Phrase, words: Words, i: number) {
  const count = phrase.words.length;
  for (let k = 1; k < count; k++)
    if (words.spaced[i + k] !== phrase.spaced[k]) return false;
  if (!phrase.exact) return true;
  for (let k = 0; k < count; k++)
    if (
      !sameWord(
        words.normal[i + k] as string,
        phrase.words[k] as string,
        k === count - 1,
      )
    )
      return false;
  return true;
}

/** The longest name or alias that starts at word i, and the word after it. */
function phraseAt(matcher: TermMatcher, words: Words, i: number) {
  let node = matcher.root;
  let best: Phrase | null = null;
  let next = -1;
  const ending = (key: string, k: number) => {
    for (const phrase of node.next.get(key)?.ends ?? []) {
      if (!fits(phrase, words, i)) continue;
      // Deeper is more words; at the same depth, more characters.
      if (
        !best ||
        phrase.words.length > best.words.length ||
        (phrase.words.length === best.words.length && phrase.size > best.size)
      ) {
        best = phrase;
        next = k + 1;
      }
      return;
    }
  };
  for (let k = i; k < words.lower.length; k++) {
    const word = words.lower[k] as string;
    // As a name's last word: itself, or its plural.
    ending(word, k);
    if (word.length > 2 && word.endsWith("s")) {
      ending(word.slice(0, -1), k);
      if (word.endsWith("es")) ending(word.slice(0, -2), k);
    }
    const deeper = node.next.get(word);
    if (!deeper) break;
    node = deeper;
  }
  return best ? { phrase: best as Phrase, next } : null;
}

/**
 * Every mention in a text, in order: at each word the longest name or
 * alias that starts there wins ("churn rate" over "churn"), and the words
 * it takes can't start another. `visit` returns false to stop.
 */
function scanTerms(
  text: string,
  matcher: TermMatcher,
  visit: (start: number, end: number, term: LinkTerm) => boolean,
) {
  if (!matcher.size || !text) return;
  const words = wordsOf(text);
  for (let i = 0; i < words.start.length; ) {
    const word = words.lower[i] as string;
    const found =
      matcher.root.next.has(word) || word.endsWith("s")
        ? phraseAt(matcher, words, i)
        : null;
    if (!found) {
      i += 1;
      continue;
    }
    const start = words.start[i] as number;
    const end = words.end[found.next - 1] as number;
    if (!visit(start, end, found.phrase.term)) return;
    i = found.next;
  }
}

/** What has been linked on the page so far, and what may still be. */
export type TermLinkState = {
  linked: Set<string>;
  skip: Set<string>;
  only: Set<string> | null;
  max: number;
  count: number;
};

export function termLinkState({
  max = glossaryLimits.linksPerPage,
  skip = [],
  current = null,
  only = null,
}: {
  /** Links on the page at most. */
  max?: number;
  /** Term ids not to link here. */
  skip?: Iterable<string>;
  /** The term whose own page this is: never linked to itself. */
  current?: string | null;
  /** Link only these term ids (a block the page plan already counted). */
  only?: Iterable<string> | null;
} = {}): TermLinkState {
  const skipped = new Set(skip);
  if (current) skipped.add(current);
  return {
    linked: new Set(),
    skip: skipped,
    only: only ? new Set(only) : null,
    max,
    count: 0,
  };
}

/** Text, or a mention to link: its words as written, and its term. */
export type TermSegment = string | { text: string; term: LinkTerm };

/**
 * The text cut into plain runs and term mentions. Whole words; capitals
 * only for names in capitals, otherwise any case; a plural s or es on the
 * last word counts; the longest name wins ("churn rate" over "churn");
 * aliases count; only a term's first mention on the page links; a page
 * holds at most `max` links. The text is kept exactly, case and all.
 */
export function linkTerms(
  text: string,
  matcher: TermMatcher,
  state: TermLinkState = termLinkState(),
): TermSegment[] {
  if (!matcher.size || !text || state.count >= state.max) return [text];
  const out: TermSegment[] = [];
  let last = 0;
  scanTerms(text, matcher, (start, end, term) => {
    if (
      state.linked.has(term.id) ||
      state.skip.has(term.id) ||
      (state.only && !state.only.has(term.id))
    )
      return true;
    state.linked.add(term.id);
    state.count += 1;
    if (start > last) out.push(text.slice(last, start));
    out.push({ text: text.slice(start, end), term });
    last = end;
    return state.count < state.max;
  });
  if (out.length === 0) return [text];
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/** Whether any segment is a link. */
export const hasTermLinks = (segments: readonly TermSegment[]) =>
  segments.some((segment) => typeof segment !== "string");

/* Markdown --------------------------------------------------------------- */

/**
 * Markdown as the site renders it (GitHub's tables, lists and autolinks),
 * parsed into the syntax tree the linker walks. The answers, docs and
 * Article renderers parse with the same extensions.
 */
export function parseMarkdown(markdown: string): MdRoot {
  return markdownTree(markdown);
}

// Never linked: headings, links, images, code, raw HTML and definitions.
const markdownSkip: ReadonlySet<string> = new Set([
  "heading",
  "link",
  "linkReference",
  "image",
  "imageReference",
  "inlineCode",
  "code",
  "html",
  "definition",
  "footnoteDefinition",
  "yaml",
]);

/**
 * The text a Markdown tree's linker reads, in document order, and the term
 * pages it links to by hand. One walk for the renderer, the page plan and
 * the server, so they agree on every mention. A docs ::video line is never
 * linked.
 */
function markdownTermParts(tree: MdRoot, source?: string) {
  const definitions = new Map<string, string>();
  const collect = (node: MdNodes) => {
    if (node.type === "definition")
      definitions.set(node.identifier.toLowerCase(), node.url);
    if ("children" in node) for (const child of node.children) collect(child);
  };
  collect(tree);
  const texts: { node: MdText; parent: MdParents }[] = [];
  const linked: string[] = [];
  const walk = (node: MdNodes, parent: MdParents | null) => {
    if (node.type === "link") linked.push(node.url);
    else if (node.type === "linkReference") {
      const url = definitions.get(node.identifier.toLowerCase());
      if (url) linked.push(url);
    }
    if (node.type === "text") {
      if (parent) texts.push({ node, parent });
      return;
    }
    if (markdownSkip.has(node.type) || !("children" in node)) return;
    if (
      node.type === "paragraph" &&
      parent?.type === "root" &&
      source !== undefined &&
      node.position &&
      isDocVideoLine(
        source
          .slice(node.position.start.offset, node.position.end.offset)
          .trim(),
      )
    )
      return;
    for (const child of node.children) walk(child, node);
  };
  walk(tree, null);
  return {
    texts,
    slugs: linked.flatMap((url) => {
      const slug = glossarySlugOf(url);
      return slug ? [slug] : [];
    }),
  };
}

/** Glossary slugs a Markdown body links to by hand. */
export function markdownTermLinks(markdown: string) {
  return new Set(markdownTermParts(parseMarkdown(markdown), markdown).slugs);
}

/**
 * Links the first mention of each term in a Markdown tree, in document
 * order, outside headings, links, images and code. A link the writer made
 * to a term page counts as that term's mention. Added links carry
 * `data-term` with the slug, for the definition card. Returns the ids of
 * the terms it linked.
 */
export function linkTermsInMarkdown(
  tree: MdRoot,
  matcher: TermMatcher,
  state: TermLinkState = termLinkState(),
  source?: string,
) {
  const parts = markdownTermParts(tree, source);
  for (const slug of parts.slugs) {
    const term = matcher.bySlug.get(slug);
    if (term) state.linked.add(term.id);
  }
  const found: string[] = [];
  for (const { node, parent } of parts.texts) {
    if (state.count >= state.max) break;
    const segments = linkTerms(node.value, matcher, state);
    if (!hasTermLinks(segments)) continue;
    const replaced = segments.map((segment): MdPhrasing => {
      if (typeof segment === "string") return { type: "text", value: segment };
      found.push(segment.term.id);
      return {
        type: "link",
        url: glossaryTermPath(segment.term.slug, segment.term.language),
        title: null,
        data: { hProperties: { dataTerm: segment.term.slug } },
        children: [{ type: "text", value: segment.text }],
      };
    });
    const at = (parent.children as MdNodes[]).indexOf(node);
    if (at >= 0) (parent.children as MdNodes[]).splice(at, 1, ...replaced);
  }
  return found;
}

/**
 * The ids of the terms a Markdown body links as the site renders it: those
 * it links by hand, and with `auto` the first mention of each other term.
 */
export function markdownLinkedTerms(
  markdown: string,
  matcher: TermMatcher,
  {
    auto = true,
    state = termLinkState(),
  }: { auto?: boolean; state?: TermLinkState } = {},
) {
  const tree = parseMarkdown(markdown);
  const ids = new Set<string>();
  for (const slug of markdownTermParts(tree, markdown).slugs) {
    const term = matcher.bySlug.get(slug);
    if (term) ids.add(term.id);
  }
  if (auto)
    for (const id of linkTermsInMarkdown(tree, matcher, state, markdown))
      ids.add(id);
  return ids;
}

/**
 * Every term a Markdown body could link or links by hand: what a page with
 * it needs of the glossary. More than it links (no page cap, no first
 * mention only), never less.
 */
function markdownTermsInto(
  markdown: string,
  matcher: TermMatcher,
  into: Set<string>,
) {
  const parts = markdownTermParts(parseMarkdown(markdown), markdown);
  for (const slug of parts.slugs) {
    const term = matcher.bySlug.get(slug);
    if (term) into.add(term.id);
  }
  for (const { node } of parts.texts)
    scanTerms(node.value, matcher, (_start, _end, term) => {
      into.add(term.id);
      return true;
    });
}

/* Site pages ------------------------------------------------------------- */

/** A page node, as Craft.js serialises it, as far as the plan reads. */
export type TermPlanNode = {
  type: { resolvedName: string } | string;
  props: Record<string, unknown>;
  nodes: string[];
  linkedNodes?: Record<string, string>;
  hidden?: boolean;
};

/** The page settings that turn term links off (on the page's root). */
export type PageTermLinkSettings = {
  /** False turns term links off on the whole page. */
  termLinks?: boolean;
  /** Term ids this page doesn't link ("Don't link this term here"). */
  termLinkSkips?: string[];
};

/** The page's term link settings, read from its root's props. */
export function pageTermLinkSettings(
  props: Record<string, unknown> | undefined,
): PageTermLinkSettings {
  const skips = props?.termLinkSkips;
  return {
    termLinks: props?.termLinks !== false,
    termLinkSkips: Array.isArray(skips)
      ? skips.filter((id): id is string => typeof id === "string")
      : [],
  };
}

/** Text tags that are body text the linker may touch. */
const bodyTags = new Set(["p", "span", "li", "blockquote", "figcaption"]);

/**
 * The page's linkable text in reading order: Text blocks set as body text
 * with no effect, and Article blocks' Markdown. Headings, labels, hidden
 * layers and anything inside a link box are left out.
 */
function pageTermUnits(nodes: Record<string, TermPlanNode>) {
  const units: (
    | { id: string; text: string }
    | { id: string; markdown: string }
  )[] = [];
  const nameOf = (node: TermPlanNode) =>
    typeof node.type === "string" ? node.type : node.type.resolvedName;
  const visit = (id: string, depth: number) => {
    const node = nodes[id];
    if (!node || node.hidden || depth > 64) return;
    const name = nameOf(node);
    const props = node.props ?? {};
    // A box that is itself a link: its text is already inside a link.
    if (id !== "ROOT" && typeof props.href === "string") return;
    if (name === "Text") {
      const tag = typeof props.tag === "string" ? props.tag : "p";
      // Formatted text (bold, links of its own) isn't linked: its words
      // aren't the text as stored.
      if (
        bodyTags.has(tag) &&
        !props.effect &&
        !isMarkdownFormat(props.format) &&
        typeof props.text === "string"
      )
        units.push({ id, text: resolvePlanTokens(props.text) });
    } else if (name === "Article" && typeof props.markdown === "string")
      units.push({ id, markdown: resolvePlanTokens(props.markdown) });
    for (const child of node.nodes ?? []) visit(child, depth + 1);
    for (const child of Object.values(node.linkedNodes ?? {}))
      visit(child, depth + 1);
  };
  visit("ROOT", 0);
  return units;
}

/**
 * Which mentions on a site page link, decided once for the whole page in
 * reading order, so the first mention wins and the page's cap holds across
 * blocks. Text blocks get their segments; an Article gets the terms it may
 * link, which its Markdown renderer then links at their first mention,
 * from the same tree walk.
 */
export function pageTermPlan(
  nodes: Record<string, TermPlanNode>,
  matcher: TermMatcher,
  settings: PageTermLinkSettings = pageTermLinkSettings(nodes.ROOT?.props),
) {
  const text = new Map<string, TermSegment[]>();
  const markdown = new Map<string, string[]>();
  if (settings.termLinks === false || matcher.terms.length === 0)
    return { text, markdown };
  const state = termLinkState({ skip: settings.termLinkSkips ?? [] });
  for (const unit of pageTermUnits(nodes)) {
    if (state.count >= state.max) break;
    if ("text" in unit) {
      const segments = linkTerms(unit.text, matcher, state);
      if (hasTermLinks(segments)) text.set(unit.id, segments);
    } else {
      const found = linkTermsInMarkdown(
        parseMarkdown(unit.markdown),
        matcher,
        state,
        unit.markdown,
      );
      if (found.length) markdown.set(unit.id, found);
    }
  }
  return { text, markdown };
}
export type PageTermPlan = ReturnType<typeof pageTermPlan>;

/**
 * The terms some text needs from the glossary: every term its mentions or
 * its links to term pages reach, with what the definition card shows. The
 * server sends a page these instead of the whole glossary. They're more
 * than it links but never fewer, and a mention a longer name took is in
 * them too, so these terms alone link exactly what all of them would.
 */
export function termsMentioned(
  matcher: TermMatcher,
  content: {
    texts?: readonly string[];
    markdown?: readonly string[];
    pages?: readonly Record<string, TermPlanNode>[];
  },
): LinkTerm[] {
  const ids = new Set<string>();
  const scan = (text: string) =>
    scanTerms(text, matcher, (_start, _end, term) => {
      ids.add(term.id);
      return true;
    });
  for (const text of content.texts ?? []) scan(text);
  for (const body of content.markdown ?? [])
    markdownTermsInto(body, matcher, ids);
  for (const nodes of content.pages ?? [])
    for (const unit of pageTermUnits(nodes))
      if ("text" in unit) scan(unit.text);
      else markdownTermsInto(unit.markdown, matcher, ids);
  return matcher.terms.filter((term) => ids.has(term.id));
}
