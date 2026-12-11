/*
 * Courses' remote data (PRD 99, part A): a learner's own progress, the
 * writes the player makes (opened, where the video is, done), joining a
 * free-with-email course, and Admin → Courses. Progress is the learner's
 * alone, so it's asked in the browser and never server-rendered.
 */
import {
  addedLessonSchema,
  adminCourseListSchema,
  adminCourseSchema,
  type CertificateIssueInput,
  type CohortInput,
  type CohortUpdate,
  type CourseCreate,
  type CourseDesign,
  type CourseDesignUser,
  type CourseFunnelQuery,
  type CourseImportInput,
  type CourseInput,
  type CourseJoinInput,
  type CourseOutline,
  type CourseProgress,
  type CourseRemindersInput,
  type CourseStudentsQuery,
  type CourseTranslationSave,
  cohortlessMovedSchema,
  cohortSchema,
  courseDesignDeletedSchema,
  courseDesignListSchema,
  courseFunnelSchema,
  courseImportCheckSchema,
  courseImportListSchema,
  courseImportSchema,
  courseJoinSchema,
  coursePagePreviewSchema,
  courseProgressSchema,
  courseRemindersSchema,
  courseRemovedSchema,
  courseStudentsSchema,
  courseTranslationListSchema,
  courseTranslationSchema,
  courseWordsSchema,
  designChosenSchema,
  type LessonCreate,
  type LessonProgressInput,
  type LessonUpdate,
  ownCertificateSchema,
  pageLessonSchema,
  publicCertificateSchema,
  type StudentEnrolInput,
} from "@repo/contracts";
import { queryOptions, useQueryClient } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";
import { z } from "zod";
import { api, post, remove } from "../../lib/api";
import { ApiError } from "../../lib/auth-client";
import { queryClient } from "../../lib/query-client";
import { designsApi } from "../designs/queries";
import { isNetworkFailure, withWaiting } from "../offline/queue";
import {
  enqueue,
  load,
  rememberProgress,
  snapshot,
  waiting,
} from "../offline/store";

// --- The learner's own --------------------------------------------------

export const courseProgressKey = (slug: string) =>
  ["course-progress", slug] as const;

/**
 * Where the visitor is in a course, and whether its lessons open for them.
 * A course saved for offline (PRD 137) keeps a copy for the service worker
 * to answer with, and shows progress made offline that's still waiting.
 */
export const courseProgressOptions = (slug: string) =>
  queryOptions({
    queryKey: courseProgressKey(slug),
    queryFn: async ({ signal }) => {
      const [progress] = await Promise.all([
        api(
          `/api/courses/${encodeURIComponent(slug)}/progress`,
          courseProgressSchema,
          signal,
        ),
        load(),
      ]);
      void rememberProgress(slug, progress);
      return withWaiting(progress, waiting(), slug);
    },
    staleTime: 30_000,
  });

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

/**
 * A write tried again on a dropped connection or a server error, up to
 * three times; a refusal (signed out, no access) isn't retried.
 */
async function retried<T>(write: () => Promise<T>): Promise<T> {
  let last: unknown;
  for (const delay of [0, 1_000, 4_000]) {
    if (delay) await wait(delay);
    try {
      return await write();
    } catch (error) {
      last = error;
      if (error instanceof ApiError && error.status < 500) throw error;
      // Offline: no use waiting to try again.
      if (!navigator.onLine) throw error;
    }
  }
  throw last;
}

/**
 * The player's writes. Each one shows at once (the tick, the count) and
 * is retried; the server's answer replaces the guess.
 */
