/*
 * Pieces the home sections share: the rolling counter, the title with the
 * Explore stamp, scroll progress and keyframes for scroll-linked motion, a
 * timer that rotates tabs, the white/near-black tone and common Style panel
 * fields.
 */
import { type CSSProperties, useEffect, useRef, useState } from "react";
import { ExploreStamp, Wipe } from "../../kit/brand";
import {
  EText,
  useBlockProp,
  useEditing,
  useFieldWords,
  useInViewRef,
} from "../../kit/editable";
import type { Field } from "../../kit/fields";
import { prefersReducedMotion, useStill } from "../../kit/motion";
import "./home.css";

/**
 * A counter whose digits roll into place once it is in view (the reference's
 * "Home Count On View"): each digit is a column of 0-9 that slides 2s on
 * cubic-bezier(0.784, 0.325, 0.222, 0.98), alternately down and up, and
 * anything else ("+", "%") stays put. Plan tokens are filled in first; in the
 * editor it is plain editable text.
 */
export function RollNumber({
  path,
  className,
  style,
}: {
  path: string;
  className?: string;
  style?: CSSProperties;
}) {
  const editing = useEditing();
  const [value] = useBlockProp<string>(path);
  const ref = useInViewRef<HTMLSpanElement>(!editing);
  // Plan figures and the page's fields (PRD 155) filled in.
  const { text } = useFieldWords(typeof value === "string" ? value : "");
  if (editing)
    return (
      <EText path={path} className={className} style={style} placeholder="00" />
    );
  if (!text) return null;
  let digit = 0;
  return (
    <span className={className} style={style}>
      <span className="sr-only">{text}</span>
      <span ref={ref} aria-hidden="true" className="home-roll">
        {[...text].map((char, i) => {
          if (!/\d/.test(char))
            return (
              // biome-ignore lint/suspicious/noArrayIndexKey: the text is static
              <span key={i} className="home-roll-char">
                {char}
              </span>
            );
          const forward = digit++ % 2 === 0;
          const column = forward
            ? [char, ..."0123456789"]
            : [..."0123456789", char];
          return (
            <span
              // biome-ignore lint/suspicious/noArrayIndexKey: the text is static
              key={i}
              className="home-roll-col"
              data-dir={forward ? "forward" : "reverse"}
            >
              {column.map((d, j) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: the digits are static
                <span key={j}>{d}</span>
              ))}
            </span>
          );
        })}
      </span>
    </span>
  );
}

/**
 * A section title set line by line (line breaks kept), wiped in, with the
 * Explore stamp on the end of its last line: the reference's
 * "section-title-block" (80px either side and below, inside the wipe's clip,
 * so the stamp isn't cut off).
 */
export function StampTitle({
  title = "title",
  explore = "explore",
  wipe = "#fff",
  dark = false,
}: {
  title?: string;
  explore?: string;
  wipe?: string;
  dark?: boolean;
}) {
  return (
    <div className="home-stamp-head">
      <Wipe wipe={wipe} className="home-stamp-wipe">
        <h2
          className="home-stamp-title t-h2"
          style={{ color: dark ? "var(--off-white)" : "var(--neutral)" }}
        >
          <EText path={title} multiline />
          <span className="home-stamp-anchor">
            <ExploreStamp path={explore} className="home-stamp" />
          </span>
        </h2>
      </Wipe>
    </div>
  );
}

/**
 * Scroll progress through an element, as Webflow's "while scrolling in view"
 * measures it: 0 when its top enters the bottom of the window, 1 when its
 * bottom leaves the top. `smoothing` (0-99) eases towards the target each
 * frame, as ix2 does. Calls back on every change; nothing runs in the
 * editor, in a still preview or with reduced motion.
 */
export function useScrollProgress<T extends HTMLElement>(
  onProgress: (progress: number, element: T) => void,
  smoothing = 0,
) {
  const editing = useEditing();
  const still = useStill();
  const ref = useRef<T | null>(null);
  const saved = useRef(onProgress);
  saved.current = onProgress;
  useEffect(() => {
    if (editing || still || prefersReducedMotion()) return;
    let frame = 0;
    let current = -1;
    const target = () => {
      const element = ref.current;
      if (!element) return 0;
      const box = element.getBoundingClientRect();
      const span = box.height + window.innerHeight;
      return Math.min(1, Math.max(0, (window.innerHeight - box.top) / span));
    };
    const tick = () => {
      frame = 0;
      const element = ref.current;
      if (!element) return;
      const goal = target();
      const factor = 1 - Math.min(0.99, Math.max(0, smoothing / 100));
      const next =
        current < 0 || factor >= 1 ? goal : current + (goal - current) * factor;
      const settled = Math.abs(goal - next) < 0.0005;
      current = settled ? goal : next;
      saved.current(current, element);
      if (!settled) frame = requestAnimationFrame(tick);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(tick);
    };
    schedule();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, [editing, still, smoothing]);
  return ref;
}

/** A value between keyframes at the given progress, held at either end. */
export function keyframe(
  progress: number,
  frames: [at: number, value: number][],
): number {
  const first = frames[0];
  const last = frames.at(-1);
  if (!first || !last) return 0;
  if (progress <= first[0]) return first[1];
  if (progress >= last[0]) return last[1];
  for (let i = 1; i < frames.length; i++) {
    const [at, value] = frames[i] as [number, number];
    const [prevAt, prevValue] = frames[i - 1] as [number, number];
    if (progress <= at)
      return (
        prevValue + ((value - prevValue) * (progress - prevAt)) / (at - prevAt)
      );
  }
  return last[1];
}

/** A section's colour: white or near-black. */
export type Tone = "light" | "dark";

// Style panel fields used across the home sections.
export const anchorField: Field = {
  type: "text",
  key: "anchor",
  label: "Anchor id",
};
export const kickerField: Field = {
  type: "text",
  key: "kicker",
  label: "Label",
};
export const titleField: Field = {
  type: "text",
  key: "title",
  label: "Heading",
  multiline: true,
};
export const textField = (key = "text", label = "Text"): Field => ({
  type: "text",
  key,
  label,
  multiline: true,
});
export const checksField = (key = "checks", label = "Checklist"): Field => ({
  type: "list",
  key,
  label,
  title: "text",
  fields: [{ type: "text", key: "text", label: "Text" }],
  make: () => ({ text: "New point" }),
  max: 8,
});

/**
 * The index of the active item in a set that advances on its own every
 * `ms` milliseconds on the published page (never in the editor, in a
 * still preview or with reduced motion). `run` changes on every step, to
 * restart progress bars.
 */
export function useRotation(count: number, ms: number) {
  const editing = useEditing();
  const still = useStill();
  const [index, setIndex] = useState(0);
  const [run, setRun] = useState(0);
  const auto = !editing && !still && count > 1;
  // biome-ignore lint/correctness/useExhaustiveDependencies: restart the timer on every step
  useEffect(() => {
    if (!auto || prefersReducedMotion()) return;
    const timer = window.setTimeout(() => {
      setIndex((current) => (current + 1) % count);
      setRun((current) => current + 1);
    }, ms);
    return () => window.clearTimeout(timer);
  }, [auto, count, ms, run]);
  const active = count > 0 ? Math.min(index, count - 1) : 0;
  return {
    index: active,
    run,
    auto,
    select: (next: number) => {
      setIndex(next);
      setRun((current) => current + 1);
    },
  };
}
