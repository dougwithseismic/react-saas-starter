/**
 * Takes the metadata off files the library serves as they were uploaded
 * (PRD 75): an SVG's comments and `<metadata>` (an editor's name, a file
 * path, RDF about the author), and an MP4's tags (`udta`, `meta` and XMP
 * boxes, where a phone keeps the place a video was taken). The WebP sizes
 * made from raster images never carry any; PDFs and WebM keep theirs.
 */

/**
 * The SVG without its comments and `<metadata>` elements, or the same bytes
 * when it has neither. Read byte for byte (latin1), so a file in any
 * ASCII-compatible encoding comes back unchanged apart from what's taken
 * out. CDATA is kept as it is. Check the result, not the upload: taking a
 * comment out can join what was either side of it.
 */
export function stripSvgMetadata(bytes: Uint8Array): Uint8Array {
  const source = Buffer.from(
    bytes.buffer,
    bytes.byteOffset,
    bytes.byteLength,
  ).toString("latin1");
  let out = "";
  let at = 0;
  let changed = false;
  while (at < source.length) {
    const next = source.indexOf("<", at);
    if (next < 0) {
      out += source.slice(at);
      break;
    }
    out += source.slice(at, next);
    if (source.startsWith("<![CDATA[", next)) {
      const close = source.indexOf("]]>", next);
      const end = close < 0 ? source.length : close + 3;
      out += source.slice(next, end);
      at = end;
    } else if (source.startsWith("<!--", next)) {
      const close = source.indexOf("-->", next + 4);
      // An unclosed comment isn't XML; it's left for the browser to refuse.
      if (close < 0) {
        out += source.slice(next);
        break;
      }
      at = close + 3;
      changed = true;
    } else if (/^<metadata[\s/>]/.test(source.slice(next, next + 10))) {
      const end = metadataEnd(source, next);
      if (end < 0) {
        out += source.slice(next);
        break;
      }
      at = end;
      changed = true;
    } else {
      out += "<";
      at = next + 1;
    }
  }
  return changed ? new Uint8Array(Buffer.from(out, "latin1")) : bytes;
}

/** Where a tag starting at `start` ends (after its `>`), quoted values and all. */
function tagEnd(source: string, start: number) {
  let quote = "";
  for (let at = start + 1; at < source.length; at++) {
    const char = source[at];
    if (quote) {
      if (char === quote) quote = "";
    } else if (char === '"' || char === "'") quote = char;
    else if (char === ">") return at + 1;
  }
  return -1;
}

/** Just after the `<metadata>` element starting at `start` closes, nested ones too. */
function metadataEnd(source: string, start: number) {
  let depth = 0;
  let at = start;
  while (at < source.length) {
    const open = source.indexOf("<", at);
    if (open < 0) return -1;
    if (source.startsWith("<!--", open)) {
      const close = source.indexOf("-->", open + 4);
      if (close < 0) return -1;
      at = close + 3;
      continue;
    }
    if (source.startsWith("<![CDATA[", open)) {
      const close = source.indexOf("]]>", open);
      if (close < 0) return -1;
      at = close + 3;
      continue;
    }
    const end = tagEnd(source, open);
    if (end < 0) return -1;
    const tag = source.slice(open, end);
    if (/^<metadata[\s/>]/.test(tag)) {
      if (!/\/\s*>$/.test(tag)) depth++;
      else if (depth === 0) return end;
    } else if (/^<\/metadata\s*>$/.test(tag)) {
      depth--;
      if (depth === 0) return end;
    }
    at = end;
  }
  return -1;
}

// Adobe's XMP packet in a `uuid` box.
const xmpUuid = "be7acfcb97a942e89c71999491e3afac";
/** The boxes inside which tags are looked for: the movie, then each track. */
const mp4Containers = new Set(["moov", "trak"]);

/**
 * Blanks an MP4's tags in place: each `udta` and `meta` box at the top, in
 * `moov` or in a track, and XMP `uuid` boxes, becomes a `free` box of the
 * same size full of zeros. Nothing moves, so the offsets the file's chunk
 * tables hold stay right and it plays as before. Returns how many boxes
 * were blanked; a box that doesn't add up stops the walk at its level,
 * leaving the rest as it was.
 *
 * The caller's buffer changes.
 */
export function blankMp4Metadata(bytes: Uint8Array): number {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const type = (at: number) =>
    String.fromCharCode(...bytes.subarray(at, at + 4));
  let blanked = 0;
  const walk = (start: number, end: number, depth: number) => {
    let at = start;
    while (at + 8 <= end) {
      let size = view.getUint32(at);
      const name = type(at + 4);
      let header = 8;
      if (size === 1) {
        if (at + 16 > end) return;
        const large = view.getBigUint64(at + 8);
        if (large > BigInt(end - at)) return;
        size = Number(large);
        header = 16;
      } else if (size === 0) size = end - at;
      if (size < header || at + size > end) return;
      const tags =
        name === "udta" ||
        name === "meta" ||
        (name === "uuid" &&
          depth < 2 &&
          size >= header + 16 &&
          Buffer.from(bytes.subarray(at + header, at + header + 16)).toString(
            "hex",
          ) === xmpUuid);
      if (tags) {
        bytes.set([0x66, 0x72, 0x65, 0x65], at + 4);
        bytes.fill(0, at + header, at + size);
        blanked++;
      } else if (mp4Containers.has(name) && depth < 2)
        walk(at + header, at + size, depth + 1);
      at += size;
    }
  };
  walk(0, bytes.length, 0);
  return blanked;
}
