import { Editor, Frame, ROOT_NODE, useEditor } from "@craftjs/core";
import { type Page, pageSchema } from "@repo/contracts";
import {
  Badge,
  Button,
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Feedback,
  FloatingToolbar,
  Input,
  PanelRow,
  PanelSection,
  PropertyRow,
  SidePanel,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  Tooltip,
  TooltipProvider,
  TopBar,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "@tanstack/react-router";
import {
  ArrowLeft,
  ChevronDown,
  Eye,
  FileText,
  Monitor,
  MousePointer2,
  Plus,
  Redo2,
  Smartphone,
  Tablet,
  Trash2,
  Undo2,
} from "lucide-react";
import {
  createElement,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Loading, QueryError } from "../../components/query-state";
import { post } from "../../lib/api";
import {
  adminKey,
  pageOptions,
  pagesKey,
  pagesOptions,
} from "../admin/queries";
import { insertables, resolver } from "./blocks";
import { iconFor } from "./icons";
import { OverlayContext, RenderNode } from "./overlay";

type SaveState = "saved" | "pending" | "saving" | "error";
type Changes = (serialize: () => string) => void;

// Framer's breakpoints: 1200 desktop, 810 tablet, 390 phone.
const viewports = [
  { id: "desktop", label: "Desktop", width: 1200, icon: Monitor },
  { id: "tablet", label: "Tablet", width: 810, icon: Tablet },
  { id: "phone", label: "Phone", width: 390, icon: Smartphone },
] as const;
type ViewportId = (typeof viewports)[number]["id"];

function isTyping(target: EventTarget | null) {
  const element = target as HTMLElement | null;
  return (
    !!element &&
    (element.isContentEditable ||
      ["INPUT", "TEXTAREA", "SELECT"].includes(element.tagName))
  );
}

/** Saves the draft a moment after each change, one request at a time. */
function useAutosave(page: Page, changes: RefObject<Changes | null>) {
  const queryClient = useQueryClient();
  const { query } = useEditor();
  const [state, setState] = useState<SaveState>("saved");
  const [error, setError] = useState<string | null>(null);
  const baseline = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const inflight = useRef<Promise<void> | null>(null);

  const save = useCallback(async (): Promise<void> => {
    clearTimeout(timer.current);
    if (inflight.current) await inflight.current;
    const content = query.serialize();
    if (content === baseline.current) {
      setState("saved");
      return;
    }
    setState("saving");
    const request = post(
      `/api/admin/pages/${encodeURIComponent(page.id)}`,
      pageSchema,
      { content: JSON.parse(content) },
      "PATCH",
    )
      .then((saved) => {
        baseline.current = content;
        queryClient.setQueryData(pageOptions(page.id).queryKey, saved);
        void queryClient.invalidateQueries({ queryKey: pagesKey, exact: true });
        setError(null);
        setState(query.serialize() === content ? "saved" : "pending");
      })
      .catch((cause: Error) => {
        setError(cause.message);
        setState("error");
        throw cause;
      })
      .finally(() => {
        inflight.current = null;
      });
    inflight.current = request.catch(() => undefined);
    await request;
  }, [page.id, query, queryClient]);

  useEffect(() => {
    changes.current = (serialize) => {
      const content = serialize();
      // The first call is the page loading, not an edit.
      if (baseline.current === null) {
        baseline.current = content;
        return;
      }
      if (content === baseline.current) return;
      setState("pending");
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void save().catch(() => undefined), 800);
    };
    return () => {
      changes.current = null;
    };
  }, [changes, save]);

  useEffect(() => {
    if (state === "saved") return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [state]);

  return { state, error, save };
}

function SaveStatus({
  state,
  error,
}: {
  state: SaveState;
  error: string | null;
}) {
  const text = {
    saved: "Saved",
    pending: "Unsaved changes",
    saving: "Saving…",
    error: error ?? "Not saved",
  }[state];
  return (
    <span
      role="status"
      className={cn(
        "truncate px-1.25 text-(--fr-text-muted) max-lg:sr-only",
        state === "error" && "text-destructive",
      )}
    >
      {text}
    </span>
  );
}

function LayerRow({
  id,
  depth,
  collapsed,
  toggle,
}: {
  id: string;
  depth: number;
  collapsed: Set<string>;
  toggle: (id: string) => void;
}) {
  const { actions, connectors, node, selected, hidden } = useEditor(
    (state) => ({
      node: state.nodes[id]?.data,
      selected: state.events.selected.has(id),
      hidden: state.nodes[id]?.data.hidden ?? false,
    }),
  );
  if (!node) return null;
  const name =
    (node.custom?.displayName as string | undefined) ?? node.displayName;
  const Icon = iconFor(name);
  const children = node.nodes;
  const open = !collapsed.has(id);
  return (
    <>
      <PanelRow
        depth={depth}
        selected={selected}
        icon={<Icon />}
        iconClassName={selected ? undefined : "text-tint"}
        label={
          <span className={cn(hidden && "opacity-50")}>
            {name}
            {typeof (node.props as { text?: unknown }).text === "string" && (
              <span className="ml-1.5 opacity-60">
                {String((node.props as { text: string }).text).slice(0, 40)}
              </span>
            )}
          </span>
        }
        expandable={children.length > 0}
        expanded={open}
        onToggle={() => toggle(id)}
        onClick={() => actions.selectNode(id)}
        ref={(element: HTMLButtonElement | null) => {
          if (element) connectors.hover(element, id);
        }}
        aria-pressed={selected}
      />
      {open &&
        children.map((child) => (
          <LayerRow
            key={child}
            id={child}
            depth={depth + 1}
            collapsed={collapsed}
            toggle={toggle}
          />
        ))}
    </>
  );
}

function LayersTab() {
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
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
  return (
    <PanelSection title="Layers">
      <nav aria-label="Layers" className="grid">
        <LayerRow
          id={ROOT_NODE}
          depth={0}
          collapsed={collapsed}
          toggle={toggle}
        />
      </nav>
    </PanelSection>
  );
}

type InsertName = keyof typeof insertables;
const insertGroups: [string, InsertName[]][] = [
  ["Layout", ["Section", "Stack", "Spacer", "Divider"]],
  ["Basic", ["Heading", "Text", "Button", "Image"]],
];

function InsertTab() {
  const { connectors, actions, query } = useEditor();
  // A click adds into the selected container (or next to the selected block).
  function insert(name: InsertName) {
    const tree = query.parseReactElement(insertables[name]()).toNodeTree();
    const [selected] = query.getEvent("selected").all();
    let parent = ROOT_NODE;
    let index: number | undefined;
    if (selected && name === "Section") {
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
      if (node.data.isCanvas) parent = selected;
      else if (node.data.parent) {
        parent = node.data.parent;
        index = query.node(parent).get().data.nodes.indexOf(selected) + 1;
      }
    }
    if (name !== "Section" && parent === ROOT_NODE) {
      // Loose blocks go in the last section rather than on the page itself.
      const sections = query.node(ROOT_NODE).get().data.nodes;
      const last = sections.at(-1);
      if (last && query.node(last).get().data.isCanvas) {
        parent = last;
        index = undefined;
      }
    }
    actions.addNodeTree(tree, parent, index);
    actions.selectNode(tree.rootNodeId);
  }
  return (
    <>
      {insertGroups.map(([title, names]) => (
        <PanelSection key={title} title={title}>
          {names.map((name) => {
            const Icon = iconFor(name);
            return (
              <PanelRow
                key={name}
                ref={(element: HTMLButtonElement | null) => {
                  if (element) connectors.create(element, insertables[name]());
                }}
                icon={<Icon />}
                iconClassName="text-tint"
                label={name}
                trailing={<Plus className="size-3" />}
                onClick={() => insert(name)}
              />
            );
          })}
        </PanelSection>
      ))}
      <p className="px-2.5 pt-1 text-(--fr-text-muted) leading-[1.6]">
        Drag a block onto the canvas, or click to add it to the selection.
        Double-click text to edit it.
      </p>
    </>
  );
}

function PagesTab({
  current,
  onOpen,
}: {
  current: string;
  onOpen: (id: string) => void;
}) {
  const pages = useQuery(pagesOptions);
  return (
    <PanelSection title="Pages">
      {pages.data?.pages.map((page) => (
        <PanelRow
          key={page.id}
          active={page.id === current}
          icon={<FileText />}
          label={page.title}
          trailing={page.status === "draft" ? "Draft" : undefined}
          onClick={() => page.id !== current && onOpen(page.id)}
        />
      ))}
    </PanelSection>
  );
}

/** The right panel when the page itself is selected: its details. */
function PageDetails({ page }: { page: Page }) {
  const queryClient = useQueryClient();
  const [title, setTitle] = useState(page.title);
  const [slug, setSlug] = useState(page.slug);
  const [description, setDescription] = useState(page.description);
  useEffect(() => {
    setTitle(page.title);
    setSlug(page.slug);
    setDescription(page.description);
  }, [page.title, page.slug, page.description]);
  const update = useMutation({
    mutationFn: (
      input: Partial<Pick<Page, "title" | "slug" | "description">>,
    ) =>
      post(
        `/api/admin/pages/${encodeURIComponent(page.id)}`,
        pageSchema,
        input,
        "PATCH",
      ),
    onSuccess: (saved) => {
      queryClient.setQueryData(pageOptions(page.id).queryKey, saved);
      void queryClient.invalidateQueries({ queryKey: adminKey });
    },
    onError: () => {
      setTitle(page.title);
      setSlug(page.slug);
      setDescription(page.description);
    },
  });
  const commit = (field: "title" | "slug" | "description", value: string) => {
    if (value.trim() !== page[field]) update.mutate({ [field]: value });
  };
  return (
    <PanelSection title="Details">
      <PropertyRow label="Title" htmlFor="page-title">
        <Input
          id="page-title"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          onBlur={(event) => commit("title", event.target.value)}
        />
      </PropertyRow>
      <PropertyRow label="Address" htmlFor="page-slug">
        <Input
          id="page-slug"
          value={slug}
          onChange={(event) => setSlug(event.target.value)}
          onBlur={(event) => commit("slug", event.target.value)}
        />
      </PropertyRow>
      <div className="grid gap-2.5 py-1.25 pl-2.5">
        <label htmlFor="page-description" className="text-label">
          Description
        </label>
        <Textarea
          id="page-description"
          value={description}
          placeholder="Shown in search results and link previews"
          onChange={(event) => setDescription(event.target.value)}
          onBlur={(event) => commit("description", event.target.value)}
        />
      </div>
      <div className="pl-2.5">
        <Feedback error={update.error?.message} />
      </div>
    </PanelSection>
  );
}

function StylePanel({ page }: { page: Page }) {
  const { actions, selected } = useEditor((state, query) => {
    const [id] = state.events.selected;
    if (!id || !state.nodes[id]) return { selected: null };
    const node = state.nodes[id];
    return {
      selected: {
        id,
        name:
          (node.data.custom?.displayName as string | undefined) ??
          node.data.displayName,
        settings: node.related?.settings,
        deletable: query.node(id).isDeletable(),
        hidden: node.data.hidden,
      },
    };
  });
  const isPage = !selected || selected.id === ROOT_NODE;
  return (
    <SidePanel side="right" aria-label="Style" className="max-[1023px]:hidden">
      <div className="flex h-12.75 shrink-0 items-center justify-between pl-1.25">
        <span className="font-[550] text-foreground">
          {isPage ? "Page" : selected.name}
        </span>
        {!isPage && selected.deletable && (
          <Tooltip content="Delete (⌫)">
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Delete ${selected.name}`}
              onClick={() => actions.delete(selected.id)}
            >
              <Trash2 />
            </Button>
          </Tooltip>
        )}
      </div>
      {isPage && <PageDetails page={page} />}
      {!isPage && (
        <PanelSection title="Visibility">
          <PropertyRow label="Visible">
            <Switch
              aria-label="Visible"
              checked={!selected.hidden}
              onCheckedChange={(on) => actions.setHidden(selected.id, !on)}
            />
          </PropertyRow>
        </PanelSection>
      )}
      {selected?.settings ? createElement(selected.settings) : null}
      {!selected && (
        <p className="px-2.5 pt-2.5 text-(--fr-text-muted) leading-[1.6]">
          Select a block on the canvas or in Layers to style it.
        </p>
      )}
    </SidePanel>
  );
}

function Canvas({
  page,
  viewport,
  zoom,
  preview,
  children,
}: {
  page: Page;
  viewport: (typeof viewports)[number];
  zoom: number | "fit";
  preview: boolean;
  children: ReactNode;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(1);
  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const observer = new ResizeObserver(() =>
      setFit(Math.min(1, (element.clientWidth - 80) / viewport.width)),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [viewport.width]);
  const scale = zoom === "fit" ? fit : zoom / 100;
  const { actions } = useEditor();
  const overlay = useMemo(() => ({ layer, viewport: scroller }), []);
  // Clicking the empty canvas clears the selection, as in Framer.
  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const clear = (event: MouseEvent) => {
      const target = event.target as HTMLElement;
      if (target === element || target.dataset.canvas) actions.selectNode();
    };
    element.addEventListener("mousedown", clear);
    return () => element.removeEventListener("mousedown", clear);
  }, [actions]);
  return (
    <OverlayContext.Provider value={overlay}>
      <div className="relative min-w-0 flex-1 bg-canvas">
        <div ref={scroller} className="absolute inset-0 overflow-auto">
          <div
            data-canvas="true"
            className="flex min-h-full w-max min-w-full flex-col items-center px-10 pt-10 pb-30"
          >
            {!preview && (
              <div
                data-canvas="true"
                className="mb-2.5 flex h-7.5 items-center gap-2.5 self-center rounded-[10px] bg-[#9999991f] p-1.25 pr-2.5"
                style={{ width: Math.round(viewport.width * scale) }}
              >
                <span className="flex size-5 items-center justify-center rounded-sm bg-button text-muted-foreground">
                  <viewport.icon className="size-3" />
                </span>
                <span className="truncate font-[550] text-muted-foreground">
                  {page.title}
                </span>
                <span className="ml-auto text-muted-foreground opacity-72">
                  {viewport.width}
                </span>
              </div>
            )}
            <div
              className="page-editor-frame shrink-0 shadow-[0_0_0_1px_#0000000d,0_2px_8px_#00000014]"
              style={{ width: viewport.width, zoom: scale }}
            >
              {children}
            </div>
          </div>
        </div>
        <div
          ref={layer}
          aria-hidden
          className="pointer-events-none absolute inset-0 overflow-hidden"
        />
      </div>
    </OverlayContext.Provider>
  );
}

function EditorChrome({
  page,
  changes,
}: {
  page: Page;
  changes: RefObject<Changes | null>;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { actions, query, canUndo, canRedo, enabled } = useEditor(
    (state, q) => ({
      canUndo: q.history.canUndo(),
      canRedo: q.history.canRedo(),
      enabled: state.options.enabled,
    }),
  );
  const autosave = useAutosave(page, changes);
  const [tab, setTab] = useState("layers");
  const [viewportId, setViewportId] = useState<ViewportId>("desktop");
  const [zoom, setZoom] = useState<number | "fit">("fit");
  const viewport =
    viewports.find((item) => item.id === viewportId) ?? viewports[0];
  const preview = !enabled;
  const setPreview = (on: boolean) =>
    actions.setOptions((options) => {
      options.enabled = !on;
    });

  const publish = useMutation({
    mutationFn: async () => {
      await autosave.save();
      return post(
        `/api/admin/pages/${encodeURIComponent(page.id)}/publish`,
        pageSchema,
      );
    },
    onSuccess: (saved) => {
      queryClient.setQueryData(pageOptions(page.id).queryKey, saved);
      void queryClient.invalidateQueries({ queryKey: adminKey });
    },
  });
  const upToDate =
    page.status === "published" &&
    !page.hasUnpublishedChanges &&
    autosave.state === "saved";

  async function open(id: string) {
    await autosave.save().catch(() => undefined);
    await navigate({ to: "/admin/pages/$pageId/edit", params: { pageId: id } });
  }

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape" && preview) {
        setPreview(false);
        return;
      }
      if (isTyping(event.target) || preview) return;
      const mod = event.metaKey || event.ctrlKey;
      if (mod && event.key.toLowerCase() === "z") {
        event.preventDefault();
        if (event.shiftKey) actions.history.redo();
        else actions.history.undo();
        return;
      }
      if (mod && event.key.toLowerCase() === "s") {
        event.preventDefault();
        void autosave.save().catch(() => undefined);
        return;
      }
      const [selected] = query.getEvent("selected").all();
      if (!selected) return;
      if (
        (event.key === "Backspace" || event.key === "Delete") &&
        query.node(selected).isDeletable()
      ) {
        event.preventDefault();
        actions.delete(selected);
      }
      if (event.key === "Escape") {
        const parent = query.node(selected).get().data.parent;
        actions.selectNode(parent && parent !== ROOT_NODE ? parent : undefined);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <div className="flex h-dvh flex-col bg-panel text-foreground">
      <TopBar
        start={
          <>
            <Tooltip content="Back to pages">
              <Button
                variant="ghost"
                size="icon"
                aria-label="Back to pages"
                onClick={async () => {
                  await autosave.save().catch(() => undefined);
                  await navigate({
                    to: "/admin/pages",
                    search: { selected: page.id },
                  });
                }}
              >
                <ArrowLeft />
              </Button>
            </Tooltip>
            <Tooltip content="Insert">
              <Button
                variant="ghost"
                size="icon"
                aria-label="Insert"
                data-state={tab === "insert" ? "on" : undefined}
                onClick={() => {
                  setPreview(false);
                  setTab("insert");
                }}
              >
                <Plus />
              </Button>
            </Tooltip>
          </>
        }
        center={
          <span className="flex min-w-0 items-center gap-2 max-md:hidden">
            <span className="truncate">{page.title}</span>
            <Badge
              variant="label"
              className="h-4.5 rounded-sm bg-button px-1.25 text-muted-foreground"
            >
              /p/{page.slug}
            </Badge>
          </span>
        }
        end={
          <>
            <SaveStatus state={autosave.state} error={autosave.error} />
            <Tooltip content={preview ? "Back to editing (Esc)" : "Preview"}>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Preview"
                aria-pressed={preview}
                data-state={preview ? "on" : undefined}
                onClick={() => setPreview(!preview)}
              >
                <Eye />
              </Button>
            </Tooltip>
            {page.status === "published" && (
              <Button asChild variant="secondary">
                <a href={`/p/${page.slug}`} target="_blank" rel="noreferrer">
                  View live
                </a>
              </Button>
            )}
            <Button
              disabled={publish.isPending || upToDate}
              onClick={() => publish.mutate()}
            >
              {publish.isPending
                ? "Publishing…"
                : upToDate
                  ? "Published"
                  : "Publish"}
            </Button>
          </>
        }
      />
      {publish.error && (
        <div className="border-border border-b bg-panel px-2.5 py-1.25">
          <Feedback error={publish.error.message} />
        </div>
      )}
      <div className="flex min-h-0 flex-1">
        {!preview && (
          <SidePanel
            aria-label="Pages and layers"
            className="max-[809px]:hidden"
          >
            <Tabs value={tab} onValueChange={setTab}>
              <TabsList className="py-2.5">
                <TabsTrigger value="pages">Pages</TabsTrigger>
                <TabsTrigger value="layers">Layers</TabsTrigger>
                <TabsTrigger value="insert">Insert</TabsTrigger>
              </TabsList>
              <TabsContent value="pages">
                <PagesTab current={page.id} onOpen={open} />
              </TabsContent>
              <TabsContent value="layers">
                <LayersTab />
              </TabsContent>
              <TabsContent value="insert">
                <InsertTab />
              </TabsContent>
            </Tabs>
          </SidePanel>
        )}
        <Canvas page={page} viewport={viewport} zoom={zoom} preview={preview}>
          <Frame data={JSON.stringify(page.content)} />
        </Canvas>
        {!preview && <StylePanel page={page} />}
      </div>
      {!preview && (
        <FloatingToolbar aria-label="Canvas" className="bottom-2.5 left-1/2">
          <Tooltip content="Select" side="top">
            <Button
              variant="ghost"
              size="icon"
              aria-label="Select"
              data-state="on"
            >
              <MousePointer2 />
            </Button>
          </Tooltip>
          <span aria-hidden className="mx-0.5 h-4 w-px bg-border" />
          {viewports.map((item) => (
            <Tooltip
              key={item.id}
              content={`${item.label} ${item.width}`}
              side="top"
            >
              <Button
                variant="ghost"
                size="icon"
                aria-label={`${item.label} width`}
                aria-pressed={item.id === viewportId}
                data-state={item.id === viewportId ? "on" : undefined}
                onClick={() => setViewportId(item.id)}
              >
                <item.icon />
              </Button>
            </Tooltip>
          ))}
          <span aria-hidden className="mx-0.5 h-4 w-px bg-border" />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                className="w-17.5 justify-between px-2.5"
                aria-label="Zoom"
              >
                {zoom === "fit" ? "Fit" : `${zoom}%`}
                <ChevronDown className="size-2!" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent side="top" align="center">
              <DropdownMenuItem onSelect={() => setZoom("fit")}>
                Zoom to fit
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              {[50, 75, 100].map((value) => (
                <DropdownMenuItem key={value} onSelect={() => setZoom(value)}>
                  {value}%
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <span aria-hidden className="mx-0.5 h-4 w-px bg-border" />
          <Tooltip content="Undo (⌘Z)" side="top">
            <Button
              variant="ghost"
              size="icon"
              aria-label="Undo"
              disabled={!canUndo}
              onClick={() => actions.history.undo()}
            >
              <Undo2 />
            </Button>
          </Tooltip>
          <Tooltip content="Redo (⇧⌘Z)" side="top">
            <Button
              variant="ghost"
              size="icon"
              aria-label="Redo"
              disabled={!canRedo}
              onClick={() => actions.history.redo()}
            >
              <Redo2 />
            </Button>
          </Tooltip>
        </FloatingToolbar>
      )}
    </div>
  );
}

export default function PageEditor() {
  const { pageId } = useParams({ from: "/admin/pages/$pageId/edit" });
  const page = useQuery(pageOptions(pageId));
  const changes = useRef<Changes | null>(null);
  if (page.isPending) return <Loading />;
  if (page.isError)
    return (
      <main
        id="main-content"
        className="grid h-dvh place-content-center gap-2.5 bg-panel"
      >
        <QueryError error={page.error} retry={() => page.refetch()} />
        <Link to="/admin/pages">Back to pages</Link>
      </main>
    );
  return (
    <TooltipProvider delayDuration={400}>
      <main id="main-content">
        <Editor
          key={pageId}
          resolver={resolver}
          onRender={RenderNode}
          indicator={{ success: "#0099ff", error: "#f24a58", thickness: 2 }}
          onNodesChange={(query) => changes.current?.(() => query.serialize())}
        >
          <EditorChrome page={page.data} changes={changes} />
        </Editor>
      </main>
    </TooltipProvider>
  );
}
