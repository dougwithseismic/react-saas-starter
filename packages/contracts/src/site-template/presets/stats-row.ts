// StatsRow (blocks/pages/about.tsx) as primitives, in the reference's
// "Campaign timeline" language: a centred heading with its note under it,
// then four pastel cards (4px corners, 32px in), each a counter that counts
// up and a line of what it counts. Cards slide in one after another. Built
// with `instances` (the about page), each card is an instance of the
// template's sample Stat card (PRD 78, part A2) that draws the same layers.
import { sampleComponentIds } from "../../sample-data.js";
import type { BlockSpec, Preset } from "../build.js";
import { cycle, heading, pastels, slide } from "./info-kit.js";
import { grid, merge, padY, section, stack, sx, text, wrap } from "./kit.js";

type Item = { value?: string; text?: string };
type Props = {
  title?: string;
  note?: string;
  items?: Item[];
  /** Earlier layouts' spacing switch; the section always has its gap now. */
  spaced?: boolean;
};

/**
 * One card: a pastel fill by its place, a counter that counts up and a line
 * of what it counts. Also the sample Stat card's main
 * (site-template/components.ts).
 */
export function statCard(item: Item, i: number): BlockSpec {
  return stack(
    {
      name: "Stat",
      motion: slide(i),
      style: sx(
        {
          justifyContent: "space-between",
          gap: 24,
          minHeight: 240,
          borderRadius: 4,
          padding: "var(--info-card-pad)",
          background: cycle(pastels, i),
          color: "var(--neutral)",
        },
        {},
        { minHeight: 0 },
      ),
    },
    [
      text(item.value, {
        name: "Value",
        tag: "p",
        preset: "stat",
        effect: "count",
      }),
      text(item.text, {
        name: "Text",
        tag: "p",
        preset: "body",
        style: sx({ color: "var(--dark-text)" }),
      }),
    ],
  );
}

/** The Stat card's layers, as buildContent names statCard's. */
export const statCardLayers = {
  card: "stack-1",
  value: "text-1",
  text: "text-2",
} as const;

/**
 * The Stat card's variants by the pastel each fills with, in the cards'
 * order: Default is the first.
 */
export const statCardFills = [null, "mint", "rose", "lemon"] as const;

/**
 * A card as an instance of the sample Stat card: its counter and line as
 * the card's props, its pastel as a variant and its place in the slide-in
 * order as an override, so it draws what statCard draws.
 */
export function statCardInstance(item: Item, i: number): BlockSpec {
  const motion = slide(i);
  return {
    block: "ComponentInstance",
    props: {
      component: sampleComponentIds.statCard,
      variant: statCardFills[i % statCardFills.length] ?? null,
      values: { value: item.value ?? "", text: item.text ?? "" },
      overrides:
        i === 0
          ? []
          : [{ layer: statCardLayers.card, prop: "motion", value: motion }],
    },
  };
}

export const statsRow: Preset = (raw, { instances } = {}) => {
  const props = raw as Props;
  return section(
    {
      name: "Stats",
      style: merge(
        sx({ ...wrap, display: "block", background: "#ffffff" }),
        padY,
      ),
    },
    [
      heading(props.title, props.note),
      grid(
        {
          name: "Cards",
          style: sx({
            gridTemplateColumns: "var(--info-cols-4)",
            gap: 20,
          }),
        },
        (props.items ?? []).map((item, i) =>
          instances ? statCardInstance(item, i) : statCard(item, i),
        ),
      ),
    ],
  );
};
