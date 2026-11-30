/*
 * Who has a page open in the editor (PRD 83, part A). Each editor tab
 * beats every 20 seconds while it's visible; a tab that hasn't beaten for a
 * minute is gone, and one that said it was editing in the last minute shows
 * as editing. A tab says goodbye when it closes, and its row stays behind
 * marked gone, so a beat still on its way can't bring the tab back (the
 * marker goes with the old rows). No websockets: the beat's answer is the
 * presence.
 */
import {
  type PagePresence,
  type PagesPresence,
  type PresencePerson,
  presenceLimits,
} from "@repo/contracts";
import { and, type Database, eq, gt, ne, schema, sql } from "@repo/db";
import { HTTPException } from "hono/http-exception";

const { pages, pagePresence, user } = schema;
const second = 1000;
// A tab that said goodbye is seen at the epoch, so it's never fresh again;
// its editingAt keeps when it left, until the old rows go.
const gone = new Date(0);

export type PagePresenceDeps = { now?: () => Date };

export function createPagePresence(db: Database, deps: PagePresenceDeps = {}) {
  const now = deps.now ?? (() => new Date());

  async function pageOf(pageId: string) {
    const [page] = await db
      .select({ id: pages.id, updatedAt: pages.updatedAt })
      .from(pages)
      .where(eq(pages.id, pageId));
    if (!page) throw new HTTPException(404, { message: "No such page" });
    return page;
  }

  /** Fresh rows, one person per page: editing if any of their tabs is. */
  async function people(at: Date, pageId?: string, exceptUserId?: string) {
    const fresh = new Date(at.getTime() - presenceLimits.staleSeconds * second);
    const editing = at.getTime() - presenceLimits.editingSeconds * second;
    const rows = await db
      .select({
        pageId: pagePresence.pageId,
        userId: pagePresence.userId,
        seenAt: pagePresence.seenAt,
        editingAt: pagePresence.editingAt,
        name: user.name,
        image: user.image,
      })
      .from(pagePresence)
      .innerJoin(user, eq(user.id, pagePresence.userId))
      .where(
        and(
          gt(pagePresence.seenAt, fresh),
          pageId ? eq(pagePresence.pageId, pageId) : undefined,
          exceptUserId ? ne(pagePresence.userId, exceptUserId) : undefined,
        ),
      );
    const byPage = new Map<string, Map<string, PresencePerson>>();
    for (const row of rows) {
      const list = byPage.get(row.pageId) ?? new Map<string, PresencePerson>();
      const status =
        row.editingAt && row.editingAt.getTime() > editing
          ? "editing"
          : "viewing";
      const known = list.get(row.userId);
      const seenAt = row.seenAt.toISOString();
      list.set(row.userId, {
        id: row.userId,
        name: row.name,
        image: row.image ?? null,
        status: known?.status === "editing" ? "editing" : status,
        seenAt: known && known.seenAt > seenAt ? known.seenAt : seenAt,
      });
      byPage.set(row.pageId, list);
    }
    // Editing first, then by name, so the top bar reads the same each beat.
    const order = (list: Iterable<PresencePerson>) =>
      [...list].sort(
        (a, b) =>
          Number(b.status === "editing") - Number(a.status === "editing") ||
          a.name.localeCompare(b.name),
      );
    return new Map(
      [...byPage].map(([id, list]) => [id, order(list.values())] as const),
    );
  }

  return {
    /** Who else has the page open, for viewers who don't beat. */
    async get(pageId: string, viewerId: string): Promise<PagePresence> {
      const page = await pageOf(pageId);
      const found = await people(now(), pageId, viewerId);
      return {
        people: found.get(pageId) ?? [],
        updatedAt: page.updatedAt.toISOString(),
      };
    },

    /** Records a tab's beat and answers with who else is there. */
    async beat(
      userId: string,
      pageId: string,
      tab: string,
      editing: boolean,
    ): Promise<PagePresence> {
      const page = await pageOf(pageId);
      const at = now();
      await db
        .insert(pagePresence)
        .values({
          pageId,
          userId,
          tab,
          seenAt: at,
          editingAt: editing ? at : null,
        })
        .onConflictDoUpdate({
          target: [pagePresence.pageId, pagePresence.userId, pagePresence.tab],
          set: editing ? { seenAt: at, editingAt: at } : { seenAt: at },
          // A beat after the tab's goodbye changes nothing.
          setWhere: gt(pagePresence.seenAt, gone),
        });
      // Old rows (goodbyes by when they were said) go on the way, so the
      // table stays the size of who's here.
      const old = new Date(
        at.getTime() - 10 * presenceLimits.staleSeconds * second,
      );
      await db
        .delete(pagePresence)
        .where(
          sql`greatest(${pagePresence.seenAt}, ${pagePresence.editingAt}) < ${old.toISOString()}`,
        );
      const found = await people(at, pageId, userId);
      return {
        people: found.get(pageId) ?? [],
        updatedAt: page.updatedAt.toISOString(),
      };
    },

    /**
     * A tab closed or left the page: gone at once, and marked so a beat
     * sent before the goodbye but landing after it is ignored.
     */
    async leave(userId: string, pageId: string, tab: string) {
      // A deleted page took its presence with it.
      const [page] = await db
        .select({ id: pages.id })
        .from(pages)
        .where(eq(pages.id, pageId));
      if (!page) return;
      await db
        .insert(pagePresence)
        .values({ pageId, userId, tab, seenAt: gone, editingAt: now() })
        .onConflictDoUpdate({
          target: [pagePresence.pageId, pagePresence.userId, pagePresence.tab],
          set: { seenAt: gone, editingAt: now() },
        });
    },

    /** Every page someone has open, for the rows of Admin → Pages. */
    async all(viewerId: string): Promise<PagesPresence> {
      const found = await people(now(), undefined, viewerId);
      return {
        pages: [...found].map(([pageId, list]) => ({ pageId, people: list })),
      };
    },
  };
}
export type PagePresenceStore = ReturnType<typeof createPagePresence>;
