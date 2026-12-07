/*
 * Reusable components (PRD 78) in the page editor: making one from the
 * selection (⌥⌘K), detaching an instance back into plain layers (⌥⌘B),
 * opening a component's main to edit it, and placing one from the Insert
 * panel. Making one and detaching one are each a single undo step, with
 * the same checks and toasts as the other layer actions. The canvas's
 * instances draw from the components this loads.
 */
import { type Node, type NodeTree, ROOT_NODE, useEditor } from "@craftjs/core";
import {
  type ComponentInstance as ComponentInstanceProps,
  type ComponentList,
  componentIdsIn,
  componentInstanceBlock,
  componentLimits,
  componentTreeFrom,
  componentTreeIssue,
  freeName,
  instanceLayers,
  newInstanceProps,
  type PageContent,
  type SiteComponent,
  swapInstance,
  tidyComponent,
  variantsShownIn,
} from "@repo/contracts";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  Feedback,
  Input,
  toast,
} from "@repo/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import {
  type ReactNode,
  type RefObject,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { plural } from "../../experiments/queries";
import { listOf } from "../../organisations/invite";
import {
  ComponentInstance,
  EditorComponents,
  type EditorComponentsValue,
} from "../../site/component-instance";
import { freshIds } from "../clipboard";
import { useContentOnly } from "../content-mode";
import { layerLabel } from "../icons";
import { pageLevel, useInsertBlock } from "../insert";
import { type LayerTools, nodeTree, revealLayer } from "../layer-actions";
import {
  isLinked,
  lockedAt,
  type Tree,
  tidySelection,
  treeOf,
} from "../layer-ops";
import { patchEditorSearch } from "../search";
import { shortcutText } from "../shortcuts";
import {
  holdIssue,
  type KnownComponent,
  knownComponent,
  mainBlockOf,
  newComponentIssue,
  withKnownNested,
} from "./known";
import {
  componentsKey,
  componentsOptions,
  createComponent,
  deleteComponent,
} from "./queries";
import {
  type ComponentAbilities,
  type ComponentTools,
  ComponentToolsContext,
} from "./tools";

/** The tools, and the name dialog's making of a component. */
type PageComponentTools = ComponentTools & {
  make: (ids: string[], name: string) => Promise<SiteComponent | null>;
};

const say = (message: string) => toast.error(message, { id: "layers" });

/** A layer's width on the canvas, in the page's pixels, whatever the zoom. */
function drawnWidth(dom: HTMLElement | null) {
  const frame = dom?.closest<HTMLElement>(".page-editor-frame");
  const page = frame ? Number.parseFloat(frame.style.width) : Number.NaN;
  if (!dom || !frame || !page) return undefined;
  const width =
    (dom.getBoundingClientRect().width / frame.getBoundingClientRect().width) *
    page;
  return width >= 1 ? Math.round(width) : undefined;
}

type Naming = { ids: string[]; suggested: string };

/**
 * A component's own canvas (part B2): the component, and the variant shown
 * by name (null on Default). What would hold it can't go here, and a
 * variant changes settings only.
 */
export type ComponentCanvas = { within: string; variant: string | null };

const isInstance = (node: Node | undefined) =>
  node?.data.name === componentInstanceBlock;

