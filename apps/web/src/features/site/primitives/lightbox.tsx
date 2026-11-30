/*
 * An image that opens full screen (PRD 79): the Image layer's "Open full
 * screen" setting. The image becomes a button; pressing it opens a modal
 * <dialog> (which traps focus and closes on Escape) with the image at the
 * size the screen allows, a close button, and arrows, arrow keys and swipes
 * between the other full-screen images in the same section, which make its
 * gallery. Closing gives focus back to the image last shown. The dialog
 * (lightbox-dialog.tsx) loads on the first press. In the editor the image
 * only wears a badge, so clicks select it. Inside a linked box the image
 * is part of the link, which a button can't sit in, so it stays a picture.
 */
import { Expand } from "lucide-react";
import {
  createContext,
  lazy,
  type ReactNode,
  Suspense,
  useContext,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { useEditing } from "../kit/editable";
import type { Shot } from "./lightbox-dialog";

const loadDialog = () => import("./lightbox-dialog");
const Lightbox = lazy(loadDialog);

/** Set by a box that's a link: what's inside it is part of the link. */
export const InsideLink = createContext(false);

/** The full-screen images that go with this one: its section's, in order. */
function galleryFor(trigger: HTMLElement): { shots: Shot[]; start: number } {
  const scope =
    trigger.closest('[data-block="section"]') ??
    trigger.closest('[data-block="page"]') ??
    document.body;
  const triggers = Array.from(
    scope.querySelectorAll<HTMLElement>("[data-lightbox]"),
  ).filter(
    // Not the ones in a closed tab or answer.
    (element) => element === trigger || !element.closest("[hidden], [inert]"),
  );
  const shots = triggers.flatMap((element) => {
    const image = element.querySelector("img");
    if (!image) return [];
    return [
      {
        src: image.currentSrc || image.src,
        srcSet: image.srcset || undefined,
        alt: image.alt,
        trigger: element,
      },
    ];
  });
  return {
    shots,
    start: Math.max(
      0,
      shots.findIndex((shot) => shot.trigger === trigger),
    ),
  };
}

export function LightboxTrigger({
  on,
  alt,
  children,
}: {
  on: boolean;
  alt: string;
  children: ReactNode;
}) {
  const enabled = useEditing();
  const inLink = useContext(InsideLink);
  const [gallery, setGallery] = useState<{
    shots: Shot[];
    start: number;
  } | null>(null);
  if (!on) return children;
  if (enabled)
    return (
      <>
        {children}
        <span
          className="lp-lightbox-badge"
          title={
            inLink
              ? "Inside a link, the image opens the link instead"
              : "Opens full screen on the live page"
          }
          aria-hidden="true"
          data-off={inLink || undefined}
        >
          <Expand />
        </span>
      </>
    );
  if (inLink) return children;
  return (
    <>
      <button
        type="button"
        className="lp-lightbox-trigger"
        data-lightbox=""
        aria-haspopup="dialog"
        aria-label={
          alt ? `Open image full screen: ${alt}` : "Open image full screen"
        }
        // Fetched as the pointer arrives, so the first press opens at once.
        onPointerEnter={() => void loadDialog()}
        onFocus={() => void loadDialog()}
        onClick={(event) => setGallery(galleryFor(event.currentTarget))}
      >
        {children}
      </button>
      {gallery &&
        createPortal(
          <Suspense fallback={null}>
            <Lightbox
              shots={gallery.shots}
              start={gallery.start}
              onClosed={() => setGallery(null)}
            />
          </Suspense>,
          document.body,
        )}
    </>
  );
}
