/*
 * The about page's own sections, measured from the reference: a row of four
 * counters in a grey frame, a full-width image with a small bar-chart card,
 * the dark list section (the reference's open roles) and a grid of six
 * feature cards under a filling heading.
 */
import { blockListLimits } from "@repo/contracts";
import type { CSSProperties } from "react";
import { EImage, ELink, EText, Line, Reveal } from "../../kit/editable";
import { FeatureIconView } from "../../kit/glyph";
import { defineBlock } from "../../kit/ui";
import {
  cx,
  FillHead,
  Frame,
  imageField,
  PAD_B,
  PAD_T,
  PAD_Y,
  Section,
  WRAP,
} from "./shared";

type Link = { label?: string; href?: string };

/* StatsRow ---------------------------------------------------------------- */

export type StatsRowProps = {
  title?: string;
  note?: string;
  items?: { value?: string; text?: string }[];
  spaced?: boolean;
};

function StatsRowView({ items = [], spaced = false }: StatsRowProps) {
  return (
    <Section className={cx("bg-white", PAD_B, spaced && PAD_T)}>
      <Line />
      <div className={WRAP}>
        <div className="flex items-center justify-between gap-10 pt-[26px] @max-[810px]/page:pt-[17px]">
          <EText path="title" as="h2" className="t-h4" />
          <p
            className="t-sm flex items-center gap-2 text-right @max-[810px]/page:hidden"
            style={{ color: "var(--muted)", letterSpacing: "-0.01em" }}
          >
            <EText path="note" />
            <span
              aria-hidden="true"
              className="size-1.5 flex-none"
              style={{ background: "currentColor" }}
            />
          </p>
        </div>
        <Reveal className="mt-12 @max-[1280px]/page:mt-9 @max-[810px]/page:mt-7">
          <Frame>
            <div className="grid grid-cols-4 gap-[2px] @max-[810px]/page:grid-cols-1">
              {items.map((_, i) => (
                <div
                  // biome-ignore lint/suspicious/noArrayIndexKey: stats have no ids
                  key={i}
                  className="flex h-[218px] flex-col justify-between rounded-[2px] bg-white p-6 @max-[1280px]/page:h-[238px] @max-[810px]/page:h-[218px]"
                >
                  <EText
                    path={`items.${i}.value`}
                    as="p"
                    effect="count"
                    className="t-stat-lg"
                  />
                  <EText
                    path={`items.${i}.text`}
                    as="p"
                    multiline
                    className="t-body max-w-[290px]"
                    style={{ color: "var(--muted)" }}
                  />
                </div>
              ))}
            </div>
          </Frame>
        </Reveal>
      </div>
    </Section>
  );
}

export const StatsRow = defineBlock(StatsRowView, {
  label: "Stats row",
  fields: [
    { type: "text", key: "title", label: "Heading" },
    { type: "text", key: "note", label: "Note" },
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
    { type: "toggle", key: "spaced", label: "Space above" },
  ],
});

/* ImageChart -------------------------------------------------------------- */

export type ImageChartProps = {
  image?: { src?: string; alt?: string };
  title?: string;
  icon?: string;
  bars?: { value?: string }[];
};

/** A bar's height from its label: 1.9px per unit, as the reference. */
const barHeight = (value?: string) => {
  const n = Number.parseFloat(value ?? "");
  return Number.isFinite(n) ? Math.max(48, Math.min(182, n * 1.9)) : 120;
};

