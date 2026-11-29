/*
 * Answer translations (PRD 60): an answer's question, short answer and body
 * in one of the site's other languages, beside the original. A translation
 * has its own draft and published copy; visitors see it at
 * `/<language>/answers/<slug>` once it and the original are published and
 * the language is on in Site settings. Agents translate through
 * get_answer_text and save_answer_translation, which only ever write the
 * draft; a person publishes it in Admin → Answers.
 */
import {
  type AnswerTextKey,
  type AnswerTranslation,
  type AnswerTranslationSummary,
  type AnswerTranslationUpdate,
  type AnswerWords,
  answerLimits,
  answerOutline,
  answerTextKeys,
  answerTextLabels,
  localisedAnswerPath,
  outdatedKeys,
  publishIssues,
  type SiteLanguageCode,
  type SiteLanguagesInput,
  siteLanguage,
} from "@repo/contracts";
import { and, type Database, eq, schema } from "@repo/db";
import { HTTPException } from "hono/http-exception";
import { linkChanges, markdownFragments } from "../agent-tools/links.js";

const { answers, answerTranslations } = schema;
type Row = typeof answerTranslations.$inferSelect;
type Original = Pick<
  typeof answers.$inferSelect,
  "id" | "slug" | "status" | "question" | "shortAnswer" | "body"
>;

const notFound = () =>
  new HTTPException(404, { message: "That translation doesn't exist" });
const conflict = (message: string) =>
  new HTTPException(409, { message, cause: { code: "CONFLICT" } });

const wordsOf = (row: AnswerWords): AnswerWords => ({
  question: row.question,
  shortAnswer: row.shortAnswer,
  body: row.body,
});
const sameWords = (a: AnswerWords, b: AnswerWords) =>
  answerTextKeys.every((key) => a[key] === b[key]);
/** A version an agent or editor read, compared as a time. */
const sameVersion = (base: string | null, current: Date | null) =>
  base === null || current === null
    ? base === current
    : new Date(base).getTime() === current.getTime();
/** The ids the page gives the body's ## and ### headings. */
const headingIds = (body: string) =>
  new Set(answerOutline(body).map((item) => item.id));
const nameOf = (language: string) => siteLanguage(language)?.name ?? language;
const listed = (items: string[]) =>
  items.length > 3
    ? `${items.slice(0, 3).join(", ")} and ${items.length - 3} more`
    : items.join(", ");

function summary(row: Row, original: Original): AnswerTranslationSummary {
  return {
    answerId: row.answerId,
    language: row.language as SiteLanguageCode,
    question: row.question,
    status: row.published ? "published" : "draft",
    hasUnpublishedChanges:
      !row.publishedAt || row.updatedAt.getTime() > row.publishedAt.getTime(),
    outdated: outdatedKeys(row.source, original),
    draftedByAgent: row.agentDraftedAt !== null,
    path: localisedAnswerPath(row.language, original.slug),
    publishedAt: row.publishedAt?.toISOString() ?? null,
    updatedAt: row.updatedAt.toISOString(),
  };
}
function detail(row: Row, original: Original): AnswerTranslation {
  return {
    ...summary(row, original),
    shortAnswer: row.shortAnswer,
    body: row.body,
    source: row.source,
  };
}

