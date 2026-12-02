import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  type DemoManifest,
  type DemosPublished,
  demoClipId,
  demoClipIdsIn,
  demoKeysIn,
  demoManifestSchema,
  demoRoles,
  demosProductionSite,
  demosPublishedSchema,
  demoVideoAddress,
  docPageSchema,
  docStructuredData,
  docVideosIn,
  embedErrors,
  featureByKey,
  featureClipKeys,
  formatDocVideo,
  formatVtt,
  liveFeatures,
  type MediaManifest,
  type MediaMime,
  mediaTypes,
  type PageComponentName,
  type PageContent,
  pageContentSchema,
  pageVideos,
  parseDocVideo,
  parseVtt,
  replaceDocVideos,
  siteTemplate,
  starterPageContent,
  templateContent,
  videoStructuredData,
  vttSeconds,
  vttTime,
  withoutDocVideos,
} from "@repo/contracts";
import type { Logger } from "../../src/lib/logger.js";
import {
  checkDocVideos,
  demoMediaId,
  demoRevision,
  docVideoId,
  publishedEntry,
} from "../../src/modules/demo/clips.js";
import {
  applyDemoPlan,
  type DemoPlan,
  DemoPublishError,
  decodePlan,
  describeStorage,
  encodeError,
  encodePlan,
  encodeResult,
  isLocalHost,
  readOutcome,
  sameStorage,
  storageIsLocal,
  storageTargetOf,
} from "../../src/modules/demo/publish.js";
import { createPublicDocs } from "../../src/modules/docs/service.js";

const id = (n: number) => n.toString(16).padStart(32, "0");

// ---- WebVTT ----------------------------------------------------------------

test("WebVTT times read with or without hours and write with them", () => {
  assert.equal(vttSeconds("00:00:01.500"), 1.5);
  assert.equal(vttSeconds("01:02.250"), 62.25);
  assert.equal(vttSeconds("01:00:00.000"), 3600);
  assert.equal(vttSeconds("00:61:00.000"), null);
  assert.equal(vttSeconds("00:00:61.000"), null);
  assert.equal(vttSeconds("00:00:01,500"), null);
  assert.equal(vttSeconds("1.5"), null);
  assert.equal(vttTime(0), "00:00:00.000");
  assert.equal(vttTime(62.25), "00:01:02.250");
  assert.equal(vttTime(3723.4567), "01:02:03.457");
  assert.equal(vttTime(-3), "00:00:00.000");
});

test("a WebVTT file reads as its cues, skipping notes and styles", () => {
  const result = parseVtt(
    [
      "﻿WEBVTT - demo",
      "Kind: captions",
      "",
      "STYLE",
      "::cue { color: white }",
      "",
      "NOTE written by the recorder",
      "",
      "intro",
      "00:00.000 --> 00:02.500 line:90%",
      "Share your link",
      "and earn",
      "",
      "00:00:03.000 --> 00:00:05.000",
      "Payouts monthly",
      "",
    ].join("\r\n"),
  );
  assert.deepEqual(result, {
    ok: true,
    cues: [
      { start: 0, end: 2.5, text: "Share your link\nand earn", id: "intro" },
      { start: 3, end: 5, text: "Payouts monthly" },
    ],
  });
});

