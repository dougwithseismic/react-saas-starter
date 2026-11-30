/*
 * The home hero, measured from the reference's marketplace home: the near-black
 * band under the floating header, three dashed half-rings behind a three-line
 * Tanker title (the middle line pink, with the brand mark on its end), a
 * badge for each feature linking to its page, four counters whose digits roll
 * into place, and eight pastel circles holding the product's icons round the
 * rings. A line under the title says what the product is (PRD 91), and
 * under the counters a clip of the whole product plays once it's published
 * (the montage, until the main demo video takes its place); until then
 * visitors see nothing there and the hero keeps its measured height.
 */
import { clipOptions } from "@repo/contracts";
import type { CSSProperties } from "react";
import { toneField, toneOf } from "../../kit/brand";
import { EText, SiteLink, useEditing } from "../../kit/editable";
import { ClipPlayer } from "../../kit/feature-clip";
import type { Field } from "../../kit/fields";
import { FeatureIconView } from "../../kit/glyph";
import { Block, defineBlock } from "../../kit/ui";
import { RollNumber } from "./shared";

type HeroBadge = { label?: string; href?: string; icon?: string };

export type HomeHeroProps = {
  title?: string;
  accent?: string;
  titleEnd?: string;
  /** A line under the title. */
  text?: string;
  /** The clip under the counters, by its key. */
  demo?: string;
  badges?: HeroBadge[];
  stats?: { value?: string; label?: string }[];
  orbit?: { icon?: string; tone?: string }[];
};

const delay = (seconds: number) =>
  ({ "--appear-delay": `${seconds}s` }) as CSSProperties;

// The reference's counters slide in at 0.4s, the last at 0.6s.
const statDelay = (index: number, count: number) =>
  index === count - 1 && count > 1 ? 0.6 : 0.4;

/** The brand mark: an orange disc holding the square from the header's logo. */
function HeroMark() {
  return (
    <span aria-hidden="true" className="home-hero-mark">
      <span />
    </span>
  );
}

const badgeTones = [
  "pink",
  "lemon",
  "leaf",
  "cyan",
  "peach",
  "sky",
  "mint",
  "lilac",
] as const;

/** The features, a badge each, linking to its page. */
function HeroBadges({ badges }: { badges: HeroBadge[] }) {
  if (!badges.length) return null;
  return (
    <nav
      aria-label="Features"
      className="home-hero-badges site-appear"
      style={delay(0.2)}
    >
      <ul>
        {badges.map((badge, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: badges sit by position
          <li key={i}>
            <SiteLink href={badge.href ?? ""} className="home-hero-badge">
              <span
                aria-hidden="true"
                className="home-hero-badge-icon"
                data-tone={badgeTones[i % badgeTones.length]}
              >
                <FeatureIconView name={badge.icon ?? "sparkles"} />
              </span>
              <EText path={`badges.${i}.label`} placeholder="Feature" />
            </SiteLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function HomeHeroView({
  badges = [],
  stats = [],
  orbit = [],
  demo,
}: HomeHeroProps) {
  const editing = useEditing();
  return (
    <Block className="home-hero">
      <div className="site-wrap">
        <div className="home-hero-box">
          <div aria-hidden="true" className="home-hero-orbit">
            {orbit.slice(0, 8).map((item, i) => (
              <span
                // biome-ignore lint/suspicious/noArrayIndexKey: the circles sit by position
                key={i}
                className="home-hero-dot site-appear site-appear-grow"
                data-i={i + 1}
                style={delay((i % 4) * 0.2)}
              >
                <span
                  className="home-hero-dot-inner site-pulse"
                  data-tone={toneOf(item.tone, "pink")}
                >
                  <FeatureIconView name={item.icon ?? "layers"} />
                </span>
              </span>
            ))}
          </div>
          <div className="home-hero-space" />
          <div className="home-hero-wrap">
            <h1 className="home-hero-title t-hero site-appear">
              <EText path="title" className="home-hero-line" />
              <span className="home-hero-line home-hero-accent">
                <EText path="accent" />
                <HeroMark />
              </span>
              <EText path="titleEnd" className="home-hero-line" />
            </h1>
            <EText
              path="text"
              as="p"
              multiline
              className="home-hero-text t-lg site-appear"
              style={delay(0.1)}
            />
            <HeroBadges badges={badges} />
            <div className="home-hero-stats">
              {stats.slice(0, 4).map((_, i) => (
                <div
                  // biome-ignore lint/suspicious/noArrayIndexKey: counters have no ids
                  key={i}
                  className="home-hero-stat site-appear"
                  style={delay(statDelay(i, Math.min(stats.length, 4)))}
                >
                  <RollNumber
                    path={`stats.${i}.value`}
                    className="home-hero-num t-stat-lg"
                  />
                  <span aria-hidden="true" className="home-hero-rule" />
                  <EText
                    path={`stats.${i}.label`}
                    as="p"
                    className="home-hero-label t-lg"
                  />
                </div>
              ))}
            </div>
            {demo && (
              <ClipPlayer
                demo={demo}
                editing={editing}
                className="home-hero-clip"
                sizes="(min-width: 1280px) 1040px, 100vw"
              />
            )}
          </div>
        </div>
      </div>
    </Block>
  );
}

const fields: Field[] = [
  { type: "text", key: "title", label: "First line" },
  { type: "text", key: "accent", label: "Pink line" },
  { type: "text", key: "titleEnd", label: "Last line" },
  { type: "text", key: "text", label: "Line under it", multiline: true },
  { type: "choice", key: "demo", label: "Clip", options: clipOptions },
  {
    type: "list",
    key: "badges",
    label: "Badges",
    title: "label",
    fields: [
      { type: "text", key: "label", label: "Label" },
      { type: "href", key: "href", label: "Link" },
      { type: "icon", key: "icon", label: "Icon" },
    ],
    make: () => ({ label: "New feature", href: "/features", icon: "sparkles" }),
  },
  {
    type: "list",
    key: "stats",
    label: "Counters",
    title: "label",
    fields: [
      { type: "text", key: "value", label: "Number" },
      { type: "text", key: "label", label: "Label" },
    ],
    make: () => ({ value: "10", label: "New counter" }),
    max: 4,
  },
  {
    type: "list",
    key: "orbit",
    label: "Circles",
    title: "icon",
    fields: [
      { type: "icon", key: "icon", label: "Icon" },
      toneField("tone", "Colour"),
    ],
    make: () => ({ icon: "sparkles", tone: "pink" }),
    max: 8,
  },
];

export const HomeHero = defineBlock(HomeHeroView, {
  label: "Home hero",
  fields,
});
