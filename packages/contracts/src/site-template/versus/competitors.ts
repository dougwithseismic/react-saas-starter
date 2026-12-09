/*
 * Every platform WithSeismic Starter is compared with (PRD 115), in the order
 * /compare lists them within their group and the footer lists the ones marked
 * for it. Adding one is adding its file next
 * to kajabi.ts and its name here: its comparison page, its alternatives page,
 * its card and row on /compare and its bars in the cost charts follow, and
 * the site patch adds both pages to a site that doesn't have them. Entries
 * with `footer: true` also get a link in the footer's Compare column. The
 * research behind every entry is in docs/market/ (creators-ai.md,
 * sites-commerce.md, versus-part-b.md) and docs/MARKET.md.
 */
import { beehiiv } from "./beehiiv.js";
import { bolt } from "./bolt.js";
import { bubble } from "./bubble.js";
import { circle } from "./circle.js";
import { framer } from "./framer.js";
import { ghost } from "./ghost.js";
import { gumroad } from "./gumroad.js";
import { kajabi } from "./kajabi.js";
import { kit } from "./kit.js";
import { lovable } from "./lovable.js";
import { makerkit } from "./makerkit.js";
import { mightyNetworks } from "./mighty-networks.js";
import { openSaas } from "./open-saas.js";
import { patreon } from "./patreon.js";
import { podia } from "./podia.js";
import { shipfast } from "./shipfast.js";
import { shopify } from "./shopify.js";
import { skool } from "./skool.js";
import { squarespace } from "./squarespace.js";
import { substack } from "./substack.js";
import { supastarter } from "./supastarter.js";
import { teachable } from "./teachable.js";
import { thinkific } from "./thinkific.js";
import type { Competitor } from "./types.js";
import { v0 } from "./v0.js";
import { webflow } from "./webflow.js";
import { wix } from "./wix.js";
import { wordpress } from "./wordpress.js";

export const competitors: Competitor[] = [
  // The first ten, in the order the footer has listed them since part A.
  kajabi,
  skool,
  substack,
  circle,
  ghost,
  webflow,
  framer,
  wordpress,
  shopify,
  lovable,
  // Part B. /compare shows each group's in this order, after part A's.
  teachable,
  thinkific,
  podia,
  mightyNetworks,
  patreon,
  beehiiv,
  kit,
  squarespace,
  wix,
  gumroad,
  bubble,
  bolt,
  v0,
  shipfast,
  makerkit,
  supastarter,
  openSaas,
];
