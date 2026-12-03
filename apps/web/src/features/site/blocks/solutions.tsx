/*
 * Use-case and integration pages (PRD 55), in the reference's inner-page
 * language: the dark hero with the facts under a dashed rule, the services
 * page's pastel "what this includes" grid, the how-it-works steps (a rail
 * that fills as you scroll, each step brightening as it is reached) with the
 * docs under them, and case-study cards that link the pages together. They
 * stay whole in the editor (no preset) and edit in place. DemoSteps is a
 * HowTo and SolutionCards an ItemList in the page's structured data
 * (solutionStructuredData in packages/contracts).
 */
import { blockListLimits } from "@repo/contracts";
import { ArrowUpRight } from "lucide-react";
import { type ReactNode, useEffect, useRef } from "react";
import { type Tone, toneField, toneOf, Wipe } from "../kit/brand";
import {
  EImage,
  ELink,
  EText,
  getPath,
  Reveal,
  SiteLink,
  useBlockProp,
  useEditing,
} from "../kit/editable";
import type { Field } from "../kit/fields";
import { FeatureIconView } from "../kit/glyph";
import { prefersReducedMotion, useStill } from "../kit/motion";
import { defineBlock, Kicker } from "../kit/ui";
import { HeroBadge, Section } from "./pages/shared";
import "./marketing.css";

type Link = { label?: string; href?: string };
const iconField = (key = "icon", label = "Icon"): Field => ({
  type: "icon",
  key,
  label,
});
const tone = (name: Tone) => ({ background: `var(--${name})` });

/**
 * A section's centred head: an optional label, the heading a band of the
 * section's colour wipes off, and a line of text. `children` go under it.
 */
export function MarketingHead({
  kicker = "kicker",
  title = "title",
  text = "text",
  dark = false,
  wipe,
  children,
}: {
  kicker?: string | false;
  title?: string;
  text?: string | false;
  dark?: boolean;
  /** The section's background, for the wipe. */
  wipe?: string;
  children?: ReactNode;
}) {
  return (
    <div className="mk-head">
      {kicker && <Kicker path={kicker} tone={dark ? "light" : "dark"} />}
      <Wipe wipe={wipe ?? (dark ? "var(--neutral)" : "#fff")}>
        <EText
          path={title}
          as="h2"
          multiline
          className="t-h2"
          style={{ color: dark ? "var(--off-white)" : "var(--neutral)" }}
        />
      </Wipe>
      {text && (
        <EText
          path={text}
          as="p"
          multiline
          className="t-lg mk-head-text"
          style={dark ? { color: "var(--light-text)" } : undefined}
        />
      )}
      {children}
    </div>
  );
}

// ---------------------------------------------------------------- Hero

export type SolutionHeroProps = {
  /** The page's name in the breadcrumb. */
  label?: string;
  /** The breadcrumb's link back to the index. */
  parent?: Link;
  title?: string;
  text?: string;
  cta?: Link;
  docs?: Link;
  icon?: string;
  /** An integration's second icon, shown beside the first. */
  partnerIcon?: string;
  cardTitle?: string;
  facts?: { label?: string; value?: string }[];
};

function SolutionHeroView({
  label,
  parent,
  icon,
  partnerIcon,
  facts = [],
}: SolutionHeroProps) {
  const editing = useEditing();
  const crumbs = editing || Boolean(label || parent?.label);
  return (
    <Section className="pages-hero">
      <div className="site-wrap">
        <div className="mk-hero-wrap site-appear site-appear-grow">
          {crumbs && (
            <nav aria-label="Breadcrumb" className="mk-crumbs">
              <ELink path="parent" />
              {(editing || (parent?.label && label)) && (
                <span aria-hidden="true" className="mk-crumbs-dot" />
              )}
              <EText path="label" placeholder="This page" />
            </nav>
          )}
          <div className="mk-hero-title">
            <EText path="title" as="h1" multiline className="t-hero" />
            <HeroBadge />
          </div>
          <EText path="text" as="p" multiline className="t-lg mk-hero-text" />
          <div className="mk-hero-actions">
            <ELink path="cta" variant="accent" className="pages-hero-btn" />
            <ELink
              path="docs"
              variant="outline-light"
              className="pages-hero-btn"
            />
          </div>
          {(facts.length > 0 || editing) && (
            <div className="mk-hero-facts w-full">
              <div className="mk-rule">
                <span className="mk-hero-facts-head">
                  <span className="mk-tile" style={tone("pink")}>
                    <FeatureIconView name={icon || "layers"} size={24} />
                  </span>
                  {(partnerIcon || editing) && (
                    <span className="mk-tile" style={tone("leaf")}>
                      <FeatureIconView name={partnerIcon || "card"} size={24} />
                    </span>
                  )}
                  <EText
                    path="cardTitle"
                    className="t-h6"
                    placeholder="At a glance"
                  />
                </span>
              </div>
              <dl className="mk-facts">
                {facts.map((_, i) => (
                  <Reveal
                    // biome-ignore lint/suspicious/noArrayIndexKey: facts have no ids
                    key={i}
                    delay={0.1 * i}
                    className="mk-fact"
                  >
                    <EText path={`facts.${i}.label`} as="dt" className="t-h5" />
                    <EText
                      path={`facts.${i}.value`}
                      as="dd"
                      multiline
                      className="t-body"
                    />
                  </Reveal>
                ))}
              </dl>
            </div>
          )}
        </div>
      </div>
    </Section>
  );
}

