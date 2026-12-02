/*
 * One recipe per feature clip (PRD 89), a file per group of the feature
 * catalogue (PRD 104), and the montage. Add a feature by adding its recipe
 * to its group's file: `pnpm demos:record <feature>` records it,
 * `pnpm demos:publish` puts it in the media library.
 */
import { buildRecipes } from "./build";
import { growRecipes } from "./grow";
import { montageRecipes } from "./montage";
import type { Recipe } from "./recipe";
import { runRecipes } from "./run";
import { sellRecipes } from "./sell";
import { teachRecipes } from "./teach";

export { lessonRecipes } from "./lessons";
export type { Recipe } from "./recipe";

export const recipes: Recipe[] = [
  ...montageRecipes,
  ...buildRecipes,
  ...growRecipes,
  ...sellRecipes,
  ...teachRecipes,
  ...runRecipes,
];
