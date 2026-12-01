/*
 * An overlay's teaser (PRD 88, part C): a small tab in a corner that stays
 * after the overlay is closed without being acted on, and opens it again.
 * Drawn the same on the live site and on the editor's Teaser screen. Its
 * root covers the screen (or the stage) and is a `page` container, as an
 * overlay's is, so the tab's tablet and phone styles follow the screen;
 * only the tab takes clicks.
 *
 * On the site the tab's layers are a picture (inert, hidden from screen
 * readers) under one labelled button that opens the overlay, with a small
 * Hide button beside it. Neither takes focus by itself. Reduced motion: it
 * appears without moving.
 */
import type { OverlayTeaserPosition } from "@repo/contracts";
import { X } from "lucide-react";
import type { ReactNode, Ref } from "react";

export function TeaserShell({
  position,
  stage = false,
  hidden = false,
  label,
  title,
  dialog = true,
  openRef,
  onOpen,
  onHide,
  children,
}: {
  position: OverlayTeaserPosition;
  /** On the editor's stage: drawn in place, with nothing to click. */
  stage?: boolean;
  /** Kept in the page, out of sight, while its overlay is open. */
  hidden?: boolean;
  /** The button's name: the words on the tab, else "Open <title>". */
  label?: string;
  title?: string;
  /** Whether what it opens is a dialog. */
  dialog?: boolean;
  openRef?: Ref<HTMLButtonElement>;
  onOpen?: () => void;
  onHide?: () => void;
  children: ReactNode;
}) {
  return (
    <div
      className="site-overlay-teaser-root"
      data-position={position}
      data-stage={stage || undefined}
      hidden={hidden || undefined}
    >
      <div className="site-overlay-teaser">
        {stage ? (
          children
        ) : (
          <>
            <div className="site-overlay-teaser-art" aria-hidden="true" inert>
              {children}
            </div>
            <button
              ref={openRef}
              type="button"
              className="site-overlay-teaser-open"
              aria-label={label || `Open ${title ?? "the overlay"}`}
              aria-haspopup={dialog ? "dialog" : undefined}
              onClick={onOpen}
            />
            <button
              type="button"
              className="site-overlay-teaser-hide"
              aria-label={`Hide ${title ? `"${title}"` : "this"} for now`}
              onClick={onHide}
            >
              <X aria-hidden="true" />
            </button>
          </>
        )}
      </div>
    </div>
  );
}