export const SolutionHero = defineBlock(SolutionHeroView, {
  label: "Use case opening",
  fields: [
    { type: "link", key: "parent", label: "Breadcrumb link" },
    { type: "text", key: "label", label: "Breadcrumb name" },
    { type: "text", key: "title", label: "Heading", multiline: true },
    { type: "text", key: "text", label: "Text", multiline: true },
    { type: "link", key: "cta", label: "Button" },
    { type: "link", key: "docs", label: "Second button" },
    iconField(),
    iconField("partnerIcon", "Second icon (integrations)"),
    { type: "text", key: "cardTitle", label: "Facts heading" },
    {
      type: "list",
      key: "facts",
      label: "Facts",
      title: "label",
      fields: [
        { type: "text", key: "label", label: "Label" },
        { type: "text", key: "value", label: "Value", multiline: true },
      ],
      make: () => ({ label: "Where it lives", value: "Admin → Pages" }),
      max: 6,
    },
  ],
});

// ---------------------------------------------------------------- Points

export type SolutionPointsProps = {
  kicker?: string;
  title?: string;
  text?: string;
  items?: { icon?: string; title?: string; text?: string; tone?: Tone }[];
};

/** The includes grid's fills, in the reference's order. */
const includeTones: Tone[] = [
  "sky",
  "apricot",
  "rose",
  "lemon",
  "mint",
  "peach",
];

function SolutionPointsView({ items = [] }: SolutionPointsProps) {
  return (
    <Section className="mk-section bg-white">
      <div className="site-wrap">
        <MarketingHead />
        <ul className="mk-includes" data-count={items.length}>
          {items.map((item, i) => (
            <Reveal
              as="li"
              // biome-ignore lint/suspicious/noArrayIndexKey: points have no ids
              key={i}
              delay={0.1 * (i % 3)}
              className="mk-include"
              style={tone(
                toneOf(
                  item.tone,
                  includeTones[i % includeTones.length] ?? "sky",
                ),
              )}
            >
              <span aria-hidden="true" className="mk-icon">
                <FeatureIconView name={item.icon ?? "layers"} size={32} />
              </span>
              <div className="mk-include-text">
                <EText path={`items.${i}.title`} as="h3" className="t-h5" />
                <EText
                  path={`items.${i}.text`}
                  as="p"
                  multiline
                  className="t-lg"
                />
              </div>
            </Reveal>
          ))}
        </ul>
      </div>
    </Section>
  );
}

export const SolutionPoints = defineBlock(SolutionPointsView, {
  label: "Use case points",
  fields: [
    { type: "text", key: "kicker", label: "Label" },
    { type: "text", key: "title", label: "Heading", multiline: true },
    { type: "text", key: "text", label: "Text", multiline: true },
    {
      type: "list",
      key: "items",
      label: "Points",
      title: "title",
      fields: [
        iconField(),
        { type: "text", key: "title", label: "Heading" },
        { type: "text", key: "text", label: "Text", multiline: true },
        toneField(),
      ],
      make: () => ({
        icon: "layers",
        title: "A point",
        text: "Why it matters.",
      }),
      max: blockListLimits.SolutionPoints.items,
    },
  ],
});

// ---------------------------------------------------------------- Demo steps

export type DemoStepsProps = {
  kicker?: string;
  title?: string;
  text?: string;
  cta?: Link;
  /**
   * A second button beside the first, shown only when it's set: a
   * feature's "Try it here" (PRD 106) on its page (PRD 104).
   */
  cta2?: Link;
  note?: string;
  docsTitle?: string;
  docs?: Link[];
  steps?: { title?: string; text?: string; icon?: string }[];
};

/** The steps' discs, in the reference's order, and icons for steps without one. */
const stepTones: Tone[] = ["pink", "leaf", "cyan", "apricot", "lilac"];
const stepIcons = ["rocket", "flask", "chart", "sparkles", "zap", "layers"];

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

/**
 * The reference's "Step Scroll Animation": over the middle of the list's
 * time in view (15% to 75%), each rail fills in turn and the next step
 * brightens from 10% as its rail fills. Smoothed a little, like the
 * reference's. Off in the editor, in a still preview and with reduced
 * motion, where every step shows in full.
 */
