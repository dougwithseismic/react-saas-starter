/*
 * An overlay on the editor's canvas (PRD 88, part A): drawn over a page of
 * the site at the screen's size, as visitors meet it. The page behind is
 * read only (nothing in it can be selected) and dimmed by the overlay's
 * backdrop; the overlay sits at its kind's place and width, with its phone
 * layout on Phone, and its entrance plays as it appears and on Play. A
 * click on the frame's edge selects the frame; a click on the page behind
 * clears the selection.
 */
import { Editor, Frame, ROOT_NODE, useEditor } from "@craftjs/core";
import {
  homeSlug,
  type NavMode,
  type OverlaySettings,
  type OverlayTeaserPosition,
  overlayBehaviour,
  overlayShowsOn,
  type PageContent,
  type PageSummary,
  pageHasAddress,
  pagePath,
  siteParts,
  withoutSitePartBlocks,
} from "@repo/contracts";
import {
  Button,
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Tooltip,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { Check, ChevronDown, PanelsTopLeft, Play } from "lucide-react";
import {
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { pageOptions, pagesOptions } from "../admin/queries";
import { SiteContext } from "../site/kit/editable";
import { FormScreenScope } from "../site/kit/form-screen";
import {
  type OverlayFrameProps,
  OverlayShell,
  replayOverlayEntrance,
} from "../site/overlays/shell";
import { upgradeContent } from "../site/primitives";
import { resolver } from "./panels";
import type { PageEditorSearch } from "./search";
import type { ViewportId } from "./viewports";
import "../site/overlays/overlays.css";

/** The screen each breakpoint shows an overlay on: a laptop, a tablet, a phone. */
export const stageHeights: Record<ViewportId, number> = {
  desktop: 900,
  tablet: 1080,
  phone: 844,
};

/** `?behind=none`: the overlay on a plain canvas. */
export const plainCanvas = "none";

/** Pages an overlay can be shown over: those with an address, home first. */
function behindOptions(pages: PageSummary[]) {
  return pages
    .filter((page) => pageHasAddress(page.slug))
    .sort((a, b) => (a.slug === homeSlug ? -1 : b.slug === homeSlug ? 1 : 0));
}

/** The page behind it unless one is chosen: the first it shows itself on, else home. */
export function behindDefault(
  settings: OverlaySettings | null,
  pages: PageSummary[],
) {
  const options = behindOptions(pages);
  return (
    (settings && options.find((page) => overlayShowsOn(settings, page.slug))) ??
    options[0] ??
    null
  );
}

/** The editor's search, and a way to change part of it in place. */
export function useEditorSearch() {
  const navigate = useNavigate();
  const search = useSearch({ strict: false }) as PageEditorSearch;
  const set = (patch: Partial<PageEditorSearch>) =>
    void navigate({
      to: ".",
      search: (prev: PageEditorSearch) => ({ ...prev, ...patch }),
      replace: true,
      viewTransition: false,
    } as never);
  return [search, set] as const;
}

/** The page behind, chosen or by default; null for a plain canvas. */
export function useBehind(settings: OverlaySettings | null) {
  const [search] = useEditorSearch();
  const pages = useQuery(pagesOptions);
  const list = pages.data?.pages ?? [];
  if (search.behind === plainCanvas) return { page: null, list };
  const chosen = search.behind
    ? list.find(
        (page) => page.id === search.behind && pageHasAddress(page.slug),
      )
    : undefined;
  return { page: chosen ?? behindDefault(settings, list), list };
}

/**
 * A page's blocks, drawn as the canvas draws them, out of reach. Craft's
 * Frame reads its data once, so whoever draws one keys it by its page and
 * draft: another page, or the same one saved since, is drawn afresh.
 */
function StillContent({ content }: { content: PageContent }) {
  const data = useMemo(
    () => JSON.stringify(upgradeContent(content)),
    [content],
  );
  return (
    <Editor resolver={resolver} enabled>
      <Frame data={data} />
    </Editor>
  );
}

/** The site's header and the page, as they are in their drafts. */
function BehindPage({ pageId, offset }: { pageId: string; offset: number }) {
  const pages = useQuery(pagesOptions);
  const headerId = pages.data?.pages.find(
    (page) => page.slug === siteParts.header,
  )?.id;
  const page = useQuery(pageOptions(pageId));
  const header = useQuery({
    ...pageOptions(headerId ?? ""),
    enabled: Boolean(headerId),
  });
  if (!page.data) return null;
  const nav =
    (page.data.content.ROOT?.props.nav as NavMode | undefined) ?? "light";
  return (
    <div
      inert
      aria-hidden="true"
      data-stage-behind={page.data.id}
      // Isolated, so its sticky header stays under the backdrop.
      className="pointer-events-none absolute inset-x-0 isolate select-none"
      style={{ top: offset }}
    >
      {/* Its Form blocks show their forms, whatever the overlay's switcher says. */}
      <FormScreenScope.Provider value={null}>
        {header.data && (
          <SiteContext.Provider value={{ nav, part: true }}>
            <StillContent
              key={`${header.data.id}:${header.data.updatedAt}`}
              content={header.data.content}
            />
          </SiteContext.Provider>
        )}
        <SiteContext.Provider value={{ nav, part: false }}>
          <StillContent
            key={`${page.data.id}:${page.data.updatedAt}`}
            content={withoutSitePartBlocks(page.data.content)}
          />
        </SiteContext.Provider>
      </FormScreenScope.Provider>
    </div>
  );
}

export function OverlayStage({
  title,
  settings,
  viewportId,
  behindId,
  play,
  teaser = null,
  children,
}: {
  title: string;
  settings: OverlaySettings;
  /** The Teaser screen (PRD 88, part C): its tab, in this corner. */
  teaser?: OverlayTeaserPosition | null;
  viewportId: ViewportId;
  /** The page drawn behind it; null for a plain canvas. */
  behindId: string | null;
  /** Counts Play's clicks: each one replays the entrance. */
  play: number;
  /** The overlay's own layers: the editor's frame. */
  children: ReactNode;
}) {
  const { actions, frame } = useEditor((state) => {
    const props = (state.nodes[ROOT_NODE]?.data.props ?? {}) as Record<
      string,
      unknown
    >;
    return {
      frame: {
        background: props.background,
        color: props.color,
        style: props.style,
      } as OverlayFrameProps,
    };
  });
  const phone = viewportId === "phone";
  // The teaser sits in its corner as the site draws it: no backdrop, no
  // frame, no entrance. The canvas stays the same, so nothing is lost.
  const drawn = useMemo<OverlaySettings>(
    () =>
      teaser
        ? {
            ...settings,
            kind: "corner",
            position: teaser,
            phone: "same",
            closeButton: false,
            entrance: { ...settings.entrance, type: "none" },
          }
        : settings,
    [settings, teaser],
  );
  const { layout } = overlayBehaviour(drawn, phone);
  const screen = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  // A top banner that pushes the page down moves the page by its height.
  const pushes =
    layout === "bar" && drawn.position === "top" && drawn.banner.push;
  const [offset, setOffset] = useState(0);
  useLayoutEffect(() => {
    const element = box.current;
    if (!pushes || !element) {
      setOffset(0);
      return;
    }
    // The canvas is zoomed: the box's own height, not its height on screen.
    const measure = () => setOffset(element.offsetHeight);
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    measure();
    return () => observer.disconnect();
  }, [pushes]);
  // Play, and a change to the entrance, show it again.
  const { type, duration, easing } = settings.entrance;
  const shown = useRef(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: replays on each
  useEffect(() => {
    if (shown.current) replayOverlayEntrance(screen.current);
    shown.current = true;
  }, [play, type, duration, easing, settings.kind, settings.position]);
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: a pointer shortcut; Layers selects the frame from the keyboard
    <div
      ref={screen}
      data-canvas="true"
      className="absolute inset-0 overflow-clip"
      style={
        behindId
          ? { background: "#ffffff" }
          : {
              background:
                "radial-gradient(#0000001f 1px, transparent 1.2px) 0 0 / 16px 16px, #f4f4f4",
            }
      }
      onMouseDown={(event) => {
        // The frame's own edge (its padding, the close button) selects it.
        const target = event.target as HTMLElement;
        if (
          target.closest(".site-overlay-box") &&
          !target.closest("[data-block]")
        )
          actions.selectNode(ROOT_NODE);
      }}
    >
      {behindId && (
        <BehindPage key={behindId} pageId={behindId} offset={offset} />
      )}
      <OverlayShell
        stage
        teaser={Boolean(teaser)}
        settings={drawn}
        title={title}
        phone={phone}
        frame={
          teaser ? { color: frame.color, background: "transparent" } : frame
        }
        boxRef={box}
      >
        {children}
      </OverlayShell>
    </div>
  );
}

/**
 * The canvas toolbar's controls for an overlay: the page behind it, Play,
 * and with a teaser, which screen is on the canvas (the overlay or its
 * teaser).
 */
export function StageControls({
  settings,
  onPlay,
}: {
  settings: OverlaySettings | null;
  onPlay: () => void;
}) {
  const [search, setSearch] = useEditorSearch();
  const teaser = Boolean(settings?.teaser.on) && search.screen === "teaser";
  const { page, list } = useBehind(settings);
  const [open, setOpen] = useState(false);
  const options = behindOptions(list);
  const pick = (behind: string) => {
    setSearch({ behind });
    setOpen(false);
  };
  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <Tooltip content="The page behind it" side="top">
          <PopoverTrigger asChild>
            <Button
              variant="ghost"
              className="max-w-40 gap-1.5 px-2"
              aria-label={`Behind it: ${page?.title ?? "Plain canvas"}`}
            >
              <PanelsTopLeft />
              <span className="truncate max-md:hidden">
                {page?.title ?? "Plain canvas"}
              </span>
              <ChevronDown className="size-2!" />
            </Button>
          </PopoverTrigger>
        </Tooltip>
        <PopoverContent
          side="top"
          align="center"
          className="w-64 overflow-hidden p-0"
        >
          <Command>
            <CommandInput
              placeholder="Search pages"
              aria-label="Search pages"
              className="text-[13px]!"
            />
            <CommandList className="max-h-[min(320px,50vh)]">
              <CommandEmpty>No page matches.</CommandEmpty>
              <CommandGroup heading="Behind it">
                <CommandItem
                  value="Plain canvas"
                  onSelect={() => pick(plainCanvas)}
                >
                  <span className="min-w-0 flex-1 truncate">Plain canvas</span>
                  {!page && <Check className="size-3" />}
                </CommandItem>
                {options.map((option) => (
                  <CommandItem
                    key={option.id}
                    value={`${option.title} ${pagePath(option.slug)}`}
                    onSelect={() => pick(option.id)}
                  >
                    <span className="min-w-0 flex-1 truncate">
                      {option.title}
                    </span>
                    <span className="shrink-0 text-(--fr-text-muted) text-[11px]">
                      {pagePath(option.slug)}
                    </span>
                    {option.id === page?.id && <Check className="size-3" />}
                  </CommandItem>
                ))}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      <Tooltip content="Play its entrance" side="top">
        <Button
          variant="ghost"
          size="icon"
          aria-label="Play its entrance"
          disabled={!settings || settings.entrance.type === "none" || teaser}
          onClick={onPlay}
        >
          <Play />
        </Button>
      </Tooltip>
      {settings?.teaser.on && (
        <fieldset
          aria-label="Screen"
          className="m-0 flex items-center gap-0.5 border-0 p-0"
        >
          {(
            [
              ["overlay", "Overlay"],
              ["teaser", "Teaser"],
            ] as const
          ).map(([value, label]) => {
            const on = (value === "teaser") === teaser;
            return (
              <Button
                key={value}
                variant="ghost"
                className="px-2"
                aria-pressed={on}
                data-state={on ? "on" : undefined}
                onClick={() =>
                  setSearch({
                    screen: value === "teaser" ? "teaser" : undefined,
                  })
                }
              >
                {label}
              </Button>
            );
          })}
        </fieldset>
      )}
    </>
  );
}
