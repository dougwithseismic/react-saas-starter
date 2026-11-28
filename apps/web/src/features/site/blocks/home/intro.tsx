/*
 * The reference's "Top Features", in two blocks: IntroStatement (the 64px
 * statement that fills with colour as it scrolls, a label and a lead with
 * buttons) and FeatureTabs (three tabs that take turns on their own, each
 * with a progress line, over a large image carrying a checklist ticker, two
 * stat cards or a bar chart). On tablets and phones the tabs stack, each
 * above its image.
 */
import { Check } from "lucide-react";
import type { CSSProperties } from "react";
import { EImage, ELink, EText, Reveal } from "../../kit/editable";
import { FeatureIconView } from "../../kit/glyph";
import { Ticker } from "../../kit/motion";
import { Block, defineBlock } from "../../kit/ui";
import {
  checksField,
  FillHeading,
  HomeKicker,
  kickerField,
  textField,
  titleField,
  useRotation,
  WRAP,
} from "./shared";

/* ------------------------------------------------------------------ */

export type IntroStatementProps = {
  title?: string;
  kicker?: string;
  lead?: string;
  text?: string;
  primary?: { label?: string; href?: string };
  secondary?: { label?: string; href?: string };
};

function IntroStatementView(_: IntroStatementProps) {
  return (
    <Block className="bg-white" style={{ color: "var(--ink)" }}>
      <div
        className={`${WRAP} flex flex-col gap-[72px] pt-[132px] @max-[1280px]/page:gap-14 @max-[1280px]/page:pt-24 @max-[810px]/page:gap-10 @max-[810px]/page:pt-16`}
      >
        <FillHeading
          path="title"
          className="max-w-[952px] @max-[1280px]/page:max-w-[796px]"
        />
        <div className="grid grid-cols-2 @max-[810px]/page:grid-cols-1 @max-[810px]/page:gap-3">
          <HomeKicker path="kicker" className="self-start" />
          <Reveal className="flex flex-col gap-6 @max-[1280px]/page:gap-5 @max-[810px]/page:gap-4">
            <EText
              path="lead"
              as="p"
              multiline
              className="font-medium text-[20px] leading-[1.2] tracking-[-0.02em] @max-[1280px]/page:text-[18px] @max-[810px]/page:leading-[1.3]"
              style={{ fontFamily: "var(--font-display)", color: "var(--ink)" }}
            />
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
          </Reveal>
        </div>
      </div>
    </Block>
  );
}

export const IntroStatement = defineBlock(IntroStatementView, {
  label: "Intro statement",
  fields: [
    titleField,
    kickerField,
    textField("lead", "Lead"),
    textField(),
    { type: "link", key: "primary", label: "Main button" },
    { type: "link", key: "secondary", label: "Second button" },
  ],
});

/* ------------------------------------------------------------------ */

export type FeatureTabOverlay = "checklist" | "stats" | "chart" | "none";
export type FeatureTab = {
  icon?: string;
  text?: string;
  image?: { src?: string; alt?: string };
  overlay?: FeatureTabOverlay;
};
export type FeatureTabsProps = {
  tabs?: FeatureTab[];
  checks?: { text?: string }[];
  stats?: { value?: string; text?: string }[];
  chartTitle?: string;
  chartIcon?: string;
  bars?: { value?: string; level?: number }[];
};

const TAB_MS = 6000;

function Checklist({ checks }: { checks: { text?: string }[] }) {
  const items = checks.map((check, i) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: checklist points have no ids
    <div key={i} className="flex pb-3">
      <span className="inline-flex h-11 items-center gap-2 rounded-full bg-white py-1.5 pr-5 pl-1.5">
        <span
          className="grid size-8 place-items-center rounded-full"
          style={{ background: "var(--lime)", color: "var(--ink)" }}
        >
          <Check size={16} strokeWidth={2.25} aria-hidden="true" />
        </span>
        <span
          className="t-sm whitespace-nowrap"
          style={{ color: "var(--ink)" }}
        >
          {check.text}
        </span>
      </span>
    </div>
  ));
  return (
    <div className="home-ticker-mask absolute bottom-3 left-3 h-[238px] w-[436px] overflow-hidden @max-[810px]/page:hidden">
      <Ticker vertical speed={39} className="h-full">
        {items}
      </Ticker>
    </div>
  );
}

