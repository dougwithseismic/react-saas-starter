// The inner pages of the site template: about, features, a page per
// feature and the demos (PRD 104), pricing, guides, the blog, comparisons
// (and those against named platforms, with their hub: PRD 115), use cases
// and integrations, the changelog, the status page (PRD 72), the UI kit
// (PRD 108), contact, legal, the not-found page, the coming soon and
// maintenance pages shown while the site isn't live (PRD 92), the store's,
// courses', newsletter's and events' system pages, and the showcases
// (PRD 106).
import type { TemplatePage } from "./build.js";
import { aboutPage } from "./pages/about.js";
import { answerTemplatePage } from "./pages/answers.js";
import { articleGuidePages } from "./pages/articles.js";
import { blogPage, postPages } from "./pages/blog.js";
import { bookingTypePage } from "./pages/bookings.js";
import { changelogPage } from "./pages/changelog.js";
import { communityPage } from "./pages/community.js";
import {
  alternativesPage,
  comparisonPage,
  storyPage,
} from "./pages/compare.js";
import {
  contactPage,
  notFoundPage,
  privacyPage,
  termsPage,
} from "./pages/contact.js";
import { courseListPage, coursePage } from "./pages/courses.js";
import { eventPage, eventsListPage } from "./pages/events.js";
import { demosPage, featurePages, featuresPage } from "./pages/features.js";
import { glossaryTermTemplatePage } from "./pages/glossary.js";
import { guidePages, guidesPage } from "./pages/guides.js";
import { memberProfilePage, membersHomePage } from "./pages/members.js";
import {
  newsletterArchivePage,
  newsletterPostPage,
} from "./pages/newsletter.js";
import { partnersPage } from "./pages/partners.js";
import { pricingPage } from "./pages/pricing.js";
import { comingSoonPage, maintenancePage } from "./pages/site-status.js";
import {
  integrationsPage,
  solutionPages,
  useCasesPage,
} from "./pages/solutions.js";
import { statusPage } from "./pages/status.js";
import { categoryPage, productPage } from "./pages/store.js";
import { uiKitPage } from "./pages/ui-kit.js";
import { showcasePages } from "./showcases.js";
import {
  alternativesPages,
  versusHubPage,
  versusPages,
} from "./versus/pages.js";

export const innerPages: TemplatePage[] = [
  aboutPage,
  featuresPage,
  ...featurePages,
  demosPage,
  pricingPage,
  guidesPage,
  ...guidePages,
  ...articleGuidePages,
  blogPage,
  ...postPages,
  partnersPage,
  comparisonPage,
  alternativesPage,
  storyPage,
  // Every comparison by group, and a page per named platform (PRD 115),
  // and its "Alternatives to" page (part B).
  versusHubPage,
  ...versusPages,
  ...alternativesPages,
  useCasesPage,
  integrationsPage,
  ...solutionPages,
  changelogPage,
  // The status page (PRD 72).
  statusPage,
  // The UI kit, live (PRD 108, part C2).
  uiKitPage,
  contactPage,
  termsPage,
  privacyPage,
  notFoundPage,
  comingSoonPage,
  maintenancePage,
  // The store's system pages (PRD 93, part A).
  productPage,
  categoryPage,
  // The courses' system pages (PRD 99, part A).
  coursePage,
  courseListPage,
  // The newsletter's system pages (PRD 100, part A).
  newsletterPostPage,
  newsletterArchivePage,
  // Members' home (PRD 101, part A) and a member's page (part A2).
  membersHomePage,
  memberProfilePage,
  // The community system page (PRD 102, part A1).
  communityPage,
  // Events' system pages (PRD 147, part A).
  eventPage,
  eventsListPage,
  // A booking type's system page (PRD 156, part D).
  bookingTypePage,
  // An answer's and a glossary term's system pages (PRD 159, part A).
  answerTemplatePage,
  glossaryTermTemplatePage,
  // The site showing itself off (PRD 106): its overlays, Get started and
  // the members' guide.
  ...showcasePages,
];