export function createAnswerTranslations(
  db: Database,
  {
    languages,
    now = () => new Date(),
  }: {
    /** The site's languages, from Site settings. */
    languages: () => Promise<SiteLanguagesInput>;
    now?: () => Date;
  },
) {
  const which = (answerId: string, language: string) =>
    and(
      eq(answerTranslations.answerId, answerId),
      eq(answerTranslations.language, language),
    );
  async function original(answerId: string): Promise<Original> {
    const [row] = await db
      .select({
        id: answers.id,
        slug: answers.slug,
        status: answers.status,
        question: answers.question,
        shortAnswer: answers.shortAnswer,
        body: answers.body,
      })
      .from(answers)
      .where(eq(answers.id, answerId));
    if (!row)
      throw new HTTPException(404, { message: "That answer doesn't exist" });
    return row;
  }
  async function find(answerId: string, language: string) {
    const [row] = await db
      .select()
      .from(answerTranslations)
      .where(which(answerId, language));
    if (!row) throw notFound();
    return row;
  }
  async function assertOffered(language: string) {
    const site = await languages();
    if (!site.languages.includes(language as SiteLanguageCode))
      throw new HTTPException(400, {
        message:
          language === site.defaultLanguage
            ? "The answer itself is in the default language."
            : `Add ${nameOf(language)} in Site settings first.`,
      });
  }
  function checkLengths(words: AnswerWords) {
    if (!words.question.trim())
      throw new HTTPException(400, { message: "Type the question." });
    if (words.question.length > answerLimits.question)
      throw new HTTPException(400, {
        message: `Keep the question to ${answerLimits.question} characters.`,
      });
    if (words.shortAnswer.length > answerLimits.shortAnswer)
      throw new HTTPException(400, {
        message: `Keep the short answer to ${answerLimits.shortAnswer} characters.`,
      });
  }

  return {
    /** Every translation of an answer, with the site's languages. */
    async list(answerId: string) {
      const [source, site] = await Promise.all([
        original(answerId),
        languages(),
      ]);
      const rows = await db
        .select()
        .from(answerTranslations)
        .where(eq(answerTranslations.answerId, answerId))
        .orderBy(answerTranslations.language);
      return {
        defaultLanguage: site.defaultLanguage,
        languages: site.languages,
        translations: rows.map((row) => summary(row, source)),
      };
    },
    async get(answerId: string, language: string) {
      const [source, row] = await Promise.all([
        original(answerId),
        find(answerId, language),
      ]);
      return detail(row, source);
    },
    /** Starts a translation as a copy of the original, to translate by hand. */
    async create(
      actorId: string,
      answerId: string,
      language: SiteLanguageCode,
    ) {
      await assertOffered(language);
      const source = await original(answerId);
      const at = now();
      const [row] = await db
        .insert(answerTranslations)
        .values({
          answerId,
          language,
          ...wordsOf(source),
          source: wordsOf(source),
          updatedBy: actorId,
          createdAt: at,
          updatedAt: at,
        })
        .onConflictDoNothing()
        .returning();
      if (!row)
        throw new HTTPException(409, {
          message: `This answer already has a ${nameOf(language)} translation.`,
        });
      return detail(row, source);
    },
    /**
     * A person's edit of the draft. With `upToDate` the translation is
     * marked as matching the original as it is now. With `baseUpdatedAt`
     * it's refused when an agent saved since.
     */
    async update(
      actorId: string,
      answerId: string,
      language: string,
      input: AnswerTranslationUpdate,
    ) {
      const { upToDate, baseUpdatedAt, ...words } = input;
      const source = await original(answerId);
      const row = await db.transaction(async (tx) => {
        const [current] = await tx
          .select()
          .from(answerTranslations)
          .where(which(answerId, language))
          .for("update");
        if (!current) throw notFound();
        if (
          baseUpdatedAt &&
          new Date(baseUpdatedAt).getTime() !== current.updatedAt.getTime()
        )
          throw conflict(
            "This translation changed elsewhere since you opened it (an agent may have saved one). Reload to see it.",
          );
        const [saved] = await tx
          .update(answerTranslations)
          .set({
            ...words,
            ...(upToDate ? { source: wordsOf(source) } : {}),
            agentDraftedAt: null,
            updatedBy: actorId,
            updatedAt: now(),
          })
          .where(which(answerId, language))
          .returning();
        return saved;
      });
      if (!row) throw notFound();
      return detail(row, source);
    },
    /**
     * The original's words beside a language's draft, for an agent to
     * translate (get_answer_text). `baseUpdatedAt` goes back with the save,
     * so a person's edit in between wins.
     */
    async text(answerId: string, language: string) {
      await assertOffered(language);
      const source = await original(answerId);
      const [current] = await db
        .select()
        .from(answerTranslations)
        .where(which(answerId, language));
      const outdated = current ? outdatedKeys(current.source, source) : [];
      return {
        answer: source,
        translation: current ? summary(current, source) : null,
        baseUpdatedAt: current?.updatedAt.toISOString() ?? null,
        fields: answerTextKeys.map((key) => ({
          key,
          label: answerTextLabels[key],
          text: source[key],
          // Null until it reads differently from the original.
          translated:
            current && current[key] !== source[key] ? current[key] : null,
          // The original changed since this field was translated.
          outdated: outdated.includes(key),
        })),
      };
    },
    /**
     * Saves an agent's translation into the language's draft, field by field
     * (save_answer_translation), starting the translation when there's none.
     * Never publishes. Refused when the draft changed since `baseUpdatedAt`,
     * or a field's links or images differ from the original's.
     */
    async saveText(
      actorId: string,
      answerId: string,
      language: string,
      fields: { key: AnswerTextKey; text: string }[],
      baseUpdatedAt: string | null,
    ) {
      await assertOffered(language);
      const source = await original(answerId);
      const moved = fields.flatMap((field) => {
        const { added, dropped } = linkChanges(source[field.key], field.text);
        return [...added, ...dropped];
      });
      if (moved.length > 0)
        throw new HTTPException(400, {
          message: `The translation changes, adds or drops these link or image addresses: ${listed([...new Set(moved)])}. Keep every Markdown link and web address exactly as in the original; translate only the words.`,
        });
      const row = await db.transaction(async (tx) => {
        const [current] = await tx
          .select()
          .from(answerTranslations)
          .where(which(answerId, language))
          .for("update");
        if (!sameVersion(baseUpdatedAt, current?.updatedAt ?? null))
          throw conflict(
            current
              ? "The translation changed after you read it (someone may be editing it). Read it again with get_answer_text and translate what changed."
              : "The translation was deleted after you read it. Read it again with get_answer_text.",
          );
        const words = wordsOf(current ?? source);
        // The original's words each translated field now matches.
        const from = current ? { ...current.source } : wordsOf(source);
        for (const field of fields) {
          words[field.key] =
            field.key === "body" ? field.text : field.text.trim();
          from[field.key] = source[field.key];
        }
        checkLengths(words);
        // In-page anchors must land on a heading of the translation (its
        // ids follow the translated headings), unless the original's same
        // anchor didn't point at a heading either.
        const ids = headingIds(words.body);
        const originalIds = headingIds(source.body);
        const broken = fields.flatMap((field) => {
          const kept = new Set(markdownFragments(source[field.key]));
          return markdownFragments(field.text).filter(
            (id) => !ids.has(id) && (originalIds.has(id) || !kept.has(id)),
          );
        });
        if (broken.length > 0)
          throw new HTTPException(400, {
            message: `These in-page links don't match a heading in the translation: ${listed([...new Set(broken)].map((id) => `#${id}`))}. Point each at the translated heading's id (its words in lowercase, joined by hyphens), and save the body in the same call when its headings change.`,
          });
        const at = now();
        const values = {
          ...words,
          source: from,
          agentDraftedAt: at,
          updatedBy: actorId,
          updatedAt: at,
        };
        const [saved] = current
          ? await tx
              .update(answerTranslations)
              .set(values)
              .where(which(answerId, language))
              .returning()
          : await tx
              .insert(answerTranslations)
              .values({ answerId, language, createdAt: at, ...values })
              .onConflictDoNothing()
              .returning();
        if (!saved)
          throw conflict(
            "The translation was started after you read it. Read it again with get_answer_text.",
          );
        return saved;
      });
      return summary(row, source);
    },
    /**
     * Visitors see the draft as it is now. The original must be live, and
     * with `baseUpdatedAt` it's refused when an agent saved since.
     */
    async publish(
      actorId: string,
      answerId: string,
      language: string,
      baseUpdatedAt?: string,
    ) {
      const result = await db.transaction(async (tx) => {
        // Held until commit, so the original can't be unpublished or
        // edited while its translation goes live.
        const [source] = await tx
          .select({
            id: answers.id,
            slug: answers.slug,
            status: answers.status,
            question: answers.question,
            shortAnswer: answers.shortAnswer,
            body: answers.body,
          })
          .from(answers)
          .where(eq(answers.id, answerId))
          .for("share");
        if (!source)
          throw new HTTPException(404, {
            message: "That answer doesn't exist",
          });
        if (source.status !== "published")
          throw new HTTPException(409, {
            message:
              "Publish the answer itself first: a translation goes live beside it.",
          });
        const [current] = await tx
          .select()
          .from(answerTranslations)
          .where(which(answerId, language))
          .for("update");
        if (!current) throw notFound();
        // An agent's draft goes live only from the version a person saw.
        if (current.agentDraftedAt && !baseUpdatedAt)
          throw conflict(
            "An agent drafted this translation. Open it and review it before publishing.",
          );
        if (baseUpdatedAt && !sameVersion(baseUpdatedAt, current.updatedAt))
          throw conflict(
            "This translation changed since you opened it. Reload to see the new version before publishing.",
          );
        const issues = publishIssues(current);
        if (issues.length)
          throw new HTTPException(400, { message: issues.join(". ") });
        if (sameWords(wordsOf(current), wordsOf(source)))
          throw new HTTPException(400, {
            message: `This still reads exactly like the original. Translate it into ${nameOf(language)} before publishing.`,
          });
        const at = now();
        const [saved] = await tx
          .update(answerTranslations)
          .set({
            published: wordsOf(current),
            // Never earlier than the last edit, so the draft reads as live.
            publishedAt: new Date(
              Math.max(at.getTime(), current.updatedAt.getTime()),
            ),
            // A person published it: no longer only an agent's draft.
            agentDraftedAt: null,
            updatedBy: actorId,
          })
          .where(which(answerId, language))
          .returning();
        return saved && { row: saved, source };
      });
      if (!result) throw notFound();
      return detail(result.row, result.source);
    },
    async unpublish(actorId: string, answerId: string, language: string) {
      const source = await original(answerId);
      const [row] = await db
        .update(answerTranslations)
        .set({ published: null, publishedAt: null, updatedBy: actorId })
        .where(which(answerId, language))
        .returning();
      if (!row) throw notFound();
      return detail(row, source);
    },
    async remove(answerId: string, language: string) {
      const [row] = await db
        .delete(answerTranslations)
        .where(which(answerId, language))
        .returning({ answerId: answerTranslations.answerId });
      if (!row) throw notFound();
    },
  };
}
export type AnswerTranslations = ReturnType<typeof createAnswerTranslations>;
