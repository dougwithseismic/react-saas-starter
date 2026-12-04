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
  type Nesting,
  nestingIssue,
  nestingOf,
  withNested,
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

let nestedFrom: readonly KnownComponent[] | undefined;
let nesting: Nesting = new Map();

/**
 * What each known component holds (part B2), built once per list: its
 * draft's instances, and what its published copy holds (from the `inside`
 * lists), as the server counts both.
 */
export function knownNesting(): Nesting {
  byId();
  if (from !== nestedFrom) {
    nestedFrom = from;
    const next = nestingOf(
      (from ?? []).map((component) => [component.id, [component.tree]]),
    );
    for (const component of from ?? [])
      for (const holder of component.inside)
        if (holder.live) next.get(holder.id)?.add(component.id);
    nesting = next;
  }
  return nesting;
}

/** `ids` and every known component inside them, through any chain. */
export const withKnownNested = (ids: Iterable<string>) =>
  withNested(ids, (id) => knownNesting().get(id));

const newComponent = "~new";
const nameOf = (id: string) =>
  id === newComponent
    ? "The new component"
    : (knownComponent(id)?.name ?? "That component");

/**
 * Why component `within` can't hold `adding` too (it holds itself, or one
 * holds it, or the chain gets too deep), or null. `holds` is what it holds
 * now, the canvas's instances (its saved draft's when not given).
 */
export function holdIssue(
  within: string,
  adding: Iterable<string>,
  holds: Iterable<string> = knownNesting().get(within) ?? [],
): string | null {
  return nestingIssue(
    within,
    new Set([...holds, ...adding]),
    knownNesting(),
    nameOf,
  );
}

/**
 * Why layers holding instances of `holds` can't become a new component
 * (inside `within`, on a component's canvas): the chain would go too deep.
 */
export function newComponentIssue(
  holds: Iterable<string>,
  within?: string,
): string | null {
  const next = new Map(knownNesting());
  if (within)
    next.set(within, new Set([...(next.get(within) ?? []), newComponent]));
  return nestingIssue(newComponent, new Set(holds), next, nameOf);
}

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
