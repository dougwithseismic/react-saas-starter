/*
 * Overlays on the live site (PRD 79, part C; PRD 88): modals, slide-ins,
 * banners, full-screen takeovers and corner cards built in the page
 * editor. Loaded only on pages whose data carries one, or when something
 * asks for one (a link to one the page doesn't carry, `?overlay=`, the
 * developer call), in the browser only, so the server's HTML never holds
 * an overlay over the page. One shows at a time in the page's one place
 * for an overlay, and one banner at its edge beside it (PRD 106): a banner
 * neither waits for the other nor holds it back, and quiet time leaves it
 * be. Modals, slide-ins and full-screen ones are dialogs that hold focus
 * and the page still; banners and corners are regions that leave the page
 * usable and take focus only when a link opens them. On phones each takes
 * its phone layout.
 *
 * A link to `#overlay-<name>`, `?overlay=<name>`, a click on its anchor
 * layer and `window.site.overlays.open("<name>")` open one anywhere,
 * whatever its rule. Its automatic triggers (the page opening, leaving, a
 * delay, scrolling, a section in view, idling, the visit's pages, time on
 * the site, a form sent) run on the pages its rule allows, and open it
 * only when its whole verdict (`overlayVerdict`: its rule, how often it
 * shows, the site's quiet time) says yes; when several fire at once for
 * the same place, the highest priority goes first and the others wait for
 * it to close. They
 * wait while the cookie banner asks, except a top banner opening over the
 * room the page kept for it, which would otherwise leave that room empty
 * at the top until the visitor answers. An anchor layer that isn't a control
 * itself becomes one (a button a keyboard reaches), and a control inside
 * it (a link, a field) still does its own thing. What this browser has seen is kept in
 * its storage, never in a cookie: that's functional (it stops overlays
 * nagging), not tracking, so it needs no consent. The overlay's events go
 * through analytics, which the cookie banner does gate.
 *
 * Part C: a paused overlay's automatic triggers and teaser stop at once
 * (the server carries its paused state without a publish); its link opens
 * it, or not, as chosen when it was paused. One closed without being acted
 * on leaves its teaser, if it has one, for the rest of the visit: a small
 * tab in a corner that opens it again. One teaser at a time, the highest
 * priority's, never while an overlay is open or the cookie banner asks.
 * A translated page asks for a linked overlay in its language.
 */
import {
  isExitIntent,
  isExplicitOverlayTrigger,
  isPhoneExitIntent,
  isPopupKind,
  isTabReturnExitIntent,
  type NavMode,
  type OverlaySettings,
  type OverlayShowTrigger,
  type OverlaySiteRules,
  type OverlayVerdict,
  overlayAddressParam,
  overlayBehaviour,
  overlayCloseHref,
  overlayCountdownEnd,
  overlayCountdownEnded,
  overlayHasAutoTrigger,
  overlayInterrupts,
  overlayNameFromHref,
  overlayOpensOnLoad,
  overlayReadsProduct,
  overlayServerNeeds,
  overlayTeaserContent,
  overlayTeaserText,
  overlayVerdict,
  type PageAlternate,
  type SiteOverlay,
  type SiteVisitor,
  scrolledPercent,
  siteOverlaySchema,
  withoutSitePartBlocks,
} from "@repo/contracts";
import { toast } from "@repo/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import {
  lazy,
  type RefObject,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import { analytics } from "../../../lib/analytics";
import { api } from "../../../lib/api";
import { useConsent } from "../../../lib/consent";
import { formSentEvent, noteVisit, visitFacts } from "../../../lib/visit";
import { SiteContext } from "../kit/editable";
import { wrapTab } from "../kit/focus";
import { prefersReducedMotion } from "../kit/motion";
import { Content } from "../page";
import { useScrollLock } from "../scroll-lock";
import {
  connectOverlayRuntime,
  type OverlayForm,
  OverlayFormContext,
} from "./context";
import {
  browserFacts,
  isPhoneScreen,
  overlayReach,
  pageSoldOut,
  phoneQuery,
  visitorOptions,
  whenCountdownEnds,
} from "./facts";
import {
  adoptBannerRoom,
  bannerRoomHeld,
  followBanner,
  overlayRoomOn,
  releaseBannerRoom,
} from "./room";
import {
  due,
  hideTeaser,
  noteActed,
  noteClosed,
  noteQuiet,
  noteTeaser,
  teaserDue,
  writeSeen,
} from "./seen";
import {
  type OverlayFrameProps,
  OverlayShell,
  overlayExitSeconds,
} from "./shell";
import { TeaserShell } from "./teaser";
import "../kit/site.css";
import "./overlays.css";

// An admin's Preview on page bar, loaded only for a preview.
const PreviewBar = lazy(() => import("./preview-bar"));

/** What showed it; sent with overlay_shown. */
type Trigger = OverlayShowTrigger;
/** How it closed; sent with overlay_closed. */
type How = "button" | "escape" | "backdrop" | "link" | "form";

type Opened = {
  overlay: SiteOverlay;
  trigger: Trigger;
  /** Gets focus back on close, when the overlay took it. */
  opener: HTMLElement | null;
  preview: boolean;
  /** Each showing draws afresh, so the entrance plays again. */
  at?: number;
};

const quietRules: OverlaySiteRules = {
  quiet: "off",
  minutes: 10,
  timeZone: "UTC",
};

/* Phones ------------------------------------------------------------------ */

