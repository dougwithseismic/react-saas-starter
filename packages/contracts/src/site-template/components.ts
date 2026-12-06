// The site template's sample components (PRD 78, parts A2 and B3): a
// Feature card and a Stat card, the Let's talk section and the Page hero,
// published, each with variants and props. The about page's feature grid and
// stats are made of the cards' instances, and every template page's stock
// Let's talk section and plain hero are instances of theirs
// (withSampleSections), so Insert → Components has something to show on a
// new site (the read-only demo account included), Edit component opens a
// canvas with something on it, and changing the closing section once changes
// it on every page.
//
// Each main is what its section or preset already draws (featureItem,
// statCard, the home page's LetsTalk, pageHero), and each instance sets what
// made its copy differ (words, icon, colour, place in the slide-in order), so
// a page's live HTML is what the plain sections give. The Feature card's main
// also fills with the dark grid's own colour: invisible on the about page,
// and what keeps its light words readable on its own canvas and in Insert's
// white thumbnail.
//
// Each has a fixed `sample_` id (sampleComponentIds), so the site patch,
// Install site template and site:reset (apps/server/src/modules/components/
// samples.ts) add a missing one once, and know one an admin deleted.

import { componentInstanceBlock } from "../component-instance.js";
import type {
  ComponentData,
  ComponentProp,
  ComponentVariant,
} from "../components.js";
import { componentIdsIn, expandInstances } from "../components.js";
import type { Styles } from "../layout.js";
import type { PageContent } from "../pages.js";
import { sampleComponentIds } from "../sample-data.js";
import { sameTree } from "../tree-diff.js";
import { type BlockSpec, buildContent } from "./build.js";
import { homeProps } from "./home.js";
import { facts } from "./pages/common.js";
import { featureCardLayers, featureItem } from "./presets/feature-grid.js";
import { merge, sx } from "./presets/kit.js";
import { pageHero } from "./presets/page-hero.js";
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

/**
 * A main as a component's tree: ROOT holding it, drawn `width` wide (a
 * section has none: it takes the page's width).
 */
function treeOf(main: BlockSpec, width?: number): PageContent {
  const built = buildContent([main]);
  const root = built.ROOT as PageContent[string];
  return {
    ...built,
    ROOT: { ...root, props: {}, custom: width ? { width } : {} },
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

/** The Let's talk section most of the template's pages end with, as the home page draws it. */
const letsTalkMain: BlockSpec = {
  block: "LetsTalk",
  props: homeProps("LetsTalk"),
};
/** The Let's talk main's one layer. */
export const letsTalkLayer = "letstalk-1";

const letsTalkProps: ComponentProp[] = [
  {
    key: "title",
    label: "Heading",
    kind: "text",
    layer: letsTalkLayer,
    prop: "title",
  },
  {
    key: "button",
    label: "Button",
    kind: "text",
    layer: letsTalkLayer,
    prop: "cta.label",
  },
  {
    key: "buttonLink",
    label: "Button link",
    kind: "link",
    layer: letsTalkLayer,
    prop: "cta.href",
  },
  {
    key: "joined",
    label: "Join the section above",
    kind: "toggle",
    layer: letsTalkLayer,
    prop: "joined",
  },
];

/** Sky: the pale blue card on white, for a page that ends on a light section. */
const letsTalkVariants: ComponentVariant[] = [
  {
    id: "sky",
    name: "Sky",
    draft: false,
    overrides: [{ layer: letsTalkLayer, prop: "tone", value: "sky" }],
  },
];

/** A page hero with a title and an intro, the most the template's plain ones have. */
const pageHeroMain = pageHero({
  title: "A page title\non two lines",
  text: "A sentence or two on what this page is for, under the title.",
  badge: true,
});
/** The Page hero main's layers that its props and variant set. */
export const pageHeroLayers = {
  title: "text-1",
  text: "text-2",
  badge: "stack-3",
} as const;

const pageHeroProps: ComponentProp[] = [
  {
    key: "title",
    label: "Title",
    kind: "text",
    layer: pageHeroLayers.title,
    prop: "text",
  },
  {
    key: "text",
    label: "Intro",
    kind: "text",
    layer: pageHeroLayers.text,
    prop: "text",
  },
];

/**
 * The main keeps the project's mark after the title, hidden: Mark shows it.
 * No mark (hidden, as the main now is) stays for instances that chose it.
 */
const pageHeroVariants: ComponentVariant[] = [
  {
    id: "no-mark",
    name: "No mark",
    draft: false,
    overrides: [{ layer: pageHeroLayers.badge, prop: "hidden", value: true }],
  },
  {
    id: "mark",
    name: "Mark",
    draft: false,
    overrides: [{ layer: pageHeroLayers.badge, prop: "hidden", value: false }],
  },
];

/** The page hero's tree with its mark hidden (the Mark variant shows it). */
function pageHeroTree(): PageContent {
  const tree = treeOf(pageHeroMain);
  const badge = tree[pageHeroLayers.badge];
  if (badge) tree[pageHeroLayers.badge] = { ...badge, hidden: true };
  return tree;
}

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
  {
    id: sampleComponentIds.letsTalk,
    name: "Let's talk",
    data: {
      tree: treeOf(letsTalkMain),
      props: letsTalkProps,
      variants: letsTalkVariants,
    },
  },
  {
    id: sampleComponentIds.pageHero,
    name: "Page hero",
    data: {
      tree: pageHeroTree(),
      props: pageHeroProps,
      variants: pageHeroVariants,
    },
  },
];

const instanceOf = (
  component: string,
  values: Record<string, unknown> = {},
): BlockSpec => ({
  block: componentInstanceBlock,
  props: { component, variant: null, values, overrides: [] },
});

/**
 * A template page's sections with its stock ones as instances of the
 * sample components (PRD 78, part B3): a Let's talk section as the home
 * page draws it, and a page hero with only a title and an intro (its words
 * as the instance's values). Anything else stays as it is: a hero with
 * crumbs or buttons, or a Let's talk with other words, has nothing to show
 * for it the samples' props can set, nor does a section with a layer name
 * or layers of its own. Only the template's pages are built
 * this way (templateContent); a section added from Insert, or a page an
 * agent builds, stays plain.
 */
export function withSampleSections(sections: BlockSpec[]): BlockSpec[] {
  return sections.map((section) => {
    // A layer name or layers inside would be lost in an instance.
    if (section.name || section.children || section.instances) return section;
    if (
      section.block === "LetsTalk" &&
      sameTree(section.props, letsTalkMain.props)
    )
      return instanceOf(sampleComponentIds.letsTalk);
    const props = section.props ?? {};
    if (
      section.block === "PageHero" &&
      sameTree(Object.keys(props).sort(), ["text", "title"]) &&
      typeof props.title === "string" &&
      props.title !== "" &&
      typeof props.text === "string" &&
      props.text !== ""
    )
      return instanceOf(sampleComponentIds.pageHero, {
        title: props.title,
        text: props.text,
      });
    return section;
  });
}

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
