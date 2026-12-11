/*
 * The site's block files, loaded as a page needs them (see
 * visitor-resolver.ts). Apart from the resolver, and importing no block,
 * so the site's loader can preload a page's blocks without bringing any
 * into the app's first download.
 */
import type { UserComponent } from "@craftjs/core";
import {
  answerPieceBlockNames,
  bookingPieceBlockNames,
  coursePieceBlockNames,
  eventPieceBlockNames,
  glossaryPieceBlockNames,
  postPieceBlockNames,
  productPieceBlockNames,
} from "@repo/contracts";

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
      ...productPieceBlockNames,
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
    [...coursePieceBlockNames],
    () => import("../courses/pieces").then((module) => module.coursePieces),
  ],
  [
    [
      "NewsletterPost",
      "NewsletterArchive",
      "NewsletterSignup",
      "NewsletterRecommendations",
      ...postPieceBlockNames,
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
  [
    ["EventDetails", "EventList", "EventCard", ...eventPieceBlockNames],
    () => import("../events/blocks").then((module) => module.eventBlocks),
  ],
  [
    [...bookingPieceBlockNames],
    () => import("../bookings/blocks").then((module) => module.bookingBlocks),
  ],
  [
    [...answerPieceBlockNames],
    () =>
      import("../answers/blocks").then((module) => module.answerPieceBlocks),
  ],
  [
    [...glossaryPieceBlockNames],
    () =>
      import("../glossary/blocks").then((module) => module.glossaryPieceBlocks),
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

/** A block file that didn't load: what the resolver's blocks draw nothing for. */
export class BlockFileError extends Error {
  constructor(names: string[], cause: unknown) {
    super(`The file for ${names.join(", ")} didn't load.`, { cause });
    this.name = "BlockFileError";
  }
}

for (const [names, load] of blockFiles) {
  let loading: Promise<void> | undefined;
  const loader = () => {
    loading ??= load()
      .then((module) => {
        // None when the page is reloading onto a new build (main.tsx).
        if (!module) throw new Error("The page is reloading.");
        for (const name of names) loaded.set(name, module[name] as Block);
      })
      .catch((error: unknown) => {
        // A failed file (a lost connection) is asked for again next time.
        loading = undefined;
        throw new BlockFileError(names, error);
      });
    return loading;
  };
  for (const name of names) loaders.set(name, loader);
}

/** Loads one block's file, as preloadBlocks does for a page's. */
export const preloadBlock = (name: string): Promise<void> =>
  loaders
    .get(name)?.()
    .catch(() => {}) ?? Promise.resolve();

/**
 * Loads every block's file: the server render does once, before its first
 * page, so no page it draws waits for one (a section that waits draws
 * nothing in the server's HTML).
 */
export function loadAllBlocks(): Promise<void> {
  return Promise.all([...new Set(loaders.values())].map((load) => load())).then(
    () => {},
  );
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
