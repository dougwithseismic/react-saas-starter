// Presets for the blocks in apps/web/src/features/site/blocks/pages/ (PRD 23).
import type { Preset } from "../build.js";
import { careers } from "./careers.js";
import { featureGrid } from "./feature-grid.js";
import { imageChart } from "./image-chart.js";
import { legalText } from "./legal-text.js";
import { notFound } from "./not-found.js";
import { postArticle } from "./post-article.js";
import { statsRow } from "./stats-row.js";

export const pagesPresets: Partial<Record<string, Preset>> = {
  StatsRow: statsRow,
  ImageChart: imageChart,
  Careers: careers,
  FeatureGrid: featureGrid,
  LegalText: legalText,
  NotFound: notFound,
  PostArticle: postArticle,
};
