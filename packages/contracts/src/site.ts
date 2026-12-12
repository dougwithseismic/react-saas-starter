// The marketing site is built from pages in the page editor. These are the
// site's own section blocks (on top of the basic blocks in pages.ts), the
// addresses the app keeps for itself, and the two global parts every page
// shares.

/** Section blocks of the site template. The renderer resolves only these. */
export const siteBlockNames = [
  // Global parts
  "SiteNav",
  "SiteFooter",
  // Home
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
  // The Operator Stack look's home sections (2026-12-05)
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
  // The tour film, the uses picker and the feature rows (2026-12-06)
  "TourFilm",
  "UsePicker",
  "FeatureRows",
  // The selling pages in the same look (PRD 133, part A): a feature with
  // its clip, a group of features on /features, the demos library and the
  // photo band that closes a page.
  "FeatureSplit",
  "FeatureGroup",
  "ClipLibrary",
  "PhotoBand",
  // Inner pages
  "PageHero",
  "PricingPlans",
  "StatsRow",
  "ImageChart",
  "Careers",
  "FeatureGrid",
  "ServiceDetail",
  "CaseGrid",
  "CaseStudy",
  "PostGrid",
  "PostArticle",
  "ContactIntro",
  "LegalText",
  "NotFound",
  "RelatedCards",
  "AffiliateProgram",
  "ChangelogFeed",
  "BookCall",
  // Answers library (PRD 34)
  "AnswerCards",
  // Audience (PRD 35)
  "EmailSignup",
  "GatedDownload",
  // Comparisons and case studies (PRD 37)
  "Comparison",
  "Alternatives",
  "CustomerStory",
  // Long-form writing (PRD 39)
  "Article",
  // Use-case and integration pages (PRD 55)
  "SolutionHero",
  "SolutionPoints",
  "DemoSteps",
  "SolutionCards",
  // Forms (PRD 73)
  "Form",
  // Site search (PRD 80, part F)
  "SiteSearch",
  // The features and their demo clips (PRD 91)
  "FeatureClip",
  "FeatureBand",
  "FeatureSections",
  // A page per feature, and the demos page (PRD 104)
  "FeatureHero",
  "FeaturePoints",
  "DemoLibrary",
  // Coming soon and maintenance mode (PRD 92)
  "ComingSoon",
  "Maintenance",
  // The store (PRD 93, part A)
  "ProductCard",
  "ProductGrid",
  "ProductDetails",
  "CategoryList",
  // A product's page in pieces (PRD 156, part A1): each reads the page's
  // product, or the one picked in its panel on any other page.
  "ProductGallery",
  "ProductBuyBox",
  "ProductPrice",
  "ProductStock",
  "ProductReviews",
  "ProductBundle",
  // The glossary (PRD 96), and its term of the day (part B)
  "Glossary",
  "TermOfTheDay",
  // Courses (PRD 99, part A)
  "CourseHero",
  "CourseOutcomes",
  "CourseSyllabus",
  "CourseIncluded",
  "CourseTeacher",
  "CourseFaq",
  "CourseOffer",
  "CourseList",
  // A course's page in pieces (PRD 156, part C1): each reads the page's
  // course, or the one the editor previews.
  "CourseLessons",
  "CourseEnrol",
  "CoursePrice",
  "CourseInstructor",
  // The newsletter (PRD 100, part A)
  "NewsletterPost",
  "NewsletterArchive",
  "NewsletterSignup",
  // Recommendations (PRD 100, part C2)
  "NewsletterRecommendations",
  // A post's page in pieces (PRD 156, part B): its authors, its topics,
  // its body with the paywall break and its comments.
  "PostAuthors",
  "PostTopics",
  "PostBody",
  "PostComments",
  // Members' home (PRD 101, part A)
  "MembersWelcome",
  "MembersContinue",
  "MembersCourses",
  "MembersDownloads",
  "MembersMembership",
  "MembersOrders",
  "MembersEmail",
  "MembersOffers",
  // Member profiles (PRD 101, part A2): the member's own, and its page.
  "MembersProfile",
  "MemberProfile",
  // The community (PRD 102, part A1)
  "Community",
  // Events for anyone (PRD 147, part A)
  "EventDetails",
  "EventList",
  "EventCard",
  // An event's page in pieces (PRD 155, part B): each reads the page's
  // event, or the one picked in its panel on any other page.
  "EventRegister",
  "EventCalendar",
  "EventHosts",
  "EventAgenda",
  "EventVenue",
  "EventQuestions",
  "EventText",
  "EventCountdown",
  // The UI kit, live (PRD 108, part C2)
  "UiKit",
  // The site shows itself off (PRD 106): "Built with Overlays →"
  "BuiltWith",
  // The starter against named platforms (PRD 115, part A)
  "VersusHero",
  "OwnVsRent",
  "CostCurve",
  "AgentSession",
  // The status page (PRD 72, part A)
  "StatusBoard",
  // Real counts, the newest changelog entry and a plan quiz, for overlays
  // and pages alike (PRD 95, part B)
  "SocialProof",
  "LatestChange",
  "PlanQuiz",
  // The store's overlay starters (PRD 95, part C): Free delivery goes on
  // pages too; Discount code only in an overlay, whose code the server adds
  "FreeDelivery",
  "DiscountCode",
  // Verified reviews (PRD 129): a product's, a course's or the community's
  // rating and reviews on any page, and a member's own in members' home
  "Reviews",
  "MembersReviews",
  // A booking type's page in pieces (PRD 156, part D): its open times and
  // form, and its host.
  "BookingTimes",
  "BookingHost",
  // An answer's page in pieces (PRD 159, part A).
  "AnswerBody",
  "AnswerSources",
  "AnswerTopics",
  "AnswerAuthor",
  "AnswerNextStep",
  "AnswerRelated",
  // A glossary term's page in pieces (PRD 159, part A).
  "TermBody",
  "TermSources",
  "TermTopics",
  "TermAuthor",
  "TermRelated",
  "TermNextStep",
] as const;
export type SiteBlockName = (typeof siteBlockNames)[number];
/**
 * The marketing blocks of PRD 95, part B, and Reviews (PRD 129): the
 * editor lists them together.
 */
