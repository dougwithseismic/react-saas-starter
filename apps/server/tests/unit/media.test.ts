import assert from "node:assert/strict";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  isSafeUrl,
  mediaAccept,
  mediaIdOf,
  mediaIdsIn,
  pageContentSchema,
  renditionWidths,
  reservedPaths,
} from "@repo/contracts";
import type { Database } from "@repo/db";
import { HTTPException } from "hono/http-exception";
import sharp from "sharp";
import { readEnvironment } from "../../src/config/env.js";
import type { Auth } from "../../src/modules/auth/auth.js";
import {
  limitConcurrency,
  prepareImage,
  prepareRaster,
  svgSize,
} from "../../src/modules/media/images.js";
import {
  isUpload,
  mediaRoutes,
  parseRange,
  readUpload,
} from "../../src/modules/media/routes.js";
import { createMedia, type Media } from "../../src/modules/media/service.js";
import { sniff, svgRefusal } from "../../src/modules/media/sniff.js";
import {
  diskStorage,
  MediaKeyError,
  MediaStorageError,
  mediaStorageStatus,
  missingBucketSettings,
  s3Storage,
  storageFromEnv,
} from "../../src/modules/media/storage.js";

// PRD 75: the media library's pieces that need no database.

const id = "0123456789abcdef0123456789abcdef";
const key = (file: string) => `${id}/a1b2c3d4/${file}`;
const bytes = (...values: number[]) => new Uint8Array(values);
const ascii = (text: string, pad = 32) => {
  const out = new Uint8Array(Math.max(text.length, pad));
  for (let at = 0; at < text.length; at++) out[at] = text.charCodeAt(at);
  return out;
};
const ftyp = (major: string, ...compatible: string[]) => {
  const brands = [major, "\0\0\0\0", ...compatible].join("");
  const size = 8 + brands.length;
  return ascii(`${String.fromCharCode(0, 0, 0, size)}ftyp${brands}`, size + 16);
};
const text = (source: string) => new TextEncoder().encode(source);

test("files are recognised by their bytes, not their names", () => {
  const cases: [Uint8Array, string][] = [
    [bytes(0xff, 0xd8, 0xff, 0xe0, 0, 0x10), "image/jpeg"],
    [bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0), "image/png"],
    [ascii("GIF89a"), "image/gif"],
    [ascii("RIFF\0\0\0\0WEBPVP8 "), "image/webp"],
    [ftyp("avif", "mif1", "miaf"), "image/avif"],
    [ftyp("mif1", "avif"), "image/avif"],
    [ftyp("isom", "iso2", "mp41"), "video/mp4"],
    [ftyp("mp42"), "video/mp4"],
    [
      bytes(0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x82, 0x84, ...text("webm")),
      "video/webm",
    ],
    [text("%PDF-1.7\n%âãÏÓ\n"), "application/pdf"],
    [text("﻿%PDF-1.4\n"), "application/pdf"],
    [text("\r\n  %PDF-1.5\n"), "application/pdf"],
    [text('<svg xmlns="http://www.w3.org/2000/svg"/>'), "image/svg+xml"],
    [
      text(
        '﻿<?xml version="1.0"?>\n<!-- made by hand -->\n<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "x">\n<svg width="10" height="10"></svg>',
      ),
      "image/svg+xml",
    ],
    // A video's captions (PRD 89).
    [text("WEBVTT\n\n00:00.000 --> 00:01.000\nHi\n"), "text/vtt"],
    [text("\uFEFFWEBVTT - Captions\r\n\r\n"), "text/vtt"],
    [text("WEBVTT"), "text/vtt"],
    // Podcast audio (PRD 122).
    [ascii("ID3\x04\0\0"), "audio/mpeg"],
    [bytes(0xff, 0xfb, 0x90, 0x64, 0, 0), "audio/mpeg"],
    [bytes(0xff, 0xf3, 0x84, 0xc4, 0, 0), "audio/mpeg"],
    [ftyp("M4A ", "M4A ", "mp42", "isom"), "audio/mp4"],
    [ftyp("M4B "), "audio/mp4"],
    [ftyp("mp42", "M4A ", "isom"), "audio/mp4"],
    // An iPhone or QuickTime .m4v lists M4A too, but is video.
    [ftyp("M4V ", "M4V ", "M4A ", "mp42", "isom"), "video/mp4"],
    [ftyp("M4VH", "M4A ", "mp42"), "video/mp4"],
    [ftyp("M4VP", "M4A ", "mp42"), "video/mp4"],
  ];
  for (const [input, mime] of cases) {
    const result = sniff(input);
    assert.ok(result.ok, `${mime}: ${result.ok ? "" : result.reason}`);
    assert.equal(result.mime, mime);
  }
  assert.equal((sniff(ascii("GIF89a")) as { kind: string }).kind, "image");
  assert.equal(
    (sniff(ftyp("isom")) as { kind: string }).kind,
    "video",
    "MP4 is video",
  );
  assert.equal((sniff(text("%PDF-1.4")) as { kind: string }).kind, "document");
  assert.equal((sniff(text("WEBVTT\n")) as { kind: string }).kind, "captions");
  assert.equal((sniff(ascii("ID3\x04")) as { kind: string }).kind, "audio");
  assert.equal((sniff(ftyp("M4A ")) as { kind: string }).kind, "audio");
});

