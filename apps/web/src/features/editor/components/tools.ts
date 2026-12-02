/*
 * The page editor's component tools (PRD 78), as a context the menus, the
 * Insert panel and the instance panel read. Kept apart from
 * page-components.tsx, which inserts blocks: the instance panel loads with
 * the blocks' panels, before the blocks themselves.
 */
import { useEditor } from "@craftjs/core";
import { createContext, useContext } from "react";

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
