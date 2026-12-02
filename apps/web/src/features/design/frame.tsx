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
import { forcePseudoStates, WorkshopState } from "@repo/ui/workshop";
import { useSearch } from "@tanstack/react-router";
import {
  Component,
  lazy,
  type ReactNode,
  Suspense,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { workshopFramePath } from "./search";
import {
  type FrameMessage,
  isWorkshopMessage,
  type ViewMessage,
  workshopEntry,
} from "./workshop";

const BlockStates = lazy(() => import("./block-frame"));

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
  const entry = useMemo(() => workshopEntry(search.id), [search.id]);
  const [view, setView] = useState<Omit<ViewMessage, "source" | "type">>({
    theme: search.theme ?? "light",
    bg: search.bg,
  });
  const root = useRef<HTMLElement>(null);

  // The view sends the theme and background as they change.
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (event.source !== window.parent) return;
      if (!isWorkshopMessage<ViewMessage>(event.data)) return;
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

  // Links stay put and forms hold, portals' included.
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (event.target instanceof Element && event.target.closest("a[href]"))
        event.preventDefault();
    };
    const onSubmit = (event: Event) => event.preventDefault();
    document.addEventListener("click", onClick, true);
    document.addEventListener("submit", onSubmit, true);
    return () => {
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("submit", onSubmit, true);
    };
  }, []);

  // The view sizes the iframe to what's drawn.
  useLayoutEffect(() => {
    const element = root.current;
    if (!element) return;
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
  }, []);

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
      // A site block shows the site's dark mode, where it has one, as the
      // editor's canvas does.
      data-scheme={block ? view.theme : undefined}
      className="min-w-0"
    >
      {!entry ? (
        <p className="p-6 text-muted-foreground">
          {search.id || "This"} has no workshop.
        </p>
      ) : block ? (
        <Suspense fallback={null}>
          <BlockStates
            name={entry.name}
            states={states}
            background={view.bg ?? "#ffffff"}
            cell={cell}
          />
        </Suspense>
      ) : (
        workshop &&
        states.map((state) =>
          cell(state, <WorkshopState entry={workshop} state={state} />),
        )
      )}
    </main>
  );
}
