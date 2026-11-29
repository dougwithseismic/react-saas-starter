/*
 * The about page's own sections, in the reference's how-it-works and team
 * language: four counters on pastel cards under a centred heading (its
 * "Campaign timeline" cards), a wide image with a small bar-chart card, a
 * list of rows on the light grey band, and the dark grid of points with its
 * call-to-action card ("Building trust"). The section presets
 * (presets/stats-row.ts, image-chart.ts, careers.ts, feature-grid.ts) build
 * the same sections from primitives; sizes that step at the reference's
 * 991 / 767 / 479 come from info.css (--info-*).
 */
import { blockListLimits } from "@repo/contracts";
import { SectionHead } from "../../kit/brand";
import { EImage, ELink, EText, Reveal, useEditing } from "../../kit/editable";
import { FeatureIconView } from "../../kit/glyph";
import { defineBlock } from "../../kit/ui";
import { cx, imageField, PAD_B, PAD_Y, Section, WRAP } from "./shared";

type Link = { label?: string; href?: string };

/** The timeline cards' fills, in the reference's order. */
const pastels = ["var(--sky)", "var(--mint)", "var(--rose)", "var(--lemon)"];
/** The dark grid's icon tiles. */
const tileTones = [
  "var(--pink)",
  "var(--leaf)",
  "var(--lilac)",
  "var(--primary)",
  "var(--peach)",
  "var(--cyan)",
  "var(--lemon)",
  "var(--rose)",
];
const pick = (list: string[], i: number) => list[i % list.length] ?? list[0];
/** The reference's "Slide" stagger: 0, .2, .4, .6. */
const stagger = (i: number, step = 0.2) => Math.min(i, 3) * step;

/**
 * A heading whose title is the label when there is one (the line under it
 * is then the old heading), else the heading itself. The editor shows both.
 */
function LabelledHead({
  kicker,
  dark,
  wipe,
}: {
  kicker?: string;
  dark?: boolean;
  wipe?: string;
}) {
  const enabled = useEditing();
  return enabled || kicker ? (
    <SectionHead title="kicker" text="title" dark={dark} wipe={wipe} />
  ) : (
    <SectionHead title="title" text="note" dark={dark} wipe={wipe} />
  );
}

/* StatsRow ---------------------------------------------------------------- */

export type StatsRowProps = {
  title?: string;
  note?: string;
  items?: { value?: string; text?: string }[];
  /** Earlier layouts' spacing switch; the section always has its gap now. */
  spaced?: boolean;
};

function StatsRowView({ items = [] }: StatsRowProps) {
  return (
    <Section className={cx("bg-white", PAD_Y)}>
      <div className={WRAP}>
        <SectionHead title="title" text="note" />
        <div className="grid grid-cols-(--info-cols-4) gap-5">
          {items.map((_, i) => (
            <Reveal
              // biome-ignore lint/suspicious/noArrayIndexKey: stats have no ids
              key={i}
              delay={stagger(i)}
              className="flex min-h-[240px] flex-col justify-between gap-6 rounded-[4px] p-(--info-card-pad) @max-[810px]/page:min-h-0"
              style={{ background: pick(pastels, i), color: "var(--neutral)" }}
            >
              <EText
                path={`items.${i}.value`}
                as="p"
                effect="count"
                className="t-stat"
              />
              <EText
                path={`items.${i}.text`}
                as="p"
                multiline
                className="t-body"
                style={{ color: "var(--dark-text)" }}
              />
            </Reveal>
          ))}
        </div>
      </div>
    </Section>
  );
}

export const StatsRow = defineBlock(StatsRowView, {
  label: "Stats row",
  fields: [
    { type: "text", key: "title", label: "Heading" },
    { type: "text", key: "note", label: "Text under the heading" },
    {
      type: "list",
      key: "items",
      label: "Stats",
      title: "value",
      fields: [
        { type: "text", key: "value", label: "Value" },
        { type: "text", key: "text", label: "Text", multiline: true },
      ],
      make: () => ({ value: "10", text: "What this number counts." }),
      max: blockListLimits.StatsRow.items,
    },
  ],
});

/* ImageChart -------------------------------------------------------------- */

export type ImageChartProps = {
  image?: { src?: string; alt?: string };
  title?: string;
  icon?: string;
  bars?: { value?: string }[];
};

