/*
 * Site styles (PRD 77, part B): one row holds the draft the page editor's
 * Styles tab edits and the published set visitors see. Both are read
 * through `resolveSiteStyles`, so the template's own styles are always
 * there and a row that no longer parses still renders the template.
 *
 * The draft's `updated_at` is its version: it moves when the draft does (a
 * save, a discard), not when it's published, as a page's does. A save made
 * on an older version is refused, so two admins can't overwrite each other.
 */
import {
  resolveSiteStyles,
  type SiteStyles,
  type SiteStylesState,
  stylesEdited,
} from "@repo/contracts";
import { type Database, eq, schema, type Transaction } from "@repo/db";
import { HTTPException } from "hono/http-exception";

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

/**
 * Whether a save made on the draft at `base` may be written over the
 * stored row: always when it says nothing (undefined), and otherwise only
 * when the row is still that version (null: no row yet). Compared to the
 * millisecond, as the server reads the time.
 */
export function sameDraftVersion(
  stored: Pick<Row, "updatedAt"> | undefined,
  base: string | null | undefined,
) {
  if (base === undefined) return true;
  if (base === null) return !stored;
  return !!stored && new Date(base).getTime() === stored.updatedAt.getTime();
}

/** A save made on a draft someone else has changed since. */
export const staleStyles = () =>
  new HTTPException(409, {
    message:
      "Someone else changed the site's styles. Reload to see their version.",
    cause: { code: "CONFLICT" },
  });

/**
 * The time a draft write sets: never at or before the stored one, so the
 * version only moves forward and two saves in one millisecond still differ.
 */
const savedAt = (stored: Pick<Row, "updatedAt"> | undefined) =>
  new Date(Math.max(Date.now(), stored ? stored.updatedAt.getTime() + 1 : 0));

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
  /** The row, locked until the transaction ends. */
  async function locked(tx: Transaction) {
    const [found] = await tx
      .select()
      .from(table)
      .where(eq(table.id, rowId))
      .for("update");
    return found;
  }
  /**
   * Writes the row in one transaction with it locked. `change` gets the row
   * as stored (undefined before the first write) and returns what to set,
   * or throws to write nothing.
   */
  async function write(
    change: (
      stored: Row | undefined,
    ) => Partial<typeof table.$inferInsert> & { draft: SiteStyles },
    { onlyNew = false }: { onlyNew?: boolean } = {},
  ) {
    const saved = await db.transaction(async (tx) => {
      const stored = await locked(tx);
      const set = change(stored);
      if (stored) {
        const [updated] = await tx
          .update(table)
          .set(set)
          .where(eq(table.id, rowId))
          .returning();
        return updated;
      }
      const insert = tx.insert(table).values({ id: rowId, ...set });
      // A first save that checked for no row: another admin's first save
      // may have landed since, which this one must not write over.
      const [inserted] = onlyNew
        ? await insert.onConflictDoNothing().returning()
        : await insert
            .onConflictDoUpdate({ target: table.id, set })
            .returning();
      if (!inserted) throw staleStyles();
      return inserted;
    });
    last = null;
    return stateOf(saved);
  }
  return {
    /** The draft and what visitors see, for the Styles tab. */
    async state(): Promise<SiteStylesState> {
      return stateOf(await row());
    },
    /**
     * The draft, or null while it's the template's own: what a page's
     * preview link shows (PRD 81, part B), as the editor's canvas does.
     */
    async draft(): Promise<SiteStyles | null> {
      const { draft } = stateOf(await row());
      return stylesEdited(draft) ? draft : null;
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
    /**
     * Saves the draft. `base` is the version it was made on (see
     * siteStylesSaveSchema): a draft that has moved on since is kept, and
     * the save refused (409).
     */
    saveDraft(actorId: string, styles: SiteStyles, base?: string | null) {
      return write(
        (stored) => {
          if (!sameDraftVersion(stored, base)) throw staleStyles();
          return {
            draft: styles,
            updatedBy: actorId,
            updatedAt: savedAt(stored),
          };
        },
        { onlyNew: base !== undefined },
      );
    },
    /**
     * Puts the draft live. The draft itself doesn't change, so its version
     * stays: an admin still editing carries on without a conflict.
     */
    publish(actorId: string) {
      return write((stored) => {
        const { draft } = stateOf(stored);
        return {
          draft,
          published: draft,
          publishedAt: new Date(),
          publishedBy: actorId,
          ...(stored
            ? {}
            : { updatedBy: actorId, updatedAt: savedAt(undefined) }),
        };
      });
    },
    /** The draft goes back to what visitors see: a new version of it. */
    discard(actorId: string) {
      return write((stored) => ({
        draft: stateOf(stored).published,
        updatedBy: actorId,
        updatedAt: savedAt(stored),
      }));
    },
  };
}
export type SiteStylesStore = ReturnType<typeof createSiteStyles>;
