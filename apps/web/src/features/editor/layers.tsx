/*
 * The Layers tree (PRD 23): every layer with its type's icon and a hint of
 * its content, collapsible, and reorderable by dragging a row above, below or
 * into another. In the page editor (PRD 77, part A) ⌘/Ctrl-click and
 * ⇧-click select several (and a drag moves them all), a double-click
 * renames, locked layers show a lock and a right-click opens the layer
 * menu. Also the selection's breadcrumb, shared with the live editor, and
 * the rename dialog for screens without Layers.
 */
import { type Nodes, ROOT_NODE, useEditor } from "@craftjs/core";
import { componentInstanceBlock } from "@repo/contracts";
import {
  Button,
  ContextMenu,
  ContextMenuTrigger,
  cn,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  Input,
  PanelRow,
  PanelSection,
  toast,
} from "@repo/ui";
import { ChevronRight, Lock } from "lucide-react";
import {
  type DragEvent,
  Fragment,
  type MouseEvent,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  givenName,
  LayerContext,
  type LayerNamer,
  layerIcon,
  layerLabel,
} from "./icons";
import {
  keepTextMenu,
  layerRow,
  lockedStays,
  useLayerTools,
} from "./layer-actions";
import { LayerMenuContent } from "./layer-menu";
import {
  ancestorsOf,
  childrenOf,
  dragSet,
  dropsInto,
  layerName,
  layerNameLimit,
  lockedAt,
  tidySelection,
  treeOf,
} from "./layer-ops";

