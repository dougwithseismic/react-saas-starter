import { z } from "zod";
import { shortLinkKeySchema } from "./links.js";

/*
 * The switching kit (PRD 148, part C): links brought from Bitly, Rebrandly,
 * Short.io or Dub, from their CSV export or straight from their API with a
 * key the admin pastes. Each link keeps its key where this site's rules
 * allow, its destination and its tags. Only a link on the buyer's own
 * branded domain can keep working after the move (once that domain is the
 * short domain here); a link on bit.ly or another tool's shared domain
 * can't, because that domain stays with the tool, and the import says so.
 */

export const linkTools = ["bitly", "rebrandly", "shortio", "dub"] as const;
export type LinkTool = (typeof linkTools)[number];
export const linkToolSchema = z.enum(linkTools);
export const linkToolLabels: Record<LinkTool, string> = {
  bitly: "Bitly",
  rebrandly: "Rebrandly",
  shortio: "Short.io",
  dub: "Dub",
};

/**
 * Short domains a tool shares between all its customers. A link there
 * belongs to the tool's domain, so it can't move. Short.io's free domains
 * are subdomains of short.gy and s.gy.
 */
const sharedDomains: Record<string, string> = {
  "bit.ly": "Bitly",
  "bitly.com": "Bitly",
  "j.mp": "Bitly",
  "rebrand.ly": "Rebrandly",
  "rb.gy": "Rebrandly",
  "short.gy": "Short.io",
  "s.gy": "Short.io",
  "dub.sh": "Dub",
  "dub.link": "Dub",
  "spti.fi": "Dub",
  "git.new": "Dub",
  "ggl.link": "Dub",
  "chatg.pt": "Dub",
  "amzn.id": "Dub",
  "cal.link": "Dub",
  "fig.page": "Dub",
  "tinyurl.com": "TinyURL",
  "ow.ly": "Hootsuite",
  "buff.ly": "Buffer",
  "t.co": "X",
  "goo.gl": "Google",
  "lnkd.in": "LinkedIn",
  "is.gd": "is.gd",
  "cutt.ly": "Cuttly",
  "t.ly": "T.LY",
  "shorturl.at": "ShortURL",
};

/** Who owns a shared short domain ("Bitly" for bit.ly), or null for the buyer's own. */
export function sharedDomainOwner(host: string): string | null {
  const domain = host.toLowerCase().replace(/^www\./, "");
  if (sharedDomains[domain]) return sharedDomains[domain];
  for (const parent of ["short.gy", "s.gy"])
    if (domain.endsWith(`.${parent}`)) return sharedDomains[parent] ?? null;
  return null;
}

/** A link's address in the tool it came from. */
export type LinkOrigin = {
  /** "bit.ly/AbC12", as people typed it. */
  address: string;
  /** "bit.ly", lowercase. */
  domain: string;
  /** The old key ("AbC12"); empty for a link on the domain's root. */
  key: string;
};

/**
 * An old short link as a tool exports it: with or without https://, its
 * domain and the key after it. Null for anything that isn't an address.
 */
export function linkOrigin(value: string): LinkOrigin | null {
  const text = value.trim();
  if (!text || /\s/.test(text)) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
    if (!url.hostname.includes(".")) return null;
    const domain = url.hostname.toLowerCase().replace(/^www\./, "");
    let key = url.pathname.replace(/^\/+|\/+$/g, "");
    try {
      key = decodeURIComponent(key);
    } catch {
      // Kept as it came.
    }
    return { address: `${domain}${key ? `/${key}` : ""}`, domain, key };
  } catch {
    return null;
  }
}

/**
 * The key a moved link keeps: the old one, lowercased, when it fits this
 * site's keys (3 to 32 letters, digits or -); empty (a random one) when it
 * doesn't, since its old address can't carry over anyway.
 */
export function keptKey(origin: LinkOrigin): string {
  const parsed = shortLinkKeySchema.safeParse(origin.key);
  return parsed.success ? parsed.data : "";
}

/**
 * Tags as this site keeps them: characters other than letters, digits,
 * spaces, _ and - become spaces, each cut to 32, ten at most.
 */