function subscribePhone(change: () => void) {
  const query = window.matchMedia(phoneQuery);
  query.addEventListener("change", change);
  return () => query.removeEventListener("change", change);
}
function usePhone() {
  return useSyncExternalStore(subscribePhone, isPhoneScreen, () => false);
}

/* Triggers ---------------------------------------------------------------- */

/**
 * Arms an overlay's automatic triggers; `fire` runs at most once. Returns
 * how to disarm them.
 */
function arm(
  settings: OverlaySettings,
  fire: (trigger: Trigger) => void,
): () => void {
  const { triggers } = settings;
  const stops: (() => void)[] = [];
  let fired = false;
  const once = (trigger: Trigger) => {
    if (fired) return;
    fired = true;
    for (const stop of stops) stop();
    fire(trigger);
  };
  const after = (ms: number, trigger: Trigger) => {
    const timer = window.setTimeout(() => once(trigger), Math.max(0, ms));
    stops.push(() => window.clearTimeout(timer));
  };
  const listen = (
    target: EventTarget,
    type: string,
    handler: (event: Event) => void,
  ) => {
    target.addEventListener(type, handler, { passive: true });
    stops.push(() => target.removeEventListener(type, handler));
  };
  // As the page opens (and, from before part B, a country with nothing
  // else to open it).
  if (overlayOpensOnLoad(settings))
    after(0, triggers.load ? "load" : "country");
  if (triggers.delay !== null) after(triggers.delay * 1000, "delay");
  if (triggers.scroll !== null) {
    const at = triggers.scroll;
    const check = () => {
      const { scrollY, innerHeight } = window;
      const height = document.documentElement.scrollHeight;
      if (scrolledPercent(scrollY, innerHeight, height) >= at) once("scroll");
    };
    listen(window, "scroll", check);
    // A page too short to scroll counts as scrolled, once it's laid out.
    const first = window.setTimeout(check, 600);
    stops.push(() => window.clearTimeout(first));
  }
  if (triggers.exitIntent) {
    if (window.matchMedia("(hover: hover) and (pointer: fine)").matches)
      listen(document, "mouseout", (event) => {
        if (isExitIntent(event as MouseEvent)) once("exit");
      });
    else {
      // A phone or tablet has no pointer to leave by: a quick flick back up once
      // they've read a third of the page, or coming back to the tab.
      let deepest = 0;
      let samples: { y: number; at: number }[] = [];
      listen(window, "scroll", () => {
        const now = performance.now();
        const { scrollY, innerHeight } = window;
        const height = document.documentElement.scrollHeight;
        deepest = Math.max(
          deepest,
          scrolledPercent(scrollY, innerHeight, height),
        );
        samples = [
          ...samples.filter((sample) => now - sample.at <= 400),
          { y: scrollY, at: now },
        ];
        const top = samples.reduce((a, b) => (b.y > a.y ? b : a));
        if (
          isPhoneExitIntent({
            deepest,
            from: top.y,
            to: scrollY,
            ms: now - top.at,
            viewport: innerHeight,
          })
        )
          once("exit");
      });
      // Coming back after a while away; not after a quick look elsewhere
      // (copying a one-time code, say).
      let away: number | null = null;
      listen(document, "visibilitychange", () => {
        if (document.visibilityState === "hidden") away = Date.now();
        else if (away !== null) {
          const ms = Date.now() - away;
          away = null;
          if (isTabReturnExitIntent(ms)) once("exit");
        }
      });
    }
  }
  if (triggers.view !== null) {
    const target = document.getElementById(triggers.view);
    if (target && "IntersectionObserver" in window) {
      const observer = new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting)) once("view");
        },
        { threshold: 0.25 },
      );
      observer.observe(target);
      stops.push(() => observer.disconnect());
    }
  }
  if (triggers.idle !== null) {
    const wait = triggers.idle * 1000;
    let timer = window.setTimeout(() => once("idle"), wait);
    const reset = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => once("idle"), wait);
    };
    for (const type of [
      "scroll",
      "keydown",
      "pointermove",
      "pointerdown",
      "touchstart",
      "wheel",
    ])
      listen(type === "scroll" ? window : document, type, reset);
    stops.push(() => window.clearTimeout(timer));
  }
  if (triggers.visitPages !== null) {
    if (visitFacts().pagesThisVisit >= triggers.visitPages) after(0, "pages");
  }
  if (triggers.siteTime !== null)
    after((triggers.siteTime - visitFacts().secondsOnSite) * 1000, "time");
  if (triggers.afterForm !== null) {
    const formId = triggers.afterForm;
    listen(window, formSentEvent, (event) => {
      if ((event as CustomEvent<{ formId?: string }>).detail?.formId === formId)
        once("form");
    });
  }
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

/**
 * A top banner that pushes the page down (or a bottom one that keeps the
 * page's end clear) takes its height in room, and the site header moves
 * below it. One that scrolls away gives the header its place back as the
 * page scrolls. A top one whose room the server's HTML kept (room.tsx)
 * takes no more: the room lets its copy go and follows this one's height.
 */
