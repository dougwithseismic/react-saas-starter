/*
 * Glossary translations (PRD 96, part B, following PRD 60's answers): a
 * term's name, aliases, short definition and explanation in one of the
 * site's other languages, beside the original. A translation has its own
 * draft and published copy; visitors see it at `/<language>/glossary/<slug>`
 * once it and the original are published and the language is on in Site
 * settings. Each language's names and aliases are unique among its
 * translations (glossary_translation_names), so a mention in that language
 * links to one term. Agents translate through get_glossary_term_text and
 * save_glossary_term_translation, which only ever write the draft; a person
 * publishes it in Admin → Glossary.
 */
import {
  answerOutline,
  type GlossaryTextKey,
  type GlossaryTranslation,
  type GlossaryTranslationSave,
  type GlossaryTranslationSummary,
  type GlossaryTranslationUpdate,
  type GlossaryWords,
  glossaryOutdatedKeys,
  glossaryTermPath,
  glossaryTextKeys,
  glossaryTextLabels,
  glossaryTranslationIssues,
  type SiteLanguageCode,
  type SiteLanguagesInput,
  sameGlossaryWords,
  siteLanguage,
  termClash,
  termClashMessage,
  termKey,
} from "@repo/contracts";
import {
  and,
  type Database,
  eq,
  inArray,
  isNotNull,
  ne,
  schema,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import { linkChanges, markdownFragments } from "../agent-tools/links.js";
import { conflict, nameTaken, pgError } from "./errors.js";

const { glossaryTerms, glossaryTermTranslations, glossaryTranslationNames } =
  schema;
type Row = typeof glossaryTermTranslations.$inferSelect;
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Original = Pick<
  typeof glossaryTerms.$inferSelect,
  "id" | "slug" | "status" | "name" | "aliases" | "shortDefinition" | "body"
>;

const originalColumns = {
  id: glossaryTerms.id,
  slug: glossaryTerms.slug,
  status: glossaryTerms.status,
  name: glossaryTerms.name,
  aliases: glossaryTerms.aliases,
  shortDefinition: glossaryTerms.shortDefinition,
  body: glossaryTerms.body,
};

const notFound = () =>
  new HTTPException(404, { message: "That translation doesn't exist" });
const termNotFound = () =>
  new HTTPException(404, { message: "That term doesn't exist" });

const wordsOf = (row: GlossaryWords): GlossaryWords => ({
  name: row.name,
  aliases: [...row.aliases],
  shortDefinition: row.shortDefinition,
  body: row.body,
});
/** A version an agent or editor read, compared as a time. */
const sameVersion = (base: string | null, current: Date | null) =>
  base === null || current === null
    ? base === current
    : new Date(base).getTime() === current.getTime();
/** The ids the page gives the explanation's ## and ### headings. */
const headingIds = (body: string) =>
  new Set(answerOutline(body).map((item) => item.id));
const nameOf = (language: string) => siteLanguage(language)?.name ?? language;
const listed = (items: string[]) =>
  items.length > 3
    ? `${items.slice(0, 3).join(", ")} and ${items.length - 3} more`
    : items.join(", ");
/** A field's words as the link guard reads them. */
const textOf = (
  words: GlossaryWords,
  key: (typeof glossaryTextKeys)[number],
) => (key === "aliases" ? words.aliases.join("\n") : words[key]);

// Postgres code 23505: two saves raced for a name in the same language.
async function guarded<T>(work: () => Promise<T>) {
  try {
    return await work();
  } catch (error) {
    const { code, constraint } = pgError(error) ?? {};
    if (
      code === "23505" &&
      constraint === "glossary_translation_names_language_key_pk"
    )
      throw nameTaken(
        "Another term's translation took one of these names or aliases a moment ago. Reload to see which.",
      );
    throw error;
  }
}

function summary(row: Row, original: Original): GlossaryTranslationSummary {
  return {
    termId: row.termId,
    language: row.language as SiteLanguageCode,
    name: row.name,
    status: row.published ? "published" : "draft",
    hasUnpublishedChanges:
      !row.publishedAt || row.updatedAt.getTime() > row.publishedAt.getTime(),
    outdated: glossaryOutdatedKeys(row.source, original),
    draftedByAgent: row.agentDraftedAt !== null,
    path: glossaryTermPath(original.slug, row.language),
    publishedAt: row.publishedAt?.toISOString() ?? null,
    updatedAt: row.updatedAt.toISOString(),
  };
}
function detail(row: Row, original: Original): GlossaryTranslation {
  return {
    ...summary(row, original),
    aliases: row.aliases,
    shortDefinition: row.shortDefinition,
    body: row.body,
    source: row.source,
    original: {
      ...wordsOf(original),
      slug: original.slug,
      status: original.status === "published" ? "published" : "draft",
    },
  };
}

export function createGlossaryTranslations(
  db: Database,
  {
    languages,
    now = () => new Date(),
    changed = () => {},
  }: {
    /** The site's languages, from Site settings. */
    languages: () => Promise<SiteLanguagesInput>;
    now?: () => Date;
    /** Called when what visitors see changed: the linker forgets its terms. */
    changed?: () => void;
  },
) {
  const which = (termId: string, language: string) =>
    and(
      eq(glossaryTermTranslations.termId, termId),
      eq(glossaryTermTranslations.language, language),
    );
  /** The names a term's translation into a language claims. */
  const namesOf = (termId: string, language: string) =>
    and(
      eq(glossaryTranslationNames.termId, termId),
      eq(glossaryTranslationNames.language, language),
    );
  async function original(termId: string): Promise<Original> {
    const [row] = await db
      .select(originalColumns)
      .from(glossaryTerms)
      .where(eq(glossaryTerms.id, termId));
    if (!row) throw termNotFound();
    return row;
  }
  async function find(termId: string, language: string) {
    const [row] = await db
      .select()
      .from(glossaryTermTranslations)
      .where(which(termId, language));
    if (!row) throw notFound();
    return row;
  }
  async function assertOffered(language: string) {
    const site = await languages();
    if (!site.languages.includes(language as SiteLanguageCode))
      throw new HTTPException(400, {
        message:
          language === site.defaultLanguage
            ? "The term itself is in the default language."
            : `Add ${nameOf(language)} in Site settings first.`,
      });
  }

  /**
   * Makes a translation's names and aliases its own in its language, its
   * draft's and its published ones, refused with a 409 naming the term
   * whose translation already has one.
   */
  async function claimNames(
    tx: Transaction,
    termId: string,
    language: string,
    words: GlossaryWords[],
  ) {
    const texts = words.flatMap((item) => [item.name, ...item.aliases]);
    const keys = [...new Set(texts.map(termKey))].filter(Boolean);
    const owners = keys.length
      ? await tx
          .select({
            id: glossaryTermTranslations.termId,
            name: glossaryTermTranslations.name,
            aliases: glossaryTermTranslations.aliases,
            published: glossaryTermTranslations.published,
          })
          .from(glossaryTermTranslations)
          .where(
            and(
              eq(glossaryTermTranslations.language, language),
              ne(glossaryTermTranslations.termId, termId),
              inArray(
                glossaryTermTranslations.termId,
                tx
                  .select({ id: glossaryTranslationNames.termId })
                  .from(glossaryTranslationNames)
                  .where(
                    and(
                      eq(glossaryTranslationNames.language, language),
                      inArray(glossaryTranslationNames.key, keys),
                    ),
                  ),
              ),
            ),
          )
      : [];
    for (const item of words) {
      const clash = termClash(
        { id: termId, name: item.name, aliases: item.aliases },
        owners.flatMap((owner) => [
          owner,
          ...(owner.published
            ? [
                {
                  id: owner.id,
                  name: owner.published.name,
                  aliases: owner.published.aliases,
                },
              ]
            : []),
        ]),
      );
      if (clash) throw nameTaken(termClashMessage(clash));
    }
    await tx.delete(glossaryTranslationNames).where(namesOf(termId, language));
    if (keys.length)
      await tx
        .insert(glossaryTranslationNames)
        .values(keys.map((key) => ({ language, key, termId })));
  }
  /** The words a translation holds names for: its draft, and what's live. */
  const claimed = (row: Pick<Row, "published">, draft: GlossaryWords) =>
    row.published ? [draft, row.published] : [draft];

  return {
    /* Public reads --------------------------------------------------- */

    /**
     * Published translations into a language the site offers, of published
     * terms: the words visitors see there, with the term's id and address.
     * None for any other language.
     */
    async live(language: string, termId?: string) {
      const site = await languages();
      if (!site.languages.includes(language as SiteLanguageCode)) return [];
      const rows = await db
        .select({
          id: glossaryTermTranslations.termId,
          slug: glossaryTerms.slug,
          autoLink: glossaryTerms.autoLink,
          published: glossaryTermTranslations.published,
          publishedAt: glossaryTermTranslations.publishedAt,
        })
        .from(glossaryTermTranslations)
        .innerJoin(
          glossaryTerms,
          eq(glossaryTerms.id, glossaryTermTranslations.termId),
        )
        .where(
          and(
            eq(glossaryTermTranslations.language, language),
            isNotNull(glossaryTermTranslations.publishedAt),
            eq(glossaryTerms.status, "published"),
            termId ? eq(glossaryTermTranslations.termId, termId) : undefined,
          ),
        );
      return rows.flatMap(({ published, publishedAt, ...row }) =>
        published && publishedAt ? [{ ...row, ...published, publishedAt }] : [],
      );
    },
    /**
     * The languages any term is published in, the site's order, besides
     * the default; and the site's languages.
     */
    async languagesAny() {
      const site = await languages();
      if (site.languages.length === 0) return { site, any: [] as string[] };
      const rows = await db
        .selectDistinct({ language: glossaryTermTranslations.language })
        .from(glossaryTermTranslations)
        .innerJoin(
          glossaryTerms,
          eq(glossaryTerms.id, glossaryTermTranslations.termId),
        )
        .where(
          and(
            inArray(glossaryTermTranslations.language, site.languages),
            isNotNull(glossaryTermTranslations.publishedAt),
            eq(glossaryTerms.status, "published"),
          ),
        );
      const any = site.languages.filter((code) =>
        rows.some((row) => row.language === code),
      );
      return { site, any };
    },
    /**
     * The languages each of these terms is published in, the site's order,
     * besides the default; and the site's languages. With no ids, every
     * term's, and the languages any term is published in.
     */
    async languagesOf(termIds?: string[]) {
      const site = await languages();
      const byTerm = new Map<string, string[]>();
      if (site.languages.length === 0 || termIds?.length === 0)
        return { site, byTerm, any: [] as string[] };
      const rows = await db
        .select({
          termId: glossaryTermTranslations.termId,
          language: glossaryTermTranslations.language,
        })
        .from(glossaryTermTranslations)
        .innerJoin(
          glossaryTerms,
          eq(glossaryTerms.id, glossaryTermTranslations.termId),
        )
        .where(
          and(
            inArray(glossaryTermTranslations.language, site.languages),
            isNotNull(glossaryTermTranslations.publishedAt),
            eq(glossaryTerms.status, "published"),
            termIds
              ? inArray(glossaryTermTranslations.termId, termIds)
              : undefined,
          ),
        );
      const order = (code: string) => site.languages.indexOf(code as never);
      rows.sort((a, b) => order(a.language) - order(b.language));
      for (const row of rows)
        byTerm.set(row.termId, [
          ...(byTerm.get(row.termId) ?? []),
          row.language,
        ]);
      const any = site.languages.filter((code) =>
        rows.some((row) => row.language === code),
      );
      return { site, byTerm, any };
    },

    /* Admin ------------------------------------------------------------ */

    /** Every translation of a term, with the site's languages. */
    async list(termId: string) {
      const [source, site] = await Promise.all([original(termId), languages()]);
      const rows = await db
        .select()
        .from(glossaryTermTranslations)
        .where(eq(glossaryTermTranslations.termId, termId))
        .orderBy(glossaryTermTranslations.language);
      return {
        defaultLanguage: site.defaultLanguage,
        languages: site.languages,
        translations: rows.map((row) => summary(row, source)),
      };
    },
    async get(termId: string, language: string) {
      const [source, row] = await Promise.all([
        original(termId),
        find(termId, language),
      ]);
      return detail(row, source);
    },
    /** Starts a translation as a copy of the original, to translate by hand. */
    async create(actorId: string, termId: string, language: SiteLanguageCode) {
      await assertOffered(language);
      const source = await original(termId);
      const at = now();
      const row = await guarded(() =>
        db.transaction(async (tx) => {
          const [saved] = await tx
            .insert(glossaryTermTranslations)
            .values({
              termId,
              language,
              ...wordsOf(source),
              source: wordsOf(source),
              updatedBy: actorId,
              createdAt: at,
              updatedAt: at,
            })
            .onConflictDoNothing()
            .returning();
          if (!saved)
            throw new HTTPException(409, {
              message: `This term already has a ${nameOf(language)} translation.`,
            });
          await claimNames(tx, termId, language, [wordsOf(source)]);
          return saved;
        }),
      );
      return detail(row, source);
    },
    /**
     * A person's edit of the draft. With `upToDate` the translation is
     * marked as matching the original as it is now. With `baseUpdatedAt`
     * it's refused when an agent saved since.
     */
    async update(
      actorId: string,
      termId: string,
      language: string,
      input: GlossaryTranslationUpdate,
    ) {
      const { upToDate, baseUpdatedAt, ...change } = input;
      const source = await original(termId);
      const row = await guarded(() =>
        db.transaction(async (tx) => {
          const [current] = await tx
            .select()
            .from(glossaryTermTranslations)
            .where(which(termId, language))
            .for("update");
          if (!current) throw notFound();
          if (baseUpdatedAt && !sameVersion(baseUpdatedAt, current.updatedAt))
            throw conflict(
              "This translation changed elsewhere since you opened it (an agent may have saved one). Reload to see it.",
            );
          const words = { ...wordsOf(current), ...change };
          await claimNames(tx, termId, language, claimed(current, words));
          const [saved] = await tx
            .update(glossaryTermTranslations)
            .set({
              ...change,
              ...(upToDate ? { source: wordsOf(source) } : {}),
              agentDraftedAt: null,
              updatedBy: actorId,
              updatedAt: now(),
            })
            .where(which(termId, language))
            .returning();
          return saved;
        }),
      );
      if (!row) throw notFound();
      return detail(row, source);
    },
    /**
     * The original's words beside a language's draft, for an agent to
     * translate (get_glossary_term_text). `baseUpdatedAt` goes back with the
     * save, so a person's edit in between wins.
     */
    async text(termId: string, language: string) {
      await assertOffered(language);
      const source = await original(termId);
      const [current] = await db
        .select()
        .from(glossaryTermTranslations)
        .where(which(termId, language));
      const outdated = current
        ? glossaryOutdatedKeys(current.source, source)
        : [];
      const draft = current ? wordsOf(current) : null;
      return {
        term: source,
        translation: current ? summary(current, source) : null,
        baseUpdatedAt: current?.updatedAt.toISOString() ?? null,
        fields: glossaryTextKeys.map((key) => ({
          key,
          label: glossaryTextLabels[key],
          text: source[key],
          // Null until it reads differently from the original.
          translated:
            draft && textOf(draft, key) !== textOf(source, key)
              ? draft[key]
              : null,
          // The original changed since this field was translated.
          outdated: outdated.includes(key),
        })),
      };
    },
    /**
     * Saves an agent's translation into the language's draft, field by
     * field (save_glossary_term_translation), starting the translation when
     * there's none. Never publishes. Refused when the draft changed since
     * `baseUpdatedAt`, a field's links or images differ from the
     * original's, or a name is another term's in that language.
     */
    async saveText(actorId: string, input: GlossaryTranslationSave) {
      const { termId, language, baseUpdatedAt } = input;
      await assertOffered(language);
      const source = await original(termId);
      const keys = glossaryTextKeys.filter((key) => input[key] !== undefined);
      const given = (key: (typeof glossaryTextKeys)[number]) =>
        key === "aliases"
          ? (input.aliases ?? []).join("\n")
          : (input[key] ?? "");
      const moved = keys.flatMap((key) => {
        const { added, dropped } = linkChanges(textOf(source, key), given(key));
        return [...added, ...dropped];
      });
      if (moved.length > 0)
        throw new HTTPException(400, {
          message: `The translation changes, adds or drops these link or image addresses: ${listed([...new Set(moved)])}. Keep every Markdown link and web address exactly as in the original; translate only the words.`,
        });
      const row = await guarded(() =>
        db.transaction(async (tx) => {
          const [current] = await tx
            .select()
            .from(glossaryTermTranslations)
            .where(which(termId, language))
            .for("update");
          if (!sameVersion(baseUpdatedAt, current?.updatedAt ?? null))
            throw conflict(
              current
                ? "The translation changed after you read it (someone may be editing it). Read it again with get_glossary_term_text and translate what changed."
                : "The translation was deleted after you read it. Read it again with get_glossary_term_text.",
            );
          const words = wordsOf(current ?? source);
          // The original's words each translated field now matches.
          const from = current ? wordsOf(current.source) : wordsOf(source);
          const translated = wordsOf(source);
          const take = <K extends GlossaryTextKey>(key: K) => {
            words[key] = input[key] as GlossaryWords[K];
            from[key] = translated[key];
          };
          for (const key of keys) take(key);
          // In-page anchors must land on a heading of the translation,
          // unless the original's same anchor didn't point at a heading.
          if (input.body !== undefined) {
            const ids = headingIds(words.body);
            const originalIds = headingIds(source.body);
            const kept = new Set(markdownFragments(source.body));
            const broken = markdownFragments(input.body).filter(
              (id) => !ids.has(id) && (originalIds.has(id) || !kept.has(id)),
            );
            if (broken.length > 0)
              throw new HTTPException(400, {
                message: `These in-page links don't match a heading in the translation: ${listed([...new Set(broken)].map((id) => `#${id}`))}. Point each at the translated heading's id (its words in lowercase, joined by hyphens).`,
              });
          }
          await claimNames(
            tx,
            termId,
            language,
            current ? claimed(current, words) : [words],
          );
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
                .update(glossaryTermTranslations)
                .set(values)
                .where(which(termId, language))
                .returning()
            : await tx
                .insert(glossaryTermTranslations)
                .values({ termId, language, createdAt: at, ...values })
                .onConflictDoNothing()
                .returning();
          if (!saved)
            throw conflict(
              "The translation was started after you read it. Read it again with get_glossary_term_text.",
            );
          return saved;
        }),
      );
      return summary(row, source);
    },
    /**
     * Visitors see the draft as it is now. The original must be live, and
     * with `baseUpdatedAt` it's refused when an agent saved since.
     */
    async publish(
      actorId: string,
      termId: string,
      language: string,
      baseUpdatedAt?: string,
    ) {
      const result = await guarded(() =>
        db.transaction(async (tx) => {
          // Held until commit, so the original can't be unpublished or
          // edited while its translation goes live.
          const [source] = await tx
            .select(originalColumns)
            .from(glossaryTerms)
            .where(eq(glossaryTerms.id, termId))
            .for("share");
          if (!source) throw termNotFound();
          if (source.status !== "published")
            throw new HTTPException(409, {
              message:
                "Publish the term itself first: a translation goes live beside it.",
            });
          const [current] = await tx
            .select()
            .from(glossaryTermTranslations)
            .where(which(termId, language))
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
          const words = wordsOf(current);
          const issues = glossaryTranslationIssues(words);
          if (issues.length)
            throw new HTTPException(400, { message: issues.join(". ") });
          if (sameGlossaryWords(words, wordsOf(source)))
            throw new HTTPException(400, {
              message: `This still reads exactly like the original. Translate it into ${nameOf(language)} before publishing.`,
            });
          await claimNames(tx, termId, language, [words]);
          const at = now();
          const [saved] = await tx
            .update(glossaryTermTranslations)
            .set({
              published: words,
              // Never earlier than the last edit, so the draft reads as live.
              publishedAt: new Date(
                Math.max(at.getTime(), current.updatedAt.getTime()),
              ),
              // A person published it: no longer only an agent's draft.
              agentDraftedAt: null,
              updatedBy: actorId,
            })
            .where(which(termId, language))
            .returning();
          return saved && { row: saved, source };
        }),
      );
      if (!result) throw notFound();
      changed();
      return detail(result.row, result.source);
    },
    async unpublish(actorId: string, termId: string, language: string) {
      const source = await original(termId);
      const row = await db.transaction(async (tx) => {
        const [saved] = await tx
          .update(glossaryTermTranslations)
          .set({ published: null, publishedAt: null, updatedBy: actorId })
          .where(which(termId, language))
          .returning();
        // Only the draft's names stay its own.
        if (saved) await claimNames(tx, termId, language, [wordsOf(saved)]);
        return saved;
      });
      if (!row) throw notFound();
      changed();
      return detail(row, source);
    },
    async remove(termId: string, language: string) {
      const row = await db.transaction(async (tx) => {
        const [gone] = await tx
          .delete(glossaryTermTranslations)
          .where(which(termId, language))
          .returning({ termId: glossaryTermTranslations.termId });
        await tx
          .delete(glossaryTranslationNames)
          .where(namesOf(termId, language));
        return gone;
      });
      if (!row) throw notFound();
      changed();
    },
  };
}
export type GlossaryTranslations = ReturnType<
  typeof createGlossaryTranslations
>;
