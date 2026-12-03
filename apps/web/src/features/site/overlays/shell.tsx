/*
 * An overlay's box (PRD 79, part C; PRD 88), drawn the same on the live
 * site and on the editor's stage: its backdrop, its place on the screen
 * for its kind and position (or its phone layout), its entrance, its close
 * button and its frame. The frame is the overlay's root layer: its fill and
 * text colour, and the styles the Style panel gives it (border, radius,
 * shadow, padding, max height), over defaults that suit each kind.
 */
import {
  type OverlaySettings,
  overlayBehaviour,
  overlayCloseCanSitOutside,
  type Styles,
  transitionEasingCss,
} from "@repo/contracts";
import { X } from "lucide-react";
import type { CSSProperties, ReactNode, Ref } from "react";
import { useCompiledClass } from "../primitives/style";

/** The root layer's props an overlay's frame draws with. */
export type OverlayFrameProps = {
  background?: string;
  color?: string;
  style?: Styles;
};

/** How long the exit takes: quicker than the entrance, as exits are. */
export const overlayExitSeconds = (settings: OverlaySettings) =>
  Math.max(0.12, Math.round(settings.entrance.duration * 60) / 100);

/**
 * Plays the entrances inside an element again, from their first frame:
 * the editor's Play, and the gallery's cards on hover and focus.
 */
export function replayOverlayEntrance(root: HTMLElement | null) {
  if (!root) return;
  const animated = root.querySelectorAll<HTMLElement>(
    ".site-overlay-box, .site-overlay-backdrop",
  );
  for (const element of animated) element.style.animation = "none";
  // Read a layout value, so the browser drops the old run before the new.
  void root.offsetWidth;
  for (const element of animated) element.style.animation = "";
}

/** The CSS variables the box animates and sizes itself with. */
function shellVariables(settings: OverlaySettings) {
  const { backdrop, entrance, closeLook } = settings;
  const [curve, fallback] = transitionEasingCss(entrance.easing);
  return {
    "--overlay-width": `${settings.width}px`,
    "--overlay-duration": `${entrance.duration}s`,
    "--overlay-exit": `${overlayExitSeconds(settings)}s`,
    // Both curves: overlays.css picks linear() where the browser reads it
    // (the springs), so nothing here differs between server and browser.
    "--overlay-easing-linear": curve,
    "--overlay-easing-plain": fallback ?? curve,
    "--overlay-backdrop": `color-mix(in srgb, ${backdrop.color} ${backdrop.opacity}%, transparent)`,
    "--overlay-blur": `${backdrop.blur}px`,
    ...(closeLook.color ? { "--overlay-close-color": closeLook.color } : {}),
  } as CSSProperties;
}

export function OverlayShell({
  settings,
  title,
  phone,
  closing = false,
  frame,
  stage = false,
  teaser = false,
  boxRef,
  frameRef,
  onClose,
  onBackdrop,
  children,
}: {
  settings: OverlaySettings;
  /** Its name, which labels the dialog or region. */
  title: string;
  /** Laid out for a phone (the site's phone breakpoint). */
  phone: boolean;
  closing?: boolean;
  frame: OverlayFrameProps;
  /**
   * On the editor's stage: inside the canvas, not over the window, and not
   * a dialog (the editor's keys work in it).
   */
  stage?: boolean;
  /**
   * The editor's Teaser screen (PRD 88, part C): the tab at its corner as
   * the site draws it, with no backdrop, close button or frame.
   */
  teaser?: boolean;
  boxRef?: Ref<HTMLDivElement>;
  frameRef?: Ref<HTMLDivElement>;
  onClose?: () => void;
  /** A click on the backdrop (it closes only where `outside` allows). */
  onBackdrop?: () => void;
  children: ReactNode;
}) {
  const behaviour = overlayBehaviour(settings, phone);
  const frameClass = useCompiledClass(frame.style, stage ? "canvas" : "live");
  const { closeLook } = settings;
  // Outside the box where there's room for it; a phone has none.
  const closeOutside =
    !teaser &&
    settings.closeButton &&
    closeLook.placement === "outside" &&
    overlayCloseCanSitOutside(settings.kind) &&
    behaviour.layout === "card" &&
    !phone;
  const a11y = stage
    ? {}
    : behaviour.dialog
      ? { role: "dialog", "aria-modal": true, "aria-label": title }
      : { role: "region", "aria-label": title };
  return (
    <div
      className="site site-overlay-root"
      data-kind={settings.kind}
      data-layout={behaviour.layout}
      data-position={settings.position}
      data-entrance={settings.entrance.type}
      data-scroll={
        settings.kind === "banner" && settings.position === "top"
          ? settings.banner.scroll
          : undefined
      }
      data-state={closing ? "closing" : "open"}
      data-close={closeOutside ? "outside" : undefined}
      data-stage={stage || undefined}
      data-teaser={teaser || undefined}
      style={shellVariables(settings)}
    >
      {behaviour.backdrop && !teaser && (
        <div
          className="site-overlay-backdrop"
          aria-hidden="true"
          data-canvas={stage || undefined}
          onClick={onBackdrop}
        />
      )}
      <div className="site-overlay-place">
        <div
          ref={boxRef}
          {...a11y}
          tabIndex={stage ? undefined : -1}
          className="site-overlay-box"
          style={{ color: frame.color ?? "#111111" }}
          data-spot={stage ? undefined : "overlays"}
        >
          {settings.closeButton && !teaser && (
            <button
              type="button"
              className="site-overlay-close"
              data-look={closeLook.style}
              data-placement={closeOutside ? "outside" : "inside"}
              aria-label={closeLook.style === "icon" ? "Close" : undefined}
              // On the stage it shows where it sits; it closes nothing.
              tabIndex={stage ? -1 : undefined}
              onClick={stage ? undefined : onClose}
            >
              <X aria-hidden="true" />
              {closeLook.style === "label" && <span>Close</span>}
            </button>
          )}
          <div
            ref={frameRef}
            className={
              frameClass
                ? `site-overlay-frame ${frameClass}`
                : "site-overlay-frame"
            }
            style={{ background: frame.background ?? "#ffffff" }}
          >
            <div className="site-overlay-scroll">{children}</div>
          </div>
        </div>
      </div>
    </div>
  );
}