function useBannerRoom(
  box: RefObject<HTMLDivElement | null>,
  settings: OverlaySettings,
  on: boolean,
  id: string,
) {
  const { position } = settings;
  const away = settings.banner.scroll === "away";
  useLayoutEffect(() => {
    const element = box.current;
    if (!on || !element) return;
    const html = document.documentElement;
    const kept = position === "top" && bannerRoomHeld(id);
    if (!kept) html.dataset.siteBanner = position;
    // Drawn here, over its room: the room keeps only its height.
    const unadopt = kept ? adoptBannerRoom(id, element) : null;
    const follow = followBanner(
      element,
      { away, offset: position === "top" },
      (height) => {
        if (!kept) html.style.setProperty("--site-banner-space", `${height}px`);
      },
    );
    return () => {
      follow.stop();
      unadopt?.();
      delete html.dataset.siteBanner;
      html.style.removeProperty("--site-banner-space");
      if (position === "top") html.style.removeProperty("--site-banner-offset");
    };
  }, [box, on, position, away, id]);
}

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
  const phone = usePhone();
  const { dialog, outside, layout } = overlayBehaviour(settings, phone);
  // Dialogs hold the page still; a banner or corner lets it scroll on.
  useScrollLock(dialog);
  useBannerRoom(
    panel,
    settings,
    settings.kind === "banner" && settings.banner.push && layout === "bar",
    overlay.id,
  );
  // A banner or corner that arrives by itself doesn't pull focus from the
  // page; opened from a link (or its address, or code), it takes it.
  const takesFocus = dialog || isExplicitOverlayTrigger(trigger);
  useEffect(() => {
    if (takesFocus) panel.current?.focus({ preventScroll: true });
  }, [takesFocus, panel]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const box = panel.current;
      if (!box || event.defaultPrevented) return;
      // Focus goes round a dialog's controls and never leaves it.
      if (event.key === "Tab" && dialog) wrapTab(event, box, focusable);
      if (event.key !== "Escape" || !settings.closeOnEscape) return;
      // A banner or corner closes on Escape only while focus is in it.
      if (!dialog && !box.contains(document.activeElement)) return;
      event.preventDefault();
      onClose("escape");
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [settings.closeOnEscape, dialog, onClose, panel]);
  const root = overlay.content.ROOT?.props as OverlayFrameProps | undefined;
  const content = useMemo(
    () => withoutSitePartBlocks(overlay.content),
    [overlay.content],
  );
  return createPortal(
    <OverlayShell
      settings={settings}
      title={overlay.title}
      phone={phone}
      closing={closing}
      frame={{
        background: root?.background,
        color: root?.color,
        style: root?.style,
      }}
      boxRef={panel}
      onClose={() => onClose("button")}
      onBackdrop={
        outside && settings.closeOnBackdrop
          ? () => onClose("backdrop")
          : undefined
      }
    >
      <OverlayFormContext.Provider value={form}>
        <SiteContext.Provider value={{ ...site, part: true, overlay: true }}>
          <Content content={content} />
        </SiteContext.Provider>
      </OverlayFormContext.Provider>
    </OverlayShell>,
    document.body,
  );
}

/** Its teaser: the tab's layers drawn in the corner, over one button. */
function TeaserView({
  overlay,
  content,
  hidden,
  openRef,
  onOpen,
  onHide,
  site,
}: {
  overlay: SiteOverlay;
  content: SiteOverlay["content"];
  hidden: boolean;
  openRef: RefObject<HTMLButtonElement | null>;
  onOpen: () => void;
  onHide: () => void;
  site: { nav: NavMode; languages?: PageAlternate[]; language?: string };
}) {
  const label = useMemo(
    () => overlayTeaserText(overlay.content),
    [overlay.content],
  );
  return createPortal(
    <TeaserShell
      position={overlay.settings.teaser.position}
      hidden={hidden}
      label={label}
      title={overlay.title}
      dialog={overlayBehaviour(overlay.settings, isPhoneScreen()).dialog}
      openRef={openRef}
      onOpen={onOpen}
      onHide={onHide}
    >
      <SiteContext.Provider value={{ ...site, part: true, overlay: true }}>
        <Content content={content} />
      </SiteContext.Provider>
    </TeaserShell>,
    document.body,
  );
}

/* The runtime ----------------------------------------------------------- */

/**
 * A published overlay by name, for a link to one the page doesn't carry:
 * in the page's language, when it has a translation there.
 */
const publishedOptions = (name: string, language?: string) => ({
  queryKey: ["site", "overlay", name, language ?? null],
  queryFn: ({ signal }: { signal: AbortSignal }) =>
    api(
      `/api/site/overlays/${encodeURIComponent(name)}${
        language ? `?language=${encodeURIComponent(language)}` : ""
      }`,
      siteOverlaySchema,
      signal,
    ),
  staleTime: 60_000,
  retry: false,
});

/**
 * Whether a visitor can see and reach it: not in a closed menu, a copy for
 * another screen size, or anything hidden.
 */
function reachable(element: HTMLElement) {
  if (element.tabIndex < 0) return false;
  if (element.closest("[inert], [hidden], [aria-hidden='true']")) return false;
  // Older browsers without checkVisibility: laid out at all.
  return typeof element.checkVisibility === "function"
    ? element.checkVisibility({ visibilityProperty: true })
    : element.getClientRects().length > 0;
}

/** The first link on the page to it a visitor can reach, for focus to go back to. */
function linkTo(name: string) {
  for (const link of document.querySelectorAll<HTMLAnchorElement>("a[href]"))
    if (
      overlayNameFromHref(link.getAttribute("href") ?? "") === name &&
      reachable(link)
    )
      return link;
  return null;
}

/** Where focus is now, unless nowhere in particular. */
function focused() {
  const held = document.activeElement;
  return held instanceof HTMLElement && held !== document.body ? held : null;
}

// An element that's a control already: an anchor layer that's one keeps
// its own role, and one inside a layer does its own thing when clicked.
const controls =
  "a[href], button, input, select, textarea, label, summary, [role=button], [role=link], [tabindex]";

