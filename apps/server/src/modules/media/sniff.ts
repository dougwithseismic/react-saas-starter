import { type MediaKind, type MediaMime, mediaTypes } from "@repo/contracts";

/**
 * What a file is, read from its first bytes rather than its name or the
 * type the browser claimed (PRD 75). Files the library doesn't take are
 * named when they're recognised, with what to upload instead.
 */
export type Sniffed =
  | { ok: true; mime: MediaMime; kind: MediaKind }
  | { ok: false; reason: string };

const takes =
  "JPEG, PNG, WebP, AVIF, GIF, SVG, PDF, MP4, WebM, WebVTT captions, MP3 or M4A audio, or a WOFF2, WOFF, TTF or OTF font";
const asAudio = "Export it as MP3 or M4A and upload that.";
const refuse = (what: string, instead = `Upload ${takes}.`): Sniffed => ({
  ok: false,
  reason: `This is ${what}, which the library doesn't take. ${instead}`,
});
const found = (mime: MediaMime): Sniffed => ({
  ok: true,
  mime,
  kind: mediaTypes[mime].kind,
});

const ascii = (bytes: Uint8Array, start: number, length: number) =>
  String.fromCharCode(...bytes.subarray(start, start + length));
const startsWith = (bytes: Uint8Array, signature: number[], offset = 0) =>
  signature.every((byte, index) => bytes[offset + index] === byte);

// ISO base media (MP4, MOV, HEIC, AVIF): the major brand and the
// compatible ones after it.
function isoBrands(bytes: Uint8Array) {
  if (ascii(bytes, 4, 4) !== "ftyp") return null;
  const size = Math.min(
    new DataView(bytes.buffer, bytes.byteOffset, 4).getUint32(0),
    bytes.length,
    256,
  );
  const brands = [ascii(bytes, 8, 4)];
  for (let at = 16; at + 4 <= size; at += 4) brands.push(ascii(bytes, at, 4));
  return brands;
}

const mp4Brand =
  /^(iso[2-9m]|isom|mp4[12]|mp71|avc1|dash|M4V |M4VH|M4VP|MSNV|NDAS|mmp4|f4v |XAVC)$/;

function sniffIso(brands: string[]): Sniffed {
  const [major] = brands;
  if (major === "avif" || major === "avis") return found("image/avif");
  if (/^(heic|heix|hevc|hevx|heim|heis|mif1|msf1)$/.test(major ?? "")) {
    // mif1 is shared by AVIF and HEIC; the compatible brands tell.
    if (brands.includes("avif")) return found("image/avif");
    return refuse(
      "a HEIC photo",
      "Browsers can't show HEIC: export it as JPEG (or set the camera to “Most Compatible”) and upload that.",
    );
  }
  if (major === "qt  ")
    return refuse(
      "a QuickTime (MOV) video",
      "Export it as MP4 and upload that.",
    );
  // Apple's .m4v exports list M4A among their compatible brands, so an
  // M4V major brand is video before anything else.
  if (/^(M4V |M4VH|M4VP)$/.test(major ?? "")) return found("video/mp4");
  // Podcast audio (PRD 122): iTunes-style AAC in MP4. A protected track
  // (M4P) or Flash audio isn't.
  if (/^(M4A |M4B )$/.test(major ?? "") || brands.includes("M4A "))
    return found("audio/mp4");
  if (/^(M4P |F4A |F4B )$/.test(major ?? ""))
    return refuse("a protected or Flash audio file", asAudio);
  if (/^(3gp|3g2)/.test(major ?? ""))
    return refuse("a 3GP video", "Export it as MP4 and upload that.");
  if (/^(crx |CR3 )$/.test(major ?? ""))
    return refuse("a camera RAW photo", "Export it as JPEG and upload that.");
  if (brands.some((brand) => mp4Brand.test(brand))) return found("video/mp4");
  return refuse("a video or image in a format browsers can't play");
}

function sniffEbml(bytes: Uint8Array): Sniffed {
  // The DocType sits in the header's first few dozen bytes.
  const header = ascii(bytes, 0, Math.min(bytes.length, 64));
  if (header.includes("webm")) return found("video/webm");
  return refuse(
    "a Matroska (MKV) video",
    "Export it as MP4 or WebM and upload that.",
  );
}

