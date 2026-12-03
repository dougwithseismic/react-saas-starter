// The site template's sample components (PRD 78, part A2): a Feature card
// and a Stat card, published, each with variants and props. The about page's
// feature grid and stats are made of their instances, so Insert →
// Components has something to show on a new site (the read-only demo
// account included) and Edit component opens a canvas with something on it.
//
// Each main is its preset's own card (featureItem, statCard), and each
// instance on the about page sets what made its card differ (words, icon,
// colour, place in the slide-in order), so the page's live HTML is what the
// plain preset gives. The Feature card's main also fills with the dark
// grid's own colour: invisible on the about page, and what keeps its light
// words readable on its own canvas and in Insert's white thumbnail.
//
// Each has a fixed `sample_` id (sampleComponentIds), so the site patch,
// Install site template and site:reset (apps/server/src/modules/components/
// samples.ts) add a missing one once, and know one an admin deleted.
import type {
  ComponentData,
  ComponentProp,
  ComponentVariant,
} from "../components.js";
import { componentIdsIn, expandInstances } from "../components.js";
import type { Styles } from "../layout.js";
import type { PageContent } from "../pages.js";
import { sampleComponentIds } from "../sample-data.js";
import { type BlockSpec, buildContent } from "./build.js";
import { facts } from "./pages/common.js";
import { featureCardLayers, featureItem } from "./presets/feature-grid.js";
import { merge, sx } from "./presets/kit.js";
import {
  statCard,
  statCardFills,
  statCardLayers,
} from "./presets/stats-row.js";

export type TemplateComponent = {
  id: string;
  name: string;
  data: ComponentData;
};

/** A main as a component's tree: ROOT holding it, drawn `width` wide. */
function treeOf(main: BlockSpec, width: number): PageContent {
  const built = buildContent([main]);
  const root = built.ROOT as PageContent[string];
  return {
    ...built,
    ROOT: { ...root, props: {}, custom: { width } },
  };
}

/** The icons a Feature card offers: the about page's, then others the site has. */
export const featureCardIcons = [
  "lock",
  "database",
  "card",
  "shield",
  "code",
  "rocket",
  "layers",
  "pen",
  "users",
  "zap",
  "globe",
  "chart",
  "mail",
  "sparkles",
  "bell",
  "bot",
  "search",
  "target",
  "workflow",
  "component",
];

const featureCardProps: ComponentProp[] = [
  {
    key: "icon",
    label: "Icon",
    kind: "option",
    layer: featureCardLayers.icon,
    prop: "name",
    options: featureCardIcons,
  },
  {
    key: "iconColour",
    label: "Icon colour",
    kind: "colour",
    layer: featureCardLayers.icon,
    prop: "style.desktop.background",
  },
  {
    key: "title",
    label: "Title",
    kind: "text",
    layer: featureCardLayers.title,
    prop: "text",
  },
  {
    key: "text",
    label: "Text",
    kind: "text",
    layer: featureCardLayers.text,
    prop: "text",
  },
  {
    key: "link",
    label: "Link",
    kind: "link",
    layer: featureCardLayers.card,
    prop: "href",
  },
];

/** Highlighted: an off-white card with dark words, to pick one out. */
const featureCardVariants: ComponentVariant[] = [
  {
    id: "highlighted",
    name: "Highlighted",
    draft: false,
    overrides: [
      {
        layer: featureCardLayers.card,
        prop: "style.desktop.background",
        value: "var(--off-white)",
      },
      {
        layer: featureCardLayers.card,
        prop: "style.desktop.borderRadius",
        value: 8,
      },
      {
        layer: featureCardLayers.card,
        prop: "style.desktop.paddingBlock",
        value: 32,
      },
      {
        layer: featureCardLayers.card,
        prop: "style.desktop.paddingInline",
        value: 24,
      },
      {
        layer: featureCardLayers.title,
        prop: "style.desktop.color",
        value: "var(--neutral)",
      },
      {
        layer: featureCardLayers.text,
        prop: "style.desktop.color",
        value: "var(--dark-text)",
      },
    ],
  },
];

