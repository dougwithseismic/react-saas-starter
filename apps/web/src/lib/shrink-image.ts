/**
 * A picked image, no larger than the server needs: drawn onto a canvas at
 * most `sendSize` px on its longest side (the first frame of an animation),
 * as WebP, or PNG where WebP isn't made (Safari). A PNG over `maxBytes` goes
 * as JPEG on white instead, so a photo isn't refused for its size. The
 * original goes when the browser can't read it, for the server to read or
 * refuse. For organisation logos (PRD 90) and members' profile photos
 * (PRD 101).
 */
export async function shrinkImage(
  file: File,
  sendSize: number,
  maxBytes = Number.POSITIVE_INFINITY,
): Promise<Blob> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, sendSize / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    context?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const encode = (type: string) =>
      new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.9));
    // WebP keeps transparency and stays small; PNG where it isn't made.
    const webp = await encode("image/webp");
    if (webp?.type === "image/webp") return webp;
    // A browser that makes no WebP gives a PNG for it.
    const png = webp?.type === "image/png" ? webp : await encode("image/png");
    if (png && png.size <= maxBytes) return png;
    if (context) {
      context.globalCompositeOperation = "destination-over";
      context.fillStyle = "#fff";
      context.fillRect(0, 0, canvas.width, canvas.height);
    }
    const jpeg = await encode("image/jpeg");
    if (jpeg?.type === "image/jpeg") return jpeg;
    if (png) return png;
  } catch {
    // Read by the server instead.
  }
  return file;
}
