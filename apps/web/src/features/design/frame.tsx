/*
 * The workshop's frame (PRD 108, part A): what the component view and the
 * live cards put in an iframe on the app's own origin, so a component is
 * drawn alone with the app's real CSS, at the iframe's width. One state, or
 * (with no `state`) every state under its name, which a click focuses.
 *
 * It tells the view its height and takes the theme and page background
 * from it. It never takes focus or scrolls the page around it until
 * someone works in it, follows no links, sends no forms and records
 * nothing (the root route leaves it untracked). Admins only, as every admin
 * route: the route is behind the admin gate.
 */
import {
  codeVariantSlug,
  componentTargetPrefix,
  designTargetId,
} from "@repo/contracts";
import * as kit from "@repo/ui";
import {
  forcePseudoStates,
  WorkshopState,
  withComponent,
  withPart,
} from "@repo/ui/workshop";
import { useSearch } from "@tanstack/react-router";
import {
  Component,
  type ComponentType,
  lazy,
  type ReactNode,
  Suspense,
  use,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  loadCodeVariant,
  useCodeVariantFiles,
  variantComponent,
} from "./code-variants";
import {
  livePatch,
  liveTokensCss,
  readLiveMessage,
  stateAllowed,
} from "./live-edits";
import { screenshot } from "./screenshot";
import { type WorkshopFrameSearch, workshopFramePath } from "./search";
import {
  type CaptureMessage,
  type FrameMessage,
  isWorkshopMessage,
  type LiveMessage,
  type ViewMessage,
  type WorkshopEntry,
  workshopEntry,
} from "./workshop";

/** The UI kit's exports by name: a part's original, for its variant to replace. */
const uiKit = kit as Record<string, unknown>;

const BlockStates = lazy(() => import("./block-frame"));
const DraftFrame = lazy(() => import("./draft-frame"));
// A reusable component's main or variant, for Explore (PRD 109).
const ComponentFrame = lazy(() => import("./explore/component-frame"));
// The snapshot renderer (snapshots.ts): one hidden frame draws card after card.
const SnapshotRenderer = lazy(() => import("./snapshot-renderer"));
// Feature components' workshops (PRD 108, part C1) load only in a frame
// that draws one: a UI kit frame or a page preview never pays for them.
let featureEntries: Promise<typeof import("./entry")> | undefined;
const loadFeatureEntries = () => (featureEntries ??= import("./entry"));

const framed = typeof window !== "undefined" && window.parent !== window;

/**
 * A component that focuses itself on mount (a dialog, a menu) would pull
 * the view's focus into the frame and scroll the page to it. Until someone
 * works in the frame, focus and scrolling into view wait.
 */
function holdFocus() {
  const focus = HTMLElement.prototype.focus;
  const scrollIntoView = Element.prototype.scrollIntoView;
  HTMLElement.prototype.focus = function (
    this: HTMLElement,
    options?: FocusOptions,
  ) {
    if (document.hasFocus())
      focus.call(this, { ...options, preventScroll: true });
  };
  Element.prototype.scrollIntoView = function (
    this: Element,
    arg?: boolean | ScrollIntoViewOptions,
  ) {
    if (document.hasFocus()) scrollIntoView.call(this, arg);
  };
  // Selecting a field's text focuses it too (a dialog's first field).
  for (const field of [HTMLInputElement, HTMLTextAreaElement]) {
    const select = field.prototype.select;
    field.prototype.select = function (this: HTMLInputElement) {
      if (document.hasFocus()) select.call(this);
    };
  }
}
if (framed) holdFocus();

function tell(message: FrameMessage) {
  if (framed) window.parent.postMessage(message, window.location.origin);
}

/**
 * A screenshot of what the frame draws, for a design task (PRD 109). One
 * that fails is null, and the task goes without it.
 */
async function capture(element: HTMLElement | null, id: string) {
  const image = await screenshot(element, { quality: 0.9 });
  tell({ source: "workshop", type: "captured", id, image });
}

