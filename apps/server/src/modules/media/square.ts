import { mediaErrorCodes } from "@repo/contracts";
import { HTTPException } from "hono/http-exception";
import sharp from "sharp";
import { sniff } from "./sniff.js";

/**
 * A square WebP of an image, `size` pixels a side: turned upright, cropped
 * to its middle, its first frame only, and without its metadata (where it
 * was taken, the camera). For organisation logos (PRD 90) and members'
 * profile photos (PRD 101). Refuses (415) a type not in `types`, with
 * `refused` as the message, and an image it can't read (422).
 */
export async function squareWebp(
  bytes: Uint8Array,
  {
    size,
    types,
    refused,
  }: { size: number; types: readonly string[]; refused: string },
) {
  const found = sniff(bytes);
  if (!found.ok || !types.includes(found.mime))
    throw new HTTPException(415, {
      message: refused,
      cause: { code: mediaErrorCodes.unsupported },
    });
  try {
    return await sharp(bytes, {
      limitInputPixels: 40_000_000,
      failOn: "error",
    })
      .rotate()
      .resize(size, size, { fit: "cover" })
      .webp({ quality: 86 })
      .toBuffer();
  } catch {
    throw new HTTPException(422, {
      message:
        "That image couldn't be read; it may be damaged. Export it again and try that.",
      cause: { code: mediaErrorCodes.unreadable },
    });
  }
}