function useStepScroll(count: number) {
  const ref = useRef<HTMLOListElement | null>(null);
  const editing = useEditing();
  const still = useStill();
  useEffect(() => {
    const list = ref.current;
    if (!list || editing || still || count < 2 || prefersReducedMotion())
      return;
    const dashes = [...list.querySelectorAll<HTMLElement>("[data-step-dash]")];
    const cards = [...list.querySelectorAll<HTMLElement>("[data-step-card]")];
    const stops = Array.from(
      { length: count },
      (_, k) => 0.15 + (0.6 * k) / (count - 1),
    );
    const between = (p: number, from = 0, to = 1) =>
      clamp01((p - from) / Math.max(0.0001, to - from));
    const paint = (p: number) => {
      dashes.forEach((dash, k) => {
        dash.style.transform = `scaleY(${between(p, stops[k], stops[k + 1])})`;
      });
      cards.forEach((card, k) => {
        if (k === 0) return;
        const shown = between(p, stops[k - 1], stops[k]);
        card.style.opacity = String(0.1 + 0.9 * shown);
      });
    };
    const goal = () => {
      const box = list.getBoundingClientRect();
      const height = window.innerHeight;
      return clamp01((height - box.top) / (height + box.height));
    };
    let shown = goal();
    let frame = 0;
    const tick = () => {
      const target = goal();
      shown += (target - shown) * 0.18;
      if (Math.abs(target - shown) < 0.0005) shown = target;
      paint(shown);
      frame = shown === target ? 0 : requestAnimationFrame(tick);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(tick);
    };
    paint(shown);
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      for (const dash of dashes) dash.style.transform = "";
      for (const card of cards) card.style.opacity = "";
    };
  }, [count, editing, still]);
  return ref;
}

function DocLink({ index }: { index: number }) {
  const editing = useEditing();
  const [link] = useBlockProp<Link>(`docs.${index}`);
  if (!editing && !link?.label) return null;
  return (
    <SiteLink href={link?.href ?? ""} className="mk-doc">
      <EText path={`docs.${index}.label`} className="t-lg" placeholder="Doc" />
      <ArrowUpRight
        aria-hidden="true"
        size={20}
        strokeWidth={1.75}
        className="mk-arrow"
      />
    </SiteLink>
  );
}

function DemoStepsView({
  cta,
  cta2,
  note,
  docs = [],
  steps = [],
}: DemoStepsProps) {
  const list = useStepScroll(steps.length);
  const editing = useEditing();
  // A page with nothing to try (a feature with no Try it) has no buttons,
  // and no gap where they'd be.
  const buttons = editing || !!cta?.label || !!cta2?.label;
  return (
    <Section id="demo" className="mk-section bg-white">
      <div className="site-wrap">
        <MarketingHead>
          {(buttons || note) && (
            <div className="mt-8 flex flex-col items-center gap-3 @max-[767px]/page:w-full">
              {buttons && (
                <div className="mk-demo-actions">
                  <ELink
                    path="cta"
                    variant="accent"
                    className="pages-hero-btn"
                  />
                  {cta2?.label && (
                    <ELink
                      path="cta2"
                      variant="outline-dark"
                      className="pages-hero-btn"
                    />
                  )}
                </div>
              )}
              <EText
                path="note"
                as="p"
                multiline
                className="t-body max-w-[520px]"
                style={{ color: "var(--disable)" }}
              />
            </div>
          )}
        </MarketingHead>

        <ol ref={list} className="mk-steps">
          {steps.map((step, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: steps have no ids
            <li key={i} className="mk-step">
              <div className="mk-step-rail">
                <span
                  aria-hidden="true"
                  className="mk-step-icon"
                  style={tone(stepTones[i % stepTones.length] ?? "pink")}
                >
                  <FeatureIconView
                    name={
                      step.icon || (stepIcons[i % stepIcons.length] ?? "layers")
                    }
                    size={48}
                  />
                </span>
                {i < steps.length - 1 && (
                  <span aria-hidden="true" className="mk-step-line">
                    <span data-step-dash="" className="mk-step-dash" />
                  </span>
                )}
              </div>
              <div data-step-card="" className="mk-step-card">
                <p className="t-h6 mk-step-label">
                  Step {String(i + 1).padStart(2, "0")}
                </p>
                <EText path={`steps.${i}.title`} as="h3" className="t-h3" />
                <EText
                  path={`steps.${i}.text`}
                  as="p"
                  multiline
                  className="t-lg"
                />
              </div>
            </li>
          ))}
        </ol>

        {(docs.length > 0 || editing) && (
          <Reveal className="mk-docs">
            <EText
              path="docsTitle"
              as="h3"
              className="t-h5 mb-4"
              placeholder="Read the docs"
            />
            {docs.map((_, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: links have no ids
              <DocLink key={i} index={i} />
            ))}
          </Reveal>
        )}
      </div>
    </Section>
  );
}

