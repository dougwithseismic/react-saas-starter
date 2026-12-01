/*
 * An in-place overlay on the page (PRD 95): a content upgrade after an
 * article, say. The page draws it where its node sits (page.tsx puts one
 * after the article or at the end), in the overlay's own box like a
 * paywall in place (PRD 94), so it's in the server's HTML and nothing
 * jumps. It counts as shown once it scrolls into view, and as acted on
 * when its form is sent or a link in it is followed, like any overlay.
 */
import {
  Editor,
  Frame,
  type Resolver,
  type UserComponent,
  useEditor,
} from "@craftjs/core";
import {
  overlayCloseHref,
  overlayCountdownEnd,
  overlayNameFromHref,
  type SiteOverlay,
  withoutSitePartBlocks,
} from "@repo/contracts";
import { useRouter } from "@tanstack/react-router";
import {
  createContext,
  type MouseEvent,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { analytics } from "../../../lib/analytics";
import { SiteContext, useSite } from "../kit/editable";
import { upgradeContent } from "../primitives";
import { type OverlayForm, OverlayFormContext } from "./context";
import { overlayReach } from "./facts";
import { writeSeen } from "./seen";
import { type OverlayFrameProps, OverlayShell } from "./shell";
import "./overlays.css";
import "./in-place.css";

/** The page's in-place overlays, from its answer. */
export const InPlaceContext = createContext<readonly SiteOverlay[] | null>(
  null,
);

/**
 * Whether a countdown in it set to stop it (PRD 95) has run out since the
 * page loaded: the server leaves out one that had already.
 */
function useCountdownEnded(content: SiteOverlay["content"]) {
  const end = useMemo(() => overlayCountdownEnd(content), [content]);
  const [ended, setEnded] = useState(false);
  useEffect(() => {
    if (end === null) return;
    const wait = end - Date.now();
    // Further off than a timer can wait (24 days): nobody stays that long.
    if (wait > 2_147_483_647) return;
    const timer = window.setTimeout(() => setEnded(true), Math.max(0, wait));
    return () => window.clearTimeout(timer);
  }, [end]);
  return ended;
}

function InPlaceView({
  overlay,
  resolver,
}: {
  overlay: SiteOverlay;
  resolver: Resolver;
}) {
  const site = useSite();
  const router = useRouter();
  const preview = !!site.preview;
  const wrapper = useRef<HTMLDivElement>(null);
  const acted = useRef(false);
  const ended = useCountdownEnded(overlay.content);
  const { id, settings } = overlay;
  // Shown once it's in view, once per page view.
  useEffect(() => {
    if (preview) return;
    const target = wrapper.current;
    const shown = () => {
      writeSeen(id, { at: Date.now() });
      analytics.track("overlay_shown", {
        overlay: id,
        trigger: "place",
        path: window.location.pathname,
        ...overlayReach(),
      });
    };
    if (!target || typeof IntersectionObserver === "undefined") {
      shown();
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      shown();
    });
    observer.observe(target);
    return () => observer.disconnect();
  }, [id, preview]);
  const form = useMemo<OverlayForm>(() => {
    const goesTo =
      settings.afterSubmit === "redirect" ? settings.redirectTo : null;
    return {
      id,
      preview,
      goesTo,
      onSubmitted: () => {
        if (!preview && !acted.current) {
          acted.current = true;
          writeSeen(id, { done: true });
          analytics.track("overlay_converted", {
            overlay: id,
            action: "form",
            trigger: "place",
            ...overlayReach(),
          });
        }
        if (goesTo && !preview) void router.navigate({ href: goesTo });
      },
    };
  }, [id, preview, settings.afterSubmit, settings.redirectTo, router]);
  // A link in it, but not one to an overlay or a close, is acting on it.
  const onClick = (event: MouseEvent<HTMLDivElement>) => {
    if (preview || acted.current) return;
    const link = (event.target as HTMLElement).closest?.("a[href]");
    const href = link?.getAttribute("href") ?? "";
    if (!link || href === overlayCloseHref || overlayNameFromHref(href)) return;
    acted.current = true;
    analytics.track("overlay_converted", {
      overlay: id,
      action: "link",
      trigger: "place",
      ...overlayReach(),
    });
  };
  const data = useMemo(
    () =>
      JSON.stringify(upgradeContent(withoutSitePartBlocks(overlay.content))),
    [overlay.content],
  );
  const root = overlay.content.ROOT?.props as OverlayFrameProps | undefined;
  // Its offer is over: the whole box goes, not just the countdown.
  if (ended && !preview) return null;
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: it only listens for clicks on the links inside, which are the controls
    // biome-ignore lint/a11y/useKeyWithClickEvents: links fire click from the keyboard too
    <div ref={wrapper} className="site-in-place" onClick={onClick}>
      <OverlayShell
        settings={settings}
        title={overlay.title}
        phone={false}
        frame={{
          background: root?.background,
          color: root?.color,
          style: root?.style,
        }}
      >
        <OverlayFormContext.Provider value={form}>
          <SiteContext.Provider value={{ ...site, part: true, overlay: true }}>
            <Editor key={data} resolver={resolver} enabled={false}>
              <Frame data={data} />
            </Editor>
          </SiteContext.Provider>
        </OverlayFormContext.Provider>
      </OverlayShell>
    </div>
  );
}

/**
 * Where an in-place overlay stands on the page. The server says which ones
 * the page shows; one it doesn't (a draft, paused) draws nothing.
 */
export const InPlaceOverlay: UserComponent<{ overlay?: string }> = ({
  overlay: id,
}) => {
  const placed = useContext(InPlaceContext);
  const { query } = useEditor();
  const overlay = placed?.find((item) => item.id === id);
  if (!overlay) return null;
  return (
    <InPlaceView overlay={overlay} resolver={query.getOptions().resolver} />
  );
};

InPlaceOverlay.craft = {
  displayName: "In place",
  rules: { canDrag: () => false, canMoveIn: () => false },
};