test("a captions file browsers would ignore is refused with the reason", () => {
  const problem = (source: string) => {
    const result = parseVtt(source);
    return result.ok ? null : result.problem;
  };
  assert.match(
    problem("1\n00:00:01,000 --> 00:00:02,000\nHello\n") ?? "",
    /looks like an SRT/,
  );
  assert.match(problem("Hello\n") ?? "", /first line must be WEBVTT/);
  assert.match(problem("WEBVTTX\n\n") ?? "", /first line must be WEBVTT/);
  assert.match(problem("WEBVTT\n") ?? "", /holds no captions/);
  assert.match(
    problem("WEBVTT\n00:00.000 --> 00:01.000\nHi\n") ?? "",
    /line 2 has a timing, but the header needs a blank line/,
  );
  assert.match(
    problem("WEBVTT\n\n00:02.000 --> 00:01.000\nHi\n") ?? "",
    /line 3 ends before it starts/,
  );
  assert.match(
    problem("WEBVTT\n\nintro\nHi there\n") ?? "",
    /line 4 should be a timing/,
  );
  assert.match(
    problem("WEBVTT\n\n00:00.000 --> 00:01.000\nHi\n\nSTYLE\n::cue {}\n") ?? "",
    /STYLE block after the captions/,
  );
  assert.match(
    problem("WEBVTT\n\n00:00.000 --> 00:01.000\nHi\0\n") ?? "",
    /null character/,
  );
  assert.match(
    problem("WEBVTT\n\nlonely\n") ?? "",
    /line 3 isn't followed by a timing/,
  );
});

test("captions written by the recorder read back the same", () => {
  const cues = [
    { start: 0, end: 2.25, text: "Your link --> their visit" },
    { start: 2.25, end: 4, text: "Earnings\n\nby month", id: "two" },
  ];
  const file = formatVtt(cues);
  assert.ok(file.startsWith("WEBVTT\n\n00:00:00.000 --> 00:00:02.250\n"));
  assert.deepEqual(parseVtt(file), {
    ok: true,
    cues: [
      { start: 0, end: 2.25, text: "Your link → their visit" },
      { start: 2.25, end: 4, text: "Earnings\nby month", id: "two" },
    ],
  });
});

// ---- The ::video directive -------------------------------------------------

test("a ::video line reads as the video it plays", () => {
  assert.deepEqual(parseDocVideo('::video{demo="affiliates"}'), {
    video: { demo: "affiliates", clip: false },
  });
  assert.deepEqual(
    parseDocVideo(
      `::video{src="media:${id(7)}" title=" Refer and earn " clip}`,
    ),
    { video: { id: id(7), title: "Refer and earn", clip: true } },
  );
  assert.deepEqual(parseDocVideo('::video{clip demo="ab-tests" title=""}  '), {
    video: { demo: "ab-tests", clip: true },
  });
  assert.equal(parseDocVideo("A video of it"), null);
  assert.equal(parseDocVideo(' ::video{demo="x"}'), null);
});

test("a ::video line that's wrong says how", () => {
  const problem = (line: string) => {
    const parsed = parseDocVideo(line);
    return parsed && "problem" in parsed ? parsed.problem : null;
  };
  assert.match(problem("::video") ?? "", /needs demo=/);
  assert.match(problem("::video{}") ?? "", /needs demo=/);
  assert.match(problem('::videos{demo="a"}') ?? "", /on a line of its own/);
  assert.match(problem('::video{demo="a"} and more') ?? "", /line of its own/);
  assert.match(problem('::video{demo="a" demo="b"}') ?? "", /given twice/);
  assert.match(problem('::video{demo="a" src="media:x"}') ?? "", /not both/);
  assert.match(problem('::video{demo="a" autoplay}') ?? "", /not autoplay/);
  assert.match(problem('::video{demo="a" clip="yes"}') ?? "", /on its own/);
  assert.match(problem("::video{demo}") ?? "", /needs a value/);
  assert.match(problem("::video{demo='a'}") ?? "", /needs a value in double/);
  assert.match(
    problem('::video{demo="a" ,clip}') ?? "",
    /Couldn't read ",clip"/,
  );
  assert.match(problem('::video{demo="Affiliates"}') ?? "", /feature key/);
  assert.match(problem('::video{src="media:abc"}') ?? "", /32-character id/);
  assert.match(problem(`::video{src="${id(1)}"}`) ?? "", /must be media:/);
  assert.match(
    problem(`::video{demo="a" title="${"x".repeat(201)}"}`) ?? "",
    /up to 200 characters/,
  );
});

