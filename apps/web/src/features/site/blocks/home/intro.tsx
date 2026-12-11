/*
 * IntroStatement and FeatureTabs, in the reference's language.
 * IntroStatement: a "• Label" over a centred Tanker statement that wipes in,
 * then a lead, a line and two buttons rising in together.
 * FeatureTabs: a centred heading over a row of grey tabs (a pastel icon tile
 * and a line each; the open one near-black, an orange line filling along its
 * foot) that take turns on their own above a rounded image carrying a
 * checklist ticker, two stat cards or a bar chart. Below 992px each tab sits
 * above its image.
 */
import { Check } from "lucide-react";
import type { CSSProperties } from "react";
import { SectionHead } from "../../kit/brand";
import { EImage, ELink, EText, Reveal, useEditing } from "../../kit/editable";
import { FeatureIconView } from "../../kit/glyph";
import { Ticker } from "../../kit/motion";
import { Block, defineBlock } from "../../kit/ui";
import {
  checksField,
  kickerField,
  RollNumber,
  textField,
  titleField,
  useRotation,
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
    <Block className="home-intro">
      <div className="site-wrap home-intro-wrap">
        <EText
          path="title"
          as="h2"
          multiline
          effect="fill"
          fill={{ from: "var(--fog)", to: "var(--ink)" }}
          className="home-intro-title t-h1"
        />
        <div className="home-intro-row">
          <EText
            path="kicker"
            as="p"
            placeholder="Label"
            className="home-intro-kicker site-kicker t-body"
          />
          <Reveal className="home-intro-body">
            <EText
              path="lead"
              as="p"
              multiline
              className="home-intro-lead t-h6"
            />
            <EText
              path="text"
              as="p"
              multiline
              className="home-intro-text t-body"
            />
            <div className="home-intro-actions">
              <ELink path="primary" variant="dark" className="home-intro-btn" />
              <ELink
                path="secondary"
                variant="outline-dark"
                className="home-intro-btn"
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
    kickerField,
    titleField,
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
  title?: string;
  /** A line under the heading. */
  text?: string;
  tabs?: FeatureTab[];
  checks?: { text?: string }[];
  stats?: { value?: string; text?: string }[];
  chartTitle?: string;
  chartIcon?: string;
  bars?: { value?: string; level?: number }[];
};

const TAB_MS = 6000;

// The reference's trust icons, in its order: pink, green, lilac, orange.
const tabTones = [
  "var(--pink)",
  "var(--leaf)",
  "var(--lilac)",
  "var(--primary)",
];

function TabIcon({ icon, i }: { icon?: string; i: number }) {
  return (
    <span
      className="home-tabs-icon"
      style={{ background: tabTones[i % tabTones.length] }}
    >
      <FeatureIconView name={icon ?? "layers"} size={24} />
    </span>
  );
}

function Checklist({ checks }: { checks: { text?: string }[] }) {
  const items = checks.map((check, i) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: checklist points have no ids
    <div key={i} className="home-tabs-check-row">
      <span className="home-tabs-check">
        <span className="home-tabs-check-icon">
          <Check size={16} strokeWidth={2.25} aria-hidden="true" />
        </span>
        <span className="t-sm">{check.text}</span>
      </span>
    </div>
  ));
  return (
    <div className="home-tabs-checks home-tabs-over">
      <Ticker vertical speed={39} className="h-full">
        {items}
      </Ticker>
    </div>
  );
}

function Stats({ stats }: { stats: FeatureTabsProps["stats"] }) {
  return (
    <div className="home-tabs-stats home-tabs-over">
      {(stats ?? []).slice(0, 2).map((_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: stats have no ids
        <div key={i} className="home-tabs-stat">
          <RollNumber
            path={`stats.${i}.value`}
            className="home-tabs-stat-num t-stat-lg"
          />
          <EText
            path={`stats.${i}.text`}
            as="p"
            multiline
            className="home-tabs-stat-text t-body"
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
    <div className="home-tabs-chart home-tabs-over">
      <div className="home-tabs-chart-info">
        <EText
          path="chartTitle"
          as="p"
          multiline
          className="home-tabs-chart-title t-h6"
        />
        <TabIcon icon={icon} i={0} />
      </div>
      <div className="home-tabs-chart-bars">
        {(bars ?? []).slice(0, 2).map((bar, i) => (
          <Reveal
            // biome-ignore lint/suspicious/noArrayIndexKey: bars have no ids
            key={i}
            y={40}
            delay={i * 0.15}
            className="home-tabs-chart-bar"
            style={{
              height: `${Math.max(20, Math.min(100, bar.level ?? 100))}%`,
            }}
          >
            <EText path={`bars.${i}.value`} className="t-h5" />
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
    <div className={`home-tabs-media ${className ?? ""}`} style={style}>
      <EImage
        path={`tabs.${i}.image`}
        style={{ position: "absolute", inset: 0 }}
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
  const editing = useEditing();
  const tabs = props.tabs ?? [];
  const { index, run, auto, select } = useRotation(tabs.length, TAB_MS);
  return (
    <Block className="home-tabs">
      <div className="site-wrap">
        {(editing || props.title) && <SectionHead />}
        {/* From 992px: a row of tabs over one image at a time. */}
        <div className="home-tabs-desk">
          <div
            role="tablist"
            className="home-tabs-list"
            style={
              {
                "--home-tabs-cols": Math.max(1, tabs.length),
              } as CSSProperties
            }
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
                className="home-tabs-tab"
              >
                <TabIcon icon={tab.icon} i={i} />
                <EText
                  path={`tabs.${i}.text`}
                  as="p"
                  multiline
                  className="home-tabs-text t-lg"
                />
                <span aria-hidden="true" className="home-tabs-track">
                  {i === index && (
                    <span
                      key={run}
                      data-run={auto || undefined}
                      className="home-progress home-tabs-bar"
                      style={
                        {
                          "--progress-duration": `${TAB_MS}ms`,
                        } as CSSProperties
                      }
                    />
                  )}
                </span>
              </div>
            ))}
          </div>
          <div className="home-tabs-stage">
            {tabs.map((tab, i) => (
              <TabMedia
                // biome-ignore lint/suspicious/noArrayIndexKey: tabs have no ids
                key={i}
                tab={tab}
                i={i}
                props={props}
                className="home-fade home-tabs-panel"
                style={{
                  opacity: i === index ? 1 : 0,
                  pointerEvents: i === index ? undefined : "none",
                }}
              />
            ))}
          </div>
        </div>
        {/* Below 992px: each tab above its image. */}
        <div className="home-tabs-stack">
          {tabs.map((tab, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: tabs have no ids
            <div key={i} className="home-tabs-item">
              <div className="home-tabs-tab home-tabs-tab-static">
                <TabIcon icon={tab.icon} i={i} />
                <EText
                  path={`tabs.${i}.text`}
                  as="p"
                  multiline
                  className="home-tabs-text t-lg"
                />
              </div>
              <TabMedia
                tab={tab}
                i={i}
                props={props}
                className="home-tabs-panel-m"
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
    titleField,
    textField("text", "Line under the heading"),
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
