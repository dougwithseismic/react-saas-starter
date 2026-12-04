/*
 * A component's view (PRD 108, part A): `/admin/design/c/<id>`, one design
 * record drawn alone in iframes on the app's own origin, so its real CSS
 * applies. At a phone's, a tablet's and a desktop's width side by side, or
 * at one width with a handle to drag it to any other; every state under its
 * name (a click on one focuses it) or one state; in light or dark, or for a
 * site block on the page background picked. All of it is in the URL.
 * Part B adds the props and tokens panels and the code dock (live-view.tsx).
 */
import {
  codeVariantPath,
  codeVariantSlugPattern,
  componentTargetPrefix,
  type DesignRecord,
  designKindLabels,
  designTargetId,
  isAppRouteTarget,
} from "@repo/contracts";
import {
  Badge,
  Button,
  cn,
  Input,
  Segmented,
  SegmentedItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@repo/ui";
import { forcedPseudos } from "@repo/ui/workshop";
import { useQuery } from "@tanstack/react-query";
import {
  Link,
  useNavigate,
  useParams,
  useSearch,
} from "@tanstack/react-router";
import { ArrowLeft, GitCompareArrows } from "lucide-react";
import {
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { siteStylesOptions } from "../site-styles/queries";
import { useNotes } from "./annotate/use-notes";
import { kindBadge } from "./card";
import { comparePath } from "./compare/search";
import { entryFor } from "./entry";
import { useCodeVariants, variantName } from "./explore/code-variants-list";
import { CodeVariantsRow } from "./explore/code-variants-row";
import { VariantsView } from "./explore/variants-view";
import { useWide } from "./inspector";
import { LiveFrame, useAppTheme } from "./live-frame";
import { useLiveView } from "./live-view";
import { designManifestOptions } from "./queries";
import { ScreenView } from "./screen-view";
import type { WorkshopSearch } from "./search";
import type { WorkshopEntry } from "./workshop";

const allStates = "__all";
const minWidth = 240;
const maxWidth = 2560;
const gap = 24;
const handle = 16;
/** Narrower than this, the widths stack instead of sitting side by side. */
const leastShared = 0.34;
const hex = /^#[0-9a-f]{6}$/i;

const clampWidth = (width: number) =>
  Math.round(Math.min(maxWidth, Math.max(minWidth, width)));

// The return type is written out: inferring it reads the router's types,
// which include this page.
export default function WorkshopComponentPage(): ReactNode {
  const { id } = useParams({ from: "/admin/design/c/$id" });
  // A reusable component (PRD 78): its main and variants side by side, for
  // Explore (PRD 109). It isn't in the manifest, so that isn't read.
  const reusable = id.startsWith(componentTargetPrefix);
  // An app route with a fixed address: its screen, with its notes (PRD 111).
  const screen = isAppRouteTarget(id);
  // Only for where it's declared: the view doesn't wait for it.
  const manifest = useQuery({
    ...designManifestOptions,
    enabled: !reusable && !screen,
  });
  const entry = useMemo(() => entryFor(id), [id]);

  if (reusable) return <VariantsView id={designTargetId(id)} />;
  if (screen) return <ScreenView key={id} id={id} />;
  if (!entry)
    return (
      <Missing>
        {id.startsWith("route:") ? (
          <>
            <p>An app route is drawn with everything it renders in Pages.</p>
            <Button asChild variant="secondary">
              <Link to="/admin/design" search={{ view: "pages", page: id }}>
                Open it in Pages
              </Link>
            </Button>
          </>
        ) : (
          <>
            <p>There's no component called “{id}” in the workshop.</p>
            <Button asChild variant="secondary">
              <Link to="/admin/design">Back to Design</Link>
            </Button>
          </>
        )}
      </Missing>
    );
  const record = manifest.data?.records.find((item) => item.id === id);
  return (
    <ComponentView
      entry={entry}
      declared={record ? `${record.file}:${record.line}` : undefined}
      record={record}
    />
  );
}

function Missing({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto grid w-full max-w-180 justify-items-start gap-3 px-5 pt-10 text-muted-foreground">
      {children}
    </div>
  );
}

function ComponentView({
  entry,
  declared,
  record,
}: {
  entry: WorkshopEntry;
  /** Where it's declared, from the design manifest. */
  declared?: string;
  record?: DesignRecord;
}) {
  const search = useSearch({ from: "/admin/design/c/$id" });
  const navigate = useNavigate({ from: "/admin/design/c/$id" });
  const set = (patch: Partial<WorkshopSearch>, replace = false) =>
    void navigate({ search: (prev) => ({ ...prev, ...patch }), replace });

  const appTheme = useAppTheme();
  const block = entry.kind === "block";
  // A site block is light unless the site has a dark mode to show (PRD 77B).
  const styles = useQuery({ ...siteStylesOptions, enabled: block });
  const themed = !block || styles.data?.draft.dark === true;
  const theme = themed
    ? (search.theme ?? (block ? "light" : appTheme))
    : "light";
  const bg = block ? (search.bg ?? "#ffffff") : undefined;
  const state =
    search.state && entry.states.includes(search.state)
      ? search.state
      : undefined;
  // A component drawn outside the flow (a dialog, a menu) gets a frame of
  // its own per state, and each frame runs the app: it opens at one width.
  const opensAt = entry.minHeight ? (entry.widths[0] ?? null) : null;
  const single =
    typeof search.width === "number"
      ? search.width
      : search.width === "all"
        ? null
        : opensAt;

  // The stage's width, for the scale the frames draw at.
  const stage = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(0);
  useLayoutEffect(() => {
    const element = stage.current;
    if (!element) return;
    const observer = new ResizeObserver(([item]) =>
      setRoom(item?.contentRect.width ?? 0),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // A drag of the handle: the width it started at and where, and the scale
  // it holds until it's let go.
  const [drag, setDrag] = useState<{
    x: number;
    from: number;
    scale: number;
    width: number;
  } | null>(null);
  const width = drag?.width ?? single;

  // Side by side at one scale that fits them all, or stacked, each as large
  // as fits, when that scale gets too small to read.
  const widths = width === null ? entry.widths : [width];
  // Notes pinned on it (PRD 111): a note opens as it was pinned. On a
  // phone, annotate mode puts the sheet away, so the frames are in reach.
  const wide = useWide();
  const notes = useNotes({
    component: entry.id,
    name: entry.name,
    annotating: Boolean(search.annotate),
    noteId: search.note,
    // In place: a view transition would hold the first click after it.
    onAnnotating: (on) =>
      void navigate({
        search: (prev) => ({
          ...prev,
          annotate: on || undefined,
          ...(on && !wide ? { panel: undefined } : {}),
        }),
        replace: true,
        viewTransition: false,
      }),
    onNote: (note) => set({ note, panel: note ? "notes" : search.panel }, true),
    onRestore: (note) =>
      set({
        note: note.id,
        panel: "notes",
        width: note.pin.width,
        state: note.pin.state ?? undefined,
        theme: note.pin.theme,
      }),
  });
  // Part B: props and tokens edited live, the inspector and the code dock;
  // and Explore (PRD 109), which sends what's in view to the admin's agent.
  const live = useLiveView({
    entry,
    record,
    search,
    set,
    state,
    theme,
    bg,
    widths,
    stage,
    notes: notes.panel,
  });
  const total = widths.reduce((sum, value) => sum + value, 0);
  const besides = width === null ? gap * (widths.length - 1) : handle;
  const shared =
    drag?.scale ?? (room > 0 ? Math.min(1, (room - besides) / total) : 1);
  const sideBySide = widths.length === 1 || shared >= leastShared;
  const scaleOf = (value: number) =>
    sideBySide ? shared : Math.min(1, room / value);

  // Every state in one frame, or for a component drawn outside the flow a
  // frame per state, which lets go once it's off screen.
  const groups: (string | undefined)[] =
    entry.minHeight && !state ? [...entry.states] : [state];
  const letsGo = groups.length > 1;
  // A code variant (PRD 109, part B) drawn in every frame in place of the
  // component, by its file.
  const variants = useCodeVariants(entry, record?.file);
  const variant =
    record && search.variant && codeVariantSlugPattern.test(search.variant)
      ? codeVariantPath(record.file, search.variant)
      : undefined;
  const shownVariant = variants.find((each) => each.path === variant);
  const forced = entry.workshop
    ? entry.states.filter(
        (name) => entry.workshop && forcedPseudos(entry.workshop, name).length,
      )
    : [];

  const frames = (shown: string | undefined) =>
    widths.map((value) => {
      const scale = scaleOf(value);
      return (
        <figure
          key={width === null ? value : "single"}
          className="grid min-w-0 content-start gap-1.5"
        >
          <figcaption className="font-mono text-(--fr-text-muted) text-[11px] tabular-nums">
            {value} px{scale < 0.995 && ` · ${Math.round(scale * 100)}%`}
          </figcaption>
          <div className="flex items-stretch">
            <LiveFrame
              key={`${entry.id}:${shown ?? ""}:${letsGo}:${variant ?? ""}`}
              id={entry.id}
              state={shown}
              variant={variant}
              width={value}
              scale={scale}
              theme={theme}
              bg={bg}
              minHeight={entry.minHeight}
              keepLoaded={!letsGo}
              live={live.live}
              title={`${entry.name}${variant ? ` (${search.variant})` : ""}${shown ? `, ${shown}` : ""} at ${value} px`}
              onFocusState={(name) => set({ state: name })}
              overlay={notes.layer({
                key: `${shown ?? ""}:${value}`,
                state: shown,
                width: value,
                theme,
                variant: null,
                view: "workshop",
              })}
              className="rounded-md shadow-card ring-1 ring-(--fr-card-border)"
            />
            {width !== null && (
              <WidthHandle
                width={value}
                onKey={(next) => set({ width: next }, true)}
                onDrag={(x) =>
                  setDrag(
                    (prev) =>
                      prev && {
                        ...prev,
                        width: clampWidth(
                          prev.from + (x - prev.x) / prev.scale,
                        ),
                      },
                  )
                }
                onStart={(x) =>
                  setDrag({ x, from: value, scale, width: value })
                }
                onEnd={() => {
                  if (drag) set({ width: drag.width }, true);
                  setDrag(null);
                }}
              />
            )}
          </div>
        </figure>
      );
    });

  return (
    // The toolbar over the frames, the code dock under them and the
    // inspector beside both.
    <div className="grid min-h-0 min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] grid-rows-[auto_minmax(0,1fr)_auto]">
      <div className="col-span-2 flex shrink-0 flex-wrap items-center gap-2.5 border-border border-b px-2.5 py-2.5 sm:min-h-12.75 sm:py-1.5">
        <Button asChild variant="ghost" size="icon" aria-label="Back to Design">
          <Link to="/admin/design">
            <ArrowLeft />
          </Link>
        </Button>
        <div className="flex min-w-0 flex-[1_1_9rem] items-center gap-2">
          <h1 className="truncate font-[550] text-[13px] text-foreground">
            {entry.name}
          </h1>
          <Badge variant={kindBadge[entry.kind]}>
            {designKindLabels[entry.kind]}
          </Badge>
          {entry.owner && (
            <span className="truncate text-[11px] text-muted-foreground max-sm:hidden">
              in {entry.owner}'s workshop
            </span>
          )}
          {declared && (
            <span className="truncate font-mono text-(--fr-text-muted) text-[11px] max-lg:hidden">
              {declared}
            </span>
          )}
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-2.5 max-sm:w-full">
          <Select
            value={state ?? allStates}
            onValueChange={(value) =>
              set({ state: value === allStates ? undefined : value })
            }
          >
            <SelectTrigger aria-label="State" className="w-38 shrink-0">
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="max-h-[min(420px,70dvh)]">
              <SelectItem value={allStates}>
                All states · {entry.states.length}
              </SelectItem>
              {entry.states.map((name) => (
                <SelectItem key={name} value={name}>
                  {name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <WidthControls
            widths={entry.widths}
            width={single}
            onChange={(next) =>
              set({ width: next ?? (opensAt === null ? undefined : "all") })
            }
          />
          {block && (
            <Background
              value={bg ?? "#ffffff"}
              onChange={(next) => set({ bg: next }, true)}
            />
          )}
          {themed && (
            <Segmented
              type="single"
              aria-label="Theme"
              value={theme}
              className="w-auto"
              onValueChange={(value) =>
                value && set({ theme: value as "light" | "dark" })
              }
            >
              <SegmentedItem value="light" className="px-2.5">
                Light
              </SegmentedItem>
              <SegmentedItem value="dark" className="px-2.5">
                Dark
              </SegmentedItem>
            </Segmented>
          )}
          {notes.button}
          {live.buttons}
        </div>
      </div>
      <div
        data-dragging={drag ? "" : undefined}
        className="col-start-1 row-start-2 min-h-0 overflow-auto bg-canvas data-dragging:cursor-ew-resize data-dragging:select-none [&[data-dragging]_iframe]:pointer-events-none"
      >
        <div ref={stage} className="grid gap-6 p-4 sm:p-6">
          {record && (
            <CodeVariantsRow
              entry={entry}
              variants={variants}
              state={state ?? entry.states[0] ?? "default"}
              width={
                single ??
                (block ? entry.widths.at(-1) : entry.widths[0]) ??
                minWidth
              }
              theme={theme}
              bg={bg}
              selected={search.variant}
              onSelect={(slug) => set({ variant: slug })}
            />
          )}
          {variant && (
            <p className="flex flex-wrap items-center gap-2 text-[12px] text-foreground">
              Showing{" "}
              {shownVariant ? variantName(shownVariant) : search.variant} in
              place of {entry.name}.
              <Button
                size="sm"
                variant="secondary"
                onClick={() => set({ variant: undefined })}
              >
                Back to Current
              </Button>
              {shownVariant?.local && (
                <Button asChild size="sm" variant="secondary">
                  <Link
                    to={comparePath}
                    search={{ component: entry.id, file: search.variant }}
                  >
                    <GitCompareArrows />
                    Compare with Current
                  </Link>
                </Button>
              )}
            </p>
          )}
          <p className="text-[12px] text-muted-foreground">
            {state
              ? `The ${state} state${forced.includes(state) ? ", shown forced" : ""}.`
              : `${entry.states.length} states. Click one to see it alone.${forced.length ? ` Shown forced: ${forced.join(", ")}.` : ""}`}
          </p>
          {groups.map((shown) => (
            <section
              key={shown ?? allStates}
              aria-label={shown ?? "All states"}
              className="grid gap-2.5"
            >
              {groups.length > 1 && shown && (
                <button
                  type="button"
                  onClick={() => set({ state: shown })}
                  className="justify-self-start font-mono text-(--fr-text-muted) text-[11px] hover:text-foreground"
                >
                  {shown}
                </button>
              )}
              <div
                className={cn(
                  "items-start gap-6",
                  sideBySide ? "flex" : "grid",
                )}
              >
                {frames(shown)}
              </div>
            </section>
          ))}
        </div>
      </div>
      {live.dock}
      {live.inspector}
      {notes.box}
    </div>
  );
}

/** A phone's, a tablet's or a desktop's width, all three, or any width typed. */
function WidthControls({
  widths,
  width,
  onChange,
}: {
  widths: readonly number[];
  /** One width, or null for all of them. */
  width: number | null;
  onChange: (width: number | null) => void;
}) {
  const [draft, setDraft] = useState(width === null ? "" : String(width));
  useEffect(() => setDraft(width === null ? "" : String(width)), [width]);
  const commit = () => {
    const value = Number.parseInt(draft, 10);
    if (Number.isFinite(value)) onChange(clampWidth(value));
    else setDraft(width === null ? "" : String(width));
  };
  return (
    <div className="flex items-center gap-1.5">
      <Segmented
        type="single"
        aria-label="Width"
        value={width === null ? "all" : String(width)}
        className="w-auto"
        onValueChange={(value) =>
          value && onChange(value === "all" ? null : Number(value))
        }
      >
        {widths.map((value) => (
          <SegmentedItem
            key={value}
            value={String(value)}
            className="px-2 tabular-nums"
          >
            {value}
          </SegmentedItem>
        ))}
        <SegmentedItem value="all" className="px-2">
          All
        </SegmentedItem>
      </Segmented>
      <Input
        type="number"
        inputMode="numeric"
        aria-label="Custom width in pixels"
        placeholder="Width"
        min={minWidth}
        max={maxWidth}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") commit();
        }}
        className="w-18 tabular-nums"
      />
    </div>
  );
}

/** The handle beside a single frame: drag it, or use the arrow keys. */
function WidthHandle({
  width,
  onStart,
  onDrag,
  onEnd,
  onKey,
}: {
  width: number;
  onStart: (x: number) => void;
  onDrag: (x: number) => void;
  onEnd: () => void;
  onKey: (width: number) => void;
}) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: a focusable separator is the ARIA pattern for a splitter; <hr> can't take focus or keys
    <div
      role="separator"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label="Frame width"
      aria-valuenow={width}
      aria-valuemin={minWidth}
      aria-valuemax={maxWidth}
      className="group flex w-4 shrink-0 cursor-ew-resize touch-none items-center justify-center rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-tint"
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        onStart(event.clientX);
      }}
      onPointerMove={(event) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId))
          onDrag(event.clientX);
      }}
      onPointerUp={onEnd}
      onPointerCancel={onEnd}
      onKeyDown={(event) => {
        const step = event.shiftKey ? 50 : 10;
        if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
          event.preventDefault();
          onKey(clampWidth(width + (event.key === "ArrowLeft" ? -step : step)));
        }
      }}
    >
      <span className="h-10 w-1 rounded-full bg-(--fr-text-muted) opacity-50 group-hover:opacity-100" />
    </div>
  );
}

/** A site block's page background. */
function Background({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = (next: string) => {
    const color = next.startsWith("#") ? next : `#${next}`;
    if (hex.test(color)) onChange(color.toLowerCase());
    else setDraft(value);
  };
  return (
    <div className="flex h-7.5 w-30 items-center gap-1.5 rounded-md bg-input pl-1.25">
      <label
        className="relative size-5 shrink-0 overflow-hidden rounded-sm"
        style={{ background: value, boxShadow: "inset 0 0 0 1px #0000001a" }}
      >
        <span className="sr-only">Pick the page background</span>
        <input
          type="color"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className="absolute inset-0 cursor-pointer opacity-0"
        />
      </label>
      <input
        aria-label="Page background"
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={(event) => commit(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") commit(event.currentTarget.value);
        }}
        className="h-full w-full min-w-0 border-0 bg-transparent pr-1.5 font-mono text-(--fr-input-text) text-[11px] outline-none"
      />
    </div>
  );
}
