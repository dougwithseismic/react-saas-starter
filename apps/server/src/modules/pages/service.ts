import {
  notFoundSlug,
  type Page,
  type PageContent,
  type PageCreate,
  type PageSummary,
  type PageUpdate,
  type PublicPage,
  type SitePage,
  sitePartSlugs,
  siteParts,
  siteTemplate,
  starterPageContent,
  templateContent,
} from "@repo/contracts";
import { type Database, desc, eq, inArray, schema } from "@repo/db";
import { HTTPException } from "hono/http-exception";
import { runningExperimentIds } from "../experiments/service.js";

type Row = typeof schema.pages.$inferSelect;

const notFound = () =>
  new HTTPException(404, { message: "That page doesn't exist" });

function summary(row: Row): PageSummary {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    status: row.published ? "published" : "draft",
    hasUnpublishedChanges:
      !row.publishedAt || row.updatedAt.getTime() > row.publishedAt.getTime(),
    publishedAt: row.publishedAt?.toISOString() ?? null,
    updatedAt: row.updatedAt.toISOString(),
    updatedBy: row.updatedBy,
  };
}

function detail(row: Row): Page {
  return {
    ...summary(row),
    description: row.description,
    content: row.content as PageContent,
  };
}

// Postgres reports a taken slug as a unique violation on pages_slug_unique.
function isSlugTaken(error: unknown) {
  const cause = (error as { cause?: { code?: string; constraint?: string } })
    ?.cause;
  const target = cause ?? (error as { code?: string; constraint?: string });
  return target?.code === "23505" && target.constraint === "pages_slug_unique";
}
async function withSlugCheck<T>(work: () => Promise<T>) {
  try {
    return await work();
  } catch (error) {
    if (isSlugTaken(error))
      throw new HTTPException(409, {
        message: "Another page already uses that address",
      });
    throw error;
  }
}

function publicPage(row: Row): PublicPage {
  if (!row.published || !row.publishedAt) throw notFound();
  return {
    slug: row.slug,
    title: row.published.title,
    description: row.published.description,
    content: row.published.content as PageContent,
    publishedAt: row.publishedAt.toISOString(),
  };
}

export function createPages(db: Database, now: () => Date = () => new Date()) {
  const { pages } = schema;
  async function find(id: string) {
    const [row] = await db.select().from(pages).where(eq(pages.id, id));
    if (!row) throw notFound();
    return row;
  }
  return {
    async list() {
      const rows = await db
        .select()
        .from(pages)
        .orderBy(desc(pages.updatedAt), pages.id);
      return rows.map(summary);
    },
    async get(id: string) {
      return detail(await find(id));
    },
    async create(actorId: string, input: PageCreate) {
      const at = now();
      const [row] = await withSlugCheck(() =>
        db
          .insert(pages)
          .values({
            id: crypto.randomUUID(),
            slug: input.slug,
            title: input.title,
            content: starterPageContent(input.title),
            updatedBy: actorId,
            createdAt: at,
            updatedAt: at,
          })
          .returning(),
      );
      if (!row) throw new Error("The page was not created");
      return detail(row);
    },
    async update(actorId: string, id: string, input: PageUpdate) {
      const [row] = await withSlugCheck(() =>
        db
          .update(pages)
          .set({ ...input, updatedBy: actorId, updatedAt: now() })
          .where(eq(pages.id, id))
          .returning(),
      );
      if (!row) throw notFound();
      return detail(row);
    },
    // Visitors see the draft as it is now; later edits stay in the draft.
    async publish(actorId: string, id: string) {
      const current = await find(id);
      const [row] = await db
        .update(pages)
        .set({
          published: {
            title: current.title,
            description: current.description,
            content: current.content,
          },
          // Never earlier than the last edit, so the draft reads as published.
          publishedAt: new Date(
            Math.max(now().getTime(), current.updatedAt.getTime()),
          ),
          updatedBy: actorId,
        })
        .where(eq(pages.id, id))
        .returning();
      if (!row) throw notFound();
      return detail(row);
    },
    async unpublish(actorId: string, id: string) {
      const [row] = await db
        .update(pages)
        .set({ published: null, publishedAt: null, updatedBy: actorId })
        .where(eq(pages.id, id))
        .returning();
      if (!row) throw notFound();
      return detail(row);
    },
    async remove(id: string) {
      const [row] = await db
        .delete(pages)
        .where(eq(pages.id, id))
        .returning({ id: pages.id });
      if (!row) throw notFound();
    },
    /**
     * Every published page with an address of its own (not the header,
     * footer or not-found page), for the sitemap and the llms files.
     */
    async publishedPages() {
      const rows = await db.select().from(pages);
      return rows
        .filter(
          (row) =>
            row.published &&
            row.publishedAt &&
            !sitePartSlugs.includes(row.slug) &&
            row.slug !== notFoundSlug,
        )
        .map((row) => ({
          ...publicPage(row),
          updatedAt: (row.publishedAt as Date).toISOString(),
        }))
        .sort((a, b) => a.slug.localeCompare(b.slug));
    },
    /** A published page with the site's shared header and footer. */
    async site(slug: string): Promise<SitePage> {
      if (slug === siteParts.header || slug === siteParts.footer)
        throw notFound();
      const rows = await db
        .select()
        .from(pages)
        .where(inArray(pages.slug, [slug, siteParts.header, siteParts.footer]));
      const find = (wanted: string) =>
        rows.find((row) => row.slug === wanted && row.published);
      const page = find(slug);
      if (!page) throw notFound();
      const header = find(siteParts.header);
      const footer = find(siteParts.footer);
      return {
        page: publicPage(page),
        header: header ? publicPage(header) : null,
        footer: footer ? publicPage(footer) : null,
        // Ids only, so the response stays the same for every visitor.
        experiments: await runningExperimentIds(
          db,
          page.id,
          [page, header, footer].map((row) => row?.published?.content),
        ),
      };
    },
    /**
     * Adds the site template's pages, published. Pages whose address is
     * already taken are left alone, so it never overwrites anyone's work.
     */
    async installTemplate(actorId: string) {
      const at = now();
      const rows = siteTemplate.map((page) => {
        const content = templateContent(page);
        return {
          id: crypto.randomUUID(),
          slug: page.slug,
          title: page.title,
          description: page.description,
          content,
          published: {
            title: page.title,
            description: page.description,
            content,
          },
          publishedAt: at,
          updatedBy: actorId,
          createdAt: at,
          updatedAt: at,
        };
      });
      const created = await db
        .insert(pages)
        .values(rows)
        .onConflictDoNothing({ target: pages.slug })
        .returning({ slug: pages.slug });
      return {
        created: created.map((row) => row.slug),
        skipped: rows
          .map((row) => row.slug)
          .filter((slug) => !created.some((row) => row.slug === slug)),
      };
    },
  };
}
export type Pages = ReturnType<typeof createPages>;
