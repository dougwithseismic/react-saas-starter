// The template's sections that sell the features (PRD 91), made from the
// feature catalogue: a band per group on the home page, a group per group
// on /features, a page per feature at /features/<slug> and the clips on
// /demos (PRD 104), and a clip under a heading for each other page about
// one feature (or about the product as a whole, with the montage).
//
// /features, the feature pages and /demos are in the Operator Stack look
// (PRD 133, part A): a photo hero, the stack's sections and a photo band
// to close. The photographs are the home page's (stack-home.ts), from
// Unsplash, free under the Unsplash licence: the canyons by Iris Yan
// (3YegXfTuamo), Kush Dwivedi (HFwgjFuayZU), Ashim D'Silva (WeYamle9fDM)
// and Irina Shishkina (oCraqR8vXlc); the dunes by Zetong Li (HEf0fKgJA1Q),
// Monument Valley by Gantavya Bhatt (Kdv_L0dPn54) and the road to it by
// Halie West (Hgerap2hcXg).
import { demoKeysIn } from "../demo-clip.js";
import {
  type CatalogueFeature,
  featureByKey,
  featureCatalogue,
  featuresIn,
  featureTryHref,
  liveFeatures,
  relatedFeatures,
} from "../feature-catalogue.js";
import {
  type FeatureGroup,
  featureDocsHref,
  featureGroupInfo,
  featureHref,
  featurePageSlug,
  liveGroups,
  montageClip,
} from "../feature-index.js";
import type { BlockSpec, TemplatePage } from "./build.js";
import { sitemap, starterCode } from "./sitemap.js";

type Tone = "light" | "dark";

/** Light, dark, light…: the groups' bands and sections take turns. */
const toneAt = (index: number): Tone => (index % 2 ? "dark" : "light");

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

/** Every live group's band, for the home page. */
export const featureBands = () =>
  liveGroups.map((group, index) => featureBand(group, toneAt(index)));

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
        page: { label: "Learn more", href: featureHref(feature) },
      })),
    },
  };
}

/** Every live group's cards, for /features. */
export const allFeatureSections = () =>
  liveGroups.map((group, index) => featureSections(group, toneAt(index)));

/** A photograph from /site/home, there to set the scene: no alt text. */
const photo = (name: string) => ({ src: `/site/home/${name}.webp`, alt: "" });

/** One of the home hero's canyons, with its smaller copy for phones. */
export const canyon = (n: number) => ({
  image: photo(`hero-canyon-${n}`),
  small: `/site/home/hero-canyon-${n}-1200.webp`,
});

/** The four canyons in turn, from the nth: a hero's cross-fading slides. */
export const canyonSlides = (first: number) =>
  [0, 1, 2, 3].map((step) => canyon(((first - 1 + step) % 4) + 1));

/** Each group's pictures: its banner on /features, its pages' hero. */
const groupPhotos: Record<FeatureGroup, { banner: string; hero: number }> = {
  build: { banner: "path-build", hero: 1 },
  grow: { banner: "hero-canyon-2-1200", hero: 2 },
  sell: { banner: "path-sell", hero: 3 },
  teach: { banner: "hero-canyon-4-1200", hero: 4 },
  run: { banner: "hero-canyon-1-1200", hero: 2 },
};

/**
 * The band that ends /features, each feature's page and /demos: the road,
 * the question, and the two ways in. Operator Stack is free with the code on
 * GitHub (docs/DECISIONS.md, 2026-12-07), so the code comes first and the
 * demo second.
 */
export const closingBand = (): BlockSpec => ({
  block: "PhotoBand",
  props: {
    anchor: "start",
    image: photo("path-run"),
    eyebrow: "Get the code",
    title: "Ready to build your product\non the Operator Stack?",
    text: "It's free: the code is on GitHub, yours to run on your own hosting. Or open the demo and try it as an admin first.",
    primary: { label: "Get the code", href: starterCode },
    secondary: { label: "Open the demo", href: sitemap.demo },
  },
});

/**
 * A group on /features (PRD 133): its picture with its name over it, its
 * features as badges that jump to each, and a card per feature at its own
 * anchor (/features#forms) with its clip, points, page and docs.
 */
export function featureGroup(group: FeatureGroup): BlockSpec {
  const info = featureGroupInfo[group];
  return {
    block: "FeatureGroup",
    name: `${info.name} features`,
    props: {
      anchor: group,
      image: photo(groupPhotos[group].banner),
      eyebrow: info.name,
      title: info.title,
      text: info.text,
      items: featuresIn(group).map((feature) => ({
        key: feature.key,
        name: feature.name,
        text: feature.pitch,
        icon: feature.icon,
        demo: feature.clip,
        points: feature.points.map((text) => ({ text })),
        page: { label: "Learn more", href: featureHref(feature) },
        docs: docsLink(feature),
      })),
    },
  };
}

/** Every live group, for /features. */
export const allFeatureGroups = () => liveGroups.map(featureGroup);

