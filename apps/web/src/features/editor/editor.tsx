import {
  Editor,
  Frame,
  NodeProvider,
  ROOT_NODE,
  useEditor,
} from "@craftjs/core";
import {
  defaultOverlaySettings,
  effectiveStyle,
  isModePageSlug,
  isOverlaySlug,
  isPartSlug,
  isReadOnly,
  localisedPath,
  overlayHref,
  overlayName,
  overlayPreviewParam,
  overlaySettingsSchema,
  type Page,
  type PageContent,
  pageHasAddress,
  pagePath,
  pageSchema,
  pageTranslationSchema,
  type SiteLanguageCode,
  type Styles,
  siteLanguage,
  sitePartSlugs,
} from "@repo/contracts";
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
  toast,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Link,
  useNavigate,
  useParams,
  useSearch,
} from "@tanstack/react-router";
import {
  ArrowLeft,
  ChevronDown,
  Copy,
  ExternalLink,
  Eye,
  FileText,
  History,
  Languages,
  MousePointer2,
  Plus,
  Redo2,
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
import { ImportedBadge } from "../admin/import-site";
import { PageHistoryDialog } from "../admin/page-history";
import { usePublishChecks } from "../admin/publish-checks";
import {
  adminKey,
  pageOptions,
  pagesOptions,
  siteLanguagesOptions,
  translationOptions,
  translationsOptions,
  translationsPath,
} from "../admin/queries";
import { closedHistory, type PageHistorySearch } from "../admin/search";
import { DraftedByAgent } from "../agent-tools/agent-handoff";
import { sessionOptions } from "../auth/queries";
import { TestWithAgent } from "../experiments/test-with-agent";
import { formsQueryKey } from "../forms/api";
import { EditorMedia } from "../media/editor-media";
import { SiteContext, useSite } from "../site/kit/editable";
import { FormScreenScope, forgetFormScreens } from "../site/kit/form-screen";
import { primitives, upgradeContent } from "../site/primitives";
import {
  type Changes,
  inOverlay,
  isTyping,
  noteDraft,
  type Persist,
  SaveStatus,
  settingsSaved,
  trackSettingsSave,
  useAutosave,
  workspaceOpen,
} from "./autosave";
import { insertables, insertGroups, siteInsertables } from "./blocks";
import { CommentsLayer } from "./comments/layer";
import { CommentsPanel, CommentTool } from "./comments/panel";
import {
  PresenceAvatars,
  SoftLockBanner,
  usePagePresence,
  useSoftLock,
} from "./comments/presence";
import { useComments } from "./comments/state";
import { iconFor } from "./icons";
import { useImageDrop } from "./image-drop";
import { ImportedImages } from "./imported-images";
import { Breadcrumb, LayersTab } from "./layers";
import { BreakpointContext, FrameStyleSections } from "./layout-panel";
import { OverlayContext, RenderNode } from "./overlay";
import {
  OverlayTab,
  overlayPreviewPath,
  useOverlaySettings,
} from "./overlay-panel";
import {
  OverlayStage,
  StageControls,
  stageHeights,
  useBehind,
  useEditorSearch,
} from "./overlay-stage";
import { EditCopyWithAgent, PageEditsReview } from "./page-edits";
import {
  PageCode,
  PageKeepOpen,
  PagePassword,
  PageSharing,
  PageTemplate,
} from "./page-settings";
import { resolver } from "./panels";
import { PublishControls } from "./publish-menu";
import { StyleStateProvider } from "./style-state";
import { TranslateWithAgent } from "./translate";
import {
  isNewerDraft,
  knowDraft,
  useTranslationSave,
} from "./translation-save";
import { type ViewportId, viewports } from "./viewports";

/** Editing an experiment's variant instead of the page's draft. */
export type VariantMode = {
  title: string;
  backLabel: string;
  back: () => Promise<void> | void;
  persist: Persist;
};

/** Editing a page's translation into another language (PRD 54). */
export type TranslationMode = {
  language: SiteLanguageCode;
  persist: Persist;
  /**
   * An overlay's own settings (PRD 88, part C): its translation is drawn
   * with them, as the site shows it, whatever its copy kept.
   */
  overlay?: unknown;
  // Set when a newer draft was saved elsewhere: loads it onto the canvas.
  reload?: () => void;
};

type InsertName = string;
// Sections go on the page itself.
const pageLevel = new Set(["Section", ...siteInsertables]);

function blockLabel(name: string) {
  const block = (
    resolver as Record<string, { craft?: { displayName?: string } }>
  )[name];
  return block?.craft?.displayName ?? name;
}

/** The blocks to add; `hide` leaves some out (a form's screens, PRD 87). */
export function InsertTab({ hide }: { hide?: ReadonlySet<string> } = {}) {
  const { connectors, actions, query } = useEditor();
  const groups = insertGroups
    .map(
      ([title, names]) => [title, names.filter((n) => !hide?.has(n))] as const,
    )
    .filter(([, names]) => names.length > 0);
  // A click adds into the selected container (or next to the selected block).
  function insert(name: InsertName) {
    const make = insertables[name];
    if (!make) return;
    const tree = query.parseReactElement(make()).toNodeTree();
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
      // A container that takes only some blocks (tabs take tabs) gets the
      // new block next to it instead.
      if (
        node.data.isCanvas &&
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
    actions.addNodeTree(tree, parent, index);
    actions.selectNode(tree.rootNodeId);
  }
  return (
    <>
      {groups.map(([title, names]) => (
        <PanelSection key={title} title={title}>
          {names.map((name) => {
            const Icon = iconFor(name);
            return (
              <PanelRow
                key={name}
                ref={(element: HTMLButtonElement | null) => {
                  const make = insertables[name];
                  if (element && make) connectors.create(element, make());
                }}
                icon={<Icon />}
                iconClassName="text-tint"
                label={blockLabel(name)}
                trailing={<Plus className="size-3" />}
                onClick={() => insert(name)}
              />
            );
          })}
        </PanelSection>
      ))}
      <p className="px-2.5 pt-1 text-(--fr-text-muted) leading-[1.6]">
        Drag a block onto the canvas, or click to add it to the selection. Drop
        an image file on the canvas to upload it and place it there.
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

/** A translation's own title and description; its address follows the page's. */
function TranslationDetails({
  page,
  language,
}: {
  page: Page;
  language: SiteLanguageCode;
}) {
  const { save } = useTranslationSave(page.id, language);
  const addressed = !sitePartSlugs.includes(page.slug);
  return (
    <PageDetails
      page={page}
      save={save}
      addressReadOnly={addressed ? localisedPath(language, page.slug) : null}
      note={`${addressed ? "The address follows the page's own. " : ""}Blocks you add or move here change this translation only.`}
    />
  );
}

/** The right panel when the page itself is selected: its details. */
type DetailsChange = Partial<Pick<Page, "title" | "slug" | "description">>;

/** Saves a page's title, address or description, beside its draft. */
function useDetailsSave(
  page: Page,
  onError: () => void,
  save?: (input: DetailsChange) => Promise<unknown>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: DetailsChange) =>
      trackSettingsSave(
        (async () => {
          if (save) return save(input);
          const saved = await post(
            `/api/admin/pages/${encodeURIComponent(page.id)}`,
            pageSchema,
            input,
            "PATCH",
          );
          noteDraft(saved);
          queryClient.setQueryData(pageOptions(page.id).queryKey, saved);
        })(),
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: adminKey });
    },
    onError,
  });
}