/** A bar's height from its label: 1.9px per unit, between 48 and 182. */
const barHeight = (value?: string) => {
  const n = Number.parseFloat(value ?? "");
  return Number.isFinite(n) ? Math.max(48, Math.min(182, n * 1.9)) : 120;
};

const barFills = [
  { background: "var(--primary)", color: "var(--off-white)" },
  { background: "var(--mint)", color: "var(--neutral)" },
];

function ImageChartView({ icon = "chart", bars = [] }: ImageChartProps) {
  return (
    <Section className={cx("bg-white", PAD_B)}>
      <div className={WRAP}>
        <div className="relative h-(--info-media-h) overflow-hidden rounded-[8px] bg-(--card)">
          <EImage path="image" reveal="zoom" className="size-full" />
          <Reveal
            delay={0.2}
            className="absolute bottom-(--info-media-inset) left-(--info-media-inset) flex h-[238px] w-(--info-media-card) gap-6 rounded-[8px] bg-white p-6 @max-[810px]/page:gap-3 @max-[810px]/page:p-5"
            style={{ color: "var(--neutral)" }}
          >
            <div className="flex min-w-0 flex-1 flex-col items-start justify-between">
              <EText
                path="title"
                as="p"
                multiline
                className="t-h5 max-w-[200px]"
                style={{ lineHeight: 1.15 }}
              />
              <span className="flex size-14 flex-none items-center justify-center rounded-[4px] bg-(--neutral) text-(--off-white)">
                <FeatureIconView name={icon} size={32} />
              </span>
            </div>
            <div className="flex flex-none items-end gap-3">
              {bars.map((bar, i) => (
                <div
                  // biome-ignore lint/suspicious/noArrayIndexKey: bars have no ids
                  key={i}
                  className="flex w-[85px] items-end justify-center rounded-[4px] pb-2 @max-[810px]/page:w-16"
                  style={{
                    height: barHeight(bar.value),
                    ...(barFills[i % 2] ?? barFills[0]),
                  }}
                >
                  <EText path={`bars.${i}.value`} className="t-h5" />
                </div>
              ))}
            </div>
          </Reveal>
        </div>
      </div>
    </Section>
  );
}

export const ImageChart = defineBlock(ImageChartView, {
  label: "Image with chart",
  fields: [
    imageField("image", "Image"),
    { type: "text", key: "title", label: "Card text", multiline: true },
    { type: "icon", key: "icon", label: "Card icon" },
    {
      type: "list",
      key: "bars",
      label: "Bars (height follows the number)",
      title: "value",
      fields: [{ type: "text", key: "value", label: "Value" }],
      make: () => ({ value: "50%" }),
      max: 2,
    },
  ],
});

/* Careers ----------------------------------------------------------------- */

export type CareersProps = {
  kicker?: string;
  title?: string;
  rows?: { title?: string; area?: string; status?: string; link?: Link }[];
};

function CareersView({ kicker, rows = [] }: CareersProps) {
  const enabled = useEditing();
  return (
    <Section className={PAD_Y} style={{ background: "var(--card)" }}>
      <div className={WRAP}>
        <LabelledHead kicker={kicker} wipe="var(--card)" />
        <ul className="flex flex-col gap-3">
          {rows.map((row, i) => (
            <Reveal
              as="li"
              // biome-ignore lint/suspicious/noArrayIndexKey: rows have no ids
              key={i}
              delay={stagger(i, 0.1)}
              className="flex [flex-direction:var(--info-row-dir)] [align-items:var(--info-row-align)] justify-between gap-6 rounded-[8px] bg-white px-8 py-6 @max-[1280px]/page:px-6 @max-[810px]/page:gap-4 @max-[810px]/page:p-5"
              style={{ color: "var(--neutral)" }}
            >
              <div className="flex min-w-0 flex-col gap-1">
                <p
                  className="t-body flex flex-wrap gap-1"
                  style={{ color: "var(--disable)" }}
                >
                  <EText path={`rows.${i}.area`} />
                  {(enabled || (row.area && row.status)) && (
                    <span aria-hidden="true">-</span>
                  )}
                  <EText path={`rows.${i}.status`} />
                </p>
                <EText path={`rows.${i}.title`} as="h3" className="t-h5" />
              </div>
              <ELink
                path={`rows.${i}.link`}
                variant="dark"
                className="w-(--info-row-button) min-w-[160px] flex-none p-(--pages-btn-pad)"
              />
            </Reveal>
          ))}
        </ul>
      </div>
    </Section>
  );
}

