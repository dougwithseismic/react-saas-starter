/*
 * What the page editor does to its layers (PRD 77, part A): copy, cut,
 * paste, duplicate, delete, group and ungroup, move, lock, rename and moving
 * the selection around. Each change is one undo step, checks the blocks'
 * own rules first, and says why in a toast when it can't be done. The
 * keys, the quick actions, Layers and the menus all call these.
 */
import { type Node, type NodeTree, ROOT_NODE, useEditor } from "@craftjs/core";
import {
  layoutLimits,
  pageLimits,
  primitiveNames,
  type Styles,
} from "@repo/contracts";
import { toast } from "@repo/ui";
import {
  createContext,
  type MouseEvent,
  type RefObject,
  useContext,
  useEffect,
  useMemo,
  useRef,
} from "react";
import { inOverlay, isTyping, workspaceOpen } from "./autosave";
import {
  absoluteMedia,
  type Clip,
  freshIds,
  heldLayers,
  holdLayers,
  type Layers,
  layersForSite,
  parseLayers,
  pasteIssue,
  pickLayers,
  readClip,
  readClipAsync,
  remapLayers,
  type SavedLayer,
  textLayers,
  withPlain,
  writeLayers,
  writeLayersAsync,
} from "./clipboard";
import { knownComponent, knownDrafts } from "./components/known";
import { givenName, layerLabel } from "./icons";
import {
  childrenOf,
  depthOf,
  groupInto,
  heightOf,
  isLinked,
  lockedAt,
  moveAmongSiblings,
  pasteTargets,
  type Tree,
  tidySelection,
  treeOf,
  treeOrder,
  ungroupFrom,
} from "./layer-ops";
import { resolver } from "./panels";
import { shortcutText } from "./shortcuts";
import { specElement } from "./spec-element";

type CraftQuery = ReturnType<typeof useEditor>["store"]["query"];

/** Craft nodes for saved layers from `root` down, each keeping its id. */
export function nodeTree(
  query: CraftQuery,
  nodes: Record<string, unknown>,
  root: string,
): NodeTree {
  return {
    rootNodeId: root,
    nodes: Object.fromEntries(
      treeOrder(nodes as Tree, root).map((id) => [
        id,
        query
          .parseSerializedNode(
            nodes[id] as Parameters<typeof query.parseSerializedNode>[0],
          )
          .toNode((node) => {
            node.id = id;
          }),
      ]),
    ),
  };
}

/** Where an action came from: Layers may change a locked layer. */
export type From = { inLayers?: boolean };

/** What the selection allows now, for menus and the selection panel. */
export type Abilities = {
  count: number;
  copy: boolean;
  cut: boolean;
  duplicate: boolean;
  remove: boolean;
  group: boolean;
  ungroup: boolean;
  rename: boolean;
  lock: boolean;
  /** Every selected layer is locked: Lock reads Unlock. */
  locked: boolean;
  hide: boolean;
  /** Every selected layer is hidden: Hide reads Show. */
  hidden: boolean;
  /** One layer with styles of its own is selected. */
  copyStyle: boolean;
  /** A style was copied, and there are layers to give it to. */
  pasteStyle: boolean;
  /** One layer with a parent, or with layers inside it. */
  selectParent: boolean;
  selectChild: boolean;
  /** The selection shares a parent and has a sibling that way. */
  moveUp: boolean;
  moveDown: boolean;
};

// The style last copied (⌥⌘C), in this tab: how one layer looks, to give
// to others. Not the system clipboard, which holds layers.
let styleClip: string | null = null;
// The layers that have a whole look to copy or take: the layout primitives
// but a Spacer (only room). A site section's style holds a few keys of its
// own, and a component instance none: a pasted one would fail the save.
const styled = new Set<string>(
  primitiveNames.filter((name) => name !== "Spacer"),
);

export type LayerTools = {
  copy: () => Layers | null;
  cut: (from?: From) => Layers | null;
  paste: (layers: Layers) => boolean;
  /** Pastes what a clipboard held: layers, or text as a Text layer. */
  pasteClip: (clip: Clip) => boolean;
  /** Pastes what the clipboard holds (the menus' Paste). */
  pasteFromClipboard: () => Promise<void>;
  duplicate: () => void;
  remove: (from?: From) => void;
  group: (from?: From) => void;
  ungroup: (from?: From) => void;
  rename: () => void;
  toggleLock: () => void;
  /** Hides the selection, or shows it when all of it is hidden. */
  toggleHidden: (from?: From) => void;
  /** Copies how the selected layer looks; answers whether it did. */
  copyStyle: () => boolean;
  /** Gives the copied look to every selected layer, in one undo step. */
  pasteStyle: (from?: From) => void;
  /**
   * Says why layers can't be renamed or locked here (a component's
   * variant), answering true; false where they can.
   */
  refuseFixed: () => boolean;
  /** Why a layer stays where it is and as it is (an email's footer), or null. */
  kept: (id: string) => string | null;
  /** Moves the selection; answers the layer it moved to. */
  select: (to: "previous" | "next" | "child" | "parent") => string | undefined;
  move: (direction: -1 | 1, from?: From) => void;
  can: (from?: From) => Abilities;
  /** Layers sets this: starts renaming a layer in place. */
  renamer: RefObject<((id: string) => void) | null>;
  /** The editor they work on (a form's editor inside it has none). */
  owner: unknown;
};

