/*
 * Every section block of the site, by the name pages store (siteBlockNames in
 * packages/contracts). The editor and the public renderer resolve these on
 * top of the basic blocks.
 */
import type { UserComponent } from "@craftjs/core";
import {
  articleStarter,
  type BlockSpec,
  homeProps,
  type SiteBlockName,
  siteTemplate,
} from "@repo/contracts";
import { AnswerCards } from "../answers/block";
import { courseBlocks } from "../courses/blocks";
import { GlossaryBlock, glossaryBlockDefaults } from "../glossary/block";
import { newsletterBlocks } from "../newsletter/blocks";
import { storeBlocks } from "../store/blocks";
import { Article } from "./blocks/article";
import { EmailSignup, GatedDownload } from "./blocks/audience";
import { BookCall } from "./blocks/book-call";
import { Alternatives, Comparison } from "./blocks/compare";
import { DemoLibrary, FeatureHero, FeaturePoints } from "./blocks/feature-page";
import { FeatureBand, FeatureClip, FeatureSections } from "./blocks/features";
import { Form } from "./blocks/form";
import { SiteFooter, SiteNav } from "./blocks/global";
import { homeBlocks } from "./blocks/home";
import { pageBlocks } from "./blocks/pages";
import { SiteSearch } from "./blocks/search";
import { ComingSoon, Maintenance } from "./blocks/site-status";
import {
  DemoSteps,
  SolutionCards,
  SolutionHero,
  SolutionPoints,
} from "./blocks/solutions";
import { CustomerStory } from "./blocks/story";
// Inter comes with the app's base styles (@repo/ui); Tanker is self-hosted
// by kit/site.css.
import "./kit/site.css";

export const siteResolver: Record<string, UserComponent<never>> = {
  SiteNav: SiteNav as UserComponent<never>,
  SiteFooter: SiteFooter as UserComponent<never>,
  ...homeBlocks,
  ...pageBlocks,
  BookCall: BookCall as UserComponent<never>,
  // Answers library (PRD 34)
  AnswerCards: AnswerCards as UserComponent<never>,
  EmailSignup: EmailSignup as UserComponent<never>,
  GatedDownload: GatedDownload as UserComponent<never>,
  // Comparisons and case studies (PRD 37)
  Comparison: Comparison as UserComponent<never>,
  Alternatives: Alternatives as UserComponent<never>,
  CustomerStory: CustomerStory as UserComponent<never>,
  // Long-form writing (PRD 39)
  Article: Article as UserComponent<never>,
  // Use-case and integration pages (PRD 55)
  SolutionHero: SolutionHero as UserComponent<never>,
  SolutionPoints: SolutionPoints as UserComponent<never>,
  DemoSteps: DemoSteps as UserComponent<never>,
  SolutionCards: SolutionCards as UserComponent<never>,
  // Forms (PRD 73)
  Form: Form as UserComponent<never>,
  // Site search (PRD 80, part F)
  SiteSearch: SiteSearch as UserComponent<never>,
  // The features and their demo clips (PRD 91)
  FeatureClip: FeatureClip as UserComponent<never>,
  FeatureBand: FeatureBand as UserComponent<never>,
  FeatureSections: FeatureSections as UserComponent<never>,
  // A page per feature, and the demos page (PRD 104)
  FeatureHero: FeatureHero as UserComponent<never>,
  FeaturePoints: FeaturePoints as UserComponent<never>,
  DemoLibrary: DemoLibrary as UserComponent<never>,
  // Coming soon and maintenance mode (PRD 92)
  ComingSoon: ComingSoon as UserComponent<never>,
  Maintenance: Maintenance as UserComponent<never>,
  // The store's catalogue (PRD 93, part A)
  ...storeBlocks,
  // The glossary (PRD 96)
  Glossary: GlossaryBlock as UserComponent<never>,
  // Courses (PRD 99, part A)
  ...courseBlocks,
  // The newsletter's post and archive (PRD 100, part A)
  ...newsletterBlocks,
};

function find(specs: BlockSpec[], name: string): BlockSpec | undefined {
  for (const spec of specs) {
    if (spec.block === name) return spec;
    const inner = spec.children && find(spec.children, name);
    if (inner) return inner;
  }
  return undefined;
}

/** The content a section starts with when added from the Insert tab: the template's. */
export function templateProps(name: SiteBlockName): Record<string, unknown> {
  // The template's articles are whole guides; a new one starts as a skeleton.
  if (name === "Article") return structuredClone(articleStarter);
  if (name === "Form")
    return {
      layout: "split",
      tone: "light",
      kicker: "Get in touch",
      title: "Tell us what you need",
      text: "A few questions, and we'll come back to you within a working day.",
    };
  if (name === "Glossary") return structuredClone(glossaryBlockDefaults);
  if (name === "SiteSearch")
    return {
      tone: "light",
      kicker: "Search",
      title: "What are you looking for?",
      text: "Search every page, answer and guide on the site.",
      placeholder: "Search the site",
    };
  // The store's blocks (PRD 93) start as they'd sit on an ordinary page:
  // the template only shows them on the store's own pages.
  if (name === "ProductGrid")
    return {
      heading: "Featured products",
      source: "all",
      columns: 4,
      columnsTablet: 3,
      columnsMobile: 2,
      limit: 8,
      filters: false,
      loadMore: false,
    };
  if (name === "ProductCard") return { ratio: "portrait", width: "narrow" };
  if (name === "CategoryList")
    return {
      heading: "Shop by category",
      parent: "top",
      layout: "cards",
      columns: 3,
      showCounts: true,
      showImages: true,
    };
  // The newsletter's signup (PRD 100) isn't on a template page.
  if (name === "NewsletterSignup")
    return {
      heading: "Get the newsletter",
      text: "One email when a new issue is out. Unsubscribe in one click, any time.",
      archiveLink: true,
    };
  for (const page of siteTemplate) {
    const spec = find(page.sections, name);
    if (!spec) continue;
    const props = structuredClone(spec.props ?? {});
    // The template's story is approved; a new one waits for its client.
    if (name === "CustomerStory") props.approved = false;
    return props;
  }
  // Home blocks no page shows any more start from the home library's copy.
  return homeProps(name);
}
