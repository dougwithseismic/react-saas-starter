/*
 * A reusable component's main on its own canvas (PRD 78), opened from a
 * page with `?component=` (and `?variant=`). It's the page editor over the
 * main's tree, saving to the component's draft instead of the page's:
 *
 * - Default edits the main itself; a variant's canvas is the main with the
 *   variant applied, and what changes there is saved as its overrides. A
 *   variant can't add, move or remove layers, so such a change is undone
 *   with a note, as is anything on Default that the main can't hold.
 * - The variants bar makes, renames, duplicates, reorders, marks and
 *   deletes variants, and switches between them.
 * - The right panel, with nothing selected, is the component's: its name,
 *   props, where it's used, and Detach all and delete. A selected layer
 *   offers its settings as props.
 * - History restores a publish into the draft; Publish says which live
 *   pages change, and which draft variants go live with it.
 * - Presence and the soft lock work as a page's do, on the component.
 *
 * Every write goes through one queue with the draft's updatedAt, so this
 * tab's own saves never conflict, and someone else's are never overwritten.
 */
import { ROOT_NODE, useEditor } from "@craftjs/core";
import {
  activeProps,
  type ComponentData,
  type ComponentProp,
  type ComponentUpdate,
  type ComponentVariant,
  type ComponentVariantPatch,
  componentIdsIn,
  componentLimits,
  componentRefusedBlocks,
  componentTreeIssue,
  componentWidth,
  diffOverrides,
  type ExposableSetting,
  formIdsIn,
  freeName,
  layerSettings,
  mainLayerOf,
  type Page,
  type PageContent,
  type SiteComponent,
  structureChanged,
  styleStates,
  tidyComponent,
  variantFor,
  variantNameIssue,
  variantTree,
} from "@repo/contracts";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  AlertDialogTrigger,
  Badge,
  Button,
  CheckboxField,
  cn,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Feedback,
  Input,
  PanelSection,
  PropertyRow,
  Segmented,
  SegmentedItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Tooltip,
  toast,
} from "@repo/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  Component as ComponentIcon,
  Copy,
  Eye,
  FileText,
  History,
  Image as ImageIcon,
  Link2,
  List,
  Palette,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
  Type,
  Unlink,
  X,
} from "lucide-react";
import {
  createContext,
  type ReactNode,
  type RefObject,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Loading, QueryError } from "../../../components/query-state";
import { ApiError } from "../../../lib/auth-client";
import { relativeTime } from "../../account/shared";
import { pageOptions } from "../../admin/queries";
import { plural } from "../../experiments/queries";
import { formsOptions } from "../../forms/api";
import { listOf } from "../../organisations/invite";
import { upgradeContent } from "../../site/primitives";
import { noteDraft, type Persist } from "../autosave";
import { EditorShell, useVariantChrome, type VariantMode } from "../editor";
import { givenName, layerLabel } from "../icons";
import { pageLevel } from "../insert";
import { resolver } from "../panels";
import { patchEditorSearch } from "../search";
import { type EditState, useStyleState, wholeStates } from "../style-state";
import { Thumbnail } from "./insert-group";
import {
  elsewhereWords,
  holdIssue,
  type KnownComponent,
  knownComponent,
  mainBlockOf,
} from "./known";
import { InlineButton, mainLayerName, Note } from "./panel";
import {
  componentPresencePath,
  componentsOptions,
  componentVersionOptions,
  componentVersionsOptions,
  deleteComponent,
  publishComponent,
  restoreComponentVersion,
  updateComponent,
} from "./queries";
import { allInstances, UsageDialog } from "./usage";

type Tree = PageContent;
type TreeNode = Tree[string];
type Change = ComponentUpdate | ((now: SiteComponent) => ComponentUpdate);

/* What the canvas shows ---------------------------------------------------- */

/** The tree a variant's canvas starts from: the main, or the main with it. */
function canvasTree(data: ComponentData, variantId: string | null): Tree {
  const variant = variantFor(data, variantId, { drafts: true });
  return variant ? variantTree(data, variant) : data.tree;
}

/**
 * A tree as the canvas holds it: today's blocks, each with its block's
 * default props under its own (as Craft fills them in when it loads one),
 * so a variant saves only what was changed on its canvas.
 */
function normalised(tree: Tree): Tree {
  const upgraded = upgradeContent(tree) as Tree;
  const blocks = resolver as Record<
    string,
    { craft?: { props?: Record<string, unknown> } }
  >;
  return Object.fromEntries(
    Object.entries(upgraded).map(([id, node]) => {
      const defaults = blocks[node.type.resolvedName]?.craft?.props;
      return [
        id,
        defaults ? { ...node, props: { ...defaults, ...node.props } } : node,
      ];
    }),
  );
}

/* Writing the draft -------------------------------------------------------- */

function useDraftWrites(first: SiteComponent, presenceId: string) {
  const queryClient = useQueryClient();
  // The draft as this tab last loaded or saved it.
  const latest = useRef(first);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const id = first.id;
  return useMemo(() => {
    const adopt = (saved: SiteComponent) => {
      latest.current = saved;
      noteDraft({ id: presenceId, updatedAt: saved.updatedAt });
    };
    /** Runs after every write before it, whatever became of them. */
    const run = <T,>(work: () => Promise<T>): Promise<T> => {
      const next = queue.current.catch(() => undefined).then(work);
      queue.current = next;
      return next;
    };
    /** Saves a change to the draft, worked out from it as it is by then. */
    const write = (change: Change) =>
      run(async () => {
        const body =
          typeof change === "function" ? change(latest.current) : change;
        const saved = await updateComponent(queryClient, id, {
          ...body,
          baseUpdatedAt: latest.current.updatedAt,
        });
        adopt(saved);
        return saved;
      });
    return { latest, adopt, run, write };
  }, [id, presenceId, queryClient]);
}

type Writes = ReturnType<typeof useDraftWrites>;

type Editing = {
  /** The component as listed: its draft and where it's used. */
  component: KnownComponent;
  /** The variant on the canvas, or null for Default. */
  variant: ComponentVariant | null;
  /** The page it was opened from. */
  page: Page;
  writes: Writes;
  /** Opens a variant's canvas (null: Default), saving this one first. */
  open: (variant: string | null) => void;
  /** Back to the page (or another one, at a layer), the component closed. */
  leave: (pageId?: string, node?: string) => Promise<void>;
  /** Opens another component on its canvas (one that holds this one). */
  openComponent: (id: string) => Promise<void>;
  /** Set while it's being deleted: the editor stays until it's left. */
  deleting: RefObject<boolean>;
  /** The variant whose chip is being renamed, kept as its canvas opens. */
  renaming: string | null;
  rename: (variant: string | null) => void;
};

const EditingContext = createContext<Editing | null>(null);
const useEditing = () => useContext(EditingContext) as Editing;

/** A write's failure, said once; a conflict offers the draft as it is. */
function useFailed() {
  const chrome = useVariantChrome();
  return (cause: unknown) => {
    if (cause instanceof ApiError && cause.code === "CONFLICT")
      toast.error("This component changed elsewhere.", {
        id: "component",
        description: "Reload to see it, then make your change again.",
        action: { label: "Reload", onClick: () => void chrome.reload() },
      });
    else
      toast.error(cause instanceof Error ? cause.message : "Not saved", {
        id: "component",
      });
  };
}

/* The editor ---------------------------------------------------------------- */

/**
 * Back to the editor it was opened over, a page's or a split test
 * variant's, at the same address.
 */
