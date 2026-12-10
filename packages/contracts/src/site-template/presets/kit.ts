// Builders for primitive trees (PRD 23). A section preset turns a block's
// props into a tree of these, so the page is made of layers the editor can
// select, move and style one by one. Styles follow layout.ts: desktop values,
// then what tablet and phone change.
import type { Motion, StyleMap, Styles, TypePreset } from "../../layout.js";
import type { BlockSpec } from "../build.js";

type Img = { src?: string; alt?: string };
type Common = {
  /** The layer's name in Layers (Framer shows these instead of the type). */
  name?: string;
  style?: Styles;
  motion?: Motion;
};
type BoxOptions = Common & {
  tag?: string;
  /** The whole box is a link (cards). */
  href?: string;
  /** A cover image behind the content, under any overlay. */
  image?: Img;
  /** How the background image arrives: settle from 1.2x, or zoom on scroll. */
  imageMotion?: "appear-zoom" | "zoom";
  imageEager?: boolean;
};

/** Styles for desktop, then what tablet and phone change, then hover. */
export function sx(
  desktop?: StyleMap,
  tablet?: StyleMap,
  phone?: StyleMap,
  hover?: StyleMap,
): Styles {
  const styles: Styles = {};
  if (desktop && Object.keys(desktop).length > 0) styles.desktop = desktop;
  if (tablet && Object.keys(tablet).length > 0) styles.tablet = tablet;
  if (phone && Object.keys(phone).length > 0) styles.phone = phone;
  if (hover && Object.keys(hover).length > 0) styles.hover = hover;
  return styles;
}

/**
 * Merges styles bucket by bucket; later values win. A later transition,
 * scroll effect or state group replaces an earlier one.
 */
export function merge(...list: (Styles | undefined)[]): Styles {
  const out: Styles = {};
  for (const styles of list) {
    if (!styles) continue;
    const { transition, scroll, group, within, ...buckets } = styles;
    for (const [bucket, map] of Object.entries(buckets) as [
      Exclude<keyof Styles, "transition" | "scroll" | "group" | "within">,
      StyleMap,
    ][])
      out[bucket] = { ...out[bucket], ...map };
    if (transition) out.transition = transition;
    if (scroll) out.scroll = scroll;
    if (group) out.group = group;
    if (within) out.within = within;
  }
  return out;
}

// Drops undefined options so the stored props stay small.
function clean(props: Record<string, unknown>) {
  return Object.fromEntries(
    Object.entries(props).filter(
      ([, value]) =>
        value !== undefined &&
        !(
          typeof value === "object" &&
          value !== null &&
          !Array.isArray(value) &&
          Object.keys(value).length === 0
        ),
    ),
  );
}

function box(
  block: "Section" | "Stack" | "Grid",
  { name, ...props }: BoxOptions,
  children: (BlockSpec | null | undefined | false)[],
): BlockSpec {
  return {
    block,
    name,
    props: clean(props),
    children: children.filter(Boolean) as BlockSpec[],
  };
}

/** A full-width band (a <section>). */
export const section = (
  options: BoxOptions,
  children: (BlockSpec | null | undefined | false)[],
) => box("Section", options, children);
/** A flex container: a column unless the style says row. */
export const stack = (
  options: BoxOptions,
  children: (BlockSpec | null | undefined | false)[],
) => box("Stack", options, children);
/** A CSS grid. */
export const grid = (
  options: BoxOptions,
  children: (BlockSpec | null | undefined | false)[],
) => box("Grid", options, children);

export type TextOptions = Common & {
  tag?: string;
  preset?: TypePreset;
  effect?: "fill" | "chars" | "count";
  /** For the fill effect: the colours letters start and end in. */
  fill?: { from: string; to: string };
  placeholder?: string;
};
/** A block by its name, as the layer `layer`, with its props as given. */
export const block = (
  name: BlockSpec["block"],
  layer: string,
  props: Record<string, unknown> = {},
): BlockSpec => ({ block: name, name: layer, props });

