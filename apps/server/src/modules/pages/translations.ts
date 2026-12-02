/*
 * Page translations (PRD 54): a copy of a page's content in one of the
 * site's other languages, with its own draft and published copy, exactly
 * like the page's. A translation starts as a copy of the page's draft and is
 * edited in the page editor; visitors see it at `/<language>/<slug>` once
 * it's published and the language is on in Site settings.
 */
import {
  hasLockedBlocks,
  isOverlaySlug,
  overlayLockedMessage,
  type PageContent,
  type PageTranslation,
  type PageTranslationSummary,
  type PageTranslationUpdate,
  pageLimits,
  parseFieldKey,
  type SiteLanguageCode,
  type SiteLanguagesInput,
  sameLinks,
  setTextAt,
  siteLanguage,
  type TextField,
  type TextTree,
  textFields,
  translationHeadKeys,
} from "@repo/contracts";
import { and, type Database, eq, schema } from "@repo/db";
import { HTTPException } from "hono/http-exception";
import { refuseUnsafeLinks, unsafeFieldLink } from "./links.js";
import { assertStoriesApproved, draftState, publishedCopy } from "./service.js";

type Row = typeof schema.pageTranslations.$inferSelect;

const notFound = () =>
  new HTTPException(404, { message: "That translation doesn't exist" });

function summary(row: Row): PageTranslationSummary {
  return {
    pageId: row.pageId,
    language: row.language as SiteLanguageCode,
    title: row.title,
    ...draftState(row),
    publishedAt: row.publishedAt?.toISOString() ?? null,
    updatedAt: row.updatedAt.toISOString(),
    updatedBy: row.updatedBy,
  };
}

/**
 * A page's words as fields, its title and description first under keys no
 * block has, for translating with an agent.
 */
export function translationFields(source: {
  title: string;
  description: string;
  content: unknown;
}): Pick<TextField, "key" | "label" | "text" | "format">[] {
  return [
    { key: translationHeadKeys.title, label: "Page title", text: source.title },
    ...(source.description.trim()
      ? [
          {
            key: translationHeadKeys.description,
            label: "Page description (search results and link previews)",
            text: source.description,
          },
        ]
      : []),
    ...textFields(source.content as TextTree).map(
      ({ key, label, text, format }) => ({
        key,
        label,
        text,
        ...(format ? { format } : {}),
      }),
    ),
  ];
}

/**
 * Puts a text's format on its block (PRD 97 part B): "markdown" or plain.
 * A block's format belongs to its `text`, so other fields leave it be.
 */
function setFormatAt(tree: TextTree, key: string, format: string | undefined) {
  const field = parseFieldKey(key);
  const props = field && tree[field.nodeId]?.props;
  if (!props || field.path.length !== 1 || field.path[0] !== "text") return;
  if (format) props.format = format;
  else delete props.format;
}

const listed = (keys: string[]) =>
  keys.length > 3
    ? `${keys.slice(0, 3).join(", ")} and ${keys.length - 3} more`
    : keys.join(", ");

function detail(row: Row): PageTranslation {
  return {
    ...summary(row),
    description: row.description,
    content: row.content as PageContent,
  };
}