export const LayerToolsContext = createContext<LayerTools | null>(null);

/**
 * The page editor's layer tools, or null: the forms editors have none, even
 * a form's editor opened over the page editor.
 */
export function useLayerTools() {
  const tools = useContext(LayerToolsContext);
  const { query } = useEditor();
  return tools && tools.owner === query ? tools : null;
}

const say = (message: string) => toast.error(message, { id: "layers" });

/** Whether a key or event came from inside the Layers tree. */
export function inLayers(target: EventTarget | null) {
  return (
    target instanceof Element && !!target.closest('nav[aria-label="Layers"]')
  );
}

/** A layer's row in Layers, if it's drawn. */
export function layerRow(id: string) {
  return document.querySelector<HTMLElement>(
    `nav[aria-label="Layers"] [data-layer="${CSS.escape(id)}"]`,
  );
}

// Keys on these move focus or press them, and Space presses them: the
// canvas's arrows, Enter and Space wait. Layers' rows take the arrows.
export const controls =
  "button, a[href], input, select, textarea, [role=tab], [role=slider], [role=radio], [role=checkbox], [role=switch], [role=option], [role=combobox], [role=spinbutton], [role=menuitem]";

/**
 * A right-click in a field or inline text keeps the browser's own menu
 * (spelling, paste), not the layer menu. For a menu trigger's capture phase.
 */
export function keepTextMenu(event: MouseEvent) {
  if (isTyping(event.target)) event.stopPropagation();
}

/** The scrolling element a layer sits in: the canvas, in the editor. */
export function scrollingParent(dom: HTMLElement): HTMLElement | null {
  let at = dom.parentElement;
  while (at && !/auto|scroll/.test(getComputedStyle(at).overflowY))
    at = at.parentElement;
  return at;
}

/** Why a drag leaves a locked layer where it is. */
export function lockedStays(name: string) {
  return `${name} is locked, so it stays where it is. Unlock it (${shortcutText("lock")}) to move it.`;
}

/** Why nothing goes inside a locked layer. */
export function lockedPlace(name: string) {
  return `${name} is locked, so nothing can go inside it. Unlock it (${shortcutText("lock")}) or choose another place.`;
}

/**
 * Scrolls the canvas (only the canvas) to a layer when it's out of view,
 * once it's drawn.
 */
export function revealLayer(find: () => HTMLElement | null | undefined) {
  // Two frames: a layer just added is drawn by then.
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      const dom = find();
      if (!dom) return;
      const canvas = scrollingParent(dom);
      if (!canvas) return;
      const box = dom.getBoundingClientRect();
      const view = canvas.getBoundingClientRect();
      if (box.bottom > view.top + 40 && box.top < view.bottom - 40) return;
      const reduce = window.matchMedia?.(
        "(prefers-reduced-motion: reduce)",
      ).matches;
      canvas.scrollTo({
        top: canvas.scrollTop + box.top - view.top - 80,
        behavior: reduce ? "auto" : "smooth",
      });
    }),
  );
}

// What a group copies from its parent, so its layers sit as they did.
const flowKeys = [
  "flexDirection",
  "flexWrap",
  "gap",
  "rowGap",
  "columnGap",
  "alignItems",
  "justifyContent",
] as const;

/** A group's style: its parent's direction, gap and alignment, no padding. */
export function groupStyle(parent: Styles | undefined): Styles {
  const out: Styles = {};
  for (const breakpoint of ["desktop", "tablet", "phone"] as const) {
    const map = parent?.[breakpoint];
    if (!map) continue;
    const picked = Object.fromEntries(
      flowKeys
        .filter((key) => map[key] !== undefined)
        .map((key) => [key, map[key]]),
    );
    if (Object.keys(picked).length > 0) out[breakpoint] = picked;
  }
  return out;
}

