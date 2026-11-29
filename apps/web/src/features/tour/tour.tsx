/*
 * The demo tour (PRD 56). Each step opens its screen, finds the element the
 * step is about (`data-tour` in that screen), rings it and puts a coachmark
 * next to it: a popover on wide screens, a bottom sheet on phones, and a card
 * in the middle when the element isn't there. The step is in the URL; this
 * browser only remembers where it was left, to offer resuming it.
 */
import { docPath, docsPath } from "@repo/contracts";
import {
  Button,
  Coachmark,
  Popover,
  PopoverAnchor,
  PopoverContent,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useUiStore } from "../../stores/ui-store";
import { pagesOptions } from "../admin/queries";
import { experimentsOptions } from "../experiments/queries";
import {
  isTourStep,
  nextTourParam,
  onTourRoute,
  pickTourExperiment,
  pickTourPage,
  previousTourParam,
  type TourParam,
  tourAnchors,
  tourCopy,
  tourPosition,
  tourTarget,
} from "./steps";

/** How long a step looks for its element before showing a card instead. */
const missingAfter = 2000;

export function Tour({
  param,
  pathname,
}: {
  param: TourParam;
  pathname: string;
}) {
  const navigate = useNavigate();
  const navigating = useRouterState({
    select: (state) => state.status === "pending",
  });
  const pages = useQuery(pagesOptions);
  const experiments = useQuery(experimentsOptions);
  const settled = !pages.isPending && !experiments.isPending;
  const context = useMemo(
    () => ({
      homePageId: pickTourPage(pages.data?.pages ?? []),
      experimentId: pickTourExperiment(experiments.data?.experiments ?? []),
    }),
    [pages.data, experiments.data],
  );
  const setTourResume = useUiStore((state) => state.setTourResume);

  function go(next: TourParam, replace = false) {
    const target = tourTarget(next, context);
    // Typed routes can't follow a union of destinations; tourTarget's
    // own type keeps each one to a real route and its search.
    if (target) void navigate({ ...target, replace } as never);
    else
      void navigate({
        to: ".",
        search: (prev: Record<string, unknown>) => ({ ...prev, tour: next }),
        replace,
      } as never);
  }
  function leave() {
    void navigate({
      to: ".",
      search: (prev: Record<string, unknown>) => ({
        ...prev,
        tour: undefined,
      }),
    } as never);
  }
  function finish() {
    setTourResume(null);
    leave();
  }

  // Remember the step for "Resume the tour"; skipping keeps it.
  useEffect(() => {
    if (isTourStep(param)) setTourResume(param === "done" ? null : param);
  }, [param, setTourResume]);

  // A step opened on another screen (a shared link, or after a refresh on
  // the wrong one) goes to its own, once.
  const routed = useRef<TourParam | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: go reads the latest context
  useEffect(() => {
    if (
      !settled ||
      navigating ||
      routed.current === param ||
      onTourRoute(param, pathname)
    )
      return;
    routed.current = param;
    go(param, true);
  }, [settled, navigating, param, pathname]);

  const compact = useMediaQuery("(max-width: 639px)");
  const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const selector = isTourStep(param) ? tourAnchors[param] : null;
  const onRoute = onTourRoute(param, pathname);
  const anchor = useTourAnchor(onRoute ? selector : null, pathname);

  useEffect(() => {
    const element = anchor.element;
    if (!element) return;
    const rect = element.getBoundingClientRect();
    const bottom = compact ? window.innerHeight * 0.45 : window.innerHeight;
    if (rect.top >= 64 && rect.bottom <= bottom) return;
    element.scrollIntoView({
      // The middle sits above a phone's sheet; a tall element shows its top.
      block: rect.height > window.innerHeight / 3 ? "start" : "center",
      behavior: reducedMotion ? "auto" : "smooth",
    });
  }, [anchor.element, compact, reducedMotion]);

  // Wait for the screen; then find its element or give up on it.
  if (!onRoute) return null;
  // Waiting also lets the screen take its own focus first (an autofocused
  // field), so the coachmark takes it after.
  if (selector && !anchor.element && !anchor.missing) return null;

  const layout = compact ? "sheet" : anchor.element ? "popover" : "centered";
  const card = (
    <TourCard
      param={param}
      pathname={pathname}
      layout={layout}
      onNext={() => {
        const next = nextTourParam(param);
        if (next) go(next);
        else finish();
      }}
      onBack={() => {
        const previous = previousTourParam(param);
        if (previous) go(previous);
      }}
      onSkip={leave}
      onFinish={finish}
    />
  );

  return (
    <>
      {anchor.element && <Highlight element={anchor.element} />}
      {layout === "popover" && anchor.element ? (
        <AnchoredCard element={anchor.element} param={param}>
          {card}
        </AnchoredCard>
      ) : layout === "sheet" ? (
        <div className="fixed inset-x-0 bottom-0 z-50 p-2">{card}</div>
      ) : (
        <div className="pointer-events-none fixed inset-0 z-50 grid place-items-center p-4">
          <div className="pointer-events-auto">{card}</div>
        </div>
      )}
    </>
  );
}

