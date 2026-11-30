/*
 * The Layers tree (PRD 23): every layer with its type's icon and a hint of
 * its content, collapsible, and reorderable by dragging a row above, below or
 * into another. Also the selection's breadcrumb, shared with the live editor.
 */
import { type Nodes, ROOT_NODE, useEditor } from "@craftjs/core";
import { cn, PanelRow, PanelSection } from "@repo/ui";
import { ChevronRight } from "lucide-react";
import {
  type DragEvent,
  Fragment,
  useCallback,
  useContext,
  useState,
} from "react";
import { LayerContext, type LayerNamer, layerIcon, layerLabel } from "./icons";

type Drop = { id: string; where: "before" | "after" | "inside" };
type Tree = {
  collapsed: Set<string>;
  toggle: (id: string) => void;
  dragging: string | null;
  setDragging: (id: string | null) => void;
  drop: Drop | null;
  setDrop: (drop: Drop | null) => void;
  /** What the root is called: the page, or a form (PRD 87). */
  rootLabel: string;
};

const dropLine: Record<Drop["where"], string> = {
  before: "shadow-[inset_0_2px_0_#0099ff]",
  after: "shadow-[inset_0_-2px_0_#0099ff]",
  inside: "shadow-[inset_0_0_0_1px_#0099ff] bg-[#0099ff14]",
};

/** A Split test arm is named after its variant ("Variant B"), not "Split arm". */
function armLabel(nodes: Nodes, id: string): { hint?: string } {
  const parent = nodes[id]?.data.parent;
  const data = parent ? nodes[parent]?.data : undefined;
  const slot = Object.entries(data?.linkedNodes ?? {}).find(
    ([, node]) => node === id,
  )?.[0];
  const arms = data?.props.arms as { key: string; name: string }[] | undefined;
  const arm = slot && arms?.find((each) => `arm-${each.key}` === slot);
  return arm ? { hint: arm.name } : {};
}

function LayerRow({
  id,
  depth,
  tree,
}: {
  id: string;
  depth: number;
  tree: Tree;
}) {
  // Only what the row shows, so typing in another layer doesn't re-render it.
  const { actions, connectors, query, node, selected, enabled } = useEditor(
    (state) => {
      const data = state.nodes[id]?.data;
      const badges = (data?.type as LayerNamer | undefined)?.badges;
      return {
        node: data && {
          ...layerLabel(data, state.nodes),
          ...armLabel(state.nodes, id),
          Icon: layerIcon(data),
          hidden: data.hidden,
          isCanvas: data.isCanvas,
          parent: data.parent,
          // Linked canvases (a Split test's arms) come first, then the children.
          nodes: [...Object.values(data.linkedNodes ?? {}), ...data.nodes],
          childCount: data.nodes.length,
          // Marks the block's namer gives, from its props.
          badges,
          // An overlay's root layer is its frame (PRD 88).
          frame: id === ROOT_NODE && data.props.overlay !== undefined,
          props: badges ? data.props : undefined,
        },
        selected: state.events.selected.has(id),
        enabled: state.options.enabled,
      };
    },
  );
  const context = useContext(LayerContext);
  if (!node) return null;
  const { name, hint, Icon } = node;
  const badges = node.badges?.(node.props ?? {}, context) ?? [];
  const open = !tree.collapsed.has(id);
  const root = id === ROOT_NODE;

  // Where a layer dragged over this row would land, if it can land there.
  function target(event: DragEvent<HTMLElement>): Drop | null {
    const dragged = tree.dragging;
    if (!dragged || dragged === id) return null;
    if (query.node(id).ancestors(true).includes(dragged)) return null;
    const box = event.currentTarget.getBoundingClientRect();
    const y = (event.clientY - box.top) / box.height;
    const canvas = node?.isCanvas ?? false;
    const where: Drop["where"] = root
      ? "inside"
      : canvas && y > 0.25 && y < 0.75
        ? "inside"
        : y < 0.5
          ? "before"
          : "after";
    const parent = where === "inside" ? id : node?.parent;
    if (!parent) return null;
    try {
      if (!query.node(parent).isDroppable(dragged)) return null;
    } catch {
      return null;
    }
    return { id, where };
  }

  const drop = tree.drop?.id === id ? tree.drop.where : null;
  return (
    <>
      <PanelRow
        depth={depth}
        selected={selected}
        icon={<Icon />}
        iconClassName={selected ? undefined : "text-tint"}
        className={cn(
          drop && dropLine[drop],
          tree.dragging === id && "opacity-40",
        )}
        label={
          <span className={cn("flex min-w-0", node.hidden && "opacity-50")}>
            <span className="shrink-0">
              {node.frame ? "Frame" : root ? tree.rootLabel : name}
            </span>
            {hint && <span className="ml-1.5 truncate opacity-60">{hint}</span>}
          </span>
        }
        trailing={
          badges.length > 0 && (
            <span className="flex items-center gap-1">
              {badges.map(({ icon: Badge, label, tone }) => (
                <Badge
                  key={label}
                  role="img"
                  aria-label={label}
                  className={cn(
                    "size-3",
                    selected
                      ? "text-white"
                      : tone === "warning"
                        ? "text-(--fr-warning)"
                        : tone === "accent"
                          ? "text-(--fr-component)"
                          : "opacity-70",
                  )}
                >
                  <title>{label}</title>
                </Badge>
              ))}
            </span>
          )
        }
        expandable={node.nodes.length > 0}
        expanded={open}
        onToggle={() => tree.toggle(id)}
        onClick={() => actions.selectNode(id)}
        ref={(element: HTMLButtonElement | null) => {
          if (element) connectors.hover(element, id);
        }}
        aria-pressed={selected}
        // Read-only (a viewer), the tree is for finding layers, not moving
        // them: Craft's own check ignores whether the editor is enabled.
        draggable={enabled && !root && query.node(id).isDraggable()}
        onDragStart={(event) => {
          if (!enabled) {
            event.preventDefault();
            return;
          }
          event.dataTransfer.effectAllowed = "move";
          event.dataTransfer.setData("text/plain", name);
          tree.setDragging(id);
        }}
        onDragEnd={() => {
          tree.setDragging(null);
          tree.setDrop(null);
        }}
        onDragOver={(event) => {
          const next = target(event);
          if (!next) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = "move";
          if (tree.drop?.id !== next.id || tree.drop.where !== next.where)
            tree.setDrop(next);
        }}
        onDragLeave={(event) => {
          // Moving onto the row's own icon or label isn't leaving it.
          if (event.currentTarget.contains(event.relatedTarget as Node | null))
            return;
          if (tree.drop?.id === id) tree.setDrop(null);
        }}
        onDrop={(event) => {
          event.preventDefault();
          const next = target(event);
          const dragged = tree.dragging;
          tree.setDrop(null);
          tree.setDragging(null);
          if (!next || !dragged) return;
          if (next.where === "inside") {
            actions.move(dragged, id, node.childCount);
          } else if (node.parent) {
            // Craft counts the index before taking the layer out.
            const siblings = query.node(node.parent).get().data.nodes;
            const index =
              siblings.indexOf(id) + (next.where === "after" ? 1 : 0);
            actions.move(dragged, node.parent, index);
          }
          actions.selectNode(dragged);
        }}
      />
      {open &&
        node.nodes.map((child) => (
          <LayerRow key={child} id={child} depth={depth + 1} tree={tree} />
        ))}
    </>
  );
}