const closeComponent = (navigate: ReturnType<typeof useNavigate>) =>
  patchEditorSearch(navigate, { component: undefined, variant: undefined });

export default function ComponentEditor({
  page,
  componentId,
  variantId,
  backLabel = "Back to page",
}: {
  page: Page;
  componentId: string;
  variantId: string | null;
  /** Back to the editor it was opened over. */
  backLabel?: string;
}) {
  const navigate = useNavigate();
  const list = useQuery(componentsOptions);
  const found = list.data?.components.find((each) => each.id === componentId);
  // Deleting it: the editor stays as it was until the page opens.
  const deleting = useRef(false);
  const last = useRef(found);
  if (found) last.current = found;
  const component = found ?? (deleting.current ? last.current : undefined);
  const back = () => closeComponent(navigate);
  if (list.isPending) return <Loading page />;
  if (!component)
    return (
      <main
        id="main-content"
        className="grid h-dvh place-content-center justify-items-center gap-2 bg-panel p-6 text-center"
      >
        <span className="flex size-8 items-center justify-center rounded-md bg-(--fr-component)/10 text-(--fr-component)">
          <ComponentIcon className="size-4" />
        </span>
        <p className="font-[550] text-foreground">
          {list.isError
            ? "The components didn't load"
            : "This component isn't on this site any more"}
        </p>
        <p className="max-w-[340px] text-muted-foreground leading-[1.6]">
          {list.isError
            ? list.error.message
            : "It was deleted, and its instances became plain layers."}
        </p>
        <div className="flex gap-2 pt-1">
          {list.isError && (
            <Button variant="secondary" onClick={() => list.refetch()}>
              Try again
            </Button>
          )}
          <Button onClick={() => void back()}>
            <ArrowLeft />
            {backLabel}
          </Button>
        </div>
      </main>
    );
  return (
    <ComponentCanvas
      page={page}
      component={component}
      variantId={variantId}
      deleting={deleting}
      backLabel={backLabel}
    />
  );
}

