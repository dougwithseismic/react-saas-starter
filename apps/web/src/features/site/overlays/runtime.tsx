/*
 * Overlays on the live site (PRD 79, part C; PRD 88): modals, slide-ins,
 * banners, full-screen takeovers and corner cards built in the page
 * editor. Loaded only on pages whose data carries one, in the browser only,
 * so the server's HTML never holds an overlay over the page. One shows at a
 * time. Modals, slide-ins and full-screen ones are dialogs that hold focus
 * and the page still; banners and corners are regions that leave the page
 * usable and take focus only when a link opens them. On phones each takes
 * its phone layout, and one set to "Not on phones" opens there only from a
 * link.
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
  breakpointMax,
  isExitIntent,
  type NavMode,
  type OverlaySettings,
  overlayBehaviour,
  overlayCloseHref,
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
import { bannerRoomHeld, overlayRoomOn, releaseBannerRoom } from "./room";
import { due, writeSeen } from "./seen";
import {
  type OverlayFrameProps,
  OverlayShell,
  overlayExitSeconds,
} from "./shell";
import "../kit/site.css";
import "./overlays.css";

// An admin's Preview on page bar, loaded only for a preview.
const PreviewBar = lazy(() => import("./preview-bar"));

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
  /** Each showing draws afresh, so the entrance plays again. */
  at?: number;
};

/* Phones ------------------------------------------------------------------ */

const phoneQuery = `(max-width: ${breakpointMax.phone - 0.02}px)`;
function subscribePhone(change: () => void) {
  const query = window.matchMedia(phoneQuery);
  query.addEventListener("change", change);
  return () => query.removeEventListener("change", change);
}
/** Whether the screen is phone-sized: the site's phone breakpoint. */
const isPhone = () => window.matchMedia(phoneQuery).matches;
function usePhone() {
  return useSyncExternalStore(subscribePhone, isPhone, () => false);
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

/**
 * A top banner that pushes the page down (or a bottom one that keeps the
 * page's end clear) takes its height in room, and the site header moves
 * below it. One that scrolls away gives the header its place back as the
 * page scrolls. A top one whose room the server's HTML kept (room.tsx)
 * takes no more.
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
    const place = () => {
      const height = element.getBoundingClientRect().height;
      if (!kept) html.style.setProperty("--site-banner-space", `${height}px`);
      if (position === "top")
        html.style.setProperty(
          "--site-banner-offset",
          `${away ? Math.max(0, height - window.scrollY) : height}px`,
        );
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(element);
    if (away) window.addEventListener("scroll", place, { passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", place);
      delete html.dataset.siteBanner;
      html.style.removeProperty("--site-banner-space");
      html.style.removeProperty("--site-banner-offset");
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
  // page; opened from a link, it takes it.
  const takesFocus = dialog || trigger === "click" || trigger === "preview";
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
  const router = useRouter();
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
      if (was && was.overlay.id !== next.overlay.id)
        releaseBannerRoom(was.overlay.id);
      current.current = next;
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
      // Where focus is now, for it to go back to if it moves into the overlay.
      const held = document.activeElement;
      const next = {
        overlay,
        trigger,
        opener:
          held instanceof HTMLElement && held !== document.body ? held : null,
        preview: false,
      };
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
    // Focus in the overlay goes back where it was: the link that opened it,
    // most often. Focus a visitor has moved on to stays there.
    const held = document.activeElement;
    const inside =
      !held || held === document.body || panel.current?.contains(held);
    leavingNow.current = false;
    setOpened(null);
    setClosing(false);
    // Its room goes as it does, not before: the page moves up once.
    if (was) releaseBannerRoom(was.overlay.id);
    if (inside && was?.opener?.isConnected)
      was.opener.focus({ preventScroll: true });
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
        later(finish, overlayExitSeconds(was.overlay.settings) * 1000);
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
  // while an admin previews one. A top banner that makes room opens with
  // the page, over the room the server's HTML kept for it, whatever else
  // is up: there's nothing for it to wait for.
  useEffect(() => {
    const room = overlayRoomOn(overlays);
    if (previewId) {
      if (room) releaseBannerRoom(room.id);
      return;
    }
    let live = true;
    const disarms: (() => void)[] = [];
    for (const overlay of overlays) {
      const skip =
        !overlay.targeted ||
        !due(overlay) ||
        // "Not on phones": there, only its link opens it.
        (overlay.settings.phone === "hidden" && isPhone());
      // A phone that shows it another way keeps no room, and waits as usual.
      const roomed =
        overlay.id === room?.id &&
        (overlay.settings.phone === "same" || !isPhone());
      const open = current.current?.overlay.id;
      if (
        overlay.id === room?.id &&
        (skip || !roomed || (open && open !== overlay.id))
      )
        releaseBannerRoom(overlay.id);
      if (skip) continue;
      if (roomed) {
        if (!open)
          show({ overlay, trigger: "delay", opener: null, preview: false });
        continue;
      }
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
  }, [overlays, previewId, offer, show, queryClient]);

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

  return (
    <>
      {opened && form && (
        <OverlayView
          key={`${opened.overlay.id}-${opened.trigger}-${opened.at ?? 0}`}
          opened={opened}
          closing={closing}
          panel={panel}
          form={form}
          onClose={close}
          site={{ nav, languages, language }}
        />
      )}
      {preview.data && (
        <Suspense fallback={null}>
          <PreviewBar
            overlay={preview.data}
            onHide={() => {
              cancelTimers();
              setOpened(null);
              setClosing(false);
            }}
            onShow={(trigger) =>
              show({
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