function PageDetails({
  page,
  save,
  addressReadOnly,
  note,
}: {
  page: Page;
  /** Saves elsewhere than the page itself (a translation's draft). */
  save?: (input: DetailsChange) => Promise<unknown>;
  /** Shown instead of the address field; null hides the address. */
  addressReadOnly?: string | null;
  note?: string;
}) {
  const [title, setTitle] = useState(page.title);
  const [slug, setSlug] = useState(page.slug);
  const [description, setDescription] = useState(page.description);
  useEffect(() => {
    setTitle(page.title);
    setSlug(page.slug);
    setDescription(page.description);
  }, [page.title, page.slug, page.description]);
  const update = useDetailsSave(
    page,
    () => {
      setTitle(page.title);
      setSlug(page.slug);
      setDescription(page.description);
    },
    save,
  );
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
      {addressReadOnly === undefined ? (
        <PropertyRow label="Address" htmlFor="page-slug">
          <Input
            id="page-slug"
            value={slug}
            onChange={(event) => setSlug(event.target.value)}
            onBlur={(event) => commit("slug", event.target.value)}
          />
        </PropertyRow>
      ) : (
        addressReadOnly !== null && (
          <PropertyRow label="Address" htmlFor="page-slug">
            <Input id="page-slug" value={addressReadOnly} readOnly disabled />
          </PropertyRow>
        )
      )}
      {addressReadOnly === undefined &&
        page.status === "published" &&
        slug.trim() &&
        slug.trim() !== page.slug && (
          <p className="pl-2.5 text-(--fr-text-muted) leading-[1.5]">
            {pagePath(page.slug)} will send visitors to the new address.
          </p>
        )}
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
      {note && (
        <p className="px-2.5 text-(--fr-text-muted) leading-[1.6]">{note}</p>
      )}
      <div className="pl-2.5">
        <Feedback error={update.error?.message} />
      </div>
    </PanelSection>
  );
}

/**
 * An overlay's name in the top bar (PRD 88): a click renames it in place,
 * Enter or leaving keeps it, Escape puts it back. Viewers read it.
 */
function OverlayTitle({ page }: { page: Page }) {
  const session = useQuery(sessionOptions);
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(page.title);
  useEffect(() => setTitle(page.title), [page.title]);
  const update = useDetailsSave(page, () => setTitle(page.title));
  if (isReadOnly(session.data?.user.role))
    return <span className="truncate">{page.title}</span>;
  if (!editing)
    return (
      <Tooltip content="Rename">
        <button
          type="button"
          aria-label={`Rename ${page.title}`}
          onClick={() => setEditing(true)}
          className="min-w-0 truncate rounded-sm px-1 outline-none hover:bg-button focus-visible:ring-2 focus-visible:ring-ring"
        >
          {title}
        </button>
      </Tooltip>
    );
  const commit = () => {
    setEditing(false);
    const next = title.trim();
    if (next && next !== page.title) update.mutate({ title: next });
    else setTitle(page.title);
  };
  return (
    <Input
      autoFocus
      aria-label="Overlay name"
      value={title}
      maxLength={200}
      onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => setTitle(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
        if (event.key === "Escape") {
          setTitle(page.title);
          setEditing(false);
        }
      }}
      className="h-6 w-56"
    />
  );
}