export function LayersTab({ rootLabel = "Page" }: { rootLabel?: string } = {}) {
  const { enabled } = useEditor((state) => ({
    enabled: state.options.enabled,
  }));
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [dragging, setDragging] = useState<string | null>(null);
  const [drop, setDrop] = useState<Drop | null>(null);
  const toggle = useCallback(
    (id: string) =>
      setCollapsed((current) => {
        const next = new Set(current);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      }),
    [],
  );
  const tree = {
    collapsed,
    toggle,
    dragging,
    setDragging,
    drop,
    setDrop,
    rootLabel,
  };
  return (
    <PanelSection title="Layers">
      {/* One column no wider than the panel, so a long hint truncates. */}
      <nav aria-label="Layers" className="grid grid-cols-1">
        <LayerRow id={ROOT_NODE} depth={0} tree={tree} />
      </nav>
      {enabled && (
        <p className="px-2.5 pt-2 text-(--fr-text-muted) leading-[1.6]">
          Drag a layer to reorder it or move it into another.
        </p>
      )}
    </PanelSection>
  );
}

/** The selected layer's ancestors, each one a click away. */
export function Breadcrumb({
  id,
  rootLabel = "Page",
}: {
  id: string;
  rootLabel?: string;
}) {
  // Craft keeps the collector from the first render, so a new layer needs a
  // fresh trail rather than the previous layer's.
  return <Trail key={id} id={id} rootLabel={rootLabel} />;
}

function Trail({ id, rootLabel }: { id: string; rootLabel: string }) {
  const { actions, trail, frame } = useEditor((state, query) => {
    if (!state.nodes[id] || id === ROOT_NODE)
      return { trail: null, frame: false };
    const trail: { id: string; name: string }[] = [];
    for (const each of [...query.node(id).ancestors(true)].reverse()) {
      const data = state.nodes[each]?.data;
      if (each !== ROOT_NODE && data)
        trail.push({ id: each, name: layerLabel(data, state.nodes).name });
    }
    return {
      trail,
      frame: state.nodes[ROOT_NODE]?.data.props.overlay !== undefined,
    };
  });
  if (!trail) return null;
  return (
    <nav
      aria-label="Selected layer's parents"
      className="flex flex-wrap items-center gap-0.5 px-2.5 pb-1.5 text-[11px] text-(--fr-text-muted)"
    >
      <button
        type="button"
        className="rounded px-1 hover:bg-input hover:text-foreground"
        onClick={() => actions.selectNode(ROOT_NODE)}
      >
        {frame ? "Frame" : rootLabel}
      </button>
      {trail.map((each) => (
        <Fragment key={each.id}>
          <ChevronRight aria-hidden className="size-2.5 opacity-60" />
          <button
            type="button"
            className="rounded px-1 hover:bg-input hover:text-foreground"
            onClick={() => actions.selectNode(each.id)}
          >
            {each.name}
          </button>
        </Fragment>
      ))}
    </nav>
  );
}
