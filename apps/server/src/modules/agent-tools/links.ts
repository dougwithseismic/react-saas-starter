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

/**
 * The links and images a piece of Markdown renders, once per use (PRD 60):
 * inline links and images, autolinks and bare addresses, and each
 * reference resolved to its definition's address (an image reference is an
 * image). A definition on its own renders nothing, so it isn't counted; a
 * reference without a definition renders as text. The first definition of
 * a label wins, as in the renderer.
 */
export function renderedTargets(markdown: string) {
  const tree = fromMarkdown(markdown, {
    extensions: [gfm()],
    mdastExtensions: [gfmFromMarkdown()],
  });
  // mdast normalises identifiers (spaces collapsed); fold case to match.
  const definitions = new Map<string, string>();
  visit(tree as Nodes, "definition", (node) => {
    const id = node.identifier.toLowerCase();
    if (!definitions.has(id)) definitions.set(id, node.url);
  });
  const links: string[] = [];
  const images: string[] = [];
  visit(tree as Nodes, (node) => {
    if (node.type === "link") links.push(node.url);
    else if (node.type === "image") images.push(node.url);
    else if (node.type === "linkReference" || node.type === "imageReference") {
      const url = definitions.get(node.identifier.toLowerCase());
      if (url === undefined) return;
      (node.type === "imageReference" ? images : links).push(url);
    }
  });
  return { links, images };
}

/**
 * The images a piece of Markdown renders with their alt text (PRD 82, the
 * site audit): inline images and image references resolved to their
 * definition, as `renderedTargets` reads them.
 */
export function renderedImages(markdown: string) {
  const tree = fromMarkdown(markdown, {
    extensions: [gfm()],
    mdastExtensions: [gfmFromMarkdown()],
  });
  const definitions = new Map<string, string>();
  visit(tree as Nodes, "definition", (node) => {
    const id = node.identifier.toLowerCase();
    if (!definitions.has(id)) definitions.set(id, node.url);
  });
  const images: { url: string; alt: string }[] = [];
  visit(tree as Nodes, (node) => {
    if (node.type === "image")
      images.push({ url: node.url, alt: node.alt ?? "" });
    else if (node.type === "imageReference") {
      const url = definitions.get(node.identifier.toLowerCase());
      if (url !== undefined) images.push({ url, alt: node.alt ?? "" });
    }
  });
  return images;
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

/**
 * How a translation's links differ from its original's (PRD 60), both read
 * as the renderer shows them: the addresses it adds and those it drops,
 * counted per use, so translating the words can't move, add or repeat a
 * link, or turn a link into an image. In-page anchors (`#…`) are left out:
 * heading ids follow the translated headings, and an anchor can't leave
 * the page (`markdownFragments` checks them against the headings). Empty
 * lists when they match.
 */
export function linkChanges(original: string, translated: string) {
  const all = (markdown: string) => {
    const { links, images } = renderedTargets(markdown);
    return [
      ...links.filter((link) => !link.startsWith("#")),
      ...images.map((image) => `image:${image}`),
    ];
  };
  const counts = new Map<string, number>();
  for (const target of all(original))
    counts.set(target, (counts.get(target) ?? 0) + 1);
  const added: string[] = [];
  for (const target of all(translated)) {
    const left = counts.get(target) ?? 0;
    if (left > 0) counts.set(target, left - 1);
    else added.push(target);
  }
  const dropped = [...counts].flatMap(([target, left]) =>
    Array<string>(left).fill(target),
  );
  const shown = (list: string[]) => [
    ...new Set(list.map((target) => target.replace(/^image:/, ""))),
  ];
  return { added: shown(added), dropped: shown(dropped) };
}

/** The in-page anchors a piece of Markdown links to, without the `#`. */
export function markdownFragments(markdown: string) {
  return renderedTargets(markdown)
    .links.filter((target) => target.startsWith("#") && target.length > 1)
    .map((target) => {
      try {
        return decodeURIComponent(target.slice(1));
      } catch {
        return target.slice(1);
      }
    });
}