export function useComponentsFor({
  pageId,
  enabled,
  save,
  layers,
  canvas,
}: {
  /** The page being edited. */
  pageId: string;
  /** Components can be made, placed and detached here (not a translation). */
  enabled: boolean;
  /** Saves the page's draft, before its component opens. */
  save: () => Promise<void>;
  layers: LayerTools;
  /** On a component's own canvas, which (part B2). */
  canvas?: ComponentCanvas;
}) {
  // The store's own actions and query: the same object every render.
  const { store } = useEditor();
  const { actions, query } = store;
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const insert = useInsertBlock();
  const list = useQuery(componentsOptions);
  const components = list.data?.components;
  // A content editor (PRD 83, part B) doesn't open a component: it's an
  // admin's, the same wherever it's used.
  const contentOnly = useContentOnly();
  const [naming, setNaming] = useState<Naming | null>(null);
  // The components made here, by id, with their names: one whose last
  // instance goes (an undo past its create) offers to delete it.
  const made = useRef(new Map<string, string>());
  const latest = useRef({
    pageId,
    enabled,
    save,
    layers,
    insert,
    navigate,
    canvas,
  });
  latest.current = { pageId, enabled, save, layers, insert, navigate, canvas };

  const tools = useMemo<PageComponentTools>(() => {
    const nodes = () => query.getNodes();
    const name = (id: string) => {
      const all = nodes();
      const node = all[id];
      return node ? layerLabel(node.data, all).name : "This layer";
    };
    const selection = (tree: Tree = treeOf(query)) =>
      tidySelection(tree, query.getEvent("selected").all()).filter(
        (id) => id !== ROOT_NODE,
      );

    /**
     * On a component's variant, why `what` can't be done there (it changes
     * settings only), or null.
     */
    const onVariant = (what: string) => {
      const variant = latest.current.canvas?.variant;
      return variant
        ? `${variant} is a variant: it changes settings only. ${what} on Default.`
        : null;
    };

    const refusedHere = () => onVariant("Add components");

    /** Why an instance of a component can't go on this canvas, or null. */
    const placeIssue = (componentId: string) => {
      const within = latest.current.canvas?.within;
      const issue = within ? holdIssue(within, [componentId]) : null;
      return refusedHere() ?? (issue && `${issue}.`);
    };

    /** Why a layer can't become a component, or null. */
    const layerIssue = (id: string, content: PageContent): string | null => {
      const tree = treeOf(query);
      const all = nodes();
      const node = all[id];
      if (!node) return "Select a layer to make it a component.";
      if (isLinked(tree, id))
        return "A split test's variant can't be a component. Select the layers inside it.";
      const locked = lockedAt((each) => all[each]?.data, id);
      if (locked)
        return `${name(locked)} is locked, so it can't become a component. Unlock it (${shortcutText("lock")}) first.`;
      if (isInstance(node))
        return `${name(id)} is an instance already. Edit its component to change it, or detach it first (${shortcutText("detach")}).`;
      if (node.data.name === "Item")
        return `${name(id)} stays in its ${name(node.data.parent ?? "")}, so it can't become a component. Make one of the layers inside it.`;
      const within = latest.current.canvas?.within;
      if (within && node.data.parent === ROOT_NODE)
        return `${name(id)} is this component's main, so it can't become another one. Make one of the layers inside it.`;
      const tidy = componentTreeFrom(content, id);
      if (!tidy) return "Select a layer to make it a component.";
      const issue =
        componentTreeIssue(tidy) ??
        newComponentIssue(componentIdsIn(tidy), within);
      return issue ? `${issue}, so ${name(id)} can't become one.` : null;
    };

    /** Swaps a layer for new layers under the same id, as one undo step. */
    const swap = (trees: { id: string; tree: NodeTree }[]) => {
      actions.setState((state, act) => {
        for (const { id, tree } of trees) {
          const parent = state.nodes[id]?.data.parent;
          if (!parent) continue;
          const index = state.nodes[parent]?.data.nodes.indexOf(id) ?? -1;
          act.delete(id);
          act.addNodeTree(tree, parent, index < 0 ? undefined : index);
        }
      });
      actions.selectNode(trees.map((each) => each.id));
    };

    const can = (): ComponentAbilities => {
      const tree = treeOf(query);
      const ids = selection(tree);
      const all = nodes();
      const instances = ids.filter((id) => isInstance(all[id]));
      const one = ids.length === 1 ? all[ids[0] as string] : undefined;
      const props = one?.data.props as
        | { component?: string; variant?: string | null }
        | undefined;
      return {
        create:
          latest.current.enabled &&
          !latest.current.canvas?.variant &&
          ids.length > 0 &&
          instances.length === 0 &&
          ids.every((id) => !isLinked(tree, id)),
        detach:
          latest.current.enabled &&
          !latest.current.canvas?.variant &&
          ids.length > 0 &&
          instances.length === ids.length &&
          instances.every((id) =>
            knownComponent(all[id]?.data.props.component),
          ),
        instance:
          one && isInstance(one) && typeof props?.component === "string"
            ? {
                id: one.id,
                component: props.component,
                variant: props.variant ?? null,
              }
            : null,
      };
    };

    const create = () => {
      if (!latest.current.enabled) return;
      const refused = onVariant("Make components");
      if (refused) {
        say(refused);
        return;
      }
      const ids = selection();
      if (ids.length === 0) {
        say("Select a layer to make it a component.");
        return;
      }
      const content = JSON.parse(query.serialize()) as PageContent;
      for (const id of ids) {
        const issue = layerIssue(id, content);
        if (issue) {
          say(issue);
          return;
        }
      }
      const all = nodes();
      const first = all[ids[0] as string];
      const given =
        ids.length === 1 && first ? layerLabel(first.data, all).name : "";
      setNaming({
        ids,
        suggested: freeName(
          given,
          queryClient.getQueryData<ComponentList>(componentsKey)?.components ??
            [],
        ),
      });
    };

    const detach = (only?: string) => {
      if (!latest.current.enabled) return;
      const refused = onVariant("Detach instances");
      if (refused) {
        say(refused);
        return;
      }
      const all = nodes();
      const ids = only ? [only] : selection();
      if (ids.length === 0 || !ids.every((id) => isInstance(all[id]))) {
        say("Select an instance to detach it.");
        return;
      }
      const locked = ids
        .map((id) => lockedAt((each) => all[each]?.data, id))
        .find((id) => id !== null);
      if (locked) {
        say(
          `${name(locked)} is locked, so it stays as it is. Unlock it (${shortcutText("lock")}) to detach it.`,
        );
        return;
      }
      const fresh = freshIds((each) => !!all[each]);
      const trees: { id: string; tree: NodeTree }[] = [];
      for (const id of ids) {
        const node = all[id] as Node;
        const component = knownComponent(node.data.props.component);
        const layers =
          component &&
          instanceLayers(
            component,
            id,
            {
              parent: node.data.parent ?? null,
              hidden: node.data.hidden,
              props: node.data.props,
            },
            { drafts: true, idFor: fresh },
          );
        if (!layers) {
          say(
            `${name(id)}'s component isn't on this site, so there's nothing to detach. Delete it instead.`,
          );
          return;
        }
        trees.push({ id, tree: nodeTree(query, layers.nodes, id) });
      }
      swap(trees);
    };

    const edit = (
      componentId: string,
      variant: string | null,
      instanceId?: string,
    ) => {
      const { save, navigate } = latest.current;
      // Over the editor it's opened from: a page, or a split test's variant.
      void save()
        .catch(() => undefined)
        .then(() =>
          patchEditorSearch(navigate, {
            component: componentId,
            variant: variant ?? undefined,
            // Back on the page, the instance is selected again (from a
            // component's canvas, the page's own stays).
            ...(latest.current.canvas ? {} : { node: instanceId }),
            comment: undefined,
          }),
        );
    };

    const swapsFor = (componentId: string) => {
      const list =
        queryClient.getQueryData<ComponentList>(componentsKey)?.components ??
        [];
      const wide = (component: KnownComponent) =>
        pageLevel.has(mainBlockOf(component) ?? "");
      const from = list.find((each) => each.id === componentId);
      const within = latest.current.canvas?.within;
      return list
        .filter(
          (each) =>
            each.id !== componentId &&
            (!from || wide(each) === wide(from)) &&
            // On a component's canvas, not one that holds it (part B2).
            (!within || !holdIssue(within, [each.id])),
        )
        .sort((a, b) => a.name.localeCompare(b.name));
    };

    const swapComponent = (instanceId: string, componentId: string) => {
      if (!latest.current.enabled) return;
      const refused = onVariant("Swap components");
      if (refused) {
        say(refused);
        return;
      }
      const all = nodes();
      const node = all[instanceId];
      if (!isInstance(node) || !node) return;
      const locked = lockedAt((each) => all[each]?.data, instanceId);
      if (locked) {
        say(
          `${name(locked)} is locked, so it stays as it is. Unlock it (${shortcutText("lock")}) to swap it.`,
        );
        return;
      }
      const props = node.data.props as Partial<ComponentInstanceProps>;
      const from = knownComponent(props.component);
      const to = knownComponent(componentId);
      if (
        !to ||
        typeof props.component !== "string" ||
        !swapsFor(props.component).some((each) => each.id === to.id)
      )
        return;
      const { instance, lost } = swapInstance(
        {
          variant: props.variant ?? null,
          values: props.values ?? {},
          overrides: props.overrides ?? [],
        },
        from ?? { tree: {}, props: [], variants: [] },
        to,
      );
      actions.setProp(instanceId, (draft: ComponentInstanceProps) => {
        Object.assign(draft, instance);
      });
      const dropped = [
        lost.variant ? "its variant" : "",
        lost.values ? plural(lost.values, "prop value") : "",
        lost.overrides ? plural(lost.overrides, "override") : "",
      ].filter(Boolean);
      toast.success(
        `Swapped for ${to.name}.${dropped.length > 0 ? ` ${listOf(dropped)} didn't fit it, so they went.` : ""}`,
        {
          id: "layers",
          action: {
            label: "Undo",
            // Only while the swap is the instance's last change.
            onClick: () => {
              const now = nodes()[instanceId]?.data.props as
                | Partial<ComponentInstanceProps>
                | undefined;
              if (
                now?.component === instance.component &&
                (now.variant ?? null) === instance.variant &&
                JSON.stringify(now.values) ===
                  JSON.stringify(instance.values) &&
                JSON.stringify(now.overrides) ===
                  JSON.stringify(instance.overrides)
              )
                actions.history.undo();
            },
          },
        },
      );
    };

    const show = (to: string, nodeId: string | undefined) => {
      const { save, navigate, pageId } = latest.current;
      if (to === pageId) {
        if (!nodeId || !nodes()[nodeId]) return;
        actions.selectNode(nodeId);
        revealLayer(() => query.node(nodeId).get()?.dom);
        return;
      }
      void save()
        .catch(() => undefined)
        .then(() =>
          navigate({
            to: "/admin/pages/$pageId/edit",
            params: { pageId: to },
            search: nodeId ? { node: nodeId } : {},
          }),
        );
    };

    const place = (componentId: string) => {
      if (!latest.current.enabled) return;
      const component = knownComponent(componentId);
      if (!component) return;
      const refused = placeIssue(componentId);
      if (refused) {
        say(refused);
        return;
      }
      latest.current.insert(
        mainBlockOf(component) ?? "Stack",
        <ComponentInstance {...newInstanceProps(componentId)} />,
      );
    };

    return {
      create,
      detach,
      edit,
      place,
      swap: swapComponent,
      swapsFor,
      placeIssue,
      refusedHere,
      within: () => latest.current.canvas?.within ?? null,
      show,
      pageId,
      can,
      owner: query,
      // For the name dialog: makes the component, then swaps it in.
      make: async (ids: string[], given: string) => {
        const list =
          queryClient.getQueryData<ComponentList>(componentsKey)?.components ??
          [];
        const name = given.trim();
        if (list.some((each) => each.name.toLowerCase() === name.toLowerCase()))
          throw new Error(
            `There's a component called ${name} already. Pick another name.`,
          );
        let id = ids[0] as string;
        if (ids.length > 1) {
          // Several layers become one first: grouped in a stack.
          actions.selectNode(ids);
          latest.current.layers.group();
          const [grouped, ...more] = query.getEvent("selected").all();
          if (!grouped || more.length > 0 || ids.includes(grouped)) return null;
          id = grouped;
        }
        const content = JSON.parse(query.serialize()) as PageContent;
        const issue = layerIssue(id, content);
        const tree = componentTreeFrom(content, id);
        if (issue || !tree) throw new Error(issue ?? "Select a layer first.");
        // The instance keeps the layer's visibility; the main shows.
        const main = tree[id];
        if (main) {
          const { locked: _, ...custom } = main.custom ?? {};
          tree[id] = { ...main, hidden: false, custom };
        }
        // Its own canvas draws it as wide as it is here (a section takes
        // the page's width anyway).
        const width = drawnWidth(query.node(id).get().dom);
        if (width && tree.ROOT && !pageLevel.has(main?.type.resolvedName ?? ""))
          tree.ROOT = { ...tree.ROOT, custom: { ...tree.ROOT.custom, width } };
        let saved: SiteComponent;
        try {
          saved = await createComponent(queryClient, { name, tree });
        } catch (error) {
          // Grouped for it: the layers are as they were, for another try.
          if (id !== ids[0] && nodes()[id]) {
            actions.selectNode(id);
            latest.current.layers.ungroup();
          }
          throw error;
        }
        const node = nodes()[id];
        if (!node) return saved;
        const instance = {
          type: { resolvedName: componentInstanceBlock },
          isCanvas: false,
          props: newInstanceProps(saved.id),
          displayName: "Component",
          custom: {},
          hidden: node.data.hidden,
          nodes: [],
          linkedNodes: {},
          parent: null,
        };
        swap([{ id, tree: nodeTree(query, { [id]: instance }, id) }]);
        made.current.set(saved.id, saved.name);
        return saved;
      },
    };
  }, [actions, query, queryClient, pageId]);

  const value = useMemo<EditorComponentsValue>(
    () => ({
      get: knownComponent,
      version: components,
      edit: contentOnly
        ? undefined
        : (componentId, variant) => {
            const one = tools.can().instance;
            tools.edit(
              componentId,
              variant,
              one?.component === componentId ? one.id : undefined,
            );
          },
      within: canvas?.within,
    }),
    [components, tools, canvas?.within, contentOnly],
  );
  return {
    tools,
    value,
    naming,
    setNaming,
    made,
    save,
    loading: list.isPending,
  };
}

