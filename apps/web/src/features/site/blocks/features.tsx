/*
 * The blocks that sell the features (PRD 91), each feature with its demo
 * clip by key (kit/feature-clip.tsx). The template fills them from the
 * feature catalogue (packages/contracts/src/feature-catalogue.ts); after
 * that they're a page's own props, edited in place like any section.
 *
 * - FeatureClip: one clip under a heading, for a page about one feature.
 *   Until the clip is published visitors see nothing at all, not even the
 *   heading; the editor shows where it goes.
 * - FeatureBand: a group of features on the home page. Lead features are
 *   large cards with the clip playing in them; the rest are tiles whose
 *   clip plays in place on hover and opens full screen from Watch.
 * - FeatureSections: the features page, a card per feature with its clip,
 *   points and docs, each at its own anchor (/features#forms).
 *
 * A clip that isn't published leaves no box and no gap: the page's media
 * manifest says so on the server, so nothing moves when it hydrates.
 */
import { blockListLimits, clipOptions } from "@repo/contracts";
import { ArrowUpRight, Check } from "lucide-react";
import { type CSSProperties, useEffect } from "react";
import { arrivedRestored } from "../../../lib/arrival";
import { type Tone as Pastel, tones } from "../kit/brand";
import {
  ELink,
  EText,
  Reveal,
  SiteLink,
  useBlockProp,
  useEditing,
} from "../kit/editable";
import { ClipPeek, ClipPlayer, useDemoClip } from "../kit/feature-clip";
import type { Field } from "../kit/fields";
import { FeatureIconView } from "../kit/glyph";
import { defineBlock } from "../kit/ui";
import { Section } from "./pages/shared";
import { MarketingHead } from "./solutions";
import "./marketing.css";
import "./features.css";

type Link = { label?: string; href?: string };
type Tone = "light" | "dark";

const toneField: Field = {
  type: "choice",
  key: "tone",
  label: "Background",
  options: [
    ["light", "Light"],
    ["dark", "Dark"],
  ],
};
const clipField = (key = "demo"): Field => ({
  type: "choice",
  key,
  label: "Demo clip",
  options: clipOptions,
});
const anchorField: Field = { type: "text", key: "anchor", label: "Anchor id" };
const headFields: Field[] = [
  { type: "text", key: "kicker", label: "Label" },
  { type: "text", key: "title", label: "Heading", multiline: true },
  { type: "text", key: "text", label: "Text", multiline: true },
];

/** The cards' fills, turn by turn. */
const pastels: Pastel[] = ["sky", "mint", "peach", "lemon", "rose", "lilac"];
const pastel = (index: number): CSSProperties => ({
  background: `var(--${pastels[index % pastels.length] ?? "sky"})`,
});
const tileTone = (index: number): CSSProperties => ({
  background: `var(--${tones[(index * 3) % tones.length] ?? "sky"})`,
});

/** A feature's name, linked to its page when it has one. */
function FeatureName({
  path,
  href,
  as,
  className,
}: {
  path: string;
  href?: string;
  as: "h3" | "h4";
  className: string;
}) {
  const Tag = as;
  if (!href) return <EText path={path} as={as} className={className} />;
  return (
    <Tag className={className}>
      <SiteLink href={href} className="fb-name-link">
        <EText path={path} placeholder="Feature" />
      </SiteLink>
    </Tag>
  );
}

// ---------------------------------------------------------------- Clip

export type FeatureClipProps = {
  kicker?: string;
  title?: string;
  text?: string;
  /** The clip's key (a feature's, or "montage"). */
  demo?: string;
  tone?: Tone;
};

