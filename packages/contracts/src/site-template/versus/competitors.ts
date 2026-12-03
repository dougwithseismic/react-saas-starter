/*
 * Every platform the starter is compared with (PRD 115), in the order the
 * footer and /compare list them within their group. Adding one is adding
 * its file next to kajabi.ts and its name here: the page, its card on
 * /compare, its footer link and its bar in the creators' cost chart follow,
 * and the site patch adds the page to a site that doesn't have it.
 */
import { kajabi } from "./kajabi.js";
import type { Competitor } from "./types.js";

export const competitors: Competitor[] = [kajabi];
