// Fragments the inner pages' presets share, as primitives: the grey card
// frame, the small chips and the "▪ label" over a filling heading
// (blocks/pages/shared.tsx).
import type { Motion, Styles } from "../../layout.js";
import type { BlockSpec } from "../build.js";
import { grid, kicker, merge, reveal, stack, sx, text } from "./kit.js";

/** A grid's columns, as Tailwind's grid-cols-N. */
export const cols = (n: number) => `repeat(${n}, minmax(0, 1fr))`;

/**
 * The reference's card frame: 2px of grey (or teal) around the cards, 12px at
 * the bottom, 4px corners.
 */
export function frame(
  tone: "line" | "dark" | "deep",
  children: (BlockSpec | null | undefined | false)[],
  options: { name?: string; style?: Styles; motion?: Motion } = {},
) {
  const background =
    tone === "deep"
      ? "var(--deep)"
      : tone === "dark"
        ? "var(--deep-2)"
        : "var(--line)";
  return stack(
    {
      name: options.name ?? "Frame",
      style: merge(
        sx({
          display: "block",
          borderRadius: 4,
          paddingTop: 2,
          paddingInline: 2,
          paddingBottom: 12,
          background,
        }),
        options.style,
      ),
      motion: options.motion,
    },
    children,
  );
}

/** A 12px chip: lime on deep teal for tags, ink on white or lime for dates. */
export function chip(
  value: string | undefined,
  tone: "tag" | "date" | "lime",
  name: string,
  style?: Styles,
) {
  const colours = {
    tag: { background: "var(--ink-2)", color: "var(--lime)" },
    date: { background: "#ffffff", color: "var(--ink)" },
    lime: { background: "var(--lime)", color: "var(--ink)" },
  }[tone];
  return text(value, {
    name,
    tag: "span",
    preset: "tag",
    style: merge(
      sx({
        display: "inline-block",
        borderRadius: 1,
        paddingInline: 6,
        paddingBlock: 4,
        lineHeight: 1.2,
        letterSpacing: "0.02em",
        ...colours,
      }),
      style,
    ),
  });
}

/**
 * A "▪ label" and a 64px heading whose letters fill with colour on scroll.
 * "split" puts the label in a left column beside the heading on desktop;
 * "stacked" puts it above. Below desktop both stack.
 */
export function fillHead(
  props: { kicker?: string; title?: string },
  layout: "split" | "stacked",
  dark = false,
) {
  const label = kicker(props.kicker, {
    tone: dark ? "lime" : "dark",
    motion: reveal(),
  });
  const title = text(props.title, {
    name: "Title",
    tag: "h2",
    preset: "h1",
    effect: "fill",
    fill: dark
      ? { from: "var(--muted)", to: "#ffffff" }
      : { from: "var(--fog)", to: "var(--ink)" },
    style: sx(
      {
        color: dark ? "#ffffff" : "var(--ink)",
        ...(layout === "stacked" ? { maxWidth: 952 } : {}),
      },
      { maxWidth: 796 },
    ),
  });
  if (layout === "split")
    return grid(
      {
        name: "Heading",
        style: sx(
          {
            gridTemplateColumns: "minmax(0, 581fr) minmax(0, 779fr)",
            alignItems: "center",
          },
          {
            display: "flex",
            flexDirection: "column",
            alignItems: "flex-start",
            gap: 8,
          },
          { gap: 6 },
        ),
      },
      [label, title],
    );
  return stack(
    { name: "Heading", style: sx({ gap: 11 }, { gap: 8 }, { gap: 6 }) },
    [label, title],
  );
}
