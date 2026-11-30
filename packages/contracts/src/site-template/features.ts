// The template's sections that sell the features (PRD 91), made from the
// feature catalogue: a band per group on the home page, a group of cards
// per group on /features, and a clip under a heading for each page about
// one feature (or about the product as a whole, with the montage).
import { demoKeysIn } from "../demo-clip.js";
import {
  type CatalogueFeature,
  type FeatureGroup,
  featureByKey,
  featureCatalogue,
  featureDocsHref,
  featureGroupInfo,
  featureHref,
  featuresIn,
  montageClip,
} from "../feature-catalogue.js";
import type { BlockSpec, TemplatePage } from "./build.js";

type Tone = "light" | "dark";

const docsLink = (feature: CatalogueFeature) => ({
  label: "Read the docs",
  href: featureDocsHref(feature),
});

/** A group's band on the home page: its lead features large, the rest as tiles. */
export function featureBand(group: FeatureGroup, tone: Tone): BlockSpec {
  const info = featureGroupInfo[group];
  return {
    block: "FeatureBand",
    name: `${info.name} features`,
    props: {
      anchor: group,
      kicker: info.name,
      title: info.title,
      text: info.text,
      tone,
      items: featuresIn(group).map((feature) => ({
        name: feature.name,
        text: feature.pitch,
        icon: feature.icon,
        demo: feature.clip,
        href: featureHref(feature),
        docs: docsLink(feature),
        ...(feature.lead ? { lead: true } : {}),
      })),
    },
  };
}

/** A group's cards on /features, each feature at its own anchor. */
export function featureSections(group: FeatureGroup, tone: Tone): BlockSpec {
  const info = featureGroupInfo[group];
  return {
    block: "FeatureSections",
    name: `${info.name} features`,
    props: {
      anchor: group,
      kicker: info.name,
      title: info.title,
      text: info.text,
      tone,
      items: featuresIn(group).map((feature) => ({
        key: feature.key,
        name: feature.name,
        text: feature.pitch,
        icon: feature.icon,
        demo: feature.clip,
        points: feature.points.map((text) => ({ text })),
        docs: docsLink(feature),
        ...(feature.page
          ? { page: { label: "Learn more", href: feature.page } }
          : {}),
      })),
    },
  };
}

/**
 * A feature's clip under its name, for a page that sells it; the montage's
 * for a page about the whole product. Visitors see none of it until the
 * clip is published.
 */
export function featureClip(key: string, tone: Tone = "light"): BlockSpec {
  const feature = featureByKey(key);
  if (!feature && key !== montageClip.key)
    throw new Error(`No feature "${key}" in the catalogue`);
  return {
    block: "FeatureClip",
    props: feature
      ? {
          kicker: "See it work",
          title: feature.name,
          text: feature.pitch,
          demo: feature.clip,
          tone,
        }
      : {
          kicker: "See it work",
          title: montageClip.name,
          text: montageClip.text,
          demo: montageClip.key,
          tone,
        },
  };
}

// Pages whose body is one long read: a clip goes after it, before the
// sections that close the page. Elsewhere it goes under the page's opening
// (a pricing page's, under the plans).
const longReads = new Set([
  "Article",
  "CaseStudy",
  "Comparison",
  "Alternatives",
  "CustomerStory",
  "PostArticle",
]);

function clipAt(sections: BlockSpec[]): number {
  const names = sections.map((section) => section.block);
  const plans = names.indexOf("PricingPlans");
  if (plans >= 0) return plans + 1;
  const long = names.findIndex((name) => longReads.has(name));
  if (long >= 0) return long + 1;
  return Math.min(1, sections.length);
}

/**
 * Every page that sells a feature (its `pages` in the catalogue, and the
 * montage's) with that feature's clip, unless the page already names it.
 * The pages are written without them; this is the one place they're added,
 * so a new page in a feature's `pages` gets its clip here.
 */
export function withFeatureClips(pages: TemplatePage[]): TemplatePage[] {
  const wanted = new Map<string, string[]>();
  const want = (slug: string, key: string) =>
    wanted.set(slug, [...(wanted.get(slug) ?? []), key]);
  for (const feature of featureCatalogue)
    for (const slug of feature.pages) want(slug, feature.clip);
  for (const slug of montageClip.pages) want(slug, montageClip.key);
  return pages.map((page) => {
    const named = new Set(demoKeysIn(page.sections));
    const keys = (wanted.get(page.slug) ?? []).filter((key) => !named.has(key));
    if (!keys.length) return page;
    const sections = [...page.sections];
    sections.splice(
      clipAt(sections),
      0,
      ...keys.map((key) => featureClip(key)),
    );
    return { ...page, sections };
  });
}
