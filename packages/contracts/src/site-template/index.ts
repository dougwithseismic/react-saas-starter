import { buildContent, type TemplatePage } from "./build.js";
import { withFeatureClips } from "./features.js";
import { globalParts } from "./global.js";
import { homePage } from "./home.js";
import { innerPages } from "./inner.js";

export { templateAnswers } from "./answers.js";
export type {
  BlockSpec,
  NavMode,
  PresetOptions,
  TemplatePage,
} from "./build.js";
export { buildContent, expand, type Preset } from "./build.js";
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
} from "./components.js";
export {
  type SampleCourse,
  type SampleCourseLesson,
  type SampleCourseModule,
  sampleCourse,
  sampleLessonClip,
} from "./course.js";
export {
  allFeatureSections,
  demoLibrary,
  featureBand,
  featureBands,
  featureClip,
  featureDocTitles,
  featurePage,
  featureSections,
} from "./features.js";
export { templateGlossary } from "./glossary.js";
export { homeHeroBadges, homeProps, migratedHeroBadges } from "./home.js";
export {
  type ArticlePreset,
  articlePresetIds,
  articlePresets,
  articleSections,
  articleStarter,
} from "./pages/articles.js";
export { presets } from "./presets/index.js";
export {
  freeLessonPath,
  type ShowcaseForm,
  showcaseFormIds,
  showcaseForms,
  showcaseOverlayIds,
  showcaseOverlayNames,
  showcasePages,
} from "./showcases.js";
export { railwayTemplate, sitemap, versusPath } from "./sitemap.js";
export {
  fitForBusinessChapters,
  type SampleCategory,
  type SampleProduct,
  sampleIdPrefix,
  storeArt,
  storeImages,
  templateStore,
} from "./store.js";

export { competitors } from "./versus/competitors.js";
export {
  agentCommand,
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
export function templateContent(page: TemplatePage) {
  return page.content
    ? structuredClone(page.content)
    : buildContent(page.sections, { nav: page.nav });
}
