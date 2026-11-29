/*
 * ImageCallout (the reference's "CTA"), Testimonials and LogoWall (the two
 * halves of its "Testimonials" section). ImageCallout: a full-bleed image
 * that settles from 1.2x with a lime card and a dark button bar in its lower
 * right corner. Testimonials: a title with arrows, a large quote mark and a
 * 36px quote that appears letter by letter, with its source below.
 * LogoWall: a ruled heading over a 5-column grid of text marks with a
 * corner label, a description on hover, and a dark call-to-action cell.
 */
import { blockListLimits } from "@repo/contracts";
import { useState } from "react";
import {
  EImage,
  ELink,
  EText,
  Line,
  type LinkValue,
  Reveal,
  SiteLink,
  useBlockProp,
  useEditing,
} from "../../kit/editable";
import { ButtonArrow, FeatureIconView, Glyph } from "../../kit/glyph";
import { Block, defineBlock } from "../../kit/ui";
import {
  HomeKicker,
  type Tone,
  textField,
  titleField,
  toneField,
  toneOf,
  WRAP,
} from "./shared";

type Link = { label?: string; href?: string };
type Image = { src?: string; alt?: string };

/* ------------------------------------------------------------------ */

export type ImageCalloutProps = {
  image?: Image;
  icons?: { icon?: string }[];
  title?: string;
  text?: string;
  cta?: Link;
};

function ImageCalloutView({ icons = [] }: ImageCalloutProps) {
  const editing = useEditing();
  const [cta] = useBlockProp<LinkValue>("cta");
  return (
    <Block
      className="relative overflow-hidden bg-white"
      style={{ color: "var(--ink)" }}
    >
      <div className="absolute inset-0 @max-[810px]/page:bottom-auto @max-[810px]/page:h-[440px]">
        <EImage path="image" reveal="zoom" className="size-full" />
      </div>
      <div className="relative flex h-[800px] items-end justify-end pr-10 @max-[1280px]/page:h-[680px] @max-[1280px]/page:pr-8 @max-[810px]/page:h-auto @max-[810px]/page:px-5 @max-[810px]/page:pt-[165px]">
        <Reveal
          className="flex w-[384px] flex-col @max-[1280px]/page:w-[312px] @max-[810px]/page:w-full"
          style={{ background: "var(--ink-2)" }}
        >
          <div
            className="flex flex-col gap-4 p-10 @max-[1280px]/page:p-8 @max-[810px]/page:p-6"
            style={{ background: "var(--lime)" }}
          >
            {icons.length > 0 && (
              <div className="flex h-10">
                {icons.slice(0, 5).map((item, i) => (
                  <Reveal
                    // biome-ignore lint/suspicious/noArrayIndexKey: icons have no ids
                    key={i}
                    x={-24 * i}
                    y={0}
                    delay={0.2}
                    className="grid size-10 flex-none place-items-center rounded-full"
                    style={{
                      marginLeft: i === 0 ? 0 : -16,
                      background: "var(--ink-2)",
                      color: "var(--lime)",
                      boxShadow: "0 0 0 2px var(--lime)",
                      zIndex: icons.length - i,
                    }}
                  >
                    <FeatureIconView name={item.icon ?? "layers"} size={18} />
                  </Reveal>
                ))}
              </div>
            )}
            <EText path="title" as="h2" multiline className="t-h4" />
            <EText
              path="text"
              as="p"
              multiline
              className="t-body"
              style={{ color: "var(--ink)" }}
            />
          </div>
          <SiteLink
            href={cta?.href ?? ""}
            data-variant="dark"
            className="site-btn t-btn flex h-[60px] w-full items-center justify-center gap-3 rounded-none px-7"
          >
            <EText path="cta.label" placeholder="Button" />
            {(editing || cta?.label) && <ButtonArrow />}
          </SiteLink>
        </Reveal>
      </div>
    </Block>
  );
}

export const ImageCallout = defineBlock(ImageCalloutView, {
  label: "Image call-out",
  fields: [
    { type: "image", key: "image", label: "Image" },
    {
      type: "list",
      key: "icons",
      label: "Icons",
      fields: [{ type: "icon", key: "icon", label: "Icon" }],
      make: () => ({ icon: "layers" }),
      max: 5,
    },
    titleField,
    textField(),
    { type: "link", key: "cta", label: "Button" },
  ],
});

/* ------------------------------------------------------------------ */

export type TestimonialItem = {
  quote?: string;
  question?: string;
  source?: string;
  icon?: string;
};
export type TestimonialsProps = {
  tone?: Tone;
  title?: string;
  text?: string;
  items?: TestimonialItem[];
};

