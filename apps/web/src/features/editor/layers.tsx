/*
 * The Layers tree (PRD 23): every layer with its type's icon and a hint of
 * its content, collapsible, and reorderable by dragging a row above, below or
 * into another. In the page editor (PRD 77, part A) ⌘/Ctrl-click and
 * ⇧-click select several (and a drag moves them all), a double-click
 * renames, locked layers show a lock and a right-click opens the layer
 * menu. A Stack's icon says how it runs at the breakpoint on screen, a row
 * marks what its layer carries and offers hide and lock when pointed at,
 * the selection's own layers are tinted, and a search box filters the tree
 * (PRD 130, part B). Also the selection's breadcrumb, shared with the live
 * editor, and the rename dialog for screens without Layers.
 */
import { type Nodes, ROOT_NODE, useEditor } from "@craftjs/core";
import { componentInstanceBlock, type Styles } from "@repo/contracts";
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
  Tooltip,
  toast,
} from "@repo/ui";
import {
  ChevronRight,
  Eye,
  EyeOff,
  Link2,
  Lock,
  LockOpen,
  type LucideIcon,
  MonitorSmartphone,
  MousePointerClick,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import {
  type DragEvent,
  Fragment,
  type MouseEvent,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useContentOnly } from "./content-mode";
import {
  givenName,
  LayerContext,
  type LayerNamer,
  layerIcon,
  layerLabel,
  stackIcons,
} from "./icons";
import {
  keepTextMenu,
  layerRow,
  lockedStays,
  useLayerTools,
} from "./layer-actions";
import {
  type LayerMark,
  layerMarks,
  searchLayers,
  stackFlow,
} from "./layer-marks";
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
import { BreakpointContext } from "./style-fields";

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
  /** The layers a search shows (matches and their parents), or null. */
  shown: Set<string> | null;
  /** Hide or show, and lock or unlock, one layer from its row. */
  hide: ((id: string) => void) | null;
  lock: ((id: string) => void) | null;
};

const markIcons: Record<LayerMark["key"], LucideIcon> = {
  hidden: EyeOff,
  link: Link2,
  motion: Sparkles,
  states: MousePointerClick,
  override: MonitorSmartphone,
};

