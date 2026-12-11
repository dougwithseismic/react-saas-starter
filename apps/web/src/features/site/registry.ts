/*
 * Every section block of the site, by the name pages store (siteBlockNames in
 * packages/contracts). The editor and the public renderer resolve these on
 * top of the basic blocks.
 */
import type { UserComponent } from "@craftjs/core";
import { AnswerCards } from "../answers/block";
import { answerPieceBlocks } from "../answers/blocks";
import { bookingBlocks } from "../bookings/blocks";
import { communityBlocks } from "../community";
import { courseBlocks } from "../courses/blocks";
import { coursePieces } from "../courses/pieces";
import { eventBlocks } from "../events/blocks";
import { GlossaryBlock } from "../glossary/block";
import { glossaryPieceBlocks } from "../glossary/blocks";
import { TermOfTheDay } from "../glossary/today-block";
import { membersBlocks } from "../members";
import { newsletterBlocks } from "../newsletter/blocks";
import { Reviews } from "../reviews/block";
import { storeBlocks } from "../store/blocks";
import { Article } from "./blocks/article";
import { EmailSignup, GatedDownload } from "./blocks/audience";
import { BookCall } from "./blocks/book-call";
import { BuiltWith } from "./blocks/built-with";
import { Alternatives, Comparison } from "./blocks/compare";
import { CostCurve } from "./blocks/cost-curve";
import { DemoLibrary, FeatureHero, FeaturePoints } from "./blocks/feature-page";
import { FeatureBand, FeatureClip, FeatureSections } from "./blocks/features";
import { Form } from "./blocks/form";
import { SiteFooter, SiteNav } from "./blocks/global";
import { LatestChange, PlanQuiz, SocialProof } from "./blocks/growth";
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
import { stackBlocks } from "./blocks/stack";
import { CustomerStory } from "./blocks/story";
import { AgentSession, OwnVsRent, VersusHero } from "./blocks/versus";
// The site's tokens and faces (Geist, Geist Mono and Tanker).
import "./kit/site.css";

export const siteResolver: Record<string, UserComponent<never>> = {
  SiteNav: SiteNav as UserComponent<never>,
  SiteFooter: SiteFooter as UserComponent<never>,
  ...homeBlocks,
  // The Operator Stack look's home sections (2026-12-05)
  ...stackBlocks,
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
  // The glossary (PRD 96), and its term of the day (part B)
  Glossary: GlossaryBlock as UserComponent<never>,
  TermOfTheDay: TermOfTheDay as UserComponent<never>,
  // Courses (PRD 99, part A)
  ...courseBlocks,
  ...coursePieces,
  // The newsletter's post and archive (PRD 100, part A)
  ...newsletterBlocks,
  // Members' home (PRD 101, part A)
  ...membersBlocks,
  // The community (PRD 102, part A1)
  ...communityBlocks,
  // Events for anyone at /events (PRD 147, part A)
  ...eventBlocks,
  // A booking type's page in pieces (PRD 156, part D)
  ...bookingBlocks,
  // An answer's and a glossary term's pages in pieces (PRD 159, part A)
  ...answerPieceBlocks,
  ...glossaryPieceBlocks,
  // "Built with Overlays →" (PRD 106)
  BuiltWith: BuiltWith as UserComponent<never>,
  // The starter against named platforms (PRD 115, part A)
  VersusHero: VersusHero as UserComponent<never>,
  OwnVsRent: OwnVsRent as UserComponent<never>,
  CostCurve: CostCurve as UserComponent<never>,
  AgentSession: AgentSession as UserComponent<never>,
  // Social proof, What's new and the plan quiz (PRD 95, part B)
  SocialProof: SocialProof as UserComponent<never>,
  LatestChange: LatestChange as UserComponent<never>,
  PlanQuiz: PlanQuiz as UserComponent<never>,
  // Verified reviews (PRD 129)
  Reviews: Reviews as UserComponent<never>,
};
