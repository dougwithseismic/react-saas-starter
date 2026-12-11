import {
  type AccessRule,
  type AccessViewer,
  type AdminAnswer,
  type AdminAnswerSummary,
  type AnswerCard,
  type AnswerCreate,
  type AnswerDraftInput,
  type AnswerLibrary,
  type AnswerLibraryQuery,
  type AnswerListView,
  type AnswerPage,
  type AnswerPagePreview,
  type AnswerStatus,
  type AnswerUpdate,
  type AnswerWords,
  type AuthorInput,
  type AuthorPage,
  type AuthorUpdate,
  answerLimits,
  answerLock,
  answerPath,
  answersPath,
  authorInputSchema,
  authorPath,
  contentLimits,
  countWords,
  defaultNextStep,
  defaultSiteLanguages,
  docVideosIn,
  everyoneViewer,
  hreflangLinks,
  isMarkdownFormat,
  localisedAnswerPath,
  type MediaManifest,
  markdownText,
  mediaIdsIn,
  type PageAlternate,
  type PageMeter,
  passes,
  publishIssues,
  readAnswerAccess,
  readingMinutes,
  type SiteAnswer,
  type SiteLanguagesInput,
  type SitePaywall,
  shortTextPlain,
  slugFrom,
  snippetOf,
  type TopicCount,
  type TopicInput,
  type TopicPage,
  type TopicUpdate,
  templateAnswers,
  topicInputSchema,
  topicPath,
  unsafeShortText,
} from "@repo/contracts";
import {
  and,
  asc,
  type Database,
  desc,
  eq,
  ilike,
  inArray,
  isNotNull,
  ne,
  or,
  type SQL,
  schema,
  sql,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import { fallingPaths } from "../analytics/metrics.js";
import { asksEmail, meterOpen } from "../paywalls/site.js";
import type { SeoEntry } from "../seo/files.js";
import { createAnswerTranslations } from "./translations.js";

const dayMs = 24 * 60 * 60 * 1000;

const {
  answers,
  authors,
  topics,
  answerTopics,
  answerRedirects,
  answerTranslations,
} = schema;

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
type RedirectTarget =
  | { answerId: string }
  | { topicId: string }
  | { authorId: string };

/**
 * A renamed answer, topic or author keeps its old address (PRD 41): the old
 * path answers 301 to the new one. The new path is the row's own now, so any
 * redirect that pointed away from it goes.
 */
async function moveAddress(
  tx: Transaction,
  from: string | null,
  to: string,
  target: RedirectTarget,
  at: Date,
) {
  await tx.delete(answerRedirects).where(eq(answerRedirects.fromPath, to));
  if (!from || from === to) return;
  const row = { answerId: null, topicId: null, authorId: null, ...target };
  await tx
    .insert(answerRedirects)
    .values({ fromPath: from, ...row, createdAt: at })
    .onConflictDoUpdate({
      target: answerRedirects.fromPath,
      set: { ...row, createdAt: at },
    });
}
type AnswerRow = typeof answers.$inferSelect;
type AuthorRow = typeof authors.$inferSelect;

/**
 * A 400 when a stored bio or description can't take the format it's being
 * given (PRD 97 part B): one saved plain, then turned into Markdown with no
 * new words, is checked as Markdown sent with its words is.
 */
function refuseUnsafeShortText(value: string, format: unknown) {
  const issue = unsafeShortText(value, format);
  if (issue) throw new HTTPException(400, { message: issue });
}

const notFound = (what: string) =>
  new HTTPException(404, { message: `That ${what} doesn't exist` });

/**
 * An answer whose explanation everyone may read (PRD 94, part B): no lock,
 * or an early-access one whose date has come. Search matches a locked
 * answer's question and short answer, never its explanation.
 */
const openExplanation = sql`(${answers.access} is null or (${answers.access} ->> 'opensAt' is not null and (${answers.access} ->> 'opensAt')::timestamptz <= now()))`;

/**
 * Who's reading a locked answer, for its public page (PRD 94, part B): the
 * viewer, free reads (asked with the answer's id), and the paywall a lock
 * shows (its own when published, else the default, else the first).
 */
export type AnswerReader = {
  // With whether the lock asks for an email (only then is it looked up).
  viewer: (needs?: { email?: boolean }) => Promise<AccessViewer>;
  meter?: (answerId: string) => Promise<PageMeter | null>;
  paywall: (
    id: string | null,
    rule?: AccessRule,
  ) => Promise<SitePaywall | null>;
};

// LIKE patterns match the words as typed, wildcards and all.
const contains = (term: string) =>
  `%${term.replace(/[\\%_]/g, (match) => `\\${match}`)}%`;

/** Words of a search, each of which must appear somewhere in the answer. */
function searchWords(q: string | undefined) {
  return (q ?? "")
    .toLowerCase()
    .split(/\s+/)
    .filter((word) => word.length > 0)
    .slice(0, 8);
}

// Postgres codes: 23505 is a taken unique value, 23503 a missing reference.
function pgError(error: unknown) {
  const cause = (error as { cause?: { code?: string; constraint?: string } })
    ?.cause;
  return cause ?? (error as { code?: string; constraint?: string });
}
async function guarded<T>(work: () => Promise<T>) {
  try {
    return await work();
  } catch (error) {
    const { code, constraint } = pgError(error) ?? {};
    if (code === "23505" && constraint?.endsWith("_slug_unique")) {
      const what = constraint.startsWith("answers")
        ? "answer"
        : constraint.startsWith("authors")
          ? "author"
          : "topic";
      throw new HTTPException(409, {
        message: `Another ${what} already uses that address`,
      });
    }
    if (code === "23503")
      throw new HTTPException(400, {
        message: "That author or topic doesn't exist any more",
      });
    throw error;
  }
}

const iso = (date: Date) => date.toISOString();

export type FeedItem = {
  slug: string;
  question: string;
  shortAnswer: string;
  author: string | null;
  topics: string[];
  publishedAt: Date;
};

export function createAnswers(
  db: Database,
  {
    now = () => new Date(),
    languages = async () => defaultSiteLanguages,
    media,
  }: {
    now?: () => Date;
    /** The site's languages (PRD 60), from Site settings. */
    // The languages (PRD 60), and the site's time zone (PRD 94, part B).
    languages?: () => Promise<SiteLanguagesInput & { timeZone?: string }>;
    /**
     * The library's entries for the videos a body plays (PRD 97 part B)
     * and the images it shows (PRD 75).
     */
    media?: { manifestOf: (ids: string[]) => Promise<MediaManifest> };
  } = {},
) {
  const published = eq(answers.status, "published");
  /**
   * The library entries for the videos a body plays (`::video` lines,
   * PRD 97 part B) and the images it shows, so they get srcset, their
   * size and placeholder (PRD 75), or nothing. A video that isn't in the
   * library, or a library that can't be read, leaves the line out of the
   * page; an image then shows as written.
   */
  async function mediaOf(body: string) {
    if (!media) return undefined;
    const ids = [
      ...new Set([
        ...mediaIdsIn(body),
        ...(body.includes("::video")
          ? docVideosIn(body).videos.flatMap((video) =>
              video.id ? [video.id] : [],
            )
          : []),
      ]),
    ];
    if (!ids.length) return undefined;
    return media.manifestOf(ids).catch(() => undefined);
  }
  // Translations into the site's other languages (PRD 60).
  const translations = createAnswerTranslations(db, { languages, now });
  const translationLive = isNotNull(answerTranslations.publishedAt);

  /**
   * Published translations of these answers into the languages the site
   * offers, by answer, in the site's order.
   */
  async function liveTranslations(ids: string[]) {
    const site = await languages();
    const byAnswer = new Map<
      string,
      (typeof answerTranslations.$inferSelect)[]
    >();
    if (ids.length === 0 || site.languages.length === 0)
      return { site, byAnswer };
    const rows = await db
      .select()
      .from(answerTranslations)
      .where(
        and(
          inArray(answerTranslations.answerId, ids),
          inArray(answerTranslations.language, site.languages),
          translationLive,
        ),
      );
    const order = (code: string) => site.languages.indexOf(code as never);
    rows.sort((a, b) => order(a.language) - order(b.language));
    for (const row of rows)
      byAnswer.set(row.answerId, [...(byAnswer.get(row.answerId) ?? []), row]);
    return { site, byAnswer };
  }
  /** Every language an answer is published in, when there's more than one. */
  function alternatesOf(
    slug: string,
    defaultLanguage: string,
    codes: string[],
  ): PageAlternate[] {
    if (codes.length === 0) return [];
    return [
      { language: defaultLanguage, path: answerPath(slug), isDefault: true },
      ...codes.map((language) => ({
        language,
        path: localisedAnswerPath(language, slug),
        isDefault: false,
      })),
    ];
  }

  /** Topics (in the writer's order) and authors for a set of answers. */
  async function cardsFor(rows: AnswerRow[]): Promise<AnswerCard[]> {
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
    const topicsOf = new Map<string, { slug: string; name: string }[]>();
    for (const { answerId, slug, name } of links)
      topicsOf.set(answerId, [
        ...(topicsOf.get(answerId) ?? []),
        { slug, name },
      ]);
    return rows.map((row) => {
      const author = row.authorId ? byId.get(row.authorId) : undefined;
      return {
        slug: row.slug,
        question: row.question,
        shortAnswer: row.shortAnswer,
        topics: topicsOf.get(row.id) ?? [],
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

  /** Every topic with published answers, busiest first. */
  async function topicCounts(): Promise<TopicCount[]> {
    const rows = await db
      .select({
        slug: topics.slug,
        name: topics.name,
        description: topics.description,
        descriptionFormat: topics.descriptionFormat,
        count: sql<number>`count(*)::int`,
      })
      .from(topics)
      .innerJoin(answerTopics, eq(answerTopics.topicId, topics.id))
      .innerJoin(answers, eq(answerTopics.answerId, answers.id))
      .where(published)
      .groupBy(topics.id)
      .orderBy(desc(sql`count(*)`), asc(topics.name));
    return rows.map(withFormat);
  }

  const inTopic = (slug: string) =>
    inArray(
      answers.id,
      db
        .select({ id: answerTopics.answerId })
        .from(answerTopics)
        .innerJoin(topics, eq(answerTopics.topicId, topics.id))
        .where(eq(topics.slug, slug)),
    );

  function authorDto(row: AuthorRow) {
    return {
      slug: row.slug,
      name: row.name,
      role: row.role,
      photoUrl: row.photoUrl,
      bio: row.bio,
      ...(isMarkdownFormat(row.bioFormat) ? { bioFormat: row.bioFormat } : {}),
      links: row.links,
    };
  }

  /** A topic's description format, only when it's formatted. */
  const withFormat = <T extends { descriptionFormat: string | null }>({
    descriptionFormat,
    ...topic
  }: T) => ({
    ...topic,
    ...(isMarkdownFormat(descriptionFormat) ? { descriptionFormat } : {}),
  });

  async function findAnswer(id: string) {
    const [row] = await db.select().from(answers).where(eq(answers.id, id));
    if (!row) throw notFound("answer");
    return row;
  }

  async function adminAnswer(row: AnswerRow): Promise<AdminAnswer> {
    const links = await db
      .select({ topicId: answerTopics.topicId })
      .from(answerTopics)
      .where(eq(answerTopics.answerId, row.id))
      .orderBy(asc(answerTopics.position));
    return {
      id: row.id,
      slug: row.slug,
      question: row.question,
      shortAnswer: row.shortAnswer,
      body: row.body,
      status: row.status as AnswerStatus,
      authorId: row.authorId,
      topicIds: links.map((link) => link.topicId),
      nextStep: row.nextStep ?? null,
      sources: row.sources,
      publishedAt: row.publishedAt ? iso(row.publishedAt) : null,
      createdAt: iso(row.createdAt),
      updatedAt: iso(row.updatedAt),
      agentDraftedAt: row.agentDraftedAt ? iso(row.agentDraftedAt) : null,
      revision: row.agentRevision ?? null,
      staleDays: staleDays(row),
      termLinks: row.termLinks,
      termLinkSkips: row.termLinkSkips,
      access: readAnswerAccess(row.access),
    };
  }

  /**
   * Days since a published answer last changed, when that's past
   * contentLimits.staleAfterDays (the content report's rule, PRD 38).
   */
  function staleDays(row: AnswerRow) {
    if (row.status !== "published") return null;
    const changed = Math.max(
      row.updatedAt.getTime(),
      row.publishedAt?.getTime() ?? 0,
    );
    const age = Math.floor((now().getTime() - changed) / dayMs);
    return age > contentLimits.staleAfterDays ? age : null;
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
            .values({ id: crypto.randomUUID(), slug, name, createdAt: now() })
            .onConflictDoUpdate({ target: topics.slug, set: { slug } })
            .returning({ id: topics.id })
        )[0]?.id;
      if (id && !ids.includes(id)) ids.push(id);
    }
    return ids;
  }

  async function fileUnder(tx: Transaction, answerId: string, ids: string[]) {
    await tx.delete(answerTopics).where(eq(answerTopics.answerId, answerId));
    if (ids.length)
      await tx
        .insert(answerTopics)
        .values(
          ids.map((topicId, position) => ({ answerId, topicId, position })),
        );
  }

  /** The answer's row, locked; refused when it changed since `base`. */
  async function lockedSince(tx: Transaction, id: string, base: string) {
    const [row] = await tx
      .select()
      .from(answers)
      .where(eq(answers.id, id))
      .for("update");
    if (!row) throw notFound("answer");
    if (new Date(base).getTime() !== row.updatedAt.getTime())
      throw new HTTPException(409, {
        message:
          "This answer changed since it was read. Read it again (get_answer) and redraft from the new version.",
        cause: { code: "CONFLICT" },
      });
    return row;
  }

  async function listAuthors(id?: string) {
    const rows = await db
      .select({
        author: authors,
        answers: sql<number>`count(${answers.id})::int`,
      })
      .from(authors)
      .leftJoin(answers, eq(answers.authorId, authors.id))
      .where(id ? eq(authors.id, id) : undefined)
      .groupBy(authors.id)
      .orderBy(asc(authors.name));
    return rows.map(({ author, answers: count }) => ({
      id: author.id,
      userId: author.userId,
      ...authorDto(author),
      answers: count,
      updatedAt: iso(author.updatedAt),
    }));
  }

  async function listTopics(id?: string) {
    const rows = await db
      .select({
        id: topics.id,
        slug: topics.slug,
        name: topics.name,
        description: topics.description,
        descriptionFormat: topics.descriptionFormat,
        answers: sql<number>`count(${answers.id})::int`,
        published: sql<number>`(count(${answers.id}) filter (where ${answers.status} = 'published'))::int`,
      })
      .from(topics)
      .leftJoin(answerTopics, eq(answerTopics.topicId, topics.id))
      .leftJoin(answers, eq(answerTopics.answerId, answers.id))
      .where(id ? eq(topics.id, id) : undefined)
      .groupBy(topics.id)
      .orderBy(asc(topics.name));
    return rows.map(withFormat);
  }

  async function oneAuthor(id: string) {
    const [author] = await listAuthors(id);
    if (!author) throw notFound("author");
    return author;
  }

  async function oneTopic(id: string) {
    const [topic] = await listTopics(id);
    if (!topic) throw notFound("topic");
    return topic;
  }

  async function publishedCount() {
    const [row] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(answers)
      .where(published);
    return row?.count ?? 0;
  }

  return {
    /** Translations into the site's other languages (PRD 60). */
    translations,

    /* Public: published answers only ------------------------------- */

    async library(query: AnswerLibraryQuery): Promise<AnswerLibrary> {
      const words = searchWords(query.q);
      const filters: (SQL | undefined)[] = [published];
      for (const word of words)
        filters.push(
          or(
            ilike(answers.question, contains(word)),
            ilike(answers.shortAnswer, contains(word)),
            and(openExplanation, ilike(answers.body, contains(word))),
          ),
        );
      if (query.topic) filters.push(inTopic(query.topic));
      // A question that holds the whole search outranks one that doesn't.
      const rank = words.length
        ? [
            sql`case when ${answers.question} ilike ${contains(words.join(" "))} then 0 when ${answers.question} ilike ${contains(words[0] ?? "")} then 1 else 2 end`,
          ]
        : [];
      const [rows, total, topicList] = await Promise.all([
        db
          .select()
          .from(answers)
          .where(and(...filters))
          .orderBy(...rank, desc(answers.publishedAt), asc(answers.id))
          .limit(query.limit ?? 100),
        publishedCount(),
        topicCounts(),
      ]);
      return {
        answers: await cardsFor(rows),
        topics: topicList,
        total,
      };
    },

    /**
     * A published answer. With a language (PRD 60), its published
     * translation into it, related answers translated into it too; a 404
     * when there's none or the site doesn't offer the language.
     */
    async answer(
      slug: string,
      {
        language = null,
        reader,
        allowDraft = false,
      }: {
        language?: string | null;
        // Locks on answers (PRD 94, part B): without a reader, a locked
        // answer's explanation is sealed for everyone.
        reader?: AnswerReader;
        // Internal: only for the editor's page preview when an admin asks.
        allowDraft?: boolean;
      } = {},
    ): Promise<AnswerPage> {
      const [[row], site] = await Promise.all([
        db
          .select()
          .from(answers)
          .where(
            allowDraft
              ? eq(answers.slug, slug)
              : and(eq(answers.slug, slug), published),
          ),
        languages(),
      ]);
      if (!row) throw notFound("answer");
      if (language && !site.languages.includes(language as never))
        throw notFound("answer");
      const { byAnswer } = await liveTranslations([row.id]);
      const live = byAnswer.get(row.id) ?? [];
      const copy = language
        ? live.find((item) => item.language === language)
        : undefined;
      const words = copy?.published;
      if (language && (!copy || !words)) throw notFound("answer");
      // Related: most topics in common first, then the newest; topped up
      // with the latest answers so the page never ends empty-handed. On a
      // translation, only answers published in its language.
      const shared = sql<number>`(
        select count(*)::int from ${answerTopics} mine
        join ${answerTopics} theirs on theirs.topic_id = mine.topic_id
        where mine.answer_id = ${row.id} and theirs.answer_id = ${answers.id}
      )`;
      const relatedQuery = language
        ? db
            .select({ answer: answers, words: answerTranslations.published })
            .from(answers)
            .innerJoin(
              answerTranslations,
              and(
                eq(answerTranslations.answerId, answers.id),
                eq(answerTranslations.language, language),
                translationLive,
              ),
            )
            .where(and(published, ne(answers.id, row.id)))
            .orderBy(desc(shared), desc(answers.publishedAt), asc(answers.id))
            .limit(answerLimits.related)
        : db
            .select({ answer: answers })
            .from(answers)
            .where(and(published, ne(answers.id, row.id)))
            .orderBy(desc(shared), desc(answers.publishedAt), asc(answers.id))
            .limit(answerLimits.related);
      const [relatedRows, author] = await Promise.all([
        relatedQuery as Promise<
          { answer: AnswerRow; words?: AnswerWords | null }[]
        >,
        row.authorId
          ? db
              .select()
              .from(authors)
              .where(eq(authors.id, row.authorId))
              .then(([found]) => found)
          : Promise.resolve(undefined),
      ]);
      // A translation's words over the original's.
      const translated = (
        source: AnswerRow,
        over?: AnswerWords | null,
      ): AnswerRow => (over ? { ...source, ...over } : source);
      const [card, ...related] = await cardsFor([
        translated(row, words),
        ...relatedRows.map((item) => translated(item.answer, item.words)),
      ]);
      if (!card) throw notFound("answer");
      const alternates = alternatesOf(
        slug,
        site.defaultLanguage,
        live.map((item) => item.language),
      );
      // Its lock (part B): the explanation is cut out for a visitor it
      // doesn't pass, unless a free read opens it. The question and short
      // answer always show.
      const lock = answerLock(row.access, now());
      const viewer = lock
        ? ((await reader?.viewer({ email: asksEmail(lock.rule) })) ??
          everyoneViewer)
        : everyoneViewer;
      const passed = !lock || passes(lock.rule, viewer);
      const { read, opened } = await meterOpen(
        lock,
        viewer,
        reader?.meter && (async () => (await reader.meter?.(row.id)) ?? null),
      );
      const sealed = lock && !passed && !opened ? lock : null;
      const paywall = sealed
        ? ((await reader?.paywall(sealed.paywall, sealed.rule)) ?? null)
        : null;
      // A sealed answer's explanation isn't sent, nor its videos and images.
      const body = sealed ? "" : (words?.body ?? row.body);
      const library = await mediaOf(body);
      return {
        ...(lock
          ? {
              paywalled: true,
              signedIn: viewer.signedIn,
              timeZone: site.timeZone || "UTC",
            }
          : {}),
        ...(sealed
          ? {
              sealed: {
                rule: sealed.rule,
                paywall: paywall?.id ?? null,
                opensAt: sealed.opensAt ?? null,
                ...(sealed.meter ? { meter: true } : {}),
              },
              ...(paywall ? { paywalls: [paywall] } : {}),
            }
          : {}),
        ...(read ? { meter: read } : {}),
        answer: {
          ...card,
          // Dated by the translation's last publish when that's later.
          ...(copy?.publishedAt && copy.publishedAt > row.updatedAt
            ? { updatedAt: iso(copy.publishedAt) }
            : {}),
          body,
          author: author ? authorDto(author) : null,
          nextStep: row.nextStep ?? { ...defaultNextStep },
          // Sealed: where the explanation came from goes with it.
          sources: sealed ? [] : row.sources,
          termLinks: row.termLinks,
          termLinkSkips: row.termLinkSkips,
        },
        related,
        language: language ?? site.defaultLanguage,
        path: localisedAnswerPath(language, slug),
        ...(alternates.length > 1 ? { alternates } : {}),
        ...(library ? { media: library } : {}),
      };
    },

    /**
     * What the page editor previews the Answer page with (PRD 159, part A):
     * published answers (plus drafts for admins) and the chosen one as its
     * page shows it. Never returns a draft when `drafts` is false.
     */
    async pagePreview(
      slug?: string,
      { drafts = false }: { drafts?: boolean } = {},
    ): Promise<AnswerPagePreview> {
      const rows = await db
        .select({
          id: answers.id,
          slug: answers.slug,
          question: answers.question,
          status: answers.status,
        })
        .from(answers)
        .where(drafts ? undefined : published)
        .orderBy(
          desc(answers.publishedAt),
          desc(answers.updatedAt),
          asc(answers.id),
        );
      const items = rows.map((row) => ({
        id: row.id,
        slug: row.slug,
        question: row.question,
        status: row.status as AnswerStatus,
      }));
      const picked =
        (slug ? items.find((item) => item.slug === slug) : undefined) ??
        items.find((item) => item.status === "published") ??
        items[0];
      if (!picked) return { items, shown: null };
      const page = await this.answer(picked.slug, { allowDraft: drafts }).catch(
        () => null,
      );
      if (!page) return { items, shown: null };
      const shown: SiteAnswer = {
        ...page,
        ...(picked.status !== "published" ? { preview: true } : {}),
      };
      return { items, shown };
    },

    async topic(slug: string): Promise<TopicPage> {
      const [topicList, total, rows] = await Promise.all([
        topicCounts(),
        publishedCount(),
        db
          .select()
          .from(answers)
          .where(and(published, inTopic(slug)))
          .orderBy(desc(answers.publishedAt), asc(answers.id)),
      ]);
      const topic = topicList.find((item) => item.slug === slug);
      if (!topic) throw notFound("topic");
      return {
        topic,
        answers: await cardsFor(rows),
        topics: topicList,
        total,
      };
    },

    async author(slug: string): Promise<AuthorPage> {
      const [row] = await db
        .select()
        .from(authors)
        .where(eq(authors.slug, slug));
      if (!row) throw notFound("author");
      const rows = await db
        .select()
        .from(answers)
        .where(and(published, eq(answers.authorId, row.id)))
        .orderBy(desc(answers.publishedAt), asc(answers.id));
      if (rows.length === 0) throw notFound("author");
      const cards = await cardsFor(rows);
      const seen = new Map<string, string>();
      for (const card of cards)
        for (const topic of card.topics) seen.set(topic.slug, topic.name);
      return {
        author: authorDto(row),
        answers: cards,
        topics: [...seen].map(([slug, name]) => ({ slug, name })),
      };
    },

    /** The newest published answers, for the RSS feed. */
    async feed(limit = 50): Promise<FeedItem[]> {
      const rows = await db
        .select()
        .from(answers)
        .where(published)
        .orderBy(desc(answers.publishedAt), asc(answers.id))
        .limit(limit);
      const cards = await cardsFor(rows);
      return cards.map((card) => ({
        slug: card.slug,
        question: card.question,
        shortAnswer: card.shortAnswer,
        author: card.author?.name ?? null,
        topics: card.topics.map((topic) => topic.name),
        publishedAt: new Date(card.publishedAt),
      }));
    },

    /** Published answers, topics and authors for the sitemap and llms files. */
    /** Old answer, topic and author addresses and where they go now. */
    async redirectMap() {
      const [answerRows, topicRows, authorRows] = await Promise.all([
        db
          .select({ from: answerRedirects.fromPath, slug: answers.slug })
          .from(answerRedirects)
          .innerJoin(answers, eq(answers.id, answerRedirects.answerId))
          .where(published),
        db
          .select({ from: answerRedirects.fromPath, slug: topics.slug })
          .from(answerRedirects)
          .innerJoin(topics, eq(topics.id, answerRedirects.topicId)),
        db
          .select({ from: answerRedirects.fromPath, slug: authors.slug })
          .from(answerRedirects)
          .innerJoin(authors, eq(authors.id, answerRedirects.authorId)),
      ]);
      return new Map<string, string>([
        ...answerRows.map((row) => [row.from, answerPath(row.slug)] as const),
        ...topicRows.map((row) => [row.from, topicPath(row.slug)] as const),
        ...authorRows.map((row) => [row.from, authorPath(row.slug)] as const),
      ]);
    },

    /**
     * A published answer's lock as it stands now (PRD 94, part B), or null
     * for an open one, for the server's render of its page.
     */
    async lockAt(slug: string) {
      const [row] = await db
        .select({ access: answers.access })
        .from(answers)
        .where(and(eq(answers.slug, slug), published));
      return row ? answerLock(row.access, now()) : null;
    },

    async seoEntries(): Promise<SeoEntry[]> {
      const rows = await db
        .select()
        .from(answers)
        .where(published)
        .orderBy(desc(answers.publishedAt), asc(answers.id));
      if (rows.length === 0) return [];
      const cards = await cardsFor(rows);
      const newest = (list: AnswerRow[]) =>
        iso(new Date(Math.max(...list.map((row) => row.updatedAt.getTime()))));
      const entries: SeoEntry[] = [
        {
          path: answersPath,
          title: "Answers",
          description: `${rows.length} answers to the questions buyers ask.`,
          lastmod: newest(rows),
          text: cards
            .map((card) => `${card.question}\n${card.shortAnswer}`)
            .join("\n\n"),
          hub: true,
        },
      ];
      // Each published translation (PRD 60) is an entry of its own, every
      // language listing the others for hreflang.
      const { site, byAnswer } = await liveTranslations(
        rows.map((row) => row.id),
      );
      // A locked answer's explanation (part B) isn't in the llms files or
      // the site's search: what everyone sees is.
      const words = (row: AnswerWords, locked: boolean) =>
        locked
          ? `${row.question}\n\n${row.shortAnswer}`
          : `${row.question}\n\n${row.shortAnswer}\n\n${markdownText(row.body)}`;
      const at = now();
      rows.forEach((row) => {
        const lock = answerLock(row.access, at);
        const locked = lock !== null;
        // An early-access lock's date: the search index reads it again then.
        const until = lock?.opensAt ?? undefined;
        const live = byAnswer.get(row.id) ?? [];
        const links = hreflangLinks(
          alternatesOf(
            row.slug,
            site.defaultLanguage,
            live.map((item) => item.language),
          ),
        );
        const alternates = links.length > 0 ? links : undefined;
        entries.push({
          path: answerPath(row.slug),
          title: row.question,
          description: snippetOf(row.shortAnswer),
          lastmod: iso(row.updatedAt),
          text: words(row, locked),
          alternates,
          until,
        });
        for (const copy of live) {
          if (!copy.published || !copy.publishedAt) continue;
          entries.push({
            path: localisedAnswerPath(copy.language, row.slug),
            title: copy.published.question,
            description: snippetOf(copy.published.shortAnswer),
            lastmod: iso(copy.publishedAt),
            text: words(copy.published, locked),
            alternates,
            until,
          });
        }
      });
      for (const topic of await topicCounts()) {
        const inIt = rows.filter((_, index) =>
          cards[index]?.topics.some((item) => item.slug === topic.slug),
        );
        entries.push({
          path: topicPath(topic.slug),
          title: topic.name,
          description:
            shortTextPlain(topic.description, topic.descriptionFormat) ||
            `Answers about ${topic.name.toLowerCase()}.`,
          lastmod: newest(inIt),
          text: inIt.map((row) => row.question).join("\n"),
          hub: true,
        });
      }
      const authorIds = [...new Set(rows.map((row) => row.authorId))].filter(
        Boolean,
      ) as string[];
      const people = authorIds.length
        ? await db.select().from(authors).where(inArray(authors.id, authorIds))
        : [];
      for (const person of people) {
        const theirs = rows.filter((row) => row.authorId === person.id);
        const bio = shortTextPlain(person.bio, person.bioFormat);
        entries.push({
          path: authorPath(person.slug),
          title: person.name,
          description: bio ? snippetOf(bio) : `Answers by ${person.name}.`,
          lastmod: newest(theirs),
          text: [person.role, bio, ...theirs.map((row) => row.question)]
            .filter(Boolean)
            .join("\n"),
          hub: true,
        });
      }
      return entries;
    },

    /* Admin ---------------------------------------------------------- */

    /**
     * Every answer for the admin, most recently edited first, with the
     * agent-draft and staleness flags (PRD 59). Counts are before the
     * filters and search.
     */
    async list(query: {
      q?: string;
      status?: AnswerStatus;
      show?: AnswerListView;
    }) {
      const rows = await db
        .select({ answer: answers, authorName: authors.name })
        .from(answers)
        .leftJoin(authors, eq(answers.authorId, authors.id))
        .orderBy(desc(answers.updatedAt), asc(answers.id));
      const falling = await fallingPaths(
        db,
        rows
          .filter(({ answer }) => answer.status === "published")
          .map(({ answer }) => answerPath(answer.slug)),
        now(),
      );
      const flagged = rows.map((row) => {
        const { answer } = row;
        const stale = staleDays(answer);
        const fell = falling.has(answerPath(answer.slug));
        return {
          ...row,
          stale,
          falling: fell,
          needsRefresh: stale !== null || fell,
          byAgent:
            answer.agentDraftedAt !== null || answer.agentRevision !== null,
        };
      });
      const words = searchWords(query.q);
      const shown = flagged.filter(({ answer, byAgent, needsRefresh }) => {
        if (query.status && answer.status !== query.status) return false;
        if (query.show === "agent" && !byAgent) return false;
        if (query.show === "stale" && !needsRefresh) return false;
        const text =
          `${answer.question} ${answer.slug} ${answer.shortAnswer}`.toLowerCase();
        return words.every((word) => text.includes(word));
      });
      const cards = await cardsFor(shown.map((row) => row.answer));
      const count = (test: (row: (typeof flagged)[number]) => boolean) =>
        flagged.filter(test).length;
      return {
        answers: shown.map(
          (
            { answer, authorName, stale, falling: fell, byAgent },
            index,
          ): AdminAnswerSummary => ({
            id: answer.id,
            slug: answer.slug,
            question: answer.question,
            status: answer.status as AnswerStatus,
            authorName,
            topics: cards[index]?.topics ?? [],
            words: countWords(
              `${answer.shortAnswer} ${markdownText(answer.body)}`,
            ),
            publishedAt: answer.publishedAt ? iso(answer.publishedAt) : null,
            updatedAt: iso(answer.updatedAt),
            draftedByAgent: byAgent,
            revisionWaiting: answer.agentRevision !== null,
            staleDays: stale,
            falling: fell,
          }),
        ),
        counts: {
          all: flagged.length,
          draft: count((row) => row.answer.status === "draft"),
          published: count((row) => row.answer.status === "published"),
          agent: count((row) => row.byAgent),
          stale: count((row) => row.needsRefresh),
        },
      };
    },

    /**
     * An agent's draft (PRD 59): a new draft answer, a redraft of a draft,
     * or, for a published answer, a revision kept beside it so the live page
     * doesn't change. Never publishes. A redraft needs the updatedAt the
     * agent read and is refused with CONFLICT when the answer moved since.
     * Links are checked by the caller, which knows the site's addresses.
     * `byPerson`: a person made it (support's Make it an answer, PRD 142),
     * so it isn't marked "Drafted by an agent".
     */
    async draft(
      actorId: string,
      input: AnswerDraftInput,
      { byPerson = false }: { byPerson?: boolean } = {},
    ) {
      const at = now();
      const { answerId, updatedAt } = input;
      if (!answerId) {
        const slug = input.slug ?? slugFrom(input.question);
        if (!slug)
          throw new HTTPException(400, {
            message: "Give the answer an address (slug)",
          });
        const people = await db
          .select({ id: authors.id, userId: authors.userId })
          .from(authors)
          .limit(50);
        const authorId =
          people.find((person) => person.userId === actorId)?.id ??
          (people.length === 1 ? people[0]?.id : undefined) ??
          null;
        // An old address that still redirects keeps working: an agent's
        // draft doesn't take it over before anyone publishes.
        const [redirect] = await db
          .select({ fromPath: answerRedirects.fromPath })
          .from(answerRedirects)
          .where(eq(answerRedirects.fromPath, answerPath(slug)))
          .limit(1);
        if (redirect)
          throw new HTTPException(409, {
            message: `${answerPath(slug)} is an old address that redirects to another answer. Pick another slug.`,
            cause: { code: "CONFLICT" },
          });
        const id = crypto.randomUUID();
        await guarded(() =>
          db.transaction(async (tx) => {
            await tx.insert(answers).values({
              id,
              slug,
              question: input.question,
              shortAnswer: input.shortAnswer,
              body: input.body,
              sources: input.sources,
              authorId,
              agentDraftedAt: byPerson ? null : at,
              updatedBy: actorId,
              createdAt: at,
              updatedAt: at,
            });
            await fileUnder(tx, id, await topicIdsFor(tx, input.topics ?? []));
          }),
        );
        return {
          outcome: "created" as const,
          answer: await adminAnswer(await findAnswer(id)),
        };
      }
      if (!updatedAt)
        throw new HTTPException(400, {
          message:
            "Send the updatedAt get_answer returned with answerId, so a newer edit isn't overwritten",
        });
      const outcome = await guarded(() =>
        db.transaction(async (tx) => {
          const row = await lockedSince(tx, answerId, updatedAt);
          const current = await tx
            .select({ topicId: answerTopics.topicId })
            .from(answerTopics)
            .where(eq(answerTopics.answerId, answerId))
            .orderBy(asc(answerTopics.position));
          const topicIds = input.topics
            ? await topicIdsFor(tx, input.topics)
            : current.map((link) => link.topicId);
          if (row.status === "published") {
            // The live answer stays; a person publishes or discards this.
            if (row.agentRevision)
              throw new HTTPException(409, {
                message:
                  "An agent revision is already waiting on this answer. A person publishes or discards it in Admin → Answers before another can be drafted.",
                cause: { code: "CONFLICT" },
              });
            await tx
              .update(answers)
              .set({
                agentRevision: {
                  question: input.question,
                  shortAnswer: input.shortAnswer,
                  body: input.body,
                  topicIds,
                  sources: input.sources,
                  note: input.note,
                  baseUpdatedAt: iso(row.updatedAt),
                  draftedAt: iso(at),
                },
              })
              .where(eq(answers.id, answerId));
            return "revised" as const;
          }
          await tx
            .update(answers)
            .set({
              question: input.question,
              shortAnswer: input.shortAnswer,
              body: input.body,
              sources: input.sources,
              agentDraftedAt: at,
              updatedBy: actorId,
              updatedAt: at,
            })
            .where(eq(answers.id, answerId));
          if (input.topics) await fileUnder(tx, answerId, topicIds);
          return "redrafted" as const;
        }),
      );
      return { outcome, answer: await adminAnswer(await findAnswer(answerId)) };
    },

    /** Puts an agent's waiting revision live, as a person's edit. */
    async publishRevision(actorId: string, id: string) {
      await db.transaction(async (tx) => {
        const [row] = await tx
          .select()
          .from(answers)
          .where(eq(answers.id, id))
          .for("update");
        if (!row) throw notFound("answer");
        const revision = row.agentRevision;
        if (!revision)
          throw new HTTPException(404, {
            message: "There's no agent revision waiting on this answer",
          });
        if (row.status !== "published")
          throw new HTTPException(409, {
            message:
              "This answer was unpublished after the agent drafted its revision. Discard the revision, or publish the answer first.",
            cause: { code: "CONFLICT" },
          });
        if (
          new Date(revision.baseUpdatedAt).getTime() !== row.updatedAt.getTime()
        )
          throw new HTTPException(409, {
            message:
              "The answer changed after the agent read it, so publishing the revision would undo that change. Discard it, or ask the agent to redraft.",
            cause: { code: "CONFLICT" },
          });
        const issues = publishIssues(revision);
        if (issues.length)
          throw new HTTPException(400, { message: issues.join(". ") });
        // Topics deleted since the agent drafted are left out.
        const still = revision.topicIds.length
          ? await tx
              .select({ id: topics.id })
              .from(topics)
              .where(inArray(topics.id, revision.topicIds))
          : [];
        const kept = new Set(still.map((topic) => topic.id));
        await tx
          .update(answers)
          .set({
            question: revision.question,
            shortAnswer: revision.shortAnswer,
            body: revision.body,
            sources: revision.sources,
            agentRevision: null,
            agentDraftedAt: null,
            status: "published",
            publishedAt: row.publishedAt ?? now(),
            updatedBy: actorId,
            updatedAt: now(),
          })
          .where(eq(answers.id, id));
        await fileUnder(
          tx,
          id,
          revision.topicIds.filter((topicId) => kept.has(topicId)),
        );
      });
      return adminAnswer(await findAnswer(id));
    },

    /** Drops an agent's waiting revision; the live answer is unchanged. */
    async discardRevision(id: string) {
      const [row] = await db
        .update(answers)
        .set({ agentRevision: null })
        .where(and(eq(answers.id, id), isNotNull(answers.agentRevision)))
        .returning();
      if (!row) {
        await findAnswer(id);
        throw new HTTPException(404, {
          message: "There's no agent revision waiting on this answer",
        });
      }
      return adminAnswer(row);
    },

    async get(id: string) {
      return adminAnswer(await findAnswer(id));
    },

    async create(actorId: string, input: AnswerCreate) {
      const at = now();
      // The writer's own author profile when they have one, else the only
      // author there is: one less field to fill in.
      const people = await db
        .select({ id: authors.id, userId: authors.userId })
        .from(authors)
        .limit(50);
      const authorId =
        people.find((person) => person.userId === actorId)?.id ??
        (people.length === 1 ? people[0]?.id : undefined) ??
        null;
      await db
        .delete(answerRedirects)
        .where(eq(answerRedirects.fromPath, answerPath(input.slug)));
      const [row] = await guarded(() =>
        db
          .insert(answers)
          .values({
            id: crypto.randomUUID(),
            slug: input.slug,
            question: input.question,
            authorId,
            updatedBy: actorId,
            createdAt: at,
            updatedAt: at,
          })
          .returning(),
      );
      if (!row) throw new Error("The answer was not created");
      return adminAnswer(row);
    },

    /**
     * A person's edit from the admin. It clears "Drafted by an agent"; with
     * `baseUpdatedAt` it's refused with CONFLICT when the answer changed
     * since (an agent redrafted it meanwhile).
     */
    async update(actorId: string, id: string, input: AnswerUpdate) {
      const { topicIds, baseUpdatedAt, ...fields } = input;
      const current = await findAnswer(id);
      // A live answer keeps what publishing required.
      if (current.status === "published") {
        const issues = publishIssues({ ...current, ...fields });
        if (issues.length)
          throw new HTTPException(400, { message: issues.join(". ") });
      }
      await guarded(() =>
        db.transaction(async (tx) => {
          if (baseUpdatedAt) {
            const [locked] = await tx
              .select({ updatedAt: answers.updatedAt })
              .from(answers)
              .where(eq(answers.id, id))
              .for("update");
            if (
              locked &&
              new Date(baseUpdatedAt).getTime() !== locked.updatedAt.getTime()
            )
              throw new HTTPException(409, {
                message:
                  "This answer changed elsewhere since you opened it. Reload to see it.",
                cause: { code: "CONFLICT" },
              });
          }
          // Links to an answer that has been live keep working after a rename.
          if (fields.slug && fields.slug !== current.slug)
            await moveAddress(
              tx,
              current.publishedAt ? answerPath(current.slug) : null,
              answerPath(fields.slug),
              { answerId: id },
              now(),
            );
          await tx
            .update(answers)
            .set({
              ...fields,
              agentDraftedAt: null,
              updatedBy: actorId,
              updatedAt: now(),
            })
            .where(eq(answers.id, id));
          if (topicIds) {
            await tx.delete(answerTopics).where(eq(answerTopics.answerId, id));
            if (topicIds.length)
              await tx.insert(answerTopics).values(
                topicIds.map((topicId, position) => ({
                  answerId: id,
                  topicId,
                  position,
                })),
              );
          }
        }),
      );
      return adminAnswer(await findAnswer(id));
    },

    /**
     * Puts the answer live. With `baseUpdatedAt` (the editor sends the
     * version on screen) it's refused with CONFLICT when the answer changed
     * since, so an agent's redraft can't go live unseen.
     */
    async publish(actorId: string, id: string, baseUpdatedAt?: string) {
      const row = await db.transaction(async (tx) => {
        const [current] = await tx
          .select()
          .from(answers)
          .where(eq(answers.id, id))
          .for("update");
        if (!current) throw notFound("answer");
        if (
          baseUpdatedAt &&
          new Date(baseUpdatedAt).getTime() !== current.updatedAt.getTime()
        )
          throw new HTTPException(409, {
            message:
              "This answer changed since you opened it. Reload to see the new version before publishing.",
            cause: { code: "CONFLICT" },
          });
        const issues = publishIssues(current);
        if (issues.length)
          throw new HTTPException(400, { message: issues.join(". ") });
        const [published] = await tx
          .update(answers)
          .set({
            status: "published",
            publishedAt: current.publishedAt ?? now(),
            // Going live is a change: dates and sitemaps shouldn't predate it.
            updatedAt: now(),
            updatedBy: actorId,
            // A person published it: no longer only an agent's draft.
            agentDraftedAt: null,
          })
          .where(eq(answers.id, id))
          .returning();
        return published;
      });
      if (!row) throw notFound("answer");
      return adminAnswer(row);
    },

    async unpublish(actorId: string, id: string) {
      // A new version: an agent's revision or redraft based on the live
      // answer no longer applies.
      const [row] = await db
        .update(answers)
        .set({ status: "draft", updatedBy: actorId, updatedAt: now() })
        .where(eq(answers.id, id))
        .returning();
      if (!row) throw notFound("answer");
      return adminAnswer(row);
    },

    async remove(id: string) {
      const [row] = await db
        .delete(answers)
        .where(eq(answers.id, id))
        .returning({ id: answers.id });
      if (!row) throw notFound("answer");
    },

    /* Authors -------------------------------------------------------- */

    authors: listAuthors,

    async createAuthor(input: AuthorInput) {
      const values = authorInputSchema.parse(input);
      const at = now();
      await db
        .delete(answerRedirects)
        .where(eq(answerRedirects.fromPath, authorPath(values.slug)));
      const [row] = await guarded(() =>
        db
          .insert(authors)
          .values({
            id: crypto.randomUUID(),
            ...values,
            createdAt: at,
            updatedAt: at,
          })
          .returning(),
      );
      if (!row) throw new Error("The author was not created");
      return oneAuthor(row.id);
    },

    async updateAuthor(id: string, input: AuthorUpdate) {
      // A bio sent without its format is plain text (PRD 97 part B): the
      // format travels with the words, so a stored "markdown" never applies
      // to words that weren't checked as Markdown.
      const values =
        input.bio !== undefined && input.bioFormat === undefined
          ? { ...input, bioFormat: null }
          : input;
      const [row] = await guarded(() =>
        db.transaction(async (tx) => {
          const [before] = await tx
            .select({ slug: authors.slug, bio: authors.bio })
            .from(authors)
            .where(eq(authors.id, id))
            .for("update");
          // Formatting the stored bio checks it as Markdown, as sending it
          // with its format would.
          if (before && input.bio === undefined)
            refuseUnsafeShortText(before.bio, input.bioFormat);
          if (before && input.slug && input.slug !== before.slug)
            await moveAddress(
              tx,
              authorPath(before.slug),
              authorPath(input.slug),
              { authorId: id },
              now(),
            );
          return tx
            .update(authors)
            .set({ ...values, updatedAt: now() })
            .where(eq(authors.id, id))
            .returning();
        }),
      );
      if (!row) throw notFound("author");
      return oneAuthor(id);
    },

    async removeAuthor(id: string) {
      const [row] = await db
        .delete(authors)
        .where(eq(authors.id, id))
        .returning({ id: authors.id });
      if (!row) throw notFound("author");
    },

    /* Topics --------------------------------------------------------- */

    topics: listTopics,

    async createTopic(input: TopicInput) {
      const values = topicInputSchema.parse(input);
      await db
        .delete(answerRedirects)
        .where(eq(answerRedirects.fromPath, topicPath(values.slug)));
      const [row] = await guarded(() =>
        db
          .insert(topics)
          .values({ id: crypto.randomUUID(), ...values, createdAt: now() })
          .returning(),
      );
      if (!row) throw new Error("The topic was not created");
      return oneTopic(row.id);
    },

    async updateTopic(id: string, input: TopicUpdate) {
      // A description sent without its format is plain text, as for bios.
      const values =
        input.description !== undefined && input.descriptionFormat === undefined
          ? { ...input, descriptionFormat: null }
          : input;
      const [row] = await guarded(() =>
        db.transaction(async (tx) => {
          const [before] = await tx
            .select({ slug: topics.slug, description: topics.description })
            .from(topics)
            .where(eq(topics.id, id))
            .for("update");
          if (before && input.description === undefined)
            refuseUnsafeShortText(before.description, input.descriptionFormat);
          if (before && input.slug && input.slug !== before.slug)
            await moveAddress(
              tx,
              topicPath(before.slug),
              topicPath(input.slug),
              { topicId: id },
              now(),
            );
          return tx
            .update(topics)
            .set(values)
            .where(eq(topics.id, id))
            .returning();
        }),
      );
      if (!row) throw notFound("topic");
      return oneTopic(id);
    },

    async removeTopic(id: string) {
      const [row] = await db
        .delete(topics)
        .where(eq(topics.id, id))
        .returning({ id: topics.id });
      if (!row) throw notFound("topic");
    },

    /* The site template's library -------------------------------------- */

    /**
     * Adds the template's authors, topics and answers, published. Anything
     * whose address is taken is left alone, so it never overwrites.
     */
    async installTemplate(actorId: string | null) {
      const at = now();
      const seed = templateAnswers;
      await db
        .insert(authors)
        .values(
          seed.authors.map((author) => ({
            id: crypto.randomUUID(),
            ...author,
            createdAt: at,
            updatedAt: at,
          })),
        )
        .onConflictDoNothing({ target: authors.slug });
      await db
        .insert(topics)
        .values(
          seed.topics.map((topic) => ({
            id: crypto.randomUUID(),
            ...topic,
            createdAt: at,
          })),
        )
        .onConflictDoNothing({ target: topics.slug });
      const [people, subjects] = await Promise.all([
        db
          .select({ id: authors.id, slug: authors.slug })
          .from(authors)
          .where(
            inArray(
              authors.slug,
              seed.authors.map((author) => author.slug),
            ),
          ),
        db
          .select({ id: topics.id, slug: topics.slug })
          .from(topics)
          .where(
            inArray(
              topics.slug,
              seed.topics.map((topic) => topic.slug),
            ),
          ),
      ]);
      const rows = seed.answers.map((answer) => {
        // Spread the dates out, newest first, so the library reads as kept.
        const date = new Date(at.getTime() - answer.daysAgo * 86_400_000);
        return {
          id: crypto.randomUUID(),
          slug: answer.slug,
          question: answer.question,
          shortAnswer: answer.shortAnswer,
          body: answer.body,
          authorId:
            people.find((person) => person.slug === answer.author)?.id ?? null,
          status: "published",
          nextStep: answer.nextStep ?? null,
          publishedAt: date,
          updatedBy: actorId,
          createdAt: date,
          updatedAt: date,
        };
      });
      const created = await db
        .insert(answers)
        .values(rows)
        .onConflictDoNothing({ target: answers.slug })
        .returning({ id: answers.id, slug: answers.slug });
      const links = created.flatMap((row) => {
        const answer = seed.answers.find((item) => item.slug === row.slug);
        return (answer?.topics ?? []).flatMap((slug, position) => {
          const topic = subjects.find((item) => item.slug === slug);
          return topic
            ? [{ answerId: row.id, topicId: topic.id, position }]
            : [];
        });
      });
      if (links.length) await db.insert(answerTopics).values(links);
      return { created: created.map((row) => row.slug) };
    },
  };
}
export type Answers = ReturnType<typeof createAnswers>;