export type PageComponentsState = ReturnType<typeof useComponentsFor>;

/** The page editor's components: its tools, its instances' data, the dialog. */
export function PageComponents({
  state,
  children,
}: {
  state: PageComponentsState;
  children: ReactNode;
}) {
  const { tools, value, naming, setNaming, made, save } = state;
  return (
    <ComponentToolsContext.Provider value={tools}>
      <EditorComponents.Provider value={value}>
        {children}
        <MadeWatch made={made} save={save} />
        <CreateComponentDialog
          naming={naming}
          onClose={() => setNaming(null)}
          make={tools.make}
          edit={tools.edit}
        />
      </EditorComponents.Provider>
    </ComponentToolsContext.Provider>
  );
}

/**
 * Offers to delete a component made here once none of its instances is on
 * the canvas (an undo past its create, say), and takes the offer back if
 * one returns (a redo).
 */
function MadeWatch({
  made,
  save,
}: {
  made: RefObject<Map<string, string>>;
  /** Saves the page first, so the delete finds it as it is. */
  save: () => Promise<void>;
}) {
  const queryClient = useQueryClient();
  // The latest, without offering again each time it's a new function.
  const saving = useRef(save);
  saving.current = save;
  const { placed } = useEditor((state) => {
    // Nothing made here: no need to look (an edit's next change will).
    if (made.current.size === 0) return { placed: "" };
    const ids = new Set<string>();
    for (const node of Object.values(state.nodes))
      if (isInstance(node)) {
        const id = (node.data.props as { component?: unknown }).component;
        if (typeof id === "string") ids.add(id);
      }
    return { placed: [...ids].sort().join(" ") };
  });
  useEffect(() => {
    const here = new Set(placed.split(" "));
    for (const [id, name] of made.current) {
      const key = `made:${id}`;
      const known = !!knownComponent(id);
      if (here.has(id) || !known) {
        if (!known) made.current.delete(id);
        toast.dismiss(key);
        continue;
      }
      toast(`${name} isn't on this page any more`, {
        id: key,
        description:
          "The component is still in Insert → Components. Delete it if you don't need it.",
        duration: 10_000,
        action: {
          label: "Delete component",
          onClick: () =>
            void saving
              .current()
              .then(() => deleteComponent(queryClient, id))
              .then(
                () => {
                  made.current.delete(id);
                  toast.success(`Deleted ${name}`, { id: key });
                },
                (cause: unknown) =>
                  toast.error(
                    cause instanceof Error ? cause.message : "Not deleted",
                    { id: key },
                  ),
              ),
        },
      });
    }
  }, [placed, made, queryClient]);
  return null;
}

