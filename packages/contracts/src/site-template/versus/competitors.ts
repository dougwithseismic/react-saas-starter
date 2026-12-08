/*
 * Every platform WithSeismic Starter is compared with (PRD 115), in the order the
 * footer and /compare list them within their group. Adding one is adding
 * its file next to kajabi.ts and its name here: the page, its card on
 * /compare, its footer link and its bars in the cost charts follow, and the
 * site patch adds the page to a site that doesn't have it. The research
 * behind every entry is in docs/market/ (creators-ai.md, sites-commerce.md)
 * and docs/MARKET.md.
 */
import { circle } from "./circle.js";
import { framer } from "./framer.js";
import { ghost } from "./ghost.js";
import { kajabi } from "./kajabi.js";
import { lovable } from "./lovable.js";
import { shopify } from "./shopify.js";
import { skool } from "./skool.js";
import { substack } from "./substack.js";
import type { Competitor } from "./types.js";
import { webflow } from "./webflow.js";
import { wordpress } from "./wordpress.js";

export const competitors: Competitor[] = [
  // Creators
  kajabi,
  skool,
  substack,
  circle,
  ghost,
  // Sites
  webflow,
  framer,
  wordpress,
  // Commerce
  shopify,
  // Builders
  lovable,
];