function ImageChartView({ icon = "chart", bars = [] }: ImageChartProps) {
  return (
    <Section className="relative overflow-hidden bg-(--deep)">
      <EImage
        path="image"
        reveal="zoom"
        className="h-[900px] w-full @max-[1280px]/page:h-[540px]"
      />
      <Reveal className="absolute bottom-10 left-10 flex h-[238px] w-[436px] gap-6 rounded-[2px] bg-white p-6 @max-[810px]/page:bottom-5 @max-[810px]/page:left-5 @max-[810px]/page:w-[350px] @max-[810px]/page:gap-3">
        <div className="flex min-w-0 flex-1 flex-col justify-between">
          <EText
            path="title"
            as="p"
            multiline
            className="t-h5 max-w-[182px]"
            style={{ color: "var(--ink-2)", lineHeight: 1.15 }}
          />
          <FeatureIconView name={icon} size={40} className="text-(--ink-2)" />
        </div>
        <div className="flex flex-none items-end gap-3">
          {bars.map((bar, i) => (
            <div
              // biome-ignore lint/suspicious/noArrayIndexKey: bars have no ids
              key={i}
              className="flex w-[85px] items-end justify-center rounded-[2px] pb-2 @max-[810px]/page:w-16"
              style={
                {
                  height: barHeight(bar.value),
                  background: i % 2 === 0 ? "var(--lime)" : "var(--deep)",
                  color: i % 2 === 0 ? "var(--ink)" : "#ffffff",
                } as CSSProperties
              }
            >
              <EText path={`bars.${i}.value`} className="t-h4" />
            </div>
          ))}
        </div>
      </Reveal>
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

function CareersView({ rows = [] }: CareersProps) {
  return (
    <Section
      className={cx("text-white", PAD_Y)}
      style={{ background: "var(--deep)" }}
    >
      <div className={cx(WRAP, "@max-[810px]/page:px-4")}>
        <FillHead dark layout="stacked" />
        <Reveal className="mt-16 @max-[1280px]/page:mt-12 @max-[810px]/page:mt-10">
          <Frame dark>
            <ul className="flex flex-col gap-[2px]">
              {rows.map((_, i) => (
                <li
                  // biome-ignore lint/suspicious/noArrayIndexKey: rows have no ids
                  key={i}
                  className="flex min-h-[90px] items-center rounded-[2px] px-8 py-5 @max-[810px]/page:flex-col @max-[810px]/page:items-stretch @max-[810px]/page:gap-3 @max-[810px]/page:px-5"
                  style={{ background: "var(--deep)" }}
                >
                  <EText
                    path={`rows.${i}.title`}
                    as="h3"
                    className="t-h4 w-[641px] flex-none @max-[1280px]/page:w-[429px] @max-[810px]/page:w-auto"
                  />
                  <div
                    className="t-sm ml-2.5 flex gap-6 @max-[810px]/page:ml-0"
                    style={{ color: "var(--fog)", letterSpacing: "-0.01em" }}
                  >
                    <EText
                      path={`rows.${i}.area`}
                      className="w-[142px] @max-[1280px]/page:w-[89px] @max-[810px]/page:w-[145px]"
                    />
                    <EText
                      path={`rows.${i}.status`}
                      className="w-[142px] @max-[1280px]/page:w-[89px] @max-[810px]/page:w-[145px]"
                    />
                  </div>
                  <ELink
                    path={`rows.${i}.link`}
                    variant="outline-light"
                    arrow={false}
                    className="ml-auto pages-btn-phone @max-[810px]/page:ml-0 @max-[810px]/page:justify-center"
                  />
                </li>
              ))}
            </ul>
          </Frame>
        </Reveal>
      </div>
    </Section>
  );
}

export const Careers = defineBlock(CareersView, {
  label: "List rows (dark)",
  fields: [
    { type: "text", key: "kicker", label: "Label" },
    { type: "text", key: "title", label: "Heading", multiline: true },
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

function FeatureGridView({ items = [] }: FeatureGridProps) {
  return (
    <Section className={cx("bg-white", PAD_Y)}>
      <div className={WRAP}>
        <FillHead layout="split" />
        <Reveal className="mt-16 @max-[1280px]/page:mt-12 @max-[810px]/page:mt-10">
          <Frame>
            <div className="grid grid-cols-3 gap-[2px] @max-[1280px]/page:grid-cols-2 @max-[810px]/page:grid-cols-1">
              {items.map((item, i) => (
                <div
                  // biome-ignore lint/suspicious/noArrayIndexKey: cards have no ids
                  key={i}
                  className="flex min-h-[223px] flex-col rounded-[2px] bg-white p-8 @max-[1280px]/page:min-h-[202px] @max-[1280px]/page:p-6 @max-[810px]/page:min-h-0"
                >
                  <span
                    className="flex size-14 items-center justify-center rounded-[2px]"
                    style={{ background: "var(--line-soft)" }}
                  >
                    <FeatureIconView name={item.icon ?? "layers"} size={24} />
                  </span>
                  <EText
                    path={`items.${i}.title`}
                    as="h3"
                    className="t-h5 mt-6"
                  />
                  <EText
                    path={`items.${i}.text`}
                    as="p"
                    multiline
                    className="t-body mt-3"
                    style={{ color: "var(--muted)" }}
                  />
                </div>
              ))}
            </div>
          </Frame>
        </Reveal>
        <Reveal className="mx-auto mt-[42px] flex max-w-[640px] flex-col items-center gap-6 text-center @max-[810px]/page:mt-8">
          <EText
            path="text"
            as="p"
            multiline
            className="t-lg"
            style={{ color: "var(--muted)" }}
          />
          <div className="flex flex-wrap justify-center gap-4 @max-[810px]/page:flex-col @max-[810px]/page:items-center @max-[810px]/page:gap-3">
            <ELink path="primary" variant="dark" />
            <ELink path="secondary" variant="outline-dark" arrow={false} />
          </div>
        </Reveal>
      </div>
    </Section>
  );
}

export const FeatureGrid = defineBlock(FeatureGridView, {
  label: "Feature grid",
  fields: [
    { type: "text", key: "kicker", label: "Label" },
    { type: "text", key: "title", label: "Heading", multiline: true },
    {
      type: "list",
      key: "items",
      label: "Cards",
      title: "title",
      fields: [
        { type: "icon", key: "icon", label: "Icon" },
        { type: "text", key: "title", label: "Title" },
        { type: "text", key: "text", label: "Text", multiline: true },
      ],
      make: () => ({
        icon: "layers",
        title: "New card",
        text: "What it does.",
      }),
      max: blockListLimits.FeatureGrid.items,
    },
    { type: "text", key: "text", label: "Text below", multiline: true },
    { type: "link", key: "primary", label: "Main button" },
    { type: "link", key: "secondary", label: "Second button" },
  ],
});