type Drop = { id: string; where: "before" | "after" | "inside" };
type Tree = {
  collapsed: Set<string>;
  toggle: (id: string) => void;
  /** The layers a drag carries, in tree order. */
  dragging: string[] | null;
  setDragging: (ids: string[] | null) => void;
  drop: Drop | null;
  setDrop: (drop: Drop | null) => void;
  /** What the root is called: the page, or a form (PRD 87). */
  rootLabel: string;
  /** A row's click: selects it, or adds to the selection (PRD 77). */
  click: (id: string, event: MouseEvent) => void;
  /** The layer being renamed, if any; `rename` starts or ends it. */
  renaming: string | null;
  rename: (id: string | null) => void;
  /** The row a right-click or long-press last landed on. */
  pressed: { current: string | null };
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
          locked: data.custom?.locked === true,
          // A component's instance (PRD 78) wears the component colour.
          instance: data.name === componentInstanceBlock,
          // What a rename starts from: its own name, not its content's hint.
          ownName: givenName(data),
          linked:
            !!data.parent &&
            Object.values(
              state.nodes[data.parent]?.data.linkedNodes ?? {},
            ).includes(id),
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

  // Where the layers dragged over this row would land, if they can.
  function target(event: DragEvent<HTMLElement>): Drop | null {
    const dragged = tree.dragging;
    if (!dragged || dragged.includes(id)) return null;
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
    // Never into one of them (or a layer inside one), nor into a locked
    // layer.
    const layers = treeOf(query);
    if (!dropsInto(layers, dragged, parent)) return null;
    if (lockedAt((each) => layers[each], parent)) return null;
    try {
      if (!query.node(parent).isDroppable(dragged)) return null;
    } catch {
      return null;
    }
    return { id, where };
  }

  const drop = tree.drop?.id === id ? tree.drop.where : null;
  const renamable = enabled && !root && !node.linked;
  const children = open
    ? node.nodes.map((child) => (
        <LayerRow key={child} id={child} depth={depth + 1} tree={tree} />
      ))
    : null;
  if (tree.renaming === id && renamable)
    return (
      <>
        <PanelRow
          asChild
          depth={depth}
          selected={selected}
          icon={<Icon />}
          label={
            <RenameField
              id={id}
              name={node.ownName}
              onDone={() => tree.rename(null)}
            />
          }
        >
          <div />
        </PanelRow>
        {children}
      </>
    );
  return (
    <>
      <PanelRow
        data-layer={id}
        depth={depth}
        selected={selected}
        icon={<Icon />}
        iconClassName={
          selected
            ? undefined
            : node.instance
              ? "text-(--fr-component)"
              : "text-tint"
        }
        className={cn(
          drop && dropLine[drop],
          tree.dragging?.includes(id) && "opacity-40",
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
          (badges.length > 0 || node.locked) && (
            <span className="flex items-center gap-1">
              {node.locked && (
                <Lock
                  role="img"
                  aria-label="Locked"
                  className={cn(
                    "size-3",
                    selected ? "text-white" : "opacity-70",
                  )}
                />
              )}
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
        onClick={(event) => tree.click(id, event)}
        onDoubleClick={(event) => {
          // The arrow folds the row; a double-click elsewhere renames it.
          if (!renamable || (event.target as Element).closest("[aria-hidden]"))
            return;
          tree.rename(id);
        }}
        onPointerDown={() => {
          tree.pressed.current = id;
        }}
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
          // A selected row carries the whole selection; locked layers (and
          // what's inside them) stay where they are.
          const layers = treeOf(query);
          const lockOf = (each: string) => lockedAt((at) => layers[at], each);
          const locked = lockOf(id);
          if (locked) {
            event.preventDefault();
            const all = query.getNodes();
            const data = all[locked]?.data;
            toast.error(lockedStays(data ? layerLabel(data, all).name : name), {
              id: "layers",
            });
            return;
          }
          const ids = dragSet(
            layers,
            id,
            query.getEvent("selected").all(),
            (each) =>
              each === ROOT_NODE ||
              lockOf(each) !== null ||
              !query.node(each).isDraggable(),
          );
          if (ids.length === 0) {
            event.preventDefault();
            return;
          }
          event.dataTransfer.effectAllowed = "move";
          event.dataTransfer.setData(
            "text/plain",
            ids.length > 1 ? `${ids.length} layers` : name,
          );
          tree.setDragging(ids);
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
          // One move, so one undo step: Craft puts them in at the index in
          // order, counting it before any of them is taken out.
          if (next.where === "inside") {
            actions.move(dragged, id, node.childCount);
          } else if (node.parent) {
            const siblings = query.node(node.parent).get().data.nodes;
            const index =
              siblings.indexOf(id) + (next.where === "after" ? 1 : 0);
            actions.move(dragged, node.parent, index);
          } else return;
          actions.selectNode(dragged);
        }}
      />
      {children}
    </>
  );
}

type Editor = Pick<ReturnType<typeof useEditor>, "actions" | "query">;

/**
 * Renames a layer into `custom.displayName` (one undo step), by the same
 * rules wherever it's asked: trimmed and at most `layerNameLimit` long, an
 * emptied name giving the block's own back, and no change when it reads the
 * same as before.
 */
export function renameLayer(
  { actions, query }: Editor,
  id: string,
  value: string,
) {
  const data = query.node(id).get()?.data;
  if (!data) return;
  const next = layerName(value);
  const given = data.custom?.displayName;
  const current = typeof given === "string" && given ? given : null;
  if (next === current || (current === null && next === data.displayName))
    return;
  actions.setCustom(id, (custom: Record<string, unknown>) => {
    if (next) custom.displayName = next;
    else delete custom.displayName;
  });
}

/**
 * Renames a layer where Layers isn't on screen (a phone), by the same rules
 * as its row: Rename (or Enter) keeps the name, Escape or Close doesn't.
 */
export function RenameDialog({
  id,
  onClose,
}: {
  id: string | null;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={id !== null}
      onOpenChange={(opened) => {
        if (!opened) onClose();
      }}
    >
      <DialogContent className="w-[min(380px,calc(100%-32px))] gap-4">
        <div className="grid gap-1">
          <DialogTitle>Rename layer</DialogTitle>
          <DialogDescription>
            Leave it empty to use its block's own name.
          </DialogDescription>
        </div>
        {id && <RenameForm key={id} id={id} onDone={onClose} />}
      </DialogContent>
    </Dialog>
  );
}

function RenameForm({ id, onDone }: { id: string; onDone: () => void }) {
  const { actions, query, name } = useEditor((state) => {
    const data = state.nodes[id]?.data;
    return { name: data ? givenName(data) : "" };
  });
  const [value, setValue] = useState(name);
  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        renameLayer({ actions, query }, id, value);
        onDone();
      }}
    >
      <Input
        autoFocus
        aria-label="Layer name"
        value={value}
        maxLength={layerNameLimit}
        spellCheck={false}
        onFocus={(event) => event.currentTarget.select()}
        onChange={(event) => setValue(event.target.value)}
      />
      <DialogFooter>
        <Button type="submit">Rename</Button>
      </DialogFooter>
    </form>
  );
}

