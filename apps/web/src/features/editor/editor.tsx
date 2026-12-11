import { Editor, Frame, useEditor } from "@craftjs/core";
import {
  answerPageSlugs,
  bookingPageSlugs,
  componentIdsIn,
  defaultOverlaySettings,
  designSourceOf,
  designSources,
  effectiveStyle,
  glossaryPageSlugs,
  isContentEditor,
  isModePageSlug,
  isOverlaySlug,
  isPartSlug,
  isStorePageSlug,
  localisedPath,
  newsletterPageSlugs,
  overlayName,
  overlayPreviewParam,
  overlaySettingsSchema,
  type Page,
  type PageContent,
  pagePath,
  pageSchema,
  type SiteLanguageCode,
  type Styles,
} from "@repo/contracts";
import {
  Badge,
  Button,
  cn,
  Feedback,
  FloatingToolbar,
  SidePanel,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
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
  ExternalLink,
  Eye,
  Keyboard,
  MousePointer2,
  Plus,
  Redo2,
  SlidersHorizontal,
  Undo2,
} from "lucide-react";
import {
  lazy,
  type RefObject,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Loading, QueryError } from "../../components/query-state";
import { post } from "../../lib/api";
import { useUiStore } from "../../stores/ui-store";
import { ImportedBadge } from "../admin/import-site";
import { usePublishChecks } from "../admin/publish-checks";
import {
  adminKey,
  pageOptions,
  pagesOptions,
  translationOptions,
} from "../admin/queries";
import { DraftedByAgent } from "../agent-tools/agent-handoff";
import { sessionOptions } from "../auth/queries";
import { formsQueryKey } from "../forms/api";
import { GlossaryTerms } from "../glossary/links";
import { ShareButton } from "../links/share";
import { EditorMedia } from "../media/editor-media";
import { CanvasEditorsProvider } from "../site/kit/canvas-text";
import { SiteContext, useSite } from "../site/kit/editable";
import { PageFieldSuggest } from "../site/kit/field-picker";
import { FormScreenScope, forgetFormScreens } from "../site/kit/form-screen";
import { PageDataProvider } from "../site/kit/page-data";
import { upgradeContent } from "../site/primitives";
import { DraftSiteStyles } from "../site-styles/draft";
import { StylesTab } from "../site-styles/styles-tab";
import { AnswerPreviewBar, useAnswerPreview } from "./answer-preview";
import {
  type Changes,
  inOverlay,
  isTyping,
  type Persist,
  SaveStatus,
  settingsSaved,
  useAutosave,
  workspaceOpen,
} from "./autosave";
import { BookingPreviewBar, useBookingPreview } from "./booking-preview";
import {
  CanvasTools,
  contentEditorHandlers,
  editorHandlers,
} from "./canvas-tools";
import { CommandPalette } from "./command-palette";
import { CommentsLayer } from "./comments/layer";
import { CommentsPanel, CommentTool } from "./comments/panel";
import {
  PresenceAvatars,
  SoftLockBanner,
  usePagePresence,
  useSoftLock,
} from "./comments/presence";
import { useComments } from "./comments/state";
import { holdIssue, knownComponent, withKnownNested } from "./components/known";
import {
  PageComponents,
  useComponentsFor,
  usePublishWithComponents,
} from "./components/page-components";
import { componentsOptions } from "./components/queries";
import {
  ContentOnlyContext,
  structuralShortcuts,
  useContentOnly,
} from "./content-mode";
import { ContentPanel } from "./content-panel";
import { CoursePreviewBar, useCoursePreview } from "./course-preview";
import {
  ContentEditorBar,
  EditorCompare,
  EditorHistory,
  LanguageMenu,
} from "./editor-bars";
import {
  Canvas,
  ZoomedCanvas,
  ZoomMenu,
  type ZoomStep,
  zoomCanvas,
} from "./editor-canvas";
import {
  InsertTab,
  OverlayLinkBadge,
  OverlayTitle,
  PagesTab,
  StylePanel,
} from "./editor-panels";
import {
  type CanvasFrame,
  type CanvasView,
  focusLayerRow,
  narrow,
  type PanelSheet,
  shutKeys,
  type TranslationMode,
  useVariantChrome,
  type VariantChrome,
  VariantChromeContext,
  type VariantMode,
} from "./editor-types";
import { EventPreviewBar, useEventPreview } from "./event-preview";
import { ImportedImages } from "./imported-images";
import { pageLevel } from "./insert";
import {
  controls,
  inLayers,
  LayerToolsContext,
  scrollingParent,
  useLayerClipboard,
  useLayerToolsFor,
} from "./layer-actions";
import { LayerMenuButton, LayerMenuContent } from "./layer-menu";
import { LayersTab, RenameDialog } from "./layers";
import { BreakpointContext } from "./layout-panel";
import { insertHidden } from "./locked-block";
import { RenderNode } from "./overlay";
import { overlayPreviewPath, useOverlaySettings } from "./overlay-panel";
import {
  OverlayStage,
  StageControls,
  stageHeights,
  useBehind,
  useEditorSearch,
} from "./overlay-stage";
import { PageEditsReview } from "./page-edits";
import { resolver } from "./panels";
import { PostPreviewBar, usePostPreview } from "./post-preview";
import { PublishControls } from "./publish-menu";
import { shortcutFor, shortcutText, zoomShortcuts } from "./shortcuts";
import { ShortcutsSheet } from "./shortcuts-sheet";
import { StorePreviewBar, useStorePreview } from "./store-preview";
import { StyleStateProvider } from "./style-state";
import { TermPreviewBar, useTermPreview } from "./term-preview";
import {
  isNewerDraft,
  loadDraft,
  useTranslationSave,
} from "./translation-save";
import { ViewingAsCanvas, ViewingAsSwitch } from "./viewing-as";
import { type ViewportId, viewports } from "./viewports";

