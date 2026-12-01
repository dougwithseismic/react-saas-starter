// The inner pages of the site template: about, features and their details,
// pricing, guides, the blog, comparisons, use cases and integrations,
// contact, legal, the not-found page, the coming soon and maintenance
// pages shown while the site isn't live (PRD 92), and the store's product
// and category pages (PRD 93).
import type { TemplatePage } from "./build.js";
import { aboutPage } from "./pages/about.js";
import { articleGuidePages } from "./pages/articles.js";
import { blogPage, postPages } from "./pages/blog.js";
import { changelogPage } from "./pages/changelog.js";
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
import { featurePages, featuresPage } from "./pages/features.js";
import { guidePages, guidesPage } from "./pages/guides.js";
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
import { categoryPage, productPage } from "./pages/store.js";

export const innerPages: TemplatePage[] = [
  aboutPage,
  featuresPage,
  ...featurePages,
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
  useCasesPage,
  integrationsPage,
  ...solutionPages,
  changelogPage,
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
];