export const growthBlockNames = [
  "SocialProof",
  "LatestChange",
  "PlanQuiz",
  "Reviews",
] as const satisfies readonly SiteBlockName[];

/**
 * The pieces of an event's page (PRD 155, part B). Insert puts them into
 * the selected column, as it does a Text, rather than as a new section;
 * one on the page itself draws its own band.
 */
export const eventPieceBlockNames = [
  "EventRegister",
  "EventCalendar",
  "EventHosts",
  "EventAgenda",
  "EventVenue",
  "EventQuestions",
  "EventText",
  "EventCountdown",
] as const satisfies readonly SiteBlockName[];

/** Whether a block (by name) is one of an event's pieces. */
export const isEventPieceBlock = (name: string | undefined) =>
  (eventPieceBlockNames as readonly (string | undefined)[]).includes(name);

/**
 * The pieces of a product's page (PRD 156, part A1), inserted as an
 * event's are.
 */
export const productPieceBlockNames = [
  "ProductGallery",
  "ProductBuyBox",
  "ProductPrice",
  "ProductStock",
  "ProductReviews",
  "ProductBundle",
] as const satisfies readonly SiteBlockName[];

/** Whether a block (by name) is one of a product's pieces. */
export const isProductPieceBlock = (name: string | undefined) =>
  (productPieceBlockNames as readonly (string | undefined)[]).includes(name);

/**
 * The pieces of a post's page (PRD 156, part B), inserted as an event's
 * are. Each shows the page's post.
 */
export const postPieceBlockNames = [
  "PostAuthors",
  "PostTopics",
  "PostBody",
  "PostComments",
] as const satisfies readonly SiteBlockName[];

/** Whether a block (by name) is one of a post's pieces. */
export const isPostPieceBlock = (name: string | undefined) =>
  (postPieceBlockNames as readonly (string | undefined)[]).includes(name);

/**
 * The pieces of a course's page (PRD 156, part C1), inserted as an
 * event's are.
 */
