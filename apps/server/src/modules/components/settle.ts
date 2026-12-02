/*
 * Instances of deleted components (PRD 78). Deleting a component detaches
 * every instance then, and keeps its row, `deleted_at` set. Anything that
 * meets one of its instances later (an old page version restored, a
 * template, a split test's variant, a scheduled publish, an editor tab
 * opened before the delete) has it turned into plain layers here, from the
 * component's last published copy (its draft, if it never was published),
 * so it never renders blank and can't be put back. Once nothing holds one,
 * its row is purged (the service's `purge`); an instance met after that
 * has no layers left to become, and goes.
 */
import { type ComponentData, componentDataSchema } from "@repo/contracts";
import {
  asc,
  type Database,
  inArray,
  schema,
  type Transaction,
} from "@repo/db";
import { componentIdsInTrees, expandTrees } from "./live.js";

const { siteComponents: components } = schema;

/** A stored copy, read leniently: null for a row that no longer parses. */
export function dataOf(value: unknown): ComponentData | null {
  const parsed = componentDataSchema.safeParse(value);
  return parsed.success ? (parsed.data as ComponentData) : null;
}

/**
 * `value` (a page tree, or anything holding page trees) with the instances
 * of deleted components in it turned into plain layers. Returns `value`
 * itself when there are none.
 *
 * The components are read FOR SHARE (by id, all of them, deleted or not),
 * so in a transaction a delete can't commit under the save: a delete that
 * holds one already makes the save wait and then read it deleted, and one
 * that comes after waits for the save, then finds its instances (see the
 * components service's `remove`).
 */
export async function settleDeleted<T>(
  executor: Database | Transaction,
  value: T,
): Promise<T> {
  const ids = componentIdsInTrees(value);
  if (ids.size === 0) return value;
  const found = await executor
    .select({
      id: components.id,
      draft: components.draft,
      published: components.published,
      deletedAt: components.deletedAt,
    })
    .from(components)
    .where(inArray(components.id, [...ids]))
    .orderBy(asc(components.id))
    .for("share");
  const rows = found.filter((row) => row.deletedAt !== null);
  // A component purged since (or never on this site) has nothing to show.
  const purged = [...ids].filter((id) => !found.some((row) => row.id === id));
  if (rows.length === 0 && purged.length === 0) return value;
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
