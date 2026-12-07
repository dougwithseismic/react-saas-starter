// The features page, every live feature in the catalogue at its own
// anchor (PRD 91); a page per feature at /features/<slug>, made from its
// catalogue entry (PRD 104); and /demos, every feature's clip by group.
// All three in the Operator Stack look (PRD 133, part A). Facts come from
// the feature catalogue (packages/contracts/src/feature-catalogue.ts).
import { liveFeatures } from "../../feature-catalogue.js";
import { liveGroups, montageClip } from "../../feature-index.js";
import { siteBlockNames } from "../../site.js";
import type { TemplatePage } from "../build.js";
import {
  allFeatureGroups,
  allFeatureSections,
  canyonSlides,
  clipLibrary,
  closingBand,
  featureClip,
  featurePage,
} from "../features.js";
import { homeProps } from "../home.js";
import { sitemap } from "../sitemap.js";

export const featurePages: TemplatePage[] = liveFeatures.map((feature) =>
  featurePage(feature, closingBand()),
);

type Question = { question: string; answer: string };

/**
 * The questions /features has always answered (the FAQ the home page had
 * before the Operator Stack look), with the product called by its name.
 */
const questions = ((homeProps("FaqList").items ?? []) as Question[]).map(
  ({ question, answer }) => ({
    question: question.replace(/\bthe starter\b/g, "the Operator Stack"),
    answer: answer.replace(/\bthe starter\b/g, "the Operator Stack"),
  }),
);

export const featuresPage: TemplatePage = {
  slug: "features",
  title: "Features",
  description:
    "Every feature in the Operator Stack: the site builder, the growth tools, the shop and courses, and the accounts, billing and admin underneath, each with its page, docs and demo.",
  nav: "transparent",
  sections: [
    {
      block: "PhotoHero",
      props: {
        size: "page",
        title: "What you get\nwhen you clone",
        text: `Every feature in the Operator Stack, all ${liveFeatures.length} of them: the site you sell from, the tools that grow it, what you sell and teach, and the business underneath, in one repo you own.`,
        primary: { label: "Start for free", href: sitemap.signUp },
        secondary: { label: "Watch the demos", href: sitemap.demos },
        slides: canyonSlides(2),
        film: { label: "Watch the tour", href: sitemap.demos },
        demo: montageClip.key,
      },
    },
    {
      block: "TourFilm",
      props: {
        anchor: "tour",
        eyebrow: "See it work",
        title: montageClip.name,
        text: montageClip.text,
        more: { label: "All the demos", href: sitemap.demos },
        demo: montageClip.key,
        // Counted from the code.
        stats: [
          { value: String(liveFeatures.length), label: "Features" },
          { value: String(liveGroups.length), label: "Groups" },
          { value: String(siteBlockNames.length), label: "Site blocks" },
        ],
      },
    },
    ...allFeatureGroups(),
    {
      block: "QuestionStack",
      props: {
        anchor: "faqs",
        title: "Questions,",
        titleEnd: "answered",
        items: questions,
      },
    },
    closingBand(),
  ],
};

/**
 * The features page before the Operator Stack look: the tour's clip and a
 * section per group, as installed sites may still have it (one a person
 * edited keeps it, and the site patch drafts a new group's section into
 * it). The site patch's tests of new sections use it; today's page has none.
 */
export const formerFeatures: TemplatePage = {
  slug: featuresPage.slug,
  title: featuresPage.title,
  description: featuresPage.description,
  nav: "transparent",
  sections: [
    {
      block: "PageHero",
      props: {
        title: "What you get\nwhen you clone",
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
    "A short clip of every feature in the Operator Stack, recorded from the product itself, by group, each with a link to its page.",
  nav: "transparent",
  sections: [
    {
      block: "PhotoHero",
      props: {
        size: "page",
        crumbs: [
          { label: "Features", href: sitemap.features },
          { label: "Demos" },
        ],
        title: "Watch every\nfeature work",
        text: "A short clip of each feature, recorded from the product on its sample data. Pick a group, press a clip to watch it with captions, or open its page.",
        primary: { label: "Start for free", href: sitemap.signUp },
        secondary: { label: "All features", href: sitemap.features },
        slides: canyonSlides(3),
        film: { label: "Watch the tour", href: sitemap.features },
        demo: montageClip.key,
      },
    },
    clipLibrary(),
    closingBand(),
  ],
};
