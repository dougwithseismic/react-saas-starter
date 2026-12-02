/*
 * A post's link preview (PRD 102, part A1): its page's title and
 * description, read once when the post is saved. Members type these
 * addresses, so each goes through the webhooks' address guard: public
 * addresses only, the connection pinned to the address that was checked,
 * redirects never followed, no cookies sent, and at most 256 KB of HTML
 * read within one deadline. No image is taken from the page, so nothing
 * on another site is loaded by members' browsers. When anything fails the
 * preview is just the site's name.
 */
import { request as httpsRequest } from "node:https";
import type { LookupFunction } from "node:net";
import type { CommunityLink } from "@repo/contracts";
import {
  type AddressPolicy,
  type ResolvedAddress,
  resolveTarget,
} from "../webhooks/address.js";

/** Reads one address's preview; replaceable in tests. Never throws. */
export type LinkPreviewer = (url: string) => Promise<CommunityLink>;

const maxBytes = 256 * 1024;

/** The bare preview: the address and its host. */
export function plainPreview(raw: string): CommunityLink {
  const url = URL.parse(raw);
  return {
    url: raw,
    site: url?.hostname.replace(/^www\./, "") ?? raw,
    title: null,
    description: null,
  };
}

const entities: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};
function decode(text: string) {
  return text.replace(
    /&(#x[0-9a-f]+|#\d+|[a-z]+);/gi,
    (whole, name: string) => {
      if (name[0] === "#") {
        const code =
          name[1]?.toLowerCase() === "x"
            ? Number.parseInt(name.slice(2), 16)
            : Number.parseInt(name.slice(1), 10);
        return Number.isFinite(code) && code > 0 && code < 0x110000
          ? String.fromCodePoint(code)
          : whole;
      }
      return entities[name.toLowerCase()] ?? whole;
    },
  );
}
const tidy = (text: string | undefined, max: number) => {
  if (!text) return null;
  const flat = decode(text)
    .replace(/[\p{Cc}]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!flat) return null;
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
};

/** The `content` of a page's meta tag by property or name, or undefined. */
function meta(html: string, key: string) {
  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
    const named = /\b(?:property|name)\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1];
    if (named?.toLowerCase() !== key) continue;
    return /\bcontent\s*=\s*"([^"]*)"|\bcontent\s*=\s*'([^']*)'/i
      .exec(tag)
      ?.slice(1)
      .find((value) => value !== undefined);
  }
  return undefined;
}

/** A page's preview from its HTML: Open Graph first, then the plain tags. */
export function previewFromHtml(raw: string, html: string): CommunityLink {
  const head = html.slice(0, maxBytes);
  const title =
    meta(head, "og:title") ??
    meta(head, "twitter:title") ??
    /<title\b[^>]*>([^<]*)<\/title>/i.exec(head)?.[1];
  const description =
    meta(head, "og:description") ??
    meta(head, "description") ??
    meta(head, "twitter:description");
  const site = tidy(meta(head, "og:site_name"), 60);
  const plain = plainPreview(raw);
  return {
    ...plain,
    site: site ?? plain.site,
    title: tidy(title, 140),
    description: tidy(description, 300),
  };
}

class TimedOut extends Error {
  override name = "TimeoutError";
}

/** One GET to the pinned address: the start of an HTML body, or null. */
function htmlOf(
  url: URL,
  pinned: ResolvedAddress,
  remainingMs: number,
): Promise<string | null> {
  const lookup = ((_hostname, options, callback) => {
    if (options.all) callback(null, [pinned]);
    else callback(null, pinned.address, pinned.family);
  }) as LookupFunction;
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    const request = httpsRequest(
      url,
      {
        method: "GET",
        headers: {
          accept: "text/html,application/xhtml+xml",
          "user-agent": "Mozilla/5.0 (compatible; CommunityLinkPreview/1.0)",
        },
        lookup,
        agent: false,
      },
      (response) => {
        const type = String(response.headers["content-type"] ?? "");
        const status = response.statusCode ?? 0;
        if (status < 200 || status >= 300 || !/html/i.test(type)) {
          clearTimeout(timer);
          response.destroy();
          request.destroy();
          resolve(null);
          return;
        }
        const finish = () => {
          clearTimeout(timer);
          resolve(Buffer.concat(chunks).toString("utf8"));
        };
        response.on("data", (chunk: Buffer) => {
          chunks.push(chunk);
          total += chunk.length;
          if (total >= maxBytes) {
            response.destroy();
            request.destroy();
            finish();
          }
        });
        response.on("end", finish);
        response.on("error", () => finish());
      },
    );
    const timer = setTimeout(
      () => request.destroy(new TimedOut()),
      remainingMs,
    );
    request.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    request.end();
  });
}

/** A previewer through the address guard, https only, within `timeoutMs`. */
export function createLinkPreviewer(
  policy: AddressPolicy = {},
  { timeoutMs = 4000 }: { timeoutMs?: number } = {},
): LinkPreviewer {
  return async (raw) => {
    const started = performance.now();
    const remaining = () =>
      Math.max(0, timeoutMs - (performance.now() - started));
    try {
      const target = await resolveTarget(raw, {
        ...policy,
        timeoutMs: remaining(),
      });
      const [pinned] = target.addresses;
      if (!pinned || target.url.protocol !== "https:") return plainPreview(raw);
      const html = await htmlOf(target.url, pinned, remaining());
      return html ? previewFromHtml(raw, html) : plainPreview(raw);
    } catch {
      return plainPreview(raw);
    }
  };
}
