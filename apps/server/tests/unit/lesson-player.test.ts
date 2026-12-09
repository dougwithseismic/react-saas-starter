import assert from "node:assert/strict";
import test from "node:test";
import {
  chapterAt,
  chapterLines,
  courseLimits,
  demoClipId,
  lessonChaptersSchema,
  linkStart,
  type MediaManifest,
  pagePath,
  parseChapterLines,
  parseVideoUrl,
  sampleCourse,
  sampleLessonClip,
  sitePageStructuredData,
  videoEmbedSrc,
} from "@repo/contracts";

// The lesson player on phones (PRD 128): chapters as an admin types them
// and as they're kept, a link's start, the players' addresses with their
// message API, and a lesson's video in its JSON-LD with its chapters.

test("chapters read from lines the way YouTube writes them, in order", () => {
  const read = parseChapterLines(
    [
      "",
      "14:02 - Questions",
      "0:00 Welcome",
      "  2:15 | Pricing on value  ",
      "1:02:03 — The long tail",
    ].join("\n"),
  );
  assert.deepEqual(read, {
    chapters: [
      { at: 0, title: "Welcome" },
      { at: 135, title: "Pricing on value" },
      { at: 842, title: "Questions" },
      { at: 3723, title: "The long tail" },
    ],
  });
  if (!("chapters" in read)) return;
  assert.equal(
    chapterLines(read.chapters),
    "0:00 Welcome\n2:15 Pricing on value\n14:02 Questions\n1:02:03 The long tail",
  );
  // Read back, they're the same.
  assert.deepEqual(parseChapterLines(chapterLines(read.chapters)), read);
  assert.deepEqual(parseChapterLines("  \n"), { chapters: [] });
});

test("a chapter line that isn't one says which and why", () => {
  assert.deepEqual(parseChapterLines("0:00 Welcome\nPricing at 2:15"), {
    error: "Line 2: start with a time, like 2:15 Pricing",
  });
  assert.deepEqual(parseChapterLines("2:75 Pricing"), {
    error: "Line 1: that time doesn't exist",
  });
  assert.deepEqual(parseChapterLines("1:75:00 Pricing"), {
    error: "Line 1: that time doesn't exist",
  });
  assert.deepEqual(parseChapterLines("2:15"), {
    error: "Line 1: name the chapter after its time",
  });
  assert.deepEqual(parseChapterLines("2:15 Pricing\n2:15 Again"), {
    error: "Two chapters start at the same time",
  });
  const many = Array.from(
    { length: courseLimits.chapters + 1 },
    (_, index) => `${index}:00 Part ${index}`,
  ).join("\n");
  assert.deepEqual(parseChapterLines(many), { error: "Up to 50 chapters" });
  assert.deepEqual(parseChapterLines(`0:00 ${"x".repeat(81)}`), {
    error: "Keep a chapter's title to 80 characters",
  });
});

test("chapters are kept sorted and checked however they arrive", () => {
  assert.deepEqual(
    lessonChaptersSchema.parse([
      { at: 300, title: " Questions " },
      { at: 0, title: "Welcome" },
    ]),
    [
      { at: 0, title: "Welcome" },
      { at: 300, title: "Questions" },
    ],
  );
  assert.equal(
    lessonChaptersSchema.safeParse([{ at: -1, title: "Before" }]).success,
    false,
  );
  assert.equal(
    lessonChaptersSchema.safeParse([{ at: 1.5, title: "Half" }]).success,
    false,
  );
  assert.equal(
    lessonChaptersSchema.safeParse([{ at: 86_400, title: "A day" }]).success,
    false,
  );
});

test("the chapter playing is the last one that started", () => {
  const chapters = [
    { at: 10, title: "One" },
    { at: 135, title: "Two" },
    { at: 300, title: "Three" },
  ];
  assert.equal(chapterAt(chapters, 0), -1);
  assert.equal(chapterAt(chapters, 10), 0);
  assert.equal(chapterAt(chapters, 134.9), 0);
  assert.equal(chapterAt(chapters, 135), 1);
  assert.equal(chapterAt(chapters, 9000), 2);
  assert.equal(chapterAt([], 50), -1);
});