export const coursePieceBlockNames = [
  "CourseLessons",
  "CourseEnrol",
  "CoursePrice",
  "CourseInstructor",
] as const satisfies readonly SiteBlockName[];

/** Whether a block (by name) is one of a course's pieces. */
export const isCoursePieceBlock = (name: string | undefined) =>
  (coursePieceBlockNames as readonly (string | undefined)[]).includes(name);

/**
 * The pieces of a booking type's page (PRD 156, part D), inserted as an
 * event's are. Each shows the page's type.
 */
export const bookingPieceBlockNames = [
  "BookingTimes",
  "BookingHost",
] as const satisfies readonly SiteBlockName[];

/**
 * The pieces of an answer's page (PRD 159, part A), inserted as a post's
 * or booking type's are. Each shows the page's answer.
 */
export const answerPieceBlockNames = [
  "AnswerBody",
  "AnswerSources",
  "AnswerTopics",
  "AnswerAuthor",
  "AnswerNextStep",
  "AnswerRelated",
] as const satisfies readonly SiteBlockName[];

/** Whether a block (by name) is one of an answer's pieces. */
export const isAnswerPieceBlock = (name: string | undefined) =>
  (answerPieceBlockNames as readonly (string | undefined)[]).includes(name);

/**
 * The pieces of a glossary term's page (PRD 159, part A), inserted as a
 * post's or booking type's are. Each shows the page's term.
 */
export const glossaryPieceBlockNames = [
  "TermBody",
  "TermSources",
  "TermTopics",
  "TermAuthor",
  "TermRelated",
  "TermNextStep",
] as const satisfies readonly SiteBlockName[];

/** Whether a block (by name) is one of a glossary term's pieces. */
export const isGlossaryPieceBlock = (name: string | undefined) =>
  (glossaryPieceBlockNames as readonly (string | undefined)[]).includes(name);

/**
 * Whether a block (by name) is one of an event's, a product's, a post's,
 * a course's, a booking type's, an answer's or a glossary term's pieces.
 */
export const isPieceBlock = (name: string | undefined) =>
  isEventPieceBlock(name) ||
  isProductPieceBlock(name) ||
  isPostPieceBlock(name) ||
  isCoursePieceBlock(name) ||
  (bookingPieceBlockNames as readonly (string | undefined)[]).includes(name) ||
  isAnswerPieceBlock(name) ||
  isGlossaryPieceBlock(name);

/**
 * How many items a block's lists hold: the editor's "Add" stops here and
 * `import_page` refuses more (PRD 66).
 */
export const blockListLimits = {
  StatsRow: { items: 4 },
  FeatureGrid: { items: 9 },
  SolutionPoints: { items: 6 },
  SolutionCards: { cards: 8 },
  ProcessSteps: { steps: 8 },
  Testimonials: { items: 8 },
  LogoWall: { items: 13 },
  FaqList: { items: 20 },
  LegalText: { sections: 20 },
  FeatureBand: { items: 24 },
  FeatureSections: { items: 60 },
  FeaturePoints: { items: 6 },
  DemoLibrary: { items: 80 },
  FeatureSplit: { points: 6 },
  FeatureGroup: { items: 60 },
  ClipLibrary: { items: 80 },
} as const satisfies Partial<Record<SiteBlockName, Record<string, number>>>;

/**
 * How many case studies (CustomerStory blocks) on a page still wait for the
 * client's approval. A page with any can't be published (PRD 37).
 */
export function storiesAwaitingApproval(
  content: Record<
    string,
    { type: { resolvedName: string }; props?: Record<string, unknown> }
  >,
) {
  return Object.values(content).filter(
    (node) =>
      node.type.resolvedName === "CustomerStory" &&
      node.props?.approved !== true,
  ).length;
}

/** The page at "/" uses this address. */
export const homeSlug = "home";
/** The page shown at an address that has no page. */
export const notFoundSlug = "not-found";
/** The header and footer every public page shares, edited like pages. */
export const siteParts = {
  header: "site-header",
  footer: "site-footer",
} as const;
export const sitePartSlugs: readonly string[] = Object.values(siteParts);
/** The header's and footer's blocks: they belong in those parts only. */
export const sitePartBlockNames: readonly string[] = ["SiteNav", "SiteFooter"];