export {
  Canvas,
  type CanvasFrame,
  type CanvasView,
  InsertTab,
  type PanelSheet,
  type TranslationMode,
  useVariantChrome,
  type VariantChrome,
  type VariantMode,
};

// The component editor loads when one is opened, and imports this file.
const ComponentEditor = lazy(() => import("./components/component-editor"));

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
  // A content editor (PRD 83, part B): words and pictures only, and
  // Publish only when an admin let them.
  const writer = useContentOnly();
  const session = useQuery(sessionOptions);
  const canPublish = !writer || !!session.data?.user.canPublish;
  const autosave = useAutosave(
    page,
    changes,
    variant?.persist ?? translation?.persist,
    { contentOnly: writer },
  );
  const language = translation?.language;
  const livePath = language
    ? localisedPath(language, page.slug)
    : pagePath(page.slug);
  // A design (PRD 155, 156): drawn at each of its items' addresses.
  const design = designSourceOf(page.slug);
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
  const [tab, setTab] = useState(variant?.tab ?? "layers");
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
      const canvas = dom && scrollingParent(dom);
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
  // Comments, presence and the soft lock (PRD 83), on the page's own draft;
  // presence and the soft lock on a component's main too (PRD 78).
  const own = !variant && !language;
  const comments = useComments({
    pageId: variant?.comments ?? page.id,
    enabled: own || !!variant?.comments,
    viewportId,
    setViewportId,
  });
  const watched = own || !!variant?.presence;
  const presence = usePagePresence(
    page.id,
    watched,
    autosave.state,
    variant?.presence?.path,
  );
  // A variant's or translation's draft as it is on the server, put on the
  // canvas.
  const variantReload = variant?.reload ?? translation?.latest;
  const { adopt } = autosave;
  const reloadDraft = useMemo(
    () =>
      variantReload
        ? async () => {
            const latest = await variantReload();
            adopt({ ...page, ...latest }, latest.content);
          }
        : autosave.reload,
    [variantReload, adopt, page, autosave.reload],
  );
  const lock = useSoftLock({
    pageId: page.id,
    enabled: watched,
    presence,
    saveState: autosave.state,
    reload: reloadDraft,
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
  // A preview opens the draft over a page; an in-place overlay is part of
  // the page, drawn there only once it's published.
  const inPlace = overlaySettings?.kind === "inline";
  const previewButton = (
    <Button
      variant="secondary"
      {...(inPlace
        ? { "aria-disabled": true, className: "cursor-not-allowed opacity-50" }
        : { onClick: () => void previewOnPage() })}
    >
      <ExternalLink />
      <span className="max-md:hidden">Preview on page</span>
      <span className="md:hidden">Preview</span>
    </Button>
  );
  const backLabel =
    variant?.backLabel ?? (overlay ? "Back to overlays" : "Back to pages");
  // A read-only canvas (a sent email, a viewer's) stays shut with its panels
  // open, to read; Preview then only hides the panels, never opens it.
  const readOnly = !!variant?.readOnly;
  const [readingPreview, setReadingPreview] = useState(false);
  const preview = readOnly ? readingPreview : !enabled;
  const setPreview = (on: boolean) => {
    if (readOnly) setReadingPreview(on);
    else
      actions.setOptions((options) => {
        options.enabled = !on;
      });
  };

  const translationSave = useTranslationSave(page.id, language ?? "");
  // A newer draft from elsewhere (an agent) replaces the canvas once this
  // tab has nothing unsaved; with unsaved edits, their save is refused and
  // the save status offers the newer draft, the edits kept till then.
  const reload = translation?.reload;
  useEffect(() => {
    if (reload && autosave.state === "saved") reload();
  }, [reload, autosave.state]);
  const publish = useMutation({
    // `forms`: draft forms on it that go live with it (PRD 88); `components`:
    // components with changes it uses that go live with it (PRD 78).
    mutationFn: async ({
      forms = [],
      components = [],
    }: {
      forms?: string[];
      components?: string[];
    } = {}) => {
      await settingsSaved();
      await autosave.save();
      if (language) {
        await translationSave.publish();
        return;
      }
      const saved = await post(
        `/api/admin/pages/${encodeURIComponent(page.id)}/publish`,
        pageSchema,
        {
          ...(forms.length ? { forms } : {}),
          ...(components.length ? { components } : {}),
        },
      );
      queryClient.setQueryData(pageOptions(page.id).queryKey, saved);
      if (forms.length)
        void queryClient.invalidateQueries({ queryKey: formsQueryKey });
    },
    // The components list too: it's under the admin key.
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
  // Its components with changes not yet live are offered with it (PRD 78).
  const withComponents = usePublishWithComponents(
    () => JSON.parse(query.serialize()) as PageContent,
  );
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
        also: [...withKnownNested(componentIdsIn(content))].flatMap((id) => {
          const component = knownComponent(id);
          return component ? [component.tree] : [];
        }),
      };
    },
    publish: (forms) =>
      withComponents.ask((components) =>
        publish.mutateAsync({ forms, components }),
      ),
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
  const publishError = language || writer ? publish.error : checks.error;

  async function open(id: string) {
    await autosave.save().catch(() => undefined);
    await navigate({ to: "/admin/pages/$pageId/edit", params: { pageId: id } });
  }

  // Copy, paste, group and the rest (PRD 77, part A): one undo step each.
  const view = useRef<CanvasView | null>(null);
  const [palette, setPalette] = useState(false);
  const [sheet, setSheet] = useState(false);
  // A phone has no room for the panels beside the canvas: one at a time
  // comes up over it as a sheet.
  const [panelSheet, setPanelSheet] = useState<PanelSheet>(null);
  // What opened a sheet has the focus back when it goes.
  const sheetOpener = useRef<HTMLElement | null>(null);
  const showSheet = useCallback((side: PanelSheet) => {
    const next = side && narrow(side) ? side : null;
    if (next && document.activeElement instanceof HTMLElement)
      sheetOpener.current = document.activeElement;
    setPanelSheet(next);
  }, []);
  useEffect(() => {
    if (panelSheet) return;
    const opener = sheetOpener.current;
    sheetOpener.current = null;
    const now = document.activeElement as HTMLElement | null;
    // Only from nowhere: a block added from Insert keeps the canvas's focus.
    if (
      opener?.isConnected &&
      (!now || now === document.body || !now.checkVisibility())
    )
      opener.focus();
  }, [panelSheet]);
  useEffect(() => {
    if (!panelSheet) return;
    // What opened it goes inert behind it: the focus moves into the sheet,
    // onto its tab, else its Done (not its first button, which may delete
    // the block; not a text field, which would raise the keyboard).
    const sheet = [
      ...document.querySelectorAll<HTMLElement>("[data-slot=side-panel]"),
    ].find((panel) => !panel.closest("[inert]") && panel.checkVisibility());
    if (sheet && !sheet.contains(document.activeElement))
      (
        sheet.querySelector<HTMLElement>("[role=tab][data-state=active]") ??
        document.querySelector<HTMLElement>("[data-sheet-done]")
      )?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      // One Escape, one layer: an open dropdown, menu or dialog shuts first.
      if (
        (event.target as Element | null)?.closest?.(
          "[role=listbox], [role=menu], [role=dialog], [role=alertdialog], [data-radix-popper-content-wrapper]",
        )
      )
        return;
      event.stopPropagation();
      setPanelSheet(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [panelSheet]);
  const [renaming, setRenaming] = useState<string | null>(null);
  const shortcutsSeen = useUiStore((state) => state.shortcutsSeen);
  // Reusable components (PRD 78): made, placed and detached on a page's own
  // canvas or a variant's, not a translation's; drawn wherever they're used.
  const withInstances = variant?.components !== false;
  // The blocks this editor leaves out of Insert and the quick actions.
  const hidden = variant?.hide ?? insertHidden(overlaySettings?.kind);
  const canvasOf = variant?.components || undefined;
  const tools = useLayerToolsFor({
    pageId: page.id,
    overlay,
    pageLevel: variant?.pageLevel ?? pageLevel,
    instances: withInstances,
    canHold: canvasOf && ((id) => !holdIssue(canvasOf.within, [id])),
    fixed: variant?.fixedLayers,
    noGroup: variant?.noGroup,
    kept: variant?.kept,
    // Layers renames in its row; a phone, without Layers, in a dialog.
    onRename: (id, start) => {
      if (window.matchMedia?.("(max-width: 809px)").matches) setRenaming(id);
      else {
        setTab("layers");
        requestAnimationFrame(start);
      }
    },
  });
  const components = useComponentsFor({
    pageId: page.id,
    enabled: withInstances && !language,
    save: autosave.save,
    layers: tools,
    canvas: canvasOf,
  });
  const editable = enabled && !lock.locked && !comments.mode;
  const clipboardKey = useLayerClipboard(tools, () => editable && !writer);
  // A touch screen keeps its own long-press on the canvas.
  const [touch] = useState(
    () =>
      typeof window !== "undefined" &&
      !!window.matchMedia?.("(hover: none)").matches,
  );
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      // Keys in a dialog (the page's history) aren't canvas shortcuts, nor
      // are a workspace's over the editor (a form's fields, PRD 88).
      if (inOverlay(event.target) || workspaceOpen()) return;
      if (event.key === "Escape" && preview) {
        setPreview(false);
        return;
      }
      if (preview) return;
      const id = shortcutFor(event);
      // A content editor's keys leave the page's structure and styles be.
      if (writer && id && structuralShortcuts.has(id)) return;
      // Zooming works wherever focus is, so the browser's page zoom never
      // takes the editor.
      if (id && zoomShortcuts.has(id)) {
        event.preventDefault();
        zoomCanvas(view.current, id as ZoomStep);
        return;
      }
      // Saving works while typing too (the text on the canvas passes its
      // words on first), never the browser's Save Page As.
      if (id === "save") {
        event.preventDefault();
        if (!lock.locked) void autosave.save().catch(() => undefined);
        return;
      }
      if (isTyping(event.target)) {
        // ⌘K stays the editor's, so the admin's search doesn't open over
        // someone typing either (Quick actions opens it).
        if (id === "palette") event.preventDefault();
        return;
      }
      if (comments.onKey(event)) return;
      // The comments pane keeps its own keys.
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('[aria-label="Comments"]')) return;
      if (id === "palette" || id === "sheet") {
        event.preventDefault();
        if (id === "palette") setPalette(true);
        else setSheet(true);
        return;
      }
      if (lock.locked || !id) return;
      // A shut canvas (a sent email, the demo login) takes no key that
      // changes it: only moving the selection, and copying a style.
      if ((readOnly || !enabled) && !shutKeys.has(id)) return;
      if (id === "undo" || id === "redo") {
        event.preventDefault();
        if (id === "redo") actions.history.redo();
        else actions.history.undo();
        return;
      }
      if (comments.mode) return;
      // The browser's own copy, cut and paste events carry the layers.
      if (id === "copy" || id === "cut" || id === "paste") {
        clipboardKey(id);
        return;
      }
      const from = { inLayers: inLayers(target) };
      // A control's own arrows and Enter win, except a layer's row and a
      // link or button on the page itself.
      const onControl =
        !!target?.closest(controls) &&
        !from.inLayers &&
        !target.closest(".page-editor-frame");
      const selected = query.getEvent("selected").all();
      switch (id) {
        case "delete":
          if (selected.length === 0) return;
          event.preventDefault();
          tools.remove(from);
          return;
        case "duplicate":
          event.preventDefault();
          tools.duplicate();
          return;
        case "group":
          event.preventDefault();
          tools.group(from);
          return;
        case "ungroup":
          event.preventDefault();
          tools.ungroup(from);
          return;
        case "lock":
          event.preventDefault();
          tools.toggleLock();
          return;
        case "hide":
          event.preventDefault();
          tools.toggleHidden(from);
          return;
        // On a button too: unhandled, ⌥⌘C would open the browser's inspector.
        case "copyStyle":
          event.preventDefault();
          tools.copyStyle();
          return;
        case "pasteStyle":
          event.preventDefault();
          tools.pasteStyle(from);
          return;
        case "rename":
          event.preventDefault();
          tools.rename();
          return;
        case "createComponent":
          if (!withInstances) return;
          event.preventDefault();
          components.tools.create();
          return;
        case "detach":
          if (!withInstances) return;
          event.preventDefault();
          components.tools.detach();
          return;
        case "moveUp":
        case "moveDown":
          if (onControl) return;
          event.preventDefault();
          tools.move(id === "moveUp" ? -1 : 1, from);
          return;
        case "selectPrevious":
        case "selectNext":
        case "selectChild":
        case "selectParent": {
          if (onControl && id !== "selectParent") return;
          // Enter on a layer's row that isn't selected selects it, as a click.
          const row = target
            ?.closest("[data-layer]")
            ?.getAttribute("data-layer");
          if (id === "selectChild" && row && !selected.includes(row)) return;
          event.preventDefault();
          const moved = tools.select(
            id === "selectPrevious"
              ? "previous"
              : id === "selectNext"
                ? "next"
                : id === "selectChild"
                  ? "child"
                  : "parent",
          );
          if (from.inLayers) focusLayerRow(moved);
          return;
        }
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // The layer tools reach Layers, the panels, the menus and quick actions.
  const chrome = (
    <div className="flex h-dvh flex-col bg-panel text-foreground">
      <TopBar
        // Phones hide the title, so the controls take its room and the
        // start's: a split Publish, History and a Reload don't fit in half.
        className="max-md:grid-cols-[auto_0_1fr]"
        // Behind a panel's sheet, out of the tab walk until it's closed.
        inert={!!panelSheet}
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
            {!writer && (
              <Tooltip content="Insert">
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Insert"
                  data-state={tab === "insert" ? "on" : undefined}
                  onClick={() => {
                    setPreview(false);
                    setTab("insert");
                    showSheet("left");
                  }}
                >
                  <Plus />
                </Button>
              </Tooltip>
            )}
          </>
        }
        center={
          variant?.center ?? (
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
                  <span className="truncate">
                    {variant?.title ?? page.title}
                  </span>
                  {variant?.badge !== undefined ? (
                    variant.badge
                  ) : stage ? (
                    <OverlayLinkBadge name={overlayName(page.slug)} />
                  ) : (
                    <Badge
                      variant="label"
                      className="h-4.5 rounded-sm bg-button px-1.25 text-muted-foreground"
                    >
                      {/* The coming soon and maintenance pages (PRD 92) have no
                        address: they show at every one while the site isn't
                        live. A design (PRD 155, 156) shows at each of its
                        events', products' or categories' addresses. */}
                      {isModePageSlug(page.slug)
                        ? "Every address"
                        : design
                          ? designSources[design].addresses
                          : livePath}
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
              {!variant && !writer && (
                <LanguageMenu
                  page={page}
                  current={language}
                  leave={() => autosave.save().catch(() => undefined)}
                />
              )}
            </span>
          )
        }
        end={
          <>
            <PresenceAvatars people={presence.people} />
            <SaveStatus
              state={autosave.state}
              error={autosave.error}
              reload={reloadDraft}
              saved={variant?.saved}
              conflict={
                variant?.conflict ??
                (translation
                  ? "This translation changed elsewhere (an agent may have translated it)."
                  : undefined)
              }
            />
            {!variant && !language && !writer && (
              <EditorHistory
                pageId={page.id}
                save={autosave.save}
                adopt={autosave.adopt}
                restoreBlocked={lockedOut}
              />
            )}
            {!variant && !language && !overlay && !writer && (
              <EditorCompare page={page} save={autosave.save} />
            )}
            {!variant &&
              !language &&
              !overlay &&
              !writer &&
              !isPartSlug(page.slug) &&
              !isModePageSlug(page.slug) && (
                <ShareButton kind="page" id={page.id} title={page.title} />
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
            {variant?.actions}
            {variant && variant.done !== false && (
              <Button
                variant={variant.actions ? "secondary" : undefined}
                onClick={async () => {
                  await autosave.save().catch(() => undefined);
                  await variant.back();
                }}
              >
                Done
              </Button>
            )}
            {!variant &&
              overlay &&
              !language &&
              (inPlace ? (
                <Tooltip content="In place overlays show inside their pages once published. The canvas shows this one on the page behind.">
                  {previewButton}
                </Tooltip>
              ) : (
                previewButton
              ))}
            {/* A design's pages are its items': the Previewing bar opens
                the one it's drawn with. */}
            {!variant &&
              page.status === "published" &&
              !isPartSlug(page.slug) &&
              !isModePageSlug(page.slug) &&
              !design && (
                <Button asChild variant="secondary">
                  <a href={livePath} target="_blank" rel="noreferrer">
                    View live
                  </a>
                </Button>
              )}
            {/* Without the switch, a content editor's changes wait as a
                draft for an admin to publish; while a save fails, the bar
                below says why. */}
            {!variant &&
              !canPublish &&
              (autosave.state === "refused" || autosave.state === "error" ? (
                <Badge variant="destructive" className="h-7 px-2">
                  Not saved
                </Badge>
              ) : (
                <Tooltip content="An admin publishes your changes, or lets you publish">
                  <Badge
                    tabIndex={0}
                    variant="outline"
                    className="h-7 px-2 outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    Saved as a draft
                  </Badge>
                </Tooltip>
              ))}
            {!variant && canPublish && (
              <PublishControls
                page={page}
                publishing={publish.isPending || checks.pending}
                upToDate={upToDate}
                // A content editor publishes the page alone: its forms and
                // components are an admin's to publish.
                onPublish={
                  language || writer ? () => publish.mutate({}) : checks.start
                }
                // Its components are asked about as for Publish, and the
                // answer kept with the schedule (PRD 78); unasked, with
                // none waiting, it publishes the page alone.
                beforeSchedule={(open) =>
                  checks.schedule(
                    () =>
                      void withComponents.ask(
                        async (components) => open(components),
                        { scheduling: true },
                      ),
                  )
                }
                // A translation publishes on its own; scheduling and
                // preview links are the page's (PRD 81, part B), and an
                // admin's.
                extras={!language && !writer}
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
      {writer && (
        <ContentEditorBar
          canPublish={canPublish}
          state={autosave.state}
          error={autosave.error}
          reload={reloadDraft}
        />
      )}
      <SoftLockBanner lock={lock} noun={variant?.presence?.noun} />
      <StyleStateProvider component={variant?.componentStates}>
        {variant?.bar}
        {publishError && (
          <div className="border-border border-b bg-panel px-2.5 py-1.25">
            <Feedback error={publishError.message} />
          </div>
        )}
        {checks.dialog}
        {withComponents.dialog}
        {variant?.inside}
        <FormScreenScope.Provider value={page.id}>
          <div className="flex min-h-0 flex-1">
            {!preview && (
              <SidePanel
                aria-label="Pages and layers"
                // In view mode the panels stay, faded and out of reach, so
                // nothing moves as it starts or ends.
                inert={lock.locked || panelSheet === "right"}
                className={cn(
                  panelSheet === "left" ? leftSheet : "max-[809px]:hidden",
                  lock.locked && "opacity-60",
                )}
              >
                <Tabs value={tab} onValueChange={setTab}>
                  <TabsList className="py-2.5">
                    {!variant && <TabsTrigger value="pages">Pages</TabsTrigger>}
                    <TabsTrigger value="layers">Layers</TabsTrigger>
                    {!writer && (
                      <>
                        <TabsTrigger value="insert">Insert</TabsTrigger>
                        <TabsTrigger value="styles">Styles</TabsTrigger>
                      </>
                    )}
                    {variant?.tabs?.map((each) => (
                      <TabsTrigger key={each.value} value={each.value}>
                        {each.label}
                      </TabsTrigger>
                    ))}
                  </TabsList>
                  <TabsContent value="pages">
                    <PagesTab current={page.id} onOpen={open} />
                  </TabsContent>
                  <TabsContent value="layers">
                    <BreakpointContext.Provider value={viewportId}>
                      <LayersTab rootLabel={variant?.rootLabel} />
                    </BreakpointContext.Provider>
                  </TabsContent>
                  {!writer && (
                    <>
                      <TabsContent value="insert">
                        {variant?.insert ?? <InsertTab hide={hidden} images />}
                      </TabsContent>
                      <TabsContent value="styles">
                        {variant?.styles ?? <StylesTab />}
                      </TabsContent>
                    </>
                  )}
                  {variant?.tabs?.map((each) => (
                    <TabsContent key={each.value} value={each.value}>
                      {each.content}
                    </TabsContent>
                  ))}
                </Tabs>
              </SidePanel>
            )}
            <ZoomedCanvas
              view={view}
              inert={!!panelSheet}
              menu={{
                content: <LayerMenuContent from={{}} />,
                disabled: !editable || touch || writer,
              }}
              page={
                stage
                  ? { title: behind.page?.title ?? "Plain canvas" }
                  : { title: variant?.canvas?.title ?? page.title }
              }
              viewport={variant?.canvas?.viewport ?? viewport}
              drop={!variant?.canvas}
              banner={
                variant ? (
                  variant.canvas?.banner
                ) : !translation ? (
                  isStorePageSlug(page.slug) ? (
                    <StorePreviewBar page={page} />
                  ) : page.slug === newsletterPageSlugs.post ? (
                    <PostPreviewBar page={page} />
                  ) : design === "course" ? (
                    <CoursePreviewBar page={page} />
                  ) : page.slug === bookingPageSlugs.type ? (
                    <BookingPreviewBar />
                  ) : page.slug === answerPageSlugs.answer ? (
                    <AnswerPreviewBar />
                  ) : page.slug === glossaryPageSlugs.term ? (
                    <TermPreviewBar />
                  ) : (
                    <EventPreviewBar page={page} />
                  )
                ) : undefined
              }
              height={stage ? stageHeights[viewportId] : undefined}
              note={
                variant?.canvas?.note ??
                (stage &&
                viewportId === "phone" &&
                overlaySettings?.phone === "hidden"
                  ? "Not on phones: only its link opens it here"
                  : undefined)
              }
              preview={preview}
              aside={
                preview ? null : (
                  <>
                    <CanvasTools editable={editable} />
                    {/* Agents' copy edits are for the page's own draft, and
                        an admin's to review: a content editor reads the
                        comments only. */}
                    {variant?.comments && (
                      <CommentsLayer state={comments} locked={lock.locked} />
                    )}
                    {!variant && !language && (
                      <>
                        <CommentsLayer state={comments} locked={lock.locked} />
                        {!writer && (
                          <PageEditsReview page={page} autosave={autosave} />
                        )}
                        {/* An imported page's images still on the old site (PRD 66). */}
                        {page.importedFrom && !writer && (
                          <ImportedImages importedFrom={page.importedFrom} />
                        )}
                      </>
                    )}
                  </>
                )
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
                <ViewingAsCanvas page={page}>
                  <Frame data={initialContent} />
                </ViewingAsCanvas>
              )}
            </ZoomedCanvas>
            {!preview && comments.mode && <CommentsPanel state={comments} />}
            {!preview && !comments.mode && (
              <BreakpointContext.Provider value={viewportId}>
                <div
                  inert={lock.locked || panelSheet === "left"}
                  className={cn(
                    "contents",
                    lock.locked && "[&>*]:opacity-60",
                    panelSheet === "right" && rightSheet,
                  )}
                >
                  {/* A read-only canvas's settings read, and don't change. */}
                  <fieldset disabled={readOnly} className="contents">
                    {writer ? (
                      <ContentPanel rootLabel={variant?.rootLabel} />
                    ) : (
                      <StylePanel
                        page={page}
                        variant={!!variant}
                        panels={variant?.panels}
                        rootLabel={variant?.rootLabel}
                        translation={language}
                        saveDraft={autosave.save}
                        kept={variant?.kept}
                      />
                    )}
                  </fieldset>
                </div>
              </BreakpointContext.Provider>
            )}
          </div>
          {panelSheet && !preview && (
            <SheetBackdrop
              side={panelSheet}
              onClose={() => setPanelSheet(null)}
            />
          )}
        </FormScreenScope.Provider>
      </StyleStateProvider>
      {!preview && (
        <FloatingToolbar
          aria-label="Canvas"
          inert={!!panelSheet}
          // A phone's width takes the toolbar with its Layer button when
          // it sits closer; an overlay's stage controls scroll if need be.
          className="bottom-2.5 left-1/2 max-[809px]:max-w-[calc(100vw-16px)] max-[809px]:gap-0.5 max-[809px]:overflow-x-auto max-[809px]:px-1.5"
        >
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
          {!stage && !variant?.canvas && <ViewingAsSwitch page={page} />}
          {stage && (
            <>
              <StageControls
                settings={overlaySettings}
                onPlay={() => setPlayed((count) => count + 1)}
              />
              <span aria-hidden className="mx-0.5 h-4 w-px bg-border" />
            </>
          )}
          {variant?.canvas?.toolbar}
          {(variant?.canvas ? [] : viewports).map((item) => (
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
          <ZoomMenu view={view} />
          <span aria-hidden className="mx-0.5 h-4 w-px bg-border" />
          <Tooltip content={`Undo (${shortcutText("undo")})`} side="top">
            <Button
              variant="ghost"
              size="icon"
              aria-label="Undo"
              disabled={!canUndo || lock.locked || readOnly}
              onClick={() => actions.history.undo()}
            >
              <Undo2 />
            </Button>
          </Tooltip>
          <Tooltip content={`Redo (${shortcutText("redo")})`} side="top">
            <Button
              variant="ghost"
              size="icon"
              aria-label="Redo"
              disabled={!canRedo || lock.locked || readOnly}
              onClick={() => actions.history.redo()}
            >
              <Redo2 />
            </Button>
          </Tooltip>
          {/* A phone has no Layers or right-click: the layer menu is here. */}
          <span
            aria-hidden
            className="mx-0.5 h-4 w-px bg-border min-[810px]:hidden"
          />
          {!writer && (
            <LayerMenuButton
              className="min-[810px]:hidden"
              disabled={!editable}
            />
          )}
          {/* Nor the Style panel beside it: it comes up as a sheet. */}
          <Tooltip content={writer ? "Content" : "Style"} side="top">
            <Button
              variant="ghost"
              size="icon"
              aria-label={writer ? "Content" : "Style"}
              aria-expanded={panelSheet === "right"}
              className="min-[1024px]:hidden"
              onClick={() => showSheet(panelSheet === "right" ? null : "right")}
            >
              <SlidersHorizontal />
            </Button>
          </Tooltip>
          {/* Phones have no keyboard to speak of. */}
          <span
            aria-hidden
            className="mx-0.5 h-4 w-px bg-border max-md:hidden"
          />
          <Tooltip
            content={`Keyboard shortcuts (${shortcutText("sheet")}) · Quick actions (${shortcutText("palette")})`}
            side="top"
          >
            <Button
              variant="ghost"
              size="icon"
              aria-label="Keyboard shortcuts"
              className="max-md:hidden"
              onClick={() => setSheet(true)}
            >
              <Keyboard />
              {!shortcutsSeen && (
                <span
                  aria-hidden
                  className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-tint"
                />
              )}
            </Button>
          </Tooltip>
        </FloatingToolbar>
      )}
      <ShortcutsSheet open={sheet} onOpenChange={setSheet} />
      <RenameDialog id={renaming} onClose={() => setRenaming(null)} />
      {palette && (
        <CommandPalette
          onClose={() => setPalette(false)}
          hide={hidden}
          actions={{
            pageId: page.id,
            editable,
            openPage: variant ? undefined : (id) => void open(id),
            publish:
              variant || lock.locked
                ? undefined
                : language
                  ? () => publish.mutate({})
                  : checks.start,
            preview: () => setPreview(true),
            previewOnPage:
              !variant && overlay && !language
                ? () => void previewOnPage()
                : undefined,
            pageSettings: () => {
              actions.selectNode();
              if (stage) setSearch({ panel: "overlay" });
            },
            viewportId,
            setViewport: setViewportId,
            zoom: (step) => zoomCanvas(view.current, step),
            undo: () => actions.history.undo(),
            redo: () => actions.history.redo(),
            save: () => void autosave.save().catch(() => undefined),
            sheet: () => setSheet(true),
          }}
        />
      )}
    </div>
  );
  const chromeValue = useMemo<VariantChrome>(
    () => ({
      save: autosave.save,
      reload: reloadDraft,
      saved: autosave.state === "saved",
      tab,
      setTab,
      sheet: showSheet,
    }),
    [autosave.save, reloadDraft, autosave.state, tab, showSheet],
  );
  return (
    <LayerToolsContext.Provider value={tools}>
      <VariantChromeContext.Provider value={chromeValue}>
        {withInstances ? (
          <PageComponents state={components}>{chrome}</PageComponents>
        ) : (
          chrome
        )}
      </VariantChromeContext.Provider>
    </LayerToolsContext.Provider>
  );
}

// A panel as a sheet: up from the bottom, over the canvas and its toolbar,
// on the screens that hide it. Wider screens keep it beside the canvas.
const leftSheet =
  "max-[809px]:fixed max-[809px]:inset-x-0 max-[809px]:bottom-0 max-[809px]:z-40 max-[809px]:h-[min(70dvh,560px)] max-[809px]:w-auto max-[809px]:animate-in-rise max-[809px]:rounded-t-2xl max-[809px]:border-r-0 max-[809px]:pb-[env(safe-area-inset-bottom)] max-[809px]:shadow-popover";
const rightSheet =
  "max-[1023px]:fixed max-[1023px]:inset-x-0 max-[1023px]:bottom-0 max-[1023px]:z-40 max-[1023px]:flex max-[1023px]:h-[min(70dvh,560px)] max-[1023px]:animate-in-rise max-[1023px]:overflow-hidden max-[1023px]:rounded-t-2xl max-[1023px]:shadow-popover max-[1023px]:[&_[data-slot=side-panel]]:flex! max-[1023px]:[&_[data-slot=side-panel]]:w-auto max-[1023px]:[&_[data-slot=side-panel]]:flex-1 max-[1023px]:[&_[data-slot=side-panel]]:border-l-0 max-[1023px]:[&_[data-slot=side-panel]]:pb-[env(safe-area-inset-bottom)]";

/** The canvas behind a panel's sheet: dimmed, and a tap closes the sheet. */
function SheetBackdrop({
  side,
  onClose,
}: {
  side: Exclude<PanelSheet, null>;
  onClose: () => void;
}) {
  return (
    <div
      className={cn(
        "fixed inset-0 z-30 animate-in-fade bg-black/30",
        side === "left" ? "min-[810px]:hidden" : "min-[1024px]:hidden",
      )}
    >
      <button
        type="button"
        aria-label="Close the panel"
        // A tap anywhere; the keyboard has Done and Escape.
        tabIndex={-1}
        className="absolute inset-0 size-full cursor-default"
        onClick={onClose}
      />
      {/* Opaque: it sits over the dimmed canvas, light or dark. */}
      <Button
        variant="secondary"
        data-sheet-done=""
        className="absolute right-3 bottom-[calc(min(70dvh,560px)+10px)] bg-panel shadow-toolbar hover:bg-panel"
        onClick={onClose}
      >
        Done
      </Button>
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
  // Only over the draft this tab holds: one an agent saved since is
  // refused, and the save status offers it (the person's edits stay on
  // the canvas until they choose).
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
    loadDraft(page.id, language, latest);
    setLoaded(latest);
  }
  const newer =
    latest !== null &&
    loaded !== null &&
    latest !== loaded &&
    isNewerDraft(page.id, language, latest);
  const reload = useCallback(() => {
    if (!latest) return;
    loadDraft(page.id, language, latest);
    setLoaded(latest);
  }, [page.id, language, latest]);
  const queryClient = useQueryClient();
  const fetchLatest = useCallback(async () => {
    const fresh = await queryClient.fetchQuery({
      ...translationOptions(page.id, language),
      staleTime: 0,
    });
    loadDraft(page.id, language, fresh.updatedAt);
    return {
      content: fresh.content as PageContent,
      updatedAt: fresh.updatedAt,
    };
  }, [queryClient, page.id, language]);
  const overlay = isOverlaySlug(page.slug)
    ? (page.content.ROOT?.props.overlay ?? null)
    : undefined;
  const mode = useMemo(
    () => ({
      language,
      persist,
      reload: newer ? reload : undefined,
      latest: fetchLatest,
      overlay,
    }),
    [language, persist, newer, reload, fetchLatest, overlay],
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
  // A component's main opened from it (PRD 78), at one of its variants.
  const component = useSearch({
    from: "/admin/pages/$pageId/edit",
    select: (search) => search.component,
  });
  const componentVariant = useSearch({
    from: "/admin/pages/$pageId/edit",
    select: (search) => search.variant,
  });
  const page = useQuery(pageOptions(pageId));
  // The components its instances draw from, asked for with the page rather
  // than after it.
  useQuery(componentsOptions);
  if (page.isPending) return <Loading />;
  if (page.isError)
    return <EditorError error={page.error} retry={() => page.refetch()} />;
  if (component)
    return (
      <Suspense fallback={<Loading page />}>
        <ComponentEditor
          key={component}
          page={page.data}
          componentId={component}
          variantId={componentVariant ?? null}
        />
      </Suspense>
    );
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
  // A content editor (PRD 83, part B) edits a page's own draft in content
  // mode: their role reaches no variant or translation.
  const session = useQuery(sessionOptions);
  const writer =
    isContentEditor(session.data?.user.role) && !variant && !translation;
  // Instances draw from the components (PRD 78): a page with any waits for
  // them before the canvas, so none is drawn as missing for a moment. One
  // that failed to load draws as missing; the list retries. A page without
  // instances doesn't wait.
  const components = useQuery(componentsOptions);
  const [holdsInstances] = useState(
    () => componentIdsIn(page.content).size > 0,
  );
  // The Event page's design is drawn with an event (PRD 155), the store's
  // pages with a product or a category (PRD 156), the Post page with a
  // post (PRD 156, part B), the Course page with a course (part C1).
  const events = useEventPreview(page);
  const store = useStorePreview(page);
  const newsletter = usePostPreview(page);
  const course = useCoursePreview(page);
  // The Booking type page with a booking type (part D).
  const booking = useBookingPreview(page);
  // The Answer and Glossary term pages with their items (PRD 159, part A).
  const answer = useAnswerPreview(page);
  const term = useTermPreview(page);
  if (components.isPending && holdsInstances) return <Loading page />;
  return (
    <TooltipProvider delayDuration={400}>
      <main id="main-content">
        <SiteContext.Provider
          value={{
            nav: "light",
            part: isPartSlug(page.slug) || !!variant?.fit,
            overlay: isOverlaySlug(page.slug),
            main: variant?.main,
            events,
            store,
            newsletter,
            course,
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
            <EditorMedia>
              <CanvasEditorsProvider>
                <DraftSiteStyles>
                  {/* Any edit may mention any term; a translation links none
                until PRD 96 part B. */}
                  <GlossaryTerms terms={translation ? null : "all"}>
                    <Editor
                      resolver={variant?.resolver ?? resolver}
                      enabled={!variant?.readOnly}
                      onRender={RenderNode}
                      // ⇧-click adds to the selection (PRD 77, part A); a
                      // content editor's layers never drag.
                      handlers={writer ? contentEditorHandlers : editorHandlers}
                      indicator={{
                        success: "#0099ff",
                        error: "#f24a58",
                        thickness: 2,
                      }}
                      onNodesChange={(query) =>
                        changes.current?.(() => query.serialize())
                      }
                    >
                      <ContentOnlyContext.Provider value={writer}>
                        <EditorChrome
                          page={page}
                          changes={changes}
                          variant={variant}
                          translation={translation}
                        />
                      </ContentOnlyContext.Provider>
                    </Editor>
                  </GlossaryTerms>
                </DraftSiteStyles>
              </CanvasEditorsProvider>
            </EditorMedia>
          </PageDataProvider>
        </SiteContext.Provider>
      </main>
    </TooltipProvider>
  );
}