/** A state that throws says so in its cell; the others still draw. */
class StateBoundary extends Component<
  { children: ReactNode },
  { error: string | null }
> {
  state = { error: null };
  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
  render() {
    return this.state.error !== null ? (
      <p role="alert" className="text-destructive">
        This state couldn't be drawn: {this.state.error}
      </p>
    ) : (
      this.props.children
    );
  }
}

// The return type is written out: inferring it reads the router's types,
// which include this page.
export default function WorkshopFramePage(): ReactNode {
  const search = useSearch({ from: workshopFramePath });
  if (search.render)
    return (
      <Suspense fallback={null}>
        <SnapshotRenderer />
      </Suspense>
    );
  return <WorkshopFrame search={search} />;
}

/** The frame, for the workshop's route or the UI kit's public one (kit-frame.tsx). */
export function WorkshopFrame({
  search,
  onDrawn,
}: {
  search: WorkshopFrameSearch;
  /** Hears the frame's `<main>` once it's drawn: the snapshot renderer's cue. */
  onDrawn?: (main: HTMLElement) => void;
}): ReactNode {
  const features = search.id.startsWith("feature:")
    ? use(loadFeatureEntries())
    : null;
  const entry = useMemo(
    () => (features ? features.entryFor : workshopEntry)(search.id),
    [features, search.id],
  );
  const [view, setView] = useState<Omit<ViewMessage, "source" | "type">>({
    theme: search.theme ?? "light",
    bg: search.bg,
  });
  const root = useRef<HTMLElement>(null);
  // Props and tokens edited in the view (PRD 108, part B).
  const [live, setLive] = useState<ReturnType<typeof readLiveMessage> | null>(
    null,
  );
  // Drawn once what it shows has loaded: a page's draft (PRD 107, part B),
  // Explore's reusable component (PRD 109), or every state with any chunk
  // it needs (a site block's). Until then the frame doesn't report a
  // height, so the view waits for it, and `<main>` has no `data-drawn`,
  // which `pnpm test:visual` waits for.
  const draft = search.page;
  const component = search.id.startsWith(componentTargetPrefix)
    ? designTargetId(search.id)
    : null;
  const [drawn, setDrawn] = useState(false);

  // The view sends the theme and background as they change, and edits;
  // Explore asks for a screenshot.
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (event.source !== window.parent) return;
      if (
        !isWorkshopMessage<ViewMessage | LiveMessage | CaptureMessage>(
          event.data,
        )
      )
        return;
      if (event.data.type === "capture") {
        if (typeof event.data.id === "string")
          void capture(root.current, event.data.id.slice(0, 40));
        return;
      }
      if (event.data.type === "live") setLive(readLiveMessage(event.data));
      if (event.data.type !== "view") return;
      setView({ theme: event.data.theme, bg: event.data.bg });
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  // The root route leaves the theme to the frame.
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = view.theme;
  }, [view.theme]);

  useLayoutEffect(() => forcePseudoStates(document), []);

  // Tokens edited in the view, over the stylesheet's.
  const tokensCss = live ? liveTokensCss(live.tokens) : "";
  useLayoutEffect(() => {
    if (!tokensCss) return;
    const sheet = document.createElement("style");
    sheet.dataset.workshopTokens = "";
    sheet.textContent = tokensCss;
    document.head.append(sheet);
    return () => sheet.remove();
  }, [tokensCss]);
  // Only what the props panel could have made: the address is a link's.
  const edited = (state: string) =>
    live?.props?.state === state && entry?.workshop
      ? livePatch(
          live.props.patch,
          stateAllowed(
            (entry.workshop.states[state] ?? {}) as Record<string, unknown>,
            live.props.fields,
          ),
        )
      : undefined;

  // Links stay put, forms hold, and files chosen or dropped go nowhere (no
  // upload starts), portals' included.
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (event.target instanceof Element && event.target.closest("a[href]"))
        event.preventDefault();
    };
    const onSubmit = (event: Event) => event.preventDefault();
    const onFile = (event: Event) => {
      const input = event.target;
      if (input instanceof HTMLInputElement && input.type === "file")
        event.stopPropagation();
    };
    const onDrop = (event: DragEvent) => {
      if (!event.dataTransfer?.types.includes("Files")) return;
      event.preventDefault();
      event.stopPropagation();
    };
    document.addEventListener("click", onClick, true);
    document.addEventListener("submit", onSubmit, true);
    document.addEventListener("change", onFile, true);
    document.addEventListener("drop", onDrop, true);
    return () => {
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("submit", onSubmit, true);
      document.removeEventListener("change", onFile, true);
      document.removeEventListener("drop", onDrop, true);
    };
  }, []);

  const drawnHeard = useRef(onDrawn);
  drawnHeard.current = onDrawn;
  useEffect(() => {
    if (drawn && root.current) drawnHeard.current?.(root.current);
  }, [drawn]);

  // The view sizes the iframe to what's drawn.
  useLayoutEffect(() => {
    const element = root.current;
    if (!element || !drawn) return;
    const report = () =>
      tell({
        source: "workshop",
        type: "size",
        height: Math.ceil(element.getBoundingClientRect().height),
      });
    const observer = new ResizeObserver(report);
    observer.observe(element);
    report();
    return () => observer.disconnect();
  }, [drawn]);

  if (draft)
    return (
      <main
        ref={root}
        id="main-content"
        data-workshop-frame={search.node ? `${draft}:${search.node}` : draft}
        data-drawn={drawn || undefined}
        className="min-w-0"
      >
        <Suspense fallback={null}>
          <DraftFrame
            page={draft}
            node={search.node}
            onDrawn={() => setDrawn(true)}
            onError={(message) =>
              tell({ source: "workshop", type: "error", message })
            }
          />
        </Suspense>
      </main>
    );

  if (component)
    return (
      <main
        ref={root}
        id="main-content"
        data-workshop-frame={search.id}
        data-drawn={drawn || undefined}
        data-scheme={view.theme}
        className="min-w-0"
      >
        <Suspense fallback={null}>
          <ComponentFrame
            id={component}
            variant={search.state}
            background={view.bg ?? "#ffffff"}
            onDrawn={() => setDrawn(true)}
            onError={(message) =>
              tell({ source: "workshop", type: "error", message })
            }
          />
        </Suspense>
      </main>
    );

  const states = !entry
    ? []
    : search.state
      ? entry.states.filter((state) => state === search.state)
      : entry.states;
  const labelled = !search.state;
  const block = entry?.kind === "block";
  const workshop = entry?.workshop;
  const cell = (state: string, drawn: ReactNode) => (
    <section
      key={state}
      aria-label={state}
      data-workshop-cell={state}
      className={
        block
          ? "border-border border-b last:border-b-0"
          : "border-border border-b p-6 last:border-b-0"
      }
    >
      {labelled && (
        <button
          type="button"
          data-workshop-label
          onClick={() => tell({ source: "workshop", type: "focus", state })}
          className={
            block
              ? "block w-full bg-canvas px-4 py-2 text-left font-mono text-(--fr-text-muted) text-[11px] hover:text-foreground"
              : "mb-4 block font-mono text-(--fr-text-muted) text-[11px] hover:text-foreground"
          }
        >
          {state}
        </button>
      )}
      <StateBoundary>{drawn}</StateBoundary>
    </section>
  );

  return (
    <main
      ref={root}
      id="main-content"
      data-workshop-frame={search.id}
      data-drawn={drawn || undefined}
      // A site block shows the site's dark mode, where it has one, as the
      // editor's canvas does.
      data-scheme={block ? view.theme : undefined}
      className="min-w-0"
    >
      <Suspense fallback={null}>
        {!entry ? (
          <p className="p-6 text-muted-foreground">
            {search.id || "This"} has no workshop.
          </p>
        ) : (
          <CodeVariant entry={entry} path={search.variant}>
            {(variant) => {
              if (block)
                return (
                  <BlockStates
                    name={entry.name}
                    states={states}
                    background={view.bg ?? "#ffffff"}
                    cell={cell}
                    edits={live?.props}
                    styles={live?.site}
                    variant={variant}
                  />
                );
              if (!workshop) return null;
              // A part's variant is swapped in where its owner's states
              // place the part; anything else's replaces the component.
              const drawn = !variant
                ? workshop
                : entry.owner
                  ? withPart(workshop, uiKit[entry.name], variant)
                  : withComponent(workshop, variant);
              return states.map((state) => {
                const patch = edited(state);
                return cell(
                  state,
                  <WorkshopState
                    entry={drawn}
                    state={state}
                    props={patch && { ...drawn.states[state], ...patch }}
                  />,
                );
              });
            }}
          </CodeVariant>
        )}
        {/* Commits with the states, so only once nothing beside it suspends. */}
        <Drawn onDrawn={setDrawn} />
      </Suspense>
    </main>
  );
}