/** A small button over the end of a row, shown while it's pointed at. */
function RowAction({
  label,
  Icon,
  onClick,
}: {
  label: string;
  Icon: LucideIcon;
  onClick: () => void;
}) {
  return (
    <Tooltip content={label}>
      <button
        type="button"
        aria-label={label}
        onClick={(event) => {
          event.stopPropagation();
          onClick();
        }}
        onDoubleClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => {
          // The editor's own Enter (select the first layer inside) isn't
          // meant for a button.
          if (event.key !== "Enter" && event.key !== " ") return;
          event.preventDefault();
          event.stopPropagation();
          onClick();
        }}
        className="flex size-5 items-center justify-center rounded text-current opacity-70 outline-none hover:opacity-100 focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-3"
      >
        <Icon />
      </button>
    </Tooltip>
  );
}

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
  within = false,
}: {
  id: string;
  depth: number;
  tree: Tree;
  /** Inside a selected layer: tinted, so the selection's extent reads. */
  within?: boolean;
}) {
  const contentOnly = useContentOnly();
  const tools = useLayerTools();
  // Only what the row shows, so typing in another layer doesn't re-render it.
  const { actions, connectors, query, node, selected, enabled } = useEditor(
    (state) => {
      const data = state.nodes[id]?.data;
      const badges = (data?.type as LayerNamer | undefined)?.badges;
      return {
        node: data && {
          ...layerLabel(data, state.nodes),
          ...armLabel(state.nodes, id),
          // The icon and marks follow the breakpoint, so they're made below,
          // from only what they read (a row re-renders when these change).
          Icon: layerIcon(data),
          stack:
            data.name === "Stack" &&
            Object.values(stackIcons).includes(layerIcon(data)),
          style: data.props.style as Styles | undefined,
          href: data.props.href as unknown,
          motion: data.props.motion as unknown,
          hidden: data.hidden,
          isCanvas: data.isCanvas,
          parent: data.parent,
          // Linked canvases (a Split test's arms) come first, then the
          // children; an email's footer, linked too, comes last.
          nodes: (data.type as { linkedLast?: true }).linkedLast
            ? [...data.nodes, ...Object.values(data.linkedNodes ?? {})]
            : [...Object.values(data.linkedNodes ?? {}), ...data.nodes],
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
        // A content editor's Layers (PRD 83, part B) selects only.
        enabled: state.options.enabled && !contentOnly,
      };
    },
  );
  const context = useContext(LayerContext);
  const breakpoint = useContext(BreakpointContext);
  // Pointed at, or reached with the keyboard: the row's own buttons show.
  const [over, setOver] = useState(false);
  const [focused, setFocused] = useState(false);
  if (!node) return null;
  if (tree.shown && !tree.shown.has(id)) return null;
  const { name, hint } = node;
  const Icon = node.stack
    ? stackIcons[stackFlow(node.style, breakpoint)]
    : node.Icon;
  const badges = node.badges?.(node.props ?? {}, context) ?? [];
  // A search shows every match, whatever was folded.
  const open = tree.shown ? true : !tree.collapsed.has(id);
  const root = id === ROOT_NODE;
  const marks = root
    ? []
    : layerMarks(
        { style: node.style, href: node.href, motion: node.motion },
        breakpoint,
      );
  const quick = enabled && !root && !node.linked && tree.hide && tree.lock;
  const hot = Boolean(quick) && (over || focused);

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
        <LayerRow
          key={child}
          id={child}
          depth={depth + 1}
          tree={tree}
          within={within || selected}
        />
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
      {/* biome-ignore lint/a11y/noStaticElementInteractions: only watches where the pointer and focus are */}
      <div
        className="relative"
        data-row={id}
        onPointerEnter={() => setOver(true)}
        onPointerLeave={() => setOver(false)}
        onFocus={(event) => {
          if (event.target.matches(":focus-visible")) setFocused(true);
        }}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget))
            setFocused(false);
        }}
      >
        <PanelRow
          data-layer={id}
          data-within={within && !selected ? true : undefined}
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
            within && !selected && "rounded-none bg-tint/8",
            drop && dropLine[drop],
            tree.dragging?.includes(id) && "opacity-40",
          )}
          label={
            <span className={cn("flex min-w-0", node.hidden && "opacity-50")}>
              <span className="shrink-0">
                {node.frame ? "Frame" : root ? tree.rootLabel : name}
              </span>
              {hint && (
                <span className="ml-1.5 truncate opacity-60">{hint}</span>
              )}
            </span>
          }
          trailing={
            (hot ||
              badges.length > 0 ||
              marks.length > 0 ||
              node.locked ||
              node.hidden) && (
              <span
                className={cn(
                  "flex items-center gap-1",
                  // Room for the row's own buttons, so the marks stay in
                  // view (and their labels on hover) beside them.
                  hot && "mr-10",
                )}
              >
                {node.hidden && (
                  <EyeOff
                    role="img"
                    aria-label="Hidden"
                    className={cn(
                      "size-3",
                      selected ? "text-white" : "opacity-70",
                    )}
                  />
                )}
                {marks.map(({ key, label }) => {
                  const Mark = markIcons[key];
                  return (
                    <Mark
                      key={key}
                      role="img"
                      aria-label={label}
                      data-mark={key}
                      className={cn(
                        "size-3",
                        selected
                          ? "text-white"
                          : key === "override"
                            ? "text-tint"
                            : "opacity-70",
                      )}
                    >
                      <title>{label}</title>
                    </Mark>
                  );
                })}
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
            if (
              !renamable ||
              (event.target as Element).closest("[aria-hidden]")
            )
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
          draggable={
            enabled &&
            !root &&
            (query.node(id).isDraggable() || !!tools?.kept(id))
          }
          onDragStart={(event) => {
            if (!enabled) {
              event.preventDefault();
              return;
            }
            // A layer that stays (an email's footer) says why.
            const kept = tools?.kept(id);
            if (kept) {
              event.preventDefault();
              toast.error(kept, { id: "layers" });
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
              toast.error(
                lockedStays(data ? layerLabel(data, all).name : name),
                {
                  id: "layers",
                },
              );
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
            if (
              event.currentTarget.contains(event.relatedTarget as Node | null)
            )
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
        {hot && (
          <span
            className={cn(
              "absolute top-0 right-1 flex h-7.5 items-center gap-0.5",
              selected ? "text-white" : "text-foreground",
            )}
          >
            <RowAction
              label={node.hidden ? "Show layer" : "Hide layer"}
              Icon={node.hidden ? EyeOff : Eye}
              onClick={() => tree.hide?.(id)}
            />
            <RowAction
              label={node.locked ? "Unlock layer" : "Lock layer"}
              Icon={node.locked ? Lock : LockOpen}
              onClick={() => tree.lock?.(id)}
            />
          </span>
        )}
      </div>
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
  const contentOnly = useContentOnly();
  // While a search is on, what it reads of the tree (where each layer is,
  // its name and its words), so a move, a rename or an undo refreshes it.
  const searching = useRef(false);
  const {
    actions,
    query,
    enabled,
    tree: outline,
  } = useEditor((state) => ({
    enabled: state.options.enabled && !contentOnly,
    tree: searching.current
      ? Object.entries(state.nodes)
          .map(([id, { data }]) =>
            [
              id,
              data.parent,
              data.custom?.displayName,
              data.props.text,
              data.props.label,
            ].join("\u0001"),
          )
          .join("\u0002")
      : "",
  }));
  // The page editor's tools (PRD 77); the forms editors have none.
  const tools = useLayerTools();
  const [renaming, setRenaming] = useState<string | null>(null);
  const anchor = useRef<string | null>(null);
  const pressed = useRef<string | null>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [dragging, setDragging] = useState<string[] | null>(null);
  const [drop, setDrop] = useState<Drop | null>(null);
  const [search, setSearch] = useState("");
  searching.current = search.trim() !== "";
  // The layers a search shows.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the outline stands for the tree
  const shown = useMemo(() => {
    if (!search.trim()) return null;
    const nodes = query.getNodes();
    const layers: Parameters<typeof searchLayers>[0] = {};
    for (const [id, node] of Object.entries(nodes))
      layers[id] = {
        ...layerLabel(node.data, nodes),
        // A Split test's arm is found by its variant's name.
        ...armLabel(nodes, id),
        children: [
          ...Object.values(node.data.linkedNodes ?? {}),
          ...node.data.nodes,
        ],
      };
    return searchLayers(layers, ROOT_NODE, search);
  }, [search, outline, query]);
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
      // The row has to be in the tree to be renamed in it.
      setSearch("");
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
        // While searching, only what the search shows, all of it open.
        if (shown && !shown.has(at)) return;
        rows.push(at);
        if (shown || !collapsed.has(at))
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
    shown,
    // One undo step each, on the row's layer whatever is selected.
    hide: tools
      ? (id: string) => actions.setHidden(id, !query.node(id).get().data.hidden)
      : null,
    lock: tools
      ? (id: string) => {
          if (tools.refuseFixed()) return;
          actions.setCustom(id, (custom: Record<string, unknown>) => {
            if (custom.locked) delete custom.locked;
            else custom.locked = true;
          });
        }
      : null,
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
        // A row's own buttons sit beside it, inside its `data-row`.
        const at =
          event.target instanceof Element
            ? event.target.closest("[data-layer], [data-row]")
            : null;
        pressed.current =
          at?.getAttribute("data-layer") ??
          at?.getAttribute("data-row") ??
          null;
      }}
    >
      <LayerRow id={ROOT_NODE} depth={0} tree={tree} />
    </nav>
  );
  return (
    <PanelSection title="Layers">
      {tools && <RevealSelection collapsed={collapsed} open={open} />}
      <div className="relative mb-1.5">
        <Search
          aria-hidden
          className="-translate-y-1/2 pointer-events-none absolute top-1/2 left-2 size-3 text-(--fr-text-muted)"
        />
        <Input
          type="search"
          aria-label="Search layers"
          placeholder="Search…"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape" && search) {
              event.stopPropagation();
              setSearch("");
            }
          }}
          className="w-full px-6.5 [&::-webkit-search-cancel-button]:hidden"
        />
        {search && (
          <button
            type="button"
            aria-label="Clear the search"
            onClick={() => setSearch("")}
            className="-translate-y-1/2 absolute top-1/2 right-1.5 flex size-4.5 items-center justify-center rounded text-(--fr-text-muted) hover:text-foreground"
          >
            <X className="size-3" />
          </button>
        )}
      </div>
      {shown && shown.size === 0 && (
        <p className="px-2.5 py-2 text-(--fr-text-muted)">
          No layer is called that or says that.
        </p>
      )}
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
      {enabled && !shown && (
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
