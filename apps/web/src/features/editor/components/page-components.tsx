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
  type ComponentList,
  componentIdsIn,
  componentInstanceBlock,
  componentLimits,
  componentTreeFrom,
  componentTreeIssue,
  instanceLayers,
  newInstanceProps,
  type PageContent,
  type SiteComponent,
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
import { type ReactNode, useMemo, useRef, useState } from "react";
import {
  ComponentInstance,
  EditorComponents,
  type EditorComponentsValue,
} from "../../site/component-instance";
import { freshId } from "../clipboard";
import { layerLabel } from "../icons";
import { pageLevel, useInsertBlock } from "../insert";
import type { LayerTools } from "../layer-actions";
import {
  isLinked,
  lockedAt,
  type Tree,
  tidySelection,
  treeOf,
  treeOrder,
} from "../layer-ops";
import { shortcutText } from "../shortcuts";
import {
  drawnComponent,
  knowComponents,
  knownComponent,
  mainBlockOf,
} from "./known";
import { componentsKey, componentsOptions, createComponent } from "./queries";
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

/** A name not taken yet: "Card", else "Card 2", "Card 3"… */
export function freeName(
  name: string,
  taken: readonly { name: string }[],
): string {
  const used = new Set(taken.map((each) => each.name.toLowerCase()));
  const base =
    name
      .trim()
      .slice(0, componentLimits.name - 3)
      .trim() || "Component";
  if (!used.has(base.toLowerCase())) return base;
  for (let n = 2; ; n++) {
    const next = `${base} ${n}`;
    if (!used.has(next.toLowerCase())) return next;
  }
}

const isInstance = (node: Node | undefined) =>
  node?.data.name === componentInstanceBlock;

