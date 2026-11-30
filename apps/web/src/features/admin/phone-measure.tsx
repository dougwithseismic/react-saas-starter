/*
 * A banner's height on a phone (PRD 88, part A), for the publish checks:
 * the overlay drawn at a phone's screen size, off screen and out of reach,
 * measured once its fonts are in, then gone. The same from the editor
 * whatever its canvas shows, and from the overlays list, which has no
 * canvas. Loaded only when a banner is published.
 */

import { Editor, Frame } from "@craftjs/core";
import {
  type OverlaySettings,
  overlayPhoneScreen,
  type PageContent,
  withoutSitePartBlocks,
} from "@repo/contracts";
import { useLayoutEffect, useMemo, useRef } from "react";
import { createPortal } from "react-dom";
import { SiteContext } from "../site/kit/editable";
import { type OverlayFrameProps, OverlayShell } from "../site/overlays/shell";
import { upgradeContent } from "../site/primitives";
import { resolver } from "../site/resolver";
import "../site/kit/site.css";
import "../site/overlays/overlays.css";

/** Longest it waits for fonts before measuring what's there. */
const fontWait = 2000;

export default function PhoneMeasure({
  content,
  settings,
  onMeasured,
}: {
  content: PageContent;
  settings: OverlaySettings;
  onMeasured: (height: number | null) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const done = useRef(onMeasured);
  done.current = onMeasured;
  const data = useMemo(
    () => JSON.stringify(upgradeContent(withoutSitePartBlocks(content))),
    [content],
  );
  const root = content.ROOT?.props as OverlayFrameProps | undefined;
  useLayoutEffect(() => {
    let live = true;
    const fonts = Promise.race([
      document.fonts?.ready ?? Promise.resolve(),
      new Promise((resolve) => window.setTimeout(resolve, fontWait)),
    ]);
    void fonts.then(() =>
      // A frame later, so the blocks' own effects have laid them out.
      requestAnimationFrame(() => {
        if (live) done.current(box.current?.offsetHeight ?? null);
      }),
    );
    return () => {
      live = false;
    };
  }, []);
  return createPortal(
    <div
      inert
      aria-hidden="true"
      data-phone-measure=""
      style={{
        position: "fixed",
        top: 0,
        left: -10_000,
        width: overlayPhoneScreen.width,
        height: overlayPhoneScreen.height,
        visibility: "hidden",
        pointerEvents: "none",
        overflow: "hidden",
        contain: "strict",
      }}
    >
      <OverlayShell
        stage
        settings={{
          ...settings,
          // Its full height, not part way through its entrance.
          entrance: { ...settings.entrance, type: "none" },
        }}
        title=""
        phone
        frame={{
          background: root?.background,
          color: root?.color,
          style: root?.style,
        }}
        boxRef={box}
      >
        <SiteContext.Provider
          value={{ nav: "light", part: true, overlay: true }}
        >
          <Editor resolver={resolver} enabled={false}>
            <Frame data={data} />
          </Editor>
        </SiteContext.Provider>
      </OverlayShell>
    </div>,
    document.body,
  );
}
