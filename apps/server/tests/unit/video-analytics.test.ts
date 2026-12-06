import assert from "node:assert/strict";
import test from "node:test";
import {
  addStretch,
  bucketAt,
  coverageOf,
  emptyBuckets,
  exitDrops,
  isVideoKey,
  milestonesReached,
  normaliseCurve,
  replayPeak,
  videoAnalyticsLimits,
  videoClock,
  videoKeyHref,
  videoKeyOf,
  videoKeyParts,
  videoTimelineSchema,
  videoViewIngestSchema,
} from "@repo/contracts";

const yt = "dQw4w9WgXcQ";
const media = "0123456789abcdef0123456789abcdef";

test("a video's key names its provider and id, and Loom has none", () => {
  assert.equal(videoKeyOf({ provider: "youtube", id: yt }), `youtube:${yt}`);
  assert.equal(
    videoKeyOf({ provider: "youtube", id: yt, start: 30 }),
    `youtube:${yt}`,
  );
  assert.equal(
    videoKeyOf({ provider: "vimeo", id: "76979871" }),
    "vimeo:76979871",
  );
  assert.equal(videoKeyOf({ provider: "media", id: media }), `media:${media}`);
  assert.equal(videoKeyOf({ provider: "loom", id: media }), null);
  // An id that doesn't fit its provider's shape has no key.
  assert.equal(videoKeyOf({ provider: "media", id: "not-hex" }), null);
  for (const key of [`youtube:${yt}`, "vimeo:1", `media:${media}`])
    assert.equal(isVideoKey(key), true, key);
  for (const key of [
    "youtube:short",
    "vimeo:abc",
    `media:${media.toUpperCase()}`,
    `loom:${media}`,
    `youtube:${yt}x`,
    "",
    7,
  ])
    assert.equal(isVideoKey(key), false, String(key));
  assert.deepEqual(videoKeyParts(`youtube:${yt}`), {
    provider: "youtube",
    id: yt,
  });
  assert.equal(
    videoKeyHref(`youtube:${yt}`),
    `https://www.youtube.com/watch?v=${yt}`,
  );
  assert.equal(videoKeyHref("vimeo:42"), "https://vimeo.com/42");
  assert.equal(videoKeyHref(`media:${media}`), null);
});

test("a position falls in its hundredth, clamped to the timeline", () => {
  assert.equal(bucketAt(0, 200), 0);
  assert.equal(bucketAt(1.99, 200), 0);
  assert.equal(bucketAt(2, 200), 1);
  assert.equal(bucketAt(199.9, 200), 99);
  assert.equal(bucketAt(200, 200), 99);
  assert.equal(bucketAt(500, 200), 99);
  assert.equal(bucketAt(-3, 200), 0);
  // An unknown length puts everything at the start.
  assert.equal(bucketAt(10, 0), 0);
  assert.equal(bucketAt(10, Number.NaN), 0);
});

test("a played stretch counts the slices it covers, not the ones it brushes", () => {
  // 200 seconds: each slice is 2 seconds, and counts with a second of it.
  const buckets = addStretch(emptyBuckets(), 10, 20, 200);
  assert.deepEqual(
    buckets.flatMap((count, index) => (count ? [index] : [])),
    [5, 6, 7, 8, 9],
  );
  // Brushing 0.5 s of slice 10 and 0.4 s of slice 4 counts neither.
  const brushed = addStretch(emptyBuckets(), 9.6, 20.5, 200);
  assert.deepEqual(
    brushed.flatMap((count, index) => (count ? [index] : [])),
    [5, 6, 7, 8, 9],
  );
  // Watching again counts again.
  addStretch(buckets, 14, 18, 200);
  assert.deepEqual(buckets.slice(5, 10), [1, 1, 2, 2, 1]);
  // A long video's slice counts with two seconds of it (36 s slices).
  const long = addStretch(emptyBuckets(), 34, 37, 3600);
  assert.deepEqual(
    long.flatMap((count, index) => (count ? [index] : [])),
    [0],
  );
  // A short video's slice needs half of it (0.3 s slices of 30 s).
  const short = addStretch(emptyBuckets(), 0, 0.1, 30);
  assert.equal(coverageOf(addStretch(emptyBuckets(), 0, 0.2, 30)), 0.01);
  assert.equal(coverageOf(short), 0);
  // Backwards, empty or unknown-length stretches change nothing.
  assert.equal(coverageOf(addStretch(emptyBuckets(), 20, 10, 200)), 0);
  assert.equal(coverageOf(addStretch(emptyBuckets(), 0, 50, 0)), 0);
  // Past the end stops at the last slice.
  const end = addStretch(emptyBuckets(), 196, 230, 200);
  assert.deepEqual(end.slice(97), [0, 1, 1]);
  // A slice's count stops at the cap.
  const capped = emptyBuckets();
  for (let pass = 0; pass < videoAnalyticsLimits.slicePlays + 10; pass++)
    addStretch(capped, 0, 2, 200);
  assert.equal(capped[0], videoAnalyticsLimits.slicePlays);
});

