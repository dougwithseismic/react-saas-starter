/*
 * Who has a component's main open in the editor (PRD 78), as a page's
 * presence works (PRD 83): each tab beats every 20 seconds, a tab gone for
 * a minute is gone, a goodbye is kept so a late beat can't bring it back,
 * and others see a soft lock with the editor's name.
 */
import {
  type PagePresence,
  type PresencePerson,
  presenceLimits,
} from "@repo/contracts";
import { and, type Database, eq, gt, ne, schema, sql } from "@repo/db";
import { HTTPException } from "hono/http-exception";

const { siteComponents, siteComponentPresence: presence, user } = schema;
const second = 1000;
const gone = new Date(0);

export function createComponentPresence(
  db: Database,
  { now = () => new Date() }: { now?: () => Date } = {},
) {
  async function componentOf(componentId: string) {
    const [found] = await db
      .select({ updatedAt: siteComponents.updatedAt })
      .from(siteComponents)
      .where(eq(siteComponents.id, componentId));
    if (!found)
      throw new HTTPException(404, { message: "That component doesn't exist" });
    return found;
  }

  /** Who else has it open, one row a person: editing if any tab is. */
  async function answer(
    componentId: string,
    viewerId: string,
    at: Date,
  ): Promise<PagePresence> {
    const found = await componentOf(componentId);
    const fresh = new Date(at.getTime() - presenceLimits.staleSeconds * second);
    const editing = at.getTime() - presenceLimits.editingSeconds * second;
    const rows = await db
      .select({
        userId: presence.userId,
        seenAt: presence.seenAt,
        editingAt: presence.editingAt,
        name: user.name,
        image: user.image,
      })
      .from(presence)
      .innerJoin(user, eq(user.id, presence.userId))
      .where(
        and(
          eq(presence.componentId, componentId),
          gt(presence.seenAt, fresh),
          ne(presence.userId, viewerId),
        ),
      );
    const people = new Map<string, PresencePerson>();
    for (const row of rows) {
      const known = people.get(row.userId);
      const seenAt = row.seenAt.toISOString();
      const status =
        known?.status === "editing" ||
        (row.editingAt && row.editingAt.getTime() > editing)
          ? "editing"
          : "viewing";
      people.set(row.userId, {
        id: row.userId,
        name: row.name,
        image: row.image ?? null,
        status,
        seenAt: known && known.seenAt > seenAt ? known.seenAt : seenAt,
      });
    }
    return {
      people: [...people.values()].sort(
        (a, b) =>
          Number(b.status === "editing") - Number(a.status === "editing") ||
          a.name.localeCompare(b.name),
      ),
      updatedAt: found.updatedAt.toISOString(),
    };
  }

  const key = [presence.componentId, presence.userId, presence.tab];
  return {
    get: (componentId: string, viewerId: string) =>
      answer(componentId, viewerId, now()),

    async beat(
      userId: string,
      componentId: string,
      tab: string,
      editing: boolean,
    ): Promise<PagePresence> {
      await componentOf(componentId);
      const at = now();
      await db
        .insert(presence)
        .values({
          componentId,
          userId,
          tab,
          seenAt: at,
          editingAt: editing ? at : null,
        })
        .onConflictDoUpdate({
          target: key,
          set: editing ? { seenAt: at, editingAt: at } : { seenAt: at },
          setWhere: gt(presence.seenAt, gone),
        });
      const old = new Date(
        at.getTime() - 10 * presenceLimits.staleSeconds * second,
      );
      await db
        .delete(presence)
        .where(
          sql`greatest(${presence.seenAt}, ${presence.editingAt}) < ${old.toISOString()}`,
        );
      return answer(componentId, userId, at);
    },

    async leave(userId: string, componentId: string, tab: string) {
      const [found] = await db
        .select({ id: siteComponents.id })
        .from(siteComponents)
        .where(eq(siteComponents.id, componentId));
      if (!found) return;
      await db
        .insert(presence)
        .values({ componentId, userId, tab, seenAt: gone, editingAt: now() })
        .onConflictDoUpdate({
          target: key,
          set: { seenAt: gone, editingAt: now() },
        });
    },
  };
}
export type ComponentPresence = ReturnType<typeof createComponentPresence>;