function ComponentCanvas({
  page,
  component,
  variantId,
  deleting,
  backLabel,
}: {
  page: Page;
  component: KnownComponent;
  variantId: string | null;
  deleting: RefObject<boolean>;
  backLabel: string;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  // Its presence and draft base, apart from the page's.
  const presenceId = `component:${component.id}`;
  const writes = useDraftWrites(component, presenceId);
  // A variant deleted elsewhere opens Default.
  const variant = variantFor(component, variantId, { drafts: true });
  const shownId = variant?.id ?? null;
  // The canvas loads once per variant; a reload or a restore puts the
  // draft on it in place.
  const key = shownId ?? "";
  const [shown, setShown] = useState<{
    key: string;
    content: Tree;
    updatedAt: string;
  } | null>(null);
  // The layers the variant's canvas started with, which it keeps.
  const guardBase = useRef<Tree | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  let current = shown;
  if (current?.key !== key) {
    const now = writes.latest.current;
    current = {
      key,
      content: canvasTree(now, shownId),
      updatedAt: now.updatedAt,
    };
    guardBase.current = null;
    setShown(current);
  }

  const leave = useCallback(
    async (pageId = page.id, node?: string) => {
      if (pageId === page.id)
        await patchEditorSearch(navigate, {
          component: undefined,
          variant: undefined,
          ...(node ? { node } : {}),
        });
      else
        await navigate({
          to: "/admin/pages/$pageId/edit",
          params: { pageId },
          search: node ? { node } : {},
        });
    },
    [navigate, page.id],
  );
  const open = useCallback(
    (next: string | null) =>
      void patchEditorSearch(navigate, { variant: next ?? undefined }),
    [navigate],
  );
  const openComponent = useCallback(
    (id: string) =>
      patchEditorSearch(navigate, { component: id, variant: undefined }),
    [navigate],
  );

  const persist = useCallback<Persist>(
    async (content) => {
      const tree = content as Tree;
      if (shownId === null) {
        const issue =
          componentTreeIssue(tree) ??
          holdIssue(component.id, [], componentIdsIn(tree));
        if (issue) throw new Error(`${issue}. Undo the last change to save.`);
        await writes.write({ tree });
        return;
      }
      await writes.write((now) => {
        const shown = now.variants.find((each) => each.id === shownId);
        if (!shown)
          throw new Error(
            "This variant was deleted elsewhere. Open Default to go on.",
          );
        const base = normalised(variantTree(now, null));
        // Only this variant's overrides go: the others (and whether each
        // is a draft) stay as the server has them. Settings of a layer
        // Default no longer has stay until a publish, so undoing its
        // delete brings them back.
        return {
          variant: {
            id: shown.id,
            overrides: [
              ...diffOverrides(base, tree),
              ...shown.overrides.filter((one) => !base[one.layer]),
            ],
          },
        };
      });
    },
    [shownId, writes, component.id],
  );

  // The draft as it is on the server, for the canvas (the soft lock's view
  // mode, a conflict's Reload, a restore).
  const reload = useCallback(async () => {
    const list = await queryClient.fetchQuery({
      ...componentsOptions,
      staleTime: 0,
    });
    const fresh = list.components.find((each) => each.id === component.id);
    if (!fresh) throw new Error("This component was deleted.");
    writes.adopt(fresh);
    guardBase.current = null;
    return { content: canvasTree(fresh, shownId), updatedAt: fresh.updatedAt };
  }, [queryClient, component.id, writes, shownId]);

  const editing = useMemo<Editing>(
    () => ({
      component,
      variant,
      page,
      writes,
      open,
      leave,
      openComponent,
      deleting,
      renaming,
      rename: setRenaming,
    }),
    [
      component,
      variant,
      page,
      writes,
      open,
      leave,
      openComponent,
      deleting,
      renaming,
    ],
  );

  const mode: VariantMode = {
    title: component.name,
    rootLabel: component.name,
    backLabel,
    back: () => leave(),
    persist,
    badge: (
      <Badge variant="component" className="gap-1">
        <ComponentIcon className="size-2.5" />
        {variant ? variant.name : "Component"}
      </Badge>
    ),
    bar: <VariantsBar />,
    actions: <ComponentActions />,
    panels: {
      title: "Component",
      page: <ComponentSettings />,
      layer: <ExposeProps />,
    },
    hide: componentRefusedBlocks,
    insert: variant ? <VariantInsertNote /> : undefined,
    reload,
    presence: {
      path: componentPresencePath(component.id),
      noun: "component",
    },
    conflict: "This component changed elsewhere.",
    fit: true,
    main: pageLevel.has(mainBlockOf(component) ?? "")
      ? undefined
      : { width: componentWidth(component.tree) },
    // Other components go inside it, not what holds it (part B2).
    components: { within: component.id, variant: variant?.name ?? null },
    // A variant saves settings, not names or locks.
    fixedLayers: variant
      ? `${variant.name} is a variant: it changes settings only. Rename or lock layers on Default.`
      : undefined,
    inside: (
      <TreeGuard
        base={guardBase}
        variant={variant}
        componentId={component.id}
      />
    ),
    componentStates: true,
  };

  return (
    <EditingContext.Provider value={editing}>
      <EditorShell
        key={`${presenceId}:${current.key}`}
        page={{
          ...page,
          id: presenceId,
          // Not the page's: none of its address, access or overlay.
          slug: "component",
          title: component.name,
          description: "",
          content: current.content,
          status: component.publishedAt ? "published" : "draft",
          hasUnpublishedChanges: component.hasUnpublishedChanges,
          publishedAt: component.publishedAt,
          updatedAt: current.updatedAt,
          access: null,
          accessFolder: null,
          passwordProtected: false,
          importedFrom: null,
          draftedByAgent: false,
        }}
        variant={mode}
      />
    </EditingContext.Provider>
  );
}

/* Keeping the main whole ------------------------------------------------------ */

type Nodes = ReturnType<ReturnType<typeof useEditor>["query"]["getNodes"]>;

/** The canvas's layers and how they nest, not their settings. */
function shapeOf(nodes: Nodes): string {
  return Object.keys(nodes)
    .sort()
    .map((id) => {
      const data = nodes[id]?.data;
      return data
        ? `${id}:${data.name}:${data.nodes.join(",")}:${Object.values(data.linkedNodes ?? {}).join(",")}`
        : id;
    })
    .join("|");
}

/**
 * Undoes a change the component can't keep, with why: on Default, a second
 * top-level layer, a block it can't hold, or an instance of a component
 * that holds it (or nests too deep); on a variant, any added, moved or
 * removed layer.
 */
function TreeGuard({
  base,
  variant,
  componentId,
}: {
  base: RefObject<Tree | null>;
  variant: ComponentVariant | null;
  componentId: string;
}) {
  const { actions, query, shape } = useEditor((state) => ({
    shape: shapeOf(state.nodes),
  }));
  useEffect(() => {
    if (!shape) return;
    const tree = JSON.parse(query.serialize()) as Tree;
    if (!tree.ROOT) return;
    let issue: string | null = null;
    if (variant) {
      if (!base.current) base.current = tree;
      else if (structureChanged(base.current, tree))
        issue = `${variant.name} is a variant: it changes settings, not layers. Open Default to add, move or remove layers.`;
    } else {
      const found = componentTreeIssue(tree);
      if (found) {
        const main = mainLayerOf(tree);
        issue =
          (tree.ROOT.nodes.length ?? 0) > 1 && main
            ? `A component is one layer with what's inside it. Put new layers inside ${mainLayerName(tree[main])}.`
            : `${found}.`;
      } else {
        const nested = holdIssue(componentId, [], componentIdsIn(tree));
        if (nested) issue = `${nested}.`;
      }
    }
    if (!issue) return;
    if (query.history.canUndo()) actions.history.undo();
    toast.error(issue, { id: "layers" });
  }, [shape, query, actions, base, variant, componentId]);
  return null;
}

function VariantInsertNote() {
  const { variant, open } = useEditing();
  const chrome = useVariantChrome();
  return (
    <div className="grid gap-2.5 px-2.5 pt-2.5">
      <p className="text-(--fr-text-muted) leading-[1.6]">
        {variant?.name} is a variant: it changes the main's settings, not its
        layers. Open Default to add blocks, and every variant gets them.
      </p>
      <Button
        variant="secondary"
        onClick={async () => {
          await chrome.save().catch(() => undefined);
          open(null);
        }}
      >
        Open Default
      </Button>
    </div>
  );
}

/* The variants bar ------------------------------------------------------------ */

const variantIdFor = () =>
  `v${crypto.randomUUID().replaceAll("-", "").slice(0, 10)}`;

/** How many instances show each variant, on how many pages. */
function variantUse(component: KnownComponent, variantId: string) {
  let instances = 0;
  let pages = 0;
  for (const page of component.usage) {
    const count = page.variants[variantId] ?? 0;
    instances += count;
    if (count > 0) pages++;
  }
  return { instances, pages };
}

function VariantsBar() {
  const {
    component,
    variant,
    writes,
    open,
    renaming,
    rename: setRenaming,
  } = useEditing();
  const chrome = useVariantChrome();
  const failed = useFailed();
  const [deleting, setDeleting] = useState<ComponentVariant | null>(null);
  const [usage, setUsage] = useState<string | null>(null);
  const variants = component.variants;
  const go = async (next: string | null) => {
    if (next === (variant?.id ?? null)) return;
    await chrome.save().catch(() => undefined);
    open(next);
  };
  const add = async (from?: ComponentVariant) => {
    if (variants.length >= componentLimits.variants) {
      toast.error(
        `A component can have up to ${componentLimits.variants} variants.`,
        { id: "component" },
      );
      return;
    }
    const id = variantIdFor();
    await chrome.save().catch(() => undefined);
    try {
      await writes.write((now) => {
        const taken = [{ name: "Default" }, ...now.variants];
        const copied = from && now.variants.find((each) => each.id === from.id);
        return {
          variant: {
            id,
            name: freeName(from ? `${from.name} copy` : "Variant", taken),
            overrides: copied?.overrides ?? from?.overrides ?? [],
            draft: copied?.draft ?? from?.draft ?? false,
          },
        };
      });
    } catch (cause) {
      failed(cause);
      return;
    }
    open(id);
    setRenaming(id);
  };
  // One variant's change at a time, so it never rewrites another's (a
  // publish elsewhere may have made one ready since this tab loaded).
  const change = (
    patch: (now: SiteComponent) => ComponentVariantPatch | null,
  ) =>
    writes
      .write((now) => {
        const variant = patch(now);
        if (!variant)
          throw new Error(
            "This variant was deleted elsewhere. Reload to see the component as it is.",
          );
        return { variant };
      })
      .catch(failed);
  const move = (id: string, by: -1 | 1) =>
    change((now) => {
      const from = now.variants.findIndex((each) => each.id === id);
      return from < 0 ? null : { id, index: Math.max(0, from + by) };
    });

  const shownId = variant?.id ?? null;
  const use = variant ? variantUse(component, variant.id) : null;
  return (
    <div
      role="toolbar"
      aria-label="Variants"
      className="flex h-10 shrink-0 items-center gap-1 border-border border-b bg-panel px-2.5"
    >
      <span className="mr-1 shrink-0 text-(--fr-text-muted) max-md:hidden">
        Variants
      </span>
      <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto py-1">
        <Chip
          name="Default"
          active={shownId === null}
          hint="The main: every instance starts from it, and every variant from it"
          onOpen={() => void go(null)}
        />
        {variants.map((each, index) =>
          renaming === each.id ? (
            <RenameChip
              key={each.id}
              name={each.name}
              issue={(name) => variantNameIssue(name, variants, each.id)}
              onDone={(name) => {
                setRenaming(null);
                if (name !== null && name.trim() !== each.name)
                  void change(() => ({ id: each.id, name: name.trim() }));
              }}
            />
          ) : (
            <Chip
              key={each.id}
              name={each.name}
              draft={each.draft}
              active={shownId === each.id}
              hint={each.note}
              onOpen={() => void go(each.id)}
              onRename={() => setRenaming(each.id)}
              menu={
                <>
                  <DropdownMenuItem onSelect={() => setRenaming(each.id)}>
                    <Pencil />
                    Rename
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => void add(each)}>
                    <Copy />
                    Duplicate
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    disabled={index === 0}
                    onSelect={() => void move(each.id, -1)}
                  >
                    <ArrowLeft />
                    Move left
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    disabled={index === variants.length - 1}
                    onSelect={() => void move(each.id, 1)}
                  >
                    <ArrowRight />
                    Move right
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    // What the label says, whatever the server has now.
                    onSelect={() =>
                      void change(() => ({ id: each.id, draft: !each.draft }))
                    }
                  >
                    <Eye />
                    {each.draft ? "Mark as ready" : "Mark as draft"}
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    variant="destructive"
                    onSelect={() => setDeleting(each)}
                  >
                    <Trash2 />
                    Delete
                  </DropdownMenuItem>
                </>
              }
            />
          ),
        )}
        <Tooltip content="Add a variant: the main with other settings">
          <Button
            variant="ghost"
            size="sm"
            className="shrink-0 gap-1 px-2 text-(--fr-text-muted)"
            onClick={() => void add()}
          >
            <Plus className="size-3" />
            <span className="max-md:sr-only">Add variant</span>
          </Button>
        </Tooltip>
      </div>
      <StatesSwitch />
      {variant && use && use.instances > 0 ? (
        <Tooltip content="Where it's used">
          <button
            type="button"
            onClick={() => setUsage(variant.id)}
            className="shrink-0 truncate rounded-sm text-(--fr-text-muted) outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring max-lg:hidden"
          >
            {`Shown by ${plural(use.instances, "instance")} on ${plural(use.pages, "page")}`}
          </button>
        </Tooltip>
      ) : (
        <span className="shrink-0 truncate text-(--fr-text-muted) max-lg:hidden">
          {variant
            ? "No instance shows it yet"
            : "Changes here show on every instance"}
        </span>
      )}
      {usage !== null && (
        <ComponentUsage variant={usage} onClose={() => setUsage(null)} />
      )}
      <DeleteVariant
        variant={deleting}
        onClose={() => setDeleting(null)}
        onDelete={async (gone) => {
          setDeleting(null);
          if (shownId === gone.id) {
            await chrome.save().catch(() => undefined);
            open(null);
          }
          await change(() => ({ id: gone.id, remove: true }));
        }}
      />
    </div>
  );
}

