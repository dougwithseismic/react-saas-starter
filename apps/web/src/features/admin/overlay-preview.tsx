/*
 * An overlay drawn as visitors would meet it, over a sketch of a page and
 * scaled down to its box: the gallery's starters (PRD 88, part A) and the
 * cards in Admin → Overlays (PRD 88, part C).
 */
import { Editor, Frame } from "@craftjs/core";
import type {
  FormDefinition,
  OverlaySettings,
  PageContent,
} from "@repo/contracts";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { SiteContext } from "../site/kit/editable";
import { StillMotion } from "../site/kit/motion";
import { type OverlayFrameProps, OverlayShell } from "../site/overlays/shell";
import { upgradeContent } from "../site/primitives";
import { resolver } from "../site/resolver";
import "../site/kit/site.css";
import "../site/overlays/overlays.css";

/** The screen each preview draws: a small laptop's, scaled to its box. */
const screen = { width: 1080, height: 675 };

/** A page sketched in the site's colours, for the overlay to sit over. */
function SketchPage() {
  const bar = "rounded-full bg-[#00000014]";
  return (
    <div className="site absolute inset-0 bg-white" aria-hidden="true">
      <div className="flex h-18 items-center justify-between border-[#0000000d] border-b px-14">
        <div className="h-6 w-28 rounded-md bg-(--ink-2)" />
        <div className="flex items-center gap-7">
          <div className={`${bar} h-3 w-16`} />
          <div className={`${bar} h-3 w-20`} />
          <div className={`${bar} h-3 w-14`} />
          <div className="h-10 w-32 rounded-full bg-(--lime)" />
        </div>
      </div>
      <div className="grid gap-5 px-14 pt-20">
        <div className="h-16 w-[70%] rounded-xl bg-[#0000001f]" />
        <div className="h-16 w-[52%] rounded-xl bg-[#0000001f]" />
        <div className={`${bar} mt-4 h-4 w-[46%]`} />
        <div className={`${bar} h-4 w-[38%]`} />
        <div className="mt-6 flex gap-4">
          <div className="h-12 w-40 rounded-full bg-(--lime)" />
          <div className="h-12 w-36 rounded-full border-2 border-[#00000026]" />
        </div>
      </div>
      <div className="mt-16 grid grid-cols-3 gap-6 px-14">
        <div className="h-56 rounded-2xl bg-(--sky)" />
        <div className="h-56 rounded-2xl bg-(--peach)" />
        <div className="h-56 rounded-2xl bg-(--mint)" />
      </div>
    </div>
  );
}

/** An overlay's content as visitors would meet it, scaled to its box. */
export function OverlayPreview({
  content,
  sample,
  samples = false,
}: {
  content: PageContent;
  /** Sample answers for a form in it, when it has no form of its own. */
  sample?: FormDefinition;
  /** A gallery card: growth blocks show samples (PRD 95, part B). */
  samples?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const measure = () => setScale(element.clientWidth / screen.width);
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    measure();
    return () => observer.disconnect();
  }, []);
  const data = useMemo(
    () => JSON.stringify(upgradeContent(content)),
    [content],
  );
  const root = content.ROOT?.props ?? {};
  const settings = root.overlay as OverlaySettings;
  return (
    <div ref={box} className="absolute inset-0">
      {scale > 0 && (
        <div
          className="relative origin-top-left overflow-hidden"
          style={{
            width: screen.width,
            height: screen.height,
            transform: `scale(${scale})`,
          }}
        >
          <SketchPage />
          <OverlayShell
            stage
            settings={settings}
            title=""
            phone={false}
            frame={root as OverlayFrameProps}
          >
            <SiteContext.Provider
              value={{
                nav: "light",
                part: true,
                overlay: true,
                formSample: sample,
                samples,
              }}
            >
              <StillMotion>
                <Editor resolver={resolver} enabled={false}>
                  <Frame data={data} />
                </Editor>
              </StillMotion>
            </SiteContext.Provider>
          </OverlayShell>
        </div>
      )}
    </div>
  );
}
