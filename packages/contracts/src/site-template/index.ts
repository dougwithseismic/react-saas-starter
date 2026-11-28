import { buildContent, type TemplatePage } from "./build.js";
import { globalParts } from "./global.js";
import { homePage } from "./home.js";
import { innerPages } from "./inner.js";

export type { BlockSpec, NavMode, TemplatePage } from "./build.js";
export { buildContent } from "./build.js";
export { sitemap } from "./sitemap.js";

/** Every page of the site template, with its node tree built. */
export const siteTemplate: TemplatePage[] = [
  ...globalParts,
  homePage,
  ...innerPages,
];
export function templateContent(page: TemplatePage) {
  return buildContent(page.sections, { nav: page.nav });
}