function CreateComponentDialog({
  naming,
  onClose,
  make,
  edit,
}: {
  naming: Naming | null;
  onClose: () => void;
  make: PageComponentTools["make"];
  edit: ComponentTools["edit"];
}) {
  return (
    <Dialog
      open={naming !== null}
      onOpenChange={(opened) => {
        if (!opened) onClose();
      }}
    >
      <DialogContent className="w-[min(400px,calc(100%-32px))] gap-4">
        <div className="grid gap-1">
          <DialogTitle>Create component</DialogTitle>
          <DialogDescription>
            {naming && naming.ids.length > 1
              ? `The ${naming.ids.length} layers are grouped in a stack, which becomes the component. `
              : "The layer becomes the component's main, and an instance takes its place. "}
            It's added to Insert → Components, to use on any page.
          </DialogDescription>
        </div>
        {naming && (
          <NameForm
            key={naming.ids.join()}
            naming={naming}
            make={make}
            onDone={(saved) => {
              onClose();
              if (!saved) return;
              toast.success(`${saved.name} is a component`, {
                id: "components",
                description: "Edit it once, and every instance follows.",
                action: {
                  label: "Edit component",
                  onClick: () => edit(saved.id, null),
                },
              });
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function NameForm({
  naming,
  make,
  onDone,
}: {
  naming: Naming;
  make: PageComponentTools["make"];
  onDone: (saved: SiteComponent | null) => void;
}) {
  const [value, setValue] = useState(naming.suggested);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  return (
    <form
      className="grid gap-4"
      onSubmit={async (event) => {
        event.preventDefault();
        if (!value.trim()) {
          setError("Name the component");
          return;
        }
        setPending(true);
        setError(null);
        try {
          onDone(await make(naming.ids, value));
        } catch (cause) {
          setError(
            cause instanceof Error ? cause.message : "It couldn't be made.",
          );
        } finally {
          setPending(false);
        }
      }}
    >
      <div className="grid gap-1.5">
        <Input
          autoFocus
          aria-label="Component name"
          aria-invalid={error ? true : undefined}
          value={value}
          maxLength={componentLimits.name}
          spellCheck={false}
          onFocus={(event) => event.currentTarget.select()}
          onChange={(event) => {
            setValue(event.target.value);
            setError(null);
          }}
        />
        {error && <Feedback error={error} />}
      </div>
      <DialogFooter>
        <Button type="submit" loading={pending}>
          Create component
        </Button>
      </DialogFooter>
    </form>
  );
}

/** A component the page uses that publishing it can make live. */
type Waiting = {
  id: string;
  name: string;
  /** The live pages that show it, by id. */
  pages: string[];
  /** It has been published. */
  live: boolean;
  /** Its main or variants have changes that aren't live. */
  changes: boolean;
  /** The draft variants this page's instances show, by name. */
  variants: string[];
  /**
   * Its props and variant settings for layers that were removed, which
   * publishing it drops, as the component's own Publish says.
   */
  dropped: number;
};

/** What's waiting about one component, for the list. */
function waitingNote(each: Waiting) {
  if (!each.live) return "Never published";
  if (!each.changes)
    return each.variants.length === 1 ? "Draft variant" : "Draft variants";
  return each.pages.length === 0
    ? "On no live page"
    : `${each.pages.length} live ${each.pages.length === 1 ? "page" : "pages"}`;
}

/**
 * Asks, as a page is published or scheduled, whether its components with
 * unpublished changes, or draft variants its instances show, go live too.
 * `run` publishes (or schedules), with the components chosen and whether
 * the question was asked; with none waiting it runs at once.
 */
export function usePublishWithComponents(content: () => PageContent) {
  const [asking, setAsking] = useState<{
    waiting: Waiting[];
    scheduling: boolean;
    answer: (publish: string[] | null) => void;
  } | null>(null);
  const ask = async <T,>(
    run: (components: string[], asked: boolean) => Promise<T>,
    { scheduling = false }: { scheduling?: boolean } = {},
  ): Promise<T | undefined> => {
    const tree = content();
    // The page's components and those inside them (part B2), each with the
    // variants shown of it, on the page or by an instance inside another.
    const ids = withKnownNested(componentIdsIn(tree));
    const shown = variantsShownIn([
      tree,
      ...[...ids].flatMap((id) => {
        const inner = knownComponent(id)?.tree;
        return inner ? [inner] : [];
      }),
    ]);
    const waiting = [...ids].flatMap((id): Waiting[] => {
      const component = knownComponent(id);
      if (!component) return [];
      const variants = [...(shown.get(id) ?? [])].flatMap((variantId) =>
        component.variants
          .filter((each) => each.id === variantId && each.draft)
          .map((each) => each.name),
      );
      if (!component.hasUnpublishedChanges && variants.length === 0) return [];
      return [
        {
          id,
          name: component.name,
          pages: component.usage
            .filter((page) => page.live)
            .map((page) => page.id),
          live: component.publishedAt !== null,
          changes: component.hasUnpublishedChanges,
          variants,
          dropped: tidyComponent(component).dropped,
        },
      ];
    });
    if (waiting.length === 0) return run([], false);
    const chosen = await new Promise<string[] | null>((answer) =>
      setAsking({ waiting, scheduling, answer }),
    );
    setAsking(null);
    return chosen === null ? undefined : run(chosen, true);
  };
  const waiting = asking?.waiting ?? [];
  const scheduling = asking?.scheduling ?? false;
  const one = waiting.length === 1 ? waiting[0] : undefined;
  // Each live page once, however many of them it shows.
  const elsewhere = new Set(waiting.flatMap((each) => each.pages)).size;
  const unpublished = waiting.filter((each) => !each.live).length;
  const drafts = waiting.flatMap((each) => each.variants);
  const summary = one
    ? !one.live
      ? `This page uses ${one.name}, which has never been published. Page only leaves it off the live page until it is.`
      : !one.changes
        ? `This page shows ${listOf(one.variants)}, ${one.variants.length === 1 ? "a draft variant" : "draft variants"} of ${one.name}. Page only shows Default there until ${one.variants.length === 1 ? "it's" : "they're"} published.`
        : `This page uses ${one.name}, which has changes that aren't live yet.`
    : "This page uses components with changes that aren't live yet.";
  const consequence =
    one && (!one.live || !one.changes)
      ? ""
      : ` Published, they change on every page that uses them${
          elsewhere > 0
            ? ` (${elsewhere} live ${elsewhere === 1 ? "page" : "pages"} now)`
            : ""
        }. Page only keeps their live copies as they are${
          unpublished > 0 ? ", and leaves off any never published" : ""
        }${drafts.length > 0 ? ", and shows Default for draft variants" : ""}.`;
  // A scheduled publish keeps them (nobody sees it happen), so it's said
  // only of one clicked now.
  const dropping = waiting.filter((each) => each.dropped > 0);
  const dropped = dropping.reduce((total, each) => total + each.dropped, 0);
  const drops =
    dropped === 0 || scheduling
      ? ""
      : ` ${plural(dropped, "prop or variant setting", "props or variant settings")}${
          one ? "" : ` (${listOf(dropping.map((each) => each.name))})`
        } ${dropped === 1 ? "is" : "are"} for a layer that was removed, and ${
          dropped === 1 ? "goes" : "go"
        } if ${one ? "it's" : "they're"} published with it.`;
  const dialog = (
    <Dialog
      open={asking !== null}
      onOpenChange={(opened) => {
        if (!opened) asking?.answer(null);
      }}
    >
      <DialogContent className="w-[min(440px,calc(100%-32px))] gap-4">
        <div className="grid gap-1">
          <DialogTitle>
            {`Publish ${one ? one.name : `its ${waiting.length} components`} ${scheduling ? "with it" : "too"}?`}
          </DialogTitle>
          <DialogDescription>
            {summary}
            {consequence}
            {drops}
            {scheduling &&
              " What you choose is kept with the schedule and done when it's published, with the components as they are then."}
          </DialogDescription>
        </div>
        {!one && (
          <ul className="grid gap-1" aria-label="Components with changes">
            {waiting.map((each) => (
              <li
                key={each.id}
                className="flex items-center justify-between gap-2 rounded-md bg-(--fr-input) px-2.5 py-1.5"
              >
                <span className="truncate text-foreground">{each.name}</span>
                <span className="shrink-0 text-(--fr-text-muted)">
                  {waitingNote(each)}
                </span>
              </li>
            ))}
          </ul>
        )}
        <DialogFooter>
          <Button variant="secondary" onClick={() => asking?.answer([])}>
            Page only
          </Button>
          <Button
            onClick={() => asking?.answer(waiting.map((each) => each.id))}
          >
            {scheduling ? "Schedule with" : "Publish page and"}{" "}
            {one ? one.name : "components"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
  return { ask, dialog };
}
