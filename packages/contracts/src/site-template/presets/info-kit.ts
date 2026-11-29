// Fragments the about, legal and 404 presets share, as primitives, measured
// from the reference's how-it-works and team pages: a centred section
// heading, the pastel fills cards cycle through, and an icon on a square
// tile. Sizes that step at the reference's 991 / 767 / 479 come from
// blocks/pages/info.css (--info-*) and the kit (--title-gap).
import type { Motion } from "../../layout.js";
import { icon, reveal, stack, sx, text } from "./kit.js";

/** The timeline cards' fills, in the reference's order. */
export const pastels = [
  "var(--sky)",
  "var(--mint)",
  "var(--rose)",
  "var(--lemon)",
];

/** The icon tiles' fills on the dark grid (the reference's trust icons). */
export const tileTones = [
  "var(--pink)",
  "var(--leaf)",
  "var(--lilac)",
  "var(--primary)",
  "var(--peach)",
  "var(--cyan)",
  "var(--lemon)",
  "var(--rose)",
];

/** A card's fill from a list, by its place. */
export const cycle = (list: string[], index: number) =>
  list[index % list.length] ?? list[0];

/** The reference's "Slide": up 30px and in, one card after another. */
export const slide = (index: number, step = 0.2): Motion =>
  reveal(Math.min(index, 3) * step);

/**
 * A section's centred heading: the title in heading 2 (wiped in on white
 * sections; slid in on the grey and dark ones, whose colour the wipe's band
 * can't take from a layer) and a line under it, the title gap below.
 */
export function heading(
  title: string | undefined,
  line: string | undefined,
  tone: "light" | "grey" | "dark" = "light",
) {
  const dark = tone === "dark";
  return stack(
    {
      name: "Heading",
      style: sx({
        alignItems: "center",
        gap: "var(--info-head-gap)",
        marginBottom: "var(--title-gap)",
        textAlign: "center",
      }),
    },
    [
      text(title, {
        name: "Title",
        tag: "h2",
        preset: "h2",
        motion: tone === "light" ? { type: "wipe" } : reveal(),
        style: sx({
          maxWidth: 1060,
          color: dark ? "var(--off-white)" : "var(--neutral)",
        }),
      }),
      text(line, {
        name: "Text",
        tag: "p",
        preset: "lg",
        motion: reveal(0.2),
        style: sx({
          maxWidth: 680,
          color: dark ? "var(--light-text)" : "var(--dark-text)",
        }),
      }),
    ],
  );
}

/**
 * An icon on a square tile: 56px near-black with a white glyph (the timeline
 * cards), or 40px in a pastel with a dark one (the trust grid).
 */
export function tile(name: string | undefined, fill?: string) {
  const big = fill === undefined;
  return icon(name ?? "layers", {
    name: "Icon",
    size: big ? 32 : 24,
    style: sx({
      display: "flex",
      flex: "none",
      alignItems: "center",
      justifyContent: "center",
      width: big ? 56 : 40,
      height: big ? 56 : 40,
      borderRadius: 4,
      background: fill ?? "var(--neutral)",
      color: big ? "var(--off-white)" : "var(--neutral)",
    }),
  });
}