// First path segments the app routes itself; a page can't take them.
export const reservedPaths = [
  "account",
  "admin",
  "affiliates",
  "api",
  "dashboard",
  "email",
  "forgot-password",
  "invitations",
  "onboarding",
  // Organisation settings (PRD 90); the old address redirects to them.
  "organisation",
  "organisations",
  "p",
  "reset-password",
  "sign-in",
  "sign-up",
  // The guessed addresses that redirect to those two (`appAliases`).
  "login",
  "signup",
  "two-factor",
  "tools",
  // Answers library (PRD 34)
  "answers",
  "authors",
  "topics",
  // Public docs (PRD 40)
  "docs",
  // Uploaded files (PRD 75)
  "media",
  // Preview links (PRD 81, part B)
  "preview",
  // Overlays (PRD 79, part C): pages without an address, like the header.
  "overlays",
  // The coming soon and maintenance pages (PRD 92), which have no address.
  "site-status",
  // The glossary (PRD 96)
  "glossary",
  // The store's cart and checkout (PRD 93, part B).
  "cart",
  "checkout",
  // The web service's health check, answered by Caddy (deploy/Caddyfile).
  "healthz",
  // The store (PRD 93): products, categories, and its system pages.
  "products",
  "shop",
  "store",
  // Courses (PRD 99): the list, each course, and its lessons' folder; and
  // each certificate of completion's page (part B2).
  "courses",
  "certificates",
  // The newsletter (PRD 100): the archive, each post and its system pages,
  // and the branded click redirect (/l/<token>).
  "newsletter",
  "l",
  // Product feeds (PRD 103): the files ad platforms fetch.
  "feeds",
  // Members (PRD 101): members' home's system page, and each member's
  // profile at /members/<handle> (part A2).
  "members",
  // The community (PRD 102): its home, spaces and threads, and its system
  // page. An owner can move it elsewhere in Site settings → Community.
  "community",
  // Events (PRD 147): the list, each event and their system pages; each
  // ticket's page at its signed link (part B); and the door page (C1).
  "events",
  "tickets",
  "door",
  // An attendee's answer to the after-event email (C2), at its signed link.
  "feedback",
  // The UI kit's frames, which /ui-kit draws its components in (PRD 108,
  // part C2).
  "ui-kit-frame",
  // Short links and their QR codes (PRD 148): /go/<key>.
  "go",
  // Paid one-to-one sessions (PRD 153): the booking pages at /book, and
  // each booking's page at its signed link.
  "book",
  "bookings",
] as const;

/** The public address of a page: "/" for home, "/<slug>" otherwise. */
export function pagePath(slug: string) {
  return slug === homeSlug ? "/" : `/${slug}`;
}
/** The slug a public address shows: "/" is home, "/a/b/" is "a/b". */
export function slugFromPath(path: string) {
  const slug = path.replace(/^\/+|\/+$/g, "").toLowerCase();
  return slug === "" ? homeSlug : slug;
}
/**
 * A path as the server's router reads it: percent-escapes decoded, so
 * "/%C3%BCber-uns" and "/über-uns" are one address. Like Hono, it keeps "%25"
 * as it is, and leaves a malformed escape alone.
 */
export function decodedPath(path: string) {
  try {
    return decodeURI(path.replace(/%25/g, "%2525"));
  } catch {
    return path;
  }
}
// Paths the API and its reference own (deploy/Caddyfile's @backend sends them
// to the server); never a page, and never an old address that redirects.
export const backendPath =
  /^\/(api|docs\/api(?:-v1)?|openapi\.json|health|r|go)(\/|$)|^\/(answers|changelog|status|docs\/changes)\/rss\.xml$/i;

/** Whether page content links to `path`: some value in it is that whole address. */
export const contentLinksTo = (content: unknown, path: string) =>
  content != null && JSON.stringify(content).includes(JSON.stringify(path));

/** As many links as the editor lets a footer column hold. */
export const footerColumnLinks = 16;