function FeatureClipView({ demo = "", tone, text }: FeatureClipProps) {
  const editing = useEditing();
  const clip = useDemoClip(demo || undefined);
  const [title] = useBlockProp<string>("title");
  // Nothing at all until there's a clip to show: no heading over a gap.
  if (!editing && !clip.published) return null;
  const dark = tone === "dark";
  return (
    <Section
      className={`mk-section fc-section ${dark ? "fx-dark" : "fx-light"}`}
    >
      <div className="site-wrap">
        <MarketingHead
          dark={dark}
          wipe={dark ? "var(--neutral)" : "#fff"}
          text={text || editing ? "text" : false}
        />
        <Reveal kind="grow" className="fc-stage">
          {demo ? (
            <ClipPlayer
              demo={demo}
              title={title?.replace(/\n/g, " ")}
              editing={editing}
              sizes="(min-width: 1280px) 1120px, 100vw"
              until="Visitors don't see this section until it's published."
            />
          ) : (
            <div className="fc-frame" data-empty>
              <p className="fc-hint-title">Choose a demo clip in the panel.</p>
            </div>
          )}
        </Reveal>
      </div>
    </Section>
  );
}

export const FeatureClip = defineBlock(FeatureClipView, {
  label: "Feature clip",
  fields: [...headFields, clipField(), toneField],
});

// ---------------------------------------------------------------- Band

export type FeatureBandItem = {
  name?: string;
  text?: string;
  icon?: string;
  demo?: string;
  /** The feature's page, or its place on the features page. */
  href?: string;
  docs?: Link;
  /** A large card, its clip playing in it. */
  lead?: boolean;
};

export type FeatureBandProps = {
  anchor?: string;
  kicker?: string;
  title?: string;
  text?: string;
  tone?: Tone;
  items?: FeatureBandItem[];
};

function FeatureBandView({ anchor, tone, items = [] }: FeatureBandProps) {
  const editing = useEditing();
  const dark = tone === "dark";
  const indexed = items.map((item, index) => ({ item, index }));
  const leads = indexed.filter(({ item }) => item.lead);
  const tiles = indexed.filter(({ item }) => !item.lead);
  return (
    <Section
      id={anchor}
      className={`mk-section fb ${dark ? "fx-dark" : "fx-light"}`}
    >
      <div className="site-wrap">
        <MarketingHead dark={dark} wipe={dark ? "var(--neutral)" : "#fff"} />
        {leads.length > 0 && (
          <ul className="fb-leads" data-count={leads.length}>
            {leads.map(({ item, index }, turn) => (
              <Reveal
                as="li"
                key={index}
                delay={0.1 * (turn % 2)}
                className="fb-lead"
                style={pastel(index)}
              >
                {item.demo && (
                  <ClipPlayer
                    demo={item.demo}
                    title={item.name}
                    editing={editing}
                    className="fb-lead-clip"
                    sizes="(min-width: 992px) 600px, 100vw"
                  />
                )}
                <div className="fb-lead-body">
                  <span aria-hidden="true" className="mk-icon">
                    <FeatureIconView name={item.icon || "layers"} size={28} />
                  </span>
                  <FeatureName
                    path={`items.${index}.name`}
                    href={item.href}
                    as="h3"
                    className="t-h4 fb-lead-name"
                  />
                  <EText
                    path={`items.${index}.text`}
                    as="p"
                    multiline
                    className="t-lg fb-lead-text"
                  />
                  <div className="fb-links">
                    {item.href && (
                      <SiteLink href={item.href} className="fb-more">
                        Learn more
                        <ArrowUpRight
                          aria-hidden="true"
                          size={16}
                          className="fb-arrow"
                        />
                      </SiteLink>
                    )}
                    <ELink path={`items.${index}.docs`} className="fb-docs" />
                  </div>
                </div>
              </Reveal>
            ))}
          </ul>
        )}
        {tiles.length > 0 && (
          <ul className="fb-tiles">
            {tiles.map(({ item, index }, turn) => (
              <Reveal
                as="li"
                key={index}
                delay={0.06 * (turn % 3)}
                className="fb-tile"
              >
                <div className="fb-tile-inner" data-peek-tile>
                  {item.demo && (
                    <ClipPeek
                      demo={item.demo}
                      title={item.name ?? ""}
                      editing={editing}
                    />
                  )}
                  <div className="fb-tile-head">
                    <span
                      aria-hidden="true"
                      className="mk-tile"
                      style={tileTone(index)}
                    >
                      <FeatureIconView name={item.icon || "layers"} size={22} />
                    </span>
                    <FeatureName
                      path={`items.${index}.name`}
                      href={item.href}
                      as="h3"
                      className="t-h6 fb-tile-name"
                    />
                  </div>
                  <EText
                    path={`items.${index}.text`}
                    as="p"
                    multiline
                    className="t-body fb-tile-text"
                  />
                  <ELink path={`items.${index}.docs`} className="fb-docs" />
                </div>
              </Reveal>
            ))}
          </ul>
        )}
      </div>
    </Section>
  );
}