test("coverage is the share of slices seen at least once", () => {
  const buckets = emptyBuckets();
  buckets[0] = 3;
  buckets[50] = 1;
  assert.equal(coverageOf(buckets), 0.02);
  assert.equal(coverageOf([]), 0);
  assert.equal(coverageOf(new Array(100).fill(1)), 1);
});

test("milestones are reached at 25, 50, 75 and 90 percent", () => {
  assert.deepEqual(milestonesReached(0), []);
  assert.deepEqual(milestonesReached(24.9), []);
  assert.deepEqual(milestonesReached(50), [25, 50]);
  assert.deepEqual(milestonesReached(100), [25, 50, 75, 90]);
});

test("drop-offs are where views stop, worst first, one per stretch", () => {
  // 12% stop around slice 20 (spread over three hundredths), 6% at 60, and
  // 1% here and there, which is noise.
  const exits = new Array(100).fill(0);
  exits[19] = 0.03;
  exits[20] = 0.06;
  exits[21] = 0.03;
  exits[60] = 0.06;
  exits[5] = 0.01;
  exits[80] = 0.01;
  const drops = exitDrops(exits, 200);
  assert.equal(drops.length, 2);
  assert.equal(drops[0]?.percent, 20);
  assert.equal(drops[0]?.at, 40);
  assert.equal(drops[0]?.fall, 0.12);
  assert.equal(drops[1]?.percent, 60);
  assert.equal(drops[1]?.fall, 0.06);
  // Nobody stopping early has none; the count is honoured.
  assert.deepEqual(exitDrops(new Array(100).fill(0), 200), []);
  assert.equal(exitDrops(exits, 200, 1).length, 1);
});

test("the most-replayed stretch is the run around the rewatch curve's top", () => {
  const replays = new Array(100).fill(0.01);
  replays[40] = 0.5;
  replays[41] = 0.48;
  replays[42] = 0.45;
  replays[43] = 0.3;
  assert.deepEqual(replayPeak(replays, 200), { from: 80, to: 86 });
  // No rewatching to speak of: no peak.
  assert.equal(replayPeak(new Array(100).fill(1), 200), null);
  assert.equal(replayPeak(new Array(100).fill(0.01), 200), null);
  assert.equal(replayPeak(new Array(100).fill(0), 200), null);
  assert.equal(replayPeak([], 200), null);
  assert.equal(replayPeak(replays, 0), null);
});

test("curves scale to a top of 1 and clocks read like players'", () => {
  assert.deepEqual(normaliseCurve([0, 2, 4]), [0, 0.5, 1]);
  assert.deepEqual(normaliseCurve([0, 0]), [0, 0]);
  // Under the floor, the top is drawn at its share of it.
  assert.deepEqual(normaliseCurve([0, 0.05], 0.1), [0, 0.5]);
  assert.deepEqual(normaliseCurve([0, 0.4], 0.1), [0, 1]);
  assert.equal(videoClock(0), "0:00");
  assert.equal(videoClock(75.9), "1:15");
  assert.equal(videoClock(3725), "1:02:05");
  assert.equal(videoClock(Number.NaN), "0:00");
});

test("a view's state is checked before it's kept", () => {
  const view = {
    id: crypto.randomUUID(),
    video: `youtube:${yt}`,
    path: "/pricing",
    age: 30_000,
    duration: 212,
    watched: 40,
    deepest: 18.5,
    buckets: emptyBuckets(),
    seeks: [{ from: 10, to: 30 }],
    completed: false,
  };
  const parsed = videoViewIngestSchema.parse(view);
  // Skips default to none.
  assert.equal(parsed.skips, 0);
  const refused: Record<string, unknown>[] = [
    { id: "not-a-uuid" },
    { video: `loom:${media}` },
    { buckets: new Array(99).fill(0) },
    {
      buckets: [...new Array(99).fill(0), videoAnalyticsLimits.slicePlays + 1],
    },
    { buckets: [...new Array(99).fill(0), 1.5] },
    { duration: 0 },
    { duration: videoAnalyticsLimits.duration + 1 },
    { deepest: 101 },
    { age: videoAnalyticsLimits.ageMs + 1 },
    {
      seeks: new Array(videoAnalyticsLimits.seeks + 1).fill({ from: 0, to: 1 }),
    },
    { path: "" },
  ];
  for (const change of refused)
    assert.equal(
      videoViewIngestSchema.safeParse({ ...view, ...change }).success,
      false,
      JSON.stringify(change).slice(0, 80),
    );
  // Visitors' timelines carry markers only: no curve.
  assert.deepEqual(videoTimelineSchema.parse({ markers: [], replayed: [1] }), {
    markers: [],
  });
});