test("files the library doesn't take are refused, named, with what to do", () => {
  const refused: [Uint8Array, RegExp][] = [
    [ftyp("heic", "mif1"), /HEIC.*export it as JPEG/i],
    [ftyp("qt  "), /QuickTime.*MP4/],
    [ftyp("M4P "), /protected.*MP3 or M4A/],
    [
      bytes(0x1a, 0x45, 0xdf, 0xa3, 0x42, 0x82, 0x88, ...text("matroska")),
      /MKV.*MP4 or WebM/,
    ],
    [bytes(0x49, 0x49, 0x2a, 0x00, 1, 2), /TIFF/],
    [ascii("BM6\0\0\0"), /BMP/],
    [bytes(0x50, 0x4b, 0x03, 0x04, 0, 0), /ZIP.*PDF/],
    [ascii("MZ\x90\0"), /program/],
    [ascii("RIFF\0\0\0\0WAVEfmt "), /WAV.*MP3 or M4A/],
    [ascii("OggS\0\x02"), /Ogg.*MP3 or M4A/],
    [ascii("fLaC\0\0"), /FLAC/],
    [bytes(0xff, 0xf1, 0x50, 0x80, 0, 0), /raw AAC.*MP3 or M4A/],
    [text("<!DOCTYPE html><html><body>hi</body></html>"), /HTML/],
    [text("just some notes in a text file"), /doesn't recognise/],
    // A PDF signature anywhere but the start doesn't make a PDF.
    [text("<p>not a pdf</p>\n%PDF-1.7\n"), /doesn't recognise/],
    [text(`${"x".repeat(200)}%PDF-1.7`), /doesn't recognise/],
    [bytes(1, 2), /empty or truncated/],
    [text("1\n00:00:01,000 --> 00:00:02,000\nHello\n"), /SRT subtitle.*WebVTT/],
    [text("WEBVTTX\n"), /doesn't recognise/],
  ];
  for (const [input, reason] of refused) {
    const result = sniff(input);
    assert.equal(result.ok, false, String(reason));
    if (!result.ok) {
      assert.match(result.reason, reason);
      assert.match(result.reason, /^(This is |The library doesn't recognise)/);
    }
  }
});

test("SVGs with scripts, handlers or outside links are refused", () => {
  const safe = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 10 10">
    <defs><linearGradient id="g"><stop offset="0" stop-color="#fff"/></linearGradient></defs>
    <rect fill="url(#g)" width="10" height="10"/><use xlink:href="#g"/><use href = "#g"/>
    <image href="data:image/png;base64,iVBORw0KGgo="/></svg>`;
  assert.equal(svgRefusal(text(safe)), null);
  const unsafe: [string, RegExp][] = [
    ["<svg><script>alert(1)</script></svg>", /a script/],
    ['<svg onload="alert(1)"></svg>', /event handler/],
    ['<svg><a href="javascript:alert(1)">x</a></svg>', /javascript/],
    ['<svg><image href="https://tracker.example/p.gif"/></svg>', /link/],
    ['<svg><use xlink:href="other.svg#icon"/></svg>', /link/],
    // Character references inside a tag would spell names past the checks.
    [
      '<svg><a href="&#106;avascript:alert(1)">x</a></svg>',
      /character reference/,
    ],
    [
      '<svg><a h&#114;ef="https://x.example">x</a></svg>',
      /character reference/,
    ],
    [
      '<svg><a title="a > b" href="java&#x73;cript:alert(1)">x</a></svg>',
      /character reference/,
    ],
    // Namespace prefixes would hide a script or an embedded document.
    [
      '<svg xmlns:s="http://www.w3.org/2000/svg"><s:script>alert(1)</s:script></svg>',
      /namespace prefix/,
    ],
    [
      '<svg xmlns:s="http://www.w3.org/2000/svg"><s:foreignObject><div/></s:foreignObject></svg>',
      /namespace prefix/,
    ],
    ["<svg><x:anything/></svg>", /namespace prefix/],
    ['<svg><rect style="fill:url(https://x.example/a)"/></svg>', /link/],
    ["<svg><foreignObject><div/></foreignObject></svg>", /embedded/],
    ['<!DOCTYPE svg [<!ENTITY x "y">]><svg/>', /entity/],
    ["<svg><style>@import url(#a);</style></svg>", /import/],
    ['<svg><set attributeName="onclick" to="x"/></svg>', /handler|animated/],
  ];
  for (const [source, reason] of unsafe) {
    const refusal = svgRefusal(text(source));
    assert.ok(refusal, source);
    assert.match(refusal, reason, source);
    assert.match(refusal, /upload it as PNG/);
  }
  assert.deepEqual(svgSize('<svg width="120px" height="40">'), {
    width: 120,
    height: 40,
  });
  assert.deepEqual(svgSize('<svg viewBox="0 0 64.4 32">'), {
    width: 64,
    height: 32,
  });
  assert.deepEqual(svgSize('<svg width="100%">'), {
    width: null,
    height: null,
  });
});

test("rendition widths stop at the original's width: nothing is upscaled", () => {
  assert.deepEqual(renditionWidths(4000), [320, 640, 960, 1280, 1920]);
  assert.deepEqual(renditionWidths(1920), [320, 640, 960, 1280, 1920]);
  assert.deepEqual(renditionWidths(1000), [320, 640, 960, 1000]);
  assert.deepEqual(renditionWidths(640), [320, 640]);
  assert.deepEqual(renditionWidths(320), [320]);
  assert.deepEqual(renditionWidths(100), [100]);
});

test("images get upright, metadata-free WebP sizes, a placeholder and a colour", async () => {
  // 2400 × 1600, stored on its side with EXIF orientation 6 and a location.
  const photo = await sharp({
    create: { width: 2400, height: 1600, channels: 3, background: "#3366cc" },
  })
    .jpeg()
    .withMetadata({
      orientation: 6,
      exif: { IFD0: { Copyright: "Someone" }, IFD3: { GPSLatitudeRef: "N" } },
    })
    .toBuffer();
  assert.ok((await sharp(photo).metadata()).exif, "the upload has EXIF");
  const prepared = await prepareRaster(photo);
  assert.equal(prepared.width, 1600, "turned upright");
  assert.equal(prepared.height, 2400);
  assert.deepEqual(
    prepared.renditions.map((each) => each.width),
    [320, 640, 960, 1280, 1600],
  );
  const largest = prepared.renditions.at(-1);
  assert.ok(largest);
  assert.equal(largest.height, 2400);
  const meta = await sharp(largest.data).metadata();
  assert.equal(meta.format, "webp");
  assert.equal(meta.exif, undefined, "no EXIF in the WebP");
  assert.equal(meta.width, 1600);
  assert.equal(largest.bytes, largest.data.length);
  assert.match(prepared.placeholder ?? "", /^data:image\/webp;base64,/);
  assert.ok((prepared.placeholder ?? "").length < 1000, "a tiny placeholder");
  assert.match(prepared.color ?? "", /^#[0-9a-f]{6}$/);

  // A transparent logo gets no placeholder or colour behind it.
  const logo = await sharp({
    create: {
      width: 200,
      height: 80,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
    .png()
    .toBuffer();
  const transparent = await prepareImage("image/png", logo);
  assert.deepEqual(
    transparent.renditions.map((each) => each.width),
    [200],
  );
  assert.equal(transparent.placeholder, null);
  assert.equal(transparent.color, null);

  // An animated GIF gets one animated WebP at its own width, every frame
  // kept and its metadata left out.
  const frame = (background: string) =>
    sharp({ create: { width: 40, height: 30, channels: 3, background } })
      .png()
      .toBuffer();
  const animated = await sharp([await frame("#f00"), await frame("#00f")], {
    join: { animated: true },
  })
    .gif()
    .withMetadata({ exif: { IFD0: { Copyright: "Someone" } } })
    .toBuffer();
  const gif = await prepareImage("image/gif", animated);
  assert.equal(gif.width, 40);
  assert.equal(gif.height, 30);
  assert.equal(gif.renditions.length, 1);
  const [moving] = gif.renditions;
  assert.ok(moving);
  assert.deepEqual([moving.width, moving.height], [40, 30]);
  const movingMeta = await sharp(moving.data).metadata();
  assert.equal(movingMeta.format, "webp");
  assert.equal(movingMeta.pages, 2, "both frames");
  assert.equal(movingMeta.exif, undefined, "no EXIF in the animation");

  // A damaged file is refused with a reason, not a crash.
  await assert.rejects(
    prepareRaster(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])),
    /couldn't be read/,
  );
});

test("disk storage keeps keys inside its folder and supports ranges", async () => {
  const dir = await mkdtemp(join(tmpdir(), "media-"));
  try {
    const storage = diskStorage(dir);
    await storage.put(
      key("original.pdf"),
      text("%PDF-1.7 hello"),
      "application/pdf",
    );
    await storage.put(key("320.webp"), text("webp"), "image/webp");
    const read = async (stream: ReadableStream<Uint8Array> | null) =>
      stream
        ? new TextDecoder().decode(await new Response(stream).arrayBuffer())
        : null;
    assert.equal(
      await read(await storage.get(key("original.pdf"))),
      "%PDF-1.7 hello",
    );
    assert.equal(
      await read(await storage.get(key("original.pdf"), { start: 9, end: 13 })),
      "hello",
    );
    assert.equal(await storage.get(key("640.webp")), null);
    assert.equal(await storage.head(key("320.webp")), true);
    assert.equal(await storage.head(key("640.webp")), false);
    await assert.rejects(storage.head("../x"), MediaKeyError);
    for (const bad of [
      "../../etc/passwd",
      `${id}/a1b2c3d4/../../x.webp`,
      `${id}/a1b2c3d4/original.pdf/../x`,
      `${id.toUpperCase()}/a1b2c3d4/320.webp`,
      `${id}/a1b2c3d4/evil.html`,
    ])
      await assert.rejects(storage.get(bad), MediaKeyError, bad);
    await storage.remove([key("original.pdf"), key("320.webp")]);
    assert.deepEqual(await readdir(dir), [], "empty folders are removed");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("bucket storage signs S3 requests, without a network", async () => {
  const requests: Request[] = [];
  let answer = () => new Response(null, { status: 200 });
  const fake = async (request: Request) => {
    requests.push(request);
    return answer();
  };
  const settings = {
    endpoint: "https://storage.example.test",
    bucket: "site-media",
    accessKeyId: "AKIDEXAMPLE",
    secretAccessKey: "secret-example-key",
    region: "auto",
    urlStyle: "virtual" as const,
  };
  const bucket = s3Storage(settings, fake);
  await bucket.put(key("1920.webp"), text("webp"), "image/webp");
  const [put] = requests;
  assert.ok(put);
  assert.equal(put.method, "PUT");
  assert.equal(
    put.url,
    `https://site-media.storage.example.test/${key("1920.webp")}`,
  );
  assert.match(
    put.headers.get("authorization") ?? "",
    /^AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE\/\d{8}\/auto\/s3\/aws4_request/,
  );
  assert.equal(put.headers.get("content-type"), "image/webp");
  assert.equal(
    put.headers.get("cache-control"),
    "public, max-age=31536000, immutable",
  );
  assert.ok(put.headers.get("x-amz-content-sha256"));

  const pathStyle = s3Storage({ ...settings, urlStyle: "path" }, fake);
  answer = () => new Response("bytes", { status: 206 });
  const body = await pathStyle.get(key("original.mp4"), { start: 0, end: 4 });
  assert.equal(await new Response(body).text(), "bytes");
  const get = requests.at(-1);
  assert.equal(
    get?.url,
    `https://storage.example.test/site-media/${key("original.mp4")}`,
  );
  assert.equal(get?.headers.get("range"), "bytes=0-4");

  answer = () =>
    new Response("<Error><Code>NoSuchKey</Code></Error>", { status: 404 });
  assert.equal(await bucket.get(key("640.webp")), null);
  answer = () =>
    new Response("<Error><Code>AccessDenied</Code></Error>", { status: 403 });
  await assert.rejects(bucket.get(key("640.webp")), (error: unknown) => {
    assert.ok(error instanceof MediaStorageError);
    assert.match(error.message, /403 AccessDenied/);
    return true;
  });
  // Whether a file is there, by HEAD.
  answer = () => new Response(null, { status: 200 });
  assert.equal(await bucket.head(key("640.webp")), true);
  assert.equal(requests.at(-1)?.method, "HEAD");
  answer = () => new Response(null, { status: 404 });
  assert.equal(await bucket.head(key("640.webp")), false);
  answer = () => new Response(null, { status: 403 });
  await assert.rejects(bucket.head(key("640.webp")), /check a file \(403\)/);
  answer = () => new Response(null, { status: 204 });
  const before = requests.length;
  await bucket.remove([key("original.jpg"), key("320.webp")]);
  assert.deepEqual(
    requests.slice(before).map((request) => request.method),
    ["DELETE", "DELETE"],
  );
  await assert.rejects(
    bucket.put("../x", text("x"), "text/plain"),
    MediaKeyError,
  );
});

test("the environment picks the store; production uploads wait for a bucket or MEDIA_DIR", async () => {
  const base = {
    DATABASE_URL: "postgres://localhost/test",
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
  };
  // Development: the server's disk.
  const local = readEnvironment(base);
  assert.equal(local.MEDIA_DIR, undefined);
  assert.deepEqual(mediaStorageStatus(local), {
    ready: true,
    kind: "disk",
    problem: null,
  });
  assert.equal(storageFromEnv(local).storage.kind, "disk");

  // Production without either: the server starts, uploads are refused.
  const production = { ...base, NODE_ENV: "production" };
  const bare = readEnvironment(production);
  const unset = storageFromEnv(bare);
  assert.equal(unset.status.ready, false);
  assert.match(unset.status.problem ?? "", /S3_BUCKET.*MEDIA_DIR/);
  const refusing = createMedia({} as Database, {
    ...unset,
    secret: "test-secret-with-at-least-thirty-two-characters",
  });
  await assert.rejects(
    refusing.upload("someone", { filename: "a.png" }, text("x")),
    (error: unknown) => {
      assert.ok(error instanceof HTTPException);
      assert.equal(error.status, 503);
      assert.match(
        error.message,
        /^Media storage isn't set up\. Set S3_BUCKET/,
      );
      return true;
    },
  );
  assert.throws(() => refusing.assertWritable(), HTTPException);
  // An explicit folder (on a volume) is enough.
  const folder = readEnvironment({ ...production, MEDIA_DIR: "/data/media" });
  assert.equal(mediaStorageStatus(folder).ready, true);

  // A half-set bucket no longer stops the server: uploads say what's missing.
  const half = readEnvironment({ ...base, S3_BUCKET: "media" });
  assert.deepEqual(missingBucketSettings(half), [
    "S3_ENDPOINT",
    "S3_ACCESS_KEY_ID",
    "S3_SECRET_ACCESS_KEY",
  ]);
  const halfSet = storageFromEnv(half);
  assert.equal(halfSet.status.ready, false);
  assert.equal(halfSet.status.kind, "s3");
  assert.match(halfSet.status.problem ?? "", /S3_ENDPOINT/);

  // A Railway bucket: private, virtual-hosted by default, path-style when
  // asked for either way.
  const railway = {
    ...production,
    S3_BUCKET: "media",
    S3_ENDPOINT: "https://storage.railway.app",
    S3_ACCESS_KEY_ID: "id",
    S3_SECRET_ACCESS_KEY: "secret",
  };
  const full = readEnvironment({ ...railway, S3_URL_STYLE: "virtual-hosted" });
  assert.equal(full.S3_URL_STYLE, "virtual");
  // What `railway bucket credentials` prints.
  assert.equal(
    readEnvironment({ ...railway, S3_URL_STYLE: "virtual-host" }).S3_URL_STYLE,
    "virtual",
  );
  assert.equal(full.S3_REGION, "auto");
  assert.equal(full.S3_FORCE_PATH_STYLE, "false");
  assert.deepEqual(mediaStorageStatus(full), {
    ready: true,
    kind: "s3",
    problem: null,
  });
  const urlOfStored = async (env: Record<string, string>) => {
    const { storage } = storageFromEnv(readEnvironment(env));
    assert.equal(storage.kind, "s3");
    const seen: string[] = [];
    const original = globalThis.fetch;
    globalThis.fetch = async (input) => {
      seen.push(input instanceof Request ? input.url : String(input));
      return new Response(null, { status: 200 });
    };
    try {
      await storage.put(key("320.webp"), text("webp"), "image/webp");
    } finally {
      globalThis.fetch = original;
    }
    return seen[0];
  };
  assert.equal(
    await urlOfStored(railway),
    `https://media.storage.railway.app/${key("320.webp")}`,
  );
  assert.equal(
    await urlOfStored({ ...railway, S3_FORCE_PATH_STYLE: "true" }),
    `https://storage.railway.app/media/${key("320.webp")}`,
  );
  assert.equal(
    await urlOfStored({ ...railway, S3_URL_STYLE: "path" }),
    `https://storage.railway.app/media/${key("320.webp")}`,
  );
});

test("pages point at library files by address, and those addresses are allowed", () => {
  const src = `/media/${id}/1920.webp`;
  assert.equal(mediaIdOf(src), id);
  assert.equal(mediaIdOf(`https://example.test${src}?v=a1b2c3d4`), id);
  assert.equal(mediaIdOf("/media/not-an-id/1920.webp"), null);
  assert.equal(mediaIdOf("/images/hero.webp"), null);
  const other = "fedcba9876543210fedcba9876543210";
  assert.deepEqual(
    mediaIdsIn({
      ROOT: { props: { src } },
      a: { props: { image: { src, alt: "" } } },
      b: { props: { text: `![x](/media/${other}/original.svg)` } },
    }),
    [id, other],
  );
  assert.deepEqual(mediaIdsIn({ src: "/media/0123/1920.webp" }), []);
  assert.ok(isSafeUrl(src));
  assert.ok(isSafeUrl(`https://cdn.example.test/${id}/a1b2c3d4/1920.webp`));
  const content = pageContentSchema.safeParse({
    ROOT: {
      type: { resolvedName: "Page" },
      isCanvas: true,
      props: {},
      nodes: ["image"],
    },
    image: {
      type: { resolvedName: "Image" },
      props: { src, alt: "A view" },
      nodes: [],
      parent: "ROOT",
    },
  });
  assert.ok(content.success, content.error?.message ?? "");
  assert.ok((reservedPaths as readonly string[]).includes("media"));
  assert.match(mediaAccept, /image\/jpeg/);
  assert.match(mediaAccept, /\.webm/);
});

test("uploads skip the 1 MB limit; ranges are read like browsers send them", () => {
  assert.ok(isUpload("POST", "/api/admin/media"));
  assert.ok(isUpload("PUT", `/api/admin/media/${id}/file`));
  assert.equal(isUpload("PATCH", `/api/admin/media/${id}`), false);
  assert.equal(isUpload("POST", "/api/admin/media/extra"), false);
  assert.equal(isUpload("POST", "/api/admin/pages"), false);
  assert.equal(parseRange(undefined, 100), null);
  assert.deepEqual(parseRange("bytes=0-", 100), { start: 0, end: 99 });
  assert.deepEqual(parseRange("bytes=10-19", 100), { start: 10, end: 19 });
  assert.deepEqual(parseRange("bytes=90-500", 100), { start: 90, end: 99 });
  assert.deepEqual(parseRange("bytes=-10", 100), { start: 90, end: 99 });
  assert.equal(parseRange("bytes=100-", 100), "invalid");
  assert.equal(parseRange("bytes=5-1", 100), "invalid");
  assert.equal(parseRange("bytes=0-1,5-6", 100), "invalid");
  assert.equal(parseRange("items=0-1", 100), "invalid");
});

// A body that hands out `chunk`-sized pieces until `total`, counting what
// was read, so tests can tell a refusal came before the rest was sent.
function streamed(start: Uint8Array, total: number, chunk = 1024 * 1024) {
  let sent = 0;
  const body = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        if (sent >= total) return controller.close();
        const size = Math.min(chunk, total - sent);
        const piece = new Uint8Array(size);
        if (sent === 0) piece.set(start.subarray(0, size));
        sent += size;
        controller.enqueue(piece);
      },
    },
    { highWaterMark: 0 },
  );
  return { body, sent: () => sent };
}
const upload = (body: ReadableStream<Uint8Array>, length?: number) =>
  new Request("http://localhost/api/admin/media", {
    method: "POST",
    body,
    duplex: "half",
    headers: length === undefined ? {} : { "content-length": String(length) },
  } as RequestInit);
const megabyte = 1024 * 1024;
const jpegStart = bytes(0xff, 0xd8, 0xff, 0xe0, 0, 0x10);

test("uploads over their kind's limit are refused before the rest is read", async () => {
  const refusedWith = (status: number, message: RegExp) => (error: unknown) => {
    assert.ok(error instanceof HTTPException);
    assert.equal(error.status, status);
    assert.match(error.message, message);
    return true;
  };

  // A 25 MB JPEG says so up front: refused after its first megabyte.
  const photo = streamed(jpegStart, 25 * megabyte);
  await assert.rejects(
    readUpload(upload(photo.body, 25 * megabyte)),
    refusedWith(413, /^JPEG files can be up to 20 MB; this one is 25 MB/),
  );
  assert.ok(photo.sent() <= 2 * megabyte, `read ${photo.sent()} bytes`);

  // Larger than any upload: refused before a byte is read.
  const huge = streamed(jpegStart, 200 * megabyte);
  await assert.rejects(
    readUpload(upload(huge.body, 200 * megabyte)),
    refusedWith(413, /^Files can be up to 100 MB/),
  );
  assert.ok(huge.sent() <= megabyte, `read ${huge.sent()} bytes`);

  // Without a Content-Length, reading stops at the kind's limit.
  const pdf = streamed(text("%PDF-1.7\n"), 90 * megabyte);
  await assert.rejects(
    readUpload(upload(pdf.body)),
    refusedWith(413, /^PDF files can be up to 25 MB; this one is larger/),
  );
  assert.ok(pdf.sent() <= 27 * megabyte, `read ${pdf.sent()} bytes`);

  // Files within their limit arrive whole, with or without a length.
  const small = streamed(jpegStart, 3 * megabyte + 17, 64 * 1024);
  const read = await readUpload(upload(small.body, 3 * megabyte + 17));
  assert.equal(read.length, 3 * megabyte + 17);
  assert.deepEqual([...read.subarray(0, 6)], [...jpegStart]);
  const unsized = streamed(jpegStart, 5000, 1000);
  assert.equal((await readUpload(upload(unsized.body))).length, 5000);
  const tiny = await readUpload(
    new Request("http://localhost/", { method: "POST", body: "<svg/>" }),
  );
  assert.equal(new TextDecoder().decode(tiny), "<svg/>");
});

test("HEAD answers with a file's headers without opening it", async () => {
  let reads = 0;
  const fakeMedia = {
    open: async (_id: string, file: string) => ({
      row: { revision: "a1b2c3d4", visibility: "public", filename: "a.jpg" },
      key: key("1920.webp"),
      mime: "image/webp",
      size: 1234,
      file,
    }),
    read: async () => {
      reads++;
      return new Response("x".repeat(1234)).body;
    },
  } as unknown as Media;
  const app = mediaRoutes({} as Auth, fakeMedia);
  const path = `/media/${id}/original.jpg`;

  const head = await app.request(path, { method: "HEAD" });
  assert.equal(head.status, 200);
  assert.equal(head.headers.get("content-length"), "1234");
  assert.equal(head.headers.get("content-type"), "image/webp");
  assert.equal(await head.text(), "");
  const part = await app.request(path, {
    method: "HEAD",
    headers: { range: "bytes=0-99" },
  });
  assert.equal(part.status, 206);
  assert.equal(part.headers.get("content-range"), "bytes 0-99/1234");
  assert.equal(part.headers.get("content-length"), "100");
  assert.equal(reads, 0, "HEAD opened no file");

  const get = await app.request(path);
  assert.equal(get.status, 200);
  assert.equal((await get.text()).length, 1234);
  assert.equal(reads, 1);
});

test("image work runs two at a time", async () => {
  const limit = limitConcurrency(2);
  let active = 0;
  let most = 0;
  const results = await Promise.all(
    [1, 2, 3, 4, 5].map((value) =>
      limit(async () => {
        active++;
        most = Math.max(most, active);
        await new Promise((resolve) => setTimeout(resolve, 5));
        active--;
        if (value === 3) throw new Error("three");
        return value;
      }).catch((error: Error) => error.message),
    ),
  );
  assert.deepEqual(results, [1, 2, "three", 4, 5]);
  assert.equal(most, 2);
  assert.equal(active, 0);
});