/**
 * Where an overlay opens: the page's one place for an overlay (a modal, a
 * slide-in, full screen or a corner), or its edge, beside it (a banner:
 * PRD 106). Each holds one at a time.
 */
type Lane = "main" | "edge";
const laneOf = ({ settings: { kind } }: SiteOverlay): Lane =>
  isPopupKind(kind) && !overlayInterrupts(kind) ? "edge" : "main";

/**
 * One place an overlay opens in, and what it knows while one's there:
 * whether it's on its way out, whether its form was sent or a link in it
 * followed, and its timers.
 */
function useSlot({
  lane,
  roomFor,
  onFree,
  onTeaser,
}: {
  lane: Lane;
  /** The banner whose room the page kept, until it opens or won't. */
  roomFor: RefObject<string | null>;
  /** It's free again: any that waited are weighed. */
  onFree: () => void;
  /** Its teaser shows here now (closed without being acted on), or redraws. */
  onTeaser: (id: string | null) => void;
}) {
  const router = useRouter();
  const [opened, setOpened] = useState<Opened | null>(null);
  const [closing, setClosing] = useState(false);
  const panel = useRef<HTMLDivElement | null>(null);
  const current = useRef<Opened | null>(null);
  current.current = opened;
  const converted = useRef(false);
  // Its form was sent: closing it now isn't saying no.
  const sent = useRef(false);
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
  const calls = useRef({ onFree, onTeaser });
  calls.current = { onFree, onTeaser };

  const show = useCallback(
    (next: Opened) => {
      // Its countdown has run out and stops it (PRD 95): it's over.
      if (
        !next.preview &&
        overlayCountdownEnded(next.overlay.content, Date.now())
      )
        return;
      // A link in one overlay can open another in its place (its close is
      // counted already if it was on its way out).
      const was = current.current;
      if (was && !was.preview && !leavingNow.current)
        analytics.track("overlay_closed", {
          overlay: was.overlay.id,
          how: "link",
        });
      if (was && was.overlay.id !== next.overlay.id)
        releaseBannerRoom(was.overlay.id);
      // Another banner opened first: the kept room goes, and the banner
      // opens later, if it still may, making its own.
      if (lane === "edge") {
        const room = roomFor.current;
        roomFor.current = null;
        if (room && room !== next.overlay.id) releaseBannerRoom(room);
      }
      current.current = next;
      cancelTimers();
      converted.current = false;
      sent.current = false;
      leavingNow.current = false;
      setClosing(false);
      setOpened(next);
      if (next.preview) return;
      writeSeen(next.overlay.id, { at: Date.now() });
      // Quiet time counts the ones that open by themselves in the page's
      // one place; a banner at its edge leaves it be.
      if (lane === "main" && !isExplicitOverlayTrigger(next.trigger))
        noteQuiet(next.overlay.id);
      analytics.track("overlay_shown", {
        overlay: next.overlay.id,
        trigger: next.trigger,
        path: window.location.pathname,
        ...overlayReach(),
      });
    },
    [cancelTimers, lane, roomFor],
  );

  const finish = useCallback(() => {
    const was = current.current;
    // Focus in the overlay goes back where it was: the link that opened it,
    // most often. Focus a visitor has moved on to stays there.
    const held = document.activeElement;
    const inside =
      !held || held === document.body || panel.current?.contains(held);
    leavingNow.current = false;
    current.current = null;
    setOpened(null);
    setClosing(false);
    // Its room goes as it does, not before: the page moves up once.
    if (was) releaseBannerRoom(was.overlay.id);
    if (inside && was?.opener?.isConnected) {
      const opener = was.opener;
      opener.focus({ preventScroll: true });
      // A teaser is out of sight while its overlay is open: focus goes back
      // once it's drawn again.
      if (document.activeElement !== opener)
        window.requestAnimationFrame(() =>
          window.requestAnimationFrame(() => {
            if (opener.isConnected) opener.focus({ preventScroll: true });
          }),
        );
    }
    // Then any that waited.
    calls.current.onFree();
  }, []);

  const close = useCallback(
    (how: How) => {
      const was = current.current;
      if (!was || leavingNow.current) return;
      leavingNow.current = true;
      if (!was.preview) {
        // After its form was sent, however it closes, it isn't a no: it
        // counts as sent, never towards "stop after N closes" or the wait
        // after a close.
        const done = sent.current || how === "form";
        analytics.track("overlay_closed", {
          overlay: was.overlay.id,
          how: done ? "form" : how,
        });
        if (!done) noteClosed(was.overlay.id);
        // Closed without acting: its teaser stays, for this visit.
        if (!done && !converted.current && was.overlay.settings.teaser.on) {
          noteTeaser(was.overlay.id);
          calls.current.onTeaser(was.overlay.id);
        }
      } else if (
        !sent.current &&
        !converted.current &&
        was.overlay.settings.teaser.on
      )
        calls.current.onTeaser(was.overlay.id);
      if (prefersReducedMotion()) finish();
      else {
        setClosing(true);
        later(finish, overlayExitSeconds(was.overlay.settings) * 1000);
      }
    },
    [finish, later],
  );

  // One whose countdown stops it (PRD 95) closes when the time comes, as
  // quietly as it came: that isn't the visitor saying no, so it isn't
  // counted as closed. A preview stays.
  const endsAt = useMemo(
    () =>
      opened && !opened.preview
        ? overlayCountdownEnd(opened.overlay.content)
        : null,
    [opened],
  );
  useEffect(
    () =>
      whenCountdownEnds(endsAt, () => {
        const was = current.current;
        if (!was || leavingNow.current) return;
        leavingNow.current = true;
        if (prefersReducedMotion()) finish();
        else {
          setClosing(true);
          later(finish, overlayExitSeconds(was.overlay.settings) * 1000);
        }
      }),
    [endsAt, finish, later],
  );

  const convert = useCallback((action: "form" | "link") => {
    const was = current.current;
    if (!was || converted.current) return;
    converted.current = true;
    // Acted on: its teaser goes.
    calls.current.onTeaser(null);
    if (was.preview) return;
    noteActed(was.overlay.id);
    analytics.track("overlay_converted", {
      overlay: was.overlay.id,
      action,
      trigger: was.trigger,
      ...overlayReach(),
    });
  }, []);

  /** An admin hid the preview: it goes at once. */
  const hide = useCallback(() => {
    cancelTimers();
    current.current = null;
    setOpened(null);
    setClosing(false);
  }, [cancelTimers]);

  const id = opened?.overlay.id;
  const isPreview = opened?.preview ?? false;
  const settings = opened?.overlay.settings;
  const afterSubmit = settings?.afterSubmit;
  const closeAfter = settings?.closeAfter ?? 0;
  const redirectTo = settings?.redirectTo ?? null;
  const form = useMemo<OverlayForm | null>(
    () =>
      id
        ? {
            id,
            preview: isPreview,
            goesTo: afterSubmit === "redirect" ? redirectTo : null,
            onSubmitted: () => {
              sent.current = true;
              convert("form");
              if (!isPreview) writeSeen(id, { done: true });
              if (afterSubmit === "close")
                later(() => close("form"), closeAfter * 1000);
              else if (afterSubmit === "redirect" && redirectTo) {
                close("form");
                // A preview stays put: it says where visitors go instead.
                if (isPreview) toast.info(`Visitors go to ${redirectTo} now`);
                else void router.navigate({ href: redirectTo });
              }
            },
          }
        : null,
    [
      id,
      isPreview,
      afterSubmit,
      closeAfter,
      redirectTo,
      convert,
      close,
      later,
      router,
    ],
  );

  return { opened, closing, panel, current, show, close, convert, hide, form };
}
type Slot = ReturnType<typeof useSlot>;

