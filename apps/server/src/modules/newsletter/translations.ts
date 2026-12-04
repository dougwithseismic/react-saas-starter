/*
 * Translated posts (PRD 100, part C2). A post's own words in each of the
 * site's other languages (PRD 54): a draft by field key, published by a
 * person, served at /<language>/newsletter/<slug> and listed in the
 * archive at /<language>/newsletter. The part below the paywall break is
 * the reader's only when they pass the post's lock, in every language:
 * the translation's paid part is applied to a post the server already
 * opened, never to a sealed one. Emails go out in the default language.
 */
import {
  localisedPostPath,
  outdatedPostKeys,
  type PostCard,
  type PostTextField,
  type PostTranslation,
  type PostTranslationSave,
  type PostTranslationSummary,
  postTextFields,
  postTextLimit,
  postTranslationIssue,
  type SiteLanguageCode,
  translatePostCard,
} from "@repo/contracts";
import { and, type Database, eq, inArray, isNotNull, schema } from "@repo/db";
import { HTTPException } from "hono/http-exception";

const { newsletterPosts: posts, newsletterPostTranslations: translations } =
  schema;

type Languages = () => Promise<{
  defaultLanguage: string;
  languages: readonly string[];
}>;

/** One post's translation into one language. */
const which = (postId: string, language: string) =>
  and(eq(translations.postId, postId), eq(translations.language, language));

const notFound = (message = "That post doesn't exist") =>
  new HTTPException(404, { message });
const conflict = () =>
  new HTTPException(409, {
    message:
      "This translation changed since you opened it, maybe by an agent. Reload to see it.",
    cause: { code: "CONFLICT" },
  });

