/*
 * AboutSplit (the reference's "About") and ValueMosaic ("Scroll Section").
 * AboutSplit: an image that drifts as the page scrolls beside a heading,
 * text, buttons and a ruled checklist, over a row of three features split by
 * vertical rules. ValueMosaic: three 900px rows, the first two sticky, so a
 * statement card with two stats, a dark call-out and a second image slide
 * over one another into a mosaic.
 */
import { Check } from "lucide-react";
import { useEffect, useRef } from "react";
import {
  EImage,
  ELink,
  EText,
  Line,
  Reveal,
  useEditing,
} from "../../kit/editable";
import { FeatureIconView } from "../../kit/glyph";
import { prefersReducedMotion } from "../../kit/motion";
import { Block, defineBlock } from "../../kit/ui";
import {
  checksField,
  HomeKicker,
  kickerField,
  PAD_Y,
  textField,
  titleField,
  WRAP,
} from "./shared";

type Link = { label?: string; href?: string };
type Image = { src?: string; alt?: string };

/** Moves an image up by `range` px across the time its frame is on screen. */
function useDrift<T extends HTMLElement>(range: number) {
  const editing = useEditing();
  const ref = useRef<T | null>(null);
  useEffect(() => {
    if (editing || prefersReducedMotion()) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const element = ref.current;
      const box = element?.parentElement?.getBoundingClientRect();
      if (!element || !box) return;
      const view = window.innerHeight;
      const progress = Math.min(
        1,
        Math.max(0, (view - box.top) / (view + box.height)),
      );
      element.style.transform = `translate3d(0, ${(-range * progress).toFixed(2)}px, 0)`;
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      cancelAnimationFrame(frame);
    };
  }, [editing, range]);
  return ref;
}

/* ------------------------------------------------------------------ */

export type AboutSplitProps = {
  image?: Image;
  title?: string;
  text?: string;
  primary?: Link;
  secondary?: Link;
  checks?: { text?: string }[];
  features?: { icon?: string; title?: string; text?: string }[];
};

