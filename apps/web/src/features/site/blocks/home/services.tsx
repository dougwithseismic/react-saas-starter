/*
 * ServicesGrid (the reference's services page grid) and StatsBars.
 * ServicesGrid: a 3-column grid of pastel cards, each with an icon, a title
 * and text, the whole card a link. StatsBars: the home hero's counters as a
 * section, each figure rolling into place over a rule, a label and a line.
 */
import type { CSSProperties } from "react";
import {
  type Tone as BrandTone,
  toneField as brandToneField,
  toneOf as brandToneOf,
  SectionHead,
  Wipe,
} from "../../kit/brand";
import { EText, Reveal, SiteLink, useEditing } from "../../kit/editable";
import type { Field } from "../../kit/fields";
import { FeatureIconView } from "../../kit/glyph";
import { Block, defineBlock } from "../../kit/ui";
import { RollNumber, type Tone, textField, titleField } from "./shared";

export type ServiceCard = {
  icon?: string;
  title?: string;
  text?: string;
  /** Where the card leads (the whole card is the link). */
  link?: { label?: string; href?: string };
  tone?: string;
};
export type ServicesGridProps = {
  tone?: Tone;
  /** The heading. */
  kicker?: string;
  /** A line under the heading. */
  title?: string;
  cards?: ServiceCard[];
  /** Earlier designs' closing row; not shown. */
  ctaText?: string;
  cta?: { label?: string; href?: string };
  noteValue?: string;
  noteText?: string;
};

/** The reference's card fills, in its order. */
const serviceTones: BrandTone[] = [
  "sky",
  "apricot",
  "rose",
  "lemon",
  "mint",
  "peach",
];

function ServiceCardView({ i, card }: { i: number; card: ServiceCard }) {
  const editing = useEditing();
  const body = (
    <>
      <span className="home-service-icon">
        <FeatureIconView name={card.icon ?? "layers"} size={32} />
      </span>
      <span className="home-service-wrap">
        <EText
          path={`cards.${i}.title`}
          as="h3"
          className="home-service-name t-h5"
        />
        <EText
          path={`cards.${i}.text`}
          as="p"
          multiline
          className="home-service-text t-lg"
        />
      </span>
    </>
  );
  const tone = brandToneOf(
    card.tone,
    serviceTones[i % serviceTones.length] ?? "sky",
  );
  return editing || !card.link?.href ? (
    <div className="home-service-card" data-tone={tone}>
      {body}
    </div>
  ) : (
    <SiteLink
      href={card.link.href}
      className="home-service-card"
      data-tone={tone}
    >
      {body}
    </SiteLink>
  );
}

function ServicesGridView({
  tone = "light",
  title,
  cards = [],
}: ServicesGridProps) {
  const editing = useEditing();
  const dark = tone === "dark";
  return (
    <Block className={dark ? "home-service home-service-dark" : "home-service"}>
      <div className="site-wrap">
        <div className="home-service-head">
          <Wipe wipe={dark ? "var(--neutral)" : "#fff"}>
            <EText
              path="kicker"
              as="h2"
              multiline
              className="home-service-title t-h2"
            />
          </Wipe>
          {(editing || title) && (
            <Reveal delay={0.2}>
              <EText
                path="title"
                as="p"
                multiline
                className="home-service-line t-lg"
              />
            </Reveal>
          )}
        </div>
        <div className="home-service-grid">
          {cards.map((card, i) => (
            <Reveal
              // biome-ignore lint/suspicious/noArrayIndexKey: cards have no ids
              key={i}
              delay={(i % 3) * 0.2}
              className="home-service-cell"
            >
              <ServiceCardView i={i} card={card} />
            </Reveal>
          ))}
        </div>
      </div>
    </Block>
  );
}

const serviceFields: Field[] = [
  {
    type: "choice",
    key: "tone",
    label: "Colour",
    options: [
      ["light", "White"],
      ["dark", "Near-black"],
    ],
  },
  { type: "text", key: "kicker", label: "Heading", multiline: true },
  textField("title", "Line under the heading"),
  {
    type: "list",
    key: "cards",
    label: "Cards",
    title: "title",
    fields: [
      { type: "icon", key: "icon", label: "Icon" },
      { type: "text", key: "title", label: "Title" },
      textField(),
      { type: "link", key: "link", label: "Link" },
      brandToneField("tone", "Colour"),
    ],
    make: () => ({
      icon: "layers",
      title: "New card",
      text: "What this part does.",
      link: { label: "Read more", href: "/features" },
    }),
    max: 9,
  },
];

export const ServicesGrid = defineBlock(ServicesGridView, {
  label: "Services grid",
  fields: serviceFields,
});

/* ------------------------------------------------------------------ */

export type StatBar = {
  label?: string;
  value?: string;
  text?: string;
  /** Earlier designs' panel height; not shown. */
  level?: number;
};
export type StatsBarsProps = {
  tone?: Tone;
  /** Earlier designs' label; not shown. */
  kicker?: string;
  title?: string;
  /** A line under the heading. */
  text?: string;
  items?: StatBar[];
  note?: string;
};

/** The hero's counters as a section: rolling figure, rule, label, text. */
function StatsBarsView({ tone = "dark", items = [], note }: StatsBarsProps) {
  const editing = useEditing();
  const dark = tone !== "light";
  const shown = items.slice(0, 4);
  return (
    <Block className={dark ? "home-stats home-stats-dark" : "home-stats"}>
      <div className="site-wrap">
        <SectionHead dark={dark} />
        <div
          className="home-stats-row"
          style={
            {
              "--home-stats-cols": Math.max(1, shown.length),
            } as CSSProperties
          }
        >
          {shown.map((_, i) => (
            <Reveal
              // biome-ignore lint/suspicious/noArrayIndexKey: stats have no ids
              key={i}
              delay={i * 0.2}
              className="home-stats-item"
            >
              <RollNumber
                path={`items.${i}.value`}
                className="home-stats-num t-stat-lg"
              />
              <span aria-hidden="true" className="home-stats-rule" />
              <EText
                path={`items.${i}.label`}
                as="p"
                className="home-stats-label t-lg"
              />
              <EText
                path={`items.${i}.text`}
                as="p"
                multiline
                className="home-stats-text t-body"
              />
            </Reveal>
          ))}
        </div>
        {(editing || note) && (
          <EText path="note" as="p" className="home-stats-note t-body" />
        )}
      </div>
    </Block>
  );
}

export const StatsBars = defineBlock(StatsBarsView, {
  label: "Stats bars",
  fields: [
    {
      type: "choice",
      key: "tone",
      label: "Colour",
      options: [
        ["dark", "Near-black"],
        ["light", "White"],
      ],
    },
    titleField,
    textField("text", "Line under the heading"),
    {
      type: "list",
      key: "items",
      label: "Stats",
      title: "label",
      fields: [
        { type: "text", key: "value", label: "Figure" },
        { type: "text", key: "label", label: "Label" },
        textField(),
      ],
      make: () => ({
        label: "New stat",
        value: "10",
        text: "What the figure counts.",
      }),
      max: 4,
    },
    { type: "text", key: "note", label: "Footnote" },
  ],
});
