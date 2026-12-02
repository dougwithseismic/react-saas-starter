/*
 * Share cards (PRD 33): `GET /og/<path>.png` draws a 1200×630 card for a
 * public page from its title, description and the site's name, in the
 * marketing site's own look (near-black, an orange accent, Tanker capitals
 * over Inter). Cards are cached by their words, so an edit makes a new one.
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

// Tanker (the site's display face, under the FFL in assets/fonts) and Inter,
// Latin and Latin Extended. Satori reads one file per family name, so the
// extended file is its own family, listed after Latin in font-family for the
// glyphs Latin doesn't have; Tanker falls back to Inter the same way.
const fontFiles = [
  ["Tanker", () => asset("fonts/Tanker-Regular.woff")],
  ...(
    [
      ["Inter", "latin"],
      ["Inter Ext", "latin-ext"],
    ] as const
  ).map(
    ([family, subset]) =>
      [
        family,
        () =>
          require.resolve(
            `@fontsource/inter/files/inter-${subset}-400-normal.woff`,
          ),
      ] as const,
  ),
] as const;
export const display = '"Tanker", "Inter", "Inter Ext"';
export const body = '"Inter", "Inter Ext"';

type Fonts = Parameters<typeof satori>[1]["fonts"];
let fonts: Promise<Fonts> | null = null;
export function loadFonts() {
  if (!fonts) {
    const loading = Promise.all(
      fontFiles.map(async ([name, file]) => ({
        name,
        weight: 400 as const,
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
  neutral: "#111111",
  secondary: "#1e1e1e",
  primary: "#ff5600",
  offWhite: "#fefefe",
  lightText: "#a3a3a3",
  silver: "#b7b7b7",
};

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
  const title = clip(card.title, 70).toUpperCase();
  const size = title.length > 44 ? 72 : title.length > 24 ? 88 : 110;
  return box(
    {
      // Satori adds padding outside the size: 1200×630 overall.
      width: 1200 - 2 * 56,
      height: 630 - 2 * 48,
      flexDirection: "column",
      justifyContent: "space-between",
      padding: "48px 56px",
      background: palette.neutral,
      color: palette.offWhite,
      fontFamily: body,
    },
    [
      // The site's mark: an orange disc round a dark square, as in the header.
      box({ alignItems: "center", gap: 16 }, [
        box(
          {
            width: 44,
            height: 44,
            borderRadius: 999,
            background: palette.primary,
            alignItems: "center",
            justifyContent: "center",
          },
          box({ width: 15, height: 15, background: palette.secondary }),
        ),
        box(
          {
            fontFamily: display,
            fontSize: 34,
            lineHeight: 1,
            textTransform: "uppercase",
          },
          clip(card.siteName, 40),
        ),
      ]),
      box({ flexDirection: "column", gap: 24 }, [
        box(
          {
            fontFamily: display,
            fontSize: size,
            lineHeight: 0.95,
            maxWidth: 1040,
          },
          title,
        ),
        card.description
          ? box(
              {
                fontSize: 28,
                lineHeight: 1.4,
                color: palette.lightText,
                maxWidth: 940,
              },
              clip(card.description, 150),
            )
          : box({}),
      ]),
      // The header's bar: a #1e1e1e strip with the orange button at its end.
      box(
        {
          justifyContent: "space-between",
          alignItems: "center",
          padding: "16px 16px 16px 24px",
          borderRadius: 8,
          background: palette.secondary,
          fontSize: 24,
          color: palette.silver,
        },
        [
          box({}, clip(card.address, 60)),
          box(
            {
              background: palette.primary,
              color: palette.offWhite,
              borderRadius: 4,
              padding: "12px 32px",
              fontFamily: display,
              fontSize: 22,
              lineHeight: 1,
            },
            "READ MORE",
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
