/*
 * What every primitive shares: its motion as attributes the site's CSS
 * reads, and the hint an empty container shows in the editor. The layout
 * primitives (index.tsx) and PRD 79's embeds and interactive containers
 * (embeds.tsx, interactive.tsx) use them.
 */
import { useNode } from "@craftjs/core";
import type { Motion } from "@repo/contracts";
import type { CSSProperties, ReactNode } from "react";
import { useEditing, useInViewRef } from "../kit/editable";
import { useStill } from "../kit/motion";

export const cx = (...names: (string | false | undefined | null)[]) =>
  names.filter(Boolean).join(" ");

/** Words a visitor reads (a title, a label), whatever was stored. */
export const textOf = (value: unknown) =>
  typeof value === "string" ? value.trim() : "";

// The ref a layer without a scroll motion hands on: one function, so a ref
// merged with it stays the same from render to render.
const noRef = () => {};

/**
 * A motion prop as the attributes the site's motion CSS reads: a first-fold
 * entrance (CSS), or a reveal, line or zoom-out once in view.
 */
export function useMotion(motion: Motion | undefined, block: string) {
  const enabled = useEditing();
  const still = useStill();
  const type = motion?.type;
  const watch =
    type === "reveal" ||
    type === "grow" ||
    type === "fade" ||
    type === "wipe" ||
    type === "line" ||
    type === "zoom-out";
  const ref = useInViewRef<HTMLElement>(watch && !enabled && !still);
  const style: Record<string, string> = {};
  let className: string | undefined;
  let reveal: string | undefined;
  if (type === "appear" || type === "appear-zoom" || type === "appear-grow") {
    // A still preview draws it as it ends, as the editor does (site.css).
    className = still
      ? undefined
      : cx(
          "site-appear",
          type === "appear-zoom" && "site-appear-zoom",
          type === "appear-grow" && "site-appear-grow",
        );
    if (motion?.delay !== undefined)
      style["--appear-delay"] = `${motion.delay}s`;
    if (motion?.y !== undefined) style["--appear-y"] = `${motion.y}px`;
  } else if (type === "wipe") {
    // The heading stays put; a band of the section's colour slides off it.
    className = "site-wipe";
  } else if (watch) {
    reveal =
      type === "line" ? "line" : type === "grow" || type === "fade" ? type : "";
    if (type === "zoom-out") className = "home-zoom-out";
    style["--reveal-delay"] = `${motion?.delay ?? 0}s`;
    if (type === "reveal") {
      style["--reveal-y"] = `${motion?.y ?? 30}px`;
      style["--reveal-x"] = `${motion?.x ?? 0}px`;
    }
  }
  return {
    ref: watch ? (ref as (element: HTMLElement | null) => void) : noRef,
    className,
    style: style as CSSProperties,
    // data-block names the layer's type, for the site's CSS and for tests.
    attributes: { "data-reveal": reveal, "data-block": block },
  };
}

/* Empty containers ---------------------------------------------------- */

/**
 * In the editor, when this node holds no blocks yet, its name as the Layers
 * panel shows it ("row", "grid"); otherwise null.
 */
export function useEmptyInEditor() {
  const enabled = useEditing();
  const { empty, name } = useNode((node) => ({
    empty: node.data.nodes.length === 0,
    name: String(
      node.data.custom?.displayName ?? node.data.displayName ?? "",
    ).toLowerCase(),
  }));
  return enabled && empty ? name || "container" : null;
}

// What an empty container says in the editor: where blocks go and how to
// put them there. Visitors never see it, and it never takes a drop itself.
export function EmptyHint({ children }: { children: ReactNode }) {
  return (
    <div className="lp-empty-hint" contentEditable={false}>
      {children}
    </div>
  );
}
