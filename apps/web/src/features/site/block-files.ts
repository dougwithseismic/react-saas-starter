/*
 * The site's block files, loaded as a page needs them (see
 * visitor-resolver.ts). Apart from the resolver, and importing no block,
 * so the site's loader can preload a page's blocks without bringing any
 * into the app's first download.
 */
import type { UserComponent } from "@craftjs/core";

export type Block = UserComponent<never>;
type Loaded = Record<string, unknown>;

/** Each block file: the blocks it holds, by the names pages store, and its import. */
export const blockFiles: [names: string[], load: () => Promise<Loaded>][] = [
  [
    [
      "HomeHero",
      "IntroStatement",
      "FeatureTabs",
      "ServicesGrid",
      "StatsBars",
      "AboutSplit",
      "ValueMosaic",
      "TeamList",
      "CaseCards",
      "ProcessSteps",
      "BigTicker",
      "FaqList",
      "ImageCallout",
      "Testimonials",
      "LogoWall",
      "ConsultForm",
      "PostCards",
      "LetsTalk",
    ],
    () => import("./blocks/home").then((module) => module.homeBlocks),
  ],
  [
    [
      "PhotoHero",
      "PathCards",
      "BadgeMarquee",
      "CardGroup",
      "FilmSplit",
      "PlanRates",
      "AgentBand",
      "LaunchBand",
      "ScreenMosaic",
      "QuestionStack",
      "TourFilm",
      "UsePicker",
      "FeatureRows",
      "FeatureSplit",
      "FeatureGroup",
      "ClipLibrary",
      "PhotoBand",
    ],
    () => import("./blocks/stack").then((module) => module.stackBlocks),
  ],
  [
    [
      "PageHero",
      "StatsRow",
      "ImageChart",
      "Careers",
      "FeatureGrid",
      "PricingPlans",
      "ServiceDetail",
      "CaseGrid",
      "CaseStudy",
      "RelatedCards",
      "PostGrid",
      "PostArticle",
      "ContactIntro",
      "LegalText",
      "NotFound",
      "AffiliateProgram",
      "ChangelogFeed",
      "UiKit",
      "StatusBoard",
    ],
    () => import("./blocks/pages").then((module) => module.pageBlocks),
  ],
  [["BookCall"], () => import("./blocks/book-call")],
  [["AnswerCards"], () => import("../answers/block")],
  [["EmailSignup", "GatedDownload"], () => import("./blocks/audience")],
  [["Comparison", "Alternatives"], () => import("./blocks/compare")],
  [["CustomerStory"], () => import("./blocks/story")],
  [["Article"], () => import("./blocks/article")],
  [
    ["SolutionHero", "SolutionPoints", "DemoSteps", "SolutionCards"],
    () => import("./blocks/solutions"),
  ],
  [["Form"], () => import("./blocks/form")],
  [["SiteSearch"], () => import("./blocks/search")],
  [
    ["FeatureClip", "FeatureBand", "FeatureSections"],
    () => import("./blocks/features"),
  ],
  [
    ["FeatureHero", "FeaturePoints", "DemoLibrary"],
    () => import("./blocks/feature-page"),
  ],
  [["ComingSoon", "Maintenance"], () => import("./blocks/site-status")],
  [
    [
      "ProductCard",
      "ProductGrid",
      "ProductDetails",
      "CategoryList",
      "FreeDelivery",
      "DiscountCode",
    ],
    () => import("../store/blocks").then((module) => module.storeBlocks),
  ],
  [
    ["Glossary"],
    () =>
      import("../glossary/block").then((module) => ({
        Glossary: module.GlossaryBlock,
      })),
  ],
  [["TermOfTheDay"], () => import("../glossary/today-block")],
  [
    [
      "CourseHero",
      "CourseOutcomes",
      "CourseSyllabus",
      "CourseIncluded",
      "CourseTeacher",
      "CourseFaq",
      "CourseOffer",
      "CourseList",
    ],
    () => import("../courses/blocks").then((module) => module.courseBlocks),
  ],
  [
    [
      "NewsletterPost",
      "NewsletterArchive",
      "NewsletterSignup",
      "NewsletterRecommendations",
    ],
    () =>
      import("../newsletter/blocks").then((module) => module.newsletterBlocks),
  ],
  [
    [
      "MembersWelcome",
      "MembersContinue",
      "MembersCourses",
      "MembersDownloads",
      "MembersMembership",
      "MembersOrders",
      "MembersEmail",
      "MembersOffers",
      "MembersProfile",
      "MemberProfile",
      "MembersReviews",
    ],
    () => import("../members").then((module) => module.membersBlocks),
  ],
  [
    ["Community"],
    () => import("../community").then((module) => module.communityBlocks),
  ],
  [["BuiltWith"], () => import("./blocks/built-with")],
  [
    ["VersusHero", "OwnVsRent", "AgentSession"],
    () => import("./blocks/versus"),
  ],
  [["CostCurve"], () => import("./blocks/cost-curve")],
  [
    ["SocialProof", "LatestChange", "PlanQuiz"],
    () => import("./blocks/growth"),
  ],
  [["Reviews"], () => import("../reviews/block")],
];

export const loaded = new Map<string, Block>();
export const loaders = new Map<string, () => Promise<void>>();

for (const [names, load] of blockFiles) {
  let loading: Promise<void> | undefined;
  const loader = () => {
    loading ??= load().then(
      (module) => {
        for (const name of names) loaded.set(name, module[name] as Block);
      },
      (error: unknown) => {
        // A failed file (a lost connection) is asked for again next time.
        loading = undefined;
        throw error;
      },
    );
    return loading;
  };
  for (const name of names) loaders.set(name, loader);
}

/**
 * Loads the files of every block in `value`: a page's content, or anything
 * holding some (a page's whole answer with its header, footer, overlays and
 * paywalls). Resolves once they're in; a file that fails is left to the
 * block, which asks again when it draws.
 */
export function preloadBlocks(value: unknown): Promise<void> {
  const wanted = new Set<() => Promise<void>>();
  const walk = (node: unknown) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }
    const name = (node as { type?: { resolvedName?: unknown } }).type
      ?.resolvedName;
    if (typeof name === "string" && !loaded.has(name)) {
      const load = loaders.get(name);
      if (load) wanted.add(load);
    }
    for (const child of Object.values(node)) walk(child);
  };
  walk(value);
  return Promise.all([...wanted].map((load) => load().catch(() => {}))).then(
    () => {},
  );
}