export function useLessonWrites(slug: string) {
  const client = useQueryClient();
  const key = useMemo(() => courseProgressKey(slug), [slug]);
  const settle = useCallback(
    (progress: CourseProgress) => client.setQueryData(key, progress),
    [client, key],
  );
  const open = useCallback(
    async (lessonId: string) => {
      const progress = await retried(() =>
        post(
          `/api/courses/lessons/${encodeURIComponent(lessonId)}/open`,
          courseProgressSchema,
        ),
      );
      settle(progress);
      return progress;
    },
    [settle],
  );
  const save = useCallback(
    async (lessonId: string, input: LessonProgressInput) => {
      const before = client.getQueryData<CourseProgress>(key);
      if (before) {
        const completed = new Set(before.completed);
        if (input.complete === true) completed.add(lessonId);
        if (input.complete === false) completed.delete(lessonId);
        client.setQueryData<CourseProgress>(key, {
          ...before,
          completed: [...completed],
          positions:
            input.seconds === undefined
              ? before.positions
              : { ...before.positions, [lessonId]: input.seconds },
        });
      }
      try {
        const progress = await retried(() =>
          post(
            `/api/courses/lessons/${encodeURIComponent(lessonId)}/progress`,
            courseProgressSchema,
            input,
            "PUT",
          ),
        );
        settle(progress);
        return progress;
      } catch (error) {
        // Offline in a course saved on this device (PRD 137): kept, and
        // sent when the connection is back; the tick stays.
        const saved = snapshot().saves.find((one) => one.course.slug === slug);
        const shown = client.getQueryData<CourseProgress>(key);
        if (saved && shown && isNetworkFailure(error)) {
          await enqueue({
            kind: "progress",
            userId: saved.userId,
            slug,
            lessonId,
            at: Date.now(),
            input,
          });
          return shown;
        }
        // A tick that didn't save comes off again.
        if (before && input.complete !== undefined)
          client.setQueryData(key, before);
        throw error;
      }
    },
    [client, key, settle, slug],
  );
  return useMemo(() => ({ open, save }), [open, save]);
}

/**
 * Where a video was left, sent as the page goes away: a beacon-style
 * request the browser finishes after the tab closes.
 */
export function saveOnLeave(lessonId: string, seconds: number) {
  try {
    void fetch(
      `/api/courses/lessons/${encodeURIComponent(lessonId)}/progress`,
      {
        method: "PUT",
        credentials: "include",
        keepalive: true,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ seconds }),
      },
    ).catch(() => {});
  } catch {
    // Nothing to do: the last periodic save stands.
  }
}

/** Free with email: the audience's double opt-in, then the course opens. */
export const joinCourse = (slug: string, input: CourseJoinInput) =>
  post(
    `/api/courses/${encodeURIComponent(slug)}/join`,
    courseJoinSchema,
    input,
  );

/**
 * A course's reminders off (or back on) from the link in one of them
 * (part B1): no sign-in, the token is the proof.
 */
export const setCourseReminders = (input: CourseRemindersInput) =>
  post("/api/courses/reminders", courseRemindersSchema, input);

// --- Certificates (part B2) -----------------------------------------------

/** The learner's certificate of a course they've finished, issued once. */
export const issueCertificate = (slug: string, input: CertificateIssueInput) =>
  post(
    `/api/courses/${encodeURIComponent(slug)}/certificate`,
    ownCertificateSchema,
    input,
  );

/** A certificate as anyone with its link sees it. */
export const certificateOptions = (id: string) =>
  queryOptions({
    queryKey: ["certificates", id],
    queryFn: ({ signal }) =>
      api(
        `/api/certificates/${encodeURIComponent(id)}`,
        publicCertificateSchema,
        signal,
      ),
    staleTime: 60_000,
  });

// --- Admin → Courses -----------------------------------------------------

export const adminCoursesOptions = queryOptions({
  queryKey: ["admin", "courses"],
  queryFn: ({ signal }) =>
    api("/api/admin/courses", adminCourseListSchema, signal),
});

export const adminCourseOptions = (id: string) =>
  queryOptions({
    queryKey: ["admin", "courses", id],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/courses/${encodeURIComponent(id)}`,
        adminCourseSchema,
        signal,
      ),
  });

/**
 * What the page editor previews the Course page with (PRD 156, part C1):
 * every course, and the one asked for (the newest published without).
 */
export const coursePagePreviewOptions = (slug?: string) =>
  queryOptions({
    queryKey: ["admin", "course-pages", "preview", slug ?? ""],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/course-pages/preview${slug ? `?course=${encodeURIComponent(slug)}` : ""}`,
        coursePagePreviewSchema,
        signal,
      ),
    staleTime: 30_000,
    placeholderData: (previous) => previous,
  });

