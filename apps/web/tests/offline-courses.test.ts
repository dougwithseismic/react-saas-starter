import {
  type CourseProgress,
  offlineLessonsOf,
  outlineVersion,
  type PublicModule,
} from "@repo/contracts";
import { describe, expect, it } from "vitest";
import {
  appFilesIn,
  buildOf,
  libraryFile,
  offlineCopyOf,
  onSite,
  pageCopyKey,
  sealedPage,
} from "../src/features/offline/files";
import {
  isNetworkFailure,
  joined,
  outcomeOf,
  type QueueEntry,
  waitingLabel,
  withWaiting,
} from "../src/features/offline/queue";
import { ApiError } from "../src/lib/auth-client";
import { ResponseShapeError } from "../src/lib/stale-build";

// Saving a course for offline (PRD 137): which lessons a member may save,
// what a saved lesson keeps, and the progress made offline that waits to
// be sent.
const origin = "https://example.com";
const id = "a".repeat(32);
const video = "b".repeat(32);

const modules: PublicModule[] = [
  {
    id: "mod_1",
    title: "Find the customer",
    lessons: [
      {
        id: "l1",
        title: "Pick",
        path: "/courses/growth/pick",
        minutes: 8,
        preview: false,
      },
      {
        id: "l2",
        title: "Quiz",
        path: "/courses/growth/quiz",
        minutes: 5,
        preview: false,
        completeWhen: "quiz",
      },
    ],
  },
  {
    id: "mod_2",
    title: "Grow",
    lessons: [
      {
        id: "l3",
        title: "Refer",
        path: "/courses/growth/refer",
        minutes: 6,
        preview: false,
      },
    ],
  },
];

describe("the lessons a member may save", () => {
  const progress: Pick<CourseProgress, "opensAt" | "quizzes"> = {
    opensAt: { l3: "2026-12-20T09:00:00.000Z" },
    quizzes: { l2: "form_1" },
  };

  it("saves every opened lesson, with its quiz, and lists timed ones apart", () => {
    const plan = offlineLessonsOf({ modules }, progress);
    expect(plan?.module).toBeNull();
    expect(plan?.lessons.map((one) => [one.id, one.quiz])).toEqual([
      ["l1", null],
      ["l2", "form_1"],
    ]);
    expect(plan?.timed).toEqual([
      { id: "l3", title: "Refer", opensAt: "2026-12-20T09:00:00.000Z" },
    ]);
  });

  it("keeps to one module, and knows none that isn't in the course", () => {
    const plan = offlineLessonsOf({ modules }, progress, "mod_1");
    expect(plan?.module).toEqual({ id: "mod_1", title: "Find the customer" });
    expect(plan?.lessons.map((one) => one.id)).toEqual(["l1", "l2"]);
    expect(plan?.timed).toEqual([]);
    expect(offlineLessonsOf({ modules }, progress, "mod_9")).toBeNull();
  });

  it("never saves a lesson waiting on a timer with no date yet", () => {
    const plan = offlineLessonsOf({ modules }, { opensAt: { l1: null } });
    expect(plan?.lessons.map((one) => one.id)).toEqual(["l2", "l3"]);
    expect(plan?.timed).toEqual([{ id: "l1", title: "Pick", opensAt: null }]);
    // A quiz lesson with no quiz they may take keeps none.
    expect(plan?.lessons[0]?.quiz).toBeNull();
  });

  it("tells one outline from the next", () => {
    const same = outlineVersion({ modules });
    expect(outlineVersion({ modules: structuredClone(modules) })).toBe(same);
    const renamed = structuredClone(modules);
    if (renamed[0]?.lessons[0]) renamed[0].lessons[0].title = "Pick again";
    expect(outlineVersion({ modules: renamed })).not.toBe(same);
  });
});

