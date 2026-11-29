/*
 * The link guard for agent drafts (PRD 59). Drafts are parsed with the same
 * Markdown parser and GFM extension the site renders them with (what
 * react-markdown and remark-gfm run on), so every link a visitor could
 * click is one the guard saw: inline and reference links, definitions,
 * autolinks, bare web and email addresses, and images.
 */
import type { Nodes } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { gfm } from "micromark-extension-gfm";
import { visit } from "unist-util-visit";

/** Where a piece of Markdown points: link targets and image sources. */
export function markdownTargets(markdown: string) {
  const tree = fromMarkdown(markdown, {
    extensions: [gfm()],
    mdastExtensions: [gfmFromMarkdown()],
  });
  const links: string[] = [];
  const images: string[] = [];
  visit(tree as Nodes, (node) => {
    if (node.type === "link" || node.type === "definition")
      links.push(node.url);
    else if (node.type === "image") images.push(node.url);
  });
  return { links, images };
}

/** "/pricing/?a=1#b" → "/pricing": how a link is matched to a page. */
function sitePath(path: string) {
  const bare = path.replace(/[?#].*$/, "");
  return bare.length > 1 ? bare.replace(/\/+$/, "") : bare;
}
/** A web address without its fragment or trailing slash. */
function webAddress(value: string) {
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    url.hash = "";
    return url.href.replace(/\/+$/, "");
  } catch {
    return null;
  }
}

export type LinkRules = {
  /** Every published address on the site: pages, answers, docs, tools. */
  paths: ReadonlySet<string>;
  /** The draft's listed sources. */
  sources: readonly { url: string }[];
  /** The site's origin, so a full address on it counts as a site link. */
  origin?: string;
};

/**
 * Links an agent's draft may not have: anything that isn't a published
 * address on this site, an anchor, or one of the draft's sources. Site links
 * can't carry a query string (a referral code would slip through). Images
 * may come from this site or a source. Returns the refused targets, once
 * each.
 */
export function refusedLinks(texts: string[], rules: LinkRules) {
  const sourced = new Set(
    rules.sources
      .map((source) => webAddress(source.url))
      .filter((url): url is string => Boolean(url)),
  );
  const origin = rules.origin ? webAddress(rules.origin) : null;
  const sitePage = (path: string, image: boolean) =>
    image || (!path.includes("?") && rules.paths.has(sitePath(path)));
  const allowed = (target: string, image: boolean) => {
    if (target.startsWith("#")) return !image;
    if (/^\/(?![/\\])/.test(target)) return sitePage(target, image);
    const address = webAddress(target);
    if (!address) return false;
    if (sourced.has(address)) return true;
    if (origin && (address === origin || address.startsWith(`${origin}/`)))
      return sitePage(address.slice(origin.length) || "/", image);
    return false;
  };
  const refused = new Set<string>();
  for (const text of texts) {
    const { links, images } = markdownTargets(text);
    for (const link of links) if (!allowed(link, false)) refused.add(link);
    for (const image of images) if (!allowed(image, true)) refused.add(image);
  }
  return [...refused];
}
