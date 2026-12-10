/*
 * A link's QR code in the site's brand: the site's ink when the design has
 * no colour of its own, and its mark (the app icon, else the favicon) or a
 * picked image in the middle, made a small PNG so every renderer draws it.
 */
import {
  mediaIdOf,
  type QrDesign,
  qrContent,
  type SiteStyles,
  shortLinkUrl,
} from "@repo/contracts";
import { siteColor } from "../seo/manifest.js";
import { type DrawnQr, drawQr, type QrArt, scanProblems } from "./qr.js";

export type QrBrand = {
  /** The site's ink, and its mark's address (empty for none). */
  brand: () => Promise<{ ink: string; mark: string }>;
  /** A media library image's bytes, by its address; null if it isn't one. */
  image: (src: string) => Promise<Uint8Array | null>;
};

/** How long a logo, made a PNG, is kept before it's read again. */
const logoTtl = 60_000;

export function createQrCodes(
  origin: string,
  { brand, image }: QrBrand,
  /** The live short domain (part C): codes encode it once there is one. */
  shortHost: () => Promise<string | null> = async () => null,
) {
  const shortNow = () => shortHost().catch(() => null);
  const logos = new Map<
    string,
    { at: number; value: Promise<string | null> }
  >();

  async function logoOf(src: string) {
    if (!src || !mediaIdOf(src)) return null;
    const cached = logos.get(src);
    if (cached && Date.now() - cached.at < logoTtl) return cached.value;
    const value = (async () => {
      const bytes = await image(src).catch(() => null);
      if (!bytes) return null;
      const { default: sharp } = await import("sharp");
      const png = await sharp(bytes)
        .resize(256, 256, {
          fit: "contain",
          background: { r: 0, g: 0, b: 0, alpha: 0 },
        })
        .png()
        .toBuffer()
        .catch(() => null);
      return png ? `data:image/png;base64,${png.toString("base64")}` : null;
    })();
    logos.set(src, { at: Date.now(), value });
    return value;
  }

  async function artOf(design: QrDesign): Promise<QrArt & { ink: string }> {
    const site = await brand();
    const logo =
      design.logo === "mark"
        ? await logoOf(site.mark)
        : design.logo === "custom"
          ? await logoOf(design.logoSrc)
          : null;
    return {
      ink: site.ink,
      color: design.color || site.ink,
      background: design.background,
      logo,
    };
  }

  return {
    /**
     * A key's code drawn in a design, with why it won't scan if it won't.
     * `prefix` is /r/ for an affiliate's link (part C2).
     */
    async draw(
      key: string,
      design: QrDesign,
      prefix?: string,
    ): Promise<{ drawn: DrawnQr; problems: string[]; color: string }> {
      const content = qrContent(origin, key, await shortNow(), prefix);
      const art = await artOf(design);
      const drawn = await drawQr(content, design, art);
      const problems = await scanProblems(drawn, content, design, art.ink);
      return { drawn, problems, color: art.color };
    },
    /** A key's short link as its code and print sheet show it. */
    async url(key: string, prefix?: string) {
      return shortLinkUrl(origin, key, await shortNow(), prefix);
    },
  };
}

export type QrCodes = ReturnType<typeof createQrCodes>;

/** The brand from the site's published styles, its icons and the media library. */
export function siteQrBrand(deps: {
  siteStyles: { published(): Promise<SiteStyles | null> };
  siteSettings: { current(): Promise<{ appIcon: string; favicon: string }> };
  media: {
    original(id: string): Promise<{ key: string }>;
    read(key: string): Promise<ReadableStream<Uint8Array> | null>;
  };
}): QrBrand {
  return {
    async brand() {
      const [styles, settings] = await Promise.all([
        deps.siteStyles.published().catch(() => null),
        deps.siteSettings.current(),
      ]);
      const ink = siteColor(styles, "neutral");
      return { ink, mark: settings.appIcon || settings.favicon };
    },
    async image(src) {
      const id = mediaIdOf(src);
      if (!id) return null;
      const { key } = await deps.media.original(id);
      const stream = await deps.media.read(key);
      return stream
        ? new Uint8Array(await new Response(stream).arrayBuffer())
        : null;
    },
  };
}