export const Careers = defineBlock(CareersView, {
  label: "List rows",
  fields: [
    { type: "text", key: "kicker", label: "Heading" },
    {
      type: "text",
      key: "title",
      label: "Text under the heading",
      multiline: true,
    },
    {
      type: "list",
      key: "rows",
      label: "Rows",
      title: "title",
      fields: [
        { type: "text", key: "title", label: "Title" },
        { type: "text", key: "area", label: "First detail" },
        { type: "text", key: "status", label: "Second detail" },
        { type: "link", key: "link", label: "Button" },
      ],
      make: () => ({
        title: "New row",
        area: "Detail",
        status: "Detail",
        link: { label: "Discuss", href: "/contact" },
      }),
      max: 10,
    },
  ],
});

/* FeatureGrid ------------------------------------------------------------- */

export type FeatureGridProps = {
  kicker?: string;
  title?: string;
  items?: { icon?: string; title?: string; text?: string }[];
  text?: string;
  primary?: Link;
  secondary?: Link;
};

function FeatureGridView({
  kicker,
  items = [],
  text,
  primary,
  secondary,
}: FeatureGridProps) {
  const enabled = useEditing();
  const cta = enabled || Boolean(text || primary?.label || secondary?.label);
  return (
    <Section
      className={PAD_Y}
      style={{ background: "var(--neutral)", color: "var(--off-white)" }}
    >
      <div className={WRAP}>
        <LabelledHead kicker={kicker} dark />
        <div className="flex flex-wrap justify-center gap-10">
          {items.map((item, i) => (
            <Reveal
              // biome-ignore lint/suspicious/noArrayIndexKey: items have no ids
              key={i}
              delay={stagger(i % 4)}
              className="flex flex-[0_0_var(--info-trust-item)] flex-col items-center text-center"
            >
              <span
                className="flex size-10 flex-none items-center justify-center rounded-[4px]"
                style={{
                  background: pick(tileTones, i),
                  color: "var(--neutral)",
                }}
              >
                <FeatureIconView name={item.icon ?? "layers"} size={24} />
              </span>
              <EText
                path={`items.${i}.title`}
                as="h3"
                className="t-h5 mt-5"
                style={{ color: "var(--off-white)" }}
              />
              <EText
                path={`items.${i}.text`}
                as="p"
                multiline
                className="t-body mt-1 max-w-[275px]"
                style={{ color: "var(--light-text)" }}
              />
            </Reveal>
          ))}
        </div>
        {cta && (
          <Reveal className="mt-(--info-cta-top) flex flex-col items-center rounded-[8px] bg-(--secondary) px-6 py-(--info-cta-pad) text-center">
            <div className="flex w-full max-w-[600px] flex-col items-center gap-6">
              <EText
                path="text"
                as="h3"
                multiline
                className="t-h3"
                style={{ color: "var(--off-white)" }}
              />
              {(enabled || primary?.label || secondary?.label) && (
                <div className="flex w-full max-w-[440px] gap-4 @max-[810px]/page:flex-col @max-[810px]/page:gap-2">
                  <ELink
                    path="primary"
                    variant="accent"
                    className="info-cta-btn"
                  />
                  <ELink
                    path="secondary"
                    variant="outline-light"
                    className="info-cta-btn"
                  />
                </div>
              )}
            </div>
          </Reveal>
        )}
      </div>
    </Section>
  );
}

export const FeatureGrid = defineBlock(FeatureGridView, {
  label: "Feature grid",
  fields: [
    { type: "text", key: "kicker", label: "Heading" },
    {
      type: "text",
      key: "title",
      label: "Text under the heading",
      multiline: true,
    },
    {
      type: "list",
      key: "items",
      label: "Points",
      title: "title",
      fields: [
        { type: "icon", key: "icon", label: "Icon" },
        { type: "text", key: "title", label: "Title" },
        { type: "text", key: "text", label: "Text", multiline: true },
      ],
      make: () => ({
        icon: "layers",
        title: "New point",
        text: "What it does.",
      }),
      max: blockListLimits.FeatureGrid.items,
    },
    { type: "text", key: "text", label: "Call to action", multiline: true },
    { type: "link", key: "primary", label: "Main button" },
    { type: "link", key: "secondary", label: "Second button" },
  ],
});
