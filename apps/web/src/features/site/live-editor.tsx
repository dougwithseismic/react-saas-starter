/*
 * Editing on the live site, for admins. Loaded only for a session whose role
 * is admin, and the tools appear only once the server has answered an admin
 * request: the role on the client decides whether to ask, the server decides
 * the answer. Every save and publish goes through the same role-checked admin
 * routes as the full editor.
 *
 * Each part of the page (shared header, the page, shared footer) is its own
 * Craft editor over its draft, saving itself; one floating card styles the
 * selected block, and Publish publishes every part with unpublished changes.
 */
import { Editor, Frame, ROOT_NODE, useEditor } from "@craftjs/core";
import {
  type Breakpoint,
  breakpointMax,
  type NavMode,
  type Page,
  pageSchema,
  type SiteAnswer,
  type SiteBooking,
  type SiteCourse,
  type SiteEvents,
  type SiteNewsletter,
  type SiteStore,
  type SiteTerm,
} from "@repo/contracts";
import {
  Badge,
  Button,
  cn,
  PanelSection,
  PropertyRow,
  Switch,
  Tooltip,
  TooltipProvider,
} from "@repo/ui";
import {
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  Check,
  ExternalLink,
  Pencil,
  Redo2,
  Trash2,
  Undo2,
  X,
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
import { createPortal } from "react-dom";
import { PageLoading } from "../../components/query-state";
import { post } from "../../lib/api";
import { adminKey, pageOptions, pagesOptions } from "../admin/queries";
import {
  ChangedElsewhere,
  type Changes,
  isTyping,
  type SaveState,
  useAutosave,
} from "../editor/autosave";
import { Breadcrumb } from "../editor/layers";
import { BreakpointContext } from "../editor/layout-panel";
import { OverlayContext, RenderNode } from "../editor/overlay";
import { resolver } from "../editor/panels";
import { StyleStateProvider } from "../editor/style-state";
import { GlossaryTerms } from "../glossary/links";
import { EditorMedia } from "../media/editor-media";
import { CanvasEditorsProvider } from "./kit/canvas-text";
import { SiteContext } from "./kit/editable";
import { PageFieldSuggest } from "./kit/field-picker";
import { PageDataProvider } from "./kit/page-data";
import { primitives, upgradeContent } from "./primitives";
import type { SiteResult } from "./queries";
import { footerSpotting, SpottingContext } from "./spotting/state";

type RegionKey = "header" | "page" | "footer";
type Region = { key: RegionKey; id: string; part: boolean };
type Handle = {
  save: () => Promise<void>;
  reload: () => Promise<void>;
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
};

export default function LiveSite({
  data,
  nav,
  page: visitorPage,
  editing,
  onEditing,
}: {
  data: NonNullable<SiteResult>;
  nav: NavMode;
  /** The page as visitors see it, kept up while an edit's drafts load. */
  page: ReactNode;
  editing: boolean;
  onEditing: (editing: boolean) => void;
}) {
  // A 401 or 403 here means the server doesn't see an admin: no tools.
  const pages = useQuery({ ...pagesOptions, retry: false });
  const regions = useMemo(() => {
    if (!pages.data) return [];
    const idFor = (slug: string | undefined) =>
      pages.data.pages.find((page) => page.slug === slug)?.id;
    const found: [RegionKey, string | undefined, boolean][] = [
      ["header", data.header?.slug, true],
      ["page", data.page.slug, false],
      ["footer", data.footer?.slug, true],
    ];
    return found.flatMap(([key, slug, part]) => {
      const id = idFor(slug);
      return id ? [{ key, id, part }] : [];
    });
  }, [pages.data, data]);
  const page = pages.data?.pages.find((item) => item.slug === data.page.slug);

  // The visitor's page is drawn beside this, by the site, so these branches
  // only add or swap the tools and never draw the page again.
  if (!pages.isSuccess || !page) return null;
  if (editing)
    return (
      <TooltipProvider delayDuration={400}>
        {/* The Features menu shows spotting's switch as the site does. */}
        <SpottingContext.Provider value={footerSpotting(data.footer?.content)}>
          <EditorMedia initial={data.media}>
            <CanvasEditorsProvider>
              <EditSession
                fallback={visitorPage}
                regions={regions}
                nav={nav}
                store={data.store}
                course={data.course}
                newsletter={data.newsletter}
                events={data.events}
                booking={data.booking}
                answer={data.answer}
                term={data.term}
                onDone={() => onEditing(false)}
              />
            </CanvasEditorsProvider>
          </EditorMedia>
        </SpottingContext.Provider>
      </TooltipProvider>
    );
  const unpublished = pages.data.pages.some(
    (item) =>
      regions.some((region) => region.id === item.id) &&
      item.hasUnpublishedChanges,
  );
  return (
    <TooltipProvider delayDuration={400}>
      {/* Steps aside while the admin writes in the page (the `writing`
          variant, app/styles.css), so it never sits over the field (a live
          room's message box, a reply). */}
      <div
        role="toolbar"
        aria-label="Admin"
        className="fixed bottom-5 left-1/2 z-[60] flex w-max -translate-x-1/2 items-center gap-1.25 rounded-[calc(var(--fr-radius)+5px)] bg-panel p-1.25 text-foreground text-xs shadow-toolbar motion-safe:transition-[translate,opacity] motion-safe:duration-200 writing:pointer-events-none writing:translate-y-[calc(100%+1.25rem)] writing:opacity-0"
      >
        <Button onClick={() => onEditing(true)}>
          <Pencil />
          Edit {data.missing ? "not-found page" : "page"}
        </Button>
        <Tooltip content="Open in the full editor" side="top">
          <Button variant="ghost" size="icon" asChild>
            <Link
              to="/admin/pages/$pageId/edit"
              params={{ pageId: page.id }}
              aria-label="Open in the full editor"
            >
              <ExternalLink />
            </Link>
          </Button>
        </Tooltip>
        {unpublished && (
          <Badge variant="warning" className="h-7.5 rounded-md px-2.5">
            Unpublished changes
          </Badge>
        )}
      </div>
    </TooltipProvider>
  );
}

function EditSession({
  fallback,
  regions,
  nav,
  store,
  course,
  newsletter,
  events,
  booking,
  answer,
  term,
  onDone,
}: {
  /** The page as visitors see it, kept up while the drafts load. */
  fallback: ReactNode;
  regions: Region[];
  nav: NavMode;
  /** On a store page (PRD 93), the product or category it shows. */
  store?: SiteStore;
  /** On a course page or lesson (PRD 99), the course. */
  course?: SiteCourse;
  /** On a newsletter address (PRD 100), the post or the archive. */
  newsletter?: SiteNewsletter;
  /** On an events address (PRD 147), the event or the list. */
  events?: SiteEvents;
  /** At /book/<slug> (PRD 156, part D), the booking type. */
  booking?: SiteBooking;
  /** At /answers/<slug> (PRD 159, part A), the answer. */
  answer?: SiteAnswer;
  /** At /glossary/<slug> (PRD 159, part A), the glossary term. */
  term?: SiteTerm;
  onDone: () => void;
}) {
  const queryClient = useQueryClient();
  const drafts = useQueries({
    queries: regions.map((region) => pageOptions(region.id)),
  });
  const handles = useRef(new Map<RegionKey, Handle>());
  const [states, setStates] = useState<Partial<Record<RegionKey, SaveState>>>(
    {},
  );
  const [active, setActive] = useState<RegionKey>("page");
  // Undo follows the part last edited, not the part last clicked.
  const [lastEdited, setLastEdited] = useState<RegionKey | null>(null);
  const [panel, setPanel] = useState<HTMLDivElement | null>(null);
  const [, rerender] = useState(0);
  const layer = useRef<HTMLDivElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const overlay = useMemo(() => ({ layer, viewport }), []);

  const register = useCallback((key: RegionKey, handle: Handle) => {
    const previous = handles.current.get(key);
    handles.current.set(key, handle);
    if (
      previous?.canUndo !== handle.canUndo ||
      previous?.canRedo !== handle.canRedo
    )
      rerender((count) => count + 1);
  }, []);
  const onState = useCallback((key: RegionKey, state: SaveState) => {
    if (state === "pending") setLastEdited(key);
    setStates((current) =>
      current[key] === state ? current : { ...current, [key]: state },
    );
  }, []);
  const saveAll = useCallback(
    () =>
      Promise.all([...handles.current.values()].map((handle) => handle.save())),
    [],
  );

  const loaded = drafts.every((draft) => draft.data);
  const pending = Object.values(states).some((state) => state !== "saved");
  const failed = Object.values(states).includes("error");
  // A part saved elsewhere since it loaded: its autosave has stopped.
  const changed = (Object.keys(states) as RegionKey[]).filter(
    (key) => states[key] === "conflict",
  );
  const reloadChanged = () =>
    Promise.all(changed.map((key) => handles.current.get(key)?.reload())).then(
      () => undefined,
    );
  const unpublished = drafts.flatMap((draft) =>
    draft.data &&
    (draft.data.status !== "published" || draft.data.hasUnpublishedChanges)
      ? [draft.data]
      : [],
  );

  const publish = useMutation({
    mutationFn: async () => {
      await saveAll();
      const fresh = regions
        .map((region) =>
          queryClient.getQueryData<Page>(pageOptions(region.id).queryKey),
        )
        .filter(
          (page): page is Page =>
            !!page &&
            (page.status !== "published" || page.hasUnpublishedChanges),
        );
      return Promise.all(
        fresh.map((page) =>
          post(
            `/api/admin/pages/${encodeURIComponent(page.id)}/publish`,
            pageSchema,
          ),
        ),
      );
    },
    onSuccess: (published) => {
      for (const page of published)
        queryClient.setQueryData(pageOptions(page.id).queryKey, page);
      void queryClient.invalidateQueries({ queryKey: adminKey });
      void queryClient.invalidateQueries({ queryKey: ["site-page"] });
    },
  });

  async function done() {
    await saveAll().catch(() => undefined);
    void queryClient.invalidateQueries({ queryKey: adminKey });
    onDone();
  }

  const edited = lastEdited ? handles.current.get(lastEdited) : undefined;
  const current =
    edited && (edited.canUndo || edited.canRedo)
      ? edited
      : handles.current.get(active);
  const undoRef = useRef(current);
  undoRef.current = current;
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (!(event.metaKey || event.ctrlKey)) return;
      const key = event.key.toLowerCase();
      // Saving works while typing too (the text passes its words on
      // first), never the browser's Save Page As.
      if (key === "s" && !event.altKey && !event.shiftKey) {
        event.preventDefault();
        void saveAll().catch(() => undefined);
        return;
      }
      if (isTyping(event.target)) return;
      if (key === "z") {
        event.preventDefault();
        if (event.shiftKey) undoRef.current?.redo();
        else undoRef.current?.undo();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [saveAll]);
  const status = failed
    ? "Not saved"
    : pending
      ? "Saving…"
      : unpublished.length
        ? "Draft saved, not published"
        : "Published";

  return (
    <OverlayContext.Provider value={overlay}>
      <div ref={viewport}>
        {loaded ? (
          regions.map((region, index) => {
            const page = drafts[index]?.data;
            if (!page) return null;
            const editor = (
              <EditableRegion
                key={region.id}
                region={region}
                page={page}
                nav={nav}
                store={region.part ? undefined : store}
                course={region.part ? undefined : course}
                newsletter={region.part ? undefined : newsletter}
                events={region.part ? undefined : events}
                booking={region.part ? undefined : booking}
                answer={region.part ? undefined : answer}
                term={region.part ? undefined : term}
                active={active === region.key}
                onActivate={setActive}
                onState={onState}
                register={register}
                panel={panel}
              />
            );
            return region.key === "page" ? (
              <main id="main-content" key={region.id}>
                {editor}
              </main>
            ) : (
              editor
            );
          })
        ) : (
          <>
            <PageLoading />
            {fallback}
          </>
        )}
      </div>
      <div
        ref={layer}
        aria-hidden
        className="pointer-events-none fixed inset-0 z-[55] overflow-hidden"
      />
      <div
        ref={setPanel}
        className="fixed top-3 right-3 z-[60] max-h-[calc(100dvh-6rem)] w-65 overflow-y-auto overscroll-contain rounded-[calc(var(--fr-radius)+10px)] bg-panel px-2.5 text-foreground text-xs shadow-toolbar empty:hidden max-[1023px]:hidden"
      />
      <div
        role="toolbar"
        aria-label="Editing"
        className="fixed bottom-5 left-1/2 z-[60] flex w-max -translate-x-1/2 items-center gap-1.25 rounded-[calc(var(--fr-radius)+5px)] bg-panel p-1.25 text-foreground text-xs shadow-toolbar"
      >
        <Tooltip content="Undo (⌘Z)" side="top">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Undo"
            disabled={!current?.canUndo}
            onClick={() => current?.undo()}
          >
            <Undo2 />
          </Button>
        </Tooltip>
        <Tooltip content="Redo (⇧⌘Z)" side="top">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Redo"
            disabled={!current?.canRedo}
            onClick={() => current?.redo()}
          >
            <Redo2 />
          </Button>
        </Tooltip>
        {changed.length ? (
          <ChangedElsewhere reload={reloadChanged} className="px-1.5" />
        ) : (
          <span
            role="status"
            className={cn(
              "whitespace-nowrap px-1.5 text-(--fr-text-muted)",
              failed && "text-destructive",
            )}
          >
            {status}
          </span>
        )}
        <Button
          disabled={
            !loaded || publish.isPending || (!unpublished.length && !pending)
          }
          onClick={() => publish.mutate()}
        >
          {publish.isPending ? "Publishing…" : "Publish"}
        </Button>
        <Button variant="secondary" onClick={() => void done()}>
          <Check />
          Done
        </Button>
      </div>
      {publish.error && (
        <p
          role="alert"
          className="-translate-x-1/2 fixed bottom-20 left-1/2 z-[60] rounded-lg bg-panel px-3 py-2 text-destructive text-xs shadow-toolbar"
        >
          {publish.error.message}
        </p>
      )}
    </OverlayContext.Provider>
  );
}

function EditableRegion({
  region,
  page,
  nav,
  store,
  course,
  newsletter,
  events,
  booking,
  answer,
  term,
  ...rest
}: {
  region: Region;
  page: Page;
  nav: NavMode;
  /** On a store page (PRD 93), the product or category it shows. */
  store?: SiteStore;
  /** On a course page or lesson (PRD 99), the course. */
  course?: SiteCourse;
  /** On a newsletter address (PRD 100), the post or the archive. */
  newsletter?: SiteNewsletter;
  /** On an events address (PRD 147), the event or the list. */
  events?: SiteEvents;
  /** At /book/<slug> (PRD 156, part D), the booking type. */
  booking?: SiteBooking;
  /** At /answers/<slug> (PRD 159, part A), the answer. */
  answer?: SiteAnswer;
  /** At /glossary/<slug> (PRD 159, part A), the glossary term. */
  term?: SiteTerm;
  active: boolean;
  onActivate: (key: RegionKey) => void;
  onState: (key: RegionKey, state: SaveState) => void;
  register: (key: RegionKey, handle: Handle) => void;
  panel: HTMLDivElement | null;
}) {
  const changes = useRef<Changes | null>(null);
  return (
    <SiteContext.Provider
      value={{
        nav,
        part: region.part,
        live: true,
        store,
        course,
        newsletter,
        events,
      }}
    >
      <PageDataProvider
        events={events}
        store={store}
        newsletter={newsletter}
        course={course}
        booking={booking}
        answer={answer}
        term={term}
      >
        <PageFieldSuggest />
        {/* Any edit may mention any term. */}
        <GlossaryTerms terms="all">
          <Editor
            resolver={resolver}
            onRender={RenderNode}
            indicator={{ success: "#0099ff", error: "#f24a58", thickness: 2 }}
            onNodesChange={(query) =>
              changes.current?.(() => query.serialize())
            }
          >
            <RegionInner
              region={region}
              page={page}
              changes={changes}
              {...rest}
            />
          </Editor>
        </GlossaryTerms>
      </PageDataProvider>
    </SiteContext.Provider>
  );
}

function RegionInner({
  region,
  page,
  changes,
  active,
  onActivate,
  onState,
  register,
  panel,
}: {
  region: Region;
  page: Page;
  changes: RefObject<Changes | null>;
  active: boolean;
  onActivate: (key: RegionKey) => void;
  onState: (key: RegionKey, state: SaveState) => void;
  register: (key: RegionKey, handle: Handle) => void;
  panel: HTMLDivElement | null;
}) {
  const autosave = useAutosave(page, changes);
  const { actions, query, selected, canUndo, canRedo } = useEditor(
    (state, q) => {
      const [id] = state.events.selected;
      return {
        selected: id && state.nodes[id] ? id : null,
        canUndo: q.history.canUndo(),
        canRedo: q.history.canRedo(),
      };
    },
  );
  // Only one part holds a selection at a time.
  useEffect(() => {
    if (selected && !active) onActivate(region.key);
  }, [selected, active, onActivate, region.key]);
  const wasActive = useRef(active);
  useEffect(() => {
    if (wasActive.current && !active) actions.selectNode();
    wasActive.current = active;
  }, [active, actions]);
  useEffect(
    () => onState(region.key, autosave.state),
    [autosave.state, onState, region.key],
  );
  useEffect(() => {
    register(region.key, {
      save: autosave.save,
      reload: autosave.reload,
      undo: () => actions.history.undo(),
      redo: () => actions.history.redo(),
      canUndo,
      canRedo,
    });
  });

  useEffect(() => {
    if (!active) return;
    function onKey(event: KeyboardEvent) {
      if (isTyping(event.target) || event.metaKey || event.ctrlKey) return;
      const [id] = query.getEvent("selected").all();
      if (!id) return;
      if (
        (event.key === "Backspace" || event.key === "Delete") &&
        query.node(id).isDeletable()
      ) {
        event.preventDefault();
        actions.delete(id);
      }
      if (event.key === "Escape") {
        const parent = query.node(id).get().data.parent;
        actions.selectNode(parent && parent !== ROOT_NODE ? parent : undefined);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, actions, query]);

  return (
    <StyleStateProvider>
      <Frame data={JSON.stringify(upgradeContent(page.content))} />
      {active && selected && panel
        ? createPortal(<BlockPanel key={selected} id={selected} />, panel)
        : null}
    </StyleStateProvider>
  );
}

/** The breakpoint the site is showing, from its width, as the CSS decides. */
function readBreakpoint(): Breakpoint {
  const width =
    document.querySelector<HTMLElement>("main .site")?.clientWidth ??
    window.innerWidth;
  if (width < breakpointMax.phone) return "phone";
  return width < breakpointMax.tablet ? "tablet" : "desktop";
}

function useBreakpoint() {
  const [breakpoint, setBreakpoint] = useState(readBreakpoint);
  useEffect(() => {
    const update = () => setBreakpoint(readBreakpoint());
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);
  return breakpoint;
}

/** The selected block's settings, as in the full editor's Style panel. */
function BlockPanel({ id }: { id: string }) {
  const { actions, block } = useEditor((state, query) => {
    const node = state.nodes[id];
    if (!node) return { block: null };
    return {
      block: {
        name:
          (node.data.custom?.displayName as string | undefined) ??
          node.data.displayName,
        settings: node.related?.settings,
        deletable: query.node(id).isDeletable(),
        hidden: node.data.hidden,
        primitive: node.data.name in primitives,
      },
    };
  });
  const breakpoint = useBreakpoint();
  if (!block) return null;
  const isPage = id === ROOT_NODE;
  return (
    <>
      <div className="sticky top-0 z-10 flex h-12.75 items-center justify-between bg-panel pl-1.25">
        <span className="font-[550]">{isPage ? "Page" : block.name}</span>
        <span className="flex">
          {!isPage && block.deletable && (
            <Tooltip content="Delete (⌫)">
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Delete ${block.name}`}
                onClick={() => actions.delete(id)}
              >
                <Trash2 />
              </Button>
            </Tooltip>
          )}
          <Tooltip content="Close (Esc)">
            <Button
              variant="ghost"
              size="icon"
              aria-label="Close"
              onClick={() => actions.selectNode()}
            >
              <X />
            </Button>
          </Tooltip>
        </span>
      </div>
      <Breadcrumb id={id} />
      {!isPage && !block.primitive && (
        <PanelSection title="Visibility">
          <PropertyRow label="Visible">
            <Switch
              aria-label="Visible"
              checked={!block.hidden}
              onCheckedChange={(on) => actions.setHidden(id, !on)}
            />
          </PropertyRow>
        </PanelSection>
      )}
      <BreakpointContext.Provider value={breakpoint}>
        {block.settings ? createElement(block.settings) : null}
      </BreakpointContext.Provider>
      <div className="h-2.5" />
    </>
  );
}
