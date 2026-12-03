/*
 * Links the site refuses (PRD 97 part B) in what instances show. A page's
 * own layers are checked by `refuseUnsafeLinks`; an instance's words are
 * its values and overrides, read as its component's layers read them, so
 * they're checked here, with the components the page holds.
 */
import { type ComponentData, unsafeInstanceLink } from "@repo/contracts";
import { type Database, inArray, schema, type Transaction } from "@repo/db";
import { HTTPException } from "hono/http-exception";
import { componentIdsInTrees, mapTrees } from "./live.js";
import { dataOf } from "./settle.js";

const { siteComponents: components } = schema;

/**
 * Throws a 400 when an instance in `value` (a page tree, or anything
 * holding page trees) would show a link the site refuses through its own
 * values and overrides. Each is read with its component's draft, or a
 * deleted one's last published copy, as `settleDeleted` will make it.
 * `only` limits it to those instances.
 */
export async function refuseUnsafeInstanceLinks(
  executor: Database | Transaction,
  value: unknown,
  only?: ReadonlySet<string>,
): Promise<void> {
  const ids = componentIdsInTrees(value);
  if (ids.size === 0) return;
  const rows = await executor
    .select({
      id: components.id,
      draft: components.draft,
      published: components.published,
      deletedAt: components.deletedAt,
    })
    .from(components)
    .where(inArray(components.id, [...ids]));
  const shown = new Map<string, ComponentData>();
  for (const row of rows) {
    const data = (row.deletedAt && dataOf(row.published)) || dataOf(row.draft);
    if (data) shown.set(row.id, data);
  }
  let issue: string | null = null;
  mapTrees(value, (tree) => {
    issue ??= unsafeInstanceLink(tree, shown, only);
    return tree;
  });
  if (issue) throw new HTTPException(400, { message: issue });
}