test("a link's start reads seconds or YouTube's 1h2m3s, and nothing else", () => {
  assert.equal(linkStart("?t=135"), 135);
  assert.equal(linkStart("?t=135s"), 135);
  assert.equal(linkStart("?t=2m15s"), 135);
  assert.equal(linkStart("?t=1h2m3s"), 3723);
  assert.equal(linkStart("?t=2m"), 120);
  assert.equal(linkStart("?page=2&t=0"), 0);
  assert.equal(linkStart(""), null);
  assert.equal(linkStart("?t="), null);
  assert.equal(linkStart("?t=soon"), null);
  assert.equal(linkStart("?t=-5"), null);
  assert.equal(linkStart("?t=999999"), null);
});

test("a lesson's YouTube or Vimeo player loads with its message API, where asked", () => {
  const youtube = parseVideoUrl("https://youtu.be/dQw4w9WgXcQ?t=30");
  const vimeo = parseVideoUrl("https://vimeo.com/76979871/abc123def0");
  assert.ok(youtube && vimeo);
  // Unchanged without options: the link's own start.
  assert.equal(
    videoEmbedSrc(youtube),
    "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1&rel=0&playsinline=1&start=30",
  );
  assert.equal(
    videoEmbedSrc(youtube, { api: "http://localhost:8570", start: 135.8 }),
    "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1&rel=0&playsinline=1&start=135&enablejsapi=1&origin=http%3A%2F%2Flocalhost%3A8570",
  );
  assert.equal(
    videoEmbedSrc(youtube, { start: 0 }),
    "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1&rel=0&playsinline=1",
  );
  assert.equal(
    videoEmbedSrc(vimeo, { api: "https://example.com", start: 90 }),
    "https://player.vimeo.com/video/76979871?dnt=1&autoplay=1&h=abc123def0#t=90s",
  );
});

const origin = "https://example.com";
const node = (name: string, props: Record<string, unknown>) => ({
  type: { resolvedName: name },
  props,
  nodes: [],
});
const page = (...blocks: ReturnType<typeof node>[]) => ({
  ROOT: {
    type: { resolvedName: "Page" },
    props: {},
    nodes: blocks.map((_, index) => `b${index}`),
  },
  ...Object.fromEntries(blocks.map((block, index) => [`b${index}`, block])),
});
const chapters = [
  { at: 0, title: "Welcome" },
  { at: 135, title: "Pricing on value" },
];
const clips = [
  {
    "@type": "Clip",
    name: "Welcome",
    startOffset: 0,
    endOffset: 135,
    url: `${origin}/courses/growth/price?t=0`,
  },
  {
    "@type": "Clip",
    name: "Pricing on value",
    startOffset: 135,
    url: `${origin}/courses/growth/price?t=135`,
  },
];
const videosOf = (data: Record<string, unknown>[]) =>
  data.filter((entry) => entry["@type"] === "VideoObject");

test("a lesson's YouTube video is in its JSON-LD with its chapters as clips", () => {
  const content = page(
    node("VideoEmbed", {
      url: "https://www.youtube.com/watch?v=abc",
      clip: true,
    }),
    node("VideoEmbed", {
      url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      title: "How to price",
    }),
  );
  const input = {
    origin,
    slug: "courses/growth/price",
    path: "/courses/growth/price",
    title: "Price on value",
    description: "Set the price on value.",
    content,
    publishedAt: "2026-12-01T10:00:00.000Z",
  };
  assert.deepEqual(
    videosOf(sitePageStructuredData({ ...input, lesson: { chapters } })),
    [
      {
        "@context": "https://schema.org",
        "@type": "VideoObject",
        name: "How to price",
        description: "Set the price on value.",
        thumbnailUrl: "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg",
        uploadDate: "2026-12-01T10:00:00.000Z",
        embedUrl: "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
        hasPart: clips,
      },
    ],
  );
  // Not a lesson, or no date to give: none.
  assert.deepEqual(videosOf(sitePageStructuredData(input)), []);
  assert.deepEqual(
    videosOf(
      sitePageStructuredData({
        ...input,
        publishedAt: undefined,
        lesson: { chapters },
      }),
    ),
    [],
  );
  // No chapters: the video alone.
  const [alone] = videosOf(
    sitePageStructuredData({ ...input, lesson: { chapters: [] } }),
  );
  assert.equal(alone?.hasPart, undefined);
});

