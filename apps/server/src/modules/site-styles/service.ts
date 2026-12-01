/*
 * Site styles (PRD 77, part B): one row holds the draft the page editor's
 * Styles tab edits and the published set visitors see. Both are read
 * through `resolveSiteStyles`, so the template's own styles are always
 * there and a row that no longer parses still renders the template.
 */
import {
  resolveSiteStyles,
  type SiteStyles,
  type SiteStylesState,
  stylesEdited,
} from "@repo/contracts";
import { type Database, eq, schema } from "@repo/db";

const rowId = "site";
const table = schema.siteStyles;
/** How long a server keeps the published styles before reading them again. */
const ttl = 10_000;

type Row = typeof table.$inferSelect;

/** The draft and what visitors see, for the Styles tab. */
function stateOf(found: Row | undefined): SiteStylesState {
  const published = resolveSiteStyles(found?.published ?? {});
  const draft = found ? resolveSiteStyles(found.draft) : published;
  return {
    draft,
    published,
    // Names count too: a renamed style is a change to publish.
    changed: JSON.stringify(draft) !== JSON.stringify(published),
    publishedAt: found?.publishedAt?.toISOString() ?? null,
    updatedAt: found?.updatedAt?.toISOString() ?? null,
  };
}

export function createSiteStyles(db: Database) {
  let last: { at: number; value: Promise<SiteStyles | null> } | null = null;
  async function row() {
    const [found] = await db
      .select()
      .from(table)
      .where(eq(table.id, rowId))
      .limit(1);
    return found;
  }
  async function write(
    values: Omit<Partial<typeof table.$inferInsert>, "draft"> & {
      draft: SiteStyles;
    },
  ) {
    const set = { ...values, updatedAt: new Date() };
    const [saved] = await db
      .insert(table)
      .values({ id: rowId, ...set })
      .onConflictDoUpdate({ target: table.id, set })
      .returning();
    last = null;
    return stateOf(saved);
  }
  return {
    /** The draft and what visitors see, for the Styles tab. */
    async state(): Promise<SiteStylesState> {
      return stateOf(await row());
    },
    /**
     * What visitors see, or null while it's the template's own (so public
     * pages carry nothing extra). Read at most once every ten seconds.
     */
    published(): Promise<SiteStyles | null> {
      if (!last || Date.now() - last.at > ttl) {
        const value = row().then((found) => {
          if (!found?.published) return null;
          const styles = resolveSiteStyles(found.published);
          return stylesEdited(styles) ? styles : null;
        });
        last = { at: Date.now(), value };
      }
      const current = last;
      current.value.catch(() => {
        if (last === current) last = null;
      });
      return current.value;
    },
    saveDraft(actorId: string, styles: SiteStyles) {
      return write({ draft: styles, updatedBy: actorId });
    },
    async publish(actorId: string) {
      const { draft } = await this.state();
      return write({
        draft,
        published: draft,
        publishedAt: new Date(),
        publishedBy: actorId,
        updatedBy: actorId,
      });
    },
    /** The draft goes back to what visitors see. */
    async discard(actorId: string) {
      const { published } = await this.state();
      return write({ draft: published, updatedBy: actorId });
    },
  };
}
export type SiteStylesStore = ReturnType<typeof createSiteStyles>;