const stateNames: Record<EditState, string> = {
  default: "Rest",
  hover: "Hover",
  pressed: "Pressed",
};

/**
 * The component's state (PRD 78, part B), when its states play as a whole:
 * Rest, Hover or Pressed, drawn on every layer and shared with the Style
 * panel, so a selected layer's styles are set for that state. Switching
 * plays each layer's transition.
 */
function StatesSwitch() {
  const { state, setState, whole } = useStyleState();
  if (!whole) return null;
  return (
    <Tooltip content="Preview and edit the component's Hover and Pressed: select a layer, then change its styles">
      <Segmented
        type="single"
        aria-label="Component state"
        value={state}
        onValueChange={(next) => next && setState(next as EditState)}
        className="w-auto shrink-0"
      >
        {(["default", ...styleStates] as const).map((each) => (
          <SegmentedItem key={each} value={each} className="px-2.5 text-[11px]">
            {stateNames[each]}
          </SegmentedItem>
        ))}
      </Segmented>
    </Tooltip>
  );
}

/** Where it's used, from the component's editor: Show saves, then opens the page. */
function ComponentUsage({
  variant = allInstances,
  onClose,
}: {
  variant?: string;
  onClose: () => void;
}) {
  const { component, page, leave, openComponent } = useEditing();
  const chrome = useVariantChrome();
  return (
    <UsageDialog
      component={component}
      pageId={page.id}
      variant={variant}
      onClose={onClose}
      onShow={async (pageId, node) => {
        onClose();
        await chrome.save().catch(() => undefined);
        await leave(pageId, node);
      }}
      onOpen={async (id) => {
        onClose();
        await chrome.save().catch(() => undefined);
        await openComponent(id);
      }}
    />
  );
}

function Chip({
  name,
  draft = false,
  active,
  hint,
  onOpen,
  onRename,
  menu,
}: {
  name: string;
  draft?: boolean;
  active: boolean;
  hint?: string;
  onOpen: () => void;
  onRename?: () => void;
  menu?: ReactNode;
}) {
  const button = (
    <button
      type="button"
      aria-pressed={active}
      onClick={onOpen}
      onDoubleClick={onRename}
      className={cn(
        "flex h-7 max-w-48 shrink-0 items-center gap-1.5 rounded-md px-2.5 outline-none focus-visible:ring-2 focus-visible:ring-ring",
        menu && "pr-1.5",
        active
          ? "bg-(--fr-component)/10 text-(--fr-component)"
          : "text-(--fr-text-muted) hover:bg-button hover:text-foreground",
      )}
    >
      <span className="truncate">{name}</span>
      {draft && (
        <span className="shrink-0 rounded-sm bg-warning/15 px-1 text-[10px] text-warning">
          Draft
        </span>
      )}
    </button>
  );
  const tip = draft
    ? `A draft: live pages show Default instead until it's published.${hint ? ` ${hint}` : ""}`
    : hint;
  return (
    <span className="flex shrink-0 items-center">
      {tip ? <Tooltip content={tip}>{button}</Tooltip> : button}
      {menu && active && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label={`${name} options`}
              className="-ml-1 flex size-7 items-center justify-center rounded-md text-(--fr-component) outline-none hover:bg-(--fr-component)/10 focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ChevronDown className="size-3" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">{menu}</DropdownMenuContent>
        </DropdownMenu>
      )}
    </span>
  );
}

function RenameChip({
  name,
  issue,
  onDone,
}: {
  name: string;
  issue: (name: string) => string | null;
  onDone: (name: string | null) => void;
}) {
  const [value, setValue] = useState(name);
  const problem = value === name ? null : issue(value);
  const commit = () => {
    if (problem) {
      toast.error(problem, { id: "component" });
      return false;
    }
    onDone(value);
    return true;
  };
  return (
    <Input
      autoFocus
      aria-label="Variant name"
      aria-invalid={problem ? true : undefined}
      value={value}
      maxLength={componentLimits.name}
      spellCheck={false}
      onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => setValue(event.target.value)}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          commit();
        } else if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          onDone(null);
        }
      }}
      onBlur={() => {
        if (!commit()) onDone(null);
      }}
      style={{ width: `${Math.max(value.length, 6) + 3}ch` }}
      className="h-7 max-w-48 shrink-0"
    />
  );
}

