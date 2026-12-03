import {
  designTaskLimits,
  mediaErrorCodes,
  mediaLimits,
} from "@repo/contracts";
import { HTTPException } from "hono/http-exception";
import sharp from "sharp";
import { limitConcurrency } from "../media/images.js";
import { sniff } from "../media/sniff.js";

/**
 * A design task's images (PRD 109): the reference an admin adds (a
 * screenshot, a Figma frame) and the view's screenshots of the component.
 * Judged by their bytes as the media library judges uploads, raster images
 * only (an SVG can carry script, so none is taken), then kept as one WebP
 * no wider than the task's limit, upright and with every bit of metadata
 * left out. Nothing here is public: admins and their agents read them
 * through the admin API.
 */

export type TaskImageData = { data: Buffer; width: number; height: number };

const rasters = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
  "image/gif",
]);
// One at a time: an admin asks rarely, and decoding a large image is heavy.
const work = limitConcurrency(1);

const refuse = (status: 413 | 415 | 422, message: string, code: string) =>
  new HTTPException(status, { message, cause: { code } });

/** The image as a task keeps it, or a refusal: 413, 415 or 422. */
export async function taskImage(
  bytes: Uint8Array,
  max: number,
  what: string,
): Promise<TaskImageData> {
  if (bytes.length > max)
    throw refuse(
      413,
      `The ${what} is larger than ${Math.round(max / 1024 / 1024)} MB`,
      mediaErrorCodes.tooLarge,
    );
  const found = sniff(bytes);
  if (!found.ok || !rasters.has(found.mime))
    throw refuse(
      415,
      `The ${what} isn't an image a task takes: add a JPEG, PNG, WebP, AVIF or GIF (an SVG can carry script, so none is taken).`,
      mediaErrorCodes.unsupported,
    );
  return work(async () => {
    try {
      const { data, info } = await sharp(bytes, {
        limitInputPixels: mediaLimits.pixels,
        failOn: "error",
      })
        .rotate()
        .resize({
          width: designTaskLimits.imageWidth,
          withoutEnlargement: true,
        })
        .webp({ quality: 80, effort: 4 })
        .toBuffer({ resolveWithObject: true });
      return { data, width: info.width, height: info.height };
    } catch {
      throw refuse(
        422,
        `The ${what} couldn't be read; it may be damaged. Export it again and add that.`,
        mediaErrorCodes.unreadable,
      );
    }
  });
}