type VariantProps = {
  entry: WorkshopEntry;
  path: string | undefined;
  children: (variant: ComponentType | undefined) => ReactNode;
};

/**
 * A code variant file (PRD 109, part B) loaded for the states to draw in
 * the component's place: its export under the component's name (a part's
 * own, for a part), or its default export. One that isn't in this build,
 * exports neither or fails to load says so in the frame and to the view.
 * The bundle's files are listened to, so one written while the frame is
 * open is drawn, and a fixed one is tried again.
 */
function CodeVariant(props: VariantProps) {
  const files = useCodeVariantFiles();
  const load = props.path ? files.get(props.path) : undefined;
  return (
    <VariantBoundary path={props.path} retry={load}>
      <LoadedVariant {...props} />
    </VariantBoundary>
  );
}

function LoadedVariant({ entry, path, children }: VariantProps) {
  const load = path ? loadCodeVariant(path) : null;
  const module = load ? use(load) : null;
  if (!path) return children(undefined);
  const slug = codeVariantSlug(path);
  if (!module)
    return (
      <VariantProblem
        problem={`${slug} isn't in this build: it shows once it's merged, or in development.`}
      />
    );
  const variant = variantComponent(module, entry.name) as ComponentType | null;
  if (!variant)
    return (
      <VariantProblem
        problem={`${slug} exports no ${entry.name} and no default component.`}
      />
    );
  if (entry.owner && !uiKit[entry.name])
    return (
      <VariantProblem
        problem={`${entry.name} isn't in the UI kit, so ${slug} can't stand in for it.`}
      />
    );
  return children(variant);
}