export default function OverlayRuntime({
  overlays,
  rules,
  path,
  previewId,
  nav,
  languages,
  language,
}: {
  overlays: SiteOverlay[];
  /** The site-wide rules: quiet time, the time zone. */
  rules?: OverlaySiteRules;
  /** The page's address in the site's language, for overlay rules. */
  path: string;
  /** An overlay's draft to open at once, for an admin's Preview on page. */
  previewId?: string | null;
  nav: NavMode;
  languages?: PageAlternate[];
  language?: string;
}) {
  const consent = useConsent();
  const queryClient = useQueryClient();
  // Overlays fetched by name for a link to one the page doesn't carry.
  const [fetched, setFetched] = useState<SiteOverlay[]>([]);
  // The overlay closed on this page without being acted on (its teaser
  // shows here even where its rule doesn't), and a count that redraws the
  // teaser when what this browser has seen changes.
  const [closedHere, setClosedHere] = useState<string | null>(null);
  const [teaserTick, setTeaserTick] = useState(0);
  const teaserButton = useRef<HTMLButtonElement | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new page starts afresh
  useEffect(() => setClosedHere(null), [path]);
  // The banner whose room the page kept, until it opens or won't.
  const roomFor = useRef<string | null>(null);
  // The cookie banner asks, or may (regional, before the server says).
  const waitForConsent = consent.showing || consent.deciding;
  const asking = useRef(waitForConsent);
  asking.current = waitForConsent;
  const allowed = useRef(consent.allowed);
  allowed.current = consent.allowed;
  const site = rules ?? quietRules;
  // The page view counts before any trigger reads the visit.
  useState(() => noteVisit(window.location.pathname));

  // Automatic triggers that fired, waiting for their place.
  const pending = useRef(
    new Map<string, { overlay: SiteOverlay; trigger: Trigger }>(),
  );
  const flushRef = useRef<() => Promise<void>>(async () => {});
  const slotCalls = {
    roomFor,
    onFree: () => {
      if (pending.current.size)
        window.setTimeout(() => void flushRef.current(), 400);
    },
    onTeaser: (id: string | null) => {
      if (id) setClosedHere(id);
      setTeaserTick((tick) => tick + 1);
    },
  };
  const main = useSlot({ lane: "main", ...slotCalls });
  const edge = useSlot({ lane: "edge", ...slotCalls });
  const slots = useRef<Record<Lane, Slot>>({ main, edge });
  slots.current = { main, edge };
  const slotFor = useCallback(
    (overlay: SiteOverlay) => slots.current[laneOf(overlay)],
    [],
  );
  /** Whether one of that name is open now, in either place. */
  const isOpen = useCallback(
    (name: string) =>
      Object.values(slots.current).some(
        (slot) => slot.current.current?.overlay.name === name,
      ),
    [],
  );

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
    const map = new Map(fetched.map((overlay) => [overlay.name, overlay]));
    for (const overlay of overlays) map.set(overlay.name, overlay);
    if (preview.data) map.set(preview.data.name, preview.data);
    return map;
  }, [overlays, fetched, preview.data]);
  const named = useRef(byName);
  named.current = byName;

  /** Opens one by name, fetched when the page doesn't carry it. */
  const openByName = useCallback(
    async (name: string, trigger: Trigger, opener: HTMLElement | null) => {
      let overlay = named.current.get(name);
      if (!overlay) {
        overlay = await queryClient
          .fetchQuery(publishedOptions(name, language))
          .catch(() => undefined);
        if (!overlay) return;
        const found = overlay;
        setFetched((list) =>
          list.some((item) => item.id === found.id) ? list : [...list, found],
        );
      }
      const slot = slotFor(overlay);
      if (slot.current.current?.overlay.id === overlay.id) return;
      slot.show({
        overlay,
        trigger,
        opener,
        preview: overlay.id === preview.data?.id,
      });
    },
    [queryClient, slotFor, preview.data?.id, language],
  );

  /* Deciding: the verdict, with the server's facts when a rule needs them. */

  const visitor = useRef<SiteVisitor | null | undefined>(undefined);
  // Whether the page's product is sold out (PRD 95, part C), once loaded.
  const soldOut = useRef<{ path: string; value: boolean | null }>(undefined);
  const verdictFor = useCallback(
    (overlay: SiteOverlay): OverlayVerdict =>
      overlayVerdict(
        overlay.settings,
        browserFacts({
          overlay,
          path,
          language: language ?? null,
          visitor: visitor.current,
          consent: allowed.current,
          soldOut:
            soldOut.current?.path === path ? soldOut.current.value : undefined,
        }),
        { overlayId: overlay.id, site },
      ),
    [path, language, site],
  );
  const decide = useCallback(
    async (overlay: SiteOverlay) => {
      const verdict = verdictFor(overlay);
      if (verdict.verdict !== "maybe") return verdict;
      const asks = [];
      if (verdict.needs.length && visitor.current === undefined)
        asks.push(
          queryClient
            .fetchQuery(visitorOptions)
            .catch(() => null)
            .then((facts) => {
              visitor.current = facts;
            }),
        );
      if (
        overlayReadsProduct(overlay.settings) &&
        soldOut.current?.path !== path
      )
        asks.push(
          pageSoldOut(queryClient, path).then((value) => {
            soldOut.current = { path, value };
          }),
        );
      if (!asks.length) return verdict;
      await Promise.all(asks);
      return verdictFor(overlay);
    },
    [verdictFor, queryClient, path],
  );

  // Automatic triggers that fired: in each place, the highest priority
  // opens once nothing else is there and the cookie banner has its answer
  // (a top banner opening over its kept room needn't wait for that);
  // the others wait for it to close, then ask again (quiet time may say no).
  const flushing = useRef(false);
  // A trigger fired while a flush was deciding.
  const offered = useRef(false);
  // When quiet time's minutes are up, for those it held back.
  const retry = useRef<number | undefined>(undefined);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      window.clearTimeout(retry.current);
    };
  }, []);
  const flush = useCallback(async () => {
    if (flushing.current) return;
    flushing.current = true;
    offered.current = false;
    try {
      const waiting = [...pending.current.values()].sort(
        (a, b) => (a.overlay.priority ?? 999) - (b.overlay.priority ?? 999),
      );
      for (const { overlay, trigger } of waiting) {
        // While the cookie banner asks, the rest wait for its answer. The
        // top banner whose room the page already holds doesn't: it sits at
        // the other edge, its rule asks only about the page, and waiting
        // would leave its room an empty band over the header.
        if (asking.current && overlay.id !== roomFor.current) continue;
        const slot = slotFor(overlay);
        // Its place is taken: it waits for it to close.
        if (slot.current.current) continue;
        // Its countdown has run out and stops it (PRD 95).
        if (overlayCountdownEnded(overlay.content, Date.now())) {
          pending.current.delete(overlay.id);
          continue;
        }
        const verdict = await decide(overlay);
        if (!live.current) return;
        if (slot.current.current) continue;
        if (verdict.show) {
          pending.current.delete(overlay.id);
          slot.show({
            overlay,
            trigger,
            // Where focus is now, for it to go back to if it moves in.
            opener: focused(),
            preview: false,
          });
          continue;
        }
        // The banner whose room was kept won't open now: the room goes.
        if (overlay.id === roomFor.current) {
          roomFor.current = null;
          releaseBannerRoom(overlay.id);
        }
        // Held back only by quiet time's minutes: it asks again once
        // they're up.
        const until = verdict.quietUntil;
        if (until !== null) {
          window.clearTimeout(retry.current);
          retry.current = window.setTimeout(
            () => void flushRef.current(),
            Math.max(0, until - Date.now()) + 50,
          );
        } else pending.current.delete(overlay.id);
      }
    } finally {
      flushing.current = false;
      // One that fired while this one decided is weighed now.
      if (offered.current && live.current)
        window.setTimeout(() => void flushRef.current(), 0);
    }
  }, [decide, slotFor]);
  flushRef.current = flush;

  /** An automatic trigger fired: it opens if its verdict says so. */
  const offer = useCallback((overlay: SiteOverlay, trigger: Trigger) => {
    if (pending.current.has(overlay.id)) return;
    pending.current.set(overlay.id, { overlay, trigger });
    offered.current = true;
    // Triggers that fire together (as the page opens) are weighed together.
    window.setTimeout(() => void flushRef.current(), 0);
  }, []);

  // Once the cookie banner has its answer.
  useEffect(() => {
    if (!waitForConsent) void flush();
  }, [waitForConsent, flush]);

  // Links: one to an overlay opens it (fetched when the page doesn't carry
  // it); inside one, a close link closes it and any other link counts as
  // acting on it. A click on a layer with an overlay's anchor id opens it,
  // unless it landed on a control of its own inside (a link, a button, a
  // field). A layer that isn't a control becomes a button a keyboard
  // reaches, opened by Enter or Space, for focus to come back to.
  useEffect(() => {
    // A click on its layer is a link: a paused one opens only if its links do.
    const anchored = overlays.filter(
      (overlay) =>
        overlay.settings.triggers.click !== null &&
        !(overlay.settings.paused && overlay.settings.pausedLinks === "off"),
    );
    const openFrom = (overlay: SiteOverlay, layer: HTMLElement) => {
      const slot = slotFor(overlay);
      if (slot.current.current?.overlay.id === overlay.id) return;
      slot.show({ overlay, trigger: "anchor", opener: layer, preview: false });
    };
    const made = new Set<HTMLElement>();
    const makeButtons = () => {
      for (const overlay of anchored) {
        const layer = document.getElementById(
          overlay.settings.triggers.click ?? "",
        );
        if (!layer || made.has(layer) || layer.matches(controls)) continue;
        made.add(layer);
        layer.dataset.overlayAnchor = "";
        layer.setAttribute("role", "button");
        layer.tabIndex = 0;
        if (overlayBehaviour(overlay.settings, false).dialog)
          layer.setAttribute("aria-haspopup", "dialog");
      }
    };
    makeButtons();
    // A layer drawn later (a test's variant, say) becomes one too.
    let frame = 0;
    const observer = new MutationObserver(() => {
      frame ||= window.requestAnimationFrame(() => {
        frame = 0;
        makeButtons();
      });
    });
    if (anchored.length)
      observer.observe(document.body, { childList: true, subtree: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      const layer = event.target;
      if (!(layer instanceof HTMLElement) || !made.has(layer)) return;
      const overlay = anchored.find(
        (each) => each.settings.triggers.click === layer.id,
      );
      if (!overlay) return;
      event.preventDefault();
      openFrom(overlay, layer);
    };
    const onClick = (event: MouseEvent) => {
      if (event.button !== 0) return;
      const target = event.target as Element | null;
      const link = target?.closest?.("a[href]");
      // The open overlay the click landed in, if any.
      const holder = Object.values(slots.current).find(
        (slot) => slot.panel.current?.contains(target as Node) ?? false,
      );
      if (link instanceof HTMLAnchorElement) {
        const href = link.getAttribute("href") ?? "";
        if (holder && href === overlayCloseHref) {
          event.preventDefault();
          holder.close("link");
          return;
        }
        const name = overlayNameFromHref(href);
        if (holder && !name) {
          holder.convert("link");
          return;
        }
        if (name) {
          event.preventDefault();
          if (isOpen(name)) return;
          // Opened from inside another, focus goes back past both.
          void openByName(
            name,
            "click",
            holder ? (holder.current.current?.opener ?? null) : link,
          );
          return;
        }
      }
      if (holder) return;
      for (const overlay of anchored) {
        const id = overlay.settings.triggers.click ?? "";
        const layer = target?.closest?.(`#${CSS.escape(id)}`);
        if (!(layer instanceof HTMLElement)) continue;
        // A link, button or field inside it does what it does.
        const control = target?.closest?.(controls);
        if (control && control !== layer && layer.contains(control)) return;
        event.preventDefault();
        openFrom(overlay, layer);
        return;
      }
    };
    document.addEventListener("click", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("click", onClick);
      document.removeEventListener("keydown", onKey);
      observer.disconnect();
      window.cancelAnimationFrame(frame);
      for (const layer of made) {
        delete layer.dataset.overlayAnchor;
        layer.removeAttribute("role");
        layer.removeAttribute("tabindex");
        layer.removeAttribute("aria-haspopup");
      }
    };
  }, [overlays, slotFor, isOpen, openByName]);

  // A link clicked or the developer call made while this loaded opens now,
  // as do `?overlay=name` and `#overlay-name` in the address. Focus goes
  // back to the first link to it a visitor can reach when one opened by its
  // address closes, and to where it was when code opened one.
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, on arrival
  useEffect(() => {
    const disconnect = connectOverlayRuntime(({ name, trigger, link }) => {
      if (isOpen(name)) return;
      void openByName(name, trigger, link ?? focused());
    });
    const fromHash = overlayNameFromHref(window.location.hash);
    const fromQuery = new URLSearchParams(window.location.search).get(
      overlayAddressParam,
    );
    if (fromHash)
      window.history.replaceState(
        window.history.state,
        "",
        window.location.pathname + window.location.search,
      );
    const name = fromHash ?? fromQuery;
    if (name && !isOpen(name)) void openByName(name, "address", linkTo(name));
    return disconnect;
  }, []);

  // So does its address typed in, or gone back to.
  useEffect(() => {
    const onHash = () => {
      const name = overlayNameFromHref(window.location.hash);
      if (!name) return;
      window.history.replaceState(
        window.history.state,
        "",
        window.location.pathname + window.location.search,
      );
      if (!isOpen(name)) void openByName(name, "address", linkTo(name));
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, [openByName, isOpen]);

  // Automatic triggers, for the overlays whose rule allows this page; none
  // while an admin previews one. A top banner set to open only as the page
  // opens keeps the room the server's HTML kept for it while it's weighed:
  // it opens over it, or the room goes when another banner opens first or
  // it won't show.
  useEffect(() => {
    const room = overlayRoomOn(overlays);
    roomFor.current = null;
    if (previewId) {
      if (room) releaseBannerRoom(room.id);
      return;
    }
    const disarms: (() => void)[] = [];
    // Paused: nothing opens it by itself (its link still may).
    const armed = overlays.filter(
      (overlay) =>
        overlay.targeted &&
        !overlay.settings.paused &&
        overlayHasAutoTrigger(overlay.settings),
    );
    for (const overlay of overlays) {
      const auto = armed.includes(overlay);
      const skip =
        !auto ||
        !due(overlay) ||
        // "Not on phones": there, only its link opens it.
        (overlay.settings.phone === "hidden" && isPhoneScreen());
      if (overlay.id === room?.id) {
        // A phone that shows it another way keeps no room.
        const keeps =
          !skip &&
          (overlay.settings.phone === "same" || !isPhoneScreen()) &&
          !slots.current.edge.current.current &&
          verdictFor(overlay).show;
        if (keeps) roomFor.current = overlay.id;
        else releaseBannerRoom(overlay.id);
      }
      if (skip) continue;
      disarms.push(arm(overlay.settings, (trigger) => offer(overlay, trigger)));
    }
    // The server's facts, asked once and early when a rule here needs them.
    if (
      armed.some((overlay) => overlayServerNeeds(overlay.settings).length) &&
      visitor.current === undefined
    )
      void queryClient
        .fetchQuery(visitorOptions)
        .then((facts) => {
          visitor.current = facts;
        })
        .catch(() => {
          visitor.current = null;
        });
    // Likewise the page's product, for "Product sold out".
    if (
      armed.some((overlay) => overlayReadsProduct(overlay.settings)) &&
      soldOut.current?.path !== path
    )
      void pageSoldOut(queryClient, path).then((value) => {
        soldOut.current = { path, value };
      });
    return () => {
      for (const disarm of disarms) disarm();
    };
  }, [overlays, previewId, offer, verdictFor, queryClient, path]);

  // Preview on page: the draft opens at once.
  useEffect(() => {
    if (preview.data)
      slotFor(preview.data).show({
        overlay: preview.data,
        trigger: "preview",
        opener: null,
        preview: true,
      });
  }, [preview.data, slotFor]);
  useEffect(() => {
    if (preview.error)
      toast.error(`Couldn't preview the overlay: ${preview.error.message}`);
  }, [preview.error]);

  // The teaser: the highest priority one closed in this visit without being
  // acted on (or, previewing, the draft just closed), not paused, and not
  // on a phone it's hidden on.
  const phone = usePhone();
  // biome-ignore lint/correctness/useExhaustiveDependencies: teaserTick redraws it when storage changes
  const teaser = useMemo(() => {
    if (previewId && !preview.data) return null;
    const pool = preview.data ? [preview.data] : [...byName.values()];
    const shown = pool.filter((overlay) => {
      const { settings } = overlay;
      if (!settings.teaser.on || settings.paused) return false;
      if (phone && settings.phone === "hidden") return false;
      if (!preview.data && overlayCountdownEnded(overlay.content, Date.now()))
        return false;
      if (preview.data) return closedHere === overlay.id;
      if (!overlay.targeted && closedHere !== overlay.id) return false;
      return teaserDue(overlay.id);
    });
    for (const overlay of shown.sort(
      (a, b) => (a.priority ?? 999) - (b.priority ?? 999),
    )) {
      const content = overlayTeaserContent(overlay.content);
      if (content) return { overlay, content };
    }
    return null;
  }, [byName, preview.data, previewId, closedHere, phone, teaserTick]);

  const siteProps = { nav, languages, language };
  return (
    <>
      {[main, edge].map(
        (slot) =>
          slot.opened &&
          slot.form && (
            <OverlayView
              key={`${slot.opened.overlay.id}-${slot.opened.trigger}-${slot.opened.at ?? 0}`}
              opened={slot.opened}
              closing={slot.closing}
              panel={slot.panel}
              form={slot.form}
              onClose={slot.close}
              site={siteProps}
            />
          ),
      )}
      {teaser && (
        <TeaserView
          key={teaser.overlay.id}
          overlay={teaser.overlay}
          content={teaser.content}
          // Never while an overlay is open in the page's one place, or its
          // own is open.
          hidden={
            Boolean(main.opened) ||
            Boolean(slotFor(teaser.overlay).opened) ||
            consent.showing
          }
          openRef={teaserButton}
          site={siteProps}
          onOpen={() => {
            const { overlay } = teaser;
            const isDraft = overlay.id === preview.data?.id;
            slotFor(overlay).show({
              overlay,
              trigger: "teaser",
              opener: teaserButton.current,
              preview: isDraft,
              ...(isDraft ? { at: Date.now() } : {}),
            });
          }}
          onHide={() => {
            if (teaser.overlay.id !== preview.data?.id)
              hideTeaser(teaser.overlay.id);
            setClosedHere(null);
            setTeaserTick((tick) => tick + 1);
          }}
        />
      )}
      {preview.data && (
        <Suspense fallback={null}>
          <PreviewBar
            overlay={preview.data}
            path={path}
            language={language ?? null}
            onHide={() => slotFor(preview.data).hide()}
            onShow={(trigger) =>
              slotFor(preview.data).show({
                overlay: preview.data,
                trigger,
                opener: null,
                preview: true,
                at: Date.now(),
              })
            }
          />
        </Suspense>
      )}
    </>
  );
}
