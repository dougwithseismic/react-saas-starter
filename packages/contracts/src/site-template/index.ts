import { buildContent, type TemplatePage } from "./build.js";
import { withSampleSections } from "./components.js";
import { withFeatureClips } from "./features.js";
import { globalParts } from "./global.js";
import { formerHome, homePage } from "./home.js";
import { innerPages } from "./inner.js";
import { formerFeatures } from "./pages/features.js";

export { templateAnswers } from "./answers.js";
export type {
  BlockSpec,
  NavMode,
  PresetOptions,
  TemplatePage,
} from "./build.js";
export { buildContent, expand, type Preset } from "./build.js";
export { type SampleChatLine, templateChat } from "./chat.js";
export {
  type SampleSpace,
  type SampleSpacePost,
  templateCommunity,
} from "./community.js";
export {
  featureCardIcons,
  type TemplateComponent,
  templateComponents,
  withEachSampleSet,
  withSampleComponents,
  withSampleSections,
} from "./components.js";
export {
  type SampleCourse,
  type SampleCourseLesson,
  type SampleCourseModule,
  sampleCourse,
  sampleLessonClip,
} from "./course.js";
export {
  allFeatureGroups,
  allFeatureSections,
  clipLibrary,
  closingBand,
  featureBand,
  featureBands,
  featureClip,
  featureDocTitles,
  featureGroup,
  featurePage,
  featureSections,
} from "./features.js";
export { templateGlossary } from "./glossary.js";
export { homeHeroBadges, homeProps, migratedHeroBadges } from "./home.js";
export {
  type SampleNewsletterPost,
  templateFirstMonthIssue,
  templateNewsletterIssue,
  templateNewsletterIssues,
  templatePricingIssue,
} from "./newsletter-issue.js";
export {
  type ArticlePreset,
  articlePresetIds,
  articlePresets,
  articleSections,
  articleStarter,
} from "./pages/articles.js";
export {
  type EventStartingDesign,
  eventPageSections,
  eventStartingDesigns,
} from "./pages/event-designs.js";
export { templatePolls } from "./polls.js";
export { presets } from "./presets/index.js";
export {
  freeLessonPath,
  launchChecklistLine,
  type ShowcaseForm,
  showcaseFormIds,
  showcaseForms,
  showcaseOverlayIds,
  showcaseOverlayNames,
  showcasePages,
} from "./showcases.js";
export {
  alternativesPath,
  railwayTemplate,
  sitemap,
  starterCode,
  versusPath,
} from "./sitemap.js";
export {
  fitForBusinessChapters,
  type SampleCategory,
  type SampleProduct,
  sampleIdPrefix,
  storeArt,
  storeImages,
  templateStore,
} from "./store.js";
export { isSampleConversation, templateSupport } from "./support.js";

export { competitors } from "./versus/competitors.js";
export {
  agentCommand,
  alternativesPage as competitorAlternativesPage,
  alternativesPages,
  buildVersusHub,
  checkCompetitors,
  competitorIssues,
  ourCost,
  ownedHere,
  theirWins,
  versusHubPage,
  versusPage,
  versusPages,
} from "./versus/pages.js";
export {
  type Competitor,
  type CompetitorAlternatives,
  type CompetitorGroup,
  type CompetitorRow,
  competitorGroups,
  type Source as CompetitorSource,
} from "./versus/types.js";

/**
 * Every page of the site template, with its node tree built, and each page
 * that sells a feature carrying its clip (PRD 91).
 */
export const siteTemplate: TemplatePage[] = withFeatureClips([
  ...globalParts,
  homePage,
  ...innerPages,
]);
/** The home page before the Operator Stack look, with its clips (home.ts). */
export const formerHomePage: TemplatePage =
  withFeatureClips([formerHome])[0] ?? formerHome;
/** The features page before the Operator Stack look (pages/features.ts). */
export const formerFeaturesPage: TemplatePage = formerFeatures;
/**
 * A template page's node tree. With `sampleSections`, as the site patch,
 * Install site template and site:reset write it: its stock Let's talk
 * section and plain hero as instances of the sample components
 * (withSampleSections, PRD 78 part B3). Without, those stay plain sections,
 * for a preview or test that draws the page with no components to read
 * (the about page's cards are instances either way, part A2).
 */
export function templateContent(
  page: TemplatePage,
  { sampleSections = false }: { sampleSections?: boolean } = {},
) {
  if (page.content) return structuredClone(page.content);
  const sections = sampleSections
    ? withSampleSections(page.sections)
    : page.sections;
  return buildContent(sections, { nav: page.nav });
}
