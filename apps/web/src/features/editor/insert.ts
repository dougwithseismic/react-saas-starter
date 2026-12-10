/*
 * Adding a block by name, for the Insert tab and the quick actions: into
 * the selected container, or next to the selected block; sections after the
 * section holding the selection. Nothing goes inside a locked layer.
 */
import { ROOT_NODE, useEditor } from "@craftjs/core";
import { appBlockName, appBlockOf, isPieceBlock } from "@repo/contracts";
import { toast } from "@repo/ui";
import { type ReactElement, useCallback } from "react";
import { insertables, sectionInsertables } from "./blocks";
import { layerLabel } from "./icons";
import { lockedPlace, revealLayer } from "./layer-actions";
import { lockedAt } from "./layer-ops";
import { resolver } from "./panels";

// Sections go on the page itself: by layer type (Layers, paste, group,
// components) and by Insert name, which for a block from code is its own
// (app_quote) rather than its layer's (AppBlock). An event's pieces (PRD
// 155, part B) and a product's (PRD 156, part A1) aren't sections: they go
// where the selection is, as a Text does.
export const pageLevel: ReadonlySet<string> = new Set([
  "Section",
  appBlockName,
  ...sectionInsertables.filter((name) => !isPieceBlock(name)),
]);

export function blockLabel(name: string) {
  const fromCode = appBlockOf(name);
  if (fromCode) return fromCode.title;
  const block = (
    resolver as Record<string, { craft?: { displayName?: string } }>
  )[name];
  return block?.craft?.displayName ?? name;
}

/**
 * Adds a block by name and selects it. `element` adds that instead (a
 * component's instance, PRD 78), placed as the block `name` would be.
 */
export function useInsertBlock() {
  const { actions, query } = useEditor();
  return useCallback(
    (name: string, element?: ReactElement) => {
      const made = element ?? insertables[name]?.();
      if (!made) return;
      const tree = query.parseReactElement(made).toNodeTree();
      const [selected] = query.getEvent("selected").all();
      let parent = ROOT_NODE;
      let index: number | undefined;
      if (selected && pageLevel.has(name)) {
        // A section goes after the section holding the selection.
        let top = selected;
        while (top !== ROOT_NODE) {
          const parentId = query.node(top).get().data.parent;
          if (!parentId || parentId === ROOT_NODE) break;
          top = parentId;
        }
        if (top !== ROOT_NODE)
          index = query.node(ROOT_NODE).get().data.nodes.indexOf(top) + 1;
      } else if (selected) {
        const node = query.node(selected).get();
        const root = tree.nodes[tree.rootNodeId];
        // A container that takes only some blocks (tabs take tabs), or a
        // locked one, gets the new block next to it instead.
        const all = query.getNodes();
        if (
          node.data.isCanvas &&
          !lockedAt((id) => all[id]?.data, selected) &&
          (!root || query.node(selected).isDroppable(root))
        )
          parent = selected;
        else if (node.data.parent) {
          parent = node.data.parent;
          index = query.node(parent).get().data.nodes.indexOf(selected) + 1;
        }
      }
      if (!pageLevel.has(name) && parent === ROOT_NODE) {
        // Loose blocks go in the last section rather than on the page itself.
        const sections = query.node(ROOT_NODE).get().data.nodes;
        const last = sections.at(-1);
        if (last && query.node(last).get().data.isCanvas) {
          parent = last;
          index = undefined;
        }
      }
      const nodes = query.getNodes();
      const locked = lockedAt((id) => nodes[id]?.data, parent);
      if (locked) {
        const data = nodes[locked]?.data;
        toast.error(
          lockedPlace(data ? layerLabel(data, nodes).name : "This layer"),
          { id: "layers" },
        );
        return;
      }
      actions.addNodeTree(tree, parent, index);
      actions.selectNode(tree.rootNodeId);
      revealLayer(() => query.node(tree.rootNodeId).get()?.dom);
    },
    [actions, query],
  );
}
