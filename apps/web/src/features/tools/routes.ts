/*
 * What the router needs for /tools and /tools/<slug>: the head (title,
 * description, canonical, share tags, WebApplication JSON-LD and
 * breadcrumbs, absolute on the server and in the browser) and the loaders.
 * Tool pages borrow the site's header, footer and Book a call settings from
 * the published contact page, the natural home of booking.
 */
import { breadcrumbs, headFor, toolsIndex } from "@repo/contracts";
import { routeHead } from "../../lib/head";
import { siteOrigin } from "../../lib/ssr";
import { preloadBlock } from "../site/block-files";
import {
  ensureSiteChrome,
  preloadParts,
  type SiteResult,
} from "../site/queries";
import { loadView, type Tool, toolPath } from "./registry";

/** The page tool pages take the header, footer and booking section from. */
export const toolSitePath = "/contact";

/** The site's settings, and the code of the header, footer and Book a call. */
export async function loadToolSite() {
  const [site] = await Promise.all([
    ensureSiteChrome(toolSitePath),
    preloadBlock("BookCall"),
  ]);
  await preloadParts(site);
  return site;
}

/** A tool's site settings and its UI, both ready before the first render. */
export async function loadTool(tool: Tool) {
  const [site] = await Promise.all([loadToolSite(), loadView(tool)]);
  return site;
}

/** The site settings every head carries, as site pages' heads do. */
const siteHeadSettings = (data: SiteResult | undefined) => ({
  siteName: data?.site?.name,
  image: data?.site?.shareImage || undefined,
  googleVerification: data?.site?.googleVerification || undefined,
});

const indexCrumb = { name: "Home", path: "/" };

export function toolsIndexHead(data: SiteResult | undefined) {
  const origin = siteOrigin();
  return routeHead(
    headFor({
      ...siteHeadSettings(data),
      origin,
      path: toolsIndex.path,
      title: toolsIndex.title,
      description: toolsIndex.description,
      structuredData: [
        {
          "@context": "https://schema.org",
          "@type": "CollectionPage",
          name: toolsIndex.title,
          description: toolsIndex.description,
        },
        breadcrumbs(origin, [
          indexCrumb,
          { name: toolsIndex.title, path: toolsIndex.path },
        ]),
      ],
    }),
  );
}

export function toolHead(tool: Tool, data: SiteResult | undefined) {
  const origin = siteOrigin();
  const path = toolPath(tool);
  return routeHead(
    headFor({
      ...siteHeadSettings(data),
      origin,
      path,
      title: tool.title,
      description: tool.description,
      structuredData: [
        {
          "@context": "https://schema.org",
          "@type": "WebApplication",
          name: tool.title,
          description: tool.description,
          url: `${origin}${path}`,
          applicationCategory: "BusinessApplication",
          operatingSystem: "Any",
          isAccessibleForFree: true,
          offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
        },
        breadcrumbs(origin, [
          indexCrumb,
          { name: toolsIndex.title, path: toolsIndex.path },
          { name: tool.name, path },
        ]),
      ],
    }),
  );
}