test("a lesson's library video carries its chapters, and only that video", () => {
  const video = "a".repeat(32);
  const other = "b".repeat(32);
  const poster = "c".repeat(32);
  const entry = (id: string) => ({
    width: null,
    height: null,
    alt: "",
    focus: null,
    placeholder: null,
    color: null,
    src: `/media/${id}/original.mp4`,
    srcset: "",
    video: {
      sources: [{ src: `/media/${id}/original.mp4`, type: "video/mp4" }],
      poster: `/media/${poster}/original.jpg`,
      captions: null,
      uploadedAt: "2026-11-01T10:00:00.000Z",
    },
  });
  const media: MediaManifest = {
    [video]: entry(video),
    [other]: entry(other),
    [poster]: {
      width: 1600,
      height: 900,
      alt: "",
      focus: null,
      placeholder: null,
      color: null,
      src: `/media/${poster}/960.webp`,
      srcset: "",
    },
  };
  const data = sitePageStructuredData({
    origin,
    slug: "courses/growth/price",
    title: "Price on value",
    description: "",
    content: page(
      node("VideoEmbed", {
        src: `/media/${video}/original.mp4`,
        title: "Main",
      }),
      node("VideoEmbed", {
        src: `/media/${other}/original.mp4`,
        title: "Aside",
      }),
    ),
    media,
    lesson: { chapters },
  });
  const [main, aside] = videosOf(data);
  assert.equal(main?.name, "Main");
  assert.deepEqual(main?.hasPart, clips);
  assert.equal(aside?.name, "Aside");
  assert.equal(aside?.hasPart, undefined);
});

test("the sample course's free lesson plays its own clip once it's published, the chapters an admin gives it as the clip's parts", () => {
  const lesson = sampleCourse.modules[0]?.lessons[0];
  assert.ok(lesson?.preview);
  if (!lesson) return;
  // As the template has it: no chapters, and no clip until it's recorded.
  assert.deepEqual(lesson.chapters, []);
  const path = pagePath(lesson.slug);
  const data = (media: MediaManifest, chapters = lesson.chapters) =>
    sitePageStructuredData({
      origin,
      slug: lesson.slug,
      path,
      title: lesson.title,
      description: lesson.description,
      content: lesson.content,
      media,
      lesson: { chapters },
    });
  assert.deepEqual(videosOf(data({})), []);
  const clip = sampleLessonClip(lesson.name);
  const video = demoClipId(clip);
  const poster = demoClipId(clip, "poster");
  const media: MediaManifest = {
    [video]: {
      width: null,
      height: null,
      alt: "",
      focus: null,
      placeholder: null,
      color: null,
      src: `/media/${video}/original.mp4`,
      srcset: "",
      video: {
        sources: [{ src: `/media/${video}/original.mp4`, type: "video/mp4" }],
        poster: `/media/${poster}/original.jpg`,
        captions: null,
        uploadedAt: "2026-12-02T12:04:21.699Z",
      },
    },
    [poster]: {
      width: 1280,
      height: 720,
      alt: "",
      focus: null,
      placeholder: null,
      color: null,
      src: `/media/${poster}/960.webp`,
      srcset: "",
    },
  };
  // Recorded and published: the lesson's video, with no parts yet.
  const [recorded] = videosOf(data(media));
  assert.equal(recorded?.name, lesson.title);
  assert.equal(recorded?.hasPart, undefined);
  // Chapters an admin gives it, at the lesson's parts.
  const chapters = [
    { at: 0, title: "Why narrow wins" },
    { at: 40, title: "Score the segments you could serve" },
    { at: 95, title: "Two worked examples" },
  ];
  const [found] = videosOf(data(media, chapters));
  assert.equal(found?.name, lesson.title);
  assert.deepEqual(
    found?.hasPart,
    chapters.map((chapter, index) => {
      const next = chapters[index + 1];
      return {
        "@type": "Clip",
        name: chapter.title,
        startOffset: chapter.at,
        ...(next ? { endOffset: next.at } : {}),
        url: `${origin}${path}?t=${chapter.at}`,
      };
    }),
  );
});
