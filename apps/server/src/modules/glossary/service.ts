import { randomUUID } from "node:crypto";
import {
  type AdminGlossaryList,
  type AdminGlossaryListQuery,
  type AdminGlossarySummary,
  type AdminGlossaryTerm,
  type AnswerCard,
  byTermName,
  contentLimits,
  countWords,
  dateInZone,
  dayNumber,
  defaultNextStep,
  defaultSiteLanguages,
  type GlossaryCard,
  type GlossaryCreate,
  type GlossaryDraftInput,
  type GlossaryIndex,
  type GlossaryIndexQuery,
  type GlossaryMissing,
  type GlossaryPagePreview,
  type GlossaryResults,
  type GlossaryStatus,
  type GlossaryTermPage,
  type GlossaryToday,
  type GlossaryUpdate,
  glossaryDescription,
  glossaryIndexPath,
  glossaryLetter,
  glossaryLetters,
  glossaryLimits,
  glossaryPath,
  glossaryPublishIssues,
  glossaryTermPath,
  glossaryText,
  hreflangLinks,
  isMarkdownFormat,
  type LinkTerm,
  markdownLinkedTerms,
  markdownTermLinks,
  markdownText,
  type NextStep,
  type PageAlternate,
  pageTermPlan,
  pageText,
  readingMinutes,
  type SiteLanguagesInput,
  type SiteTerm,
  searchGlossary,
  slugFrom,
  slugFromPath,
  type TermMatcher,
  type TermPlanNode,
  templateAnswers,
  templateGlossary,
  termClash,
  termClashMessage,
  termKey,
  termLinkState,
  termMatcher,
  termOfTheDay,
  termsMentioned,
  toolPagePath,
  toolPages,
} from "@repo/contracts";
import {
  and,
  asc,
  type Database,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  ne,
  or,
  schema,
  sql,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import { fallingPaths } from "../analytics/metrics.js";
import type { SeoEntry } from "../seo/files.js";
import { conflict, nameTaken, pgError } from "./errors.js";
import { createGlossaryTranslations } from "./translations.js";

const dayMs = 24 * 60 * 60 * 1000;

const {
  glossaryTerms,
  glossaryNames,
  glossaryTermTopics,
  glossaryRelatedTerms,
  glossaryRelatedAnswers,
  glossaryRedirects,
  topics,
  authors,
  answers,
  answerTopics,
  answerTranslations,
  analyticsEvents,
  auditLog,
} = schema;

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
export type GlossaryTransaction = Transaction;
/** The editor's write rules, inside a transaction (`glossary.transaction`). */
export type GlossaryWriteRules = {
  claimNames: (id: string, name: string, aliases: string[]) => Promise<void>;
  topicIdsFor: (names: string[]) => Promise<string[]>;
  fileUnder: (termId: string, ids: string[]) => Promise<void>;
};
type TermRow = typeof glossaryTerms.$inferSelect;
type AuthorRow = typeof authors.$inferSelect;
type AnswerRow = typeof answers.$inferSelect;

/** Where else terms are mentioned, for "Linked from" on a term's results. */
export type GlossaryLinkSources = {
  /** Published site pages, with their trees. */
  pages?: () => Promise<
    { path: string; title: string; content: Record<string, TermPlanNode> }[]
  >;
  /** The public docs, with their Markdown. */
  docs?: () => Promise<{ path: string; title: string; markdown: string }[]>;
};

const notFound = () =>
  new HTTPException(404, { message: "That term doesn't exist" });

async function guarded<T>(work: () => Promise<T>) {
  try {
    return await work();
  } catch (error) {
    const { code, constraint } = pgError(error) ?? {};
    if (code === "23505" && constraint === "glossary_terms_slug_unique")
      throw new HTTPException(409, {
        message: "Another term already uses that address",
        cause: { code: "SLUG_TAKEN" },
      });
    // Two saves raced for the same name: the other one won.
    if (code === "23505" && constraint === "glossary_names_pkey")
      throw nameTaken(
        "Another term took one of these names or aliases a moment ago. Reload to see which.",
      );
    if (code === "23503")
      throw new HTTPException(400, {
        message: "That author, topic, term or answer doesn't exist any more",
      });
    throw error;
  }
}

const iso = (date: Date) => date.toISOString();

/** What the linker and the definition card read of a term. */
const linkColumns = {
  id: glossaryTerms.id,
  slug: glossaryTerms.slug,
  name: glossaryTerms.name,
  aliases: glossaryTerms.aliases,
  shortDefinition: glossaryTerms.shortDefinition,
  autoLink: glossaryTerms.autoLink,
};

/** What a term's card shows, in the index and under related terms. */
const cardColumns = {
  id: glossaryTerms.id,
  slug: glossaryTerms.slug,
  name: glossaryTerms.name,
  aliases: glossaryTerms.aliases,
  shortDefinition: glossaryTerms.shortDefinition,
  publishedAt: glossaryTerms.publishedAt,
  updatedAt: glossaryTerms.updatedAt,
};
type CardRow = Pick<TermRow, keyof typeof cardColumns>;

/** A term as the linker reads it. */
const linkTermOf = (row: TermRow): LinkTerm => ({
  id: row.id,
  slug: row.slug,
  name: row.name,
  aliases: row.aliases,
  shortDefinition: row.shortDefinition,
  autoLink: row.autoLink,
});

/** Content whose terms a page needs (termsMentioned). */
export type TermContent = {
  texts?: readonly string[];
  markdown?: readonly string[];
  /** Site page trees as stored (PageContent). */
  pages?: readonly unknown[];
};

// A search a visitor typed, safe to show an admin and an agent: letters,
// digits, spaces and a little punctuation, up to 60 characters. Emails and
// phone numbers are someone's details, not terms, and are left out.
const safeSearch = /^[\p{L}\p{N}\p{M}][\p{L}\p{N}\p{M} '’&+./-]{1,59}$/u;
const looksPersonal = (q: string) =>
  q.includes("@") || (q.match(/\d/g) ?? []).length >= 6;

export function createGlossary(
  db: Database,
  {
    now = () => new Date(),
    linksTtl = 30_000,
    sources = {},
    languages = async () => defaultSiteLanguages,
  }: {
    now?: () => Date;
    /** How long the published terms the linker reads are kept. */
    linksTtl?: number;
    sources?: GlossaryLinkSources;
    /** The site's languages, from Site settings, for translations. */
    languages?: () => Promise<SiteLanguagesInput>;
  } = {},
) {
  const published = eq(glossaryTerms.status, "published");

  /* The linker's terms, cached ------------------------------------------ */

  type Linker = { terms: LinkTerm[]; matcher: TermMatcher };
  // One per language: "" is the original's.
  const caches = new Map<string, { at: number; read: Promise<Linker> }>();
  async function readLinker(language: string | null): Promise<Linker> {
    const terms = (
      language
        ? (await translations.live(language)).map(
            ({ id, slug, name, aliases, shortDefinition, autoLink }) => ({
              id,
              slug,
              name,
              aliases,
              shortDefinition,
              autoLink,
              language,
            }),
          )
        : await db.select(linkColumns).from(glossaryTerms).where(published)
    ).sort(byTermName);
    return { terms, matcher: termMatcher(terms) };
  }
  /**
   * Every published term A–Z and the matcher built from them, read at most
   * once every `linksTtl`: the matcher is built once per version of the
   * terms, not per page. With a language, the terms translated into it
   * (part B), in their translated words.
   */
  function linkerCached(language: string | null = null) {
    const key = language ?? "";
    let current = caches.get(key);
    if (!current || Date.now() - current.at > linksTtl) {
      current = { at: Date.now(), read: readLinker(language) };
      caches.set(key, current);
    }
    const held = current;
    held.read.catch(() => {
      if (caches.get(key) === held) caches.delete(key);
    });
    return held.read;
  }
  /** Forgets the cached terms, after a change visitors see. */
  const forget = () => {
    caches.clear();
  };
  // Translations into the site's other languages (part B).
  const translations = createGlossaryTranslations(db, {
    languages,
    now,
    changed: forget,
  });
  /** The default language's address and each language's, for hreflang. */
  function alternatesOf(
    path: (language: string | null) => string,
    defaultLanguage: string,
    codes: readonly string[],
  ): PageAlternate[] {
    if (codes.length === 0) return [];
    return [
      { language: defaultLanguage, path: path(null), isDefault: true },
      ...codes.map((language) => ({
        language,
        path: path(language),
        isDefault: false,
      })),
    ];
  }

  /* Reads ----------------------------------------------------------------- */

  async function findTerm(id: string) {
    const [row] = await db
      .select()
      .from(glossaryTerms)
      .where(eq(glossaryTerms.id, id));
    if (!row) throw notFound();
    return row;
  }

  /** Each term's topics, in the writer's order. */
  async function topicsOf(ids: string[]) {
    const byTerm = new Map<string, { slug: string; name: string }[]>();
    if (ids.length === 0) return byTerm;
    const links = await db
      .select({
        termId: glossaryTermTopics.termId,
        slug: topics.slug,
        name: topics.name,
      })
      .from(glossaryTermTopics)
      .innerJoin(topics, eq(glossaryTermTopics.topicId, topics.id))
      .where(inArray(glossaryTermTopics.termId, ids))
      .orderBy(asc(glossaryTermTopics.position), asc(topics.name));
    for (const { termId, slug, name } of links)
      byTerm.set(termId, [...(byTerm.get(termId) ?? []), { slug, name }]);
    return byTerm;
  }

  async function cardsFor(rows: CardRow[]): Promise<GlossaryCard[]> {
    const byTerm = await topicsOf(rows.map((row) => row.id));
    return rows.map((row) => ({
      slug: row.slug,
      name: row.name,
      aliases: row.aliases,
      shortDefinition: row.shortDefinition,
      topics: byTerm.get(row.id) ?? [],
      publishedAt: iso(row.publishedAt ?? row.updatedAt),
      updatedAt: iso(row.updatedAt),
    }));
  }

  /**
   * Answers with a published translation into a language, in its words,
   * the order kept: what a translated term page lists (part B).
   */
  async function translatedAnswers(rows: AnswerRow[], language: string) {
    if (rows.length === 0) return [];
    const copies = await db
      .select({
        answerId: answerTranslations.answerId,
        words: answerTranslations.published,
      })
      .from(answerTranslations)
      .where(
        and(
          eq(answerTranslations.language, language),
          isNotNull(answerTranslations.publishedAt),
          inArray(
            answerTranslations.answerId,
            rows.map((row) => row.id),
          ),
        ),
      );
    const byAnswer = new Map(copies.map((copy) => [copy.answerId, copy.words]));
    return rows.flatMap((row) => {
      const words = byAnswer.get(row.id);
      return words ? [{ ...row, ...words }] : [];
    });
  }

  /** Answers as the term page lists them, in the order given. */
  async function answerCards(rows: AnswerRow[]): Promise<AnswerCard[]> {
    if (rows.length === 0) return [];
    const ids = rows.map((row) => row.id);
    const authorIds = [
      ...new Set(rows.map((row) => row.authorId).filter(Boolean)),
    ] as string[];
    const [links, people] = await Promise.all([
      db
        .select({
          answerId: answerTopics.answerId,
          slug: topics.slug,
          name: topics.name,
        })
        .from(answerTopics)
        .innerJoin(topics, eq(answerTopics.topicId, topics.id))
        .where(inArray(answerTopics.answerId, ids))
        .orderBy(asc(answerTopics.position), asc(topics.name)),
      authorIds.length
        ? db.select().from(authors).where(inArray(authors.id, authorIds))
        : Promise.resolve([] as AuthorRow[]),
    ]);
    const byId = new Map(people.map((person) => [person.id, person]));
    const topicsOfAnswer = new Map<string, { slug: string; name: string }[]>();
    for (const { answerId, slug, name } of links)
      topicsOfAnswer.set(answerId, [
        ...(topicsOfAnswer.get(answerId) ?? []),
        { slug, name },
      ]);
    return rows.map((row) => {
      const author = row.authorId ? byId.get(row.authorId) : undefined;
      return {
        slug: row.slug,
        question: row.question,
        shortAnswer: row.shortAnswer,
        topics: topicsOfAnswer.get(row.id) ?? [],
        author: author
          ? {
              slug: author.slug,
              name: author.name,
              role: author.role,
              photoUrl: author.photoUrl,
            }
          : null,
        publishedAt: iso(row.publishedAt ?? row.createdAt),
        updatedAt: iso(row.updatedAt),
        readingMinutes: readingMinutes(row.shortAnswer, row.body),
      };
    });
  }

  /**
   * Days since a published term last changed, when that's past
   * contentLimits.staleAfterDays (the content report's rule, PRD 38).
   */
  function staleDays(
    row: Pick<TermRow, "status" | "updatedAt" | "publishedAt">,
  ) {
    if (row.status !== "published") return null;
    const changed = Math.max(
      row.updatedAt.getTime(),
      row.publishedAt?.getTime() ?? 0,
    );
    const age = Math.floor((now().getTime() - changed) / dayMs);
    return age > contentLimits.staleAfterDays ? age : null;
  }

  async function adminTerm(row: TermRow): Promise<AdminGlossaryTerm> {
    const [topicLinks, related, picked] = await Promise.all([
      db
        .select({ id: glossaryTermTopics.topicId })
        .from(glossaryTermTopics)
        .where(eq(glossaryTermTopics.termId, row.id))
        .orderBy(asc(glossaryTermTopics.position)),
      db
        .select({ id: glossaryRelatedTerms.relatedId })
        .from(glossaryRelatedTerms)
        .where(eq(glossaryRelatedTerms.termId, row.id))
        .orderBy(asc(glossaryRelatedTerms.position)),
      db
        .select({ id: glossaryRelatedAnswers.answerId })
        .from(glossaryRelatedAnswers)
        .where(eq(glossaryRelatedAnswers.termId, row.id))
        .orderBy(asc(glossaryRelatedAnswers.position)),
    ]);
    return {
      id: row.id,
      slug: row.slug,
      name: row.name,
      aliases: row.aliases,
      shortDefinition: row.shortDefinition,
      body: row.body,
      status: row.status as GlossaryStatus,
      autoLink: row.autoLink,
      authorId: row.authorId,
      topicIds: topicLinks.map((link) => link.id),
      relatedTermIds: related.map((link) => link.id),
      relatedAnswerIds: picked.map((link) => link.id),
      nextStep: row.nextStep ?? null,
      sources: row.sources,
      linkSkips: row.linkSkips,
      publishedAt: row.publishedAt ? iso(row.publishedAt) : null,
      createdAt: iso(row.createdAt),
      updatedAt: iso(row.updatedAt),
      agentDraftedAt: row.agentDraftedAt ? iso(row.agentDraftedAt) : null,
      revision: row.agentRevision ?? null,
      staleDays: staleDays(row),
    };
  }

  /* Writes' helpers -------------------------------------------------------- */

  /** Another term that has one of these names or aliases, and which. */
  async function clashOf(
    tx: Transaction,
    term: { id: string; name: string; aliases: string[] },
  ) {
    const keys = [...new Set([term.name, ...term.aliases].map(termKey))];
    const owners = keys.length
      ? await tx
          .select({
            id: glossaryTerms.id,
            name: glossaryTerms.name,
            aliases: glossaryTerms.aliases,
          })
          .from(glossaryTerms)
          .where(
            and(
              ne(glossaryTerms.id, term.id),
              inArray(
                glossaryTerms.id,
                tx
                  .select({ id: glossaryNames.termId })
                  .from(glossaryNames)
                  .where(inArray(glossaryNames.key, keys)),
              ),
            ),
          )
      : [];
    return owners.length ? termClash(term, owners) : null;
  }

  /**
   * Makes a term's name and aliases its own, refused with a 409 naming the
   * term that already has one: each mention must link to exactly one term.
   */
  async function claimNames(
    tx: Transaction,
    id: string,
    name: string,
    aliases: string[],
  ) {
    const keys = [...new Set([name, ...aliases].map(termKey))].filter(Boolean);
    const clash = await clashOf(tx, { id, name, aliases });
    if (clash) throw nameTaken(termClashMessage(clash));
    await tx.delete(glossaryNames).where(eq(glossaryNames.termId, id));
    if (keys.length)
      await tx
        .insert(glossaryNames)
        .values(keys.map((key) => ({ key, termId: id })));
  }

  /** The term's row, locked; refused when it changed since `base`. */
  async function lockedSince(tx: Transaction, id: string, base: string) {
    const [row] = await tx
      .select()
      .from(glossaryTerms)
      .where(eq(glossaryTerms.id, id))
      .for("update");
    if (!row) throw notFound();
    if (new Date(base).getTime() !== row.updatedAt.getTime())
      throw conflict(
        "This term changed since it was read. Read it again (get_glossary_term) and redraft from the new version.",
      );
    return row;
  }

  /** Topic ids for names or slugs, the order kept, adding the new ones. */
  async function topicIdsFor(tx: Transaction, names: string[]) {
    const ids: string[] = [];
    for (const name of names) {
      const slug = slugFrom(name, 60);
      if (!slug) continue;
      const [found] = await tx
        .select({ id: topics.id })
        .from(topics)
        .where(
          or(
            eq(topics.slug, slug),
            sql`lower(${topics.name}) = lower(${name})`,
          ),
        );
      const id =
        found?.id ??
        (
          await tx
            .insert(topics)
            .values({ id: randomUUID(), slug, name, createdAt: now() })
            .onConflictDoUpdate({ target: topics.slug, set: { slug } })
            .returning({ id: topics.id })
        )[0]?.id;
      if (id && !ids.includes(id)) ids.push(id);
    }
    return ids;
  }

  async function fileUnder(tx: Transaction, termId: string, ids: string[]) {
    await tx
      .delete(glossaryTermTopics)
      .where(eq(glossaryTermTopics.termId, termId));
    if (ids.length)
      await tx
        .insert(glossaryTermTopics)
        .values(
          ids.map((topicId, position) => ({ termId, topicId, position })),
        );
  }

  async function relateTerms(tx: Transaction, termId: string, ids: string[]) {
    await tx
      .delete(glossaryRelatedTerms)
      .where(eq(glossaryRelatedTerms.termId, termId));
    const kept = ids.filter((id) => id !== termId);
    if (kept.length)
      await tx
        .insert(glossaryRelatedTerms)
        .values(
          kept.map((relatedId, position) => ({ termId, relatedId, position })),
        );
  }

  async function relateAnswers(tx: Transaction, termId: string, ids: string[]) {
    await tx
      .delete(glossaryRelatedAnswers)
      .where(eq(glossaryRelatedAnswers.termId, termId));
    if (ids.length)
      await tx
        .insert(glossaryRelatedAnswers)
        .values(
          ids.map((answerId, position) => ({ termId, answerId, position })),
        );
  }

  /**
   * A renamed published term keeps its old address (PRD 41): the old path
   * answers 301 to the new one. The new path is the term's own now, so any
   * redirect that pointed away from it goes.
   */
  async function moveAddress(
    tx: Transaction,
    from: string | null,
    to: string,
    termId: string,
  ) {
    await tx
      .delete(glossaryRedirects)
      .where(eq(glossaryRedirects.fromPath, to));
    if (!from || from === to) return;
    await tx
      .insert(glossaryRedirects)
      .values({ fromPath: from, termId, createdAt: now() })
      .onConflictDoUpdate({
        target: glossaryRedirects.fromPath,
        set: { termId, createdAt: now() },
      });
  }

  /** The writer's own author profile, else the only author there is. */
  async function defaultAuthor(actorId: string | null) {
    const people = await db
      .select({ id: authors.id, userId: authors.userId })
      .from(authors)
      .limit(50);
    return (
      people.find((person) => actorId && person.userId === actorId)?.id ??
      (people.length === 1 ? people[0]?.id : undefined) ??
      null
    );
  }

  /** Every published term's card, A–Z. */
  async function publishedCards() {
    const rows = await db
      .select(cardColumns)
      .from(glossaryTerms)
      .where(published);
    return (await cardsFor(rows)).sort(byTermName);
  }
  /** Every term published in a language, in its words, A–Z (part B). */
  async function translatedCards(language: string) {
    const live = await translations.live(language);
    const cards = await cardsFor(
      live.map((item) => ({ ...item, updatedAt: item.publishedAt })),
    );
    return cards.sort(byTermName);
  }

  return {
    /** Forgets the cached terms (tests, and changes made elsewhere). */
    forget,
    /** A term's translations, for Admin → Glossary and agents (part B). */
    translations,

    /**
     * Runs `work` in one transaction with the editor's own write rules, for
     * the import (imports.ts): names are claimed as the editor claims them,
     * a clash refused with a 409 naming the term; topics are found or added
     * the same way; and a race for a name or an address rolls it all back.
     */
    async transaction<T>(
      work: (tx: Transaction, rules: GlossaryWriteRules) => Promise<T>,
    ) {
      return guarded(() =>
        db.transaction((tx) =>
          work(tx, {
            claimNames: (id, name, aliases) =>
              claimNames(tx, id, name, aliases),
            topicIdsFor: (names) => topicIdsFor(tx, names),
            fileUnder: (termId, ids) => fileUnder(tx, termId, ids),
          }),
        ),
      );
    },
    /** The author a new term gets: the writer's own profile, or the only one. */
    defaultAuthor,

    /* Public: published terms only --------------------------------------- */

    /**
     * Every published term as the linker and the definition card read it,
     * A–Z, cached for `linksTtl` and forgotten on any change visitors see.
     */
    async links(language: string | null = null) {
      return { terms: (await linkerCached(language)).terms };
    },

    /**
     * The published terms some content mentions or links, with what their
     * cards show: what a page sends instead of the whole glossary, so its
     * links and cards match the server's.
     */
    async termsFor(content: TermContent, language: string | null = null) {
      // A translation links the terms translated into its language.
      return termsMentioned((await linkerCached(language)).matcher, {
        ...content,
        pages: content.pages as Record<string, TermPlanNode>[] | undefined,
      });
    },

    /**
     * Term of the day (part B): one published term for the calendar date at
     * `at` in `timeZone`, the same for every visitor that day, walking
     * every term (or `topic`'s) before one repeats.
     */
    async today(
      at: Date,
      timeZone: string,
      topic?: string,
    ): Promise<GlossaryToday> {
      const rows = await db
        .select(cardColumns)
        .from(glossaryTerms)
        .where(published);
      const cards = await cardsFor(rows);
      const date = dateInZone(at, timeZone);
      const picked = termOfTheDay(
        cards.map((card, index) => ({ ...card, id: rows[index]?.id ?? "" })),
        dayNumber(date),
        { topic },
      );
      return {
        date,
        term: picked && {
          slug: picked.slug,
          name: picked.name,
          aliases: picked.aliases,
          shortDefinition: picked.shortDefinition,
          topics: picked.topics,
        },
      };
    },

    /** A published term's name and short definition, for its embed card. */
    async embedCard(slug: string) {
      const [row] = await db
        .select({
          slug: glossaryTerms.slug,
          name: glossaryTerms.name,
          shortDefinition: glossaryTerms.shortDefinition,
        })
        .from(glossaryTerms)
        .where(and(published, eq(glossaryTerms.slug, slug)));
      return row ?? null;
    },

    /**
     * The A–Z index, or with a language the terms translated into it (part
     * B): a 404 when none are, or the site doesn't offer it.
     */
    async index(
      query: GlossaryIndexQuery = {},
      language: string | null = null,
    ): Promise<GlossaryIndex> {
      const [cards, { site, any }] = await Promise.all([
        language ? translatedCards(language) : publishedCards(),
        translations.languagesAny(),
      ]);
      if (language && cards.length === 0) throw notFound();
      const alternates = alternatesOf(
        glossaryIndexPath,
        site.defaultLanguage,
        any,
      );
      const counts = new Map<
        string,
        { slug: string; name: string; count: number }
      >();
      for (const card of cards)
        for (const topic of card.topics) {
          const seen = counts.get(topic.slug);
          if (seen) seen.count += 1;
          else counts.set(topic.slug, { ...topic, count: 1 });
        }
      const inTopic = query.topic
        ? cards.filter((card) =>
            card.topics.some((topic) => topic.slug === query.topic),
          )
        : cards;
      return {
        terms: searchGlossary(inTopic, query.q),
        topics: [...counts.values()].sort(
          (a, b) => b.count - a.count || a.name.localeCompare(b.name),
        ),
        total: cards.length,
        ...(language ? { language } : {}),
        ...(alternates.length ? { alternates } : {}),
      };
    },

    /**
     * A published term: its definition and explanation, related terms (the
     * writer's picks, then the ones its explanation mentions, then terms
     * that share a topic), related answers, and its A–Z neighbours.
     */
    async term(
      slug: string,
      language: string | null = null,
      { allowDraft = false }: { allowDraft?: boolean } = {},
    ): Promise<GlossaryTermPage> {
      const [row] = await db
        .select()
        .from(glossaryTerms)
        .where(
          allowDraft
            ? eq(glossaryTerms.slug, slug)
            : and(published, eq(glossaryTerms.slug, slug)),
        );
      if (!row) throw notFound();
      // A translation (part B): its words over the original's, its links
      // and related terms within its language, a 404 when there's none.
      const [copy] = language ? await translations.live(language, row.id) : [];
      if (language && !copy) throw notFound();
      const words = copy ?? row;
      const [
        { terms, matcher },
        [card],
        picked,
        pickedAnswers,
        author,
        filed,
        { site, byTerm },
      ] = await Promise.all([
        linkerCached(language),
        cardsFor([
          copy
            ? {
                ...row,
                name: copy.name,
                aliases: copy.aliases,
                shortDefinition: copy.shortDefinition,
                updatedAt: copy.publishedAt,
              }
            : row,
        ]),
        db
          .select({ id: glossaryRelatedTerms.relatedId })
          .from(glossaryRelatedTerms)
          .where(eq(glossaryRelatedTerms.termId, row.id))
          .orderBy(asc(glossaryRelatedTerms.position)),
        db
          .select({ answer: answers })
          .from(glossaryRelatedAnswers)
          .innerJoin(answers, eq(answers.id, glossaryRelatedAnswers.answerId))
          .where(
            and(
              eq(glossaryRelatedAnswers.termId, row.id),
              eq(answers.status, "published"),
            ),
          )
          .orderBy(asc(glossaryRelatedAnswers.position)),
        row.authorId
          ? db
              .select()
              .from(authors)
              .where(eq(authors.id, row.authorId))
              .then(([found]) => found)
          : Promise.resolve(undefined),
        db
          .select({ id: glossaryTermTopics.topicId })
          .from(glossaryTermTopics)
          .where(eq(glossaryTermTopics.termId, row.id)),
        translations.languagesOf([row.id]),
      ]);
      if (!card) throw notFound();
      const topicIds = filed.map((link) => link.id);
      const live = new Set(terms.map((term) => term.id));
      const related: string[] = [];
      const add = (id: string) => {
        if (
          live.has(id) &&
          id !== row.id &&
          !related.includes(id) &&
          related.length < glossaryLimits.related
        )
          related.push(id);
      };
      for (const { id } of picked) add(id);
      // Mentioned in its explanation: linked by hand, or as the linker
      // would link them.
      for (const id of markdownLinkedTerms(words.body, matcher, {
        state: termLinkState({ max: 50, current: row.id }),
      }))
        add(id);
      // Then terms that share a topic, most in common first.
      if (topicIds.length && related.length < glossaryLimits.related) {
        const sharing = await db
          .select({
            id: glossaryTermTopics.termId,
            name: glossaryTerms.name,
            shared: sql<number>`count(*)::int`,
          })
          .from(glossaryTermTopics)
          .innerJoin(
            glossaryTerms,
            eq(glossaryTerms.id, glossaryTermTopics.termId),
          )
          .where(
            and(
              published,
              inArray(glossaryTermTopics.topicId, topicIds),
              ne(glossaryTermTopics.termId, row.id),
            ),
          )
          .groupBy(glossaryTermTopics.termId, glossaryTerms.name);
        sharing
          .sort((a, b) => b.shared - a.shared || byTermName(a, b))
          .forEach((item) => {
            add(item.id);
          });
      }
      const relatedRows = related.length
        ? await db
            .select(cardColumns)
            .from(glossaryTerms)
            .where(and(published, inArray(glossaryTerms.id, related)))
        : [];
      // In a translation, each in its translated words.
      const byId = new Map(terms.map((term) => [term.id, term]));
      const relatedCards = await cardsFor(
        related.flatMap((id) =>
          relatedRows
            .filter((item) => item.id === id)
            .map((item) => {
              const over = language ? byId.get(id) : undefined;
              return over
                ? {
                    ...item,
                    name: over.name,
                    aliases: over.aliases,
                    shortDefinition: over.shortDefinition,
                  }
                : item;
            }),
        ),
      );
      // Related answers: the writer's picks, topped up with answers that
      // share a topic, so the page has somewhere to read on.
      const answerRows = pickedAnswers.map((item) => item.answer);
      const wanted = 3;
      if (answerRows.length < wanted) {
        if (topicIds.length) {
          const more = await db
            .selectDistinct({ answer: answers })
            .from(answers)
            .innerJoin(answerTopics, eq(answerTopics.answerId, answers.id))
            .where(
              and(
                eq(answers.status, "published"),
                inArray(answerTopics.topicId, topicIds),
              ),
            )
            .orderBy(desc(answers.publishedAt), asc(answers.id))
            .limit(wanted * 2);
          for (const { answer } of more)
            if (
              answerRows.length < wanted &&
              !answerRows.some((item) => item.id === answer.id)
            )
              answerRows.push(answer);
        }
      }
      // In a translation, only answers published in its language, in
      // their translated words.
      const shownAnswers = language
        ? await translatedAnswers(answerRows, language)
        : answerRows;
      const alternates = alternatesOf(
        (code) => glossaryTermPath(row.slug, code),
        site.defaultLanguage,
        byTerm.get(row.id) ?? [],
      );
      // Its A–Z neighbours among the published terms.
      const at = terms.findIndex((term) => term.id === row.id);
      const near = (index: number) => {
        const other = at < 0 ? undefined : terms[index];
        return other ? { slug: other.slug, name: other.name } : null;
      };
      return {
        term: {
          ...card,
          id: row.id,
          body: words.body,
          author: author
            ? {
                slug: author.slug,
                name: author.name,
                role: author.role,
                photoUrl: author.photoUrl,
                bio: author.bio,
                ...(isMarkdownFormat(author.bioFormat)
                  ? { bioFormat: author.bioFormat }
                  : {}),
                links: author.links,
              }
            : null,
          nextStep: row.nextStep ?? { ...defaultNextStep },
          sources: row.sources,
          publishedAt: iso(row.publishedAt ?? row.createdAt),
          linkSkips: row.linkSkips,
        },
        related: relatedCards,
        answers: await answerCards(shownAnswers),
        previous: near(at - 1),
        next: near(at + 1),
        terms: termsMentioned(matcher, { markdown: [words.body] }),
        ...(language ? { language } : {}),
        ...(alternates.length ? { alternates } : {}),
      };
    },

    /**
     * What the page editor previews the Glossary term page with (PRD 159,
     * part A): published terms (plus drafts for admins) A–Z and the chosen
     * one as its page shows it. Never returns a draft when `drafts` is false.
     */
    async pagePreview(
      slug?: string,
      { drafts = false }: { drafts?: boolean } = {},
    ): Promise<GlossaryPagePreview> {
      const rows = (
        await db
          .select({
            id: glossaryTerms.id,
            slug: glossaryTerms.slug,
            name: glossaryTerms.name,
            status: glossaryTerms.status,
          })
          .from(glossaryTerms)
          .where(drafts ? undefined : published)
      ).sort(byTermName);
      const items = rows.map((row) => ({
        id: row.id,
        slug: row.slug,
        name: row.name,
        status: row.status as GlossaryStatus,
      }));
      const picked =
        (slug ? items.find((item) => item.slug === slug) : undefined) ??
        items.find((item) => item.status === "published") ??
        items[0];
      if (!picked) return { items, shown: null };
      const page = await this.term(picked.slug, null, {
        allowDraft: drafts,
      }).catch(() => null);
      if (!page) return { items, shown: null };
      const shown: SiteTerm = {
        ...page,
        ...(picked.status !== "published" ? { preview: true } : {}),
      };
      return { items, shown };
    },

    /** Old term addresses and where each term lives now. */
    async redirectMap() {
      const rows = await db
        .select({ from: glossaryRedirects.fromPath, slug: glossaryTerms.slug })
        .from(glossaryRedirects)
        .innerJoin(
          glossaryTerms,
          eq(glossaryTerms.id, glossaryRedirects.termId),
        )
        .where(published);
      return new Map<string, string>(
        rows.map((row) => [row.from, glossaryTermPath(row.slug)] as const),
      );
    },

    /** The index and every published term, for the sitemap, llms files and search. */
    async seoEntries(): Promise<SeoEntry[]> {
      const rows = (
        await db.select().from(glossaryTerms).where(published)
      ).sort(byTermName);
      if (rows.length === 0) return [];
      const newest = (dates: Date[]) =>
        iso(new Date(Math.max(...dates.map((date) => date.getTime()))));
      // Each translation (part B) is an entry of its own, every language
      // listing the others for hreflang, and so is each language's index.
      const { site, byTerm, any } = await translations.languagesOf();
      const hreflang = (
        path: (code: string | null) => string,
        codes: string[],
      ) => {
        const links = hreflangLinks(
          alternatesOf(path, site.defaultLanguage, codes),
        );
        return links.length > 0 ? links : undefined;
      };
      const indexAlternates = hreflang(glossaryIndexPath, any);
      const entries: SeoEntry[] = [
        {
          path: glossaryPath,
          title: "Glossary",
          description: `${rows.length} ${rows.length === 1 ? "term" : "terms"} defined in plain English, A to Z.`,
          lastmod: newest(rows.map((row) => row.updatedAt)),
          text: rows
            .map((row) => `${row.name}: ${row.shortDefinition}`)
            .join("\n"),
          alternates: indexAlternates,
          hub: true,
        },
        ...rows.map((row) => ({
          path: glossaryTermPath(row.slug),
          title: row.name,
          description: glossaryDescription(row),
          lastmod: iso(row.updatedAt),
          text: glossaryText(row),
          alternates: hreflang(
            (code) => glossaryTermPath(row.slug, code),
            byTerm.get(row.id) ?? [],
          ),
        })),
      ];
      const lives = await Promise.all(
        any.map((language) => translations.live(language)),
      );
      for (const [index, language] of any.entries()) {
        const live = (lives[index] ?? []).sort(byTermName);
        if (live.length === 0) continue;
        entries.push({
          path: glossaryIndexPath(language),
          title: "Glossary",
          description: `${live.length} ${live.length === 1 ? "term" : "terms"}, A to Z.`,
          lastmod: newest(live.map((item) => item.publishedAt)),
          text: live
            .map((item) => `${item.name}: ${item.shortDefinition}`)
            .join("\n"),
          alternates: indexAlternates,
          hub: true,
        });
        for (const item of live)
          entries.push({
            path: glossaryTermPath(item.slug, language),
            title: item.name,
            description: glossaryDescription(item),
            lastmod: iso(item.publishedAt),
            text: glossaryText(item),
            alternates: hreflang(
              (code) => glossaryTermPath(item.slug, code),
              byTerm.get(item.id) ?? [],
            ),
          });
      }
      return entries;
    },

    /* Admin ----------------------------------------------------------------- */

    /**
     * Every term for the admin, A–Z, with the agent-draft and staleness
     * flags. Counts and letters are before the filters and search.
     */
    async list(query: AdminGlossaryListQuery = {}): Promise<AdminGlossaryList> {
      const rows = await db
        .select({
          term: {
            id: glossaryTerms.id,
            slug: glossaryTerms.slug,
            name: glossaryTerms.name,
            aliases: glossaryTerms.aliases,
            shortDefinition: glossaryTerms.shortDefinition,
            status: glossaryTerms.status,
            autoLink: glossaryTerms.autoLink,
            publishedAt: glossaryTerms.publishedAt,
            updatedAt: glossaryTerms.updatedAt,
            agentDraftedAt: glossaryTerms.agentDraftedAt,
            // Whether a revision waits, not the revision.
            revisionWaiting: sql<boolean>`${glossaryTerms.agentRevision} is not null`,
          },
          authorName: authors.name,
        })
        .from(glossaryTerms)
        .leftJoin(authors, eq(glossaryTerms.authorId, authors.id));
      rows.sort((a, b) => byTermName(a.term, b.term));
      const falling = await fallingPaths(
        db,
        rows
          .filter(({ term }) => term.status === "published")
          .map(({ term }) => glossaryTermPath(term.slug)),
        now(),
      );
      const flagged = rows.map((row) => {
        const stale = staleDays(row.term);
        const fell = falling.has(glossaryTermPath(row.term.slug));
        return {
          ...row,
          stale,
          falling: fell,
          needsRefresh: stale !== null || fell,
          byAgent: row.term.agentDraftedAt !== null || row.term.revisionWaiting,
        };
      });
      const filtered = flagged.filter(({ term, byAgent, needsRefresh }) => {
        if (query.status && term.status !== query.status) return false;
        if (query.show === "agent" && !byAgent) return false;
        if (query.show === "stale" && !needsRefresh) return false;
        if (query.letter && glossaryLetter(term.name) !== query.letter)
          return false;
        return true;
      });
      // The public search's words and order, and a term's address too.
      const q = termKey(query.q ?? "");
      const shown = q
        ? [
            ...new Set([
              ...searchGlossary(
                filtered.map((row) => ({ ...row.term, row })),
                q,
              ).map((found) => found.row),
              ...filtered.filter(({ term }) => termKey(term.slug).includes(q)),
            ]),
          ]
        : filtered;
      const byTerm = await topicsOf(shown.map((row) => row.term.id));
      const count = (test: (row: (typeof flagged)[number]) => boolean) =>
        flagged.filter(test).length;
      const letters = new Set(
        flagged.map((row) => glossaryLetter(row.term.name)),
      );
      return {
        terms: shown.map(
          ({
            term,
            authorName,
            stale,
            falling: fell,
            byAgent,
          }): AdminGlossarySummary => ({
            id: term.id,
            slug: term.slug,
            name: term.name,
            aliases: term.aliases,
            status: term.status as GlossaryStatus,
            autoLink: term.autoLink,
            authorName,
            topics: byTerm.get(term.id) ?? [],
            words: countWords(term.shortDefinition),
            publishedAt: term.publishedAt ? iso(term.publishedAt) : null,
            updatedAt: iso(term.updatedAt),
            draftedByAgent: byAgent,
            revisionWaiting: term.revisionWaiting,
            staleDays: stale,
            falling: fell,
          }),
        ),
        counts: {
          all: flagged.length,
          draft: count((row) => row.term.status === "draft"),
          published: count((row) => row.term.status === "published"),
          agent: count((row) => row.byAgent),
          stale: count((row) => row.needsRefresh),
        },
        letters: glossaryLetters.filter((letter) => letters.has(letter)),
      };
    },

    async get(id: string) {
      return adminTerm(await findTerm(id));
    },

    /** Finds a term by its address, draft or published (agents). */
    async idAt(slug: string) {
      const [row] = await db
        .select({ id: glossaryTerms.id })
        .from(glossaryTerms)
        .where(eq(glossaryTerms.slug, slug));
      return row?.id ?? null;
    },

    async create(actorId: string, input: GlossaryCreate) {
      const at = now();
      const id = randomUUID();
      const authorId = await defaultAuthor(actorId);
      await guarded(() =>
        db.transaction(async (tx) => {
          // Taking an old address a renamed term left behind.
          await tx
            .delete(glossaryRedirects)
            .where(
              eq(glossaryRedirects.fromPath, glossaryTermPath(input.slug)),
            );
          await tx.insert(glossaryTerms).values({
            id,
            slug: input.slug,
            name: input.name,
            authorId,
            updatedBy: actorId,
            createdAt: at,
            updatedAt: at,
          });
          await claimNames(tx, id, input.name, []);
        }),
      );
      return adminTerm(await findTerm(id));
    },

    /**
     * A person's edit from the admin. It clears "Drafted by an agent"; with
     * `baseUpdatedAt` it's refused with CONFLICT when the term changed since.
     * Returns the old address too when a published term moved.
     */
    async update(actorId: string, id: string, input: GlossaryUpdate) {
      const {
        topicIds,
        relatedTermIds,
        relatedAnswerIds,
        baseUpdatedAt,
        ...fields
      } = input;
      const current = await findTerm(id);
      // A live term keeps what publishing required.
      if (current.status === "published") {
        const issues = glossaryPublishIssues({ ...current, ...fields });
        if (issues.length)
          throw new HTTPException(400, { message: issues.join(". ") });
      }
      const movedFrom =
        fields.slug && fields.slug !== current.slug && current.publishedAt
          ? glossaryTermPath(current.slug)
          : null;
      await guarded(() =>
        db.transaction(async (tx) => {
          const [locked] = await tx
            .select({ updatedAt: glossaryTerms.updatedAt })
            .from(glossaryTerms)
            .where(eq(glossaryTerms.id, id))
            .for("update");
          if (!locked) throw notFound();
          if (
            baseUpdatedAt &&
            new Date(baseUpdatedAt).getTime() !== locked.updatedAt.getTime()
          )
            throw conflict(
              "This term changed elsewhere since you opened it. Reload to see it.",
            );
          if (fields.name !== undefined || fields.aliases !== undefined)
            await claimNames(
              tx,
              id,
              fields.name ?? current.name,
              fields.aliases ?? current.aliases,
            );
          if (fields.slug && fields.slug !== current.slug)
            await moveAddress(tx, movedFrom, glossaryTermPath(fields.slug), id);
          await tx
            .update(glossaryTerms)
            .set({
              ...fields,
              agentDraftedAt: null,
              updatedBy: actorId,
              updatedAt: now(),
            })
            .where(eq(glossaryTerms.id, id));
          if (topicIds) await fileUnder(tx, id, topicIds);
          if (relatedTermIds) await relateTerms(tx, id, relatedTermIds);
          if (relatedAnswerIds) await relateAnswers(tx, id, relatedAnswerIds);
        }),
      );
      if (current.status === "published") forget();
      return {
        term: await adminTerm(await findTerm(id)),
        movedFrom,
      };
    },

    /**
     * Puts the term live. With `baseUpdatedAt` (the version on screen) it's
     * refused with CONFLICT when the term changed since.
     */
    async publish(actorId: string, id: string, baseUpdatedAt?: string) {
      const row = await db.transaction(async (tx) => {
        const [current] = await tx
          .select()
          .from(glossaryTerms)
          .where(eq(glossaryTerms.id, id))
          .for("update");
        if (!current) throw notFound();
        if (
          baseUpdatedAt &&
          new Date(baseUpdatedAt).getTime() !== current.updatedAt.getTime()
        )
          throw conflict(
            "This term changed since you opened it. Reload to see the new version before publishing.",
          );
        const issues = glossaryPublishIssues(current);
        if (issues.length)
          throw new HTTPException(400, { message: issues.join(". ") });
        const [live] = await tx
          .update(glossaryTerms)
          .set({
            status: "published",
            publishedAt: current.publishedAt ?? now(),
            updatedAt: now(),
            updatedBy: actorId,
            agentDraftedAt: null,
          })
          .where(eq(glossaryTerms.id, id))
          .returning();
        return live;
      });
      if (!row) throw notFound();
      forget();
      return adminTerm(row);
    },

    async unpublish(actorId: string, id: string) {
      const [row] = await db
        .update(glossaryTerms)
        .set({ status: "draft", updatedBy: actorId, updatedAt: now() })
        .where(eq(glossaryTerms.id, id))
        .returning();
      if (!row) throw notFound();
      forget();
      return adminTerm(row);
    },

    async remove(id: string) {
      const [row] = await db
        .delete(glossaryTerms)
        .where(eq(glossaryTerms.id, id))
        .returning({ id: glossaryTerms.id });
      if (!row) throw notFound();
      forget();
    },

    /**
     * An agent's draft: a new draft term, a redraft of a draft, or, for a
     * published term, a revision kept beside it so the live page doesn't
     * change. Never publishes. A redraft needs the updatedAt the agent read
     * and is refused with CONFLICT when the term moved since. Links are
     * checked by the caller, which knows the site's addresses.
     */
    async draft(actorId: string, input: GlossaryDraftInput) {
      const at = now();
      const { termId, updatedAt } = input;
      if (!termId) {
        const slug = input.slug ?? slugFrom(input.name);
        if (!slug)
          throw new HTTPException(400, {
            message: "Give the term an address (slug)",
          });
        // An old address that still redirects keeps working.
        const [redirect] = await db
          .select({ fromPath: glossaryRedirects.fromPath })
          .from(glossaryRedirects)
          .where(eq(glossaryRedirects.fromPath, glossaryTermPath(slug)))
          .limit(1);
        if (redirect)
          throw conflict(
            `${glossaryTermPath(slug)} is an old address that redirects to another term. Pick another slug.`,
          );
        const id = randomUUID();
        const authorId = await defaultAuthor(actorId);
        await guarded(() =>
          db.transaction(async (tx) => {
            await tx.insert(glossaryTerms).values({
              id,
              slug,
              name: input.name,
              aliases: input.aliases,
              shortDefinition: input.shortDefinition,
              body: input.body,
              sources: input.sources,
              authorId,
              agentDraftedAt: at,
              updatedBy: actorId,
              createdAt: at,
              updatedAt: at,
            });
            await claimNames(tx, id, input.name, input.aliases);
            await fileUnder(tx, id, await topicIdsFor(tx, input.topics ?? []));
          }),
        );
        return {
          outcome: "created" as const,
          term: await adminTerm(await findTerm(id)),
        };
      }
      if (!updatedAt)
        throw new HTTPException(400, {
          message:
            "Send the updatedAt get_glossary_term returned with termId, so a newer edit isn't overwritten",
        });
      const outcome = await guarded(() =>
        db.transaction(async (tx) => {
          const row = await lockedSince(tx, termId, updatedAt);
          const current = await tx
            .select({ topicId: glossaryTermTopics.topicId })
            .from(glossaryTermTopics)
            .where(eq(glossaryTermTopics.termId, termId))
            .orderBy(asc(glossaryTermTopics.position));
          const topicIds = input.topics
            ? await topicIdsFor(tx, input.topics)
            : current.map((link) => link.topicId);
          if (row.status === "published") {
            if (row.agentRevision)
              throw conflict(
                "An agent revision is already waiting on this term. A person publishes or discards it in Admin → Glossary before another can be drafted.",
              );
            // Its names are checked now, so publishing it later can't clash
            // unseen; they're claimed when a person publishes it.
            const clash = await clashOf(tx, {
              id: termId,
              name: input.name,
              aliases: input.aliases,
            });
            if (clash)
              throw nameTaken(termClashMessage(clash, { agent: true }));
            await tx
              .update(glossaryTerms)
              .set({
                agentRevision: {
                  name: input.name,
                  aliases: input.aliases,
                  shortDefinition: input.shortDefinition,
                  body: input.body,
                  topicIds,
                  sources: input.sources,
                  note: input.note,
                  baseUpdatedAt: iso(row.updatedAt),
                  draftedAt: iso(at),
                },
              })
              .where(eq(glossaryTerms.id, termId));
            return "revised" as const;
          }
          await claimNames(tx, termId, input.name, input.aliases);
          await tx
            .update(glossaryTerms)
            .set({
              name: input.name,
              aliases: input.aliases,
              shortDefinition: input.shortDefinition,
              body: input.body,
              sources: input.sources,
              agentDraftedAt: at,
              updatedBy: actorId,
              updatedAt: at,
            })
            .where(eq(glossaryTerms.id, termId));
          if (input.topics) await fileUnder(tx, termId, topicIds);
          return "redrafted" as const;
        }),
      );
      return { outcome, term: await adminTerm(await findTerm(termId)) };
    },

    /** Puts an agent's waiting revision live, as a person's edit. */
    async publishRevision(actorId: string, id: string) {
      await guarded(() =>
        db.transaction(async (tx) => {
          const [row] = await tx
            .select()
            .from(glossaryTerms)
            .where(eq(glossaryTerms.id, id))
            .for("update");
          if (!row) throw notFound();
          const revision = row.agentRevision;
          if (!revision)
            throw new HTTPException(404, {
              message: "There's no agent revision waiting on this term",
            });
          if (row.status !== "published")
            throw conflict(
              "This term was unpublished after the agent drafted its revision. Discard the revision, or publish the term first.",
            );
          if (
            new Date(revision.baseUpdatedAt).getTime() !==
            row.updatedAt.getTime()
          )
            throw conflict(
              "The term changed after the agent read it, so publishing the revision would undo that change. Discard it, or ask the agent to redraft.",
            );
          const issues = glossaryPublishIssues(revision);
          if (issues.length)
            throw new HTTPException(400, { message: issues.join(". ") });
          await claimNames(tx, id, revision.name, revision.aliases);
          const still = revision.topicIds.length
            ? await tx
                .select({ id: topics.id })
                .from(topics)
                .where(inArray(topics.id, revision.topicIds))
            : [];
          const kept = new Set(still.map((topic) => topic.id));
          await tx
            .update(glossaryTerms)
            .set({
              name: revision.name,
              aliases: revision.aliases,
              shortDefinition: revision.shortDefinition,
              body: revision.body,
              sources: revision.sources,
              agentRevision: null,
              agentDraftedAt: null,
              updatedBy: actorId,
              updatedAt: now(),
            })
            .where(eq(glossaryTerms.id, id));
          await fileUnder(
            tx,
            id,
            revision.topicIds.filter((topicId) => kept.has(topicId)),
          );
        }),
      );
      forget();
      return adminTerm(await findTerm(id));
    },

    /** Drops an agent's waiting revision; the live term is unchanged. */
    async discardRevision(id: string) {
      const [row] = await db
        .update(glossaryTerms)
        .set({ agentRevision: null })
        .where(
          and(eq(glossaryTerms.id, id), isNotNull(glossaryTerms.agentRevision)),
        )
        .returning();
      if (!row) {
        await findTerm(id);
        throw new HTTPException(404, {
          message: "There's no agent revision waiting on this term",
        });
      }
      return adminTerm(row);
    },

    /**
     * A term's last `days`: page views, clicks its links earned, and the
     * published pages that link to it now.
     */
    async results(id: string, days = 30): Promise<GlossaryResults> {
      const row = await findTerm(id);
      const since = new Date(now().getTime() - days * dayMs);
      const [counts] = await db
        .select({
          views: sql<number>`(count(*) filter (where ${analyticsEvents.name} = 'page_viewed' and ${analyticsEvents.path} = ${glossaryTermPath(row.slug)}))::int`,
          clicks: sql<number>`(count(*) filter (where ${analyticsEvents.name} = 'glossary_link_clicked' and ${analyticsEvents.properties}->>'term' = ${row.slug}))::int`,
        })
        .from(analyticsEvents)
        .where(
          and(
            gte(analyticsEvents.occurredAt, since),
            inArray(analyticsEvents.name, [
              "page_viewed",
              "glossary_link_clicked",
            ]),
          ),
        );
      return {
        days,
        views: counts?.views ?? 0,
        clicks: counts?.clicks ?? 0,
        linkedFrom:
          row.status === "published" ? await linkedFrom(linkTermOf(row)) : [],
      };
    },

    /**
     * What visitors searched the glossary for and found nothing, asked by
     * the most visitors first, leaving out searches a published term now
     * answers. Only what at least `minVisitors` different visitors typed,
     * in plain words up to 60 characters, never an email or phone number:
     * it's visitors' input, shown to admins and agents.
     */
    async missing(days = 90, minVisitors = 3): Promise<GlossaryMissing> {
      const since = new Date(now().getTime() - days * dayMs);
      const query = sql<string>`lower(trim(${analyticsEvents.properties}->>'q'))`;
      const visitors = sql<number>`count(distinct ${analyticsEvents.visitorId})::int`;
      const [rows, { terms }] = await Promise.all([
        db
          .select({
            q: query,
            visitors,
            last: sql<Date>`max(${analyticsEvents.occurredAt})`,
          })
          .from(analyticsEvents)
          .where(
            and(
              eq(analyticsEvents.name, "glossary_searched"),
              gte(analyticsEvents.occurredAt, since),
              isNotNull(analyticsEvents.visitorId),
              sql`${analyticsEvents.properties}->>'results' = '0'`,
              sql`length(trim(coalesce(${analyticsEvents.properties}->>'q', ''))) between 2 and 60`,
            ),
          )
          .groupBy(query)
          .having(
            sql`count(distinct ${analyticsEvents.visitorId}) >= ${minVisitors}`,
          )
          .orderBy(desc(visitors), asc(query))
          .limit(200),
        linkerCached(),
      ]);
      return {
        days,
        searches: rows
          .filter(
            (row) =>
              safeSearch.test(row.q) &&
              !looksPersonal(row.q) &&
              searchGlossary(terms, row.q).length === 0,
          )
          .slice(0, 50)
          .map((row) => ({
            q: row.q,
            visitors: row.visitors,
            lastSearchedAt: iso(new Date(row.last)),
          })),
      };
    },

    /** Every name and alias in the glossary, drafts' too, lower case. */
    async names() {
      const rows = await db
        .select({ key: glossaryNames.key })
        .from(glossaryNames);
      return rows.map((row) => row.key);
    },

    /**
     * The site's published words, page by page: answers, terms, site pages
     * and docs. What find_missing_terms reads.
     */
    async corpus() {
      const [answerRows, termRows, docs, pages] = await Promise.all([
        db
          .select({
            slug: answers.slug,
            question: answers.question,
            shortAnswer: answers.shortAnswer,
            body: answers.body,
          })
          .from(answers)
          .where(eq(answers.status, "published")),
        db
          .select({
            slug: glossaryTerms.slug,
            name: glossaryTerms.name,
            shortDefinition: glossaryTerms.shortDefinition,
            body: glossaryTerms.body,
          })
          .from(glossaryTerms)
          .where(published),
        sources.docs?.().catch(() => []) ?? [],
        sources.pages?.().catch(() => []) ?? [],
      ]);
      return [
        ...answerRows.map((row) => ({
          path: `/answers/${row.slug}`,
          title: row.question,
          text: `${row.question}\n${row.shortAnswer}\n${markdownText(row.body)}`,
        })),
        ...termRows.map((row) => ({
          path: glossaryTermPath(row.slug),
          title: row.name,
          text: `${row.shortDefinition}\n${markdownText(row.body)}`,
        })),
        ...docs.map((doc) => ({
          path: doc.path,
          title: doc.title,
          text: markdownText(doc.markdown),
        })),
        ...pages.map((page) => ({
          path: page.path,
          title: page.title,
          text: pageText(page.content as never),
        })),
      ];
    },

    /* The site template's glossary ------------------------------------------ */

    /**
     * Adds the template's terms, published, with their topics, related terms
     * and answers. A term is left out when its address or any of its names
     * is taken, so nothing is overwritten. For the site patch (`patch`),
     * a term someone deleted or renamed away stays gone too. With `apply`
     * false nothing is written: it returns the slugs it would add.
     */
    async installTemplate(
      actorId: string | null,
      {
        patch = false,
        apply = true,
        point,
      }: { patch?: boolean; apply?: boolean; point?: number } = {},
    ) {
      const seed = templateGlossary;
      const [slugRows, nameRows, redirectRows, history] = await Promise.all([
        db.select({ slug: glossaryTerms.slug }).from(glossaryTerms),
        db.select({ key: glossaryNames.key }).from(glossaryNames),
        db.select({ from: glossaryRedirects.fromPath }).from(glossaryRedirects),
        patch
          ? db
              .select({
                action: auditLog.action,
                label: auditLog.targetLabel,
                details: auditLog.details,
              })
              .from(auditLog)
              .where(
                inArray(auditLog.action, [
                  "glossary.deleted",
                  "glossary.renamed",
                ]),
              )
          : Promise.resolve(
              [] as {
                action: string;
                label: string | null;
                details: Record<string, unknown>;
              }[],
            ),
      ]);
      const slugs = new Set(slugRows.map((row) => row.slug));
      const keys = new Set(nameRows.map((row) => row.key));
      const gone = new Set<string>(redirectRows.map((row) => row.from));
      for (const entry of history) {
        if (entry.action === "glossary.deleted" && entry.label)
          gone.add(entry.label);
        if (typeof entry.details.from === "string")
          gone.add(entry.details.from);
      }
      const fresh = seed.terms.filter((term) => {
        if (slugs.has(term.slug) || gone.has(glossaryTermPath(term.slug)))
          return false;
        const mine = [term.name, ...term.aliases].map(termKey);
        if (mine.some((key) => keys.has(key))) return false;
        for (const key of mine) keys.add(key);
        return true;
      });
      if (!apply || fresh.length === 0)
        return { created: apply ? [] : fresh.map((term) => term.slug) };

      // In one transaction: a failure, or a name another term took since
      // it was read, writes nothing.
      const created = await guarded(() =>
        db.transaction(async (tx) => {
          const at = now();
          const wantedTopics = new Set(fresh.flatMap((term) => term.topics));
          const topicSeed = [...templateAnswers.topics, ...seed.topics].filter(
            (topic) => wantedTopics.has(topic.slug),
          );
          if (topicSeed.length)
            await tx
              .insert(topics)
              .values(
                topicSeed.map((topic) => ({
                  id: randomUUID(),
                  ...topic,
                  createdAt: at,
                })),
              )
              .onConflictDoNothing({ target: topics.slug });
          const writer = templateAnswers.authors[0]?.slug;
          const [subjects, people] = await Promise.all([
            wantedTopics.size
              ? tx
                  .select({ id: topics.id, slug: topics.slug })
                  .from(topics)
                  .where(inArray(topics.slug, [...wantedTopics]))
              : Promise.resolve([] as { id: string; slug: string }[]),
            writer
              ? tx
                  .select({ id: authors.id })
                  .from(authors)
                  .where(eq(authors.slug, writer))
              : Promise.resolve([] as { id: string }[]),
          ]);
          const authorId = people[0]?.id ?? null;
          // A next step goes to a page the site has, or one of the free
          // tools; otherwise the term shows the site's default.
          const pageSlugs = new Set(
            (
              await tx
                .select({ slug: schema.pages.slug })
                .from(schema.pages)
                .where(isNotNull(schema.pages.publishedAt))
            ).map((row) => row.slug),
          );
          const reachable = (step: NextStep | undefined) =>
            step &&
            (toolPages.some((tool) => toolPagePath(tool.slug) === step.href) ||
              pageSlugs.has(slugFromPath(step.href)))
              ? step
              : null;
          const created = await tx
            .insert(glossaryTerms)
            .values(
              fresh.map((term) => {
                const date = new Date(at.getTime() - term.daysAgo * dayMs);
                return {
                  id: randomUUID(),
                  slug: term.slug,
                  name: term.name,
                  aliases: term.aliases,
                  shortDefinition: term.shortDefinition,
                  body: term.body,
                  authorId,
                  status: "published",
                  autoLink: term.autoLink ?? true,
                  nextStep: reachable(term.nextStep),
                  publishedAt: date,
                  updatedBy: actorId,
                  createdAt: date,
                  updatedAt: date,
                };
              }),
            )
            .onConflictDoNothing({ target: glossaryTerms.slug })
            .returning({ id: glossaryTerms.id, slug: glossaryTerms.slug });
          if (created.length === 0) return created;
          const seedOf = new Map(seed.terms.map((term) => [term.slug, term]));
          await tx.insert(glossaryNames).values(
            created.flatMap((row) => {
              const term = seedOf.get(row.slug);
              return [
                ...new Set(
                  [term?.name ?? "", ...(term?.aliases ?? [])].map(termKey),
                ),
              ]
                .filter(Boolean)
                .map((key) => ({ key, termId: row.id }));
            }),
          );
          const topicLinks = created.flatMap((row) =>
            (seedOf.get(row.slug)?.topics ?? []).flatMap((slug, position) => {
              const topic = subjects.find((item) => item.slug === slug);
              return topic
                ? [{ termId: row.id, topicId: topic.id, position }]
                : [];
            }),
          );
          if (topicLinks.length)
            await tx.insert(glossaryTermTopics).values(topicLinks);
          // Related terms and answers by address, among what's there now.
          const relatedSlugs = new Set(
            created.flatMap((row) => seedOf.get(row.slug)?.related ?? []),
          );
          const answerSlugs = new Set(
            created.flatMap((row) => seedOf.get(row.slug)?.answers ?? []),
          );
          const [termIds, answerIds] = await Promise.all([
            relatedSlugs.size
              ? tx
                  .select({ id: glossaryTerms.id, slug: glossaryTerms.slug })
                  .from(glossaryTerms)
                  .where(inArray(glossaryTerms.slug, [...relatedSlugs]))
              : Promise.resolve([] as { id: string; slug: string }[]),
            answerSlugs.size
              ? tx
                  .select({ id: answers.id, slug: answers.slug })
                  .from(answers)
                  .where(inArray(answers.slug, [...answerSlugs]))
              : Promise.resolve([] as { id: string; slug: string }[]),
          ]);
          const termBySlug = new Map(termIds.map((row) => [row.slug, row.id]));
          const answerBySlug = new Map(
            answerIds.map((row) => [row.slug, row.id]),
          );
          const related = created.flatMap((row) =>
            (seedOf.get(row.slug)?.related ?? []).flatMap((slug, position) => {
              const relatedId = termBySlug.get(slug);
              return relatedId && relatedId !== row.id
                ? [{ termId: row.id, relatedId, position }]
                : [];
            }),
          );
          if (related.length)
            await tx.insert(glossaryRelatedTerms).values(related);
          const picked = created.flatMap((row) =>
            (seedOf.get(row.slug)?.answers ?? []).flatMap((slug, position) => {
              const answerId = answerBySlug.get(slug);
              return answerId ? [{ termId: row.id, answerId, position }] : [];
            }),
          );
          if (picked.length)
            await tx.insert(glossaryRelatedAnswers).values(picked);
          if (patch)
            await tx.insert(auditLog).values(
              created.map((row) => ({
                id: randomUUID(),
                createdAt: at,
                actorId: "site-patch",
                actorEmail: "Site patch",
                action: "glossary.created",
                targetType: "glossary_term",
                targetId: row.id,
                targetLabel: glossaryTermPath(row.slug),
                details: {
                  sitePatch: true,
                  ...(point === undefined ? {} : { templatePoint: point }),
                },
              })),
            );
          return created;
        }),
      );
      forget();
      return { created: created.map((row) => row.slug) };
    },
  };

  /** Published answers, terms, docs and site pages that link a term now. */
  async function linkedFrom(term: LinkTerm) {
    const found: GlossaryResults["linkedFrom"] = [];
    const [{ matcher }, answerRows, termRows, docs, pages] = await Promise.all([
      linkerCached(),
      db
        .select({
          slug: answers.slug,
          question: answers.question,
          body: answers.body,
          termLinks: answers.termLinks,
          termLinkSkips: answers.termLinkSkips,
        })
        .from(answers)
        .where(eq(answers.status, "published")),
      db
        .select({
          id: glossaryTerms.id,
          slug: glossaryTerms.slug,
          name: glossaryTerms.name,
          body: glossaryTerms.body,
          linkSkips: glossaryTerms.linkSkips,
        })
        .from(glossaryTerms)
        .where(and(published, ne(glossaryTerms.id, term.id))),
      sources.docs?.().catch(() => []) ?? [],
      sources.pages?.().catch(() => []) ?? [],
    ]);
    for (const row of answerRows)
      if (
        markdownLinkedTerms(row.body, matcher, {
          auto: row.termLinks,
          state: termLinkState({ skip: row.termLinkSkips }),
        }).has(term.id)
      )
        found.push({
          path: `/answers/${row.slug}`,
          title: row.question,
          kind: "answer",
        });
    for (const row of termRows.sort(byTermName))
      if (
        markdownLinkedTerms(row.body, matcher, {
          state: termLinkState({ skip: row.linkSkips, current: row.id }),
        }).has(term.id)
      )
        found.push({
          path: glossaryTermPath(row.slug),
          title: row.name,
          kind: "term",
        });
    for (const doc of docs)
      if (markdownLinkedTerms(doc.markdown, matcher).has(term.id))
        found.push({ path: doc.path, title: doc.title, kind: "doc" });
    for (const page of pages) {
      const plan = pageTermPlan(page.content, matcher);
      const linked =
        [...plan.text.values()].some((segments) =>
          segments.some(
            (segment) =>
              typeof segment !== "string" && segment.term.id === term.id,
          ),
        ) ||
        [...plan.markdown.values()].some((ids) => ids.includes(term.id)) ||
        Object.values(page.content).some(
          (node) =>
            typeof node.props?.markdown === "string" &&
            markdownTermLinks(node.props.markdown).has(term.slug),
        );
      if (linked)
        found.push({ path: page.path, title: page.title, kind: "page" });
    }
    return found;
  }
}
export type Glossary = ReturnType<typeof createGlossary>;
