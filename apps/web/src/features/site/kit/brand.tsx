/*
 * Pieces the template's sections share, measured from the reference
 * (the Brandfluencer template): the centred section heading that a band of the
 * section's colour wipes off, the rotating "Explore" stamp, and the pastel
 * tones cards are filled with.
 */
import type { CSSProperties, ElementType, ReactNode } from "react";
import { EText, SiteLink, useBlockProp, useEditing } from "./editable";
import type { Field } from "./fields";
import { Glyph } from "./glyph";
import { useInViewRef } from "./motion";

/** The reference's pastel fills (kit/site.css [data-tone]), lightest first. */
export const tones = [
  "sky",
  "mint",
  "rose",
  "lemon",
  "peach",
  "pink",
  "leaf",
  "ice",
  "apricot",
  "pistachio",
  "lilac",
  "sand",
  "cyan",
  "card",
  "dark",
] as const;
export type Tone = (typeof tones)[number];

/** A Style panel picker for a card's tone. */
export const toneField = (key = "tone", label = "Colour"): Field => ({
  type: "choice",
  key,
  label,
  options: tones.map((tone) => [
    tone,
    tone.charAt(0).toUpperCase() + tone.slice(1),
  ]),
});

/** A tone from a prop, or the fallback when it isn't one. */
export const toneOf = (value: unknown, fallback: Tone): Tone =>
  typeof value === "string" && (tones as readonly string[]).includes(value)
    ? (value as Tone)
    : fallback;

/**
 * A heading that a band of the section's colour (`wipe`) slides off, left to
 * right, over 1.5s once it is in view (the reference's "Text Animation").
 * Without script, or with reduced motion, the heading simply shows.
 */
export function Wipe({
  as: Tag = "div",
  wipe = "#fff",
  className,
  style,
  children,
}: {
  as?: ElementType;
  /** The section's background, so the band reads as the page itself. */
  wipe?: string;
  className?: string;
  style?: CSSProperties;
  children?: ReactNode;
}) {
  const enabled = useEditing();
  const ref = useInViewRef<HTMLElement>(!enabled);
  return (
    <Tag
      ref={ref}
      className={["site-wipe", className].filter(Boolean).join(" ")}
      style={{ ...style, "--wipe": wipe } as CSSProperties}
    >
      {children}
    </Tag>
  );
}

/**
 * A section's centred heading: the title (heading 2, wiped in), then an
 * optional line of text 24px under it, and the title gap below the block.
 * `dark` sets it in off-white on the near-black sections.
 */
