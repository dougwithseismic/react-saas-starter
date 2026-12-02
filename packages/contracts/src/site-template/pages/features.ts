// The features page, every live feature in the catalogue at its own
// anchor (PRD 91); a page per feature at /features/<slug>, made from its
// catalogue entry (PRD 104); and /demos, every feature's clip by group.
// Facts come from the feature catalogue
// (packages/contracts/src/feature-catalogue.ts).
import { liveFeatures } from "../../feature-catalogue.js";
import type { BlockSpec, TemplatePage } from "../build.js";
import {
  allFeatureSections,
  demoLibrary,
  featureClip,
  featurePage,
} from "../features.js";
import { homeProps } from "../home.js";
import { sitemap } from "../sitemap.js";

const letsTalk: BlockSpec = { block: "LetsTalk", props: homeProps("LetsTalk") };

export const featurePages: TemplatePage[] = liveFeatures.map((feature) =>
  featurePage(feature, letsTalk),
);

export const featuresPage: TemplatePage = {
  slug: "features",
  title: "Features",
  description:
    "Every feature in React SaaS Starter: the site builder, the growth tools, the shop and courses, and the accounts, billing and admin underneath, each with its page, docs and demo.",
  nav: "transparent",
  sections: [
    {
      block: "PageHero",
      props: {
        title: "What You Get\nWhen You Clone",
        text: `Every feature in the starter, all ${liveFeatures.length} of them: the site you sell from, the tools that grow it, what you sell and teach, and the business underneath, in one repo you own.`,
        cta: { label: "Start for free", href: sitemap.signUp },
        cta2: { label: "Watch the demos", href: sitemap.demos },
      },
    },
    featureClip("montage"),
    ...allFeatureSections(),
    { block: "FaqList", props: homeProps("FaqList") },
    { block: "LetsTalk", props: homeProps("LetsTalk") },
  ],
};

export const demosPage: TemplatePage = {
  slug: "demos",
  title: "Demos",
  description:
    "A short clip of every feature in React SaaS Starter, recorded from the product itself, by group, each with a link to its page.",
  nav: "transparent",
  sections: [
    {
      block: "PageHero",
      props: {
        crumbs: [
          { label: "Features", href: sitemap.features },
          { label: "Demos" },
        ],
        title: "Watch Every\nFeature Work",
        text: "A short clip of each feature, recorded from the product on its sample data. Pick a group, press a clip to watch it with captions, or open its page.",
        cta: { label: "Start for free", href: sitemap.signUp },
        cta2: { label: "All features", href: sitemap.features },
      },
    },
    demoLibrary(),
    letsTalk,
  ],
};
