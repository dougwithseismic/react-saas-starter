/*
 * Overlays on the live site (PRD 79, part C): modals, drawers and banners
 * built in the page editor. Loaded only on pages whose data carries one, in
 * the browser only, so the server's HTML never holds an overlay over the
 * page. One shows at a time.
 *
 * A link to `#overlay-<name>` opens one anywhere. Its automatic triggers
 * (leaving, a delay, scrolling, the visitor's country) run only on the
 * pages it's set to, as often as its frequency allows, and wait while the
 * cookie banner asks. When it last showed is kept in this browser's
 * storage, never in a cookie: that's functional (it stops the overlay
 * nagging), not tracking, so it needs no consent. The overlay's events go
 * through analytics, which the cookie banner does gate.
 */
import {
  isExitIntent,
  type NavMode,
  type OverlaySettings,
  overlayCloseHref,
  overlayDue,
  overlayNameFromHref,
  type PageAlternate,
  type SiteOverlay,
  scrolledPercent,
  siteOverlaySchema,
  visitorCountrySchema,
  withoutSitePartBlocks,
} from "@repo/contracts";
import { toast } from "@repo/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { X } from "lucide-react";
import {
  type CSSProperties,
  type RefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { analytics } from "../../../lib/analytics";
import { api } from "../../../lib/api";
import { useConsent } from "../../../lib/consent";
import { SiteContext } from "../kit/editable";
import { wrapTab } from "../kit/focus";
import { prefersReducedMotion } from "../kit/motion";
import { Content } from "../page";
import { useScrollLock } from "../scroll-lock";
import {
  type OverlayForm,
  OverlayFormContext,
  releaseOverlayLinks,
  takeHeldOverlayLink,
} from "./context";
import "../kit/site.css";
import "./overlays.css";

/** What showed it; sent with overlay_shown. */
type Trigger = "click" | "exit" | "delay" | "scroll" | "country" | "preview";
/** How it closed; sent with overlay_closed. */
type How = "button" | "escape" | "backdrop" | "link" | "form";

type Opened = {
  overlay: SiteOverlay;
  trigger: Trigger;
  /** Gets focus back on close, when the overlay took it. */
  opener: HTMLElement | null;
  preview: boolean;
};

/** How long the thank-you shows before an overlay set to close goes. */
const closeAfterSubmit = 1500;
/** The exit animation's length (overlays.css). */
const leaving = 180;

/* When this browser last showed each overlay ---------------------------- */

type Seen = { at?: number; done?: boolean };
const storageKey = (id: string) => `site-overlay:${id}`;
// Kept here too, for browsers that refuse storage: then it holds until the
// tab reloads.
const memory = new Map<string, Seen>();
const thisVisit = new Set<string>();

function readSeen(id: string) {
  let seen = memory.get(id) ?? {};
  let visit = thisVisit.has(id);
  try {
    const raw = localStorage.getItem(storageKey(id));
    if (raw) seen = { ...seen, ...(JSON.parse(raw) as Seen) };
    visit ||= sessionStorage.getItem(storageKey(id)) === "1";
  } catch {
    /* Storage is off: the memory above holds. */
  }
  return {
    at: typeof seen.at === "number" ? seen.at : null,
    thisVisit: visit,
    done: seen.done === true,
  };
}

function writeSeen(id: string, change: Seen) {
  const { at, done } = readSeen(id);
  const next: Seen = {
    ...(at === null ? {} : { at }),
    ...(done ? { done } : {}),
    ...change,
  };
  memory.set(id, next);
  thisVisit.add(id);
  try {
    localStorage.setItem(storageKey(id), JSON.stringify(next));
    sessionStorage.setItem(storageKey(id), "1");
  } catch {
    /* Storage is off: the memory above holds. */
  }
}

/** Whether an automatic trigger may show it now. */
function due(overlay: SiteOverlay) {
  const seen = readSeen(overlay.id);
  // Someone who sent its form isn't asked again.
  return !seen.done && overlayDue(overlay.settings.frequency, seen, Date.now());
}

// Asked only by an overlay that needs it, once a visit; a failure is asked
// again on the next page.
const countryOptions = {
  queryKey: ["site", "country"],
  queryFn: ({ signal }: { signal: AbortSignal }) =>
    api("/api/site/country", visitorCountrySchema, signal).then(
      (body) => body.country,
    ),
  staleTime: Number.POSITIVE_INFINITY,
};

/**
 * Arms an overlay's automatic triggers; `fire` runs at most once. Returns
 * how to disarm them.
 */
function arm(
  { triggers }: OverlaySettings,
  fire: (trigger: Trigger) => void,
): () => void {
  const stops: (() => void)[] = [];
  let fired = false;
  const once = (trigger: Trigger) => {
    if (fired) return;
    fired = true;
    for (const stop of stops) stop();
    fire(trigger);
  };
  if (triggers.delay !== null) {
    const timer = window.setTimeout(() => once("delay"), triggers.delay * 1000);
    stops.push(() => window.clearTimeout(timer));
  }
  if (triggers.scroll !== null) {
    const at = triggers.scroll;
    const check = () => {
      const { scrollY, innerHeight } = window;
      const height = document.documentElement.scrollHeight;
      if (scrolledPercent(scrollY, innerHeight, height) >= at) once("scroll");
    };
    window.addEventListener("scroll", check, { passive: true });
    // A page too short to scroll counts as scrolled, once it's laid out.
    const first = window.setTimeout(check, 600);
    stops.push(() => {
      window.removeEventListener("scroll", check);
      window.clearTimeout(first);
    });
  }
  // Only a mouse can head for the tabs; touch screens have no such moment.
  if (
    triggers.exitIntent &&
    window.matchMedia("(hover: hover) and (pointer: fine)").matches
  ) {
    const leave = (event: MouseEvent) => {
      if (isExitIntent(event)) once("exit");
    };
    document.addEventListener("mouseout", leave);
    stops.push(() => document.removeEventListener("mouseout", leave));
  }
  // Only a country: it shows as the page opens, to visitors there.
  if (
    triggers.countries.length > 0 &&
    !triggers.exitIntent &&
    triggers.delay === null &&
    triggers.scroll === null
  )
    once("country");
  return () => {
    fired = true;
    for (const stop of stops) stop();
  };
}

/* The overlay on screen ------------------------------------------------- */

// Every control a visitor can Tab to inside it.
const focusable = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled]):not([type=hidden])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]",
]
  .map((selector) => `${selector}:not([tabindex="-1"])`)
  .join(", ");