export function useComponentsFor({
  pageId,
  enabled,
  save,
  layers,
}: {
  pageId: string;
  /** Components can be made, placed and detached here (not a translation). */
  enabled: boolean;
  /** Saves the page's draft, before its component opens. */
  save: () => Promise<void>;
  layers: LayerTools;
}) {
  // The store's own actions and query: the same object every render.
  const { store } = useEditor();
  const { actions, query } = store;
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const insert = useInsertBlock();
  const list = useQuery(componentsOptions);
  const components = list.data?.components;
  if (components) knowComponents(components);
  const [naming, setNaming] = useState<Naming | null>(null);
  const latest = useRef({ pageId, enabled, save, layers, insert, navigate });
  latest.current = { pageId, enabled, save, layers, insert, navigate };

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
      const tidy = componentTreeFrom(content, id);
      if (!tidy) return "Select a layer to make it a component.";
      const issue = componentTreeIssue(tidy);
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

    const nodeFor = (serialized: unknown, id: string) =>
      query
        .parseSerializedNode(
          serialized as Parameters<typeof query.parseSerializedNode>[0],
        )
        .toNode((node) => {
          node.id = id;
        });

    const can = (): ComponentAbilities => {
      const ids = selection();
      const all = nodes();
      const instances = ids.filter((id) => isInstance(all[id]));
      const one = ids.length === 1 ? all[ids[0] as string] : undefined;
      const props = one?.data.props as
        | { component?: string; variant?: string | null }
        | undefined;
      return {
        create:
          latest.current.enabled &&
          ids.length > 0 &&
          instances.length === 0 &&
          ids.every((id) => !isLinked(treeOf(query), id)),
        detach:
          latest.current.enabled &&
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
      const used = new Set<string>();
      const fresh = () => {
        const id = freshId((each) => !!all[each] || used.has(each));
        used.add(id);
        return id;
      };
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
        trees.push({
          id,
          tree: {
            rootNodeId: id,
            nodes: Object.fromEntries(
              treeOrder(layers.nodes, id).map((each) => [
                each,
                nodeFor(layers.nodes[each], each),
              ]),
            ),
          },
        });
      }
      swap(trees);
    };

    const edit = (
      componentId: string,
      variant: string | null,
      instanceId?: string,
    ) => {
      const { save, navigate, pageId } = latest.current;
      void save()
        .catch(() => undefined)
        .then(() =>
          navigate({
            to: "/admin/pages/$pageId/edit",
            params: { pageId },
            search: (search) => ({
              ...search,
              component: componentId,
              variant: variant ?? undefined,
              // Back on the page, the instance is selected again.
              node: instanceId,
              comment: undefined,
            }),
          }),
        );
    };

    const place = (componentId: string) => {
      if (!latest.current.enabled) return;
      const component = knownComponent(componentId);
      if (!component) return;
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
          // Grouped already: a second try starts from the group.
          if (id !== ids[0]) setNaming({ ids: [id], suggested: name });
          throw error;
        }
        knowComponents(
          queryClient.getQueryData<ComponentList>(componentsKey)?.components ??
            [],
        );
        const node = nodes()[id];
        if (!node) return saved;
        swap([
          {
            id,
            tree: {
              rootNodeId: id,
              nodes: {
                [id]: nodeFor(
                  {
                    type: { resolvedName: componentInstanceBlock },
                    isCanvas: false,
                    props: newInstanceProps(saved.id),
                    displayName: "Component",
                    custom: {},
                    hidden: node.data.hidden,
                    nodes: [],
                    linkedNodes: {},
                    parent: null,
                  },
                  id,
                ),
              },
            },
          },
        ]);
        return saved;
      },
    };
  }, [actions, query, queryClient]);

  const value = useMemo<EditorComponentsValue>(
    () => ({
      get: drawnComponent,
      version: components,
      edit: (componentId, variant) => {
        const one = tools.can().instance;
        tools.edit(
          componentId,
          variant,
          one?.component === componentId ? one.id : undefined,
        );
      },
    }),
    [components, tools],
  );
  return { tools, value, naming, setNaming, loading: list.isPending };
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
  const { tools, value, naming, setNaming } = state;
  return (
    <ComponentToolsContext.Provider value={tools}>
      <EditorComponents.Provider value={value}>
        {children}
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

/**
 * Asks, as a page is published, whether its components with unpublished
 * changes go live too. `run` publishes, with the components chosen; with
 * none waiting it runs at once.
 */
export function usePublishWithComponents(content: () => PageContent) {
  const [asking, setAsking] = useState<{
    waiting: { id: string; name: string; pages: number; live: boolean }[];
    answer: (publish: string[] | null) => void;
  } | null>(null);
  const ask = async <T,>(
    run: (components: string[]) => Promise<T>,
  ): Promise<T | undefined> => {
    const ids = componentIdsIn(content());
    const waiting = [...ids].flatMap((id) => {
      const component = knownComponent(id);
      return component?.hasUnpublishedChanges
        ? [
            {
              id,
              name: component.name,
              pages: component.usage.filter((page) => page.live).length,
              live: component.publishedAt !== null,
            },
          ]
        : [];
    });
    if (waiting.length === 0) return run([]);
    const chosen = await new Promise<string[] | null>((answer) =>
      setAsking({ waiting, answer }),
    );
    setAsking(null);
    return chosen === null ? undefined : run(chosen);
  };
  const waiting = asking?.waiting ?? [];
  const one = waiting.length === 1 ? waiting[0] : undefined;
  const elsewhere = waiting.reduce((sum, each) => sum + each.pages, 0);
  const unpublished = waiting.filter((each) => !each.live).length;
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
            {one
              ? `Publish ${one.name} too?`
              : `Publish its ${waiting.length} components too?`}
          </DialogTitle>
          <DialogDescription>
            {one && !one.live
              ? `This page uses ${one.name}, which has never been published. Page only leaves it off the live page until it is.`
              : `${
                  one
                    ? `This page uses ${one.name}, which has changes that aren't live yet.`
                    : "This page uses components with changes that aren't live yet."
                } Published, they change on every page that uses them${
                  elsewhere > 0
                    ? ` (${elsewhere} live ${elsewhere === 1 ? "page" : "pages"} now)`
                    : ""
                }. Page only keeps their live copies as they are${
                  unpublished > 0 ? ", and leaves off any never published" : ""
                }.`}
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
                  {!each.live
                    ? "Never published"
                    : each.pages === 0
                      ? "On no live page"
                      : `${each.pages} live ${each.pages === 1 ? "page" : "pages"}`}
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
            Publish page and {one ? one.name : "components"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
  return { ask, dialog };
}