const featureItemFields: Field[] = [
  { type: "text", key: "name", label: "Name" },
  { type: "text", key: "text", label: "Line", multiline: true },
  { type: "icon", key: "icon", label: "Icon" },
  clipField(),
  { type: "href", key: "href", label: "Name links to" },
  { type: "link", key: "docs", label: "Docs link" },
];

export const FeatureBand = defineBlock(FeatureBandView, {
  label: "Feature band",
  fields: [
    anchorField,
    ...headFields,
    toneField,
    {
      type: "list",
      key: "items",
      label: "Features",
      title: "name",
      fields: [
        ...featureItemFields,
        {
          type: "toggle",
          key: "lead",
          label: "Large card",
          labels: ["Large", "Tile"],
        },
      ],
      make: () => ({
        name: "A feature",
        text: "What it does, in a line.",
        icon: "layers",
        demo: "",
        docs: { label: "Docs", href: "/docs" },
      }),
      max: blockListLimits.FeatureBand.items,
    },
  ],
});

// ---------------------------------------------------------------- Sections

export type FeatureSectionsItem = {
  /** Its anchor on the page: /features#<key>. */
  key?: string;
  name?: string;
  text?: string;
  icon?: string;
  demo?: string;
  points?: { text?: string }[];
  docs?: Link;
  /** The feature's own page, when it has one. */
  page?: Link;
};

export type FeatureSectionsProps = {
  anchor?: string;
  kicker?: string;
  title?: string;
  text?: string;
  tone?: Tone;
  items?: FeatureSectionsItem[];
};

/** What ends the wait for fonts: the visitor moving the page themselves. */
const ownMoves = ["wheel", "touchstart", "keydown", "pointerdown"] as const;
/** How long a link to a card waits for the web fonts before landing anyway. */
const fontsWait = 10_000;

/**
 * A link to a card (/features#webhooks) lands below the header. The router
 * scrolls to it as soon as the page renders, often before the web fonts
 * arrive; when they do, the cards above reflow shorter, and Safari's scroll
 * anchoring can leave the card under the header. So once the fonts the
 * page asked for are in, the card lands again, unless the visitor has
 * moved the page by then. Back, Forward and a reload put the page where
 * the visitor left it, so it stays there.
 */
export function useLandAfterFonts(keys: string[], editing: boolean) {
  const wanted = keys.join(" ");
  useEffect(() => {
    const id = decodeURIComponent(window.location.hash.slice(1));
    if (editing || !id || !wanted.split(" ").includes(id)) return;
    if (arrivedRestored()) return;
    let frame = 0;
    const stop = () => {
      cancelAnimationFrame(frame);
      for (const type of ownMoves) removeEventListener(type, stop);
    };
    for (const type of ownMoves)
      addEventListener(type, stop, { passive: true });
    // Safari resolves `document.fonts.ready` while fonts are still loading,
    // so this reads the set's status each frame instead. It starts on the
    // second frame, once the page has been laid out and asked for its fonts.
    const until = performance.now() + fontsWait;
    let frames = 0;
    const wait = () => {
      frames += 1;
      const done =
        document.fonts.status === "loaded" || performance.now() > until;
      if (frames > 1 && done) {
        document.getElementById(id)?.scrollIntoView();
        stop();
      } else frame = requestAnimationFrame(wait);
    };
    frame = requestAnimationFrame(wait);
    return stop;
  }, [wanted, editing]);
}

