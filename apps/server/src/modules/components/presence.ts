/*
 * Who has a component's main open in the editor (PRD 78), as a page's
 * presence works (PRD 83): each tab beats every 20 seconds, a tab gone for
 * a minute is gone, a goodbye is kept so a late beat can't bring it back,
 * and others see a soft lock with the editor's name.
 */
import type { PagePresence, PresencePerson } from "@repo/contracts";
import { and, type Database, eq, gt, isNull, ne, schema, sql } from "@repo/db";
import { HTTPException } from "hono/http-exception";
import {
  addTab,
  presenceGone as gone,
  orderPeople,
  presenceWindows,
} from "../pages/presence.js";

const { siteComponents, siteComponentPresence: presence, user } = schema;

export function createComponentPresence(
  db: Database,
  { now = () => new Date() }: { now?: () => Date } = {},
) {
  // A deleted component (its row kept) is gone to a tab still beating.
  const live = (componentId: string) =>
    and(eq(siteComponents.id, componentId), isNull(siteComponents.deletedAt));
  async function componentOf(componentId: string) {
    const [found] = await db
      .select({ updatedAt: siteComponents.updatedAt })
      .from(siteComponents)
      .where(live(componentId));
    if (!found)
      throw new HTTPException(404, { message: "That component doesn't exist" });
    return found;
  }

  /** Who else has it open, one row a person: editing if any tab is. */
  async function answer(
    component: { updatedAt: Date },
    componentId: string,
    viewerId: string,
    at: Date,
  ): Promise<PagePresence> {
    const { fresh, editing } = presenceWindows(at);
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
    for (const row of rows) addTab(people, row, editing);
    return {
      people: orderPeople(people.values()),
      updatedAt: component.updatedAt.toISOString(),
    };
  }

  const key = [presence.componentId, presence.userId, presence.tab];
  return {
    get: async (componentId: string, viewerId: string) =>
      answer(await componentOf(componentId), componentId, viewerId, now()),

    async beat(
      userId: string,
      componentId: string,
      tab: string,
      editing: boolean,
    ): Promise<PagePresence> {
      const component = await componentOf(componentId);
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
      const { old } = presenceWindows(at);
      await db
        .delete(presence)
        .where(
          sql`greatest(${presence.seenAt}, ${presence.editingAt}) < ${old.toISOString()}`,
        );
      return answer(component, componentId, userId, at);
    },
    async leave(userId: string, componentId: string, tab: string) {
      const [found] = await db
        .select({ id: siteComponents.id })
        .from(siteComponents)
        .where(live(componentId));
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