function TestimonialsView({ tone = "light", items = [] }: TestimonialsProps) {
  const t = toneOf(tone);
  const dark = tone === "dark";
  const [index, setIndex] = useState(0);
  const count = items.length;
  const current = count ? Math.min(index, count - 1) : 0;
  const step = (by: number) =>
    setIndex((current + by + count) % Math.max(1, count));
  const arrow = dark ? "#fff" : "var(--ink-2)";
  return (
    <Block style={{ background: t.bg, color: t.text }}>
      <div
        className={`${WRAP} grid grid-cols-[340fr_340fr_680fr] pt-[72px] pb-[120px] @max-[1280px]/page:grid-cols-[287fr_75fr_574fr] @max-[1280px]/page:pb-[72px] @max-[810px]/page:grid-cols-1 @max-[810px]/page:gap-[50px] @max-[810px]/page:pt-16 @max-[810px]/page:pb-12`}
      >
        <div className="flex flex-col justify-between gap-3">
          <div className="flex flex-col gap-3">
            <EText path="title" as="h2" className="t-h4" />
            <EText
              path="text"
              as="p"
              multiline
              className="t-lg @max-[810px]/page:text-[16px]"
              style={{ color: t.muted }}
            />
          </div>
          {count > 1 && (
            <div className="flex gap-2">
              {[-1, 1].map((by) => (
                <button
                  key={by}
                  type="button"
                  aria-label={by < 0 ? "Previous" : "Next"}
                  onClick={() => step(by)}
                  className="grid size-14 cursor-pointer place-items-center rounded-full transition-opacity hover:opacity-80 @max-[810px]/page:size-11"
                  style={{
                    background: arrow,
                    color: dark ? "var(--ink-2)" : "#fff",
                  }}
                >
                  <Glyph name={by < 0 ? "arrowLeft" : "arrowRight"} size={24} />
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="flex justify-center pt-[7px] @max-[810px]/page:hidden">
          <span style={{ color: dark ? "var(--deep-2)" : "var(--line)" }}>
            <Glyph
              name="quote"
              size={75}
              className="@max-[1280px]/page:size-[60px]"
            />
          </span>
        </div>
        <div className="grid">
          {items.map((_, i) => (
            <div
              // biome-ignore lint/suspicious/noArrayIndexKey: quotes have no ids
              key={i}
              aria-hidden={i !== current}
              className="home-fade flex flex-col justify-between gap-24 [grid-area:1/1] @max-[1280px]/page:gap-[72px] @max-[810px]/page:gap-8"
              style={{
                opacity: i === current ? 1 : 0,
                pointerEvents: i === current ? undefined : "none",
              }}
            >
              {i === current ? (
                <EText
                  key={`q${current}`}
                  path={`items.${i}.quote`}
                  as="blockquote"
                  multiline
                  effect="chars"
                  className="t-h3"
                />
              ) : (
                <EText
                  path={`items.${i}.quote`}
                  as="blockquote"
                  multiline
                  className="t-h3"
                />
              )}
              <div className="flex items-end gap-5 @max-[810px]/page:gap-4">
                <span
                  className="grid size-[120px] flex-none place-items-center rounded-[6px]"
                  style={{ background: "var(--deep)", color: "var(--lime)" }}
                >
                  <FeatureIconView
                    name={items[i]?.icon ?? "layers"}
                    size={40}
                  />
                </span>
                <div className="flex flex-col gap-1">
                  <EText
                    path={`items.${i}.question`}
                    className="t-h6 @max-[810px]/page:text-[18px]"
                    style={{ fontFamily: "var(--font-display)" }}
                  />
                  <EText
                    path={`items.${i}.source`}
                    className="t-sm"
                    style={{ color: t.muted }}
                  />
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </Block>
  );
}

export const Testimonials = defineBlock(TestimonialsView, {
  label: "Testimonials",
  fields: [
    toneField,
    { type: "text", key: "title", label: "Heading" },
    textField(),
    {
      type: "list",
      key: "items",
      label: "Quotes",
      title: "question",
      fields: [
        textField("quote", "Quote"),
        { type: "text", key: "question", label: "Name line" },
        { type: "text", key: "source", label: "Detail line" },
        { type: "icon", key: "icon", label: "Icon" },
      ],
      make: () => ({
        quote: "A short, true statement.",
        question: "A question?",
        source: "Where the answer comes from",
        icon: "layers",
      }),
      max: blockListLimits.Testimonials.items,
    },
  ],
});

/* ------------------------------------------------------------------ */

export type LogoItem = { label?: string; name?: string; text?: string };
export type LogoWallProps = {
  title?: string;
  note?: string;
  items?: LogoItem[];
  ctaText?: string;
  cta?: Link;
  joined?: boolean;
};

function LogoWallView({ items = [], joined = false }: LogoWallProps) {
  return (
    <Block className="bg-white" style={{ color: "var(--ink)" }}>
      <div
        className={`${WRAP} ${joined ? "" : "pt-[132px] @max-[1280px]/page:pt-24 @max-[810px]/page:pt-16"} flex flex-col gap-12 pb-[115px] @max-[1280px]/page:gap-9 @max-[1280px]/page:pb-24 @max-[810px]/page:gap-7 @max-[810px]/page:pb-16`}
      >
        <div className="flex flex-col gap-6">
          <Line />
          <div className="grid grid-cols-2 items-center @max-[810px]/page:grid-cols-1">
            <EText path="title" as="h2" className="t-h4" />
            <HomeKicker
              path="note"
              align="end"
              className="text-[14px] leading-[1.3] @max-[810px]/page:hidden"
            />
          </div>
        </div>
        <div
          className="grid grid-cols-5 gap-[2px] rounded-[4px] px-[2px] pt-[2px] pb-3 @max-[1280px]/page:grid-cols-4 @max-[810px]/page:grid-cols-2 @max-[810px]/page:pb-2"
          style={{ background: "var(--line)" }}
        >
          {items.map((_, i) => (
            <div
              // biome-ignore lint/suspicious/noArrayIndexKey: marks have no ids
              key={i}
              className="home-hover relative flex h-[168px] flex-col items-center justify-center overflow-hidden rounded-[2px] bg-white px-5 py-8 @max-[1280px]/page:h-[127px] @max-[1280px]/page:px-3 @max-[1280px]/page:py-[18px]"
            >
              <EText
                path={`items.${i}.label`}
                className="t-sm absolute top-3 right-3"
                style={{ color: "var(--muted)" }}
              />
              <div className="home-mark flex flex-col items-center gap-2.5 text-center">
                <EText
                  path={`items.${i}.name`}
                  className="font-medium text-[28px] leading-none tracking-[-0.05em] @max-[810px]/page:text-[22px]"
                  style={{
                    fontFamily: "var(--font-display)",
                    color: "var(--ink-2)",
                  }}
                />
                <EText
                  path={`items.${i}.text`}
                  as="p"
                  className="home-mark-text t-sm max-w-[206px] font-medium"
                  style={{ color: "var(--deep)" }}
                />
              </div>
            </div>
          ))}
          <div
            className="relative col-span-2 flex flex-col justify-between gap-[23px] overflow-hidden rounded-[2px] px-8 py-6 @max-[1280px]/page:col-span-4 @max-[1280px]/page:flex-row @max-[1280px]/page:items-center @max-[810px]/page:col-span-2 @max-[810px]/page:flex-col @max-[810px]/page:items-start @max-[810px]/page:px-6"
            style={{ background: "var(--ink)" }}
          >
            <span
              aria-hidden="true"
              className="absolute -right-6 -bottom-16 opacity-90"
              style={{ color: "var(--deep-2)" }}
            >
              <FeatureIconView name="globe" size={228} />
            </span>
            <EText
              path="ctaText"
              as="p"
              multiline
              className="t-h6 relative max-w-[477px] text-white"
              style={{ fontFamily: "var(--font-display)" }}
            />
            <div className="relative">
              <ELink path="cta" variant="light" className="home-btn" />
            </div>
          </div>
        </div>
      </div>
    </Block>
  );
}

export const LogoWall = defineBlock(LogoWallView, {
  label: "Logo wall",
  fields: [
    { type: "text", key: "title", label: "Heading" },
    { type: "text", key: "note", label: "Note" },
    {
      type: "list",
      key: "items",
      label: "Marks",
      title: "name",
      fields: [
        { type: "text", key: "label", label: "Corner label" },
        { type: "text", key: "name", label: "Name" },
        { type: "text", key: "text", label: "On hover" },
      ],
      make: () => ({ label: "Tool", name: "Name", text: "What it does here." }),
      max: blockListLimits.LogoWall.items,
    },
    textField("ctaText", "Closing text"),
    { type: "link", key: "cta", label: "Button" },
    { type: "toggle", key: "joined", label: "Join the section above" },
  ],
});