export function useLayerToolsFor({
  pageId,
  overlay,
  pageLevel,
  instances,
  canHold,
  fixed,
  noGroup,
  kept,
  onRename,
}: {
  pageId: string;
  /** The page is an overlay: its frame holds layers directly. */
  overlay: boolean;
  /** Blocks that go on the page itself (sections). */
  pageLevel: ReadonlySet<string>;
  /**
   * Component instances can go here (PRD 78). Where they can't, pasted
   * ones come as plain layers.
   */
  instances: boolean;
  /**
   * On a component's canvas, whether an instance of this one can go there
   * (part B2): one that holds the component comes as plain layers.
   */
  canHold?: (componentId: string) => boolean;
  /**
   * Why layers' names and locks can't change here (a component's variant
   * changes settings only): said instead of renaming or locking.
   */
  fixed?: string;
  /** Why layers can't be grouped here (an email's): said when it's tried. */
  noGroup?: string;
  /**
   * Why a layer stays where it is and as it is (an email's footer), or
   * null: said when it's deleted, cut or hidden.
   */
  kept?: (id: string) => string | null;
  /**
   * Starts a rename: shows Layers and calls `start` there, or (with Layers
   * out of sight, on a phone) asks for the name some other way.
   */
  onRename: (id: string, start: () => void) => void;
}): LayerTools {
  // The store's own actions and query: the same object every render, where
  // useEditor's actions are new each time and would rebuild the tools.
  const { store } = useEditor();
  const { actions, query } = store;
  const renamer = useRef<((id: string) => void) | null>(null);
  const latest = useRef({
    pageId,
    overlay,
    pageLevel,
    instances,
    canHold,
    fixed,
    noGroup,
    kept,
    onRename,
  });
  latest.current = {
    pageId,
    overlay,
    pageLevel,
    instances,
    canHold,
    fixed,
    noGroup,
    kept,
    onRename,
  };

  return useMemo(() => {
    const nodes = () => query.getNodes();
    const treeNow = (): Tree => treeOf(query);
    // The layers the last paste or duplicate made, and what they were made
    // from: pasting the same layers again treats them as originals, so a
    // second ⌘V lands beside the first copy, not inside it.
    let made: { from: string[]; roots: string[] } | null = null;
    const madeFrom = (from: readonly string[]) =>
      made &&
      made.from.length === from.length &&
      made.from.every((id, index) => id === from[index])
        ? made.roots
        : [];
    const name = (id: string) => {
      const all = nodes();
      const node = all[id];
      return node ? layerLabel(node.data, all).name : "This layer";
    };
    const selection = (tree = treeNow()) =>
      tidySelection(tree, query.getEvent("selected").all());
    // The locked layer covering a layer (it, or one it's inside), if any.
    const lockOn = (id: string) => {
      const all = nodes();
      return lockedAt((each) => all[each]?.data, id);
    };
    const lockedIn = (id: string) => lockOn(id) !== null;
    // The layers an action works on: a split test's arm stands for the
    // layers in it, and the page for its sections.
    const expanded = (tree: Tree, ids: string[]) =>
      ids.flatMap((id) =>
        id === ROOT_NODE || isLinked(tree, id) ? (tree[id]?.nodes ?? []) : [id],
      );
    const saved = () =>
      JSON.parse(query.serialize()) as Record<string, SavedLayer>;
    const experiments = () =>
      new Set(
        Object.values(nodes())
          .filter((node) => node.data.name === "SplitTest")
          .map((node) => node.data.props.experimentId)
          .filter((id): id is string => typeof id === "string" && id !== ""),
      );
    // A layer that stays (an email's footer): said, when it's all there is.
    const keptReason = (ids: string[]) =>
      ids.map((id) => latest.current.kept?.(id) ?? null).find(Boolean) ?? null;
    const refuseKept = (ids: string[], others: string[]) => {
      const reason = keptReason(ids);
      if (!reason || others.length > 0) return false;
      say(reason);
      return true;
    };
    const refuseLocked = (
      ids: string[],
      from: From | undefined,
      verb: string,
    ) => {
      if (from?.inLayers) return false;
      const locked = ids.find(lockedIn);
      if (!locked) return false;
      say(
        `${name(locked)} is locked, so it can't be ${verb} here. Unlock it (${shortcutText("lock")}) or ${verb === "deleted" ? "delete" : "change"} it in Layers.`,
      );
      return true;
    };
    // Fresh Craft nodes for saved layers, one tree per outermost layer.
    const treesFor = (fresh: ReturnType<typeof remapLayers>): NodeTree[] =>
      fresh.roots.map((root) => nodeTree(query, fresh.nodes, root));
    // On a component's canvas, layers cut and pasted back keep their ids
    // while those are free, so the props and variant settings that name
    // them still do (PRD 78).
    const remap = (layers: Pick<Layers, "roots" | "nodes">, keep = false) => {
      const taken = nodes();
      const free =
        keep && Object.keys(layers.nodes).every((each) => !taken[each]);
      return remapLayers(
        layers,
        free ? (id) => id : freshIds((each) => !!taken[each]),
      );
    };
    const droppable = (parent: string, incoming: Node[]) => {
      try {
        return query.node(parent).isDroppable(incoming);
      } catch {
        return false;
      }
    };

    const copy = () => {
      const tree = treeNow();
      const ids = expanded(tree, selection(tree));
      if (ids.length === 0) return null;
      const layers = withPlain(
        pickLayers(saved(), ids, latest.current.pageId),
        knownDrafts(),
      );
      holdLayers(layers);
      return layers;
    };

    const remove = (from?: From) => {
      const tree = treeNow();
      const picked = selection(tree);
      const ids = picked.filter(
        (id) =>
          id !== ROOT_NODE &&
          query.node(id).isDeletable() &&
          !latest.current.kept?.(id),
      );
      if (refuseKept(picked, ids)) return false;
      if (ids.length === 0) return false;
      if (refuseLocked(ids, from, "deleted")) return false;
      actions.delete(ids);
      return true;
    };

    const cut = (from?: From) => {
      const tree = treeNow();
      const picked = selection(tree);
      const ids = picked.filter(
        (id) =>
          id !== ROOT_NODE &&
          query.node(id).isDeletable() &&
          !latest.current.kept?.(id),
      );
      if (refuseKept(picked, ids)) return null;
      if (ids.length === 0) return null;
      if (refuseLocked(ids, from, "cut")) return null;
      const layers = withPlain(
        pickLayers(saved(), ids, latest.current.pageId),
        knownDrafts(),
      );
      holdLayers(layers);
      actions.delete(ids);
      return layers;
    };

    const paste = (clip: Layers) => {
      const { pageId, overlay, pageLevel, instances, canHold } = latest.current;
      // Instances stay instances where their component is on the site and
      // may go; anywhere else they come as the plain layers they looked like.
      const copied = layersForSite(
        clip,
        (id) =>
          instances &&
          !!knownComponent(id) &&
          (typeof id !== "string" || (canHold?.(id) ?? true)),
      );
      if (!copied) {
        say(
          instances
            ? "That clipboard holds a component this site doesn't have, or one that holds this one."
            : "That clipboard holds a component's instance, which can't go here. Detach it first, then copy its layers.",
        );
        return false;
      }
      const origin = typeof location === "undefined" ? "" : location.origin;
      const sameSite = !copied.source.origin || copied.source.origin === origin;
      // From another site its media paths become full addresses there, and
      // the result is checked again.
      const layers = sameSite ? copied : parseLayers(absoluteMedia(copied));
      if (!layers) {
        say("That clipboard holds layers this editor can't paste.");
        return false;
      }
      const samePage = sameSite && layers.source.pageId === pageId;
      const issue = pasteIssue(layers, {
        overlay,
        samePage,
        experiments: experiments(),
        count: Object.keys(nodes()).length,
        verb: "pasted",
      });
      if (issue) {
        say(issue);
        return false;
      }
      const levels = layers.roots.map((root) =>
        pageLevel.has(layers.nodes[root]?.type.resolvedName ?? ""),
      );
      if (levels.some(Boolean) && !levels.every(Boolean)) {
        say(
          "Sections and the layers inside sections can't be pasted together. Copy them one kind at a time.",
        );
        return false;
      }
      const fresh = remap(layers, !instances && samePage);
      let trees: NodeTree[];
      try {
        trees = treesFor(fresh);
      } catch {
        say("That clipboard holds layers this editor can't paste.");
        return false;
      }
      const tree = treeNow();
      const anchor = selection(tree).at(-1) ?? null;
      const candidates = pasteTargets(tree, {
        anchor,
        pageLevel: levels.every(Boolean),
        originals: new Set([
          ...(samePage ? layers.roots : []),
          ...madeFrom(layers.roots),
        ]),
        isCanvas: (id) => !!nodes()[id]?.data.isCanvas,
        looseOnPage: overlay,
      });
      // Nothing goes inside a locked layer: the next place in line instead.
      const targets = candidates.filter((each) => !lockedIn(each.parent));
      const shut = candidates.find((each) => lockedIn(each.parent));
      const incoming = trees.map((each) => each.nodes[each.rootNodeId] as Node);
      const height = Math.max(
        ...fresh.roots.map((root) => heightOf(fresh.nodes, root)),
      );
      const deepEnough = (parent: string) =>
        depthOf(tree, parent) + 1 + height <= layoutLimits.depth;
      const target = targets.find(
        (each) => deepEnough(each.parent) && droppable(each.parent, incoming),
      );
      if (!target) {
        const first = layers.nodes[layers.roots[0] ?? ""];
        const block =
          givenName({
            custom: first?.custom,
            displayName: first?.displayName ?? "",
          }) || "That layer";
        const locked = shut && lockOn(shut.parent);
        say(
          targets.some((each) => droppable(each.parent, incoming))
            ? `Layers can be nested up to ${layoutLimits.depth} deep, so this can't go here. Select a layer nearer the page to paste.`
            : locked
              ? lockedPlace(name(locked))
              : anchor
                ? `${block} can't go in ${name(anchor)} or next to it. Select another place to paste it.`
                : `${block} needs a place to go. Select where to paste it.`,
        );
        return false;
      }
      actions.setState((_state, add) => {
        trees.forEach((each, index) => {
          add.addNodeTree(
            each,
            target.parent,
            target.index === undefined ? undefined : target.index + index,
          );
        });
      });
      made = { from: [...layers.roots], roots: fresh.roots };
      actions.selectNode(fresh.roots);
      revealLayer(() => nodes()[fresh.roots[0] ?? ""]?.dom);
      return true;
    };

    const duplicate = () => {
      const tree = treeNow();
      // The page itself isn't duplicated; a variant's arm stands for its layers.
      const all = expanded(
        tree,
        selection(tree).filter((id) => id !== ROOT_NODE),
      ).filter((id) => tree[id]?.parent);
      // A layer that stays one of a kind (an email's footer) isn't copied.
      const ids = all.filter((id) => !latest.current.kept?.(id));
      if (refuseKept(all, ids)) return;
      if (ids.length === 0) return;
      // The copies go beside their originals: not inside a locked layer.
      const shut = ids
        .map((id) => lockOn(tree[id]?.parent ?? ""))
        .find((id) => id !== null);
      if (shut) {
        say(lockedPlace(name(shut)));
        return;
      }
      const layers = pickLayers(saved(), ids, latest.current.pageId);
      const issue = pasteIssue(layers, {
        overlay: latest.current.overlay,
        samePage: true,
        experiments: experiments(),
        count: Object.keys(nodes()).length,
        verb: "duplicated",
      });
      if (issue) {
        say(issue);
        return;
      }
      const fresh = remap(layers);
      let trees: NodeTree[];
      try {
        trees = treesFor(fresh);
      } catch {
        say("These layers can't be duplicated.");
        return;
      }
      // Each copy must be allowed where its original is: a row of columns
      // takes no extra column, a container only its own kind of item.
      const refused = ids.findIndex((original, index) => {
        const each = trees[index];
        const incoming = each?.nodes[each.rootNodeId];
        const parent = tree[original]?.parent;
        return !incoming || !parent || !droppable(parent, [incoming]);
      });
      if (refused !== -1) {
        const original = ids[refused] as string;
        say(
          `${name(original)} can't be duplicated where it is: ${name(tree[original]?.parent ?? ROOT_NODE)} can't take another.`,
        );
        return;
      }
      actions.setState((state, add) => {
        ids.forEach((original, index) => {
          const parent = state.nodes[original]?.data.parent;
          const each = trees[index];
          if (!parent || !each) return;
          const at = state.nodes[parent]?.data.nodes.indexOf(original) ?? -1;
          add.addNodeTree(each, parent, at + 1);
        });
      });
      made = { from: ids, roots: fresh.roots };
      actions.selectNode(fresh.roots);
    };

    const group = (from?: From) => {
      const tree = treeNow();
      const ids = selection(tree);
      if (ids.length === 0) return;
      if (latest.current.noGroup) {
        say(latest.current.noGroup);
        return;
      }
      if (ids.some((id) => id === ROOT_NODE || isLinked(tree, id))) {
        say("The page and a split test's variants can't be grouped.");
        return;
      }
      const parents = new Set(ids.map((id) => tree[id]?.parent));
      const parent = tree[ids[0] as string]?.parent;
      if (parents.size !== 1 || !parent) {
        say("Select layers that share one parent to group them.");
        return;
      }
      // A stack on the page itself would sit outside every section (an
      // overlay's frame holds layers directly, so there it may).
      if (parent === ROOT_NODE && !latest.current.overlay) {
        say(
          "Layers on the page itself can't be grouped: the stack would sit outside every section. Group layers inside a section instead.",
        );
        return;
      }
      const all = nodes();
      if (
        ids.some((id) => latest.current.pageLevel.has(all[id]?.data.name ?? ""))
      ) {
        say(
          "Sections sit on the page itself, so they can't be grouped. Group the layers inside a section instead.",
        );
        return;
      }
      if (refuseLocked(ids, from, "grouped")) return;
      const parentNode = all[parent] as Node;
      const stackTree = query
        .parseReactElement(
          specElement(
            {
              block: "Stack",
              name: "Group",
              props: {
                style: groupStyle(
                  parentNode.data.props.style as Styles | undefined,
                ),
              },
              children: [],
            },
            resolver,
          ),
        )
        .toNodeTree();
      const stack = stackTree.nodes[stackTree.rootNodeId] as Node;
      const children = ids.map((id) => all[id] as Node);
      const helpers = query.node;
      const fits =
        droppable(parent, [stack]) &&
        stack.rules.canMoveIn(children, stack, helpers) &&
        children.every((child) => child.rules.canDrop(stack, child, helpers)) &&
        parentNode.rules.canMoveOut(children, parentNode, helpers);
      if (!fits) {
        say(
          `${name(ids[0] as string)} has to stay directly in ${name(parent)}, so it can't be grouped.`,
        );
        return;
      }
      const deepest = Math.max(...ids.map((id) => heightOf(tree, id)));
      if (depthOf(tree, parent) + 2 + deepest > layoutLimits.depth) {
        say(
          `Layers can be nested up to ${layoutLimits.depth} deep, so these can't be grouped.`,
        );
        return;
      }
      const index = tree[parent]?.nodes.indexOf(ids[0] as string) ?? 0;
      actions.setState((state, add) => {
        add.addNodeTree(stackTree, parent, index);
        groupInto((id) => state.nodes[id]?.data, ids, stackTree.rootNodeId);
      });
      actions.selectNode(stackTree.rootNodeId);
    };

    const ungroup = (from?: From) => {
      const tree = treeNow();
      const all = nodes();
      const ids = selection(tree).filter(
        (id) => all[id]?.data.name === "Stack" && !isLinked(tree, id),
      );
      if (ids.length === 0) {
        say("Select a stack to ungroup it.");
        return;
      }
      if (refuseLocked(ids, from, "ungrouped")) return;
      const helpers = query.node;
      for (const id of ids) {
        const parent = all[tree[id]?.parent ?? ""];
        const children = (tree[id]?.nodes ?? []).map(
          (child) => all[child] as Node,
        );
        if (
          !parent?.rules.canMoveIn(children, parent, helpers) ||
          !children.every((child) =>
            child.rules.canDrop(parent, child, helpers),
          )
        ) {
          say(
            `${name(id)}'s layers can't go in ${parent ? name(parent.id) : "its parent"}, so it can't be ungrouped.`,
          );
          return;
        }
      }
      const moved: string[] = [];
      actions.setState((state) => {
        for (const id of ids) {
          moved.push(...ungroupFrom((each) => state.nodes[each]?.data, id));
          delete state.nodes[id];
          state.events.selected.delete(id);
          state.events.hovered.delete(id);
        }
      });
      actions.selectNode(moved.length > 0 ? moved : undefined);
    };

    const move = (direction: -1 | 1, from?: From) => {
      const tree = treeNow();
      const ids = selection(tree).filter(
        (id) => id !== ROOT_NODE && !isLinked(tree, id),
      );
      const parent = tree[ids[0] ?? ""]?.parent;
      if (!parent || ids.some((id) => tree[id]?.parent !== parent)) return;
      if (refuseLocked(ids, from, "moved")) return;
      const next = moveAmongSiblings(tree[parent]?.nodes ?? [], ids, direction);
      if (!next) return;
      actions.setState((state) => {
        const siblings = state.nodes[parent]?.data.nodes;
        siblings?.splice(0, siblings.length, ...next);
      });
      revealLayer(() => nodes()[ids[0] as string]?.dom);
    };

    const select = (to: "previous" | "next" | "child" | "parent") => {
      const tree = treeNow();
      const ids = selection(tree);
      const current = to === "previous" ? ids[0] : ids.at(-1);
      let next: string | undefined;
      if (!current || current === ROOT_NODE) {
        const top = childrenOf(tree, ROOT_NODE);
        if (to === "parent") {
          if (current) actions.selectNode();
          return;
        }
        next = to === "previous" ? top.at(-1) : top[0];
      } else if (to === "parent") {
        const parent = tree[current]?.parent;
        const up = parent && parent !== ROOT_NODE ? parent : undefined;
        actions.selectNode(up);
        return up;
      } else if (to === "child") {
        next = childrenOf(tree, current)[0];
      } else {
        const parent = tree[current]?.parent;
        const siblings = parent ? childrenOf(tree, parent) : [];
        const index = siblings.indexOf(current);
        next = siblings[index + (to === "previous" ? -1 : 1)];
      }
      if (!next) return;
      actions.selectNode(next);
      revealLayer(() => nodes()[next]?.dom);
      return next;
    };

    const refuseFixed = () => {
      const { fixed } = latest.current;
      if (fixed) say(fixed);
      return !!fixed;
    };

    const toggleLock = () => {
      const ids = selection().filter((id) => id !== ROOT_NODE);
      if (ids.length === 0 || refuseFixed()) return;
      const all = nodes();
      const lock = !ids.every((id) => all[id]?.data.custom?.locked);
      actions.setCustom(ids, (custom: Record<string, unknown>) => {
        if (lock) custom.locked = true;
        else delete custom.locked;
      });
    };

    const toggleHidden = (from?: From) => {
      const picked = selection().filter((id) => id !== ROOT_NODE);
      const ids = picked.filter((id) => !latest.current.kept?.(id));
      if (refuseKept(picked, ids)) return;
      if (ids.length === 0 || refuseLocked(ids, from, "hidden")) return;
      const all = nodes();
      const hide = !ids.every((id) => all[id]?.data.hidden);
      actions.setState((state) => {
        for (const id of ids) {
          const node = state.nodes[id];
          if (node) node.data.hidden = hide;
        }
      });
    };

    /** Whether a layer has a look of its own to copy, or can take one. */
    const takesStyle = (id: string) => {
      const all = nodes();
      return styled.has(all[id]?.data.name ?? "") && !isLinked(treeNow(), id);
    };

    const copyStyle = () => {
      const [id, ...more] = selection().filter((each) => each !== ROOT_NODE);
      const style = id ? nodes()[id]?.data.props.style : undefined;
      if (
        !id ||
        more.length > 0 ||
        !takesStyle(id) ||
        typeof style !== "object" ||
        !style
      ) {
        say(
          "Select one layer with a style of its own (not a section or a component) to copy it.",
        );
        return false;
      }
      styleClip = JSON.stringify(style);
      toast.success(
        `Copied ${name(id)}'s style. Paste it with ${shortcutText("pasteStyle")}.`,
        { id: "layers" },
      );
      return true;
    };

    const pasteStyle = (from?: From) => {
      const ids = selection().filter((id) => id !== ROOT_NODE);
      if (!styleClip || ids.length === 0) return;
      const targets = ids.filter(takesStyle);
      if (targets.length === 0) {
        say(
          "A section or a component keeps its own style. Select the layers inside it to paste one.",
        );
        return;
      }
      if (refuseLocked(targets, from, "restyled")) return;
      const copied = styleClip;
      actions.setState((state) => {
        for (const id of targets) {
          const node = state.nodes[id];
          if (!node) continue;
          // A fresh copy each, so layers never share one style object. The
          // state group a layer is, or plays with, is its own and stays.
          const {
            group: _group,
            within: _within,
            ...look
          } = JSON.parse(copied) as Styles;
          const own = (node.data.props.style ?? {}) as Styles;
          node.data.props.style = {
            ...look,
            ...(own.group ? { group: own.group } : {}),
            ...(own.within ? { within: own.within } : {}),
          };
        }
      });
      if (targets.length < ids.length)
        say(
          "Sections and components kept their own style: the rest took the pasted one.",
        );
    };

    const rename = () => {
      const tree = treeNow();
      const [id, ...more] = selection(tree);
      if (!id || more.length > 0 || id === ROOT_NODE || isLinked(tree, id))
        return;
      if (refuseFixed()) return;
      latest.current.onRename(id, () => renamer.current?.(id));
    };

    const can = (from?: From): Abilities => {
      const tree = treeNow();
      const all = nodes();
      const ids = selection(tree);
      const real = ids.filter((id) => id !== ROOT_NODE);
      const deletable = real.filter(
        (id) => query.node(id).isDeletable() && !latest.current.kept?.(id),
      );
      const free = from?.inLayers || !real.some(lockedIn);
      const parents = new Set(real.map((id) => tree[id]?.parent));
      return {
        count: real.length,
        copy: expanded(tree, ids).length > 0,
        // A kept layer's items stay offered, so choosing one says why not.
        cut: (deletable.length > 0 || !!keptReason(real)) && free,
        duplicate: expanded(tree, real).some((id) => tree[id]?.parent),
        remove: (deletable.length > 0 || !!keptReason(real)) && free,
        group:
          !latest.current.noGroup &&
          real.length > 0 &&
          parents.size === 1 &&
          free &&
          (latest.current.overlay || !parents.has(ROOT_NODE)) &&
          !real.some(
            (id) =>
              isLinked(tree, id) ||
              latest.current.pageLevel.has(all[id]?.data.name ?? ""),
          ),
        ungroup:
          free &&
          real.some(
            (id) => all[id]?.data.name === "Stack" && !isLinked(tree, id),
          ),
        rename: real.length === 1 && !isLinked(tree, real[0] as string),
        lock: real.length > 0,
        locked:
          real.length > 0 && real.every((id) => all[id]?.data.custom?.locked),
        hide: real.length > 0 && free,
        hidden: real.length > 0 && real.every((id) => all[id]?.data.hidden),
        copyStyle:
          real.length === 1 &&
          takesStyle(real[0] as string) &&
          !!all[real[0] as string]?.data.props.style &&
          typeof all[real[0] as string]?.data.props.style === "object",
        pasteStyle: styleClip !== null && free && real.some(takesStyle),
        selectParent:
          real.length === 1 &&
          !!tree[real[0] as string]?.parent &&
          tree[real[0] as string]?.parent !== ROOT_NODE,
        selectChild:
          real.length === 1 && childrenOf(tree, real[0] as string).length > 0,
        ...(() => {
          const [parent] = parents;
          const siblings = parent ? (tree[parent]?.nodes ?? []) : [];
          const at = real.map((id) => siblings.indexOf(id));
          const together =
            parents.size === 1 && free && at.every((i) => i >= 0);
          return {
            moveUp: together && Math.min(...at) > 0,
            moveDown: together && Math.max(...at) < siblings.length - 1,
          };
        })(),
      };
    };

    const pasteClip = (clip: Clip): boolean => {
      if (typeof clip === "object" && "layers" in clip)
        return paste(clip.layers);
      if (typeof clip === "object") {
        // Text from anywhere else: a new Text layer, after the selection.
        const text = textLayers(clip.text);
        if (text === "long") {
          say(
            `A Text layer holds up to ${pageLimits.string.toLocaleString("en")} characters, and that text is longer. Paste it in parts.`,
          );
          return false;
        }
        if (text !== "blank") return paste(text);
      }
      if (clip === "large") {
        say(
          "That clipboard holds more than a page can take. Copy fewer layers at a time.",
        );
        return false;
      }
      // Nothing the system clipboard will give: this tab's last copy.
      const held = clip === "other" ? null : heldLayers();
      if (held) return paste(held);
      say(
        clip === "other"
          ? "Only layers and text paste here. To add an image, drop it on the canvas."
          : "Nothing to paste. Copy layers or text first.",
      );
      return false;
    };

    const pasteFromClipboard = async () => {
      pasteClip(await readClipAsync());
    };

    return {
      copy,
      cut,
      paste,
      pasteClip,
      pasteFromClipboard,
      duplicate,
      remove: (from?: From) => void remove(from),
      group,
      ungroup,
      rename,
      toggleLock,
      toggleHidden,
      copyStyle,
      pasteStyle,
      refuseFixed,
      kept: (id: string) => latest.current.kept?.(id) ?? null,
      select,
      move,
      can,
      renamer,
      owner: query,
    };
  }, [actions, query]);
}