export function SectionHead({
  title = "title",
  text = "text",
  dark = false,
  wipe,
  align = "center",
  className,
  aside,
}: {
  /** Prop paths. */
  title?: string;
  text?: string;
  dark?: boolean;
  /** The section's background (defaults to white, or #111 when dark). */
  wipe?: string;
  align?: "center" | "left";
  className?: string;
  /** Something set beside the title, like the Explore stamp. */
  aside?: ReactNode;
}) {
  const centre = align === "center";
  return (
    <div
      className={[
        "flex flex-col",
        centre ? "items-center text-center" : "items-start text-left",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
      style={{ marginBottom: "var(--title-gap)" }}
    >
      <div className="relative">
        <Wipe wipe={wipe ?? (dark ? "var(--neutral)" : "#fff")}>
          <EText
            path={title}
            as="h2"
            multiline
            className="t-h2"
            style={{ color: dark ? "var(--off-white)" : "var(--neutral)" }}
          />
        </Wipe>
        {aside}
      </div>
      <EText
        path={text}
        as="p"
        multiline
        className="t-lg mt-6 max-w-[640px]"
        style={{ color: dark ? "var(--light-text)" : "var(--dark-text)" }}
      />
    </div>
  );
}

// Tanker's metrics in font units (1000 to the em, capitals 750 tall), read
// from kit/fonts/Tanker-Regular.woff2: each glyph's advance and its left and
// right side bearings. Anything else is measured as an average capital.
const tankerChars = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 &.,-!?'";
const tankerMetrics =
  "438,22,22 463,43,25 439,33,22 464,43,31 393,43,21 389,43,3 448,33,29 480,43,43 224,43,43 318,5,38 469,43,8 363,43,2 612,43,43 494,43,43 452,33,33 447,43,14 452,33,33 463,43,30 430,22,22 378,3,3 462,38,38 432,19,19 654,21,21 444,26,26 422,15,15 371,21,21 464,39,39 285,3,50 422,21,21 436,21,35 465,10,4 445,34,27 456,39,31 389,9,10 454,31,31 456,31,39 165,0,0 483,27,3 188,20,20 199,25,26 289,22,22 234,43,43 440,30,30 181,27,27"
    .split(" ")
    .map((glyph) => glyph.split(",").map(Number));
const glyph = (char: string) =>
  tankerMetrics[tankerChars.indexOf(char)] ?? [440, 30, 30];

/** A line of Tanker capitals' advance and ink box, in font units. */
export function tankerBox(text: string) {
  const chars = [...text.toUpperCase()];
  const advance = chars.reduce((sum, char) => sum + (glyph(char)[0] ?? 0), 0);
  const left = glyph(chars[0] ?? "")[1] ?? 0;
  const right = glyph(chars.at(-1) ?? "")[2] ?? 0;
  return { advance, left, width: Math.max(1, advance - left - right) };
}

/**
 * A word set in Tanker capitals that fills its container's width exactly
 * (the footer's watermark). The box is computed from the font's metrics, so
 * it is the right height before the font has loaded and without script;
 * the browser spreads any kerning difference across the letter spacing.
 */
export function Wordmark({
  text,
  className,
  style,
}: {
  text: string;
  className?: string;
  style?: CSSProperties;
}) {
  const word = text.trim().toUpperCase();
  if (!word) return null;
  const { advance, left, width } = tankerBox(word);
  return (
    <svg
      viewBox={`0 0 ${width} 750`}
      className={className}
      style={{ display: "block", width: "100%", height: "auto", ...style }}
      aria-hidden="true"
      focusable="false"
    >
      <text
        x={-left}
        y={750}
        fontSize={1000}
        textLength={advance}
        lengthAdjust="spacing"
        fill="currentColor"
        style={{ fontFamily: "var(--font-display)" }}
      >
        {word}
      </text>
    </svg>
  );
}

// The stamp's scalloped ring: twelve waves round a circle, computed rather
// than drawn (r = 30 + 2.4 sin 12θ, in a 68px box).
const ring = (() => {
  const points: string[] = [];
  const steps = 240;
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * Math.PI * 2;
    const r = 30 + 2.4 * Math.sin(12 * t);
    const x = 34 + r * Math.cos(t);
    const y = 34 + r * Math.sin(t);
    points.push(`${i === 0 ? "M" : "L"}${x.toFixed(2)} ${y.toFixed(2)}`);
  }
  return `${points.join(" ")}Z`;
})();

/**
 * The "Explore" stamp: an 80px mint disc with a 2px rim, a scalloped ring
 * turning once every 30s, and its label set at -30°, which fades to an arrow
 * on hover (the arrow alone below 992px). It links somewhere.
 */
export function ExploreStamp({
  path = "explore",
  className,
  style,
}: {
  /** A { label, href } prop. */
  path?: string;
  className?: string;
  style?: CSSProperties;
}) {
  const enabled = useEditing();
  const [value] = useBlockProp<{ label?: string; href?: string }>(path);
  if (!enabled && !value?.href) return null;
  return (
    <SiteLink
      href={value?.href ?? ""}
      className={["site-stamp", className].filter(Boolean).join(" ")}
      style={style}
      aria-label={value?.label || "Explore"}
    >
      <span className="site-stamp-wrap">
        <svg
          viewBox="0 0 68 68"
          className="site-stamp-ring site-spin"
          aria-hidden="true"
        >
          <path
            d={ring}
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
        </svg>
        <EText
          path={`${path}.label`}
          placeholder="Explore"
          className="site-stamp-text t-btn"
        />
        <Glyph name="arrowUpRight" className="site-stamp-icon" />
      </span>
    </SiteLink>
  );
}