/* Designs (PRD 156, part C2) ---------------------------------------------- */

export const courseDesigns = designsApi<CourseDesign, CourseDesignUser>(
  "/api/admin/course-designs",
  ["admin", "course-designs"],
  { list: courseDesignListSchema, deleted: courseDesignDeletedSchema },
);

/**
 * After a design change: what reads a course's design (each course, and
 * the list when next shown; not its students or analytics), and the pages
 * drawn with them. The designs' list is the caller's.
 */
export function refreshCourseDesigns() {
  const list = adminCoursesOptions.queryKey;
  void queryClient.invalidateQueries({
    queryKey: list,
    exact: true,
    refetchType: "none",
  });
  void queryClient.invalidateQueries({
    queryKey: list,
    predicate: (query) => query.queryKey.length === list.length + 1,
  });
  void queryClient.invalidateQueries({ queryKey: ["site-page"] });
}

/** A course's design, or null for the default. */
export const chooseCourseDesign = (id: string, designId: string | null) =>
  post(
    `/api/admin/courses/${encodeURIComponent(id)}/design`,
    designChosenSchema,
    { designId },
    "PUT",
  );

/** The lesson a page is, for the editor's lesson settings; null when it isn't one. */
export const lessonPageOptions = (pageId: string) =>
  queryOptions({
    queryKey: ["admin", "lesson-pages", pageId],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/lesson-pages/${encodeURIComponent(pageId)}`,
        pageLessonSchema.nullable(),
        signal,
      ),
  });

const enrolmentSchema = z.object({ enrolmentId: z.string() });

const courseUrl = (id: string) =>
  `/api/admin/courses/${encodeURIComponent(id)}`;

export const adminCourses = {
  create: (input: CourseCreate) =>
    post("/api/admin/courses", adminCourseSchema, input),
  update: (id: string, input: CourseInput) =>
    post(courseUrl(id), adminCourseSchema, input, "PUT"),
  remove: (id: string) => remove(courseUrl(id), courseRemovedSchema),
  outline: (id: string, outline: CourseOutline) =>
    post(`${courseUrl(id)}/outline`, adminCourseSchema, outline, "PUT"),
  addLesson: (id: string, input: LessonCreate) =>
    post(`${courseUrl(id)}/lessons`, addedLessonSchema, input),
  updateLesson: (id: string, lessonId: string, input: LessonUpdate) =>
    post(
      `${courseUrl(id)}/lessons/${encodeURIComponent(lessonId)}`,
      adminCourseSchema,
      input,
      "PUT",
    ),
  removeLesson: (id: string, lessonId: string) =>
    remove(
      `${courseUrl(id)}/lessons/${encodeURIComponent(lessonId)}`,
      adminCourseSchema,
    ),
  addPages: () =>
    post("/api/admin/course-pages", adminCourseListSchema, undefined),
  // Cohorts and students (part B1).
  createCohort: (id: string, input: CohortInput) =>
    post(`${courseUrl(id)}/cohorts`, cohortSchema, input),
  updateCohort: (id: string, cohortId: string, input: CohortUpdate) =>
    post(
      `${courseUrl(id)}/cohorts/${encodeURIComponent(cohortId)}`,
      cohortSchema,
      input,
      "PUT",
    ),
  removeCohort: (id: string, cohortId: string) =>
    remove(
      `${courseUrl(id)}/cohorts/${encodeURIComponent(cohortId)}`,
      z.object({ cohorts: z.array(cohortSchema) }),
    ),
  // Everyone in no cohort, into this one.
  moveCohortless: (id: string, cohortId: string) =>
    post(
      `${courseUrl(id)}/cohorts/${encodeURIComponent(cohortId)}/cohortless`,
      cohortlessMovedSchema,
      undefined,
    ),
  enrolStudent: (id: string, input: StudentEnrolInput) =>
    post(`${courseUrl(id)}/students`, enrolmentSchema, input),
  moveStudent: (id: string, enrolmentId: string, cohortId: string | null) =>
    post(
      `${courseUrl(id)}/students/${encodeURIComponent(enrolmentId)}`,
      enrolmentSchema,
      { cohortId },
      "PUT",
    ),
  removeStudent: (id: string, enrolmentId: string) =>
    remove(
      `${courseUrl(id)}/students/${encodeURIComponent(enrolmentId)}`,
      enrolmentSchema,
    ),
};

/** A course's students (part B1), filtered by the URL's search and cohort. */
export const courseStudentsOptions = (id: string, query: CourseStudentsQuery) =>
  queryOptions({
    queryKey: ["admin", "courses", id, "students", query],
    queryFn: ({ signal }) => {
      const params = new URLSearchParams();
      if (query.q) params.set("q", query.q);
      if (query.cohort) params.set("cohort", query.cohort);
      const search = params.size ? `?${params}` : "";
      return api(
        `${courseUrl(id)}/students${search}`,
        courseStudentsSchema,
        signal,
      );
    },
  });

/** The completion funnel and revenue on the Analytics tab (part B2). */
export const courseFunnelOptions = (id: string, query: CourseFunnelQuery) =>
  queryOptions({
    queryKey: ["admin", "courses", id, "funnel", query.days ?? "all"],
    queryFn: ({ signal }) =>
      api(
        `${courseUrl(id)}/funnel${query.days ? `?days=${query.days}` : ""}`,
        courseFunnelSchema,
        signal,
      ),
  });

// --- Translations and import (part C2) -----------------------------------

const translationUrl = (id: string, language: string) =>
  `${courseUrl(id)}/translations/${encodeURIComponent(language)}`;

/** A course's translations, with the site's languages. */
export const courseTranslationsOptions = (id: string) =>
  queryOptions({
    queryKey: ["admin", "courses", id, "translations"],
    queryFn: ({ signal }) =>
      api(`${courseUrl(id)}/translations`, courseTranslationListSchema, signal),
  });

/** One language's fields beside the course's own words. */
export const courseTranslationOptions = (id: string, language: string) =>
  queryOptions({
    queryKey: ["admin", "courses", id, "translations", language],
    queryFn: ({ signal }) =>
      api(translationUrl(id, language), courseTranslationSchema, signal),
  });

/** The player's and course pages' fixed words in a language. */
export const courseWordsOptions = (language: string) =>
  queryOptions({
    queryKey: ["admin", "course-words", language],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/course-words/${encodeURIComponent(language)}`,
        courseWordsSchema,
        signal,
      ),
  });