function OverlayView({
  opened,
  closing,
  panel,
  form,
  onClose,
  site,
}: {
  opened: Opened;
  closing: boolean;
  panel: RefObject<HTMLDivElement | null>;
  form: OverlayForm;
  onClose: (how: How) => void;
  site: { nav: NavMode; languages?: PageAlternate[]; language?: string };
}) {
  const { overlay, trigger } = opened;
  const { settings } = overlay;
  const modal = settings.kind !== "banner";
  // Modals and drawers hold the page still; a banner lets it scroll on.
  useScrollLock(modal);
  // A banner that arrives by itself doesn't pull focus from the page.
  const takesFocus = modal || trigger === "click" || trigger === "preview";
  useEffect(() => {
    if (takesFocus) panel.current?.focus({ preventScroll: true });
  }, [takesFocus, panel]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const box = panel.current;
      if (!box || event.defaultPrevented) return;
      // Focus goes round a modal's controls and never leaves it.
      if (event.key === "Tab" && modal) wrapTab(event, box, focusable);
      if (event.key !== "Escape" || !settings.closeOnEscape) return;
      // A banner closes on Escape only while focus is in it.
      if (!modal && !box.contains(document.activeElement)) return;
      event.preventDefault();
      onClose("escape");
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [settings.closeOnEscape, modal, onClose, panel]);
  const root = overlay.content.ROOT?.props as
    | { background?: string; color?: string }
    | undefined;
  const content = useMemo(
    () => withoutSitePartBlocks(overlay.content),
    [overlay.content],
  );
  return createPortal(
    <div
      className="site site-overlay-root"
      data-kind={settings.kind}
      data-position={settings.position}
      data-state={closing ? "closing" : "open"}
      style={{ "--overlay-width": `${settings.width}px` } as CSSProperties}
    >
      {modal && (
        <div
          className="site-overlay-backdrop"
          aria-hidden="true"
          onClick={
            settings.closeOnBackdrop ? () => onClose("backdrop") : undefined
          }
        />
      )}
      <div
        ref={panel}
        {...(modal
          ? { role: "dialog", "aria-modal": true, "aria-label": overlay.title }
          : { role: "region", "aria-label": overlay.title })}
        tabIndex={-1}
        className="site-overlay-panel"
        data-overlay={overlay.name}
        style={{
          background: root?.background ?? "#ffffff",
          color: root?.color ?? "#111111",
        }}
      >
        {settings.closeButton && (
          <button
            type="button"
            className="site-overlay-close"
            aria-label="Close"
            onClick={() => onClose("button")}
          >
            <X aria-hidden="true" />
          </button>
        )}
        <div className="site-overlay-scroll">
          <OverlayFormContext.Provider value={form}>
            <SiteContext.Provider value={{ ...site, part: true }}>
              <Content content={content} />
            </SiteContext.Provider>
          </OverlayFormContext.Provider>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/* The runtime ----------------------------------------------------------- */

export default function OverlayRuntime({
  overlays,
  previewId,
  nav,
  languages,
  language,
}: {
  overlays: SiteOverlay[];
  /** An overlay's draft to open at once, for an admin's Preview on page. */
  previewId?: string | null;
  nav: NavMode;
  languages?: PageAlternate[];
  language?: string;
}) {
  const consent = useConsent();
  const queryClient = useQueryClient();
  const [opened, setOpened] = useState<Opened | null>(null);
  const [closing, setClosing] = useState(false);
  // An automatic trigger that fired while the cookie banner was asking.
  const [waiting, setWaiting] = useState<Opened | null>(null);
  const panel = useRef<HTMLDivElement | null>(null);
  const current = useRef<Opened | null>(null);
  current.current = opened;
  const converted = useRef(false);
  const leavingNow = useRef(false);
  const timers = useRef<number[]>([]);
  const later = useCallback((run: () => void, ms: number) => {
    timers.current.push(window.setTimeout(run, ms));
  }, []);
  const cancelTimers = useCallback(() => {
    for (const timer of timers.current) window.clearTimeout(timer);
    timers.current = [];
  }, []);
  useEffect(() => cancelTimers, [cancelTimers]);
  const asking = useRef(consent.showing);
  asking.current = consent.showing;

  const preview = useQuery({
    queryKey: ["overlay-preview", previewId],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/overlays/${encodeURIComponent(previewId ?? "")}/preview`,
        siteOverlaySchema,
        signal,
      ),
    enabled: Boolean(previewId),
    retry: false,
    staleTime: 0,
    gcTime: 0,
  });

  const byName = useMemo(() => {
    const map = new Map(overlays.map((overlay) => [overlay.name, overlay]));
    if (preview.data) map.set(preview.data.name, preview.data);
    return map;
  }, [overlays, preview.data]);

  const show = useCallback(
    (next: Opened) => {
      // A link in one overlay can open another in its place (its close is
      // counted already if it was on its way out).
      const was = current.current;
      if (was && !was.preview && !leavingNow.current)
        analytics.track("overlay_closed", {
          overlay: was.overlay.id,
          how: "link",
        });
      cancelTimers();
      converted.current = false;
      leavingNow.current = false;
      setClosing(false);
      setOpened(next);
      if (next.preview) return;
      writeSeen(next.overlay.id, { at: Date.now() });
      analytics.track("overlay_shown", {
        overlay: next.overlay.id,
        trigger: next.trigger,
      });
    },
    [cancelTimers],
  );

  /** An automatic trigger fired: show it, unless something else is up. */
  const offer = useCallback(
    (overlay: SiteOverlay, trigger: Trigger) => {
      if (current.current) return;
      const next = { overlay, trigger, opener: null, preview: false };
      if (asking.current) setWaiting((first) => first ?? next);
      else show(next);
    },
    [show],
  );

  // Shown once the cookie banner has its answer.
  useEffect(() => {
    if (!waiting || consent.showing) return;
    setWaiting(null);
    if (!current.current) show(waiting);
  }, [waiting, consent.showing, show]);

  const finish = useCallback(() => {
    const was = current.current;
    leavingNow.current = false;
    setOpened(null);
    setClosing(false);
    // Focus goes back where it was: the link that opened it, most often.
    if (was?.opener?.isConnected) was.opener.focus({ preventScroll: true });
  }, []);

  const close = useCallback(
    (how: How) => {
      const was = current.current;
      if (!was || leavingNow.current) return;
      leavingNow.current = true;
      if (!was.preview)
        analytics.track("overlay_closed", { overlay: was.overlay.id, how });
      if (prefersReducedMotion()) finish();
      else {
        setClosing(true);
        later(finish, leaving);
      }
    },
    [finish, later],
  );

  const convert = useCallback((action: "form" | "link") => {
    const was = current.current;
    if (!was || was.preview || converted.current) return;
    converted.current = true;
    analytics.track("overlay_converted", { overlay: was.overlay.id, action });
  }, []);

  // Links: one to an overlay opens it; inside one, a close link closes it
  // and any other link counts as acting on it.
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      const link = (event.target as Element | null)?.closest?.("a[href]");
      if (!(link instanceof HTMLAnchorElement)) return;
      const href = link.getAttribute("href") ?? "";
      const inside = panel.current?.contains(link) ?? false;
      if (inside && href === overlayCloseHref) {
        event.preventDefault();
        close("link");
        return;
      }
      const name = overlayNameFromHref(href);
      if (inside && !name) {
        convert("link");
        return;
      }
      const overlay = name ? byName.get(name) : undefined;
      if (!overlay || event.button !== 0) return;
      event.preventDefault();
      if (current.current?.overlay.id === overlay.id) return;
      show({
        overlay,
        trigger: "click",
        // Opened from inside another, focus goes back past both.
        opener: inside ? (current.current?.opener ?? null) : link,
        preview: overlay.id === preview.data?.id,
      });
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, [byName, close, convert, show, preview.data?.id]);

  // A link clicked while this loaded opens it now, as does a link from
  // another page (`/pricing#overlay-newsletter`) to one this page carries.
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, on arrival
  useEffect(() => {
    const held = takeHeldOverlayLink();
    const href = held?.getAttribute("href") ?? window.location.hash;
    const overlay = byName.get(overlayNameFromHref(href) ?? "");
    if (overlay && !held)
      window.history.replaceState(
        window.history.state,
        "",
        window.location.pathname + window.location.search,
      );
    if (overlay)
      show({ overlay, trigger: "click", opener: held, preview: false });
    return releaseOverlayLinks;
  }, []);

  // So does its address typed in, or gone back to.
  useEffect(() => {
    const onHash = () => {
      const overlay = byName.get(
        overlayNameFromHref(window.location.hash) ?? "",
      );
      if (!overlay) return;
      window.history.replaceState(
        window.history.state,
        "",
        window.location.pathname + window.location.search,
      );
      if (current.current?.overlay.id !== overlay.id)
        show({ overlay, trigger: "click", opener: null, preview: false });
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, [byName, show]);

  // Automatic triggers, for the overlays set to show on this page; none
  // while an admin previews one.
  useEffect(() => {
    if (previewId) return;
    let live = true;
    const disarms: (() => void)[] = [];
    for (const overlay of overlays) {
      if (!overlay.targeted || !due(overlay)) continue;
      const start = () => {
        if (live)
          disarms.push(
            arm(overlay.settings, (trigger) => offer(overlay, trigger)),
          );
      };
      const { countries } = overlay.settings.triggers;
      // An unknown country never matches.
      if (countries.length)
        void queryClient
          .fetchQuery(countryOptions)
          .catch(() => null)
          .then(
            (code) =>
              code &&
              (countries as readonly string[]).includes(code) &&
              start(),
          );
      else start();
    }
    return () => {
      live = false;
      for (const disarm of disarms) disarm();
    };
  }, [overlays, previewId, offer, queryClient]);

  // Preview on page: the draft opens at once.
  useEffect(() => {
    if (preview.data)
      show({
        overlay: preview.data,
        trigger: "preview",
        opener: null,
        preview: true,
      });
  }, [preview.data, show]);
  useEffect(() => {
    if (preview.error)
      toast.error(`Couldn't preview the overlay: ${preview.error.message}`);
  }, [preview.error]);

  const id = opened?.overlay.id;
  const isPreview = opened?.preview ?? false;
  const closesAfterSubmit = opened?.overlay.settings.afterSubmit === "close";
  const form = useMemo<OverlayForm | null>(
    () =>
      id
        ? {
            id,
            preview: isPreview,
            onSubmitted: () => {
              convert("form");
              if (!isPreview) writeSeen(id, { done: true });
              if (closesAfterSubmit)
                later(() => close("form"), closeAfterSubmit);
            },
          }
        : null,
    [id, isPreview, closesAfterSubmit, convert, close, later],
  );

  if (!opened || !form) return null;
  return (
    <OverlayView
      key={`${opened.overlay.id}-${opened.trigger}`}
      opened={opened}
      closing={closing}
      panel={panel}
      form={form}
      onClose={close}
      site={{ nav, languages, language }}
    />
  );
}
