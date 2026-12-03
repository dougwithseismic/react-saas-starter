/*
 * Instances of deleted components (PRD 78). Deleting a component detaches
 * every instance then, and keeps its row, `deleted_at` set. Anything that
 * meets one of its instances later (an old page version restored, a
 * template, a split test's variant, a scheduled publish, an editor tab
 * opened before the delete) has it turned into plain layers here, from the
 * component's last published copy (its draft, if it never was published),
 * so it never renders blank and can't be put back. Once nothing holds one,
 * its row is purged (the service's `purge`). A save that brings back an
 * instance of one purged since is refused (an editor tab open since before
 * the purge): its layers are gone, and dropping the instance would drop
 * them from the page too. One naming a component that never existed (an
 * agent's mistyped id) is refused the same way; both name the id.
 */
import { type ComponentData, componentDataSchema } from "@repo/contracts";
import {
  asc,
  type Database,
  inArray,
  schema,
  type Transaction,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import { componentIdsInTrees, expandTrees } from "./live.js";

const { siteComponents: components, siteComponentPresence: presence } = schema;

/** A stored copy, read leniently: null for a row that no longer parses. */
export function dataOf(value: unknown): ComponentData | null {
  const parsed = componentDataSchema.safeParse(value);
  return parsed.success ? (parsed.data as ComponentData) : null;
}

/** The presence tab a save that met a deleted component's instance notes. */
export const savedTab = "save";

/**
 * What a save naming components that have no row is told, naming them: each
 * was deleted for good (purged since an editor tab opened), or never existed
 * (an agent's mistyped id).
 */
export const componentGoneMessage = (ids: readonly string[]) =>
  ids.length === 1
    ? `There's no component ${ids[0]}: it was deleted for good, or never existed. Reload to get what's saved and make your change again, or take out its instance.`
    : `There are no components ${ids.join(", ")}: they were deleted for good, or never existed. Reload to get what's saved and make your change again, or take out their instances.`;

export type SettleOptions = {
  /**
   * Components this transaction goes on to write (a page's publish, or a
   * scheduled one's, publishing them with it): locked FOR UPDATE here, in
   * id order with the rest, so it never holds one FOR SHARE and then asks
   * for more (two of those would wait on each other).
   */
  update?: Iterable<string>;
  /**
   * The user saving content sent from outside (an editor tab, an agent):
   * an instance of a component with no row (gone for good, or never
   * there) is refused with CONFLICT, naming it, rather than dropped, and
   * one of a deleted component counts as their presence on it, which
   * holds off its purge for a week.
   */
  savedBy?: string;
};

/**
 * Locks the components in id order, FOR UPDATE the ones in `update` and
 * FOR SHARE the rest: one statement for each run of the same mode, each
 * ordered by id. Every transaction that locks components does it in id
 * order and never strengthens a lock it holds, so none waits in a circle.
 */
async function lockInOrder(
  executor: Database | Transaction,
  ids: Iterable<string>,
  update: ReadonlySet<string>,
) {
  const sorted = [...new Set(ids)].sort();
  const rows: {
    id: string;
    draft: unknown;
    published: unknown;
    deletedAt: Date | null;
  }[] = [];
  for (let start = 0; start < sorted.length; ) {
    const exclusive = update.has(sorted[start] as string);
    let end = start + 1;
    while (
      end < sorted.length &&
      update.has(sorted[end] as string) === exclusive
    )
      end += 1;
    const query = executor
      .select({
        id: components.id,
        draft: components.draft,
        published: components.published,
        deletedAt: components.deletedAt,
      })
      .from(components)
      .where(inArray(components.id, sorted.slice(start, end)))
      .orderBy(asc(components.id));
    rows.push(...(await query.for(exclusive ? "update" : "share")));
    start = end;
  }
  return rows;
}

/**
 * `value` (a page tree, or anything holding page trees) with the instances
 * of deleted components in it turned into plain layers. Returns `value`
 * itself when there are none.
 *
 * The components are locked (by id, all of them, deleted or not), so in a
 * transaction a delete can't commit under the save: a delete that holds
 * one already makes the save wait and then read it deleted, and one that
 * comes after waits for the save, then finds its instances (see the
 * components service's `remove`).
 */
export async function settleDeleted<T>(
  executor: Database | Transaction,
  value: T,
  { update = [], savedBy }: SettleOptions = {},
): Promise<T> {
  const ids = componentIdsInTrees(value);
  const writing = new Set(update);
  if (ids.size === 0 && writing.size === 0) return value;
  const found = await lockInOrder(executor, [...ids, ...writing], writing);
  const rows = found.filter((row) => ids.has(row.id) && row.deletedAt !== null);
  // A component purged since (or never on this site) has nothing to show.
  const purged = [...ids].filter((id) => !found.some((row) => row.id === id));
  if (savedBy && purged.length > 0)
    throw new HTTPException(409, {
      message: componentGoneMessage(purged),
      cause: { code: "CONFLICT" },
    });
  if (rows.length === 0 && purged.length === 0) return value;
  if (savedBy && rows.length > 0) {
    // Someone still holds an instance: the purge leaves it for a week more.
    const at = new Date();
    await executor
      .insert(presence)
      .values(
        rows.map((row) => ({
          componentId: row.id,
          userId: savedBy,
          tab: savedTab,
          seenAt: at,
        })),
      )
      .onConflictDoUpdate({
        target: [presence.componentId, presence.userId, presence.tab],
        set: { seenAt: at },
      });
  }
  const published = new Map<string, ComponentData>();
  const drafts = new Map<string, ComponentData>();
  for (const row of rows) {
    const live = dataOf(row.published);
    const draft = live ? null : dataOf(row.draft);
    if (live) published.set(row.id, live);
    else if (draft) drafts.set(row.id, draft);
  }
  // Every deleted component's instances go, even one with nothing left to
  // show; a never-published one's show its draft, as its editor did.
  const settled = expandTrees(value, published, {
    drafts: false,
    only: new Set([
      ...rows.map((row) => row.id).filter((id) => !drafts.has(id)),
      ...purged,
    ]),
  });
  return drafts.size === 0
    ? settled
    : expandTrees(settled, drafts, {
        drafts: true,
        only: new Set(drafts.keys()),
      });
}