/** A layer's name, edited in its row: Enter keeps it, Escape doesn't. */
function RenameField({
  id,
  name,
  onDone,
}: {
  id: string;
  name: string;
  onDone: () => void;
}) {
  const { actions, query } = useEditor();
  const [value, setValue] = useState(name);
  const done = useRef(false);
  const finish = (keep: boolean, refocus: boolean) => {
    if (done.current) return;
    done.current = true;
    if (keep) renameLayer({ actions, query }, id, value);
    onDone();
    // Back to its row, so the keys carry on from there.
    if (refocus) requestAnimationFrame(() => layerRow(id)?.focus());
  };
  return (
    <input
      // biome-ignore lint/a11y/noAutofocus: the person asked to rename it
      autoFocus
      aria-label="Layer name"
      value={value}
      maxLength={layerNameLimit}
      spellCheck={false}
      onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => setValue(event.target.value)}
      onBlur={() => finish(true, false)}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Enter") finish(true, true);
        if (event.key === "Escape") finish(false, true);
      }}
      className="h-5.5 w-full min-w-0 rounded-sm bg-input px-1 text-foreground outline-none ring-1 ring-tint"
    />
  );
}

/**
 * Opens the rows down to what's selected, and brings the first into view,
 * whenever the selection changes (a click on the canvas, a key).
 */
function RevealSelection({
  collapsed,
  open,
}: {
  collapsed: Set<string>;
  open: (ids: string[]) => void;
}) {
  const { first, query } = useEditor((state) => {
    const [id] = state.events.selected;
    return { first: id ?? null };
  });
  const latest = useRef({ collapsed, open });
  latest.current = { collapsed, open };
  useEffect(() => {
    if (!first) return;
    const hidden = ancestorsOf(treeOf(query), first).filter((id) =>
      latest.current.collapsed.has(id),
    );
    if (hidden.length > 0) latest.current.open(hidden);
    requestAnimationFrame(() =>
      layerRow(first)?.scrollIntoView({ block: "nearest" }),
    );
  }, [first, query]);
  return null;
}