function AboutSplitView({ checks = [], features = [] }: AboutSplitProps) {
  const drift = useDrift<HTMLDivElement>(24);
  return (
    <Block className="bg-white" style={{ color: "var(--ink)" }}>
      <div
        className={`${WRAP} ${PAD_Y} flex flex-col gap-[104px] @max-[1280px]/page:gap-[72px] @max-[810px]/page:gap-12`}
      >
        <div className="grid grid-cols-[664fr_109fr_587fr] @max-[1280px]/page:grid-cols-[431fr_75fr_431fr] @max-[810px]/page:grid-cols-1 @max-[810px]/page:gap-10">
          <div className="relative min-h-[350px] overflow-hidden @max-[810px]/page:aspect-square">
            <div
              ref={drift}
              className="absolute inset-x-0 top-0 h-[calc(100%+24px)]"
            >
              <EImage path="image" className="size-full" />
            </div>
          </div>
          <div aria-hidden="true" className="@max-[810px]/page:hidden" />
          <div className="flex flex-col gap-16 @max-[1280px]/page:gap-11 @max-[810px]/page:gap-8">
            <div className="flex flex-col gap-8 @max-[1280px]/page:gap-6 @max-[810px]/page:gap-5">
              <EText path="title" as="h2" multiline className="t-h2" />
              <div className="flex flex-col gap-6 @max-[1280px]/page:gap-5 @max-[810px]/page:gap-4">
                <EText
                  path="text"
                  as="p"
                  multiline
                  className="t-lg @max-[810px]/page:text-[16px]"
                  style={{ color: "var(--muted)" }}
                />
                <div className="flex flex-wrap gap-4 @max-[810px]/page:gap-3">
                  <ELink path="primary" variant="dark" className="home-btn" />
                  <ELink
                    path="secondary"
                    variant="outline-dark"
                    className="home-btn"
                  />
                </div>
              </div>
            </div>
            {checks.length > 0 && (
              <ul className="flex flex-col gap-3">
                {checks.map((_, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: checklist points have no ids
                  <li key={i} className="flex flex-col gap-3">
                    {i > 0 && <Line delay={i * 0.1} />}
                    <span className="flex items-center gap-3">
                      <Check
                        size={16}
                        strokeWidth={2.5}
                        aria-hidden="true"
                        className="flex-none p-0.5"
                        style={{ color: "var(--deep)" }}
                      />
                      <EText
                        path={`checks.${i}.text`}
                        className="t-body"
                        style={{ color: "var(--muted)" }}
                      />
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
        {features.length > 0 && (
          <div
            className="grid border-t @max-[810px]/page:!grid-cols-1"
            style={{
              borderColor: "var(--line)",
              gridTemplateColumns: `repeat(${Math.min(4, features.length)}, minmax(0, 1fr))`,
            }}
          >
            {features.map((_, i) => (
              <Reveal
                // biome-ignore lint/suspicious/noArrayIndexKey: features have no ids
                key={i}
                delay={i * 0.1}
                className={[
                  "flex flex-col gap-6 px-8 py-8 @max-[1280px]/page:gap-4 @max-[1280px]/page:px-7 @max-[1280px]/page:py-7 @max-[810px]/page:px-0 @max-[810px]/page:py-5",
                  i === 0
                    ? "pl-0 @max-[1280px]/page:pl-0"
                    : "border-l @max-[810px]/page:border-l-0",
                  "@max-[810px]/page:border-b",
                  i === features.length - 1
                    ? "pr-0 @max-[1280px]/page:pr-0"
                    : "",
                ].join(" ")}
                style={{ borderColor: "var(--line)" }}
              >
                <span
                  className="grid size-14 place-items-center rounded-[2px]"
                  style={{ background: "rgba(219, 223, 223, 0.25)" }}
                >
                  <FeatureIconView
                    name={features[i]?.icon ?? "layers"}
                    size={24}
                  />
                </span>
                <div className="flex flex-col gap-3 @max-[1280px]/page:gap-2.5">
                  <EText
                    path={`features.${i}.title`}
                    as="h3"
                    className="t-h5"
                  />
                  <EText
                    path={`features.${i}.text`}
                    as="p"
                    multiline
                    className="t-body"
                    style={{ color: "var(--muted)" }}
                  />
                </div>
              </Reveal>
            ))}
          </div>
        )}
      </div>
    </Block>
  );
}

export const AboutSplit = defineBlock(AboutSplitView, {
  label: "About split",
  fields: [
    { type: "image", key: "image", label: "Image" },
    titleField,
    textField(),
    { type: "link", key: "primary", label: "Main button" },
    { type: "link", key: "secondary", label: "Second button" },
    checksField(),
    {
      type: "list",
      key: "features",
      label: "Features",
      title: "title",
      fields: [
        { type: "icon", key: "icon", label: "Icon" },
        { type: "text", key: "title", label: "Title" },
        textField(),
      ],
      make: () => ({
        icon: "layers",
        title: "New feature",
        text: "What it does.",
      }),
      max: 4,
    },
  ],
});

/* ------------------------------------------------------------------ */

export type ValueMosaicProps = {
  kicker?: string;
  title?: string;
  stats?: { value?: string; text?: string }[];
  image?: Image;
  icon?: string;
  statement?: string;
  cta?: Link;
  image2?: Image;
};

const ROW =
  "grid h-[900px] grid-cols-2 @max-[810px]/page:h-auto @max-[810px]/page:grid-cols-1";
const CELL_PAD = "p-24 @max-[1280px]/page:px-8 @max-[1280px]/page:py-14";

function ValueMosaicView({ stats = [], icon = "handshake" }: ValueMosaicProps) {
  return (
    <Block className="bg-white" style={{ color: "var(--ink)" }}>
      <div className="mx-auto max-w-[1920px] px-10 @max-[1280px]/page:px-0">
        {/* Row 1: statement and stats, beside an image. */}
        <div
          className={`${ROW} sticky top-0 @max-[810px]/page:static`}
          style={{ background: "var(--paper)" }}
        >
          <div
            className={`${CELL_PAD} flex flex-col justify-between gap-10 @max-[810px]/page:h-[376px] @max-[810px]/page:gap-1.5 @max-[810px]/page:px-5 @max-[810px]/page:py-8`}
          >
            <div className="flex flex-col gap-3 @max-[1280px]/page:gap-2">
              <HomeKicker path="kicker" />
              <EText path="title" as="h2" multiline className="t-h2" />
            </div>
            <div
              className="grid grid-cols-2 gap-[2px] rounded-[4px] px-[2px] pt-[2px] pb-3 @max-[1280px]/page:grid-cols-1 @max-[810px]/page:grid-cols-2 @max-[810px]/page:pb-2"
              style={{ background: "var(--deep)" }}
            >
              {stats.slice(0, 2).map((_, i) => (
                <div
                  // biome-ignore lint/suspicious/noArrayIndexKey: stats have no ids
                  key={i}
                  className="flex h-[238px] flex-col justify-between rounded-[2px] bg-white p-6 @max-[1280px]/page:h-[218px] @max-[810px]/page:h-[163px] @max-[810px]/page:p-2.5"
                >
                  <EText
                    path={`stats.${i}.value`}
                    effect="count"
                    className="t-stat-lg @max-[810px]/page:!text-[36px]"
                  />
                  <EText
                    path={`stats.${i}.text`}
                    as="p"
                    multiline
                    className="t-body"
                    style={{ color: "var(--muted)" }}
                  />
                </div>
              ))}
            </div>
          </div>
          <EImage path="image" className="h-full @max-[810px]/page:h-[376px]" />
        </div>
        {/* Row 2: an empty half, so row 1's statement stays in view, and a dark call-out. */}
        <div className={`${ROW} sticky top-0 @max-[810px]/page:static`}>
          <div aria-hidden="true" className="@max-[810px]/page:hidden" />
          <div
            className={`${CELL_PAD} flex flex-col items-center justify-center gap-10 text-center @max-[1280px]/page:gap-6 @max-[810px]/page:h-[376px] @max-[810px]/page:gap-5 @max-[810px]/page:px-8 @max-[810px]/page:py-16`}
            style={{ background: "var(--deep)" }}
          >
            <span style={{ color: "var(--muted)" }}>
              <FeatureIconView name={icon} size={72} />
            </span>
            <div className="flex flex-col items-center gap-7 @max-[1280px]/page:gap-5 @max-[810px]/page:gap-4">
              <EText
                path="statement"
                as="p"
                multiline
                className="t-h3"
                style={{ color: "var(--lime)" }}
              />
              <ELink path="cta" variant="light" className="home-btn" />
            </div>
          </div>
        </div>
        {/* Row 3: a second image under the statement; the call-out stays beside it. */}
        <div className={`${ROW} relative`}>
          <EImage
            path="image2"
            className="h-full @max-[810px]/page:h-[376px]"
          />
          <div aria-hidden="true" className="@max-[810px]/page:hidden" />
        </div>
      </div>
    </Block>
  );
}

export const ValueMosaic = defineBlock(ValueMosaicView, {
  label: "Value mosaic",
  fields: [
    kickerField,
    titleField,
    {
      type: "list",
      key: "stats",
      label: "Stats",
      title: "value",
      fields: [{ type: "text", key: "value", label: "Figure" }, textField()],
      make: () => ({ value: "10", text: "What the figure counts." }),
      max: 2,
    },
    { type: "image", key: "image", label: "Image" },
    { type: "icon", key: "icon", label: "Call-out icon" },
    textField("statement", "Call-out"),
    { type: "link", key: "cta", label: "Call-out button" },
    { type: "image", key: "image2", label: "Second image" },
  ],
});