export const courseTranslations = {
  save: (id: string, language: string, input: CourseTranslationSave) =>
    post(translationUrl(id, language), courseTranslationSchema, input, "PUT"),
  publish: (id: string, language: string, baseUpdatedAt?: string) =>
    post(`${translationUrl(id, language)}/publish`, courseTranslationSchema, {
      baseUpdatedAt,
    }),
  unpublish: (id: string, language: string) =>
    post(
      `${translationUrl(id, language)}/unpublish`,
      courseTranslationSchema,
      undefined,
    ),
  remove: (id: string, language: string) =>
    remove(
      translationUrl(id, language),
      z.object({ courseId: z.string(), language: z.string() }),
    ),
  saveWords: (language: string, words: Record<string, string>) =>
    post(
      `/api/admin/course-words/${encodeURIComponent(language)}`,
      courseWordsSchema,
      { words },
      "PUT",
    ),
};

export const courseImportsOptions = queryOptions({
  queryKey: ["admin", "course-imports"],
  queryFn: ({ signal }) =>
    api("/api/admin/course-imports", courseImportListSchema, signal),
});

/** An import's progress and report, read again every two seconds until it's done. */
export const courseImportOptions = (id: string) =>
  queryOptions({
    queryKey: ["admin", "course-imports", id],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/course-imports/${encodeURIComponent(id)}`,
        courseImportSchema,
        signal,
      ),
    refetchInterval: (query) =>
      query.state.data &&
      (query.state.data.status === "queued" ||
        query.state.data.status === "running")
        ? 2_000
        : false,
  });

export const courseImports = {
  check: (input: CourseImportInput) =>
    post("/api/admin/course-imports/check", courseImportCheckSchema, input),
  apply: (input: CourseImportInput) =>
    post("/api/admin/course-imports", courseImportSchema, input),
};