function DeleteVariant({
  variant,
  onClose,
  onDelete,
}: {
  variant: ComponentVariant | null;
  onClose: () => void;
  onDelete: (variant: ComponentVariant) => Promise<void> | void;
}) {
  const { component } = useEditing();
  const use = variant ? variantUse(component, variant.id) : null;
  return (
    <AlertDialog
      open={variant !== null}
      onOpenChange={(opened) => {
        if (!opened) onClose();
      }}
    >
      <AlertDialogContent>
        <AlertDialogTitle>Delete {variant?.name}?</AlertDialogTitle>
        <AlertDialogDescription>
          {use && use.instances > 0
            ? `${plural(use.instances, "instance")} on ${plural(use.pages, "page")} ${use.instances === 1 ? "shows" : "show"} it. ${use.instances === 1 ? "It shows" : "They show"} Default instead, on live pages once you publish ${component.name}.`
            : "No instance shows it, so no page changes."}
        </AlertDialogDescription>
        <div className="flex justify-end gap-2.5">
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            onClick={() => {
              if (variant) void onDelete(variant);
            }}
          >
            Delete variant
          </AlertDialogAction>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/* History and Publish ------------------------------------------------------- */

function ComponentActions() {
  const { component } = useEditing();
  const chrome = useVariantChrome();
  const [history, setHistory] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const drafts = component.variants.filter((each) => each.draft);
  const upToDate =
    !component.hasUnpublishedChanges && drafts.length === 0 && chrome.saved;
  return (
    <>
      <Tooltip content="History">
        <Button
          variant="ghost"
          size="icon"
          aria-label="Component history"
          onClick={() => setHistory(true)}
        >
          <History />
        </Button>
      </Tooltip>
      <Tooltip
        content={
          upToDate
            ? "Live pages show it as it is"
            : "Put the main and its variants on the live pages that use it"
        }
      >
        <Button
          aria-disabled={upToDate || undefined}
          className={upToDate ? "cursor-default opacity-50" : undefined}
          onClick={() => {
            if (!upToDate) setPublishing(true);
          }}
        >
          {upToDate ? "Published" : "Publish"}
        </Button>
      </Tooltip>
      {publishing && <PublishDialog onClose={() => setPublishing(false)} />}
      {history && <HistoryDialog onClose={() => setHistory(false)} />}
    </>
  );
}

function PublishDialog({ onClose }: { onClose: () => void }) {
  const { component, writes } = useEditing();
  const chrome = useVariantChrome();
  const queryClient = useQueryClient();
  const live = component.usage.filter((page) => page.live);
  const drafted = component.usage.length - live.length;
  // Components whose published copies hold it change where they're live.
  const holders = component.inside
    .filter((each) => each.live)
    .map((each) => each.name);
  // The components inside it go live only when they're published (part B2).
  const inner = [...componentIdsIn(component.tree)].flatMap((id) => {
    const each = knownComponent(id);
    return each ? [each] : [];
  });
  const unpublished = inner
    .filter((each) => !each.publishedAt)
    .map((each) => each.name);
  const changed = inner
    .filter((each) => each.publishedAt && each.hasUnpublishedChanges)
    .map((each) => each.name);
  const drafts = component.variants.filter((each) => each.draft);
  const [chosen, setChosen] = useState<string[]>([]);
  // Draft forms its layers show go live with it unless unticked (PRD 88).
  const formList = useQuery(formsOptions);
  const draftForms = useMemo(() => {
    const ids = formIdsIn([component.tree]);
    return (formList.data?.forms ?? []).filter(
      (form) => ids.has(form.id) && form.status === "draft",
    );
  }, [component.tree, formList.data]);
  const [unticked, setUnticked] = useState<ReadonlySet<string>>(new Set());
  const forms = draftForms
    .filter((form) => !unticked.has(form.id))
    .map((form) => form.id);
  // Props and variant settings of layers no longer in the main go now.
  const dropped = tidyComponent(component).dropped;
  // Started split tests and live pages' audiences show it too.
  const also = elsewhereWords(component.elsewhere);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const publish = async () => {
    setPending(true);
    setError(null);
    try {
      await chrome.save();
      const saved = await writes.run(() =>
        publishComponent(queryClient, component.id, chosen, forms),
      );
      writes.adopt(saved);
      onClose();
      toast.success(
        live.length > 0
          ? `${component.name} is live on ${plural(live.length, "page")}`
          : `${component.name} is published`,
        { id: "component" },
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "It didn't publish.");
    } finally {
      setPending(false);
    }
  };
  return (
    <Dialog
      open
      onOpenChange={(opened) => {
        if (!opened && !pending) onClose();
      }}
    >
      <DialogContent className="w-[min(460px,calc(100%-32px))] gap-4">
        <div className="grid gap-1">
          <DialogTitle>Publish {component.name}</DialogTitle>
          <DialogDescription>
            {live.length > 0
              ? `Updates ${plural(live.length, "live page")} to show it as it is now.`
              : also
                ? "No live page has it on it."
                : "No live page shows it yet, so nothing on the site changes now. Pages that use it show this once they're published."}
            {drafted > 0 &&
              ` ${plural(drafted, "more page")} ${drafted === 1 ? "uses" : "use"} it in ${drafted === 1 ? "its draft" : "their drafts"}.`}
            {also &&
              ` It's also in ${also}: the ones visitors see change now too.`}
            {holders.length > 0 &&
              ` ${listOf(holders)} ${holders.length === 1 ? "holds" : "hold"} it too: wherever ${holders.length === 1 ? "that's" : "they're"} live, it changes now.`}
            {unpublished.length > 0 &&
              ` ${listOf(unpublished)}, inside it, ${unpublished.length === 1 ? "isn't" : "aren't"} published yet: live, ${unpublished.length === 1 ? "it's" : "they're"} left out until ${unpublished.length === 1 ? "it is" : "they are"}.`}
            {changed.length > 0 &&
              ` ${listOf(changed)}, inside it, ${changed.length === 1 ? "has" : "have"} unpublished changes: live, ${changed.length === 1 ? "it shows" : "they show"} as last published.`}
          </DialogDescription>
        </div>
        {live.length > 0 && (
          <ul
            aria-label="Live pages it updates"
            className="grid max-h-48 gap-1 overflow-y-auto"
          >
            {live.map((page) => (
              <li
                key={page.id}
                className="flex items-center gap-2 rounded-md bg-(--fr-input) px-2.5 py-1.5"
              >
                <FileText className="size-3 shrink-0 text-(--fr-text-muted)" />
                <span className="min-w-0 flex-1 truncate text-foreground">
                  {page.title}
                </span>
                <span className="shrink-0 truncate text-(--fr-text-muted)">
                  {page.path ?? "Every page"}
                </span>
              </li>
            ))}
          </ul>
        )}
        {drafts.length > 0 && (
          <fieldset className="grid gap-2">
            <legend className="pb-1.5 font-[550] text-foreground">
              Draft variants
            </legend>
            <p className="-mt-1 text-(--fr-text-muted) leading-[1.5]">
              Live pages show Default instead of these. Tick one to publish it
              too.
            </p>
            {drafts.map((each) => {
              const use = variantUse(component, each.id);
              return (
                <CheckboxField
                  key={each.id}
                  label={each.name}
                  description={
                    [
                      each.note,
                      use.instances > 0
                        ? `${plural(use.instances, "instance")} show it`
                        : null,
                    ]
                      .filter(Boolean)
                      .join(" · ") || undefined
                  }
                  checked={chosen.includes(each.id)}
                  onCheckedChange={(on) =>
                    setChosen((before) =>
                      on
                        ? [...before, each.id]
                        : before.filter((id) => id !== each.id),
                    )
                  }
                />
              );
            })}
          </fieldset>
        )}
        {draftForms.length > 0 && (
          <fieldset className="grid gap-2">
            <legend className="pb-1.5 font-[550] text-foreground">
              Draft forms
            </legend>
            <p className="-mt-1 text-(--fr-text-muted) leading-[1.5]">
              It shows these forms, which can't take answers until they're
              published. Ticked ones go live with it.
            </p>
            {draftForms.map((form) => (
              <CheckboxField
                key={form.id}
                label={form.name}
                checked={!unticked.has(form.id)}
                onCheckedChange={(on) =>
                  setUnticked((before) => {
                    const next = new Set(before);
                    if (on) next.delete(form.id);
                    else next.add(form.id);
                    return next;
                  })
                }
              />
            ))}
          </fieldset>
        )}
        {dropped > 0 && (
          <p className="text-(--fr-text-muted) leading-[1.5]">
            {plural(
              dropped,
              "prop or variant setting",
              "props or variant settings",
            )}{" "}
            {dropped === 1 ? "is" : "are"} for a layer that was removed, and{" "}
            {dropped === 1 ? "goes" : "go"} with this publish.
          </p>
        )}
        {error && <Feedback error={error} />}
        <DialogFooter>
          <Button variant="secondary" disabled={pending} onClick={onClose}>
            Cancel
          </Button>
          <Button loading={pending} onClick={() => void publish()}>
            {live.length > 0
              ? `Update ${plural(live.length, "live page")}`
              : "Publish"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function HistoryDialog({ onClose }: { onClose: () => void }) {
  const { component, writes } = useEditing();
  const chrome = useVariantChrome();
  const queryClient = useQueryClient();
  const versions = useQuery(componentVersionsOptions(component.id));
  const list = versions.data?.versions ?? [];
  const [picked, setPicked] = useState<string | null>(null);
  const selected = picked ?? list[0]?.id ?? null;
  const version = useQuery({
    ...componentVersionOptions(component.id, selected ?? ""),
    enabled: selected !== null,
  });
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const summary = list.find((each) => each.id === selected);
  const restore = async () => {
    if (!summary) return;
    setPending(true);
    setError(null);
    try {
      // What's typed is saved first, so nothing lands on top of the restore.
      await chrome.save().catch(() => undefined);
      const saved = await writes.run(() =>
        restoreComponentVersion(queryClient, component.id, summary.id),
      );
      writes.adopt(saved);
      await chrome.reload();
      onClose();
      toast.success(`Version ${summary.number} is the draft again`, {
        id: "component",
        description: "Live pages change when you publish it.",
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "It didn't restore.");
    } finally {
      setPending(false);
    }
  };
  return (
    <Dialog
      open
      onOpenChange={(opened) => {
        if (!opened && !pending) onClose();
      }}
    >
      <DialogContent className="w-[min(720px,calc(100%-32px))] gap-0 overflow-hidden p-0">
        <header className="flex h-12 items-center gap-2 border-border border-b pr-12 pl-3">
          <History className="size-3.5 shrink-0 text-muted-foreground" />
          <DialogTitle className="shrink-0">History</DialogTitle>
          <DialogDescription className="min-w-0 truncate text-(--fr-text-muted)">
            {component.name}'s publishes. A restore changes the draft, not the
            site, and pages restored from their own history show it as it is
            now.
          </DialogDescription>
        </header>
        {versions.isPending ? (
          <div className="grid h-72 place-content-center text-(--fr-text-muted)">
            Loading versions…
          </div>
        ) : versions.isError ? (
          <div className="grid h-72 place-content-center p-6 text-center">
            <QueryError
              error={versions.error}
              retry={() => versions.refetch()}
            />
          </div>
        ) : list.length === 0 ? (
          <div className="grid h-72 place-content-center justify-items-center gap-1.5 p-6 text-center">
            <History className="mb-1 size-5 text-(--fr-text-muted)" />
            <p className="font-[550] text-foreground">No versions yet</p>
            <p className="max-w-[340px] text-muted-foreground leading-[1.6]">
              Each time you publish {component.name}, it's kept here as a
              version you can put back in the draft.
            </p>
          </div>
        ) : (
          <div className="flex h-[min(420px,70vh)] max-sm:flex-col">
            <ul
              aria-label="Versions"
              className="w-56 shrink-0 overflow-y-auto border-border border-r p-1.5 max-sm:h-32 max-sm:w-full max-sm:border-r-0 max-sm:border-b"
            >
              {list.map((each, index) => (
                <li key={each.id}>
                  <button
                    type="button"
                    aria-pressed={each.id === selected}
                    onClick={() => {
                      setPicked(each.id);
                      setConfirming(false);
                    }}
                    className={cn(
                      "grid w-full gap-0.5 rounded-md px-2 py-1.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      each.id === selected ? "bg-button" : "hover:bg-button/60",
                    )}
                  >
                    <span className="flex items-center gap-1.5">
                      <span className="font-[550] text-foreground">
                        Version {each.number}
                      </span>
                      {index === 0 && <Badge variant="success">Live</Badge>}
                    </span>
                    <span className="truncate text-(--fr-text-muted)">
                      {relativeTime(each.createdAt)}
                      {each.publishedBy ? ` · ${each.publishedBy}` : ""}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <div className="flex min-h-0 min-w-0 flex-1 flex-col">
              <div className="min-h-0 flex-1 bg-canvas p-4">
                {version.data ? (
                  <Thumbnail component={version.data} className="h-full" />
                ) : (
                  <div className="h-full rounded-md border border-border bg-white" />
                )}
              </div>
              <div className="flex min-h-12 flex-wrap items-center justify-end gap-2 border-border border-t px-3 py-2">
                {error && (
                  <span className="mr-auto">
                    <Feedback error={error} />
                  </span>
                )}
                {confirming && summary ? (
                  <>
                    <span className="mr-auto text-(--fr-text-muted)">
                      Replace the draft with version {summary.number}? Changes
                      since the last publish go.
                    </span>
                    <Button
                      variant="secondary"
                      disabled={pending}
                      onClick={() => setConfirming(false)}
                    >
                      Cancel
                    </Button>
                    <Button loading={pending} onClick={() => void restore()}>
                      Restore
                    </Button>
                  </>
                ) : (
                  <Button
                    variant="secondary"
                    disabled={!summary || !version.data}
                    onClick={() => setConfirming(true)}
                  >
                    <RotateCcw />
                    Restore version {summary?.number}
                  </Button>
                )}
              </div>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

/* The component's panel ------------------------------------------------------- */

const kindIcons = {
  text: Type,
  richtext: Type,
  image: ImageIcon,
  link: Link2,
  colour: Palette,
  toggle: Eye,
  option: List,
} satisfies Record<ComponentProp["kind"], unknown>;

function ComponentSettings() {
  const { component, variant, page, writes, leave, openComponent, deleting } =
    useEditing();
  const chrome = useVariantChrome();
  const failed = useFailed();
  const queryClient = useQueryClient();
  const { actions, states } = useEditor((state) => ({
    states: wholeStates(state.nodes),
  }));
  const [usage, setUsage] = useState(false);
  const [name, setName] = useState(component.name);
  const [nameError, setNameError] = useState<string | null>(null);
  useEffect(() => setName(component.name), [component.name]);
  const rename = async () => {
    const next = name.trim();
    if (next === component.name) return;
    if (!next) {
      setNameError("Name the component");
      return;
    }
    try {
      await writes.write({ name: next });
      setNameError(null);
    } catch (cause) {
      // A stale draft offers a reload; a taken name says so here.
      if (cause instanceof ApiError && cause.code === "CONFLICT") failed(cause);
      else setNameError(cause instanceof Error ? cause.message : "Not renamed");
    }
  };
  const tree = component.tree;
  // A prop whose layer was removed comes back with an undo, or goes when
  // the component is published.
  const active = activeProps(component);
  const waiting = component.props.length - active.length;
  const instances = component.usage.reduce(
    (sum, each) => sum + each.instances,
    0,
  );
  const remove = async () => {
    deleting.current = true;
    try {
      await chrome.save().catch(() => undefined);
      const deleted = await deleteComponent(queryClient, component.id);
      // The page's draft changed on the server: it opens as it is now.
      await queryClient.fetchQuery({ ...pageOptions(page.id), staleTime: 0 });
      await leave();
      const titles = deleted.pages.map((each) => each.title);
      const also = elsewhereWords(deleted.elsewhere);
      const inside = deleted.inside.map((each) => each.name);
      toast.success(`Deleted ${component.name}`, {
        id: "component",
        description: `${
          deleted.instances > 0
            ? `${plural(deleted.instances, "instance")} became plain layers on ${titles.length > 3 ? `${titles.slice(0, 3).join(", ")} and ${titles.length - 3} more` : titles.join(", ")}.`
            : "No page used it."
        }${also ? ` Its instances in ${also} did too.` : ""}${
          inside.length > 0
            ? ` So did its instances inside ${listOf(inside)}.`
            : ""
        }`,
      });
    } catch (cause) {
      deleting.current = false;
      failed(cause);
    }
  };
  return (
    <>
      <PanelSection title="Details">
        <PropertyRow label="Name" htmlFor="component-name">
          <Input
            id="component-name"
            aria-invalid={nameError ? true : undefined}
            value={name}
            maxLength={componentLimits.name}
            spellCheck={false}
            onChange={(event) => {
              setName(event.target.value);
              setNameError(null);
            }}
            onBlur={() => void rename()}
            onKeyDown={(event) => {
              if (event.key === "Enter") event.currentTarget.blur();
              if (event.key === "Escape") {
                setName(component.name);
                setNameError(null);
              }
            }}
          />
        </PropertyRow>
        {nameError && (
          <div className="px-2.5 pb-1">
            <Feedback error={nameError} />
          </div>
        )}
        <Note>
          {variant
            ? `You're editing ${variant.name}: what you change is saved as its overrides, for the instances that show it.`
            : "You're editing the main: what you change shows on every instance, and every variant builds on it."}{" "}
          {component.hasUnpublishedChanges
            ? "Live pages change when you publish it."
            : ""}
        </Note>
      </PanelSection>
      <PanelSection title="Props">
        {active.length === 0 ? (
          <p className="px-2.5 text-(--fr-text-muted) leading-[1.6]">
            No props yet. Select a layer inside, then expose its text, image,
            link or colour under Props, for each instance to set.
          </p>
        ) : (
          <ul className="grid gap-0.5 px-1.25">
            {active.map((prop) => (
              <PropRow
                key={prop.key}
                prop={prop}
                layer={mainLayerName(tree[prop.layer])}
                onSelect={() => actions.selectNode(prop.layer)}
                onRename={(label) =>
                  writes
                    .write((now) => ({
                      props: now.props.map((each) =>
                        each.key === prop.key ? { ...each, label } : each,
                      ),
                    }))
                    .catch(failed)
                }
                onRemove={() =>
                  writes
                    .write((now) => ({
                      props: now.props.filter((each) => each.key !== prop.key),
                    }))
                    .catch(failed)
                }
              />
            ))}
          </ul>
        )}
        {waiting > 0 && (
          <Note>
            {plural(waiting, "prop")} {waiting === 1 ? "sets" : "set"} a layer
            that was removed. Undo the removal to keep{" "}
            {waiting === 1 ? "it" : "them"}, or{" "}
            {waiting === 1 ? "it goes" : "they go"} when you publish.
          </Note>
        )}
      </PanelSection>
      <PanelSection title="States">
        <PropertyRow label="Play" htmlFor="component-states">
          <Select
            value={states.whole ? "whole" : "layers"}
            disabled={variant !== null || !states.can}
            onValueChange={(next) =>
              actions.setCustom(
                ROOT_NODE,
                (custom: Record<string, unknown>) => {
                  if (next === "whole") custom.states = "whole";
                  else delete custom.states;
                },
              )
            }
          >
            <SelectTrigger id="component-states" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="whole">Whole component</SelectItem>
              <SelectItem value="layers">Each layer</SelectItem>
            </SelectContent>
          </Select>
        </PropertyRow>
        <Note>
          {!states.can
            ? "Its main is a site block, so each layer's Hover and Pressed play while that layer is hovered or pressed."
            : states.whole
              ? "Hovering or pressing an instance anywhere plays every layer's Hover or Pressed. Pick a state above the canvas, then select a layer and change its styles."
              : "Each layer's Hover and Pressed play while that layer is hovered or pressed, as on a page."}
          {variant && states.can
            ? " Change how they play on Default; a variant sets its own Hover and Pressed styles."
            : ""}
        </Note>
      </PanelSection>
      <PanelSection
        title="Used on"
        action={
          (component.usage.length > 0 || component.inside.length > 0) && (
            <Button
              variant="ghost"
              size="sm"
              className="mr-0.5"
              onClick={() => setUsage(true)}
            >
              See all
            </Button>
          )
        }
      >
        {component.usage.length === 0 && component.inside.length === 0 ? (
          <p className="px-2.5 text-(--fr-text-muted) leading-[1.6]">
            No page uses it yet. Add it from Insert → Components on any page.
          </p>
        ) : (
          <ul className="grid gap-0.5 px-1.25">
            {component.usage.map((each) => (
              <li key={each.id}>
                <button
                  type="button"
                  onClick={async () => {
                    await chrome.save().catch(() => undefined);
                    await leave(each.id);
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-1.25 py-1.5 text-left hover:bg-button"
                >
                  <FileText className="size-3 shrink-0 text-(--fr-text-muted)" />
                  <span className="min-w-0 flex-1 truncate text-foreground">
                    {each.id === page.id
                      ? `${each.title} (this page)`
                      : each.title}
                  </span>
                  <span className="shrink-0 text-(--fr-text-muted)">
                    {each.instances > 1 ? `×${each.instances}` : ""}
                  </span>
                  {each.live && (
                    <Tooltip content="Its live page shows it">
                      <span className="size-1.5 shrink-0 rounded-full bg-success" />
                    </Tooltip>
                  )}
                </button>
              </li>
            ))}
            {component.inside.map((each) => (
              <li key={each.id}>
                <button
                  type="button"
                  onClick={async () => {
                    await chrome.save().catch(() => undefined);
                    await openComponent(each.id);
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-1.25 py-1.5 text-left hover:bg-button"
                >
                  <ComponentIcon className="size-3 shrink-0 text-(--fr-component)" />
                  <span className="min-w-0 flex-1 truncate text-foreground">
                    {each.name}
                  </span>
                  <span className="shrink-0 text-(--fr-text-muted)">
                    {each.instances > 1 ? `×${each.instances}` : ""}
                  </span>
                  {each.live && (
                    <Tooltip content="Its published copy holds it">
                      <span className="size-1.5 shrink-0 rounded-full bg-success" />
                    </Tooltip>
                  )}
                </button>
              </li>
            ))}
          </ul>
        )}
      </PanelSection>
      <PanelSection title="Delete">
        <p className="px-2.5 pb-2 text-(--fr-text-muted) leading-[1.6]">
          Its instances become plain layers first, looking just as they do.
        </p>
        <div className="px-2.5">
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="danger" className="w-full">
                <Unlink />
                Detach all and delete
              </Button>
            </AlertDialogTrigger>
            <DeleteConfirm
              name={component.name}
              instances={instances}
              pages={component.usage.length}
              also={elsewhereWords(component.elsewhere)}
              inside={component.inside.map((each) => each.name)}
              onConfirm={() => void remove()}
            />
          </AlertDialog>
        </div>
      </PanelSection>
      {usage && <ComponentUsage onClose={() => setUsage(false)} />}
    </>
  );
}

function DeleteConfirm({
  name,
  instances,
  pages,
  also,
  inside,
  onConfirm,
}: {
  name: string;
  instances: number;
  pages: number;
  /** Where else it's used, in words ("1 draft split test"), or "". */
  also: string;
  /** The components that hold it, by name. */
  inside: string[];
  onConfirm: () => void;
}) {
  const detaches = instances > 0 || also !== "" || inside.length > 0;
  return (
    <AlertDialogContent>
      <AlertDialogTitle>Detach all and delete {name}?</AlertDialogTitle>
      <AlertDialogDescription>
        {instances > 0
          ? `Its ${plural(instances, "instance")} on ${plural(pages, "page")} become plain layers that look just as they do now, in drafts and on live pages.`
          : "No page uses it."}
        {also &&
          ` In ${also}, its instances become plain layers too: drafts as they look in the editor, what visitors see as it's live.`}
        {inside.length > 0 &&
          ` Inside ${listOf(inside)}, its instances become plain layers too, in drafts and published copies.`}{" "}
        {`${name} is deleted, with its variants and history. This can't be undone.`}
      </AlertDialogDescription>
      <div className="flex justify-end gap-2.5">
        <AlertDialogCancel>Cancel</AlertDialogCancel>
        <AlertDialogAction onClick={onConfirm}>
          {detaches ? "Detach all and delete" : "Delete"}
        </AlertDialogAction>
      </div>
    </AlertDialogContent>
  );
}

function PropRow({
  prop,
  layer,
  onSelect,
  onRename,
  onRemove,
}: {
  prop: ComponentProp;
  layer: string;
  onSelect: () => void;
  onRename: (label: string) => void;
  onRemove: () => void;
}) {
  const Icon = kindIcons[prop.kind];
  const [label, setLabel] = useState(prop.label);
  useEffect(() => setLabel(prop.label), [prop.label]);
  const commit = () => {
    const next = label.trim().slice(0, componentLimits.label);
    if (!next) setLabel(prop.label);
    else if (next !== prop.label) onRename(next);
  };
  return (
    <li className="group flex items-center gap-1.5 rounded-md px-1.25 py-1 hover:bg-button/60">
      <Tooltip content={`Select ${layer}`}>
        <button
          type="button"
          aria-label={`Select ${layer}, the layer ${prop.label} sets`}
          onClick={onSelect}
          className="flex size-6 shrink-0 items-center justify-center rounded-md bg-(--fr-component)/10 text-(--fr-component)"
        >
          <Icon className="size-3" />
        </button>
      </Tooltip>
      <span className="grid min-w-0 flex-1">
        <input
          aria-label={`${prop.label} prop's name`}
          value={label}
          maxLength={componentLimits.label}
          spellCheck={false}
          onChange={(event) => setLabel(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.currentTarget.blur();
            if (event.key === "Escape") {
              setLabel(prop.label);
              requestAnimationFrame(() => event.currentTarget?.blur());
            }
          }}
          className="min-w-0 truncate rounded-sm bg-transparent px-0.5 text-foreground outline-none focus:bg-(--fr-input) focus-visible:ring-1 focus-visible:ring-ring"
        />
        <span className="truncate px-0.5 text-(--fr-text-muted) text-[10px]">
          {layer}
        </span>
      </span>
      <Tooltip content="Remove the prop: instances show the main's value again">
        <button
          type="button"
          aria-label={`Remove the ${prop.label} prop`}
          onClick={onRemove}
          className="flex size-6 shrink-0 items-center justify-center rounded-md text-(--fr-text-muted) opacity-0 hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100"
        >
          <X className="size-3" />
        </button>
      </Tooltip>
    </li>
  );
}

/* A layer's settings as props --------------------------------------------- */

/** A prop's key from its label: "Button link" → buttonLink, never taken. */
function propKey(label: string, taken: readonly ComponentProp[]): string {
  const words = label
    .normalize("NFKD")
    .replace(/[^A-Za-z0-9 ]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  let key = words
    .map((word, index) =>
      index === 0
        ? word.toLowerCase()
        : word.charAt(0).toUpperCase() + word.slice(1).toLowerCase(),
    )
    .join("")
    .slice(0, 34);
  if (!/^[a-z]/.test(key)) key = `prop${key}`.slice(0, 34);
  const used = new Set(taken.map((each) => each.key));
  if (!used.has(key)) return key;
  for (let n = 2; ; n++) if (!used.has(`${key}${n}`)) return `${key}${n}`;
}

type EditorState = Parameters<Parameters<typeof useEditor>[0] & {}>[0];
type EditorQuery = Parameters<Parameters<typeof useEditor>[0] & {}>[1];

/** The one layer selected (not the page), with what it can expose. */
function selectedLayer(state: EditorState, query: EditorQuery) {
  const ids = [...state.events.selected];
  const [id] = ids;
  const node = id ? state.nodes[id] : undefined;
  if (ids.length !== 1 || !id || id === ROOT_NODE || !node) return null;
  return {
    id,
    name: layerLabel(node.data, state.nodes).name,
    given: givenName(node.data),
    settings: layerSettings(
      query.node(id).toSerializedNode() as unknown as TreeNode,
    ),
  };
}

function ExposeProps() {
  const { component, writes } = useEditing();
  const failed = useFailed();
  const { actions, selected } = useEditor((state, query) => ({
    selected: selectedLayer(state, query),
  }));
  const layer = selected;
  if (!layer) return null;
  const exposed = (setting: ExposableSetting) =>
    component.props.find(
      (prop) => prop.layer === layer.id && prop.prop === setting.prop,
    );
  const expose = (setting: ExposableSetting, index: number) => {
    if (component.props.length >= componentLimits.props) {
      // Props of removed layers count until a publish drops them (an undo
      // brings them back till then), so say so when they're why it's full.
      const waiting = component.props.length - activeProps(component).length;
      toast.error(
        `A component can have up to ${componentLimits.props} props.`,
        {
          id: "component",
          ...(waiting > 0
            ? {
                description: `${plural(waiting, "prop")} ${waiting === 1 ? "belongs" : "belong"} to layers that were removed; publish to drop ${waiting === 1 ? "it" : "them"}.`,
              }
            : {}),
        },
      );
      return;
    }
    const label = (
      index === 0
        ? layer.given
        : `${layer.given} ${setting.label.toLowerCase()}`
    ).slice(0, componentLimits.label);
    void writes
      .write((now) => ({
        props: [
          ...now.props,
          {
            key: propKey(label, now.props),
            label,
            kind: setting.kind,
            layer: layer.id,
            prop: setting.prop,
            ...(setting.options ? { options: setting.options } : {}),
          },
        ],
      }))
      .catch(failed);
  };
  const unexpose = (key: string) =>
    void writes
      .write((now) => ({
        props: now.props.filter((prop) => prop.key !== key),
      }))
      .catch(failed);
  return (
    <PanelSection title="Props">
      <p className="px-2.5 pb-1.5 text-(--fr-text-muted) leading-[1.5]">
        Expose a setting of {layer.name} as a prop, and each instance sets it as
        a plain field.
      </p>
      <ul className="grid gap-0.5 px-1.25">
        {layer.settings.map((setting, index) => {
          const prop = exposed(setting);
          const Icon = kindIcons[setting.kind];
          return (
            <li
              key={setting.prop}
              className="flex min-h-8 items-center gap-1.5 rounded-md px-1.25"
            >
              <Icon
                aria-hidden
                className={cn(
                  "size-3 shrink-0",
                  prop ? "text-(--fr-component)" : "text-(--fr-text-muted)",
                )}
              />
              <span className="min-w-0 flex-1 truncate">
                {setting.label}
                {prop && (
                  <span className="text-(--fr-text-muted)">
                    {" "}
                    → {prop.label}
                  </span>
                )}
              </span>
              {prop ? (
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`Stop exposing ${setting.label} as ${prop.label}`}
                  onClick={() => unexpose(prop.key)}
                >
                  Remove
                </Button>
              ) : (
                <Button
                  variant="secondary"
                  size="sm"
                  aria-label={`Expose ${setting.label} as a prop`}
                  onClick={() => expose(setting, index)}
                >
                  <Plus />
                  Expose
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      {component.props.some((prop) => prop.layer === layer.id) && (
        <Note>
          Its props are named in the component's settings.{" "}
          <InlineButton onClick={() => actions.selectNode()}>
            Rename them
          </InlineButton>
        </Note>
      )}
    </PanelSection>
  );
}