const featureMain = featureItem(
  {
    icon: "lock",
    title: "Checked on the server",
    text: "Roles, plans and limits are enforced by the API, never trusted from the browser.",
  },
  0,
);

const statCardProps: ComponentProp[] = [
  {
    key: "value",
    label: "Value",
    kind: "text",
    layer: statCardLayers.value,
    prop: "text",
  },
  {
    key: "text",
    label: "Text",
    kind: "text",
    layer: statCardLayers.text,
    prop: "text",
  },
];

/** A variant that fills the Stat card with another of the site's colours. */
const fill = (id: string, name: string, colour: string): ComponentVariant => ({
  id,
  name,
  draft: false,
  overrides: [
    {
      layer: statCardLayers.card,
      prop: "style.desktop.background",
      value: colour,
    },
  ],
});

/** Mint, Rose and Lemon, the about page's other three; and Dark, for a light section. */
const statCardVariants: ComponentVariant[] = [
  ...statCardFills.flatMap((id) =>
    id ? [fill(id, id[0]?.toUpperCase() + id.slice(1), `var(--${id})`)] : [],
  ),
  {
    id: "dark",
    name: "Dark",
    draft: false,
    overrides: [
      {
        layer: statCardLayers.card,
        prop: "style.desktop.background",
        value: "var(--neutral)",
      },
      {
        layer: statCardLayers.card,
        prop: "style.desktop.color",
        value: "var(--off-white)",
      },
      {
        layer: statCardLayers.text,
        prop: "style.desktop.color",
        value: "var(--light-text)",
      },
    ],
  },
];

/** The site template's sample components, by name. */
export const templateComponents: TemplateComponent[] = [
  {
    id: sampleComponentIds.featureCard,
    name: "Feature card",
    data: {
      tree: treeOf(
        {
          ...featureMain,
          props: {
            ...featureMain.props,
            style: merge(
              featureMain.props?.style as Styles | undefined,
              sx({ background: "var(--neutral)" }),
            ),
          },
        },
        270,
      ),
      props: featureCardProps,
      variants: featureCardVariants,
    },
  },
  {
    id: sampleComponentIds.statCard,
    name: "Stat card",
    data: {
      tree: treeOf(
        statCard(
          {
            value: facts.commission,
            text: `Commission an affiliate earns on each paid invoice for ${facts.commissionMonths} months.`,
          },
          0,
        ),
        285,
      ),
      props: statCardProps,
      variants: statCardVariants,
    },
  },
];

const byId: ReadonlyMap<string, ComponentData> = new Map(
  templateComponents.map((component) => [component.id, component.data]),
);

/**
 * A template page's content with its instances of the sample components
 * not in `ready` (missing on this site, or deleted by an admin) turned into
 * the plain layers they'd draw, from the template's own definitions: what a
 * page the site patch or Install site template writes holds, so nothing on
 * it depends on a component the site doesn't have.
 */
export function withSampleComponents(
  content: PageContent,
  ready: ReadonlySet<string>,
): PageContent {
  const missing = new Set(
    templateComponents
      .map((component) => component.id)
      .filter((id) => !ready.has(id)),
  );
  if (missing.size === 0) return content;
  return expandInstances(content, byId, { drafts: false, only: missing });
}

/**
 * A template page's content for each set of the sample components a site
 * could have: with all of them (`content` itself) first, then with each
 * smaller set, the rest drawn as plain layers (withSampleComponents). Just
 * `[content]` for a page without their instances. The site patch counts a
 * page matching any of them as the template's, and site:versions records
 * each, so a page written while a sample was missing never reads as edited.
 */
export function withEachSampleSet(content: PageContent): PageContent[] {
  const used = [...componentIdsIn(content)].filter((id) => byId.has(id));
  const all = (1 << used.length) - 1;
  const sets = [content];
  for (let mask = all - 1; mask >= 0; mask--)
    sets.push(
      withSampleComponents(
        content,
        new Set(used.filter((_, index) => mask & (1 << index))),
      ),
    );
  return sets;
}