export function createPostTranslations(
  db: Database,
  {
    languages,
    now = () => new Date(),
  }: { languages: Languages; now?: () => Date },
) {
  async function enabled(language: string) {
    const site = await languages();
    if (!site.languages.includes(language))
      throw new HTTPException(400, {
        message:
          "That language isn't one of the site's. Add it in Site settings → Languages first.",
      });
    return site;
  }

  /** The post's words as they are now. */
  async function original(postId: string) {
    const [row] = await db.select().from(posts).where(eq(posts.id, postId));
    if (!row) throw notFound();
    return { row, fields: postTextFields(row) };
  }

  type Row = typeof translations.$inferSelect;

  function summary(
    slug: string,
    row: Row,
    fields: readonly PostTextField[],
  ): PostTranslationSummary {
    const keys = new Set<string>(fields.map((field) => field.key));
    return {
      language: row.language as SiteLanguageCode,
      status: row.published ? "published" : "draft",
      hasUnpublishedChanges:
        !!row.published &&
        JSON.stringify(row.published) !== JSON.stringify(row.fields),
      translated: Object.entries(row.fields).filter(
        ([key, text]) => keys.has(key) && text.trim(),
      ).length,
      total: fields.length,
      outdated: outdatedPostKeys(row.source, fields),
      draftedByAgent: row.draftedByAgent,
      path: localisedPostPath(row.language, slug),
      publishedAt: row.publishedAt?.toISOString() ?? null,
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async function rowOf(postId: string, language: string) {
    const [row] = await db
      .select()
      .from(translations)
      .where(which(postId, language));
    return row ?? null;
  }

  async function read(
    postId: string,
    language: string,
  ): Promise<PostTranslation> {
    const [{ row: post, fields }, row] = await Promise.all([
      original(postId),
      rowOf(postId, language),
    ]);
    const at = row?.updatedAt ?? post.updatedAt;
    const base: Row = row ?? {
      postId,
      language,
      fields: {},
      published: null,
      source: {},
      draftedByAgent: false,
      updatedBy: null,
      createdAt: at,
      updatedAt: at,
      publishedAt: null,
    };
    return {
      ...summary(post.slug, base, fields),
      postId,
      fields: fields.map((field) => ({
        key: field.key,
        label: field.label,
        original: field.text,
        text: base.fields[field.key] ?? "",
        max: postTextLimit(field.key),
      })),
      baseUpdatedAt: at.toISOString(),
    };
  }

  /** The fields a save keeps: the post's own, within their limits, links safe. */
  function cleanFields(
    fields: Record<string, string>,
    known: readonly PostTextField[],
  ) {
    const keys = new Set<string>(known.map((field) => field.key));
    const unknown = Object.keys(fields).filter((key) => !keys.has(key));
    if (unknown.length)
      throw new HTTPException(400, {
        message: `These aren't the post's fields: ${unknown.slice(0, 5).join(", ")}. Read them with get_post_text.`,
      });
    for (const [key, text] of Object.entries(fields)) {
      const issue = postTranslationIssue(key, text);
      if (issue) throw new HTTPException(400, { message: issue });
    }
    return Object.fromEntries(
      Object.entries(fields).map(([key, text]) => [key, text.trim()]),
    );
  }

  /** Published translations of these posts into one language, by post id. */
  async function publishedIn(postIds: readonly string[], language: string) {
    if (!postIds.length) return new Map<string, Record<string, string>>();
    const rows = await db
      .select({
        postId: translations.postId,
        published: translations.published,
      })
      .from(translations)
      .where(
        and(
          inArray(translations.postId, [...postIds]),
          eq(translations.language, language),
          isNotNull(translations.publishedAt),
        ),
      );
    return new Map(
      rows.flatMap((row) =>
        row.published ? [[row.postId, row.published] as const] : [],
      ),
    );
  }

  return {
    async list(postId: string) {
      const [{ row: post, fields }, site, rows] = await Promise.all([
        original(postId),
        languages(),
        db.select().from(translations).where(eq(translations.postId, postId)),
      ]);
      return {
        defaultLanguage: site.defaultLanguage,
        languages: [...site.languages] as SiteLanguageCode[],
        translations: rows
          .filter((row) => site.languages.includes(row.language))
          .map((row) => summary(post.slug, row, fields)),
      };
    },

    async get(postId: string, language: string) {
      await enabled(language);
      return read(postId, language);
    },

    /**
     * Saves the draft: the fields sent change, the rest stay. With
     * `baseUpdatedAt`, refused when it changed since (an agent, another
     * tab). Never publishes.
     */
    async save(
      postId: string,
      language: string,
      input: PostTranslationSave,
      { actorId, agent = false }: { actorId: string | null; agent?: boolean },
    ) {
      await enabled(language);
      const { fields: known } = await original(postId);
      const fields = cleanFields(input.fields, known);
      const source = Object.fromEntries(
        known
          .filter((field) => field.key in fields)
          .map((field) => [field.key, field.text]),
      );
      await db.transaction(async (tx) => {
        const [current] = await tx
          .select()
          .from(translations)
          .where(which(postId, language))
          .for("update");
        if (
          current &&
          input.baseUpdatedAt &&
          new Date(input.baseUpdatedAt).getTime() !==
            current.updatedAt.getTime()
        )
          throw conflict();
        const at = now();
        if (current)
          await tx
            .update(translations)
            .set({
              fields: { ...current.fields, ...fields },
              source: { ...current.source, ...source },
              draftedByAgent: agent,
              updatedBy: actorId,
              updatedAt: at,
            })
            .where(which(postId, language));
        else {
          // Two first saves at once (an agent and a person): the second
          // finds the row taken and is refused like any other change.
          const [added] = await tx
            .insert(translations)
            .values({
              postId,
              language,
              fields,
              source,
              draftedByAgent: agent,
              updatedBy: actorId,
              createdAt: at,
              updatedAt: at,
            })
            .onConflictDoNothing()
            .returning({ postId: translations.postId });
          if (!added) throw conflict();
        }
      });
      return read(postId, language);
    },

    /** Publishes the draft as it is, once it has a title. */
    async publish(
      postId: string,
      language: string,
      { actorId, baseUpdatedAt }: { actorId: string; baseUpdatedAt?: string },
    ) {
      await enabled(language);
      await db.transaction(async (tx) => {
        const [current] = await tx
          .select()
          .from(translations)
          .where(which(postId, language))
          .for("update");
        if (!current) throw notFound("There's no translation to publish yet");
        if (
          baseUpdatedAt &&
          new Date(baseUpdatedAt).getTime() !== current.updatedAt.getTime()
        )
          throw conflict();
        // An agent's draft is published by someone who has seen it.
        if (current.draftedByAgent && !baseUpdatedAt)
          throw new HTTPException(409, {
            message:
              "An agent wrote this draft. Open it and publish from the editor so you've seen it.",
            cause: { code: "CONFLICT" },
          });
        if (!current.fields.title?.trim())
          throw new HTTPException(400, {
            message: "Translate the post's title before publishing.",
          });
        const at = now();
        await tx
          .update(translations)
          .set({
            published: current.fields,
            publishedAt: at,
            draftedByAgent: false,
            updatedBy: actorId,
            updatedAt: at,
          })
          .where(which(postId, language));
      });
      return read(postId, language);
    },

    async unpublish(postId: string, language: string, actorId: string) {
      const [row] = await db
        .update(translations)
        .set({
          published: null,
          publishedAt: null,
          updatedBy: actorId,
          updatedAt: now(),
        })
        .where(which(postId, language))
        .returning({ postId: translations.postId });
      if (!row) throw notFound("There's no translation in that language");
      return read(postId, language);
    },

    async remove(postId: string, language: string) {
      const gone = await db
        .delete(translations)
        .where(which(postId, language))
        .returning({ postId: translations.postId });
      if (!gone.length)
        throw notFound("There's no translation in that language");
      return { postId, language };
    },

    /* The public side --------------------------------------------------------- */

    /** The site's languages a post is published in, in the site's order. */
    async publishedLanguages(postId: string) {
      const site = await languages();
      if (!site.languages.length) return [];
      const rows = await db
        .select({ language: translations.language })
        .from(translations)
        .where(
          and(
            eq(translations.postId, postId),
            isNotNull(translations.publishedAt),
            inArray(translations.language, [...site.languages]),
          ),
        );
      const found = new Set(rows.map((row) => row.language));
      return site.languages.filter((language) => found.has(language));
    },

    /** A post's published words in a language, or null when it isn't published in it. */
    async published(postId: string, language: string) {
      return (await publishedIn([postId], language)).get(postId) ?? null;
    },

    /**
     * Archive cards in a language: a translated post's title, subtitle and
     * address in it; the rest as they are, at their own address.
     */
    async cardsIn(cards: readonly PostCard[], language: string) {
      if (!cards.length) return [...cards];
      // Cards carry slugs, so the posts come with their translations.
      const rows = await db
        .select({ slug: posts.slug, published: translations.published })
        .from(translations)
        .innerJoin(posts, eq(posts.id, translations.postId))
        .where(
          and(
            inArray(
              posts.slug,
              cards.map((card) => card.slug),
            ),
            eq(translations.language, language),
            isNotNull(translations.publishedAt),
          ),
        );
      const found = new Map(
        rows.flatMap((row) =>
          row.published ? [[row.slug, row.published] as const] : [],
        ),
      );
      return cards.map((card) => {
        const fields = found.get(card.slug);
        return fields ? translatePostCard(card, fields, language) : card;
      });
    },

    /**
     * Every published translation of these posts into the site's
     * languages, for the sitemap, llms files and search: never a paid
     * part, which stays out of the published words handed back.
     */
    async forSearch(postIds: readonly string[]) {
      const site = await languages();
      const out = new Map<
        string,
        { language: string; fields: Record<string, string>; updatedAt: Date }[]
      >();
      const found = { defaultLanguage: site.defaultLanguage, copies: out };
      if (!postIds.length || !site.languages.length) return found;
      const rows = await db
        .select({
          postId: translations.postId,
          language: translations.language,
          published: translations.published,
          publishedAt: translations.publishedAt,
        })
        .from(translations)
        .where(
          and(
            inArray(translations.postId, [...postIds]),
            isNotNull(translations.publishedAt),
            inArray(translations.language, [...site.languages]),
          ),
        );
      const order = new Map(site.languages.map((code, n) => [code, n]));
      rows.sort(
        (a, b) => (order.get(a.language) ?? 0) - (order.get(b.language) ?? 0),
      );
      for (const row of rows) {
        if (!row.published || !row.publishedAt) continue;
        const { paidBody: _paid, ...fields } = row.published;
        const list = out.get(row.postId) ?? [];
        list.push({
          language: row.language,
          fields,
          updatedAt: row.publishedAt,
        });
        out.set(row.postId, list);
      }
      return found;
    },
  };
}
export type PostTranslations = ReturnType<typeof createPostTranslations>;
