import assert from "node:assert/strict";
import test from "node:test";
import {
  answeringWidth,
  mediaRewrite,
  numberRange,
  type RewriteTarget,
  rewriteText,
  widthBands,
} from "../../src/modules/media/rewrite.js";

// PRD 131: what Replace everywhere writes, as patterns Postgres applies to
// rows and the server applies to an old version being restored. Here
// without a database; tests/integration/media-replace.test.ts runs the
// same cases through Postgres and compares.

const from = "a".repeat(32);
const to = "b".repeat(32);
const target = (change: Partial<RewriteTarget> = {}): RewriteTarget => ({
  id: to,
  revision: "0a1b2c3d",
  original: "original.jpg",
  widths: [320, 640, 1280],
  video: false,
  ...change,
});
const rewrite = (text: string, change: Partial<RewriteTarget> = {}) =>
  rewriteText(text, mediaRewrite(from, target(change)).pairs);

test("a pattern for a range of whole numbers matches every number in it and no other", () => {
  for (const [low, high] of [
    [0, 0],
    [0, 9],
    [0, 639],
    [1, 319],
    [320, 639],
    [640, 959],
    [640, 1279],
    [999, 1000],
    [1280, 9999],
    [7, 7],
    [95, 105],
    [1920, 9999],
  ] as const) {
    const pattern = new RegExp(`^(?:${numberRange(low, high)})$`);
    for (let value = 0; value <= 10_050; value += 1)
      assert.equal(
        pattern.test(String(value)),
        value >= low && value <= high,
        `${value} in ${low} to ${high}`,
      );
    // Written without leading zeros, as the library writes a size.
    assert.equal(pattern.test(`0${low}`), false);
  }
  assert.equal(new RegExp(`^(?:${numberRange(5, 4)})$`).test("5"), false);
});

test("each size answers for the widths from itself up to the next, and the smallest for anything narrower", () => {
  for (const widths of [[320, 640, 1280], [40], [320, 640, 960, 1280, 1920]]) {
    const bands = widthBands(widths);
    for (let asked = 0; asked <= 9999; asked += 1) {
      const band = bands.filter(([low, high]) => asked >= low && asked <= high);
      assert.equal(band.length, 1, `${asked} of ${widths}`);
      assert.equal(band[0]?.[2], answeringWidth(widths, asked));
    }
  }
  assert.equal(answeringWidth([320, 640], 640), 640);
  assert.equal(answeringWidth([320, 640], 639), 320);
  assert.equal(answeringWidth([320, 640], 100), 320);
  assert.equal(answeringWidth([320, 640], 5000), 640);
  assert.equal(answeringWidth([], 640), undefined);
});

test("a place in a bucket keeps its width when the other file has that size, and takes the nearest it has when it doesn't", () => {
  const cdn = "https://cdn.example.com";
  // The same width, on the other file's current revision.
  assert.equal(
    rewrite(`${cdn}/${from}/00000000/1280.webp`),
    `${cdn}/${to}/0a1b2c3d/1280.webp`,
  );
  assert.equal(
    rewrite(`${cdn}/${from}/00000000/640.webp 640w`),
    `${cdn}/${to}/0a1b2c3d/640.webp 640w`,
  );
  // A width it doesn't have: the widest that isn't wider, as /media
  // answers, and its smallest for one narrower than all of them.
  assert.equal(
    rewrite(`${cdn}/${from}/00000000/960.webp`),
    `${cdn}/${to}/0a1b2c3d/640.webp`,
  );
  assert.equal(
    rewrite(`${cdn}/${from}/00000000/1920.webp`),
    `${cdn}/${to}/0a1b2c3d/1280.webp`,
  );
  assert.equal(
    rewrite(`${cdn}/${from}/00000000/200.webp`),
    `${cdn}/${to}/0a1b2c3d/320.webp`,
  );
  // Never the largest for a thumbnail, which is what it used to become.
  assert.notEqual(
    rewrite(`${cdn}/${from}/00000000/320.webp`),
    `${cdn}/${to}/0a1b2c3d/1280.webp`,
  );
  // A srcset: each size on its own.
  assert.equal(
    rewrite(
      `${cdn}/${from}/00000000/320.webp 320w, ${cdn}/${from}/00000000/640.webp 640w, ${cdn}/${from}/00000000/960.webp 960w`,
    ),
    `${cdn}/${to}/0a1b2c3d/320.webp 320w, ${cdn}/${to}/0a1b2c3d/640.webp 640w, ${cdn}/${to}/0a1b2c3d/640.webp 960w`,
  );
  // Its own file is the other's largest size (an image's original never
  // loads from a bucket), and a video's is the video.
  assert.equal(
    rewrite(`${cdn}/${from}/00000000/original.jpg`),
    `${cdn}/${to}/0a1b2c3d/1280.webp`,
  );
  assert.equal(
    rewrite(`${cdn}/${from}/00000000/original.mp4`, {
      widths: [],
      video: true,
      original: "original.webm",
    }),
    `${cdn}/${to}/0a1b2c3d/original.webm`,
  );
  // A file served through /media (an SVG) has no place in a bucket to
  // give: that form is left, and isn't among what's written.
  const svg = { widths: [], original: "original.svg" };
  assert.equal(
    rewrite(`${cdn}/${from}/00000000/640.webp`, svg),
    `${cdn}/${from}/00000000/640.webp`,
  );
  const { written, named } = mediaRewrite(from, target(svg));
  assert.equal(
    new RegExp(written).test(`${cdn}/${from}/00000000/640.webp`),
    false,
  );
  assert.equal(
    new RegExp(named).test(`${cdn}/${from}/00000000/640.webp`),
    true,
  );
  // Another file's place, and a file name the bucket never holds, are
  // left alone.
  for (const text of [
    `${cdn}/${"c".repeat(32)}/00000000/640.webp`,
    `${from}/00000000/notes.txt`,
  ])
    assert.equal(rewrite(text), text);
});

test("an address through /media keeps its width, loses the version it was cached under, and a sentence's full stop is left alone", () => {
  assert.equal(
    rewrite(`/media/${from}/640.webp?v=00000000`),
    `/media/${to}/640.webp`,
  );
  // A width the other file doesn't have stays in the address: /media
  // answers it with the nearest.
  assert.equal(rewrite(`/media/${from}/960.webp`), `/media/${to}/960.webp`);
  assert.equal(
    rewrite(`/media/${from}/640.webp`, {
      widths: [],
      original: "original.svg",
    }),
    `/media/${to}/original.svg`,
  );
  assert.equal(
    rewrite(`See /media/${from}/original.png?v=00000000.`),
    `See /media/${to}/original.jpg.`,
  );
  assert.equal(
    rewrite(`::video{src="media:${from}"}`),
    `::video{src="media:${to}"}`,
  );
  // Every form at once, as a row holds them.
  assert.equal(
    rewrite(
      JSON.stringify({
        src: `/media/${from}/original.jpg`,
        thumb: `/media/${from}/320.webp`,
        code: `<link href="https://cdn.example.com/${from}/00000000/640.webp">`,
      }),
    ),
    JSON.stringify({
      src: `/media/${to}/original.jpg`,
      thumb: `/media/${to}/320.webp`,
      code: `<link href="https://cdn.example.com/${to}/0a1b2c3d/640.webp">`,
    }),
  );
});