/** An overlay's link in the top bar: a click copies it. */
function OverlayLinkBadge({ name }: { name: string }) {
  const href = overlayHref(name);
  return (
    <Tooltip content="Copy its link: any button can open it">
      <button
        type="button"
        aria-label={`Copy the link ${href}`}
        onClick={() =>
          void navigator.clipboard
            .writeText(href)
            .then(() => toast.success(`Copied ${href}`))
            .catch(() => toast.error("The browser didn't allow copying."))
        }
        className="flex h-4.5 shrink-0 items-center gap-1 rounded-sm bg-button px-1.25 font-mono text-[11px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        {href}
        <Copy aria-hidden className="size-2.5" />
      </button>
    </Tooltip>
  );
}

/** An overlay's right panel, with its frame or nothing selected: two tabs. */
function OverlayPanels({ page }: { page: Page }) {
  const [search, setSearch] = useEditorSearch();
  return (
    <Tabs
      value={search.panel ?? "overlay"}
      onValueChange={(panel) =>
        setSearch({ panel: panel === "style" ? "style" : "overlay" })
      }
    >
      <TabsList className="pb-2.5">
        <TabsTrigger value="overlay">Overlay</TabsTrigger>
        <TabsTrigger value="style">Style</TabsTrigger>
      </TabsList>
      <TabsContent value="overlay">
        <OverlayTab page={page} />
        <EditCopyWithAgent page={page} />
      </TabsContent>
      <TabsContent value="style">
        {/* The frame is the overlay's root layer. */}
        <NodeProvider id={ROOT_NODE}>
          <FrameStyleSections />
        </NodeProvider>
      </TabsContent>
    </Tabs>
  );
}

function StylePanel({
  page,
  variant,
  translation,
  saveDraft,
}: {
  page: Page;
  variant?: boolean;
  translation?: SiteLanguageCode;
  /** Saves what's typed, before the page is saved as a template. */
  saveDraft: () => Promise<unknown>;
}) {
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
        // A section on the page itself, outside any split test.
        section:
          node.data.parent === ROOT_NODE && node.data.name !== "SplitTest",
        hidden: node.data.hidden,
        primitive: node.data.name in primitives,
      },
    };
  });
  const isPage = !selected || selected.id === ROOT_NODE;
  // An overlay (PRD 79, part C; PRD 88): its frame, with its settings.
  const frame = isOverlaySlug(page.slug) && isPage && !variant && !translation;
  if (frame)
    return (
      <SidePanel
        side="right"
        aria-label="Style"
        className="max-[1023px]:hidden"
      >
        <div className="flex h-12.75 shrink-0 items-center pl-1.25">
          <span className="font-[550] text-foreground">Frame</span>
        </div>
        <OverlayPanels page={page} />
      </SidePanel>
    );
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
      {!isPage && <Breadcrumb id={selected.id} />}
      {isPage && !variant && !translation && (
        // The header, footer and not-found page keep their addresses.
        <PageDetails
          page={page}
          addressReadOnly={pageHasAddress(page.slug) ? undefined : null}
        />
      )}
      {isPage && !variant && !translation && pageHasAddress(page.slug) && (
        <>
          <PageSharing page={page} />
          <PagePassword page={page} />
          <PageKeepOpen page={page} />
          <PageTemplate page={page} saveDraft={saveDraft} />
        </>
      )}
      {isPage && !variant && !translation && !isPartSlug(page.slug) && (
        <PageCode page={page} />
      )}
      {isPage &&
        !variant &&
        !translation &&
        !sitePartSlugs.includes(page.slug) && <EditCopyWithAgent page={page} />}
      {isPage && translation && (
        <>
          <TranslationDetails page={page} language={translation} />
          <TranslateWithAgent page={page} language={translation} />
        </>
      )}
      {isPage && variant && (
        <p className="px-2.5 text-(--fr-text-muted)">
          This variant replaces the whole page for the visitors it is shown to.
          Select a block to style it.
        </p>
      )}
      {!isPage && !selected.primitive && (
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
      {selected?.section &&
        !variant &&
        !translation &&
        !isPartSlug(page.slug) && (
          <TestWithAgent
            key={selected.id}
            page={page}
            sectionId={selected.id}
            sectionName={selected.name}
          />
        )}
      {!selected && (
        <p className="px-2.5 pt-2.5 text-(--fr-text-muted) leading-[1.6]">
          Select a block on the canvas or in Layers to style it.
        </p>
      )}
    </SidePanel>
  );
}