/** A non-collapsed text selection outside the canvas: the browser copies it. */
function textSelected() {
  const selection = document.getSelection();
  if (!selection || selection.isCollapsed || !selection.toString().trim())
    return false;
  const node = selection.anchorNode;
  const element = node instanceof Element ? node : node?.parentElement;
  return !element?.closest(".page-editor-frame");
}

/**
 * Copy, cut and paste through the system clipboard. The browser's own
 * events carry the layers (and leave typing, dialogs and selected text
 * alone); where an event doesn't come, the key press falls back to the
 * clipboard API, then to this tab's last copy.
 */
export function useLayerClipboard(
  tools: LayerTools,
  allowed: () => boolean,
): (kind: "copy" | "cut" | "paste") => void {
  const pending = useRef<"copy" | "cut" | "paste" | null>(null);
  const latest = useRef({ tools, allowed });
  latest.current = { tools, allowed };
  useEffect(() => {
    const ok = (event: Event) =>
      latest.current.allowed() &&
      !inOverlay(event.target) &&
      !workspaceOpen() &&
      !isTyping(event.target) &&
      !textSelected();
    // Safari only runs Copy and Paste with nothing selected when the page
    // asks for them first.
    const before = (event: Event) => {
      if (!ok(event)) return;
      if (event.type === "beforepaste" || latest.current.tools.can().copy)
        event.preventDefault();
    };
    const copy = (event: ClipboardEvent) => {
      const kind = event.type as "copy" | "cut";
      if (pending.current === kind) pending.current = null;
      if (!ok(event)) return;
      const { tools } = latest.current;
      const layers =
        kind === "cut"
          ? tools.cut({ inLayers: inLayers(event.target) })
          : tools.copy();
      if (!layers || !event.clipboardData) return;
      event.preventDefault();
      writeLayers(event.clipboardData, layers);
    };
    const paste = (event: ClipboardEvent) => {
      if (pending.current === "paste") pending.current = null;
      if (!ok(event)) return;
      event.preventDefault();
      latest.current.tools.pasteClip(
        event.clipboardData ? readClip(event.clipboardData) : "unreadable",
      );
    };
    const names = ["beforecopy", "beforecut", "beforepaste"];
    for (const name of names) document.addEventListener(name, before);
    document.addEventListener("copy", copy);
    document.addEventListener("cut", copy);
    document.addEventListener("paste", paste);
    return () => {
      for (const name of names) document.removeEventListener(name, before);
      document.removeEventListener("copy", copy);
      document.removeEventListener("cut", copy);
      document.removeEventListener("paste", paste);
    };
  }, []);
  // A key press whose event never came: the clipboard API, then this tab.
  return (kind) => {
    if (textSelected()) return;
    pending.current = kind;
    setTimeout(() => {
      if (pending.current !== kind) return;
      pending.current = null;
      const { tools } = latest.current;
      if (kind === "paste") {
        void tools.pasteFromClipboard();
        return;
      }
      const layers = kind === "cut" ? tools.cut() : tools.copy();
      if (layers) void writeLayersAsync(layers);
    }, 0);
  };
}
