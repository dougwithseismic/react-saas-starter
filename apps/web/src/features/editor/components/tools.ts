/*
 * The page editor's component tools (PRD 78), as a context the menus, the
 * Insert panel and the instance panel read. Kept apart from
 * page-components.tsx, which inserts blocks: the instance panel loads with
 * the blocks' panels, before the blocks themselves.
 */
import { useEditor } from "@craftjs/core";
import { createContext, useContext } from "react";
import type { KnownComponent } from "./known";

/** What the selection allows, for the menus and the instance panel. */
export type ComponentAbilities = {
  /** The selection can become a component. */
  create: boolean;
  /** Every selected layer is an instance. */
  detach: boolean;
  /** The one instance selected, for Edit component. */
  instance: { id: string; component: string; variant: string | null } | null;
};

export type ComponentTools = {
  /** Asks for a name, then makes the selection a component. */
  create: () => void;
  /** Turns the selected instances (or `id`) into plain layers. */
  detach: (id?: string) => void;
  /** Saves the page, then opens the component's main. */
  edit: (
    componentId: string,
    variant: string | null,
    instanceId?: string,
  ) => void;
  /** Adds an instance where a click in the Insert panel adds a block. */
  place: (componentId: string) => void;
  /**
   * Puts another component in an instance's place, keeping what fits
   * (part B), as one undo step.
   */
  swap: (instanceId: string, componentId: string) => void;
  /**
   * The components an instance of this one can swap for, by name: the
   * others that sit where it does (a section's for a section's).
   */
  swapsFor: (componentId: string) => KnownComponent[];
  /**
   * Why an instance of the component can't go on this canvas (on a
   * component's own: it holds that component, or nests too deep), or null.
   */
  placeIssue: (componentId: string) => string | null;
  /**
   * Why no component can go on this canvas (a component's variant changes
   * settings only), or null.
   */
  refusedHere: () => string | null;
  /** The component whose own canvas this is, or null on a page's. */
  within: () => string | null;
  /** The page the editor is on, marked in a component's usage. */
  pageId: string;
  /** Selects a layer on this page, or saves and opens another page at one. */
  show: (pageId: string, nodeId: string | undefined) => void;
  can: () => ComponentAbilities;
  /** The editor they work on. */
  owner: unknown;
};

export const ComponentToolsContext = createContext<ComponentTools | null>(null);

/** The page editor's component tools, or null (a form's editor has none). */
export function useComponentTools() {
  const tools = useContext(ComponentToolsContext);
  const { query } = useEditor();
  return tools && tools.owner === query ? tools : null;
}