function Stats({ stats }: { stats: FeatureTabsProps["stats"] }) {
  return (
    <div className="absolute bottom-3 left-3 flex gap-3 @max-[810px]/page:hidden">
      {(stats ?? []).slice(0, 2).map((_, i) => (
        <div
          // biome-ignore lint/suspicious/noArrayIndexKey: stats have no ids
          key={i}
          className="flex h-[238px] w-[212px] flex-col justify-between rounded-[2px] p-6"
          style={{ background: i === 0 ? "#fff" : "var(--lime)" }}
        >
          <EText
            path={`stats.${i}.value`}
            effect="count"
            className="t-stat-lg"
            style={{ color: "var(--ink)" }}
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
  );
}

function Chart({
  icon = "chart",
  bars = [],
}: {
  icon?: string;
  bars: FeatureTabsProps["bars"];
}) {
  return (
    <div className="absolute bottom-3 left-3 flex h-[238px] w-[436px] gap-6 rounded-[2px] bg-white p-6 @max-[810px]/page:hidden">
      <div className="flex w-[182px] flex-none flex-col justify-between">
        <EText
          path="chartTitle"
          as="p"
          multiline
          className="font-medium text-[20px] leading-[1.1] tracking-[-0.05em]"
          style={{ fontFamily: "var(--font-display)", color: "#0f3d3a" }}
        />
        <FeatureIconView name={icon} size={40} />
      </div>
      <div className="flex flex-1 items-end gap-3">
        {(bars ?? []).slice(0, 2).map((bar, i) => (
          <Reveal
            // biome-ignore lint/suspicious/noArrayIndexKey: bars have no ids
            key={i}
            y={40}
            delay={i * 0.15}
            className="flex flex-1 items-end justify-center rounded-[2px] pb-2"
            style={{
              height: `${Math.max(20, Math.min(100, bar.level ?? 100))}%`,
              background: i === 0 ? "var(--lime)" : "var(--deep)",
              color: i === 0 ? "var(--ink)" : "#fff",
            }}
          >
            <EText
              path={`bars.${i}.value`}
              className="font-medium text-[22px] leading-[1.2] tracking-[-0.04em]"
              style={{ fontFamily: "var(--font-display)" }}
            />
          </Reveal>
        ))}
      </div>
    </div>
  );
}

function TabMedia({
  tab,
  i,
  props,
  className,
  style,
}: {
  tab: FeatureTab;
  i: number;
  props: FeatureTabsProps;
  className?: string;
  style?: CSSProperties;
}) {
  const overlay = tab.overlay ?? "none";
  return (
    <div
      className={`relative overflow-hidden rounded-[2px] ${className ?? ""}`}
      style={style}
    >
      <EImage
        path={`tabs.${i}.image`}
        style={{ position: "absolute", inset: 0 }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            overlay === "checklist"
              ? "rgba(0, 28, 33, 0.15)"
              : "rgba(0, 0, 0, 0.3)",
        }}
      />
      {overlay === "checklist" && <Checklist checks={props.checks ?? []} />}
      {overlay === "stats" && <Stats stats={props.stats} />}
      {overlay === "chart" && (
        <Chart icon={props.chartIcon} bars={props.bars} />
      )}
    </div>
  );
}

function FeatureTabsView(props: FeatureTabsProps) {
  const tabs = props.tabs ?? [];
  const { index, run, auto, select } = useRotation(tabs.length, TAB_MS);
  return (
    <Block className="bg-white">
      <div
        className={`${WRAP} pt-[104px] @max-[1280px]/page:pt-[72px] @max-[810px]/page:pt-10`}
      >
        {/* Desktop: a row of tabs over one image at a time. */}
        <div
          className="flex flex-col gap-[2px] rounded-[4px] p-[2px] @max-[1280px]/page:hidden"
          style={{ background: "var(--line)" }}
        >
          <div
            role="tablist"
            className="grid gap-[2px]"
            style={{
              gridTemplateColumns: `repeat(${Math.max(1, tabs.length)}, minmax(0, 1fr))`,
            }}
          >
            {tabs.map((tab, i) => (
              <div
                // biome-ignore lint/suspicious/noArrayIndexKey: tabs have no ids
                key={i}
                role="tab"
                tabIndex={0}
                aria-selected={i === index}
                onClick={() => select(i)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") select(i);
                }}
                className="relative flex cursor-pointer flex-col gap-8 rounded-[2px] bg-white p-8"
                style={{ color: "var(--ink)" }}
              >
                <FeatureIconView name={tab.icon ?? "layers"} size={40} />
                <EText
                  path={`tabs.${i}.text`}
                  as="p"
                  multiline
                  className="t-lg transition-opacity duration-500"
                  style={{
                    color: "var(--muted)",
                    opacity: i === index ? 1 : 0.4,
                  }}
                />
                <span className="absolute right-8 bottom-0 left-8 h-[2px] overflow-hidden">
                  {i === index && (
                    <span
                      key={run}
                      data-run={auto || undefined}
                      className="home-progress absolute inset-0"
                      style={
                        {
                          background: "var(--ink-2)",
                          "--progress-duration": `${TAB_MS}ms`,
                        } as CSSProperties
                      }
                    />
                  )}
                </span>
              </div>
            ))}
          </div>
          <div className="grid">
            {tabs.map((tab, i) => (
              <TabMedia
                // biome-ignore lint/suspicious/noArrayIndexKey: tabs have no ids
                key={i}
                tab={tab}
                i={i}
                props={props}
                className="home-fade h-[718px] [grid-area:1/1]"
                style={{
                  opacity: i === index ? 1 : 0,
                  pointerEvents: i === index ? undefined : "none",
                }}
              />
            ))}
          </div>
        </div>
        {/* Tablet and phone: each tab above its image. */}
        <div
          className="hidden flex-col gap-[2px] rounded-[4px] p-[2px] @max-[1280px]/page:flex"
          style={{ background: "var(--line)" }}
        >
          {tabs.map((tab, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: tabs have no ids
            <div key={i} className="flex flex-col gap-[2px]">
              <div
                className="flex flex-col gap-5 rounded-[2px] bg-white p-6"
                style={{ color: "var(--ink)" }}
              >
                <FeatureIconView name={tab.icon ?? "layers"} size={40} />
                <EText
                  path={`tabs.${i}.text`}
                  as="p"
                  multiline
                  className="t-lg max-w-[500px] @max-[810px]/page:text-[16px]"
                  style={{ color: "var(--muted)" }}
                />
              </div>
              <TabMedia
                tab={tab}
                i={i}
                props={props}
                className="h-[484px] @max-[810px]/page:h-[400px]"
              />
            </div>
          ))}
        </div>
      </div>
    </Block>
  );
}

export const FeatureTabs = defineBlock(FeatureTabsView, {
  label: "Feature tabs",
  fields: [
    {
      type: "list",
      key: "tabs",
      label: "Tabs",
      title: "text",
      fields: [
        { type: "icon", key: "icon", label: "Icon" },
        textField(),
        { type: "image", key: "image", label: "Image" },
        {
          type: "choice",
          key: "overlay",
          label: "On the image",
          options: [
            ["none", "Nothing"],
            ["checklist", "Checklist"],
            ["stats", "Two stats"],
            ["chart", "Bar chart"],
          ],
        },
      ],
      make: () => ({
        icon: "layers",
        text: "A sentence about this feature.",
        image: { src: "/site/tabs.webp", alt: "" },
        overlay: "none",
      }),
      max: 4,
    },
    checksField("checks", "Checklist"),
    {
      type: "list",
      key: "stats",
      label: "Stats",
      title: "value",
      fields: [{ type: "text", key: "value", label: "Figure" }, textField()],
      make: () => ({ value: "10", text: "What the figure counts." }),
      max: 2,
    },
    textField("chartTitle", "Chart title"),
    { type: "icon", key: "chartIcon", label: "Chart icon" },
    {
      type: "list",
      key: "bars",
      label: "Chart bars",
      title: "value",
      fields: [
        { type: "text", key: "value", label: "Figure" },
        { type: "number", key: "level", label: "Height %", min: 20, max: 100 },
      ],
      make: () => ({ value: "10", level: 60 }),
      max: 2,
    },
  ],
});