export function createPageTranslations(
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
  const { pages, pageTranslations } = schema;
  const which = (pageId: string, language: string) =>
    and(
      eq(pageTranslations.pageId, pageId),
      eq(pageTranslations.language, language),
    );
  async function find(pageId: string, language: string) {
    const [row] = await db
      .select()
      .from(pageTranslations)
      .where(which(pageId, language));
    if (!row) throw notFound();
    return row;
  }
  async function page(pageId: string) {
    const [row] = await db
      .select({
        title: pages.title,
        description: pages.description,
        content: pages.content,
      })
      .from(pages)
      .where(eq(pages.id, pageId));
    if (!row)
      throw new HTTPException(404, { message: "That page doesn't exist" });
    return row;
  }
  async function assertOffered(language: string) {
    const site = await languages();
    if (!site.languages.includes(language as SiteLanguageCode))
      throw new HTTPException(400, {
        message:
          language === site.defaultLanguage
            ? "The page itself is in the default language."
            : `Add ${siteLanguage(language)?.name ?? language} in Site settings first.`,
      });
  }
  return {
    /** Every translation of a page, in any language, by language. */
    async list(pageId: string) {
      await page(pageId);
      const rows = await db
        .select()
        .from(pageTranslations)
        .where(eq(pageTranslations.pageId, pageId))
        .orderBy(pageTranslations.language);
      return rows.map(summary);
    },
    async get(pageId: string, language: string) {
      return detail(await find(pageId, language));
    },
    /**
     * Starts a translation as a copy of the page's draft: its title,
     * description and content, ready to be rewritten in the language.
     */
    async create(actorId: string, pageId: string, language: SiteLanguageCode) {
      await assertOffered(language);
      const source = await page(pageId);
      // A copy is a save: a link the site refuses is fixed on the page first.
      refuseUnsafeLinks(source.content as PageContent);
      const at = now();
      const [row] = await db
        .insert(pageTranslations)
        .values({
          pageId,
          language,
          title: source.title,
          description: source.description,
          content: source.content,
          updatedBy: actorId,
          createdAt: at,
          updatedAt: at,
        })
        .onConflictDoNothing()
        .returning();
      if (!row)
        throw new HTTPException(409, {
          message: `This page already has a ${siteLanguage(language)?.name ?? language} translation.`,
        });
      return detail(row);
    },
    async update(
      actorId: string,
      pageId: string,
      language: string,
      input: PageTranslationUpdate,
    ) {
      // An overlay's translation can't hold a Locked block (PRD 94) either.
      if (input.content && hasLockedBlocks(input.content)) {
        const [owner] = await db
          .select({ slug: pages.slug })
          .from(pages)
          .where(eq(pages.id, pageId));
        if (owner && isOverlaySlug(owner.slug))
          throw new HTTPException(400, { message: overlayLockedMessage });
      }
      refuseUnsafeLinks(input.content);
      const [row] = await db
        .update(pageTranslations)
        .set({ ...input, updatedBy: actorId, updatedAt: now() })
        .where(which(pageId, language))
        .returning();
      if (!row) throw notFound();
      return detail(row);
    },
    /**
     * A page's words in the default language beside a language's draft, for
     * an agent to translate (the get_page_text tool). `baseUpdatedAt` goes
     * back with the save, so a person's edit in between wins.
     */
    async text(pageId: string, language: string) {
      await assertOffered(language);
      const source = await page(pageId);
      const [current] = await db
        .select()
        .from(pageTranslations)
        .where(which(pageId, language));
      const original = new Map(
        translationFields(source).map((field) => [field.key, field]),
      );
      // The translation's own fields: its blocks can differ from the page's.
      return {
        translation: current ? summary(current) : null,
        baseUpdatedAt: current?.updatedAt.toISOString() ?? null,
        fields: translationFields(current ?? source).map((field) => {
          const from = original.get(field.key);
          const text = from?.text ?? field.text;
          // Inline Markdown rather than plain words (PRD 97 part B), as the
          // page's text is now: the format goes with the words to translate.
          const format = from ? from.format : field.format;
          return {
            key: field.key,
            label: field.label,
            text,
            ...(format ? { format } : {}),
            // Null until it reads differently from the original.
            translated: current && field.text !== text ? field.text : null,
          };
        }),
      };
    },
    /**
     * Saves an agent's translation into the language's draft, field by
     * field (the save_page_translation tool). Starts the translation when
     * there's none. Never publishes. Refuses when the draft changed since
     * `baseUpdatedAt`, a key isn't text on the page, or a field's link
     * addresses differ from the original's.
     */
    async saveText(
      actorId: string,
      pageId: string,
      language: string,
      fields: { key: string; text: string }[],
      baseUpdatedAt: string | null,
    ) {
      await assertOffered(language);
      const source = await page(pageId);
      return db.transaction(async (tx) => {
        const [current] = await tx
          .select()
          .from(pageTranslations)
          .where(which(pageId, language))
          .for("update");
        if ((current?.updatedAt.toISOString() ?? null) !== baseUpdatedAt)
          throw new HTTPException(409, {
            message: current
              ? "The translation changed after you read it (someone may be editing it). Read it again with get_page_text and translate what changed."
              : "The translation was deleted after you read it. Read it again with get_page_text.",
          });
        const draft = current ?? { ...source };
        const own = new Map(translationFields(draft).map((f) => [f.key, f]));
        const original = new Map(
          translationFields(source).map((f) => [f.key, f]),
        );
        // A field's format is the page's, as `text` gave it with the words;
        // a block only the translation has keeps its own.
        const formatOf = (key: string) =>
          original.has(key) ? original.get(key)?.format : own.get(key)?.format;
        const unknown = fields
          .filter((field) => !own.has(field.key))
          .map((field) => field.key);
        if (unknown.length > 0)
          throw new HTTPException(400, {
            message: `These keys aren't text on this page: ${listed(unknown)}. Use the keys get_page_text returned.`,
          });
        const moved = fields
          .filter(
            (field) =>
              !sameLinks(
                original.get(field.key)?.text ?? own.get(field.key)?.text ?? "",
                field.text,
                formatOf(field.key),
              ),
          )
          .map((field) => field.key);
        if (moved.length > 0)
          throw new HTTPException(400, {
            message: `These fields change, add or drop a link address: ${listed(moved)}. Keep every Markdown link and web address exactly as in the original; translate only the words.`,
          });
        const text = (key: string) =>
          fields.find((field) => field.key === key)?.text.trim();
        const title = text(translationHeadKeys.title) || draft.title;
        const description =
          text(translationHeadKeys.description) ?? draft.description;
        if (title.length > pageLimits.title)
          throw new HTTPException(400, {
            message: `Keep the title to ${pageLimits.title} characters.`,
          });
        if (description.length > pageLimits.description)
          throw new HTTPException(400, {
            message: `Keep the description to ${pageLimits.description} characters.`,
          });
        const blocks = fields.filter((field) => !field.key.startsWith("@"));
        // What's written is checked as any write of a page is, each field as
        // its block will read it.
        const unsafe = unsafeFieldLink(
          draft.content as TextTree,
          blocks,
          formatOf,
        );
        if (unsafe) throw new HTTPException(400, { message: unsafe });
        const content = structuredClone(draft.content) as TextTree;
        for (const field of blocks) {
          setTextAt(content, field.key, field.text);
          setFormatAt(content, field.key, formatOf(field.key));
        }
        const at = now();
        const values = {
          title,
          description,
          content,
          updatedBy: actorId,
          updatedAt: at,
        };
        const [row] = current
          ? await tx
              .update(pageTranslations)
              .set(values)
              .where(which(pageId, language))
              .returning()
          : await tx
              .insert(pageTranslations)
              .values({ pageId, language, createdAt: at, ...values })
              .onConflictDoNothing()
              .returning();
        if (!row)
          throw new HTTPException(409, {
            message:
              "The translation was started after you read it. Read it again with get_page_text.",
          });
        return summary(row);
      });
    },
    // Visitors see the draft as it is now, like a page's publish.
    async publish(actorId: string, pageId: string, language: string) {
      const current = await find(pageId, language);
      assertStoriesApproved(current.content);
      const [row] = await db
        .update(pageTranslations)
        .set({ ...publishedCopy(current, now()), updatedBy: actorId })
        .where(which(pageId, language))
        .returning();
      if (!row) throw notFound();
      return detail(row);
    },
    async unpublish(actorId: string, pageId: string, language: string) {
      const [row] = await db
        .update(pageTranslations)
        .set({ published: null, publishedAt: null, updatedBy: actorId })
        .where(which(pageId, language))
        .returning();
      if (!row) throw notFound();
      return detail(row);
    },
    async remove(pageId: string, language: string) {
      const [row] = await db
        .delete(pageTranslations)
        .where(which(pageId, language))
        .returning({ pageId: pageTranslations.pageId });
      if (!row) throw notFound();
    },
  };
}
export type PageTranslations = ReturnType<typeof createPageTranslations>;
