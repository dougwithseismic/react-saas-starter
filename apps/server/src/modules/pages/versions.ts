/*
 * Page versions (PRD 81, part A): every publish of a page keeps what
 * visitors saw from then on, numbered per page, with a line saying what
 * changed since the version before. A version restores into the draft,
 * never straight to live, and the last `pageVersionLimits.keep` per page
 * are kept. Agents never publish, so every version is a person's publish
 * (or the site template's install).
 */
import {
  isEmptyDiff,
  type MediaRestored,
  type PageVersion,
  type PageVersionChanges,
  type PageVersionList,
  type PageVersionRestore,
  type PageVersionSummary,
  pageUpdateSchema,
  pageVersionDiff,
  pageVersionLimits,
  type RestoredPage,
  versionChanges,
  versionSettings,
  versionSummary,
} from "@repo/contracts";
import {
  and,
  type Database,
  desc,
  eq,
  gt,
  inArray,
  schema,
  sql,
  type Transaction,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import { settleDeleted } from "../components/settle.js";
import type { RestoringMedia } from "../media/service.js";
import type { Pages } from "./service.js";

type Snapshot = NonNullable<typeof schema.pages.$inferSelect.published>;
const { pages, pageVersions, user } = schema;

const noChanges = { added: 0, changed: 0, removed: 0, moved: 0, fields: [] };
const firstPublish: PageVersionChanges = { ...noChanges, first: true };

/** A version row to insert, with a fresh id. */
const versionRow = (row: Omit<typeof pageVersions.$inferInsert, "id">) => ({
  id: crypto.randomUUID(),
  ...row,
});

/**
 * Keeps a publish as the page's next version, inside the publish's
 * transaction, which holds the page's row. `page` is the row before
 * publishing. A page live from before history began keeps that copy as
 * the version before, so the first restore point is what visitors saw.
 * Publishing a live page again with nothing changed adds no version.
 */
export async function recordVersion(
  tx: Transaction,
  page: {
    id: string;
    slug: string;
    published: Snapshot | null;
    publishedAt: Date | null;
  },
  published: Snapshot,
  { actorId, at }: { actorId: string | null; at: Date },
) {
  const [newest] = await tx
    .select({ number: pageVersions.number })
    .from(pageVersions)
    .where(eq(pageVersions.pageId, page.id))
    .orderBy(desc(pageVersions.number))
    .limit(1);
  let number = newest?.number ?? 0;
  // What visitors saw until now, or, for a page published again after
  // being taken down, its last version.
  let previous = page.published;
  if (page.published && !newest) {
    number = 1;
    await tx.insert(pageVersions).values(
      versionRow({
        pageId: page.id,
        number,
        slug: page.slug,
        snapshot: page.published,
        changes: { ...noChanges, baseline: true },
        publishedBy: null,
        createdAt: page.publishedAt ?? at,
      }),
    );
  } else if (!page.published && newest) {
    const [last] = await tx
      .select({ snapshot: pageVersions.snapshot })
      .from(pageVersions)
      .where(
        and(
          eq(pageVersions.pageId, page.id),
          eq(pageVersions.number, newest.number),
        ),
      );
    previous = last?.snapshot ?? null;
  }
  const diff = previous ? pageVersionDiff(previous, published) : null;
  if (page.published && diff && isEmptyDiff(diff)) return;
  await tx.insert(pageVersions).values(
    versionRow({
      pageId: page.id,
      number: number + 1,
      slug: page.slug,
      snapshot: published,
      changes: diff ? versionChanges(diff) : firstPublish,
      publishedBy: actorId,
      createdAt: at,
    }),
  );
}

/** First versions of pages published as they were created (the site template). */
export async function recordFirstVersions(
  tx: Transaction,
  rows: { id: string; slug: string; published: Snapshot | null }[],
  { actorId, at }: { actorId: string | null; at: Date },
) {
  const published = rows.filter(
    (row): row is typeof row & { published: Snapshot } => !!row.published,
  );
  if (!published.length) return;
  await tx.insert(pageVersions).values(
    published.map((row) =>
      versionRow({
        pageId: row.id,
        number: 1,
        slug: row.slug,
        snapshot: row.published,
        changes: firstPublish,
        publishedBy: actorId,
        createdAt: at,
      }),
    ),
  );
}

const pruneJob = "page-versions.prune";
const week = 7 * 24 * 60 * 60_000;

/**
 * Drops each page's versions beyond the newest `keep`, at most once a
 * week across servers: the run is claimed first, so a second call (or
 * another server) within the week does nothing and returns null. The claim
 * and the delete are one transaction, so a failed delete gives the week
 * back and the next check retries.
 */
export async function prunePageVersions(db: Database, at = new Date()) {
  return db.transaction(async (tx) => {
    const claimed = await tx
      .insert(schema.jobRuns)
      .values({ name: pruneJob, lastRunAt: at })
      .onConflictDoUpdate({
        target: schema.jobRuns.name,
        set: { lastRunAt: at },
        setWhere: sql`${schema.jobRuns.lastRunAt} < ${new Date(at.getTime() - week).toISOString()}`,
      })
      .returning({ name: schema.jobRuns.name });
    if (!claimed.length) return null;
    const ranked = tx
      .select({
        id: pageVersions.id,
        rank: sql<number>`row_number() over (partition by ${pageVersions.pageId} order by ${pageVersions.number} desc)`.as(
          "rank",
        ),
      })
      .from(pageVersions)
      .as("ranked");
    const gone = await tx
      .delete(pageVersions)
      .where(
        inArray(
          pageVersions.id,
          tx
            .select({ id: ranked.id })
            .from(ranked)
            .where(gt(ranked.rank, pageVersionLimits.keep)),
        ),
      )
      .returning({ id: pageVersions.id });
    return gone.length;
  });
}

const notFound = () =>
  new HTTPException(404, { message: "That version doesn't exist any more" });

/** What the list shows of a version: not its content. */
const listed = {
  id: pageVersions.id,
  number: pageVersions.number,
  slug: pageVersions.slug,
  changes: pageVersions.changes,
  createdAt: pageVersions.createdAt,
  publishedById: pageVersions.publishedBy,
  publishedByName: user.name,
};
type Listed = {
  id: string;
  number: number;
  slug: string;
  changes: PageVersionChanges;
  createdAt: Date;
  publishedById: string | null;
  publishedByName: string | null;
};

function summary(row: Listed): Omit<PageVersionSummary, "live"> {
  return {
    id: row.id,
    number: row.number,
    slug: row.slug,
    createdAt: row.createdAt.toISOString(),
    publishedBy:
      row.publishedById && row.publishedByName !== null
        ? { id: row.publishedById, name: row.publishedByName }
        : null,
    changes: row.changes,
    summary: versionSummary(row.changes),
  };
}

export function createPageVersions(
  db: Database,
  pagesService: Pick<Pages, "update">,
  {
    media,
  }: {
    /**
     * The media library (PRD 131): a version is taken through the
     * replacements made since it was published, and the files it uses come
     * back from the bin. Without it a version restores as it was kept.
     */
    media?: RestoringMedia;
  } = {},
) {
  async function find(pageId: string, versionId: string) {
    const [row] = await db
      .select({ ...listed, snapshot: pageVersions.snapshot })
      .from(pageVersions)
      .leftJoin(user, eq(user.id, pageVersions.publishedBy))
      .where(
        and(eq(pageVersions.pageId, pageId), eq(pageVersions.id, versionId)),
      );
    if (!row) throw notFound();
    return row;
  }

  return {
    /**
     * The page's versions, newest first, without their content. The newest
     * is what visitors see, unless the page has been taken down since.
     */
    async list(pageId: string): Promise<PageVersionList> {
      const [[page], rows] = await Promise.all([
        db
          .select({ publishedAt: pages.publishedAt })
          .from(pages)
          .where(eq(pages.id, pageId)),
        db
          .select(listed)
          .from(pageVersions)
          .leftJoin(user, eq(user.id, pageVersions.publishedBy))
          .where(eq(pageVersions.pageId, pageId))
          .orderBy(desc(pageVersions.number))
          .limit(pageVersionLimits.keep),
      ]);
      if (!page)
        throw new HTTPException(404, { message: "That page doesn't exist" });
      const live = page.publishedAt ? rows[0]?.number : undefined;
      return {
        versions: rows.map((row) => ({
          ...summary(row),
          live: row.number === live,
        })),
        keep: pageVersionLimits.keep,
      };
    },
    /**
     * One version with what visitors saw, for its preview. A component
     * deleted since shows as the plain layers restoring it would give.
     */
    async get(pageId: string, versionId: string): Promise<PageVersion> {
      const row = await find(pageId, versionId);
      const { snapshot } = row;
      const kept = {
        title: snapshot.title,
        description: snapshot.description,
        content: snapshot.content,
        ...versionSettings(snapshot),
      };
      return {
        ...summary(row),
        ...kept,
        content: await settleDeleted(db, snapshot.content),
        // The preview shows a file replaced since as it was; the history
        // says a restore won't bring it back.
        ...(media
          ? {
              replacedSince: (await media.restoredWith(kept, row.createdAt))
                .replaced.length,
            }
          : {}),
      };
    },
    /**
     * Copies a version's content and settings into the draft, as a
     * person's save: never its address, and never straight to live.
     * Checked as a save is, so a version from before today's limits that
     * no longer fits is refused rather than half restored.
     *
     * History isn't rewritten when a file is replaced everywhere (PRD
     * 131), so the version is taken through the replacements made since
     * it was published: the draft gets the file each of its files' uses
     * went to, not the one that was replaced. A file the saved draft uses
     * that's in the bin comes back to the library, and `media` says all of
     * that, with the addresses of files deleted since (the restore goes
     * ahead; they show nothing).
     *
     * All of it is the save's own transaction (`inside`): the
     * replacements are read after waiting out a replace under way and
     * before the page is locked, the bin and the missing files are read
     * from the draft as saved (an instance of a deleted component has
     * become its layers by then, with whatever files those hold), and
     * the binned files come back with the draft or not at all.
     */
    async restore(
      actorId: string,
      pageId: string,
      versionId: string,
      { baseUpdatedAt }: PageVersionRestore,
    ): Promise<RestoredPage> {
      const row = await find(pageId, versionId);
      const { snapshot } = row;
      const kept = {
        title: snapshot.title,
        description: snapshot.description,
        content: snapshot.content,
        ...versionSettings(snapshot),
      };
      const checked = (fields: typeof kept) => {
        const parsed = pageUpdateSchema.safeParse({ ...fields, baseUpdatedAt });
        if (!parsed.success)
          throw new HTTPException(409, {
            message: `Version ${row.number} can't be restored: ${parsed.error.issues[0]?.message ?? "it no longer passes the page's checks"}.`,
          });
        return parsed.data;
      };
      const asKept = checked(kept);
      if (!media)
        return pagesService.update(actorId, pageId, asKept, { byPerson: true });
      let replaced: MediaRestored["replaced"] = [];
      let report: MediaRestored | undefined;
      const page = await pagesService.update(actorId, pageId, asKept, {
        byPerson: true,
        inside: {
          first: async (tx) => {
            await media.awaitReplaces(tx);
            const carried = await media.restoredWith(kept, row.createdAt, tx);
            replaced = carried.replaced;
            const { baseUpdatedAt: _base, ...fields } = replaced.length
              ? checked(carried.value)
              : asKept;
            return fields;
          },
          last: async (tx, saved) => {
            const standing = await media.standing(
              [
                saved.title,
                saved.description,
                saved.content,
                saved.headCode,
                saved.shareImage,
              ],
              tx,
            );
            report = {
              replaced,
              // The draft uses them now, so they leave the bin with it.
              unbinned: await media.unbin(standing.binned, tx),
              missing: standing.missing,
            };
          },
        },
      });
      if (report?.unbinned.length) media.usageChanged();
      return { ...page, media: report };
    },
  };
}
export type PageVersions = ReturnType<typeof createPageVersions>;
