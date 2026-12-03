/*
 * One change's before and after (PRD 112, part A): what's live and the
 * draft that would go live, at one width. A board draws the screenshots it
 * kept; a side without one (none taken yet, or the draft moved since) is
 * drawn live by compare's frame (PRD 110). Each side opens where the change
 * is compared or edited.
 */
import {
  type ReviewShot,
  type ShipChange,
  type ShipFrame,
  type ShipSide,
  type ShipWidth,
  shipChangeLinks,
  shipFrames,
} from "@repo/contracts";
import { cn } from "@repo/ui";
import { useState } from "react";
import { PathLink } from "../annotate/panel";
import { PreviewFrame } from "../preview";
import { shipFrameSrc } from "./capture";
import type { ShipMode } from "./search";

const sideTitles: Record<ShipSide, string> = { before: "Live", after: "Draft" };
/** The height of what a live side shows, by width: a phone is taller. */
const liveHeight: Record<ShipWidth, number> = {
  390: 844,
  768: 1024,
  1280: 800,
};

function Shot({ shot, label }: { shot: ReviewShot; label: string }) {
  return (
    <img
      src={shot.url}
      alt={label}
      width={shot.imageWidth}
      height={shot.imageHeight}
      loading="lazy"
      decoding="async"
      className="mx-auto block h-auto w-full bg-white"
      style={{ maxWidth: shot.imageWidth }}
    />
  );
}

function Live({
  frame,
  width,
  label,
}: {
  frame: ShipFrame;
  width: ShipWidth;
  label: string;
}) {
  return (
    <div className="mx-auto w-full" style={{ maxWidth: Math.min(width, 640) }}>
      <PreviewFrame
        src={shipFrameSrc(frame)}
        title={label}
        width={width}
        height={liveHeight[width]}
        ready="load"
      />
    </div>
  );
}

export function ShipSides({
  change,
  width,
  shots = [],
  mode = "side",
  compact = false,
}: {
  change: Pick<ShipChange, "kind" | "id" | "live" | "label">;
  width: ShipWidth;
  shots?: readonly ReviewShot[];
  mode?: ShipMode;
  /** In the Ship dialog: smaller, no captions under the sides. */
  compact?: boolean;
}) {
  const frames = shipFrames(change);
  const links = shipChangeLinks(change);
  const href = links.compare ?? links.open;
  const shotOf = (side: ShipSide) =>
    shots.find((shot) => shot.side === side && shot.width === width);
  const before = shotOf("before");
  const after = shotOf("after");

  const side = (which: ShipSide) => {
    const frame = frames[which];
    const label = `${change.label}, ${sideTitles[which].toLowerCase()}, ${width} wide`;
    const shot = which === "before" ? before : after;
    const body = shot ? (
      <Shot shot={shot} label={label} />
    ) : frame ? (
      <Live frame={frame} width={width} label={label} />
    ) : (
      <p className="grid min-h-32 place-items-center p-4 text-center text-[12px] text-muted-foreground">
        {which === "before"
          ? "Nothing of it is live yet: it's new."
          : "There's no published page to draw the styles on."}
      </p>
    );
    return (
      <figure
        data-side={which}
        data-drawn={shot ? "screenshot" : frame ? "live" : "none"}
        className="grid min-w-0 content-start gap-1.5"
      >
        <figcaption className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
          <span className="font-[550] text-foreground">
            {sideTitles[which]}
          </span>
          {!compact && (
            <span>{shot ? "Screenshot" : frame ? "Drawn live" : null}</span>
          )}
        </figcaption>
        <div
          className={cn(
            "overflow-y-auto rounded-md bg-canvas ring-1 ring-(--fr-card-border)",
            compact ? "max-h-80" : "max-h-[70vh]",
          )}
        >
          {href ? (
            <PathLink href={href} className="block">
              {body}
            </PathLink>
          ) : (
            body
          )}
        </div>
      </figure>
    );
  };

  if (mode === "slider" && before && after)
    return <Slider change={change} before={before} after={after} href={href} />;
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {side("before")}
      {side("after")}
    </div>
  );
}

/** The draft over what's live, wiped across with a slider. */
function Slider({
  change,
  before,
  after,
  href,
}: {
  change: Pick<ShipChange, "label">;
  before: ReviewShot;
  after: ReviewShot;
  href: string | null;
}) {
  const [split, setSplit] = useState(50);
  const pictures = (
    <div className="relative">
      <Shot shot={before} label={`${change.label}, live`} />
      <div
        className="absolute inset-0"
        style={{ clipPath: `inset(0 0 0 ${split}%)` }}
      >
        <Shot shot={after} label={`${change.label}, draft`} />
      </div>
      <div
        aria-hidden
        className="pointer-events-none absolute inset-y-0 w-0.5 bg-tint"
        style={{ left: `${split}%` }}
      />
    </div>
  );
  return (
    <div data-mode="slider" className="grid gap-2">
      <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
        <span className="font-[550] text-foreground">Live</span>
        <input
          type="range"
          min={0}
          max={100}
          value={split}
          aria-label="Wipe between live and draft"
          onChange={(event) => setSplit(Number(event.target.value))}
          className="min-w-0 flex-1 accent-(--fr-tint)"
        />
        <span className="font-[550] text-foreground">Draft</span>
      </div>
      <div className="max-h-[70vh] overflow-y-auto rounded-md bg-canvas ring-1 ring-(--fr-card-border)">
        {href ? (
          <PathLink href={href} className="block">
            {pictures}
          </PathLink>
        ) : (
          pictures
        )}
      </div>
    </div>
  );
}
