/*
 * ServicesGrid (the reference's "Services") and StatsBars ("Stats").
 * ServicesGrid: a 3-column grid of cards in the grey frame, each with a lime
 * icon on a deep tile, a title and text, and a "Read more" that appears on
 * hover; a call-to-action row closes the frame. StatsBars: four dark cards
 * whose lower panels rise to different heights, each topped by a lime bar
 * that grows across while its figure counts up.
 */
import type { CSSProperties } from "react";
import {
  ELink,
  EText,
  Reveal,
  useEditing,
  useInViewRef,
} from "../../kit/editable";
import type { Field } from "../../kit/fields";
import { FeatureIconView } from "../../kit/glyph";
import { Block, defineBlock } from "../../kit/ui";
import {
  CardFrame,
  kickerField,
  PAD_Y,
  SECTION_GAP,
  SectionTitle,
  type Tone,
  textField,
  titleField,
  toneField,
  toneOf,
  WRAP,
} from "./shared";

export type ServiceCard = {
  icon?: string;
  title?: string;
  text?: string;
  link?: { label?: string; href?: string };
};
export type ServicesGridProps = {
  tone?: Tone;
  kicker?: string;
  title?: string;
  cards?: ServiceCard[];
  ctaText?: string;
  cta?: { label?: string; href?: string };
  noteValue?: string;
  noteText?: string;
};

function ServicesGridView({ tone = "light", cards = [] }: ServicesGridProps) {
  const t = toneOf(tone);
  const dark = tone === "dark";
  const card = dark ? "var(--ink-2)" : "#fff";
  return (
    <Block style={{ background: t.bg, color: t.text }}>
      <div className={`${WRAP} ${PAD_Y} flex flex-col ${SECTION_GAP}`}>
        <SectionTitle tone={tone} />
        <CardFrame
          tone={tone}
          className="flex flex-col gap-[2px] @max-[810px]/page:pb-2"
        >
          <div className="grid grid-cols-3 gap-[2px] @max-[1280px]/page:grid-cols-2 @max-[810px]/page:grid-cols-1">
            {cards.map((_, i) => (
              <Reveal
                // biome-ignore lint/suspicious/noArrayIndexKey: cards have no ids
                key={i}
                delay={(i % 3) * 0.1}
                className="home-hover flex h-[384px] flex-col justify-between overflow-hidden rounded-[2px] p-8 @max-[1280px]/page:h-[320px] @max-[1280px]/page:p-6"
                style={{ background: card }}
              >
                <span
                  className="grid size-[68px] place-items-center rounded-[2px]"
                  style={{ background: "var(--deep)", color: "var(--lime)" }}
                >
                  <FeatureIconView
                    name={cards[i]?.icon ?? "layers"}
                    size={36}
                  />
                </span>
                <div className="home-hover-lift flex flex-col gap-6 @max-[1280px]/page:gap-4">
                  <div className="flex flex-col gap-3 @max-[1280px]/page:gap-2.5">
                    <EText
                      path={`cards.${i}.title`}
                      as="h3"
                      className="t-h4"
                      style={{ color: dark ? "#fff" : "var(--ink-2)" }}
                    />
                    <EText
                      path={`cards.${i}.text`}
                      as="p"
                      multiline
                      className="t-lg @max-[810px]/page:text-[16px]"
                      style={{ color: t.muted }}
                    />
                  </div>
                  <div className="home-hover-reveal">
                    <ELink
                      path={`cards.${i}.link`}
                      variant={dark ? "outline-light" : "outline-dark"}
                      className="home-btn home-btn-tablet"
                    />
                  </div>
                </div>
              </Reveal>
            ))}
          </div>
          <div
            className="flex items-center justify-between gap-8 rounded-[2px] p-8 @max-[1280px]/page:flex-col @max-[1280px]/page:items-start @max-[1280px]/page:gap-5 @max-[1280px]/page:p-6 @max-[810px]/page:gap-4"
            style={{ background: card }}
          >
            <EText
              path="ctaText"
              as="p"
              multiline
              className="t-lg max-w-[520px] @max-[1280px]/page:max-w-none @max-[810px]/page:text-[16px]"
              style={{ color: t.muted }}
            />
            <div className="flex flex-wrap items-center gap-6 @max-[810px]/page:gap-4">
              <ELink
                path="cta"
                variant={dark ? "light" : "dark"}
                className="home-btn"
              />
              <div className="flex flex-col gap-0.5">
                <EText
                  path="noteValue"
                  className="t-body font-medium"
                  style={{ color: dark ? "#fff" : "var(--deep-2)" }}
                />
                <EText
                  path="noteText"
                  className="t-sm"
                  style={{ color: t.muted }}
                />
              </div>
            </div>
          </div>
        </CardFrame>
      </div>
    </Block>
  );
}

