/*
 * The site's components as the page editor last loaded them (PRD 78), for
 * what reads a layer outside React: Layers' names for instances, the
 * instances on the canvas, and copying and pasting one. The editor loads
 * the list before its canvas and keeps this up to date as the list changes.
 */
import {
  type ComponentData,
  type ComponentList,
  mainLayerOf,
} from "@repo/contracts";
import type { DrawnComponent } from "../../site/component-instance";

export type KnownComponent = ComponentList["components"][number];

let known: ReadonlyMap<string, KnownComponent> = new Map();
let drawn: ReadonlyMap<string, DrawnComponent> = new Map();
let drafts: ReadonlyMap<string, ComponentData> = new Map();
let from: readonly KnownComponent[] | null = null;

export function knowComponents(list: readonly KnownComponent[]) {
  if (list === from) return;
  from = list;
  known = new Map(list.map((component) => [component.id, component]));
  drafts = new Map(
    list.map(({ id, tree, props, variants }) => [
      id,
      { tree, props, variants },
    ]),
  );
  drawn = new Map(
    list.map((component) => [
      component.id,
      {
        name: component.name,
        data: drafts.get(component.id) as ComponentData,
      },
    ]),
  );
}

export const knownComponent = (id: unknown) =>
  typeof id === "string" ? known.get(id) : undefined;

/** A component as the canvas draws it, the same object until it changes. */
export const drawnComponent = (id: string) => drawn.get(id);

/** Every known component's draft, by id. */
export const knownDrafts = (): ReadonlyMap<string, ComponentData> => drafts;

/** The block a component's main is ("Section", "Stack"), or null. */
export function mainBlockOf(data: Pick<ComponentData, "tree">): string | null {
  const main = mainLayerOf(data.tree);
  return main ? (data.tree[main]?.type.resolvedName ?? null) : null;
}
