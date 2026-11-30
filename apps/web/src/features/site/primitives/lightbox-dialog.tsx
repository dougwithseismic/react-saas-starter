/*
 * The full-screen view itself (PRD 79), loaded the first time a visitor
 * opens an image (lightbox.tsx), so pages pay for it only when it's used.
 */
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { type SyntheticEvent, useEffect, useRef, useState } from "react";
import { wrapTab } from "../kit/focus";
import { useScrollLock } from "../scroll-lock";

export type Shot = {
  src: string;
  srcSet?: string;
  alt: string;
  trigger: HTMLElement;
};

// The dialog sits in the page's React tree; its events stop here so the
// image's button, a slideshow's drag or the editor never see them.
const stop = (event: SyntheticEvent) => event.stopPropagation();

export default function Lightbox({
  shots,
  start,
  onClosed,
}: {
  shots: Shot[];
  start: number;
  onClosed: () => void;
}) {
  const dialog = useRef<HTMLDialogElement | null>(null);
  const [index, setIndex] = useState(start);
  const current = useRef(start);
  current.current = index;
  const swipe = useRef<number | null>(null);
  const count = shots.length;
  const shot = shots[index];

  const closeButton = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    const element = dialog.current;
    if (!element || element.open) return;
    element.showModal();
    // React's autoFocus runs before the dialog shows, so focus the way out
    // here: Escape and Enter both close it from the first moment.
    closeButton.current?.focus();
  }, []);
  // The page behind the open image doesn't scroll.
  useScrollLock(true);

  const go = (step: number) =>
    setIndex((at) => (count ? (at + step + count) % count : at));
  const close = () => dialog.current?.close();

  if (!shot) return null;
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: it only stops events leaving the portal; the dialog inside is what's interactive
    <div
      className="site lp-lightbox-host"
      onClick={stop}
      onPointerDown={stop}
      onPointerUp={stop}
      onMouseDown={stop}
      onKeyDown={stop}
      onFocus={stop}
      onBlur={stop}
    >
      <dialog
        ref={dialog}
        className="lp-lightbox"
        aria-label={count > 1 ? "Images" : "Image"}
        onClose={() => {
          // Focus goes back to the image on show now, not the one opened.
          shots[current.current]?.trigger.focus();
          onClosed();
        }}
        onClick={(event) => {
          // A click on the dark around the image closes it.
          if (
            event.target === event.currentTarget ||
            (event.target as Element).classList.contains("lp-lightbox-stage")
          )
            close();
        }}
        onKeyDown={(event) => {
          if (event.key === "Tab") {
            // Focus goes round the dialog's buttons and never leaves it.
            wrapTab(event, event.currentTarget, "button");
            return;
          }
          if (count < 2) return;
          if (event.key === "ArrowRight") {
            event.preventDefault();
            go(1);
          } else if (event.key === "ArrowLeft") {
            event.preventDefault();
            go(-1);
          }
        }}
      >
        <figure
          className="lp-lightbox-stage"
          onPointerDown={(event) => {
            if (event.pointerType !== "mouse") swipe.current = event.clientX;
          }}
          onPointerUp={(event) => {
            const from = swipe.current;
            swipe.current = null;
            if (from === null || count < 2) return;
            const dx = event.clientX - from;
            if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1);
          }}
        >
          <img
            key={shot.src}
            src={shot.src}
            srcSet={shot.srcSet}
            sizes="100vw"
            alt={shot.alt}
            className="lp-lightbox-image"
            draggable={false}
          />
        </figure>
        {count > 1 && (
          <>
            <p className="lp-lightbox-count" aria-live="polite">
              {index + 1} / {count}
            </p>
            <button
              type="button"
              className="lp-lightbox-arrow"
              data-side="previous"
              aria-label="Previous image"
              onClick={() => go(-1)}
            >
              <ChevronLeft aria-hidden="true" />
            </button>
            <button
              type="button"
              className="lp-lightbox-arrow"
              data-side="next"
              aria-label="Next image"
              onClick={() => go(1)}
            >
              <ChevronRight aria-hidden="true" />
            </button>
          </>
        )}
        <button
          type="button"
          className="lp-lightbox-close"
          aria-label="Close"
          ref={closeButton}
          onClick={close}
        >
          <X aria-hidden="true" />
        </button>
      </dialog>
    </div>
  );
}
