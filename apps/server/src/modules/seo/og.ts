/*
 * Share cards (PRD 33): `GET /og/<path>.png` draws a 1200×630 card for a
 * public page from its title, description and the site's name, in the
 * marketing site's own look (the Operator Stack's: ink on white warming to
 * yellow and blue at the foot, Tanker over Geist, a yellow pill). Cards
 * are cached by their words, so an edit makes a new one.
 */
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type satori from "satori";
import type { SeoEntry, SiteIdentity } from "./files.js";

const require = createRequire(import.meta.url);

/** A file under the server's assets folder, from src or the built dist. */
function asset(name: string) {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let depth = 0; depth < 6; depth += 1) {
    const candidate = join(dir, "assets", name);
    if (existsSync(candidate)) return candidate;
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  throw new Error(`Missing server asset ${name}`);
}

// Tanker (the site's display face, under the FFL in assets/fonts) and Geist,
// Latin and Latin Extended, OFL from Fontsource. Satori reads one file per
// family name and weight, so each extended file is its own family, listed
// after Latin in font-family for the glyphs Latin doesn't have; Tanker falls
// back to Geist the same way.
const fontsource = (family: string, subset: string, weight: number) => () =>
  require.resolve(
    `@fontsource/${family}/files/${family}-${subset}-${weight}-normal.woff`,
  );
const fontFiles = [
  ["Tanker", 400, () => asset("fonts/Tanker-Regular.woff")],
  ["Geist", 400, fontsource("geist", "latin", 400)],
  ["Geist", 500, fontsource("geist", "latin", 500)],
  ["Geist Ext", 400, fontsource("geist", "latin-ext", 400)],
  ["Geist Ext", 500, fontsource("geist", "latin-ext", 500)],
] as const;
export const display = '"Tanker", "Geist", "Geist Ext"';
export const body = '"Geist", "Geist Ext"';

type Fonts = Parameters<typeof satori>[1]["fonts"];
let fonts: Promise<Fonts> | null = null;
export function loadFonts() {
  if (!fonts) {
    const loading = Promise.all(
      fontFiles.map(async ([name, weight, file]) => ({
        name,
        weight,
        style: "normal" as const,
        data: await readFile(file()),
      })),
    );
    // A failed read is tried again on the next card.
    loading.catch(() => {
      if (fonts === loading) fonts = null;
    });
    fonts = loading;
  }
  return fonts;
}

// kit/site.css's tokens.
export const palette = {
  neutral: "#141b33",
  secondary: "#1c2440",
  primary: "#2f6bff",
  accent: "#ffe270",
  offWhite: "#ffffff",
  darkText: "#141b33b8",
  lightText: "#8d93a5",
  stroke: "#e1e3e8",
};
/** The footer's wash: white, warming to yellow, cooling to blue. */
export const wash =
  "linear-gradient(180deg, #ffffff 42%, #fffdf0 64%, #fff0a8 81%, #8db8ff 100%)";

type Node = {
  type: string;
  props: { style?: Record<string, unknown>; children?: unknown };
};
export const box = (
  style: Record<string, unknown>,
  children?: unknown,
): Node => ({
  type: "div",
  props: { style: { display: "flex", ...style }, children },
});