function FeatureSectionsView({
  anchor,
  kicker,
  tone,
  items = [],
}: FeatureSectionsProps) {
  const editing = useEditing();
  const dark = tone === "dark";
  const named = items.filter((item) => item.key && item.name);
  useLandAfterFonts(
    named.map((item) => item.key ?? ""),
    editing,
  );
  return (
    <Section
      id={anchor}
      className={`mk-section fs ${dark ? "fx-dark" : "fx-light"}`}
    >
      <div className="site-wrap">
        <MarketingHead dark={dark} wipe={dark ? "var(--neutral)" : "#fff"}>
          {named.length > 1 && (
            <nav
              className="fs-index"
              aria-label={kicker ? `${kicker} features` : "Features"}
            >
              {named.map((item) => (
                <SiteLink
                  key={item.key}
                  href={`#${item.key}`}
                  className="fs-chip"
                >
                  {item.name}
                </SiteLink>
              ))}
            </nav>
          )}
        </MarketingHead>
        <div className="fs-list">
          {items.map((item, index) => (
            <Reveal
              as="article"
              key={item.key || index}
              // A fade, not a rise: a link to /features#forms lands on the
              // card where it will stay.
              kind="fade"
              delay={0.08 * (index % 2)}
              className="fs-item"
            >
              {/* The anchor: the card's own id would be Reveal's to own. */}
              <span id={item.key || undefined} className="fs-anchor" />
              {item.demo && (
                <ClipPlayer
                  demo={item.demo}
                  title={item.name}
                  editing={editing}
                  className="fs-clip"
                  sizes="(min-width: 992px) 600px, 100vw"
                />
              )}
              <div className="fs-body">
                <div className="fs-head">
                  <span aria-hidden="true" className="mk-icon">
                    <FeatureIconView name={item.icon || "layers"} size={28} />
                  </span>
                  <EText
                    path={`items.${index}.name`}
                    as="h3"
                    className="t-h4 fs-name"
                  />
                </div>
                <EText
                  path={`items.${index}.text`}
                  as="p"
                  multiline
                  className="t-lg fs-text"
                />
                {(item.points?.length ?? 0) > 0 && (
                  <ul className="fs-points">
                    {item.points?.map((_, point) => (
                      // biome-ignore lint/suspicious/noArrayIndexKey: points have no ids
                      <li key={point}>
                        <span aria-hidden="true" className="fs-check">
                          <Check size={13} strokeWidth={3} />
                        </span>
                        <EText
                          path={`items.${index}.points.${point}.text`}
                          multiline
                          className="t-body"
                        />
                      </li>
                    ))}
                  </ul>
                )}
                <div className="fs-links">
                  <ELink
                    path={`items.${index}.docs`}
                    variant={dark ? "outline-light" : "outline-dark"}
                    className="fs-btn"
                  />
                  <ELink
                    path={`items.${index}.page`}
                    className="fb-more"
                    arrow={false}
                  />
                </div>
              </div>
            </Reveal>
          ))}
        </div>
      </div>
    </Section>
  );
}

export const FeatureSections = defineBlock(FeatureSectionsView, {
  label: "Feature sections",
  fields: [
    anchorField,
    ...headFields,
    toneField,
    {
      type: "list",
      key: "items",
      label: "Features",
      title: "name",
      fields: [
        { type: "text", key: "key", label: "Anchor id" },
        { type: "text", key: "name", label: "Name" },
        { type: "text", key: "text", label: "Line", multiline: true },
        { type: "icon", key: "icon", label: "Icon" },
        clipField(),
        {
          type: "list",
          key: "points",
          label: "Points",
          title: "text",
          fields: [
            { type: "text", key: "text", label: "Point", multiline: true },
          ],
          make: () => ({ text: "What it does for you." }),
          max: 5,
        },
        { type: "link", key: "docs", label: "Docs link" },
        { type: "link", key: "page", label: "Page link" },
      ],
      make: () => ({
        key: "feature",
        name: "A feature",
        text: "What it does, in a line.",
        icon: "layers",
        demo: "",
        points: [{ text: "What it does for you." }],
        docs: { label: "Read the docs", href: "/docs" },
      }),
      max: blockListLimits.FeatureSections.items,
    },
  ],
});