const serviceFields: Field[] = [
  toneField,
  kickerField,
  titleField,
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
    ],
    make: () => ({
      icon: "layers",
      title: "New card",
      text: "What this part does.",
      link: { label: "Read more", href: "/features" },
    }),
    max: 9,
  },
  textField("ctaText", "Closing text"),
  { type: "link", key: "cta", label: "Button" },
  { type: "text", key: "noteValue", label: "Note" },
  { type: "text", key: "noteText", label: "Note detail" },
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
  /** How much of the card the lower panel fills, in percent. */
  level?: number;
};
export type StatsBarsProps = {
  tone?: Tone;
  kicker?: string;
  title?: string;
  items?: StatBar[];
  note?: string;
};

function StatsBarsView({ tone = "dark", items = [] }: StatsBarsProps) {
  const t = toneOf(tone);
  const dark = tone === "dark";
  const cols = Math.max(1, Math.min(4, items.length));
  return (
    <Block style={{ background: t.bg, color: t.text }}>
      <div className={`${WRAP} ${PAD_Y} flex flex-col ${SECTION_GAP}`}>
        <SectionTitle tone={tone} />
        <div className="flex flex-col gap-6 @max-[1280px]/page:gap-5 @max-[810px]/page:gap-4">
          <CardFrame tone={tone} className="@max-[810px]/page:pb-2">
            <div
              className="grid gap-[2px] @max-[810px]/page:!grid-cols-2"
              style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
            >
              {items.map((item, i) => {
                const level = Math.max(30, Math.min(90, item.level ?? 60));
                return (
                  <div
                    // biome-ignore lint/suspicious/noArrayIndexKey: stats have no ids
                    key={i}
                    className="relative flex h-[496px] flex-col rounded-[2px] @max-[1280px]/page:h-[400px]"
                    style={{
                      background: dark ? "var(--ink-2)" : "var(--paper)",
                    }}
                  >
                    <div className="p-8 @max-[1280px]/page:p-6">
                      <EText
                        path={`items.${i}.label`}
                        as="p"
                        className="t-body"
                        style={{ color: t.muted }}
                      />
                    </div>
                    <div
                      className="absolute inset-x-0 bottom-0 flex flex-col justify-between p-8 @max-[1280px]/page:p-6"
                      style={{
                        height: `${level}%`,
                        background: dark ? "var(--deep)" : "#fff",
                      }}
                    >
                      <div
                        aria-hidden="true"
                        className="absolute inset-x-0 top-0 h-2"
                        style={{
                          background: dark ? "var(--ink-2)" : "var(--line)",
                        }}
                      >
                        <BarFill delay={i * 0.12} />
                      </div>
                      <EText
                        path={`items.${i}.value`}
                        effect="count"
                        className="t-stat"
                        style={{ color: dark ? "var(--lime)" : "var(--ink)" }}
                      />
                      <EText
                        path={`items.${i}.text`}
                        as="p"
                        multiline
                        className="t-body"
                        style={{ color: dark ? "#fff" : "var(--muted)" }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </CardFrame>
          <EText
            path="note"
            as="p"
            className="t-body text-center"
            style={{ color: t.muted }}
          />
        </div>
      </div>
    </Block>
  );
}

/** The lime bar across the top of a stat panel, growing in once shown. */
function BarFill({ delay }: { delay: number }) {
  const editing = useEditing();
  const ref = useInViewRef<HTMLDivElement>(!editing);
  return (
    <div
      ref={ref}
      className="home-bar absolute inset-0"
      style={
        {
          background: "var(--lime)",
          "--bar-delay": `${delay}s`,
        } as CSSProperties
      }
    />
  );
}

export const StatsBars = defineBlock(StatsBarsView, {
  label: "Stats bars",
  fields: [
    toneField,
    kickerField,
    titleField,
    {
      type: "list",
      key: "items",
      label: "Stats",
      title: "label",
      fields: [
        { type: "text", key: "label", label: "Label" },
        { type: "text", key: "value", label: "Figure" },
        textField(),
        {
          type: "number",
          key: "level",
          label: "Panel height %",
          min: 30,
          max: 90,
        },
      ],
      make: () => ({
        label: "New stat",
        value: "10",
        text: "What the figure counts.",
        level: 60,
      }),
      max: 4,
    },
    { type: "text", key: "note", label: "Footnote" },
  ],
});
