/*
 * Page templates (PRD 80, part H): a page's draft saved to start new pages
 * from. A template keeps the content and the settings that suit any page
 * (head code, noindex, site search), never the address, the password or
 * the share image, and none of the page's split tests.
 */
import {
  type PageContent,
  type PageTemplate,
  type PageTemplateCreate,
  type PageTemplateUpdate,
  pageHasAddress,
  pageOutline,
  pageTemplateLimits,
  templateNameFor,
} from "@repo/contracts";
import { type Database, desc, eq, schema, sql } from "@repo/db";
import { HTTPException } from "hono/http-exception";
import { refuseUnsafeInstanceLinks } from "../components/links.js";
import { withoutSplitTests } from "../experiments/tree.js";
import { refuseUnsafeLinks } from "./links.js";

type Row = typeof schema.pageTemplates.$inferSelect;
const { pages, pageTemplates } = schema;
/** What the admin sees of a template: not its content. */
const listed = {
  id: pageTemplates.id,
  name: pageTemplates.name,
  description: pageTemplates.description,
  sections: pageTemplates.sections,
  createdAt: pageTemplates.createdAt,
  updatedAt: pageTemplates.updatedAt,
};

const gone = () =>
  new HTTPException(404, { message: "That template doesn't exist any more" });

const toTemplate = (row: Pick<Row, keyof typeof listed>): PageTemplate => ({
  ...row,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
});

export function createPageTemplates(
  db: Database,
  { now = () => new Date() }: { now?: () => Date } = {},
) {
  return {
    /** Every template, newest first. */
    async list(): Promise<PageTemplate[]> {
      const rows = await db
        .select(listed)
        .from(pageTemplates)
        .orderBy(desc(pageTemplates.createdAt), pageTemplates.id);
      return rows.map(toTemplate);
    },
    /** Saves the page's draft as a new template, named for the page unless named. */
    async save(
      actorId: string,
      input: PageTemplateCreate,
    ): Promise<PageTemplate> {
      const [page] = await db
        .select()
        .from(pages)
        .where(eq(pages.id, input.pageId));
      if (!page)
        throw new HTTPException(404, { message: "That page doesn't exist" });
      if (!pageHasAddress(page.slug))
        throw new HTTPException(400, {
          message:
            "The header, footer and not-found page can't be saved as templates.",
        });
      const at = now();
      const content = withoutSplitTests(page.content as PageContent);
      // A copy is a save: a link the site refuses is fixed on the page first.
      refuseUnsafeLinks(content);
      await refuseUnsafeInstanceLinks(db, content);
      return db.transaction(async (tx) => {
        // Counted under a lock, so two saves at once can't pass the limit.
        await tx.execute(
          sql`lock table ${pageTemplates} in share row exclusive mode`,
        );
        const [counted] = await tx
          .select({ count: sql<number>`count(*)::int` })
          .from(pageTemplates);
        if ((counted?.count ?? 0) >= pageTemplateLimits.count)
          throw new HTTPException(409, {
            message: `You have ${pageTemplateLimits.count} templates, the most there can be. Delete one you no longer use first.`,
          });
        const [row] = await tx
          .insert(pageTemplates)
          .values({
            id: crypto.randomUUID(),
            name: input.name ?? templateNameFor(page.title),
            description: input.description ?? "",
            content,
            sections: pageOutline(content),
            settings: {
              headCode: page.headCode,
              noindex: page.noindex,
              inSiteSearch: page.inSiteSearch,
            },
            createdBy: actorId,
            createdAt: at,
            updatedAt: at,
          })
          .returning(listed);
        if (!row) throw new Error("The template was not saved");
        return toTemplate(row);
      });
    },
    async update(id: string, change: PageTemplateUpdate) {
      const [row] = await db
        .update(pageTemplates)
        .set({ ...change, updatedAt: now() })
        .where(eq(pageTemplates.id, id))
        .returning(listed);
      if (!row) throw gone();
      return toTemplate(row);
    },
    async remove(id: string) {
      const [row] = await db
        .delete(pageTemplates)
        .where(eq(pageTemplates.id, id))
        .returning({ id: pageTemplates.id });
      if (!row) throw gone();
    },
    /** What a new page started from the template gets. */
    async draft(id: string) {
      const [row] = await db
        .select({
          content: pageTemplates.content,
          settings: pageTemplates.settings,
        })
        .from(pageTemplates)
        .where(eq(pageTemplates.id, id));
      if (!row) throw gone();
      return { content: row.content as PageContent, settings: row.settings };
    },
  };
}
export type PageTemplates = ReturnType<typeof createPageTemplates>;
