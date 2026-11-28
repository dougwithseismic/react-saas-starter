/*
 * Pieces the home sections share: the section gutter and rhythm measured
 * from the reference, the light and dark tones, the "▪ label" kicker in both
 * tones, the 64px heading that fills with colour as it scrolls, the grey
 * frame the reference sets its card grids in, and common Style panel fields.
 */
import { type CSSProperties, type ReactNode, useEffect, useState } from "react";
import { EText, useEditing } from "../../kit/editable";
import type { Field } from "../../kit/fields";
import { prefersReducedMotion } from "../../kit/motion";
import "./home.css";

/**
 * The reference's section gutter: 40px on desktop, 32px on tablets and 20px
 * on phones (the header alone keeps 20px on tablets, as the kit's
 * .site-wrap does).
 */
export const WRAP = "site-wrap @max-[1280px]/page:px-8 @max-[810px]/page:px-5";
/** Section padding: 132px desktop, 96px tablet, 64px phone. */
export const PAD_Y =
  "py-[132px] @max-[1280px]/page:py-24 @max-[810px]/page:py-16";

export type Tone = "light" | "dark";

/** Colours of a section in each tone. */
export const tones = {
  light: {
    bg: "#ffffff",
    text: "var(--ink)",
    muted: "var(--muted)",
    line: "var(--line)",
    frame: "var(--line)",
    card: "#ffffff",
    kicker: "var(--muted)",
    fillFrom: "var(--fog)",
    fillTo: "var(--ink)",
  },
  dark: {
    bg: "var(--deep)",
    text: "#ffffff",
    muted: "var(--fog)",
    line: "var(--deep-2)",
    frame: "var(--deep-2)",
    card: "var(--deep)",
    kicker: "var(--lime)",
    fillFrom: "var(--muted)",
    fillTo: "#ffffff",
  },
} as const;
export const toneOf = (tone?: string) =>
  tones[tone === "dark" ? "dark" : "light"];

/** "▪ Label" in the section's tone (lime on dark, as the reference). */
export function HomeKicker({
  path,
  tone = "light",
  className,
  align = "start",
}: {
  path: string;
  tone?: Tone;
  className?: string;
  align?: "start" | "end";
}) {
  return (
    <EText
      path={path}
      as="p"
      placeholder="Label"
      className={[
        "site-kicker t-body",
        align === "end" ? "flex-row-reverse justify-start" : "",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
      style={{ color: toneOf(tone).kicker }}
    />
  );
}

/** The 64px statement heading whose letters fill with colour on scroll. */
export function FillHeading({
  path,
  tone = "light",
  as = "h2",
  className,
  style,
}: {
  path: string;
  tone?: Tone;
  as?: "h1" | "h2" | "h3";
  className?: string;
  style?: CSSProperties;
}) {
  const t = toneOf(tone);
  return (
    <EText
      path={path}
      as={as}
      effect="fill"
      fill={{ from: t.fillFrom, to: t.fillTo }}
      className={["t-h1", className].filter(Boolean).join(" ")}
      style={{ color: t.fillTo, ...style }}
    />
  );
}

/**
 * The reference's card grid frame: a 2px grey border that is 12px deep at
 * the bottom, 4px corners, 2px gutters between the cards inside.
 */
export function CardFrame({
  tone = "light",
  className,
  style,
  children,
}: {
  tone?: Tone;
  className?: string;
  style?: CSSProperties;
  children: ReactNode;
}) {
  return (
    <div
      className={["rounded-[4px] px-[2px] pt-[2px] pb-3", className ?? ""].join(
        " ",
      )}
      style={{ background: toneOf(tone).frame, ...style }}
    >
      {children}
    </div>
  );
}

/** Strings of a list item, for the noArrayIndexKey cases. */
export type Item = Record<string, unknown>;

// Style panel fields used across the home sections.
export const linkFields: Field[] = [
  { type: "text", key: "label", label: "Label" },
  { type: "href", key: "href", label: "Link to" },
];
export const toneField: Field = {
  type: "choice",
  key: "tone",
  label: "Tone",
  options: [
    ["light", "Light"],
    ["dark", "Dark"],
  ],
};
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
 * `ms` milliseconds on the published page (never in the editor or with
 * reduced motion). `run` changes on every step, to restart progress bars.
 */
export function useRotation(count: number, ms: number) {
  const editing = useEditing();
  const [index, setIndex] = useState(0);
  const [run, setRun] = useState(0);
  const auto = !editing && count > 1;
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

/** The gap between a section's heading and its content: 64 / 48 / 40. */
export const SECTION_GAP =
  "gap-16 @max-[1280px]/page:gap-12 @max-[810px]/page:gap-10";

/** "▪ Label" over the filling 64px statement, 952px wide (796 on tablets). */
export function SectionTitle({
  tone = "light",
  kicker = "kicker",
  title = "title",
  className,
}: {
  tone?: Tone;
  kicker?: string;
  title?: string;
  className?: string;
}) {
  return (
    <div
      className={[
        "flex max-w-[952px] flex-col gap-3 @max-[1280px]/page:max-w-[796px] @max-[1280px]/page:gap-2 @max-[810px]/page:gap-1.5",
        className ?? "",
      ].join(" ")}
    >
      <HomeKicker path={kicker} tone={tone} />
      <FillHeading path={title} tone={tone} />
    </div>
  );
}