export const DemoSteps = defineBlock(DemoStepsView, {
  label: "Try it in the demo",
  fields: [
    { type: "text", key: "kicker", label: "Label" },
    { type: "text", key: "title", label: "Heading", multiline: true },
    { type: "text", key: "text", label: "Text", multiline: true },
    { type: "link", key: "cta", label: "Button" },
    { type: "link", key: "cta2", label: "Second button" },
    { type: "text", key: "note", label: "Note", multiline: true },
    {
      type: "list",
      key: "steps",
      label: "Steps",
      title: "title",
      fields: [
        { type: "text", key: "title", label: "Step" },
        { type: "text", key: "text", label: "Text", multiline: true },
        iconField(),
      ],
      make: () => ({ title: "Open a screen", text: "What to look at there." }),
      max: 8,
    },
    { type: "text", key: "docsTitle", label: "Docs heading" },
    {
      type: "list",
      key: "docs",
      label: "Docs",
      title: "label",
      fields: [
        { type: "text", key: "label", label: "Label" },
        { type: "href", key: "href", label: "Link to" },
      ],
      make: () => ({ label: "A doc", href: "/docs" }),
      max: 5,
    },
  ],
});

// ---------------------------------------------------------------- Cards

export type SolutionCardsProps = {
  kicker?: string;
  title?: string;
  text?: string;
  cards?: {
    label?: string;
    icon?: string;
    title?: string;
    text?: string;
    link?: Link;
    image?: { src?: string; alt?: string };
    tone?: Tone;
  }[];
};

const cardTones: Tone[] = ["sky", "apricot", "rose", "lemon", "mint", "peach"];

function SolutionCard({ index }: { index: number }) {
  const [card] = useBlockProp<NonNullable<SolutionCardsProps["cards"]>[number]>(
    `cards.${index}`,
  );
  const href = String(getPath(card, "link.href") ?? "");
  const fill = toneOf(card?.tone, cardTones[index % cardTones.length] ?? "sky");
  return (
    <SiteLink href={href} className="mk-case">
      <span className="mk-case-media" style={tone(fill)}>
        {card?.image?.src ? (
          <EImage path={`cards.${index}.image`} />
        ) : (
          <span aria-hidden="true" className="mk-icon">
            <FeatureIconView name={card?.icon ?? "layers"} size={48} />
          </span>
        )}
        <EText
          path={`cards.${index}.label`}
          className="t-h6 mk-case-label"
          placeholder="Label"
        />
      </span>
      <span className="mk-case-text">
        <EText path={`cards.${index}.title`} as="h3" className="t-h4" />
        <EText
          path={`cards.${index}.text`}
          as="p"
          multiline
          className="t-body"
        />
        <span className="mk-case-more t-h6">
          <EText path={`cards.${index}.link.label`} placeholder="Read more" />
          <ArrowUpRight
            aria-hidden="true"
            size={18}
            strokeWidth={2}
            className="mk-arrow"
          />
        </span>
      </span>
    </SiteLink>
  );
}

function SolutionCardsView({ cards = [] }: SolutionCardsProps) {
  const cols = cards.length % 3 === 0 && cards.length % 2 !== 0 ? 3 : 2;
  return (
    <Section className="mk-section bg-white">
      <div className="site-wrap">
        <MarketingHead />
        <ul className="mk-cases" data-cols={cols}>
          {cards.map((_, i) => (
            <Reveal
              as="li"
              // biome-ignore lint/suspicious/noArrayIndexKey: cards have no ids
              key={i}
              delay={0.1 * (i % cols)}
            >
              <SolutionCard index={i} />
            </Reveal>
          ))}
        </ul>
      </div>
    </Section>
  );
}

export const SolutionCards = defineBlock(SolutionCardsView, {
  label: "Use case cards",
  fields: [
    { type: "text", key: "kicker", label: "Label" },
    { type: "text", key: "title", label: "Heading", multiline: true },
    { type: "text", key: "text", label: "Text", multiline: true },
    {
      type: "list",
      key: "cards",
      label: "Cards",
      title: "title",
      fields: [
        { type: "text", key: "label", label: "Label" },
        iconField(),
        { type: "text", key: "title", label: "Heading" },
        { type: "text", key: "text", label: "Text", multiline: true },
        { type: "link", key: "link", label: "Link" },
        {
          type: "image",
          key: "image",
          label: "Image (instead of the icon)",
          optional: true,
        },
        toneField(),
      ],
      make: () => ({
        label: "Use case",
        icon: "layers",
        title: "A page",
        text: "What it's about.",
        link: { label: "Read more", href: "/" },
      }),
      max: blockListLimits.SolutionCards.cards,
    },
  ],
});