export function movedTags(tags: string[]): string[] {
  const out: string[] = [];
  for (const tag of tags) {
    const clean = tag
      .replace(/[^\p{L}\p{N} _-]+/gu, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 32)
      .trim();
    if (
      clean &&
      !out.some((kept) => kept.toLowerCase() === clean.toLowerCase())
    )
      out.push(clean);
    if (out.length === 10) break;
  }
  return out;
}

/** What happened to a moved link on its way in. */
export type LinkMove = {
  origin: LinkOrigin;
  /** It kept its old key. */
  keyKept: boolean;
  /** Its http:// destination now opens over https://. */
  upgraded: boolean;
};

/** A domain the file's links were on, and whether they can keep working. */
export type LinkMoveDomain = {
  domain: string;
  links: number;
  /** The tool that owns it ("Bitly"); null for the buyer's own domain. */
  sharedBy: string | null;
};

export type LinkMoveSummary = {
  domains: LinkMoveDomain[];
  /** Links that couldn't keep their key and got a new one. */
  newKeys: number;
  /** http:// destinations that now open over https://. */
  upgraded: number;
};

/** The domains a file's moved links were on, most links first. */
export function linkMoveSummary(moves: LinkMove[]): LinkMoveSummary {
  const byDomain = new Map<string, LinkMoveDomain>();
  let newKeys = 0;
  let upgraded = 0;
  for (const move of moves) {
    const domain = move.origin.domain;
    const entry = byDomain.get(domain) ?? {
      domain,
      links: 0,
      sharedBy: sharedDomainOwner(domain),
    };
    entry.links++;
    byDomain.set(domain, entry);
    if (!move.keyKept) newKeys++;
    if (move.upgraded) upgraded++;
  }
  return {
    domains: [...byDomain.values()].sort(
      (a, b) => b.links - a.links || a.domain.localeCompare(b.domain),
    ),
    newKeys,
    upgraded,
  };
}

/** Plain words for one domain's links, for the import dialog. */
export function linkMoveText(
  entry: LinkMoveDomain,
  shortDomain: string | null,
): string {
  const count = `${entry.links.toLocaleString("en-GB")} link${entry.links === 1 ? "" : "s"}`;
  if (entry.sharedBy)
    return `${count} on ${entry.domain} can't keep working after the move: ${entry.domain} belongs to ${entry.sharedBy}, so those addresses keep going wherever ${entry.sharedBy} sends them. They come in with their keys on your own domain; share the new addresses from now on.`;
  if (shortDomain && shortDomain === entry.domain)
    return `${count} on ${entry.domain} ${entry.links === 1 ? "keeps" : "keep"} working: it's your short domain here, so ${entry.domain}/<key> opens the same link once it's imported.`;
  return `${count} on ${entry.domain} can keep working: make ${entry.domain} your short domain here (Short domain, above the list) and point its DNS at this site. Until then the old addresses go wherever they go now.`;
}

/* Fetching from a tool's API ------------------------------------------ */

export const linkToolFetchSchema = z.object({
  tool: linkToolSchema,
  /** Used for this request only: never stored or logged. */
  apiKey: z.string().trim().min(8, "Paste the whole key").max(500),
});

export const linkToolFetchResultSchema = z.object({
  tool: linkToolSchema,
  /** The links as a CSV the import reads: Old short link, Destination, Title, Tags. */
  csv: z.string(),
  links: z.number().int(),
  /** The account had more links than one import takes; the rest weren't read. */
  more: z.boolean(),
  /** Anything that didn't come across, in words. */
  note: z.string().optional(),
});
export type LinkToolFetchResult = z.infer<typeof linkToolFetchResultSchema>;

/** The columns a fetch writes, which the import reads as moved links. */
export const linkToolCsvHeader = [
  "Old short link",
  "Destination",
  "Title",
  "Tags",
];

/** Where an admin finds the key each tool's API takes. */
export const linkToolKeyHelp: Record<LinkTool, string> = {
  bitly: "An access token from Bitly's developer settings (API).",
  rebrandly: "An API key from Rebrandly's account settings (API keys).",
  shortio: "A secret API key from Short.io's Integrations & API settings.",
  dub: "An API key from your Dub workspace's settings (API keys).",
};