/** Shortens text to a length a card can hold, at a word. */
export function clip(text: string, max: number) {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), max / 2))}…`;
}

export type Card = {
  title: string;
  description: string;
  siteName: string;
  /** The page's address, shown small at the foot, e.g. "example.com/pricing". */
  address: string;
};

function cardTree(card: Card): Node {
  const title = clip(card.title, 70);
  const size = title.length > 44 ? 72 : title.length > 24 ? 88 : 104;
  return box(
    {
      // Satori adds padding outside the size: 1200×630 overall.
      width: 1200 - 2 * 56,
      height: 630 - 2 * 48,
      flexDirection: "column",
      justifyContent: "space-between",
      padding: "48px 56px",
      backgroundImage: wash,
      color: palette.neutral,
      fontFamily: body,
    },
    [
      // The site's mark: an ink disc round a white square, as in the header.
      box({ alignItems: "center", gap: 14 }, [
        box(
          {
            width: 36,
            height: 36,
            borderRadius: 999,
            background: palette.neutral,
            alignItems: "center",
            justifyContent: "center",
          },
          box({
            width: 13,
            height: 13,
            borderRadius: 3,
            background: palette.offWhite,
          }),
        ),
        box(
          {
            fontSize: 30,
            fontWeight: 500,
            lineHeight: 1,
            letterSpacing: -0.6,
          },
          clip(card.siteName, 40),
        ),
      ]),
      box({ flexDirection: "column", gap: 24 }, [
        box(
          {
            fontFamily: display,
            fontSize: size,
            lineHeight: 1,
            maxWidth: 1040,
          },
          title,
        ),
        card.description
          ? box(
              {
                fontSize: 28,
                lineHeight: 1.4,
                color: palette.darkText,
                maxWidth: 940,
              },
              clip(card.description, 150),
            )
          : box({}),
      ]),
      // The address, and the yellow pill the site's buttons are.
      box(
        {
          justifyContent: "space-between",
          alignItems: "center",
          fontSize: 24,
          color: palette.neutral,
        },
        [
          box({}, clip(card.address, 60)),
          box(
            {
              background: palette.accent,
              color: palette.neutral,
              borderRadius: 999,
              padding: "14px 28px",
              fontSize: 22,
              fontWeight: 500,
              lineHeight: 1,
            },
            "Read more",
          ),
        ],
      ),
    ],
  );
}

/** Draws a card as a PNG. The drawing libraries load on the first card, so
 * a missing native binary breaks cards, never the server's start. */
export async function drawCard(card: Card): Promise<Buffer> {
  const [{ default: draw }, { Resvg }] = await Promise.all([
    import("satori"),
    import("@resvg/resvg-js"),
  ]);
  const svg = await draw(cardTree(card) as never, {
    width: 1200,
    height: 630,
    fonts: await loadFonts(),
  });
  return new Resvg(svg, { fitTo: { mode: "width", value: 1200 } })
    .render()
    .asPng();
}

/** The page path a card address names: `/og/home.png` is `/`. */
export function cardPath(ogPath: string) {
  const match = /^\/og\/(.+)\.png$/.exec(ogPath);
  if (!match) return null;
  return match[1] === "home" ? "/" : `/${match[1]}`;
}

const maxCards = 200;

export function createShareCards(deps: {
  origin: string;
  entries: () => Promise<SeoEntry[]>;
  identity: () => Promise<SiteIdentity>;
  draw?: (card: Card) => Promise<Buffer>;
}) {
  const draw = deps.draw ?? drawCard;
  const cache = new Map<string, Promise<Buffer>>();
  const host = deps.origin.replace(/^https?:\/\//, "").replace(/\/+$/, "");
  return {
    /**
     * The card for a page path, and its ETag. An address with no published
     * entry gets the site's own card, so a shared link never shows a broken
     * image; so does any address with `siteOnly` (the home card while the
     * site isn't live, PRD 92, which shows nothing of the real home page).
     */
    async card(
      path: string,
      { siteOnly = false }: { siteOnly?: boolean } = {},
    ): Promise<{ png: Promise<Buffer>; etag: string }> {
      const [entries, identity] = await Promise.all([
        siteOnly ? [] : deps.entries(),
        deps.identity(),
      ]);
      // A page behind a password shows nothing of itself (PRD 80).
      const entry = entries.find((item) => item.path === path && !item.private);
      const card: Card = entry
        ? {
            title: entry.title,
            description: entry.description,
            siteName: identity.name,
            address: `${host}${path === "/" ? "" : path}`,
          }
        : {
            title: identity.name,
            description: identity.summary,
            siteName: identity.name,
            address: host,
          };
      const etag = createHash("sha256")
        .update(JSON.stringify(card))
        .digest("base64url")
        .slice(0, 16);
      let png = cache.get(etag);
      if (!png) {
        png = draw(card);
        png.catch(() => cache.delete(etag));
        if (cache.size >= maxCards)
          cache.delete(cache.keys().next().value as string);
        cache.set(etag, png);
      }
      // Not awaited: a request whose ETag matches needs no drawing.
      return { png, etag: `"${etag}"` };
    },
  };
}
export type ShareCards = ReturnType<typeof createShareCards>;
