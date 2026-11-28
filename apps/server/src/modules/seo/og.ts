/*
 * Share cards (PRD 33): `GET /og/<path>.png` draws a 1200×630 card for a
 * public page from its title, description and the site's name, in the
 * marketing site's own look (deep teal, a lime accent, Rethink Sans over DM
 * Sans). Cards are cached by their words, so an edit makes a new one.
 */
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import type satori from "satori";
import type { SeoEntry, SiteIdentity } from "./files.js";

const require = createRequire(import.meta.url);
// Latin and Latin Extended for each face. Satori reads one file per family
// name, so the extended file is its own family, listed second in
// font-family for the glyphs Latin doesn't have.
const fontFiles = (
  [
    ["Rethink Sans", 500, "rethink-sans"],
    ["DM Sans", 400, "dm-sans"],
    ["DM Sans", 500, "dm-sans"],
  ] as const
).flatMap(([name, weight, pkg]) =>
  (
    [
      [name, "latin"],
      [`${name} Ext`, "latin-ext"],
    ] as const
  ).map(
    ([family, subset]) =>
      [
        family,
        weight,
        `@fontsource/${pkg}/files/${pkg}-${subset}-${weight}-normal.woff`,
      ] as const,
  ),
);
const display = '"Rethink Sans", "Rethink Sans Ext"';
const body = '"DM Sans", "DM Sans Ext"';

type Fonts = Parameters<typeof satori>[1]["fonts"];
let fonts: Promise<Fonts> | null = null;
function loadFonts() {
  if (!fonts) {
    const loading = Promise.all(
      fontFiles.map(async ([name, weight, file]) => ({
        name,
        weight,
        style: "normal" as const,
        data: await readFile(require.resolve(file)),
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

const palette = {
  deep: "#001c21",
  deep2: "#263e42",
  lime: "#cef79e",
  paper: "#f7f7f5",
  fog: "#ced3d3",
};

type Node = {
  type: string;
  props: { style?: Record<string, unknown>; children?: unknown };
};
const box = (style: Record<string, unknown>, children?: unknown): Node => ({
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
  const size = title.length > 44 ? 64 : title.length > 24 ? 80 : 96;
  return box(
    {
      // Satori adds padding outside the size: 1200×630 overall.
      width: 1200 - 2 * 72,
      height: 630 - 2 * 60,
      flexDirection: "column",
      justifyContent: "space-between",
      padding: "60px 72px",
      background: palette.deep,
      backgroundImage: `radial-gradient(circle at 100% 0%, ${palette.deep2} 0%, ${palette.deep} 60%)`,
      color: palette.paper,
      fontFamily: body,
    },
    [
      box({ alignItems: "center", gap: 16 }, [
        box({
          width: 20,
          height: 20,
          borderRadius: 999,
          background: palette.lime,
        }),
        box(
          { fontSize: 28, fontWeight: 500, letterSpacing: "-0.01em" },
          clip(card.siteName, 40),
        ),
      ]),
      box({ flexDirection: "column", gap: 28 }, [
        box(
          {
            fontFamily: display,
            fontWeight: 500,
            fontSize: size,
            lineHeight: 1,
            letterSpacing: "-0.05em",
            maxWidth: 1000,
          },
          title,
        ),
        card.description
          ? box(
              {
                fontSize: 30,
                lineHeight: 1.35,
                color: palette.fog,
                maxWidth: 940,
              },
              clip(card.description, 150),
            )
          : box({}),
      ]),
      box(
        {
          justifyContent: "space-between",
          alignItems: "center",
          borderTop: `1px solid ${palette.deep2}`,
          paddingTop: 28,
          fontSize: 24,
          color: palette.fog,
        },
        [
          box({}, clip(card.address, 60)),
          box(
            {
              background: palette.lime,
              color: palette.deep,
              borderRadius: 999,
              padding: "8px 20px",
              fontWeight: 500,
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
     * image.
     */
    async card(path: string): Promise<{ png: Promise<Buffer>; etag: string }> {
      const [entries, identity] = await Promise.all([
        deps.entries(),
        deps.identity(),
      ]);
      const entry = entries.find((item) => item.path === path);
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