export function LayersTab({ rootLabel = "Page" }: { rootLabel?: string } = {}) {
  const { actions, query, enabled } = useEditor((state) => ({
    enabled: state.options.enabled,
  }));
  // The page editor's tools (PRD 77); the forms editors have none.
  const tools = useLayerTools();
  const [renaming, setRenaming] = useState<string | null>(null);
  const anchor = useRef<string | null>(null);
  const pressed = useRef<string | null>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [dragging, setDragging] = useState<string[] | null>(null);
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
  const open = useCallback(
    (ids: string[]) =>
      setCollapsed((current) => {
        const next = new Set(current);
        for (const id of ids) next.delete(id);
        return next;
      }),
    [],
  );
  // A rename asked for elsewhere (a key, the menu) opens the row first.
  const startRename = useCallback(
    (id: string) => {
      open(ancestorsOf(treeOf(query), id));
      setRenaming(id);
    },
    [query, open],
  );
  useLayoutEffect(() => {
    if (!tools) return;
    tools.renamer.current = startRename;
    return () => {
      if (tools.renamer.current === startRename) tools.renamer.current = null;
    };
  }, [tools, startRename]);
  function click(id: string, event: MouseEvent) {
    const mod = event.metaKey || event.ctrlKey;
    if (!tools || (!mod && !event.shiftKey) || id === ROOT_NODE) {
      anchor.current = id;
      actions.selectNode(id);
      return;
    }
    const tree = treeOf(query);
    const current = query
      .getEvent("selected")
      .all()
      .filter((each) => each !== ROOT_NODE);
    if (event.shiftKey && anchor.current && tree[anchor.current]) {
      // The rows between, as they show (a folded row's layers aren't).
      const rows: string[] = [];
      const walk = (at: string) => {
        rows.push(at);
        if (!collapsed.has(at))
          for (const child of childrenOf(tree, at)) walk(child);
      };
      walk(ROOT_NODE);
      const from = rows.indexOf(anchor.current);
      const to = rows.indexOf(id);
      if (from >= 0 && to >= 0) {
        const range = rows
          .slice(Math.min(from, to), Math.max(from, to) + 1)
          .filter((each) => each !== ROOT_NODE);
        actions.selectNode(tidySelection(tree, range));
        return;
      }
    }
    anchor.current = id;
    if (current.includes(id)) {
      actions.selectNode(current.filter((each) => each !== id));
      return;
    }
    // Adding a layer drops its parents and children from the selection.
    const related = new Set(ancestorsOf(tree, id));
    actions.selectNode([
      ...current.filter(
        (each) => !related.has(each) && !ancestorsOf(tree, each).includes(id),
      ),
      id,
    ]);
  }
  const tree = {
    collapsed,
    toggle,
    dragging,
    setDragging,
    drop,
    setDrop,
    rootLabel,
    click,
    renaming,
    // A component's variant keeps Default's names: it says so instead.
    rename: (id: string | null) => {
      if (id === null || !tools?.refuseFixed()) setRenaming(id);
    },
    pressed,
  };
  const nav = (
    // One column no wider than the panel, so a long hint truncates.
    <nav
      aria-label="Layers"
      className="grid grid-cols-1"
      onPointerDownCapture={() => {
        pressed.current = null;
      }}
      onContextMenuCapture={(event) => {
        // The rename field keeps the browser's menu.
        keepTextMenu(event);
        if (event.isPropagationStopped()) return;
        // The row it's for: under the pointer, or focused when the menu key
        // or ⇧F10 opened it.
        const at =
          event.target instanceof Element
            ? event.target.closest("[data-layer]")
            : null;
        pressed.current = at?.getAttribute("data-layer") ?? null;
      }}
    >
      <LayerRow id={ROOT_NODE} depth={0} tree={tree} />
    </nav>
  );
  return (
    <PanelSection title="Layers">
      {tools && <RevealSelection collapsed={collapsed} open={open} />}
      {tools ? (
        <ContextMenu
          onOpenChange={(opened) => {
            // A right-click (or long-press) on a row outside the selection
            // selects it first; inside, the menu acts on the whole selection.
            const id = pressed.current;
            if (!opened || !id || !query.node(id).get()) return;
            const selected = query.getEvent("selected").all();
            if (!selected.includes(id)) {
              anchor.current = id;
              actions.selectNode(id);
            }
          }}
        >
          <ContextMenuTrigger asChild disabled={!enabled}>
            {nav}
          </ContextMenuTrigger>
          <LayerMenuContent from={{ inLayers: true }} />
        </ContextMenu>
      ) : (
        nav
      )}
      {enabled && (
        <p className="px-2.5 pt-2 text-(--fr-text-muted) leading-[1.6]">
          Drag a layer to reorder it or move it into another.
          {tools &&
            " Double-click one to rename it, and right-click one for more."}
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