function TourCard({
  param,
  pathname,
  layout,
  onNext,
  onBack,
  onSkip,
  onFinish,
}: {
  param: TourParam;
  pathname: string;
  layout: "popover" | "centered" | "sheet";
  onNext: () => void;
  onBack: () => void;
  onSkip: () => void;
  onFinish: () => void;
}) {
  const id = useId();
  const ref = useRef<HTMLDivElement>(null);
  const copy = tourCopy(param, { pathname });
  const step = isTourStep(param) ? tourPosition(param) : undefined;
  const canGoBack = previousTourParam(param) !== null;

  // Each step takes focus, so the keys work straight away.
  // biome-ignore lint/correctness/useExhaustiveDependencies: refocus per step
  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
  }, [param, layout]);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const action =
      event.key === "Escape"
        ? param === "done"
          ? onFinish
          : onSkip
        : event.key === "ArrowRight" && param !== "done"
          ? onNext
          : event.key === "ArrowLeft" && canGoBack
            ? onBack
            : null;
    if (!action) return;
    // The screen under the tour has its own keys (Escape in the editor).
    event.preventDefault();
    event.stopPropagation();
    action();
  }

  const footer =
    param === "welcome" ? (
      <>
        <Button variant="ghost" className="mr-auto" onClick={onSkip}>
          Look around on my own
        </Button>
        <Button onClick={onNext}>Start the tour</Button>
      </>
    ) : (
      <>
        {param !== "done" && (
          <Button variant="ghost" className="mr-auto" onClick={onSkip}>
            Skip tour
          </Button>
        )}
        {canGoBack && (
          <Button variant="secondary" onClick={onBack}>
            Back
          </Button>
        )}
        {param === "done" ? (
          <Button onClick={onFinish}>Finish</Button>
        ) : (
          <Button onClick={onNext}>Next</Button>
        )}
      </>
    );

  return (
    <Coachmark
      ref={ref}
      tabIndex={-1}
      data-tour-card={param}
      role="dialog"
      aria-modal={false}
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-body`}
      aria-keyshortcuts="Escape ArrowLeft ArrowRight"
      titleId={`${id}-title`}
      bodyId={`${id}-body`}
      layout={layout}
      title={copy.title}
      step={step}
      onKeyDown={onKeyDown}
      actions={
        param === "done" ? (
          <>
            <Button asChild variant="tinted" onClick={onFinish}>
              <a href={docPath("run-it-locally")}>Clone and run it</a>
            </Button>
            <Button asChild variant="secondary" onClick={onFinish}>
              <a href={docsPath}>Read the docs</a>
            </Button>
          </>
        ) : undefined
      }
      footer={footer}
    >
      <p>{copy.body}</p>
      {param === "welcome" && (
        <p className="mt-2 text-[11px] text-(--fr-text-muted)">
          Esc skips it, the arrow keys move through it, and you can pick it up
          again from the banner at the top.
        </p>
      )}
    </Coachmark>
  );
}

/** The coachmark beside its element, kept on screen as the page scrolls. */
function AnchoredCard({
  element,
  param,
  children,
}: {
  element: HTMLElement;
  param: TourParam;
  children: ReactNode;
}) {
  const virtualRef = useMemo(() => ({ current: element }), [element]);
  return (
    <Popover open modal={false}>
      <PopoverAnchor virtualRef={virtualRef} />
      <PopoverContent
        side="bottom"
        align={param === "edit" ? "end" : "start"}
        sideOffset={12}
        collisionPadding={12}
        // The coachmark inside is the dialog; this only positions it.
        role="presentation"
        className="w-auto rounded-none bg-transparent p-0 shadow-none data-[state=open]:animate-none"
        // The tour isn't a menu: clicks and keys elsewhere leave it open.
        onOpenAutoFocus={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => event.preventDefault()}
        onEscapeKeyDown={(event) => event.preventDefault()}
        onInteractOutside={(event) => event.preventDefault()}
        onFocusOutside={(event) => event.preventDefault()}
      >
        {children}
      </PopoverContent>
    </Popover>
  );
}

/** A ring around the element a step is about. */
function Highlight({ element }: { element: HTMLElement }) {
  const [rect, setRect] = useState<DOMRect | null>(null);
  useEffect(() => {
    let frame = 0;
    const measure = () => {
      const next = element.getBoundingClientRect();
      setRect((prev) =>
        prev &&
        prev.top === next.top &&
        prev.left === next.left &&
        prev.width === next.width &&
        prev.height === next.height
          ? prev
          : next,
      );
      frame = requestAnimationFrame(measure);
    };
    measure();
    return () => cancelAnimationFrame(frame);
  }, [element]);
  if (!rect || rect.width === 0) return null;
  // Kept inside the window, so a ring round an edge button isn't cut off.
  const gap = 4;
  const left = Math.max(gap, rect.left - gap);
  const top = Math.max(gap, rect.top - gap);
  const right = Math.min(window.innerWidth - gap, rect.right + gap);
  const bottom = Math.min(window.innerHeight - gap, rect.bottom + gap);
  return (
    <div
      aria-hidden
      data-tour-highlight=""
      className="pointer-events-none fixed z-40 rounded-(--fr-radius) shadow-[0_0_0_2px_var(--fr-tint),0_0_0_6px_var(--fr-tint-dimmed)] motion-safe:animate-in-fade"
      style={{
        top,
        left,
        width: Math.max(0, right - left),
        height: Math.max(0, bottom - top),
      }}
    />
  );
}

/**
 * The step's element once it's on screen. The screen may still be loading,
 * so it keeps looking; after a while without it, `missing` turns true.
 */
function useTourAnchor(selector: string | null, screen: string) {
  const [found, setFound] = useState<{
    element: HTMLElement | null;
    missing: boolean;
  }>({ element: null, missing: false });
  // biome-ignore lint/correctness/useExhaustiveDependencies: look again on a new screen
  useEffect(() => {
    setFound({ element: null, missing: !selector });
    if (!selector) return;
    const started = Date.now();
    const look = () => {
      const element =
        [...document.querySelectorAll<HTMLElement>(selector)].find(
          (candidate) => candidate.getClientRects().length > 0,
        ) ?? null;
      const missing = !element && Date.now() - started >= missingAfter;
      setFound((prev) =>
        prev.element === element && prev.missing === missing
          ? prev
          : { element, missing },
      );
    };
    look();
    const timer = window.setInterval(look, 150);
    return () => window.clearInterval(timer);
  }, [selector, screen]);
  return found;
}

function useMediaQuery(query: string) {
  return useSyncExternalStore(
    (onChange) => {
      const media = window.matchMedia(query);
      media.addEventListener("change", onChange);
      return () => media.removeEventListener("change", onChange);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}