export function Canvas({
  page,
  viewport,
  height,
  note,
  zoom,
  preview,
  aside,
  children,
}: {
  page: Pick<Page, "title">;
  viewport: (typeof viewports)[number];
  /**
   * A screen's height (an overlay's stage, PRD 88): the frame is that tall
   * and fits whole, instead of growing with the page.
   */
  height?: number;
  /** Said beside the frame's name, above it. */
  note?: ReactNode;
  zoom: number | "fit";
  preview: boolean;
  /** Floats over the canvas, with the overlay layer to draw on. */
  aside?: ReactNode;
  children: ReactNode;
}) {
  const width = viewport.width;
  const scroller = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(1);
  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    // The room around the frame: its sides, and its label and the toolbar.
    const observer = new ResizeObserver(() =>
      setFit(
        Math.max(
          0.1,
          Math.min(
            1,
            (element.clientWidth - 80) / width,
            height ? (element.clientHeight - 200) / height : 1,
          ),
        ),
      ),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [width, height]);
  const scale = zoom === "fit" ? fit : zoom / 100;
  const { actions } = useEditor();
  const overlay = useMemo(() => ({ layer, viewport: scroller }), []);
  const dropping = useImageDrop(scroller, !preview);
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
                style={{ width: Math.round(width * scale) }}
              >
                <span className="flex size-5 items-center justify-center rounded-sm bg-button text-muted-foreground">
                  <viewport.icon className="size-3" />
                </span>
                <span className="truncate font-[550] text-muted-foreground">
                  {page.title}
                </span>
                {note && (
                  <span className="truncate text-muted-foreground opacity-72">
                    {note}
                  </span>
                )}
                <span className="ml-auto shrink-0 text-muted-foreground tabular-nums opacity-72">
                  {height ? `${width} × ${height}` : width}
                </span>
              </div>
            )}
            {/* Isolated, so the page's own stacking (a sticky nav, an
                overlay's stage) stays under the selection layer. */}
            <div
              className="page-editor-frame isolate shrink-0 shadow-[0_0_0_1px_#0000000d,0_2px_8px_#00000014]"
              style={{
                width,
                zoom: scale,
                ...(height
                  ? { height, position: "relative", overflow: "clip" }
                  : {}),
              }}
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
        {dropping && (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-3 z-20 flex items-start justify-center rounded-xl border-2 border-tint border-dashed bg-tint/5 pt-5"
          >
            <span className="rounded-md bg-panel px-2.5 py-1.5 font-[550] text-foreground shadow-toolbar">
              Drop to add an image here
            </span>
          </div>
        )}
        {aside}
      </div>
    </OverlayContext.Provider>
  );
}

/**
 * The page's history (PRD 81, part A), over the editor. The canvas is saved
 * before it opens and before a restore, and a restored draft replaces it.
 */
function EditorHistory({
  pageId,
  save,
  adopt,
  restoreBlocked,
}: {
  pageId: string;
  save: () => Promise<void>;
  adopt: (page: Page, content: Page["content"]) => void;
  /** Why restoring waits: someone else is editing (PRD 83). */
  restoreBlocked?: string;
}) {
  const navigate = useNavigate();
  const search = useSearch({ from: "/admin/pages/$pageId/edit" });
  const go = (view: PageHistorySearch, replace = true) =>
    void navigate({
      to: "/admin/pages/$pageId/edit",
      params: { pageId },
      search: (prev) => ({ ...prev, ...view }),
      replace,
      // The dialog animates itself; a page crossfade per pick lags the keys.
      viewTransition: false,
    });
  return (
    <>
      <Tooltip content="History">
        <Button
          variant="ghost"
          size="icon"
          aria-label="History"
          data-state={search.history ? "on" : undefined}
          onClick={async () => {
            await save().catch(() => undefined);
            go({ history: true }, false);
          }}
        >
          <History />
        </Button>
      </Tooltip>
      <PageHistoryDialog
        pageId={pageId}
        open={!!search.history}
        view={search}
        onView={go}
        onClose={() => go(closedHistory)}
        beforeRestore={async () => {
          await settingsSaved();
          await save();
        }}
        // The canvas gets the content as it loads a page; the cache keeps
        // the draft as saved, so history compares like with like.
        onRestored={(page) => adopt(page, upgradeContent(page.content))}
        restoreBlocked={restoreBlocked}
      />
    </>
  );
}

/**
 * Which language the editor shows, in the top bar (PRD 54): the page itself
 * or one of its translations, and a way to start one that's missing.
 */