function VariantProblem({ problem }: { problem: string }) {
  useEffect(() => {
    tell({ source: "workshop", type: "error", message: problem });
  }, [problem]);
  return (
    <p role="alert" className="p-6 text-destructive">
      {problem}
    </p>
  );
}

/**
 * A variant file that throws as it loads (an agent's half-written file)
 * says so in the frame; it's tried again once the bundle has it anew.
 */
class VariantBoundary extends Component<
  { path: string | undefined; retry: unknown; children: ReactNode },
  { error: string | null; retry: unknown }
> {
  state = { error: null as string | null, retry: this.props.retry };
  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
  static getDerivedStateFromProps(
    props: { retry: unknown },
    state: { retry: unknown },
  ) {
    return props.retry === state.retry
      ? null
      : { error: null, retry: props.retry };
  }
  render() {
    return this.state.error !== null ? (
      <VariantProblem
        problem={`${codeVariantSlug(this.props.path ?? "")} couldn't be loaded: ${this.state.error}`}
      />
    ) : (
      this.props.children
    );
  }
}

/** Says the states beside it have drawn: a Suspense boundary commits them together. */
function Drawn({ onDrawn }: { onDrawn: (drawn: true) => void }) {
  useLayoutEffect(() => onDrawn(true), [onDrawn]);
  return null;
}