// An MPEG audio frame header: eleven sync bits, a version that isn't the
// reserved one, Layer III, and a bitrate and sample rate that aren't bad.
function isMp3Frame(bytes: Uint8Array) {
  const [a = 0, b = 0, c = 0] = bytes;
  return (
    a === 0xff &&
    (b & 0xe0) === 0xe0 &&
    ((b >> 3) & 0b11) !== 0b01 &&
    ((b >> 1) & 0b11) === 0b01 &&
    c >> 4 !== 0b1111 &&
    ((c >> 2) & 0b11) !== 0b11
  );
}
// AAC in ADTS frames: the same sync with layer 00.
const isAdts = (bytes: Uint8Array) =>
  bytes[0] === 0xff && ((bytes[1] ?? 0) & 0xf6) === 0xf0;

function text(bytes: Uint8Array, length = 4096) {
  return new TextDecoder("utf-8", { fatal: false }).decode(
    bytes.subarray(0, length),
  );
}

// The start of an SVG once the XML declaration, comments and doctype are
// set aside.
function looksLikeSvg(bytes: Uint8Array) {
  const start = text(bytes)
    .replace(/^﻿/, "")
    .replace(/^\s*<\?xml[^>]*\?>/i, "")
    .replace(/^(\s*(<!--[\s\S]*?-->|<!DOCTYPE[^>[]*(\[[\s\S]*?\])?\s*>))*/i, "")
    .trimStart();
  return /^<svg[\s>]/i.test(start);
}

export function sniff(bytes: Uint8Array): Sniffed {
  if (bytes.length < 4)
    return refuse(
      "an empty or truncated file",
      "Check the file and upload it again.",
    );
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return found("image/jpeg");
  // Fonts (PRD 77, part B), by their signatures.
  if (ascii(bytes, 0, 4) === "wOF2") return found("font/woff2");
  if (ascii(bytes, 0, 4) === "wOFF") return found("font/woff");
  if (ascii(bytes, 0, 4) === "OTTO") return found("font/otf");
  if (
    startsWith(bytes, [0x00, 0x01, 0x00, 0x00]) ||
    ascii(bytes, 0, 4) === "true"
  )
    return found("font/ttf");
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    return found("image/png");
  if (ascii(bytes, 0, 6) === "GIF87a" || ascii(bytes, 0, 6) === "GIF89a")
    return found("image/gif");
  if (ascii(bytes, 0, 4) === "RIFF") {
    const form = ascii(bytes, 8, 4);
    if (form === "WEBP") return found("image/webp");
    if (form === "WAVE") return refuse("a WAV audio file", asAudio);
    if (form === "AVI ")
      return refuse("an AVI video", "Export it as MP4 and upload that.");
  }
  const brands = isoBrands(bytes);
  if (brands) return sniffIso(brands);
  if (startsWith(bytes, [0x1a, 0x45, 0xdf, 0xa3])) return sniffEbml(bytes);
  // At the very start, after at most a byte-order mark (which the decoder
  // drops) and some blank space.
  if (/^\s{0,64}%PDF-/.test(text(bytes, 128))) return found("application/pdf");

  if (
    startsWith(bytes, [0x49, 0x49, 0x2a, 0x00]) ||
    startsWith(bytes, [0x4d, 0x4d, 0x00, 0x2a])
  )
    return refuse("a TIFF image", "Export it as JPEG or PNG and upload that.");
  if (ascii(bytes, 0, 2) === "BM")
    return refuse("a BMP image", "Export it as PNG and upload that.");
  if (ascii(bytes, 0, 4) === "8BPS")
    return refuse(
      "a Photoshop file",
      "Export it as JPEG, PNG or WebP and upload that.",
    );
  if (startsWith(bytes, [0x00, 0x00, 0x01, 0x00]))
    return refuse("an icon (ICO) file", "Upload it as PNG or SVG.");
  if (startsWith(bytes, [0x50, 0x4b, 0x03, 0x04]))
    return refuse(
      "a ZIP archive (or a Word, Excel or PowerPoint file)",
      "Export documents as PDF and upload that.",
    );
  if (
    startsWith(bytes, [0x1f, 0x8b]) ||
    ascii(bytes, 0, 4) === "Rar!" ||
    startsWith(bytes, [0x37, 0x7a, 0xbc, 0xaf])
  )
    return refuse("a compressed archive");
  if (
    ascii(bytes, 0, 2) === "MZ" ||
    startsWith(bytes, [0x7f, 0x45, 0x4c, 0x46]) ||
    startsWith(bytes, [0xcf, 0xfa, 0xed, 0xfe])
  )
    return refuse("a program");
  // MP3 (PRD 122): an ID3 tag, or straight into an MPEG Layer III frame.
  if (ascii(bytes, 0, 3) === "ID3" || isMp3Frame(bytes))
    return found("audio/mpeg");
  if (isAdts(bytes)) return refuse("a raw AAC audio file", asAudio);
  if (ascii(bytes, 0, 4) === "OggS" || ascii(bytes, 0, 4) === "fLaC")
    return refuse("an Ogg or FLAC audio file", asAudio);

  if (looksLikeSvg(bytes)) return found("image/svg+xml");
  // A video's captions (PRD 89): WebVTT says so on its first line, after
  // at most a byte-order mark. prepare() reads the whole file.
  const start = text(bytes, 512);
  if (/^WEBVTT(?:[ \t\r\n]|$)/.test(start)) return found("text/vtt");
  if (/^\d+[ \t]*\r?\n\d{2}:\d{2}:\d{2},\d{3}[ \t]+-->/.test(start))
    return refuse(
      "an SRT subtitle file",
      "Captions are taken as WebVTT: export them from your subtitle tool as WebVTT (.vtt), or convert the SRT, and upload that.",
    );
  if (/^\s*(<!doctype html|<html)/i.test(text(bytes, 512)))
    return refuse("a web page (HTML)");
  return {
    ok: false,
    reason: `The library doesn't recognise this type of file. Upload ${takes}.`,
  };
}

/**
 * Why an SVG can't be uploaded, or null when it's safe to serve: no
 * scripts, event handlers, embedded documents or anything fetched from
 * elsewhere. Elements with a namespace prefix (`<s:script>`) and character
 * references inside a tag (`href="jav&#97;script:…"`) are refused outright,
 * as they'd slip past the checks by name. Served SVGs also carry a
 * sandboxing Content-Security-Policy.
 */
export function svgRefusal(bytes: Uint8Array): string | null {
  const source = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  // Each tag whole, quoted values and all (a value may hold a ">").
  const tags = source.match(/<(?:"[^"]*"|'[^']*'|[^'">])*>/g) ?? [];
  const checks: [RegExp | ((source: string) => boolean), string][] = [
    [/<\/?[a-z_][\w.-]*:[a-z_]/i, "an element with a namespace prefix"],
    [
      () => tags.some((tag) => tag.includes("&#")),
      "a character reference inside a tag",
    ],
    [/<script[\s>/]/i, "a script"],
    [/\son[a-z]+\s*=/i, "an event handler (an on… attribute)"],
    [/javascript\s*:/i, "a javascript: link"],
    [/<!ENTITY/i, "an XML entity"],
    [
      /<(foreignObject|iframe|embed|object|audio|video|canvas)[\s>/]/i,
      "an embedded document",
    ],
    [/@import/i, "a stylesheet import"],
    [
      /attributeName\s*=\s*["']?\s*(on|href|xlink:href)/i,
      "an animated link or handler",
    ],
    // Only links within the file and embedded raster images.
    [
      /[\s:]href\s*=(?!\s*["']?\s*(#|data:image\/(png|jpeg|gif|webp);base64,))/i,
      "a link to another file",
    ],
    [
      /url\((?!\s*["']?\s*(#|data:image\/(png|jpeg|gif|webp);base64,))/i,
      "a link to another file",
    ],
  ];
  for (const [check, what] of checks)
    if (typeof check === "function" ? check(source) : check.test(source))
      return `This SVG contains ${what}, which isn't safe to publish. Export it again without it (most editors have a “minify” or “optimise” option), or upload it as PNG.`;
  return null;
}