function LanguageMenu({
  page,
  current,
  leave,
}: {
  page: Page;
  current?: SiteLanguageCode;
  leave: () => Promise<void>;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const languages = useQuery(siteLanguagesOptions);
  const translations = useQuery(translationsOptions(page.id));
  const start = useMutation({
    mutationFn: async (language: SiteLanguageCode) => {
      await leave();
      return post(translationsPath(page.id), pageTranslationSchema, {
        language,
      });
    },
    onSuccess: (translation) => {
      void queryClient.invalidateQueries({ queryKey: adminKey });
      void navigate({
        to: "/admin/pages/$pageId/edit",
        params: { pageId: page.id },
        search: { language: translation.language },
      });
    },
  });
  const offered = languages.data?.languages ?? [];
  if (!languages.data || (offered.length === 0 && !current)) return null;
  const label = (code: string) => siteLanguage(code)?.name ?? code;
  const go = async (language?: SiteLanguageCode) => {
    if (language === current) return;
    await leave();
    await navigate({
      to: "/admin/pages/$pageId/edit",
      params: { pageId: page.id },
      search: language ? { language } : {},
    });
  };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          className="h-6 gap-1.5 px-1.5 text-muted-foreground"
          aria-label={`Language: ${label(current ?? languages.data.defaultLanguage)}`}
          disabled={start.isPending}
        >
          <Languages className="size-3.5" />
          {label(current ?? languages.data.defaultLanguage)}
          <ChevronDown className="size-2!" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="center">
        <DropdownMenuItem onSelect={() => void go()}>
          {label(languages.data.defaultLanguage)}
          <span className="ml-auto pl-4 text-(--fr-text-muted)">Original</span>
        </DropdownMenuItem>
        {offered.length > 0 && <DropdownMenuSeparator />}
        {offered.map((code) => {
          const translation = translations.data?.translations.find(
            (item) => item.language === code,
          );
          return translation ? (
            <DropdownMenuItem key={code} onSelect={() => void go(code)}>
              {label(code)}
              <span className="ml-auto pl-4 text-(--fr-text-muted)">
                {translation.status === "draft" ? "Draft" : "Published"}
              </span>
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem key={code} onSelect={() => start.mutate(code)}>
              Translate into {label(code)}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function EditorChrome({
  page,
  changes,
  variant,
  translation,
}: {
  page: Page;
  changes: RefObject<Changes | null>;
  variant?: VariantMode;
  translation?: TranslationMode;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  // The block `?node=` names (the site audit's "Open in editor").
  const focusNode = useSearch({
    strict: false,
    select: (search: { node?: string }) => search.node,
  });
  const { actions, query, canUndo, canRedo, enabled, focusDrawn } = useEditor(
    (state, q) => ({
      canUndo: q.history.canUndo(),
      canRedo: q.history.canRedo(),
      enabled: state.options.enabled,
      focusDrawn: Boolean(focusNode && state.nodes[focusNode]?.dom),
    }),
  );
  const autosave = useAutosave(
    page,
    changes,
    variant?.persist ?? translation?.persist,
  );
  const language = translation?.language;
  const livePath = language
    ? localisedPath(language, page.slug)
    : pagePath(page.slug);
  // An overlay (PRD 79, part C): drawn at its own size, opened by its link.
  const overlay = isOverlaySlug(page.slug);
  const ownSettings = useOverlaySettings();
  const pageSettings = translation?.overlay;
  const overlaySettings = useMemo(
    () =>
      pageSettings === undefined
        ? ownSettings
        : (overlaySettingsSchema.safeParse(pageSettings).data ?? null),
    [ownSettings, pageSettings],
  );
  const pages = useQuery({ ...pagesOptions, enabled: overlay });
  const [tab, setTab] = useState("layers");
  const [viewportId, setViewportId] = useState<ViewportId>("desktop");
  // Opens at the `?node=` block once it's drawn: selected, on the first
  // breakpoint that shows it and its parents, and scrolled into view.
  const focused = useRef<string | null>(null);
  useEffect(() => {
    if (!focusNode || !focusDrawn || focused.current === focusNode) return;
    focused.current = focusNode;
    const shows = (breakpoint: ViewportId) => {
      for (let id: string | null | undefined = focusNode; id; ) {
        const node = query.node(id).get();
        const style = node?.data.props.style as Styles | undefined;
        if (effectiveStyle(style, breakpoint, "display") === "none")
          return false;
        id = node?.data.parent;
      }
      return true;
    };
    setViewportId(viewports.find((item) => shows(item.id))?.id ?? "desktop");
    actions.selectNode(focusNode);
    // Scrolled to once the canvas has taken the breakpoint's width and zoom:
    // when the block's box holds still for a few frames (two seconds at most).
    let last = "";
    let still = 0;
    let frames = 0;
    const settle = () => {
      const dom = query.node(focusNode).get()?.dom;
      const box = dom?.getBoundingClientRect();
      const at = box ? `${box.top} ${box.width} ${box.height}` : "";
      still = box?.height && at === last ? still + 1 : 0;
      last = at;
      if (still < 3 && ++frames <= 120) {
        requestAnimationFrame(settle);
        return;
      }
      // Only the canvas scrolls (scrollIntoView would move the editor's
      // frame too): a short block to its middle, a tall one from its top
      // with its name tag in view.
      let canvas = dom?.parentElement;
      while (canvas && !/auto|scroll/.test(getComputedStyle(canvas).overflowY))
        canvas = canvas.parentElement;
      if (!canvas || !box) return;
      const top =
        box.top - canvas.getBoundingClientRect().top + canvas.scrollTop;
      const room = canvas.clientHeight - box.height;
      canvas.scrollTo({
        top: room > canvas.clientHeight * 0.4 ? top - room / 2 : top - 40,
        behavior: "smooth",
      });
    };
    requestAnimationFrame(settle);
  }, [focusNode, focusDrawn, query, actions]);
  const [zoom, setZoom] = useState<number | "fit">("fit");
  const viewport =
    viewports.find((item) => item.id === viewportId) ?? viewports[0];
  // An overlay's stage (PRD 88): the page behind it, and Play's clicks.
  const behind = useBehind(overlaySettings);
  const [played, setPlayed] = useState(0);
  // A translation's too (PRD 88, part C): its words, over the page.
  const stage = overlay && !variant;
  // The canvas reads its content once, as it starts.
  const [initialContent] = useState(() =>
    JSON.stringify(upgradeContent(page.content)),
  );
  // Comments, presence and the soft lock (PRD 83), on the page's own draft.
  const own = !variant && !language;
  const comments = useComments({
    pageId: page.id,
    enabled: own,
    viewportId,
    setViewportId,
  });
  const presence = usePagePresence(page.id, own, autosave.state);
  const lock = useSoftLock({
    pageId: page.id,
    enabled: own,
    presence,
    saveState: autosave.state,
    reload: autosave.reload,
  });
  // In view mode (the soft lock), nothing replaces their draft.
  const lockedOut = lock.locked
    ? "Someone else is editing — choose Edit anyway first"
    : undefined;
  // Preview on page: the draft over a live page, for this admin only. The
  // tab opens with the click, so the browser allows it, and loads once the
  // draft is saved.
  async function previewOnPage() {
    const tab = window.open("", "_blank");
    if (!tab) {
      toast.error(
        "The browser blocked the new tab. Allow pop-ups, then try again.",
      );
      return;
    }
    tab.opener = null;
    await settingsSaved().catch(() => undefined);
    await autosave.save().catch(() => undefined);
    const path = overlayPreviewPath(
      overlaySettings,
      (pages.data?.pages ?? [])
        .filter((item) => item.publishedAt)
        .map((item) => item.slug),
    );
    tab.location.href = `${path}?${overlayPreviewParam}=${encodeURIComponent(page.id)}`;
  }
  const backLabel =
    variant?.backLabel ?? (overlay ? "Back to overlays" : "Back to pages");
  const preview = !enabled;
  const setPreview = (on: boolean) =>
    actions.setOptions((options) => {
      options.enabled = !on;
    });

  const translationSave = useTranslationSave(page.id, language ?? "");
  // A newer draft from elsewhere (an agent) replaces the canvas once this
  // tab has nothing unsaved; with unsaved edits, the person's edits win.
  const reload = translation?.reload;
  useEffect(() => {
    if (reload && autosave.state === "saved") reload();
  }, [reload, autosave.state]);
  const publish = useMutation({
    // `forms`: draft forms on it that go live with it (PRD 88).
    mutationFn: async (forms: string[] = []) => {
      await settingsSaved();
      await autosave.save();
      if (language) {
        await translationSave.publish();
        return;
      }
      const saved = await post(
        `/api/admin/pages/${encodeURIComponent(page.id)}/publish`,
        pageSchema,
        forms.length ? { forms } : {},
      );
      queryClient.setQueryData(pageOptions(page.id).queryKey, saved);
      if (forms.length)
        void queryClient.invalidateQueries({ queryKey: formsQueryKey });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: adminKey });
    },
  });
  // The draft is checked before it goes live (PRD 88): an overlay's way
  // in, its pages and its forms; a page's forms.
  const [editorSearch, setSearch] = useEditorSearch();
  // Its teaser's screen (PRD 88, part C): the same canvas, its Page root
  // drawing the teaser instead of the overlay.
  const site = useSite();
  const teaserScreen =
    stage &&
    Boolean(overlaySettings?.teaser.on) &&
    editorSearch.screen === "teaser";
  const checks = usePublishChecks({
    pageId: page.id,
    title: page.title,
    prepare: async () => {
      await settingsSaved();
      await autosave.save();
      const content = JSON.parse(query.serialize()) as PageContent;
      return {
        overlay,
        settings: overlay
          ? (overlaySettingsSchema.safeParse(content.ROOT?.props.overlay)
              .data ?? null)
          : null,
        content,
      };
    },
    publish: (forms) => publish.mutateAsync(forms),
    fix: (section) => {
      actions.selectNode();
      setSearch({ panel: "overlay", section });
    },
  });
  // Its Form blocks show their forms again next time (PRD 88).
  useEffect(() => () => forgetFormScreens(page.id), [page.id]);
  const upToDate =
    page.status === "published" &&
    !page.hasUnpublishedChanges &&
    autosave.state === "saved";
  // A translation's publish says why it failed itself; the page's, through
  // its checks, once their dialog isn't there to say it.
  const publishError = language ? publish.error : checks.error;

  async function open(id: string) {
    await autosave.save().catch(() => undefined);
    await navigate({ to: "/admin/pages/$pageId/edit", params: { pageId: id } });
  }

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      // Keys in a dialog (the page's history) aren't canvas shortcuts, nor
      // are a workspace's over the editor (a form's fields, PRD 88).
      if (inOverlay(event.target) || workspaceOpen()) return;
      if (event.key === "Escape" && preview) {
        setPreview(false);
        return;
      }
      if (isTyping(event.target) || preview) return;
      if (comments.onKey(event) || lock.locked) return;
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
        // Phones hide the title, so the controls take its room and the
        // start's: a split Publish, History and a Reload don't fit in half.
        className="max-md:grid-cols-[auto_0_1fr]"
        start={
          <>
            <Tooltip content={backLabel}>
              <Button
                variant="ghost"
                size="icon"
                aria-label={backLabel}
                onClick={async () => {
                  await autosave.save().catch(() => undefined);
                  if (variant) await variant.back();
                  else if (overlay) await navigate({ to: "/admin/overlays" });
                  else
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
            {stage && !language ? (
              <>
                <OverlayTitle page={page} />
                <OverlayLinkBadge name={overlayName(page.slug)} />
                {overlaySettings?.paused && (
                  <Tooltip content="Nothing opens it by itself on the site until it's resumed in Admin → Overlays">
                    <Badge variant="warning">Paused</Badge>
                  </Tooltip>
                )}
              </>
            ) : (
              <>
                <span className="truncate">{variant?.title ?? page.title}</span>
                {stage ? (
                  <OverlayLinkBadge name={overlayName(page.slug)} />
                ) : (
                  <Badge
                    variant="label"
                    className="h-4.5 rounded-sm bg-button px-1.25 text-muted-foreground"
                  >
                    {/* The coming soon and maintenance pages (PRD 92) have no
                        address: they show at every one while the site isn't
                        live. */}
                    {isModePageSlug(page.slug) ? "Every address" : livePath}
                  </Badge>
                )}
              </>
            )}
            {!variant &&
              (page.importedFrom ? (
                <ImportedBadge from={page.importedFrom} />
              ) : (
                page.draftedByAgent && <DraftedByAgent short />
              ))}
            {!variant && (
              <LanguageMenu
                page={page}
                current={language}
                leave={() => autosave.save().catch(() => undefined)}
              />
            )}
          </span>
        }
        end={
          <>
            <PresenceAvatars people={presence.people} />
            <SaveStatus
              state={autosave.state}
              error={autosave.error}
              reload={autosave.reload}
            />
            {!variant && !language && (
              <EditorHistory
                pageId={page.id}
                save={autosave.save}
                adopt={autosave.adopt}
                restoreBlocked={lockedOut}
              />
            )}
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
            {variant && (
              <Button
                onClick={async () => {
                  await autosave.save().catch(() => undefined);
                  await variant.back();
                }}
              >
                Done
              </Button>
            )}
            {!variant && overlay && !language && (
              <Button variant="secondary" onClick={() => void previewOnPage()}>
                <ExternalLink />
                <span className="max-md:hidden">Preview on page</span>
                <span className="md:hidden">Preview</span>
              </Button>
            )}
            {!variant &&
              page.status === "published" &&
              !isPartSlug(page.slug) &&
              !isModePageSlug(page.slug) && (
                <Button asChild variant="secondary">
                  <a href={livePath} target="_blank" rel="noreferrer">
                    View live
                  </a>
                </Button>
              )}
            {!variant && (
              <PublishControls
                page={page}
                publishing={publish.isPending || checks.pending}
                upToDate={upToDate}
                onPublish={language ? () => publish.mutate([]) : checks.start}
                beforeSchedule={checks.schedule}
                // A translation publishes on its own; scheduling and
                // preview links are the page's (PRD 81, part B).
                extras={!language}
                save={async () => {
                  await settingsSaved();
                  await autosave.save();
                }}
                locked={lockedOut}
              />
            )}
          </>
        }
      />
      <SoftLockBanner lock={lock} />
      {publishError && (
        <div className="border-border border-b bg-panel px-2.5 py-1.25">
          <Feedback error={publishError.message} />
        </div>
      )}
      {checks.dialog}
      <FormScreenScope.Provider value={page.id}>
        <StyleStateProvider>
          <div className="flex min-h-0 flex-1">
            {!preview && (
              <SidePanel
                aria-label="Pages and layers"
                // In view mode the panels stay, faded and out of reach, so
                // nothing moves as it starts or ends.
                inert={lock.locked}
                className={cn(
                  "max-[809px]:hidden",
                  lock.locked && "opacity-60",
                )}
              >
                <Tabs value={tab} onValueChange={setTab}>
                  <TabsList className="py-2.5">
                    {!variant && <TabsTrigger value="pages">Pages</TabsTrigger>}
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
            <Canvas
              page={
                stage ? { title: behind.page?.title ?? "Plain canvas" } : page
              }
              viewport={viewport}
              height={stage ? stageHeights[viewportId] : undefined}
              note={
                stage &&
                viewportId === "phone" &&
                overlaySettings?.phone === "hidden"
                  ? "Not on phones: only its link opens it here"
                  : undefined
              }
              zoom={zoom}
              preview={preview}
              aside={
                // Agents' copy edits are for the page's own draft.
                !preview && !variant && !language ? (
                  <>
                    <CommentsLayer state={comments} locked={lock.locked} />
                    <PageEditsReview page={page} autosave={autosave} />
                    {/* An imported page's images still on the old site (PRD 66). */}
                    {page.importedFrom && (
                      <ImportedImages importedFrom={page.importedFrom} />
                    )}
                  </>
                ) : null
              }
            >
              {stage ? (
                <OverlayStage
                  title={page.title}
                  settings={overlaySettings ?? defaultOverlaySettings("modal")}
                  viewportId={viewportId}
                  behindId={behind.page?.id ?? null}
                  play={played}
                  teaser={
                    teaserScreen
                      ? (overlaySettings?.teaser.position ?? null)
                      : null
                  }
                >
                  <SiteContext.Provider
                    value={teaserScreen ? { ...site, teaser: true } : site}
                  >
                    <Frame data={initialContent} />
                  </SiteContext.Provider>
                </OverlayStage>
              ) : (
                <Frame data={initialContent} />
              )}
            </Canvas>
            {!preview && comments.mode && <CommentsPanel state={comments} />}
            {!preview && !comments.mode && (
              <BreakpointContext.Provider value={viewportId}>
                <div
                  inert={lock.locked}
                  className={cn("contents", lock.locked && "[&>*]:opacity-60")}
                >
                  <StylePanel
                    page={page}
                    variant={!!variant}
                    translation={language}
                    saveDraft={autosave.save}
                  />
                </div>
              </BreakpointContext.Provider>
            )}
          </div>
        </StyleStateProvider>
      </FormScreenScope.Provider>
      {!preview && (
        <FloatingToolbar aria-label="Canvas" className="bottom-2.5 left-1/2">
          <Tooltip
            content={lock.locked ? "Select: viewing only, for now" : "Select"}
            side="top"
          >
            <Button
              variant="ghost"
              size="icon"
              aria-label="Select"
              // In view mode nothing on the canvas can be selected.
              aria-pressed={!comments.mode && !lock.locked}
              data-state={comments.mode || lock.locked ? undefined : "on"}
              onClick={() => comments.setMode(false)}
            >
              <MousePointer2 />
            </Button>
          </Tooltip>
          <CommentTool state={comments} />
          <span aria-hidden className="mx-0.5 h-4 w-px bg-border" />
          {stage && (
            <>
              <StageControls
                settings={overlaySettings}
                onPlay={() => setPlayed((count) => count + 1)}
              />
              <span aria-hidden className="mx-0.5 h-4 w-px bg-border" />
            </>
          )}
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
              disabled={!canUndo || lock.locked}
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
              disabled={!canRedo || lock.locked}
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

function EditorError({ error, retry }: { error: Error; retry: () => void }) {
  return (
    <main
      id="main-content"
      className="grid h-dvh place-content-center gap-2.5 bg-panel"
    >
      <QueryError error={error} retry={retry} />
      <Link to="/admin/pages">Back to pages</Link>
    </main>
  );
}

/** A translation in the editor: the page with the translation's draft. */
function TranslationEditor({
  page,
  language,
}: {
  page: Page;
  language: SiteLanguageCode;
}) {
  // Refetched on focus and every half minute, so a draft an agent saved
  // shows up while the editor is open.
  const translation = useQuery({
    ...translationOptions(page.id, language),
    refetchInterval: 30_000,
    refetchOnWindowFocus: "always",
  });
  const { save } = useTranslationSave(page.id, language);
  const persist = useCallback<Persist>(
    async (content) => {
      await save({ content });
    },
    [save],
  );
  // The draft on the canvas; a newer one remounts the editor with it.
  const [loaded, setLoaded] = useState<string | null>(null);
  const latest = translation.data?.updatedAt ?? null;
  if (latest && loaded === null) {
    knowDraft(page.id, language, latest);
    setLoaded(latest);
  }
  const newer =
    latest !== null &&
    loaded !== null &&
    latest !== loaded &&
    isNewerDraft(page.id, language, latest);
  const reload = useCallback(() => {
    if (!latest) return;
    knowDraft(page.id, language, latest);
    setLoaded(latest);
  }, [page.id, language, latest]);
  const overlay = isOverlaySlug(page.slug)
    ? (page.content.ROOT?.props.overlay ?? null)
    : undefined;
  const mode = useMemo(
    () => ({
      language,
      persist,
      reload: newer ? reload : undefined,
      overlay,
    }),
    [language, persist, newer, reload, overlay],
  );
  if (translation.isPending) return <Loading />;
  if (translation.isError)
    return (
      <EditorError
        error={translation.error}
        retry={() => translation.refetch()}
      />
    );
  const { title, description, content, status, hasUnpublishedChanges } =
    translation.data;
  return (
    <EditorShell
      key={loaded ?? ""}
      page={{
        ...page,
        title,
        description,
        content,
        status,
        hasUnpublishedChanges,
        publishedAt: translation.data.publishedAt,
        updatedAt: translation.data.updatedAt,
      }}
      translation={mode}
    />
  );
}

export default function PageEditor() {
  const { pageId } = useParams({ from: "/admin/pages/$pageId/edit" });
  // Only the language: opening the history doesn't render the editor again.
  const language = useSearch({
    from: "/admin/pages/$pageId/edit",
    select: (search) => search.language,
  });
  const page = useQuery(pageOptions(pageId));
  if (page.isPending) return <Loading />;
  if (page.isError)
    return <EditorError error={page.error} retry={() => page.refetch()} />;
  if (language)
    return (
      <TranslationEditor
        key={`${pageId}:${language}`}
        page={page.data}
        language={language}
      />
    );
  return <EditorShell key={pageId} page={page.data} />;
}

/** The full-window editor over a page, or over a variant of it. */
export function EditorShell({
  page,
  variant,
  translation,
}: {
  page: Page;
  variant?: VariantMode;
  translation?: TranslationMode;
}) {
  const changes = useRef<Changes | null>(null);
  return (
    <TooltipProvider delayDuration={400}>
      <main id="main-content">
        <SiteContext.Provider
          value={{
            nav: "light",
            part: isPartSlug(page.slug),
            overlay: isOverlaySlug(page.slug),
          }}
        >
          <EditorMedia>
            <Editor
              resolver={resolver}
              onRender={RenderNode}
              indicator={{ success: "#0099ff", error: "#f24a58", thickness: 2 }}
              onNodesChange={(query) =>
                changes.current?.(() => query.serialize())
              }
            >
              <EditorChrome
                page={page}
                changes={changes}
                variant={variant}
                translation={translation}
              />
            </Editor>
          </EditorMedia>
        </SiteContext.Provider>
      </main>
    </TooltipProvider>
  );
}