// The docs pages' titles, for the link on each feature's page; a feature
// whose docs aren't listed links as "<name> docs". The catalogue's test
// holds these to the files' own titles (docs/public).
export const featureDocTitles: Record<string, string> = {
  "edit-pages-in-place": "Edit pages in place",
  forms: "Forms",
  "reusable-components": "Reusable components",
  overlays: "Overlays",
  "the-media-library": "The media library",
  "embeds-tabs-and-slideshows": "Videos, maps, tabs and slideshows",
  "hover-press-and-scroll-effects": "Hover, press and scroll effects",
  "page-history": "Page history",
  "preview-links-and-scheduling": "Preview links and scheduled publishing",
  "comments-and-presence": "Comments and presence",
  "site-search": "Site search",
  "languages-and-translations": "Languages and translations",
  "redirects-and-custom-code": "Redirects and custom code",
  "cookie-banner": "Cookie banner",
  "headers-and-files": "Response headers and files",
  "coming-soon-and-maintenance-mode": "Coming soon and maintenance mode",
  "writing-formatted-text": "Writing formatted text",
  "ab-and-bandit-tests": "A/B and bandit tests",
  "analytics-and-the-audience": "Analytics and the audience",
  "search-engines-and-assistants": "Search engines and assistants",
  "answers-comparisons-and-free-tools": "Answers, comparisons and free tools",
  "the-glossary": "The glossary",
  "the-affiliate-program": "The affiliate programme",
  "product-feeds-and-meta":
    "Product feeds for Meta, Google, Pinterest and TikTok",
  "the-store": "The store",
  "members-only-content": "Members-only content",
  courses: "Courses",
  "the-newsletter": "The newsletter",
  "the-community": "The community",
  events: "Events",
  "members-home": "Members' home",
  "sign-in-and-accounts": "Sign-in and accounts",
  "organisations-members-and-roles": "Organisations, members and roles",
  "single-sign-on-and-the-audit-log": "Single sign-on and the audit log",
  "plans-and-billing": "Plans and billing",
  "the-admin-panel": "The admin panel",
  "agents-and-the-api": "Agents and the API",
  "mcp-analytics": "MCP analytics",
  automations: "Automations",
  "webhooks-and-alerts": "Webhooks and alerts",
  hooks: "Hooks: run your code when things happen",
  email: "Email",
  "deploy-to-railway": "Deploy to Railway",
};

const demoNote =
  "The demo is a shared read-only account: every screen opens, but nothing you change is saved.";

/**
 * A feature's own page, /features/<slug> (PRD 104), in the Operator Stack
 * look (PRD 133): the photo hero with its name, its line and Try it, and
 * its clip on the card; what it does beside the clip; how it works on the
 * dark band, with Try it and the docs; the features that go with it; and
 * `closing`, the band that ends the selling pages.
 */
export function featurePage(
  feature: CatalogueFeature,
  closing: BlockSpec,
): TemplatePage {
  const info = featureGroupInfo[feature.group];
  const tryHref = featureTryHref(feature);
  const docs = {
    label: featureDocTitles[feature.docs] ?? `${feature.name} docs`,
    href: featureDocsHref(feature),
  };
  return {
    slug: featurePageSlug(feature),
    title: feature.name,
    description: feature.pitch,
    nav: "transparent",
    sections: [
      {
        block: "PhotoHero",
        props: {
          size: "page",
          crumbs: [
            { label: "Features", href: sitemap.features },
            {
              label: info.name,
              href: `${sitemap.features}#${feature.group}`,
            },
          ],
          title: feature.name,
          text: feature.pitch,
          // Try it opens the feature (in the demo account, or on this site);
          // a feature with nothing to open shows its steps instead.
          primary: tryHref
            ? { label: "Try it", href: tryHref }
            : { label: "See how it works", href: "#demo" },
          secondary: { label: "Read the docs", href: docs.href },
          slides: [canyon(groupPhotos[feature.group].hero)],
          // The card is the clip's poster and opens it with sound: none
          // until it's published.
          film: { label: "Watch it work", href: "#what" },
          demo: feature.clip,
        },
      },
      {
        block: "FeatureSplit",
        props: {
          anchor: "what",
          eyebrow: "What it does",
          title: feature.short,
          points: feature.points.map((text) => ({ text })),
          demo: feature.clip,
          clipTitle: feature.name,
        },
      },
      {
        block: "LaunchBand",
        props: {
          anchor: "demo",
          eyebrow: feature.name,
          title: "How it works",
          ...(feature.tryIt && tryHref
            ? {
                text: feature.tryIt.demo
                  ? "Open it in the demo account and follow the steps."
                  : "See it on this site, then follow the steps.",
                primary: { label: feature.tryIt.label, href: tryHref },
                ...(feature.tryIt.demo ? { note: demoNote } : {}),
              }
            : {}),
          // PRD 106's "Try it here", beside Try it, once a feature has one.
          ...(feature.tryHere ? { secondary: feature.tryHere } : {}),
          stepLabel: "Step",
          steps: feature.steps.map((step) => ({
            name: step.title,
            text: step.text,
          })),
          docsTitle: "Read the docs",
          docs: [docs],
        },
      },
      {
        block: "CardGroup",
        props: {
          anchor: "related",
          eyebrow: "Related features",
          title: `Works well with\n${feature.name}`,
          more: { label: "All features", href: sitemap.features },
          cards: relatedFeatures(feature).map((related) => ({
            name: related.name,
            tag: featureGroupInfo[related.group].name,
            text: related.pitch,
            href: featureHref(related),
            icon: related.icon,
          })),
        },
      },
      closing,
    ],
  };
}

/** Every live feature's clip, by group, each linking to its page (PRD 104). */
export function clipLibrary(): BlockSpec {
  return {
    block: "ClipLibrary",
    props: {
      allLabel: "All",
      items: liveFeatures.map((feature) => ({
        group: featureGroupInfo[feature.group].name,
        groupKey: feature.group,
        name: feature.name,
        text: feature.pitch,
        demo: feature.clip,
        href: featureHref(feature),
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