describe("what a saved lesson keeps", () => {
  const raw = {
    page: {
      slug: "courses/growth/pick",
      content: {
        ROOT: { props: {} },
        img: { props: { src: `/media/${id}/original.webp` } },
        doc: { props: { href: "/files/workbook.pdf" } },
        md: {
          props: {
            text: "See [the brief](/files/brief.docx) and https://youtu.be/abc and https://vimeo.com/1 and /api/forms/1",
          },
        },
        off: { props: { href: "https://other.site/file.pdf" } },
      },
    },
    media: {
      [id]: {
        src: `/media/${id}/960.webp`,
        srcset: `/media/${id}/480.webp 480w, /media/${id}/960.webp 960w`,
      },
      [video]: {
        src: `/media/${video}/original.webm`,
        srcset: "",
        video: {
          sources: [
            { src: `/media/${video}/original.webm`, type: "video/webm" },
            {
              src: `https://bucket.example.net/media/${video}/original.mp4`,
              type: "video/mp4",
            },
          ],
          poster: `/media/${id}/960.webp`,
          captions: `/media/${video}/captions.vtt`,
          uploadedAt: "2026-12-01T10:00:00.000Z",
        },
      },
    },
    experiments: [{ id: "exp" }],
    personalised: true,
    overlays: [{ id: "o" }],
    code: { head: "<script>" },
  };

  it("keeps one size of each picture and the MP4 of each library video", () => {
    const { copy, files, videos, elsewhere } = offlineCopyOf(raw, origin);
    const media = copy.media as Record<
      string,
      { src: string; srcset: string; video?: { sources: { src: string }[] } }
    >;
    expect(media[id]?.srcset).toBe("");
    expect(media[video]?.video?.sources).toEqual([
      { src: `/media/${video}/original.mp4`, type: "video/mp4" },
    ]);
    expect(videos).toEqual([
      { id: video, url: `${origin}/media/${video}/original.mp4` },
    ]);
    expect(files.sort()).toEqual(
      [
        `${origin}/files/brief.docx`,
        `${origin}/files/workbook.pdf`,
        `${origin}/media/${id}/960.webp`,
        `${origin}/media/${video}/captions.vtt`,
      ].sort(),
    );
    // YouTube and Vimeo are counted, never saved.
    expect(elsewhere).toBe(2);
  });

  it("leaves out what can't run offline", () => {
    const { copy } = offlineCopyOf(raw, origin);
    expect(copy.experiments).toEqual([]);
    expect(copy.personalised).toBe(false);
    expect(copy).not.toHaveProperty("overlays");
    expect(copy).not.toHaveProperty("code");
  });

  it("knows a sealed page", () => {
    expect(sealedPage(raw)).toBe(false);
    expect(sealedPage(null)).toBe(true);
    expect(sealedPage({ ...raw, locked: true })).toBe(true);
    expect(sealedPage({ ...raw, missing: true })).toBe(true);
    expect(
      sealedPage({
        page: {
          content: {
            lock: {
              type: { resolvedName: "Locked" },
              props: { sealed: true, page: true },
            },
          },
        },
      }),
    ).toBe(true);
    // A members-only block inside an open lesson doesn't seal the page.
    expect(
      sealedPage({
        page: {
          content: {
            lock: {
              type: { resolvedName: "Locked" },
              props: { sealed: true, page: false },
            },
          },
        },
      }),
    ).toBe(false);
  });

  it("keeps only this site's files, never the API's", () => {
    expect(onSite("/files/a.pdf#page=2", origin)).toBe(`${origin}/files/a.pdf`);
    expect(onSite("//cdn.example.com/a.pdf", origin)).toBeNull();
    expect(onSite("https://other.site/a.pdf", origin)).toBeNull();
    expect(onSite("/api/pages", origin)).toBeNull();
    expect(onSite("mailto:a@example.com", origin)).toBeNull();
    expect(
      libraryFile(`https://bucket.example.net/media/${id}/960.webp`, origin),
    ).toBe(`${origin}/media/${id}/960.webp`);
    expect(pageCopyKey("/courses/growth/pick", origin)).toBe(
      `${origin}/api/pages?path=%2Fcourses%2Fgrowth%2Fpick`,
    );
  });

  it("keeps the app's own files, not the library's or the worker", () => {
    expect(
      appFilesIn(
        [
          `${origin}/assets/index-abc.js`,
          `${origin}/assets/player-def.css`,
          `${origin}/media/${id}/960.webp`,
          `${origin}/sw.js`,
          `${origin}/@vite/client`,
          `${origin}/src/main.tsx.hot-update.js`,
          `${origin}/api/courses/growth/progress`,
          "https://fonts.example.com/a.woff2",
        ],
        origin,
      ),
    ).toEqual([
      `${origin}/assets/index-abc.js`,
      `${origin}/assets/player-def.css`,
      `${origin}/@vite/client`,
    ]);
    expect(
      buildOf('<script type="module" src="/assets/index-Ab1_c.js"></script>'),
    ).toBe("/assets/index-Ab1_c.js");
    expect(buildOf("<html></html>")).toBe("dev");
  });
});