test("a directive writes back as itself", () => {
  for (const video of [
    { demo: "affiliates", clip: false },
    { id: id(3), title: "Refer and earn", clip: true },
  ]) {
    assert.deepEqual(parseDocVideo(formatDocVideo(video)), { video });
  }
  assert.equal(
    formatDocVideo({ id: id(3), title: 'The "best" one', clip: false }),
    `::video{src="media:${id(3)}" title="The ”best” one"}`,
  );
});

const docWithVideos = [
  "# Affiliates",
  "",
  '::video{demo="affiliates" title="Refer and earn"}',
  "",
  "Write one like this:",
  "",
  "```md",
  '::video{demo="shown-not-played"}',
  "```",
  "",
  "~~~",
  "::video{broken",
  "~~~",
  "",
  "::video{demo=nope}",
].join("\n");

test("directives in code blocks are shown, not played", () => {
  const { videos, problems } = docVideosIn(docWithVideos);
  assert.deepEqual(videos, [
    { demo: "affiliates", title: "Refer and earn", clip: false, line: 3 },
  ]);
  assert.deepEqual(
    problems.map((each) => each.line),
    [15],
  );
  const replaced = replaceDocVideos(docWithVideos, (video) =>
    video ? `[${video.demo}]` : null,
  );
  assert.match(replaced, /^\[affiliates\]$/m);
  assert.match(replaced, /^::video\{demo="shown-not-played"\}$/m);
  assert.match(replaced, /^::video\{broken$/m);
  assert.doesNotMatch(replaced, /demo=nope/);
  // Search and llms.txt read the title in a video's place.
  const words = withoutDocVideos(docWithVideos);
  assert.match(words, /^Refer and earn$/m);
  assert.doesNotMatch(words, /::video\{demo="affiliates"/);
});

// ---- The manifest, the publish plan and the docs check ---------------------

const manifest: DemoManifest = demoManifestSchema.parse({
  feature: "affiliates",
  title: "Refer and earn",
  alt: "A partner copies their referral link and sees this month's earnings.",
  docs: "the-affiliate-program",
  duration: 13.04,
  width: 1728,
  height: 1080,
  recordedAt: "2026-11-30T10:00:00.000Z",
  files: {
    video: "affiliates.mp4",
    webm: "affiliates.webm",
    poster: "affiliates-poster.jpg",
    captions: "affiliates.vtt",
  },
});

const bytesOf = (text: string) => new TextEncoder().encode(text);
const publishedFiles = () => ({
  video: {
    id: demoMediaId("affiliates", "video"),
    revision: "0a1b2c3d",
    bytes: 5,
  },
  webm: {
    id: demoMediaId("affiliates", "webm"),
    revision: "1a1b2c3d",
    bytes: 6,
  },
  poster: {
    id: demoMediaId("affiliates", "poster"),
    revision: "2a1b2c3d",
    bytes: 7,
  },
  captions: {
    id: demoMediaId("affiliates", "captions"),
    revision: "3a1b2c3d",
    bytes: 8,
  },
});
const production = {
  site: demosProductionSite,
  publishedAt: "2026-11-30T11:00:00.000Z",
};

test("a clip's manifest is checked before it's published", () => {
  const bad = (patch: Record<string, unknown>) =>
    !demoManifestSchema.safeParse({ ...manifest, ...patch }).success;
  assert.ok(bad({ feature: "Affiliates" }));
  assert.ok(bad({ feature: "a".repeat(41) }));
  assert.ok(bad({ title: " " }));
  assert.ok(bad({ alt: "" }));
  assert.ok(bad({ docs: "Not a slug" }));
  assert.ok(bad({ duration: 0 }));
  assert.ok(bad({ files: { ...manifest.files, poster: "" } }));
  assert.ok(!bad({ docs: null }));
});

test("a clip's files have the same ids everywhere", () => {
  assert.equal(
    demoMediaId("affiliates", "video"),
    demoMediaId("affiliates", "video"),
  );
  assert.match(demoMediaId("affiliates", "video"), /^[0-9a-f]{32}$/);
  assert.notEqual(
    demoMediaId("affiliates", "video"),
    demoMediaId("affiliates", "webm"),
  );
  assert.notEqual(
    demoMediaId("affiliates", "video"),
    demoMediaId("ab-tests", "video"),
  );
  assert.match(demoRevision(bytesOf("x")), /^[0-9a-f]{8}$/);
  assert.equal(
    docVideoId({ demo: "affiliates" }),
    demoMediaId("affiliates", "video"),
  );
  assert.equal(docVideoId({ id: id(9), demo: "affiliates" }), id(9));
});

test("where files are kept compares without keys, and local means this machine", () => {
  const bucket = storageTargetOf({
    S3_BUCKET: "media",
    S3_ENDPOINT: "https://Storage.Example.com/some/path",
  });
  assert.deepEqual(bucket, {
    kind: "s3",
    endpoint: "https://storage.example.com",
    bucket: "media",
  });
  assert.ok(
    sameStorage(
      bucket,
      storageTargetOf({
        S3_BUCKET: "media",
        S3_ENDPOINT: "https://storage.example.com",
      }),
    ),
  );
  assert.ok(
    !sameStorage(
      bucket,
      storageTargetOf({
        S3_BUCKET: "other",
        S3_ENDPOINT: "https://storage.example.com",
      }),
    ),
  );
  const folder = storageTargetOf({ MEDIA_DIR: "/srv/media" });
  assert.deepEqual(folder, { kind: "disk", dir: "/srv/media" });
  assert.ok(!sameStorage(bucket, folder));
  assert.equal(
    describeStorage(bucket),
    "the bucket media at storage.example.com",
  );
  assert.equal(describeStorage(folder), "the folder /srv/media");
  assert.ok(storageIsLocal(folder));
  assert.ok(!storageIsLocal(bucket));
  assert.ok(
    storageIsLocal(
      storageTargetOf({
        S3_BUCKET: "media",
        S3_ENDPOINT: "http://127.0.0.1:9000",
      }),
    ),
  );
  for (const host of ["localhost", "127.0.0.1", "[::1]", "starter.localhost"])
    assert.ok(isLocalHost(host), host);
  for (const host of [
    "postgres.railway.internal",
    "db.example.com",
    "10.0.0.5",
  ])
    assert.ok(!isLocalHost(host), host);
});

const columns = (mime: MediaMime, bytes: number) => ({
  mime,
  kind: mediaTypes[mime].kind,
  bytes,
  width: null,
  height: null,
  renditions: [],
  placeholder: null,
  color: null,
});
const plan = (): DemoPlan => ({
  version: 1,
  storage: {
    kind: "s3",
    endpoint: "https://storage.example.com",
    bucket: "media",
  },
  clips: [
    {
      feature: "affiliates",
      alt: manifest.alt,
      files: (
        [
          ["video", "video/mp4"],
          ["webm", "video/webm"],
          ["poster", "image/jpeg"],
          ["captions", "text/vtt"],
        ] as const
      ).map(([role, mime], index) => ({
        role,
        id: demoMediaId("affiliates", role),
        filename: manifest.files[role],
        revision: `${index}a1b2c3d`,
        columns: columns(mime, 100 + index),
      })),
    },
  ],
});

test("the plan travels as one shell-safe word and is checked on arrival", () => {
  const encoded = encodePlan(plan());
  assert.match(encoded, /^H4sI[A-Za-z0-9_-]+$/);
  assert.deepEqual(decodePlan(encoded), plan());
  assert.deepEqual(decodePlan(`  ${encoded}\n`), plan());
  assert.throws(() => decodePlan("H4sInope"), /didn't arrive whole/);
  const tampered = plan();
  const [clip] = tampered.clips;
  if (clip?.files[0]) clip.files[0].columns.kind = "image";
  assert.throws(
    () => decodePlan(encodePlan(tampered)),
    /isn't one this server reads/,
  );
  const short = plan();
  short.clips[0]?.files.pop();
  assert.throws(
    () => decodePlan(encodePlan(short)),
    /isn't one this server reads/,
  );
});

test("the library half's answer is one line among whatever else is printed", () => {
  const result = {
    version: 1 as const,
    site: demosProductionSite,
    applied: false,
    clips: [],
  };
  assert.deepEqual(
    readOutcome(`Welcome to Railway\r\n${encodeResult(result)}\r\n`),
    { result },
  );
  assert.deepEqual(
    readOutcome(`noise\n${encodeError("The files went elsewhere.\nTwice.")}\n`),
    { error: "The files went elsewhere.\nTwice." },
  );
  assert.equal(readOutcome("bash: node: not found"), null);
});

test("the library half refuses files that went to other storage, before reading anything", async () => {
  const touched: string[] = [];
  const media = new Proxy(
    {},
    {
      get: (_, name) => () => {
        touched.push(String(name));
        throw new Error("not expected");
      },
    },
  ) as Parameters<typeof applyDemoPlan>[0]["media"];
  await assert.rejects(
    applyDemoPlan({
      media,
      audit: { record: async () => {} },
      storage: {
        kind: "s3",
        endpoint: "https://storage.example.com",
        bucket: "prod-media",
      },
      site: demosProductionSite,
      plan: plan(),
      apply: true,
    }),
    (error: Error) =>
      error instanceof DemoPublishError &&
      /The files went to the bucket media at storage\.example\.com, but starter\.withseismic\.com keeps its files in the bucket prod-media/.test(
        error.message,
      ),
  );
  assert.deepEqual(touched, []);
});

test("a published clip is recorded by feature and site, with its files' ids", () => {
  const entry = publishedEntry(manifest, publishedFiles(), production);
  const published = demosPublishedSchema.parse({ affiliates: entry });
  assert.equal(published.affiliates?.site, "starter.withseismic.com");
  assert.equal(published.affiliates?.docs, "the-affiliate-program");
  assert.equal(
    published.affiliates?.files.video.id,
    demoMediaId("affiliates", "video"),
  );
  assert.equal(
    demoVideoAddress(entry),
    `/media/${demoMediaId("affiliates", "video")}/original.mp4`,
  );
  assert.ok(!demosPublishedSchema.safeParse({ Bad: entry }).success);
  const { site: _, ...siteless } = entry;
  assert.ok(!demosPublishedSchema.safeParse({ affiliates: siteless }).success);
});

test("a clip's library ids are the same in the browser as when published", () => {
  // The browser works clip ids out with its own SHA-256 (demo-clip.ts);
  // they must be the ids `pnpm demos:publish` gives the files.
  for (const key of [...featureClipKeys, "a", "x".repeat(40)])
    for (const role of demoRoles)
      assert.equal(demoClipId(key, role), demoMediaId(key, role), key);
  assert.equal(demoClipId("forms"), demoMediaId("forms", "video"));
  // A page names a clip by its key, in any block's `demo` prop.
  const content = {
    a: { props: { demo: "forms", title: "x" } },
    b: { props: { items: [{ demo: "ab-tests" }, { demo: "forms" }] } },
    c: { props: { demo: { label: "Try the demo", href: "/sign-in" } } },
    d: { props: { demo: "Not A Key" } },
  };
  assert.deepEqual(demoKeysIn(content), ["forms", "ab-tests"]);
  assert.deepEqual(demoClipIdsIn(content), [
    demoMediaId("forms", "video"),
    demoMediaId("ab-tests", "video"),
  ]);
});

test("the docs check fails on a clip no feature has, or a video that isn't a production clip", () => {
  const published: DemosPublished = {
    affiliates: publishedEntry(manifest, publishedFiles(), production),
  };
  const videoId = demoMediaId("affiliates", "video");
  const doc = (markdown: string) => [{ source: "39-embeds.md", markdown }];
  assert.deepEqual(
    checkDocVideos(
      doc(
        `::video{demo="affiliates"}\n\n::video{src="media:${videoId}" clip}\n\n\`\`\`\n::video{demo="billing"}\n\`\`\``,
      ),
      published,
    ),
    [],
  );
  // A feature's clip that isn't published yet is fine: the doc leaves it
  // out until it is.
  assert.deepEqual(
    checkDocVideos(doc('::video{demo="billing"}'), published),
    [],
  );
  const problems = checkDocVideos(
    doc(
      `Intro\n\n::video{demo="billing-portal"}\n\n::video{src="media:${id(4)}"}\n\n::video{demo=billing}`,
    ),
    published,
  );
  assert.equal(problems.length, 3);
  assert.match(problems[0] ?? "", /^39-embeds\.md:7: demo needs a value/);
  assert.match(
    problems[1] ?? "",
    /^39-embeds\.md:3: there's no "billing-portal" clip/,
  );
  assert.match(
    problems[2] ?? "",
    /^39-embeds\.md:5: media:0+4 isn't a published demo's video/,
  );
  assert.equal(checkDocVideos(doc('::video{demo="affiliates"}'), {}).length, 0);
  // A local publish doesn't count, and doesn't belong in the record.
  const local: DemosPublished = {
    affiliates: publishedEntry(manifest, publishedFiles(), {
      ...production,
      site: "starter.localhost:7500",
    }),
  };
  const fromLocal = checkDocVideos(doc('::video{demo="affiliates"}'), local);
  assert.equal(fromLocal.length, 1);
  assert.match(
    fromLocal[0] ?? "",
    /^demos\/published\.json: "affiliates" was published to starter\.localhost:7500, not starter\.withseismic\.com/,
  );
});

// ---- The Video block and VideoObject ---------------------------------------

function pageWith(
  name: PageComponentName,
  props: Record<string, unknown>,
): PageContent {
  const page = starterPageContent("Video");
  page.embed = {
    type: { resolvedName: name },
    isCanvas: false,
    props,
    displayName: name,
    custom: {},
    hidden: false,
    nodes: [],
    linkedNodes: {},
    parent: "hero",
  };
  page.hero?.nodes.push("embed");
  return page;
}

const refusal = (content: PageContent) => {
  const result = pageContentSchema.safeParse(content);
  return result.success ? null : result.error.issues.map((i) => i.message);
};

test("a Video block takes a library video, as a clip, in its own shape", () => {
  const src = `/media/${id(5)}/original.mp4`;
  assert.equal(refusal(pageWith("VideoEmbed", { url: "", src })), null);
  assert.equal(
    refusal(
      pageWith("VideoEmbed", {
        url: "",
        src: `/media/${id(5)}/original.webm`,
        clip: true,
        ratio: "auto",
      }),
    ),
    null,
  );
  assert.equal(refusal(pageWith("VideoEmbed", { url: "", src: "" })), null);
  for (const bad of [
    "https://cdn.example.com/clip.mp4",
    `/media/${id(5)}/original.mov`,
    `/media/${id(5)}/thumb.webp`,
    "javascript:alert(1)",
  ])
    assert.ok(
      refusal(pageWith("VideoEmbed", { url: "", src: bad }))?.includes(
        embedErrors.libraryVideo,
      ),
      bad,
    );
  assert.deepEqual(
    refusal(pageWith("VideoEmbed", { url: "", src, clip: "yes" })),
    ["Whether a video plays as a clip must be true or false."],
  );
  assert.deepEqual(
    refusal(pageWith("VideoEmbed", { url: "", src, ratio: "2 / 1" })),
    ["A video's shape must be one of the listed ratios."],
  );
  // Or a feature's demo clip, by its key (PRD 91).
  assert.equal(
    refusal(pageWith("VideoEmbed", { url: "", demo: "forms", clip: true })),
    null,
  );
  assert.equal(refusal(pageWith("VideoEmbed", { url: "", demo: "" })), null);
  for (const bad of ["Forms", "forms!", "x".repeat(41), 7])
    assert.ok(
      refusal(pageWith("VideoEmbed", { url: "", demo: bad }))?.includes(
        embedErrors.demo,
      ),
      String(bad),
    );
});

const posterId = id(11);
const videoId = id(10);
const media: MediaManifest = {
  [videoId]: {
    width: null,
    height: null,
    alt: "A partner copies their link.",
    focus: null,
    placeholder: null,
    color: null,
    src: `/media/${videoId}/original.mp4`,
    srcset: "",
    video: {
      sources: [
        { src: `/media/${id(12)}/original.webm`, type: "video/webm" },
        { src: `/media/${videoId}/original.mp4`, type: "video/mp4" },
      ],
      poster: `/media/${posterId}/original.jpg`,
      captions: `/media/${id(13)}/original.vtt`,
      uploadedAt: "2026-11-30T11:00:00.000Z",
    },
  },
  [posterId]: {
    width: 1728,
    height: 1080,
    alt: "",
    focus: null,
    placeholder: null,
    color: null,
    src: `https://bucket.example.com/media/${posterId}/w1728.webp`,
    srcset: "",
  },
};

test("a library video a page plays is described to search engines", () => {
  const page = pageWith("VideoEmbed", {
    url: "",
    src: `/media/${videoId}/original.mp4`,
    title: "Refer and earn",
  });
  assert.deepEqual(pageVideos(page), [
    { id: videoId, title: "Refer and earn" },
  ]);
  assert.deepEqual(
    pageVideos(pageWith("VideoEmbed", { url: "https://youtu.be/dQw4w9WgXcQ" })),
    [],
  );
  const fallback = { title: "Affiliates", description: "The program." };
  assert.deepEqual(
    videoStructuredData(
      "https://example.com",
      pageVideos(page),
      media,
      fallback,
    ),
    [
      {
        "@context": "https://schema.org",
        "@type": "VideoObject",
        name: "Refer and earn",
        description: "A partner copies their link.",
        thumbnailUrl: `https://bucket.example.com/media/${posterId}/w1728.webp`,
        uploadDate: "2026-11-30T11:00:00.000Z",
        contentUrl: `https://example.com/media/${videoId}/original.mp4`,
      },
    ],
  );
  // Once per video, and only with a poster.
  assert.equal(
    videoStructuredData(
      "https://example.com",
      [{ id: videoId }, { id: videoId }],
      media,
      fallback,
    ).length,
    1,
  );
  const noPoster = {
    [videoId]: {
      ...media[videoId],
      video: { ...media[videoId]?.video, poster: null },
    },
  } as MediaManifest;
  assert.deepEqual(
    videoStructuredData(
      "https://example.com",
      [{ id: videoId }],
      noPoster,
      fallback,
    ),
    [],
  );
  assert.deepEqual(
    videoStructuredData(
      "https://example.com",
      [{ id: id(99) }],
      media,
      fallback,
    ),
    [],
  );
});

test("a feature's page describes its clip, and the demos page every clip, by the feature's name", () => {
  const content = (slug: string) => {
    const page = siteTemplate.find((entry) => entry.slug === slug);
    assert.ok(page, slug);
    return templateContent(page);
  };
  const store = featureByKey("store");
  assert.ok(store);
  assert.deepEqual(pageVideos(content("features/store")), [
    { id: demoClipId(store.clip), title: store.name },
  ]);
  assert.deepEqual(
    pageVideos(content("demos")),
    liveFeatures.map((feature) => ({
      id: demoClipId(feature.clip),
      title: feature.name,
    })),
  );
});

// ---- Docs that play videos -------------------------------------------------

test("a doc's ::video plays from the library, and one that isn't there is left out", async () => {
  const dir = await mkdtemp(join(tmpdir(), "doc-videos-"));
  const published = demoMediaId("affiliates", "video");
  await writeFile(
    join(dir, "01-affiliates.md"),
    [
      "---",
      "title: Affiliates",
      "summary: Refer and earn.",
      "section: Grow",
      "---",
      "",
      "Intro words.",
      '::video{demo="affiliates" title="Refer and earn" clip}',
      "",
      '::video{demo="billing"}',
      "",
      "::video{oops}",
      "",
      "Outro words.",
      "",
    ].join("\n"),
  );
  const asked: string[][] = [];
  const errors: Record<string, unknown>[] = [];
  const logger = {
    error: (fields: Record<string, unknown>) => errors.push(fields),
  } as unknown as Logger;
  const docs = createPublicDocs({
    dir,
    logger,
    media: {
      async manifestOf(ids) {
        asked.push(ids);
        return { [published]: media[videoId] } as MediaManifest;
      },
    },
  });
  const page = docPageSchema.parse(await docs.page("affiliates"));
  assert.deepEqual(asked, [[published, demoMediaId("billing", "video")]]);
  // On a block of its own, by its media id.
  assert.match(
    page.doc.markdown,
    new RegExp(
      `Intro words\\.\\n\\n::video\\{src="media:${published}" title="Refer and earn" clip\\}\\n`,
    ),
  );
  assert.doesNotMatch(page.doc.markdown, /billing|oops/);
  assert.ok(page.media?.[published]?.video);
  // A clip that isn't published yet is left out quietly; a line that
  // doesn't parse is logged.
  assert.deepEqual(
    errors.map((each) => each.directive),
    ["::video{oops}"],
  );
  const videos = docStructuredData("https://example.com", {
    ...page,
    media: { ...page.media, [posterId]: media[posterId] } as MediaManifest,
  }).filter((each) => each["@type"] === "VideoObject");
  assert.deepEqual(
    videos.map((each) => each.name),
    ["Refer and earn"],
  );
  // The library lists the doc as a place the video is used.
  assert.deepEqual(await docs.videoUses(), [
    {
      slug: "/docs/affiliates",
      title: "Affiliates",
      path: "/docs/affiliates",
      ids: [published, demoMediaId("billing", "video")],
    },
  ]);
  // Search reads the title, not the directive.
  const found = await docs.search("refer and earn");
  assert.equal(found[0]?.slug, "affiliates");
  assert.doesNotMatch(found[0]?.excerpt ?? "", /::video/);
});

test("a doc still shows, without its videos, when the library can't be read", async () => {
  const dir = await mkdtemp(join(tmpdir(), "doc-videos-"));
  await writeFile(
    join(dir, "01-affiliates.md"),
    [
      "---",
      "title: Affiliates",
      "summary: Refer and earn.",
      "section: Grow",
      "---",
      "",
      "Intro words.",
      '::video{demo="affiliates"}',
      "",
      "Outro words.",
      "",
    ].join("\n"),
  );
  const errors: { fields: Record<string, unknown>; message: string }[] = [];
  const logger = {
    error: (fields: Record<string, unknown>, message: string) =>
      errors.push({ fields, message }),
  } as unknown as Logger;
  const docs = createPublicDocs({
    dir,
    logger,
    media: {
      async manifestOf() {
        throw new Error("connection refused");
      },
    },
  });
  const page = docPageSchema.parse(await docs.page("affiliates"));
  assert.match(page.doc.markdown, /Intro words\.[\s\S]*Outro words\./);
  assert.doesNotMatch(page.doc.markdown, /::video/);
  assert.deepEqual(page.media, {});
  // Logged once, saying why, not once per video as "not published".
  assert.equal(errors.length, 1);
  assert.match(errors[0]?.message ?? "", /media library failed/);
  assert.equal(errors[0]?.fields.detail, "connection refused");
});
