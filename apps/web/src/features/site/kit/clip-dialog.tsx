/*
 * A demo clip full screen (PRD 91), loaded the first time a visitor opens
 * one (feature-clip.tsx): a modal <dialog> that traps focus and closes on
 * Escape, a click on the dark around it or its close button, playing the
 * clip from the start with sound, captions and the browser's controls.
 * The video itself was made and started by the press that opened it
 * (feature-clip.tsx), as iOS won't start one with sound from here; this
 * puts it on screen, and stops it on closing. Closing gives focus back to
 * the button that opened it.
 */
import { X } from "lucide-react";
import { type SyntheticEvent, useEffect, useRef } from "react";
import { useScrollLock } from "../scroll-lock";
import { wrapTab } from "./focus";

// The dialog sits in the page's React tree; its events stop here so the
// tile, a slideshow's drag or the editor never see them.
const stop = (event: SyntheticEvent) => event.stopPropagation();

export default function ClipDialog({
  video,
  title,
  onClosed,
}: {
  /** The clip's video, already playing (or trying to) from the press. */
  video: HTMLVideoElement;
  title: string;
  onClosed: () => void;
}) {
  const dialog = useRef<HTMLDialogElement | null>(null);
  const closeButton = useRef<HTMLButtonElement | null>(null);
  const slot = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    slot.current?.append(video);
    const element = dialog.current;
    if (element && !element.open) {
      element.showModal();
      closeButton.current?.focus();
    }
    // Started in the press; this only catches a browser that let it wait.
    if (video.paused) video.play().catch(() => {});
    return () => {
      video.pause();
      video.remove();
    };
  }, [video]);
  useScrollLock(true);

  const close = () => dialog.current?.close();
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
        className="lp-lightbox fc-dialog"
        aria-label={title}
        onClose={onClosed}
        onClick={(event) => {
          if (
            event.target === event.currentTarget ||
            (event.target as Element).classList.contains("lp-lightbox-stage")
          )
            close();
        }}
        onKeyDown={(event) => {
          if (event.key === "Tab")
            wrapTab(event, event.currentTarget, "button, video");
        }}
      >
        <figure className="lp-lightbox-stage">
          {/* Holds the video, which React doesn't render. */}
          <div ref={slot} className="fc-dialog-slot" />
          <figcaption className="fc-dialog-title">{title}</figcaption>
        </figure>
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
