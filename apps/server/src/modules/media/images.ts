import { type MediaMime, mediaLimits, renditionWidths } from "@repo/contracts";
import sharp from "sharp";

export type Rendition = {
  width: number;
  height: number;
  bytes: number;
  data: Buffer;
};

/** What the library keeps from an image besides the original's bytes. */
export type PreparedImage = {
  width: number | null;
  height: number | null;
  renditions: Rendition[];
  placeholder: string | null;
  color: string | null;
};

export class UnreadableImageError extends Error {}

const empty: PreparedImage = {
  width: null,
  height: null,
  renditions: [],
  placeholder: null,
  color: null,
};

const hex = (value: number) => value.toString(16).padStart(2, "0");

/**
 * Reads a raster image's size and writes its WebP sizes (PRD 75): each of
 * 320, 640, 960, 1280 and 1920 px narrower than the original, and the
 * original's own width when under 1920, so nothing is upscaled. Turned
 * upright by its EXIF orientation, with every bit of metadata (location,
 * camera) left out. Opaque images also get a tiny blurred placeholder and
 * their dominant colour. Animated GIFs and WebPs keep only their size:
 * they're served as uploaded.
 */
export async function prepareRaster(input: Uint8Array): Promise<PreparedImage> {
  const options = {
    limitInputPixels: mediaLimits.pixels,
    failOn: "error" as const,
  };
  const meta = await sharp(input, options)
    .metadata()
    .catch((error: unknown) => {
      throw new UnreadableImageError(
        error instanceof Error && /pixel limit/i.test(error.message)
          ? "This image is too large to process: keep it under 100 megapixels."
          : "This image couldn't be read; it may be damaged. Export it again and upload that.",
      );
    });
  const turned = (meta.orientation ?? 1) >= 5;
  const frameHeight = meta.pageHeight ?? meta.height;
  const width = (turned ? frameHeight : meta.width) ?? null;
  const height = (turned ? meta.width : frameHeight) ?? null;
  if (!width || !height)
    throw new UnreadableImageError(
      "This image has no size; it may be damaged.",
    );
  if ((meta.pages ?? 1) > 1) return { ...empty, width, height };

  try {
    // Decode, turn upright and shrink to the largest size once; every size,
    // the colour and the placeholder are made from those pixels.
    const targets = renditionWidths(width);
    const { data: pixels, info: frame } = await sharp(input, options)
      .rotate()
      .resize({ width: targets.at(-1) ?? width, withoutEnlargement: true })
      .raw()
      .toBuffer({ resolveWithObject: true });
    const base = sharp(pixels, {
      raw: {
        width: frame.width,
        height: frame.height,
        channels: frame.channels,
      },
    });
    const renditions: Rendition[] = await Promise.all(
      targets.map(async (target) => {
        const { data, info } = await base
          .clone()
          .resize({ width: target, withoutEnlargement: true })
          .webp({ quality: 78, effort: 4 })
          .toBuffer({ resolveWithObject: true });
        return {
          width: info.width,
          height: info.height,
          bytes: info.size,
          data,
        };
      }),
    );
    const stats = await base.clone().stats();
    if (!stats.isOpaque)
      return { width, height, renditions, placeholder: null, color: null };
    const tiny = await base
      .clone()
      .resize(16, 16, { fit: "inside" })
      .webp({ quality: 50 })
      .toBuffer();
    const { r, g, b } = stats.dominant;
    return {
      width,
      height,
      renditions,
      placeholder: `data:image/webp;base64,${tiny.toString("base64")}`,
      color: `#${hex(r)}${hex(g)}${hex(b)}`,
    };
  } catch {
    throw new UnreadableImageError(
      "This image couldn't be processed; it may be damaged. Export it again and upload that.",
    );
  }
}

// An SVG's size from its root element: width and height, else the viewBox.
export function svgSize(source: string): {
  width: number | null;
  height: number | null;
} {
  const root = /<svg\b[^>]*>/i.exec(source)?.[0] ?? "";
  const attribute = (name: string) =>
    new RegExp(`\\s${name}\\s*=\\s*["']\\s*([\\d.]+)(px)?\\s*["']`, "i").exec(
      root,
    )?.[1];
  const width = Number(attribute("width"));
  const height = Number(attribute("height"));
  if (width > 0 && height > 0)
    return { width: Math.round(width), height: Math.round(height) };
  const box =
    /\sviewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)\s*["']/i.exec(
      root,
    );
  if (box)
    return {
      width: Math.round(Number(box[1])),
      height: Math.round(Number(box[2])),
    };
  return { width: null, height: null };
}

/** Whether the library makes WebP sizes of this type. */
export const isRaster = (mime: MediaMime) =>
  mime === "image/jpeg" ||
  mime === "image/png" ||
  mime === "image/webp" ||
  mime === "image/avif" ||
  mime === "image/gif";

export async function prepareImage(
  mime: MediaMime,
  input: Uint8Array,
): Promise<PreparedImage> {
  if (isRaster(mime)) return prepareRaster(input);
  if (mime === "image/svg+xml")
    return { ...empty, ...svgSize(new TextDecoder().decode(input)) };
  return empty;
}