describe("progress made offline", () => {
  const tick = (more: Partial<QueueEntry> = {}): QueueEntry =>
    ({
      kind: "progress",
      userId: "u1",
      slug: "growth",
      lessonId: "l1",
      at: 1,
      input: { complete: true },
      ...more,
    }) as QueueEntry;

  it("joins a lesson's progress to what's waiting, newer values winning", () => {
    const queue = [
      tick({ key: 4, input: { complete: true, seconds: 30 } } as never),
    ];
    expect(
      joined(queue, tick({ at: 2, input: { seconds: 90 } } as never)),
    ).toMatchObject({ key: 4, at: 2, input: { complete: true, seconds: 90 } });
    expect(
      joined(queue, tick({ input: { complete: false } } as never)),
    ).toMatchObject({ key: 4, input: { complete: false, seconds: 30 } });
    // Another lesson, or another member's, waits on its own.
    expect(joined(queue, tick({ lessonId: "l2" })).key).toBeUndefined();
    expect(joined(queue, tick({ userId: "u2" })).key).toBeUndefined();
  });

  it("keeps every quiz try on its own", () => {
    const quiz = {
      kind: "quiz",
      userId: "u1",
      slug: "growth",
      lessonId: "l2",
      formId: "form_1",
      at: 3,
      input: { data: {}, attempt: "x" },
    } as unknown as QueueEntry;
    expect(joined([{ ...quiz, key: 1 }], quiz)).toBe(quiz);
  });

  it("reads the server's answer", () => {
    expect(outcomeOf(new ResponseShapeError("/api/x"))).toBe("sent");
    expect(outcomeOf(new ApiError("Signed out", 401))).toBe("stop");
    expect(outcomeOf(new ApiError("Busy", 503))).toBe("retry");
    expect(outcomeOf(new ApiError("Slow down", 429))).toBe("retry");
    expect(outcomeOf(new ApiError("Closed", 403))).toBe("dropped");
    expect(outcomeOf(new ApiError("Out of tries", 409))).toBe("dropped");
    expect(outcomeOf(new TypeError("Failed to fetch"))).toBe("retry");
  });

  it("tells no connection from an answer", () => {
    expect(isNetworkFailure(new TypeError("Failed to fetch"))).toBe(true);
    expect(isNetworkFailure(new ApiError("Closed", 403))).toBe(false);
    expect(isNetworkFailure(new ResponseShapeError("/api/x"))).toBe(false);
    expect(isNetworkFailure(new DOMException("Stopped", "AbortError"))).toBe(
      false,
    );
  });

  it("shows the progress with what's waiting", () => {
    const progress = {
      completed: ["l2"],
      positions: { l1: 10 },
    } as unknown as CourseProgress;
    const shown = withWaiting(
      progress,
      [
        tick({ input: { complete: true, seconds: 50 } } as never),
        tick({ lessonId: "l2", input: { complete: false } } as never),
        tick({ slug: "other", lessonId: "l9" }),
      ],
      "growth",
    );
    expect(shown.completed).toEqual(["l1"]);
    expect(shown.positions).toEqual({ l1: 50 });
    expect(withWaiting(progress, [], "growth")).toBe(progress);
    expect(waitingLabel(0)).toBeNull();
    expect(waitingLabel(1)).toBe("1 change waiting to send");
    expect(waitingLabel(3)).toBe("3 changes waiting to send");
  });
});
