/*
 * Which feature each site block shows, for Feature spotting (PRD 106):
 * a section drawn by one of these carries `data-spot="<feature>"`, and
 * the spotting layer outlines it with the feature's name. Parts that
 * aren't blocks (an overlay's box, the search button, the cookie banner)
 * carry the attribute themselves. A key the catalogue doesn't list as
 * live is ignored, so a feature being built never shows.
 */
import type { SiteBlockName } from "@repo/contracts";

const blockFeatures: Partial<Record<SiteBlockName, string>> = {
  Form: "forms",
  SiteSearch: "site-search",
  // The contact form and the email signups feed the audience.
  ConsultForm: "audience",
  ContactIntro: "audience",
  EmailSignup: "audience",
  GatedDownload: "audience",
  AnswerCards: "answers",
  Glossary: "glossary",
  Comparison: "comparisons",
  Alternatives: "comparisons",
  CustomerStory: "comparisons",
  // The comparisons against named platforms (PRD 115); the example session
  // shows the agent tools.
  VersusHero: "comparisons",
  OwnVsRent: "comparisons",
  CostCurve: "comparisons",
  AgentSession: "agents",
  AffiliateProgram: "affiliates",
  PricingPlans: "billing",
  ProductGrid: "store",
  ProductCard: "store",
  ProductDetails: "store",
  CategoryList: "store",
  ProductGallery: "store",
  ProductBuyBox: "store",
  ProductPrice: "store",
  ProductStock: "store",
  ProductReviews: "store",
  ProductBundle: "store",
  CourseHero: "courses",
  CourseSyllabus: "courses",
  CourseList: "courses",
  CourseLessons: "courses",
  CourseEnrol: "courses",
  CoursePrice: "courses",
  CourseInstructor: "courses",
  NewsletterArchive: "newsletter",
  NewsletterSignup: "newsletter",
  NewsletterRecommendations: "newsletter",
  NewsletterPost: "newsletter",
  PostAuthors: "newsletter",
  PostTopics: "newsletter",
  PostBody: "newsletter",
  PostComments: "newsletter",
  Community: "community",
  EventDetails: "events",
  EventList: "events",
  EventCard: "events",
  EventRegister: "events",
  EventCalendar: "events",
  EventHosts: "events",
  EventAgenda: "events",
  EventVenue: "events",
  EventQuestions: "events",
  EventText: "events",
  EventCountdown: "events",
  BookingTimes: "bookings",
  BookingHost: "bookings",
  AnswerBody: "answers",
  AnswerSources: "answers",
  AnswerTopics: "answers",
  AnswerAuthor: "answers",
  AnswerNextStep: "answers",
  AnswerRelated: "answers",
  TermBody: "glossary",
  TermSources: "glossary",
  TermTopics: "glossary",
  TermAuthor: "glossary",
  TermRelated: "glossary",
  TermNextStep: "glossary",
  // Once per page: the welcome heads members' home, and a member's page is
  // one block.
  MembersWelcome: "members-home",
  MemberProfile: "members-home",
};

/** The feature a block shows, as its section's `data-spot`. */
export const spotOf = (block: string | undefined) =>
  block ? blockFeatures[block as SiteBlockName] : undefined;
