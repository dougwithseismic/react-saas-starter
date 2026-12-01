/*
 * Google fonts, self-hosted (PRD 77, part B). Adding a family asks Google
 * for its stylesheet once, copies the files it names into the media
 * library's Fonts folder and returns the font with those addresses, so
 * neither the canvas nor the live site ever loads a file from Google.
 * Only Google's own two hosts are ever fetched.
 */
import {
  type FontCategory,
  type GoogleFontInput,
  googleFontFamilies,
  newStyleId,
  type SiteFont,
  type SiteFontFace,
  siteStyleLimits,
} from "@repo/contracts";
import { HTTPException } from "hono/http-exception";
import type { Media } from "../media/service.js";

const cssHost = "https://fonts.googleapis.com/css2";
const fileHost = "https://fonts.gstatic.com/";
// Google sends WOFF2 with unicode ranges to a current browser.
const userAgent =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
/** The scripts a site gets unless the family has neither. */
const keptSubsets = new Set(["latin", "latin-ext"]);
const timeout = 15_000;
/** Files copied at once. */
const parallel = 4;

type Face = {
  subset: string;
  weight: number | string;
  style: "normal" | "italic";
  url: string;
  unicodeRange?: string;
};

/**
 * The stylesheet address for a family, its weights and italics; with no
 * weights, its regular style.
 */
export function googleCssUrl(
  input: Pick<GoogleFontInput, "family" | "weights"> & { italic?: boolean },
) {
  const family = encodeURIComponent(input.family).replaceAll("%20", "+");
  const weights = [...new Set(input.weights)].sort((a, b) => a - b);
  const axes = !weights.length
    ? ""
    : input.italic
      ? `:ital,wght@${[0, 1].flatMap((ital) => weights.map((w) => `${ital},${w}`)).join(";")}`
      : `:wght@${weights.join(";")}`;
  return `${cssHost}?family=${family}${axes}&display=swap`;
}

/** The faces a Google stylesheet declares, from Google's own host only. */
export function parseGoogleCss(css: string): Face[] {
  const faces: Face[] = [];
  const block = /(?:\/\*\s*([\w-]+)\s*\*\/\s*)?@font-face\s*\{([^}]*)\}/g;
  for (const [, subset = "", body = ""] of css.matchAll(block)) {
    const value = (name: string) =>
      new RegExp(`${name}\\s*:\\s*([^;]+);`).exec(body)?.[1]?.trim();
    const url = /url\(\s*['"]?(https:\/\/fonts\.gstatic\.com\/[^)'"\s]+)/.exec(
      body,
    )?.[1];
    const weight = value("font-weight") ?? "400";
    if (!url?.startsWith(fileHost) || !/^\d{1,4}( \d{1,4})?$/.test(weight))
      continue;
    faces.push({
      subset,
      weight: weight.includes(" ") ? weight : Number(weight),
      style: value("font-style") === "italic" ? "italic" : "normal",
      url,
      unicodeRange: value("unicode-range"),
    });
  }
  const latin = faces.filter((face) => keptSubsets.has(face.subset));
  return (latin.length ? latin : faces).slice(0, siteStyleLimits.faces);
}

export function createGoogleFonts({
  media,
  fetch = globalThis.fetch,
}: {
  media: Pick<Media, "upload">;
  fetch?: typeof globalThis.fetch;
}) {
  async function get(url: string) {
    try {
      return await fetch(url, {
        headers: { "User-Agent": userAgent },
        signal: AbortSignal.timeout(timeout),
      });
    } catch {
      throw new HTTPException(502, {
        message: "Google Fonts didn't answer. Try again in a minute.",
      });
    }
  }
  async function stylesheet(input: GoogleFontInput) {
    let response = await get(googleCssUrl(input));
    // A family without those weights: its regular style instead.
    if (response.status === 400)
      response = await get(googleCssUrl({ family: input.family, weights: [] }));
    if (response.status === 400)
      throw new HTTPException(404, {
        message: `Google Fonts has no family called "${input.family}". Check its name on fonts.google.com.`,
      });
    if (!response.ok)
      throw new HTTPException(502, {
        message: "Google Fonts didn't send that family. Try again in a minute.",
      });
    return response.text();
  }
  async function download(url: string) {
    const response = await get(url);
    if (!response.ok)
      throw new HTTPException(502, {
        message: "A file of that family didn't download. Try again.",
      });
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length > siteStyleLimits.fontFileBytes)
      throw new HTTPException(422, {
        message: "One of that family's files is over 2 MB.",
      });
    return bytes;
  }
  return {
    /** Copies a Google family into the library and returns it as a font. */
    async add(actorId: string, input: GoogleFontInput): Promise<SiteFont> {
      const faces = parseGoogleCss(await stylesheet(input));
      if (!faces.length)
        throw new HTTPException(502, {
          message: "Google Fonts sent no files for that family.",
        });
      const known = googleFontFamilies.find(
        ([family]) => family.toLowerCase() === input.family.toLowerCase(),
      );
      const family = known?.[0] ?? input.family;
      const slug = family.toLowerCase().replaceAll(" ", "-");
      // Google serves one file for several weights of a variable font.
      const copies = new Map<string, Promise<string>>();
      const copy = (face: Face) => {
        const found = copies.get(face.url);
        if (found) return found;
        const name = `${slug}-${face.weight}${face.style === "italic" ? "-italic" : ""}${face.subset ? `-${face.subset}` : ""}`;
        const src = download(face.url)
          .then((bytes) =>
            media.upload(
              actorId,
              {
                filename: `${name.replaceAll(" ", "-")}.woff2`,
                folder: "Fonts",
              },
              bytes,
            ),
          )
          .then((asset) => asset.src);
        copies.set(face.url, src);
        return src;
      };
      // A few files at a time, in the stylesheet's order.
      const saved: SiteFontFace[] = new Array(faces.length);
      let next = 0;
      const worker = async () => {
        while (next < faces.length) {
          const index = next++;
          const face = faces[index] as Face;
          saved[index] = {
            weight: face.weight,
            style: face.style,
            src: await copy(face),
            ...(face.unicodeRange ? { unicodeRange: face.unicodeRange } : {}),
          };
        }
      };
      await Promise.all(Array.from({ length: parallel }, worker));
      return {
        id: newStyleId("f"),
        family,
        source: "google",
        category:
          input.category ?? known?.[1] ?? ("sans-serif" satisfies FontCategory),
        faces: saved,
      };
    },
  };
}
export type GoogleFonts = ReturnType<typeof createGoogleFonts>;
