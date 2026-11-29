// The inner pages of the site template: about, features and their details,
// pricing, guides, the blog, comparisons, use cases and integrations,
// contact, legal and the not-found page.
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
import { featurePages, featuresPage } from "./pages/features.js";
import { guidePages, guidesPage } from "./pages/guides.js";
import { partnersPage } from "./pages/partners.js";
import { pricingPage } from "./pages/pricing.js";
import {
  integrationsPage,
  solutionPages,
  useCasesPage,
} from "./pages/solutions.js";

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
];
