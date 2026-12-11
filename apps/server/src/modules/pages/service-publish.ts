import {
  type PageBulk,
  type PageBulkResult,
  type PageContent,
  type PageMove,
  type PageScheduleAction,
  pageHasAddress,
  pagePath,
} from "@repo/contracts";
import {
  and,
  type Database,
  eq,
  inArray,
  schema,
  sql,
  type Transaction,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import { settleDeleted } from "../components/settle.js";
import { assertOverlaySettings } from "../overlays/site.js";
import {
  dropEmptyFolderAccess,
  renameFolderAccess,
} from "../paywalls/access.js";
import {
  assertStoriesApproved,
  notFound,
  type PagesRuntime,
  type PublishAlongside,
  publishedCopy,
  refuseBeyondContentPublish,
  type ScheduleCleared,
  summary,
  withSlugCheck,
} from "./service-shared.js";
import { recordVersion } from "./versions.js";

export function createPagesPublish(
  runtime: PagesRuntime,
  deps: {
    remove: (
      id: string,
      options?: { design?: (tx: Transaction) => Promise<void> },
    ) => Promise<void>;
    dropEmptyFolderPasswords: (
      tx: Database | Transaction,
      slugs: string[],
    ) => Promise<void>;
    renameFolderPasswords: (
      tx: Transaction,
      actorId: string,
      folder: { from: string; to: string },
    ) => Promise<void>;
  },
) {
  const {
    db,
    pages,
    pageRedirects,
    now,
    onPublished,
    lessonAmong,
    lessonsMove,
    folderPasswords,
    folderAccess,
    pageDetail,
    checkAddress,
    keepOldAddresses,
  } = runtime;
  const { remove, dropEmptyFolderPasswords, renameFolderPasswords } = deps;

  /**
   * A publish or unpublish, by hand or on schedule, does what the page's
   * scheduled one of the same kind would have (PRD 81, part B), so that
   * one goes: a publish scheduled for Monday mustn't put the weekend's
   * edits live after Friday's publish by hand. A failed one goes too.
   */
  async function clearSchedule(
    tx: Database | Transaction,
    id: string,
    action: PageScheduleAction,
    cleared?: ScheduleCleared,
  ) {
    const { pageSchedules } = schema;
    const [gone] = await tx
      .delete(pageSchedules)
      .where(
        and(eq(pageSchedules.pageId, id), eq(pageSchedules.action, action)),
      )
      .returning({
        runAt: pageSchedules.runAt,
        failedAt: pageSchedules.failedAt,
      });
    if (gone)
      cleared?.({
        pageId: id,
        action,
        at: gone.runAt.toISOString(),
        failed: gone.failedAt !== null,
      });
  }

  // Visitors see the draft as it is now; later edits stay in the draft.
  // Each publish is kept as a version (PRD 81, part A). A scheduled publish
  // (part B) runs inside the transaction that holds its schedule.
  // `alongside` publishes more with it, in the same transaction: the draft
  // forms on it (PRD 88, part A), and `parts`, the components it publishes
  // (PRD 78), locked for that before anything else here reads them.
  async function publishRow(
    actorId: string,
    id: string,
    within?: Transaction,
    cleared?: ScheduleCleared,
    alongside?: PublishAlongside,
    parts: readonly string[] = [],
    // A content editor's publish (PRD 83, part B).
    contentOnly = false,
  ) {
    const work = async (tx: Transaction) => {
      const [found] = await tx
        .select()
        .from(pages)
        .where(eq(pages.id, id))
        .for("update");
      if (!found) throw notFound();
      // An instance of a deleted component goes live as plain layers, its
      // last published look (PRD 78), and the draft has them too. The
      // components it publishes are locked for writing here, in id order
      // with the ones it only shows: never read-locked first and then
      // asked for more, which two publishes of one would wait on forever.
      const current = {
        ...found,
        content: await settleDeleted(tx, found.content, { update: parts }),
      };
      // Checked on the draft as it would go live, against the live page.
      if (contentOnly) await refuseBeyondContentPublish(tx, current);
      assertStoriesApproved(current.content);
      // An overlay has its settings (PRD 79, part C).
      assertOverlaySettings(current.slug, current.content);
      await alongside?.(tx, current.content as PageContent);
      const at = now();
      const copy = publishedCopy(current, at);
      const [row] = await tx
        .update(pages)
        .set({
          ...copy,
          content: current.content,
          agentDraftedAt: null,
          updatedBy: actorId,
        })
        .where(eq(pages.id, id))
        .returning();
      if (!row) throw notFound();
      await recordVersion(tx, current, copy.published, { actorId, at });
      await clearSchedule(tx, id, "publish", cleared);
      await onPublished?.(tx, row, actorId);
      return row;
    };
    return within ? within.transaction(work) : db.transaction(work);
  }

  async function unpublishRow(
    actorId: string,
    id: string,
    within?: Transaction,
    cleared?: ScheduleCleared,
  ) {
    const work = async (tx: Transaction) => {
      const [row] = await tx
        .update(pages)
        .set({ published: null, publishedAt: null, updatedBy: actorId })
        .where(eq(pages.id, id))
        .returning();
      if (!row) throw notFound();
      await clearSchedule(tx, id, "unpublish", cleared);
      return row;
    };
    return within ? within.transaction(work) : db.transaction(work);
  }

  /**
   * `within` runs it inside a scheduled publish's transaction (PRD 81,
   * part B); `cleared` hears of the scheduled publish it replaced;
   * `alongside` publishes more in the same transaction (PRD 88, part A).
   */
  async function publish(
    actorId: string,
    id: string,
    {
      within,
      cleared,
      alongside,
      components = [],
      contentOnly = false,
    }: {
      within?: Transaction;
      cleared?: ScheduleCleared;
      alongside?: PublishAlongside;
      /** The components `alongside` publishes with it (PRD 78). */
      components?: readonly string[];
      /**
       * A content editor's publish (PRD 83, part B): refused unless the
       * page is live and its draft differs only in words and pictures.
       */
      contentOnly?: boolean;
    } = {},
  ) {
    return pageDetail(
      await publishRow(
        actorId,
        id,
        within,
        cleared,
        alongside,
        components,
        contentOnly,
      ),
    );
  }

  async function unpublish(
    actorId: string,
    id: string,
    {
      within,
      cleared,
    }: { within?: Transaction; cleared?: ScheduleCleared } = {},
  ) {
    return pageDetail(await unpublishRow(actorId, id, within, cleared));
  }

  /**
   * One action on several pages, each on its own (PRD 80, part G): one
   * failing leaves the rest done.
   */
  async function bulk(
    actorId: string,
    { ids, action }: PageBulk,
    { cleared }: { cleared?: ScheduleCleared } = {},
  ): Promise<PageBulkResult> {
    const result: PageBulkResult = { done: [], failed: [] };
    for (const id of new Set(ids)) {
      try {
        if (action === "delete") await remove(id);
        else if (action === "publish")
          await publishRow(actorId, id, undefined, cleared);
        else await unpublishRow(actorId, id, undefined, cleared);
        result.done.push(id);
      } catch (error) {
        if (!(error instanceof HTTPException)) throw error;
        result.failed.push({ id, message: error.message });
      }
    }
    return result;
  }

  /**
   * New addresses for several pages in one go, all or none (PRD 80, part
   * G): into a folder, or a folder renamed. Pages may trade addresses. A
   * renamed folder's password goes with it, and a folder left without
   * pages loses its own (part H).
   */
  async function move(
    actorId: string,
    { moves, folder }: PageMove,
    {
      lessons: movingLessons = false,
    }: {
      /** A course's new address moves its lessons (PRD 99). */
      lessons?: boolean;
    } = {},
  ) {
    const ids = moves.map((item) => item.id);
    const slugs = moves.map((item) => item.slug);
    if (new Set(ids).size !== ids.length)
      throw new HTTPException(400, { message: "A page is listed twice." });
    if (new Set(slugs).size !== slugs.length)
      throw new HTTPException(409, {
        message: "Two pages can't have the same address.",
      });
    const kept = slugs.find((slug) => !pageHasAddress(slug));
    if (kept)
      throw new HTTPException(400, {
        message: `${pagePath(kept)} is kept for the header, footer, not-found page and overlays.`,
      });
    for (const slug of slugs) await checkAddress(slug);
    const rows = await withSlugCheck(() =>
      db.transaction(async (tx) => {
        const before = await tx
          .select({
            id: pages.id,
            slug: pages.slug,
            title: pages.title,
            publishedAt: pages.publishedAt,
          })
          .from(pages)
          .where(inArray(pages.id, ids))
          .for("update");
        if (before.length !== ids.length) throw notFound();
        if (!movingLessons && (await lessonAmong(tx, ids)))
          throw new HTTPException(400, { message: lessonsMove });
        const fixed = before.find((row) => !pageHasAddress(row.slug));
        if (fixed)
          throw new HTTPException(400, {
            message: `"${fixed.title}" has no address of its own to move.`,
          });
        // Each page leaves its address first, for one no address can be,
        // so pages can trade places.
        await tx
          .update(pages)
          .set({ slug: sql`'~' || ${pages.id}` })
          .where(inArray(pages.id, ids));
        await keepOldAddresses(tx, before);
        // The new addresses are these pages' now, not old ones'.
        await tx
          .delete(pageRedirects)
          .where(inArray(pageRedirects.fromPath, slugs.map(pagePath)));
        const to = sql.join(
          moves.map(({ id, slug }) => sql`when ${id} then ${slug}`),
          sql` `,
        );
        const moved = await tx
          .update(pages)
          .set({
            slug: sql`case ${pages.id} ${to} end`,
            updatedBy: actorId,
            updatedAt: now(),
          })
          .where(inArray(pages.id, ids))
          .returning();
        if (folder) await renameFolderPasswords(tx, actorId, folder);
        // A folder's access goes with it too (PRD 94).
        if (folder) await renameFolderAccess(tx, actorId, folder, now());
        await dropEmptyFolderPasswords(
          tx,
          before.map((row) => row.slug),
        );
        await dropEmptyFolderAccess(
          tx,
          before.map((row) => row.slug),
        );
        return moved;
      }),
    );
    // Read again: a renamed folder's password went with it, and an
    // emptied one's is gone.
    folderAccess.forget();
    const [folders, access] = await Promise.all([
      folderPasswords({ fresh: true }),
      folderAccess.read({ fresh: true }),
    ]);
    return {
      pages: rows.map((row) => summary(row, folders, access)),
      folderPasswords: [...folders.keys()],
    };
  }

  return {
    publish,
    unpublish,
    bulk,
    move,
  };
}
