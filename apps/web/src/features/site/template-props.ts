/*
 * The content a section starts with when it's added from the Insert tab:
 * the template's. Kept apart from the block registry so the template, every
 * page's copy, loads with the editor (and the tool pages' Book a call), not
 * with every page a visitor opens.
 */
import {
  articleStarter,
  type BlockSpec,
  discountCodeDefaults,
  freeDeliveryDefaults,
  homeProps,
  latestChangeDefaults,
  planQuizDefaults,
  reviewsBlockDefaults,
  type SiteBlockName,
  siteTemplate,
  socialProofDefaults,
} from "@repo/contracts";
import { glossaryBlockDefaults } from "../glossary/block";
import { termOfTheDayDefaults } from "../glossary/today-block";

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
  if (name === "TermOfTheDay") return structuredClone(termOfTheDayDefaults);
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
  // The store's overlay blocks (PRD 95, part C), as their defaults.
  if (name === "FreeDelivery") return { ...freeDeliveryDefaults };
  if (name === "DiscountCode") return { ...discountCodeDefaults };
  // The newsletter's signup (PRD 100) isn't on a template page.
  if (name === "NewsletterSignup")
    return {
      heading: "Get the newsletter",
      text: "One email when a new issue is out. Unsubscribe in one click, any time.",
      archiveLink: true,
    };
  // The growth blocks (PRD 95, part B) aren't on a template page.
  if (name === "SocialProof") return structuredClone(socialProofDefaults);
  if (name === "LatestChange") return structuredClone(latestChangeDefaults);
  if (name === "PlanQuiz") return structuredClone(planQuizDefaults);
  // Inserted on any page, Reviews shows that page's own product or course
  // (PRD 129), whatever the template's copies name.
  if (name === "Reviews") return structuredClone(reviewsBlockDefaults);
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
