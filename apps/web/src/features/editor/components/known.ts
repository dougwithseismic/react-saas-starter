/*
 * The site's components as the editor has them (PRD 78), for what reads a
 * layer outside React: Layers' names for instances, the instances on the
 * canvas, and copying and pasting one. Read from the components list in the
 * query cache, which every write updates (`keepComponent`), so an instance
 * made a moment ago draws at once.
 */
import {
  type ComponentData,
  type ComponentElsewhere,
  type ComponentList,
  mainLayerOf,
} from "@repo/contracts";
import { queryClient } from "../../../lib/query-client";
import { plural } from "../../experiments/queries";
import { listOf } from "../../organisations/invite";
import { componentsKey } from "./queries";

export type KnownComponent = ComponentList["components"][number];

let from: readonly KnownComponent[] | undefined;
let known: ReadonlyMap<string, KnownComponent> = new Map();

/** The list as the cache has it, by id (built once per list). */
function byId() {
  const list =
    queryClient.getQueryData<ComponentList>(componentsKey)?.components;
  if (list !== from) {
    from = list;
    known = new Map((list ?? []).map((component) => [component.id, component]));
  }
  return known;
}

/**
 * A component by id, its draft. The same object until it changes (a write
 * swaps only the component it saved), so its instances draw again only then.
 */
export const knownComponent = (id: unknown) =>
  typeof id === "string" ? byId().get(id) : undefined;

/** Every known component's draft, by id. */
export const knownDrafts = (): ReadonlyMap<string, ComponentData> => byId();

/** The block a component's main is ("Section", "Stack"), or null. */
export function mainBlockOf(data: Pick<ComponentData, "tree">): string | null {
  const main = mainLayerOf(data.tree);
  return main ? (data.tree[main]?.type.resolvedName ?? null) : null;
}

/**
 * Where else than pages a component is used, as words ("1 started split
 * test and 2 page templates"), or "" when nowhere.
 */
export function elsewhereWords(elsewhere: ComponentElsewhere): string {
  const parts = (
    [
      [elsewhere.liveTests, "started split test"],
      [elsewhere.draftTests, "draft split test"],
      [elsewhere.audiences, "audience"],
      [elsewhere.templates, "page template"],
    ] as const
  )
    .filter(([count]) => count > 0)
    .map(([count, word]) => plural(count, word));
  return listOf(parts);
}