/** Text edited in place. Empty text renders nothing on the published page. */
export function text(value: string | undefined, options: TextOptions = {}) {
  const { name, ...props } = options;
  return {
    block: "Text",
    name,
    // Always a tag: Text with no tag, preset or style is read as a PRD 20 block.
    props: clean({ text: value ?? "", tag: "p", ...props }),
  } satisfies BlockSpec;
}

export type ButtonOptions = Common & {
  variant?:
    | "accent"
    | "light"
    | "dark"
    | "outline-light"
    | "outline-dark"
    | "link";
  /** The button's arrow (off by default, as in the reference). */
  arrow?: boolean;
};
/** The site's button (orange unless a variant says otherwise), or a plain text link with variant "link". */
export function button(
  link: { label?: string; href?: string } | undefined,
  options: ButtonOptions = {},
) {
  const { name, ...props } = options;
  return {
    block: "Button",
    name,
    props: clean({
      label: link?.label ?? "",
      href: link?.href ?? "",
      ...props,
    }),
  } satisfies BlockSpec;
}

export type ImageOptions = Common & {
  eager?: boolean;
  /** Scale to 1.04 while the link around it is hovered. */
  hoverZoom?: boolean;
};
/** An image filling its frame (object-fit: cover). */
export function image(value: Img | undefined, options: ImageOptions = {}) {
  const { name, ...props } = options;
  return {
    block: "Image",
    name,
    props: clean({ src: value?.src ?? "", alt: value?.alt ?? "", ...props }),
  } satisfies BlockSpec;
}

export type IconOptions = Common & { size?: number; strokeWidth?: number };
/** A feature icon (shield, users …), a template glyph, or "check". */
export function icon(name: string | undefined, options: IconOptions = {}) {
  const { name: layer, ...props } = options;
  return {
    block: "Icon",
    name: layer,
    props: clean({ name: name ?? "layers", ...props }),
  } satisfies BlockSpec;
}

/** A 1px rule; with motion "line" it draws in from the right. */
export function divider(options: Common & { vertical?: boolean } = {}) {
  const { name, ...props } = options;
  return { block: "Divider", name, props: clean(props) } satisfies BlockSpec;
}

export function spacer(height: number, options: Common = {}) {
  const { name, ...props } = options;
  return {
    block: "Spacer",
    name,
    props: clean({ style: sx({ height }), ...props }),
  } satisfies BlockSpec;
}

/* Site fragments the presets share ------------------------------------ */

/** The site container on one element: 1172px centred (1352 from 1440). */
export const wrap: StyleMap = { paddingInline: "wrap" };
/**
 * Section rhythm: the reference's section gap, which kit/site.css sets per
 * tier (100px, 130 from 1440, 160 from 1920, 80/60 below).
 */
export const padY = sx({
  paddingTop: "var(--section-gap)",
  paddingBottom: "var(--section-gap)",
});
export const padT = sx({ paddingTop: "var(--section-gap)" });
export const padB = sx({ paddingBottom: "var(--section-gap)" });

/** A first-fold entrance (CSS, from first paint). */
export const appear = (delay: number, y?: number): Motion =>
  y === undefined ? { type: "appear", delay } : { type: "appear", delay, y };
/** Fades and lifts in as it scrolls into view. */
export const reveal = (delay = 0, y?: number): Motion =>
  y === undefined ? { type: "reveal", delay } : { type: "reveal", delay, y };

/** "• Label": the kicker above headings. */
export function kicker(
  value: string | undefined,
  options: Omit<TextOptions, "preset"> & {
    tone?: "dark" | "light" | "lime";
  } = {},
) {
  const { tone = "dark", style, ...rest } = options;
  const color =
    tone === "dark"
      ? "var(--disable)"
      : tone === "lime"
        ? "var(--primary)"
        : "var(--light-text)";
  return text(value, {
    name: "Label",
    tag: "p",
    preset: "kicker",
    placeholder: "Label",
    ...rest,
    style: merge(sx({ color }), style),
  });
}
