import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  addedLessonSchema,
  adminCourseListSchema,
  adminCourseSchema,
  certificateIdSchema,
  certificateIssueInputSchema,
  cohortInputSchema,
  cohortlessMovedSchema,
  cohortSchema,
  cohortUpdateSchema,
  courseAddress,
  courseCatalogueSchema,
  courseCreateSchema,
  courseDesignDeletedSchema,
  courseDesignListSchema,
  courseFunnelQuerySchema,
  courseFunnelSchema,
  courseInputSchema,
  courseJoinInputSchema,
  courseJoinSchema,
  courseOutlineSchema,
  coursePagePreviewSchema,
  coursePageSlugs,
  coursePath,
  courseProgressSchema,
  courseRemindersInputSchema,
  courseRemindersSchema,
  courseRemovedSchema,
  courseStudentsQuerySchema,
  courseStudentsSchema,
  coursesPath,
  inLanguage,
  isReadOnly,
  type Learner,
  lessonAddress,
  lessonCreateSchema,
  lessonProgressInputSchema,
  lessonUpdateSchema,
  offlinePlanQuerySchema,
  offlinePlanSchema,
  ownCertificateSchema,
  type PageAlternate,
  type PublicCourseSale,
  pageLessonSchema,
  publicCertificateSchema,
  type SiteCourse,
  splitLanguage,
  studentEnrolInputSchema,
  studentUpdateInputSchema,
} from "@repo/contracts";
import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { CLIENT_IP_HEADER } from "../../lib/client-ip.js";
import type { AppEnv } from "../../lib/context.js";
import { privacyOf } from "../../lib/demo-privacy.js";
import {
  errorResponse,
  invalidRequest,
  json,
  signedIn,
} from "../../lib/openapi.js";
import { requestSession } from "../../lib/request-session.js";
import { requireAdmin } from "../../middleware/admin.js";
import { fixedWindow, rateLimit } from "../../middleware/rate-limit.js";
import type { Auth } from "../auth/auth.js";
import { designRoutes, maskedTitles } from "../pages/design-routes.js";
import type { DesignPages } from "../pages/designs.js";
import type { Pages } from "../pages/service.js";
import type { Viewers } from "../paywalls/access.js";
import { createCertificateFiles } from "./certificates.js";
import { readReminderToken } from "./mail.js";
import type { Courses } from "./service.js";
import type { CourseTranslations } from "./translations.js";

const tags = ["Courses"];
/** The session's user as a learner: whether their address is verified too. */
const learnerOf = (user: {
  id: string;
  email: string;
  emailVerified: boolean;
}): Learner => ({
  id: user.id,
  email: user.email,
  emailVerified: user.emailVerified,
});
const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};
const courseParams = z.object({ courseId: z.string().min(1).max(200) });
const lessonParams = courseParams.extend({
  lessonId: z.string().min(1).max(200),
});
const cohortParams = courseParams.extend({
  cohortId: z.string().min(1).max(200),
});
const studentParams = courseParams.extend({
  enrolmentId: z.string().min(1).max(200),
});
const enrolmentSchema = z.object({ enrolmentId: z.string() });
const slugParams = z.object({ slug: z.string().min(1).max(80) });
// Any other shape is answered like an unknown certificate (404), so the
// route says nothing about what a link looks like.
const certificateParams = z.object({
  certificateId: z.string().min(1).max(100),
});
const binary = (type: string) => ({
  [type]: { schema: z.string().openapi({ format: "binary" }) },
});
// The funnel's window as the API reference can describe it; read with
// courseFunnelQuerySchema, which takes 7, 30 or 90 and reads others as 30,
// as Admin → Analytics' routes do.
const funnelQuery = z.object({
  days: z.string().optional().openapi({ example: "30" }),
});
const learnerParams = z.object({ lessonId: z.string().min(1).max(200) });

/**
 * Whether the request may see a draft course, its page (fields filled in)
 * and its lessons' pages: an admin (PRD 156, part C1). The demo viewer and
 * content editors get the visitors' 404, as for a draft product's page, so
 * no draft's words reach a shared account.
 */
async function seesDrafts(c: Context<AppEnv>, auth: Auth) {
  if (!c.req.header("cookie")) return false;
  const session = await requestSession(c, auth);
  return session?.user.role === "admin";
}

/** How the store sells a course alone (PRD 99, part C1), or null. */
export type CourseSaleOf = (
  courseId: string,
) => Promise<PublicCourseSale | null>;

/**
 * The pages API's hook (PRD 99): what a course address shows (the list at
 * /courses, or a course), or the course a lesson page is in. Null for any
 * other address. A draft course is a preview for an admin only, kept by
 * no one; anyone else gets a 404.
 */
export function coursePages(
  courses: Pick<Courses, "site" | "lessonContext" | "designs">,
  auth: Auth,
  // The site's other languages (part C2): a course's address under one
  // shows its published translation, a lesson's course its words in it.
  localised?: {
    translations: Pick<CourseTranslations, "localise" | "publishedLanguages">;
    languages: () => Promise<{
      defaultLanguage: string;
      languages: readonly string[];
    }>;
  },
  // A course's page carries its sale (PRD 156, part C1), for the price
  // fields the server fills in.
  saleOf?: CourseSaleOf,
) {
  return async (
    path: string,
    c: Context<AppEnv>,
    pageSlug: string | null,
    pageLanguage: string | null = null,
  ): Promise<{
    slug: string;
    course: SiteCourse;
    path: string;
    private: boolean;
    language?: string | null;
    alternates?: PageAlternate[];
  } | null> => {
    if (pageSlug) {
      if (!lessonAddress(pageSlug)) return null;
      const found = await courses.lessonContext(pageSlug, {
        staff: await seesDrafts(c, auth),
      });
      if (!found) return null;
      const course =
        pageLanguage && localised
          ? await localised.translations.localise(found.course, pageLanguage)
          : null;
      return {
        slug: pageSlug,
        path: `/${pageSlug}`,
        ...found,
        ...(course ? { course } : {}),
      };
    }
    const site = localised ? await localised.languages() : null;
    const split = site
      ? splitLanguage(path, site.languages)
      : { language: null, path };
    const at = courseAddress(split.path);
    if (!at) return null;
    const found = await courses.site(at, {
      staff: at.kind === "course" && (await seesDrafts(c, auth)),
    });
    const sold = found.course.course;
    // The course's sale (none for a free course, which nobody buys), its
    // languages for hreflang and the switcher, and the design it's drawn
    // with (PRD 156, part C2): its own, the default, or the Course page.
    const [sale, others, design] = await Promise.all([
      sold && saleOf ? (sold.access.free ? null : saleOf(sold.id)) : undefined,
      localised && site && sold
        ? localised.translations.publishedLanguages(sold.id)
        : ([] as string[]),
      at.kind === "course" ? courses.designs.pageFor(at.slug) : found.slug,
    ]);
    const shown = {
      ...found,
      slug: design,
      ...(sale === undefined ? {} : { course: { ...found.course, sale } }),
    };
    const own = at.kind === "list" ? coursesPath : coursePath(at.slug);
    const alternates: PageAlternate[] | undefined =
      site && others.length
        ? [
            { language: site.defaultLanguage, path: own, isDefault: true },
            ...others.map((language) => ({
              language,
              path: inLanguage(language, own),
              isDefault: false,
            })),
          ]
        : undefined;
    if (!split.language || !localised)
      return { ...shown, path: own, ...(alternates ? { alternates } : {}) };
    // Not published in it: the address 404s.
    if (at.kind === "course" && !others.includes(split.language)) return null;
    const course = await localised.translations.localise(
      shown.course,
      split.language,
    );
    if (!course) return null;
    return {
      ...shown,
      course,
      path: inLanguage(split.language, own),
      language: split.language,
      ...(alternates ? { alternates } : {}),
    };
  };
}

/**
 * The server renderer's hook: an admin opening a draft course, or a lesson
 * of one, gets the shell, which loads it with their cookies.
 */
export function courseOpens(courses: Pick<Courses, "hidden">, auth: Auth) {
  return async (path: string, c: Context<AppEnv>) => {
    const at = courseAddress(path);
    const slug =
      at?.kind === "course"
        ? at.slug
        : lessonAddress(path.replace(/^\/+|\/+$/g, ""))?.course;
    if (!slug || !c.req.header("cookie")) return false;
    if (!(await courses.hidden(slug))) return false;
    return seesDrafts(c, auth);
  };
}

/** Admin → Courses, the published list, and a learner's own progress. */
export function courseRoutes(
  auth: Auth,
  courses: Courses,
  pages: Pick<Pages, "installTemplate"> & DesignPages,
  viewers: Viewers,
  /** Checks the reminders' one-click links (BETTER_AUTH_SECRET). */
  secret: string,
  /**
   * The site certificates name as their issuer (part B2): its address
   * (APP_ORIGIN) and its name, the saved one when `name` isn't given.
   */
  site: { origin: string; name?: () => Promise<string> },
  /** A previewed course's sale (PRD 156, part C1), for its price fields. */
  saleOf: CourseSaleOf,
) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/courses", requireAdmin(auth));
  app.use("/admin/courses/*", requireAdmin(auth));
  app.use("/admin/course-pages", requireAdmin(auth));
  app.use("/admin/course-designs", requireAdmin(auth));
  app.use("/admin/course-designs/*", requireAdmin(auth));
  app.use("/admin/course-pages/*", requireAdmin(auth));
  app.use("/admin/lesson-pages/*", requireAdmin(auth));
  // Each one may send a confirmation email.
  app.use(
    "/courses/:slug/join",
    rateLimit({ limit: 10, windowMs: 10 * 60 * 1000 }),
  );
  // Drawing a certificate's PDF or image takes a moment of the server's
  // time, so each address may have 30 drawn a minute. A file drawn already
  // is answered from memory, and one the browser holds with a 304, neither
  // counting: a link shared widely keeps answering link previews.
  const drawing = fixedWindow({ limit: 30, windowMs: 60 * 1000 });
  const files = createCertificateFiles();
  /** The certificate a public link names, or 404 for any other. */
  const certificateFor = async (id: string) => {
    const found = certificateIdSchema.safeParse(id).success
      ? await courses.publicCertificate(id, site)
      : null;
    if (!found)
      throw new HTTPException(404, {
        message: "There's no certificate at this link",
      });
    return found;
  };
  /** A certificate's PDF or image, with its ETag. */
  const certificateFile = async (c: Context<AppEnv>, kind: "pdf" | "png") => {
    const certificate = await certificateFor(
      c.req.param("certificateId") ?? "",
    );
    const { file, etag, cached } = files[kind](certificate);
    const headers: Record<string, string> = {
      "Content-Type": kind === "pdf" ? "application/pdf" : "image/png",
      ETag: etag,
      // A removed student's certificate stops answering within minutes.
      "Cache-Control": "public, max-age=300",
      "X-Robots-Tag": "noindex",
      ...(kind === "pdf"
        ? {
            "Content-Disposition": `inline; filename="certificate-${certificate.id}.pdf"`,
          }
        : {}),
    };
    // The ETag is known before drawing, so this draws nothing.
    if (c.req.header("If-None-Match") === etag)
      return c.body(null, 304, headers);
    if (!cached) {
      const taken = drawing.take(c.req.header(CLIENT_IP_HEADER) ?? "unknown");
      if (!taken.ok) {
        c.header("Retry-After", String(taken.retryAfter));
        throw new HTTPException(429, {
          message: "Too many requests; try again shortly",
        });
      }
    }
    return c.body(new Uint8Array(await file()), 200, headers);
  };
  const actor = (c: { get(key: "session"): AppEnv["Variables"]["session"] }) =>
    c.get("session").user.id;
  /** The signed-in learner, or 401. */
  const learner = async (c: Context<AppEnv>) => {
    const session = await requestSession(c, auth);
    if (!session)
      throw new HTTPException(401, { message: "Sign in to continue" });
    return learnerOf(session.user);
  };
  const learnerErrors = {
    401: errorResponse("Sign in to continue"),
    403: errorResponse("The course isn't open to this account"),
    404: errorResponse("No lesson has that id"),
  };
  return (
    app
      // --- Public ------------------------------------------------------
      .openapi(
        createRoute({
          method: "get",
          path: "/courses",
          tags,
          responses: {
            200: {
              description:
                "The published courses, by title, with their counts of published lessons. Public.",
              content: json(courseCatalogueSchema),
            },
          },
        }),
        async (c) => {
          c.header("Cache-Control", "public, max-age=60");
          const shown = await courses.site({ kind: "list" });
          return c.json({ courses: shown.course.courses ?? [] }, 200);
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/courses/{slug}/progress",
          tags,
          request: { params: slugParams },
          responses: {
            200: {
              description:
                "The signed-in learner's place in a course: whether it's open to them (or what opens it), the lessons they've finished, where each video was left and the lesson to continue with. Signed out, only what opens it. Never cached.",
              content: json(courseProgressSchema),
            },
            404: errorResponse("No published course has that address"),
          },
        }),
        async (c) => {
          c.header("Cache-Control", "private, no-store");
          const session = await requestSession(c, auth);
          const viewer = await viewers.of(c);
          // A read-only account (the shared demo, PRD 106) can't keep
          // progress, so it learns as a signed-out visitor: the player
          // plays the lessons open to it and saves nothing.
          const learning =
            session && !isReadOnly(session.user.role) ? session.user : null;
          return c.json(
            await courses.progress(
              c.req.valid("param").slug,
              viewer,
              learning ? learnerOf(learning) : null,
            ),
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/courses/{slug}/offline",
          tags,
          security: signedIn,
          request: { params: slugParams, query: offlinePlanQuerySchema },
          responses: {
            200: {
              description:
                "What the signed-in member may save of the course, or of one module with `module`, for offline (PRD 137): the published lessons whose timer has opened for them, each with when its page was last published and its quiz's form; lessons still timed are listed apart with when they open. Only to someone the course is open to. Never cached.",
              content: json(offlinePlanSchema),
            },
            401: errorResponse("Sign in to continue"),
            403: errorResponse("The course isn't open to this account"),
            404: errorResponse(
              "No published course has that address, or it has no such module",
            ),
          },
        }),
        async (c) => {
          c.header("Cache-Control", "private, no-store");
          const session = await requestSession(c, auth);
          if (!session)
            throw new HTTPException(401, { message: "Sign in to continue" });
          // The shared demo (PRD 106) keeps nothing, offline included.
          if (isReadOnly(session.user.role))
            throw new HTTPException(403, {
              message: "The course isn't open to this account",
            });
          return c.json(
            await courses.offlinePlan(
              c.req.valid("param").slug,
              await viewers.of(c),
              learnerOf(session.user),
              c.req.valid("query").module,
            ),
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/courses/lessons/{lessonId}/open",
          tags,
          security: signedIn,
          request: { params: learnerParams },
          responses: {
            200: {
              description:
                "A lesson opened in the player. Enrols the learner the first time they open a course that's open to them, and keeps the lesson as where they are. Returns their progress.",
              content: json(courseProgressSchema),
            },
            ...learnerErrors,
          },
        }),
        async (c) => {
          c.header("Cache-Control", "private, no-store");
          const user = await learner(c);
          return c.json(
            await courses.open(
              c.req.valid("param").lessonId,
              await viewers.of(c),
              user,
            ),
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "put",
          path: "/courses/lessons/{lessonId}/progress",
          tags,
          security: signedIn,
          request: {
            params: learnerParams,
            body: { required: true, content: json(lessonProgressInputSchema) },
          },
          responses: {
            200: {
              description:
                "Where the lesson's video is (whole seconds), or whether it's done. Finishing the last lesson finishes the course, once. A lesson not open to them yet (timed release) answers 403 with the date it opens; a lesson completed by its quiz answers 409 to `complete`. Returns their progress.",
              content: json(courseProgressSchema),
            },
            ...learnerErrors,
            409: errorResponse("This lesson completes when its quiz is passed"),
          },
        }),
        async (c) => {
          c.header("Cache-Control", "private, no-store");
          const user = await learner(c);
          return c.json(
            await courses.saveProgress(
              c.req.valid("param").lessonId,
              await viewers.of(c),
              user,
              c.req.valid("json"),
            ),
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/courses/{slug}/join",
          tags,
          security: signedIn,
          request: {
            params: slugParams,
            body: { required: true, content: json(courseJoinInputSchema) },
          },
          responses: {
            200: {
              description:
                "Free with email: signs the account's address up to the newsletter with double opt-in. `verify` while the account's own address isn't verified (nothing is sent); `email-sent` until they confirm; `open` once confirmed (enrolled) or when the course is already open to them.",
              content: json(courseJoinSchema),
            },
            400: errorResponse("The course doesn't open with an email"),
            401: errorResponse("Sign in to continue"),
            404: errorResponse("No published course has that address"),
            429: errorResponse("Too many tries; wait a few minutes"),
          },
        }),
        async (c) => {
          c.header("Cache-Control", "private, no-store");
          const user = await learner(c);
          return c.json(
            await courses.join(
              c.req.valid("param").slug,
              await viewers.of(c),
              user,
              c.req.valid("json"),
            ),
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/courses/reminders",
          tags,
          request: {
            body: { required: true, content: json(courseRemindersInputSchema) },
          },
          responses: {
            200: {
              description:
                "Turns a course's reminders (the nudge after a quiet week and the lesson-opening emails) off for the enrolment the link was emailed to, or back on with `on: true`, without signing in. The welcome and completion emails aren't reminders. Idempotent. Public.",
              content: json(courseRemindersSchema),
            },
            400: errorResponse("The request is not valid"),
            404: errorResponse(
              "The link isn't valid. It may have been mistyped.",
            ),
          },
        }),
        async (c) => {
          c.header("Cache-Control", "private, no-store");
          const { token, on } = c.req.valid("json");
          const enrolmentId = readReminderToken(secret, token);
          const saved = enrolmentId
            ? await courses.setReminders(enrolmentId, on)
            : null;
          if (!saved)
            throw new HTTPException(404, {
              message: "The link isn't valid. It may have been mistyped.",
            });
          return c.json(saved, 200);
        },
      )
      // --- Certificates (part B2) --------------------------------------
      .openapi(
        createRoute({
          method: "post",
          path: "/courses/{slug}/certificate",
          tags,
          security: signedIn,
          request: {
            params: slugParams,
            body: {
              required: false,
              content: json(certificateIssueInputSchema),
            },
          },
          responses: {
            200: {
              description:
                "The signed-in learner's certificate of a course they've finished: issued the first time (once per enrolment), with the name on their account or the `name` given. Asking again with another name changes it on the same certificate and link.",
              content: json(ownCertificateSchema),
            },
            400: errorResponse("Enter the name to put on it"),
            401: errorResponse("Sign in to continue"),
            403: errorResponse("This course doesn't give certificates"),
            404: errorResponse("No published course has that address"),
            409: errorResponse("Finish every lesson to get the certificate"),
          },
        }),
        async (c) => {
          c.header("Cache-Control", "private, no-store");
          const user = await learner(c);
          return c.json(
            await courses.certificate(
              c.req.valid("param").slug,
              await viewers.of(c),
              user,
              c.req.valid("json") ?? {},
            ),
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/certificates/{certificateId}",
          tags,
          request: { params: certificateParams },
          responses: {
            200: {
              description:
                "A certificate of completion, for anyone with its link: the name on it, the course, its teachers and length, when it was finished and issued, and the site that issued it. Nothing else about the student. Public; not indexed.",
              content: json(publicCertificateSchema),
            },
            404: errorResponse("There's no certificate at this link"),
          },
        }),
        async (c) => {
          const certificate = await certificateFor(
            c.req.valid("param").certificateId,
          );
          c.header("Cache-Control", "public, max-age=60");
          c.header("X-Robots-Tag", "noindex");
          return c.json(certificate, 200);
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/certificates/{certificateId}/pdf",
          tags,
          request: { params: certificateParams },
          responses: {
            200: {
              description:
                "The certificate as a one-page A4 PDF, linking to its page. Public; not indexed.",
              content: binary("application/pdf"),
            },
            304: { description: "Unchanged since the ETag sent" },
            404: errorResponse("There's no certificate at this link"),
            429: errorResponse("Too many requests; try again shortly"),
          },
        }),
        (c) => certificateFile(c, "pdf") as never,
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/certificates/{certificateId}/image",
          tags,
          request: { params: certificateParams },
          responses: {
            200: {
              description:
                "The certificate as a 1200-pixel-wide PNG, for share cards. Public; not indexed.",
              content: binary("image/png"),
            },
            304: { description: "Unchanged since the ETag sent" },
            404: errorResponse("There's no certificate at this link"),
            429: errorResponse("Too many requests; try again shortly"),
          },
        }),
        (c) => certificateFile(c, "png") as never,
      )
      // --- Admin -------------------------------------------------------
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/courses",
          tags,
          security: signedIn,
          responses: {
            200: {
              description:
                "Every course, by title, with its counts, enrolments and completion; whether the site has the Course and Course list pages; and the authors a course can name as teacher.",
              content: json(adminCourseListSchema),
            },
            ...adminErrors,
          },
        }),
        async (c) => c.json(await courses.list(), 200),
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/courses",
          tags,
          security: signedIn,
          request: {
            body: { required: true, content: json(courseCreateSchema) },
          },
          responses: {
            201: {
              description:
                "A new draft course with one empty module, closed until its access is set.",
              content: json(adminCourseSchema),
            },
            409: errorResponse("Another course has that address"),
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(await courses.create(actor(c), c.req.valid("json")), 201),
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/courses/{courseId}",
          tags,
          security: signedIn,
          request: { params: courseParams },
          responses: {
            200: {
              description:
                "A course with its outline: every module and lesson, drafts too, by their draft titles.",
              content: json(adminCourseSchema),
            },
            404: errorResponse("No course has that id"),
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(await courses.get(c.req.valid("param").courseId), 200),
      )
      .openapi(
        createRoute({
          method: "put",
          path: "/admin/courses/{courseId}",
          tags,
          security: signedIn,
          request: {
            params: courseParams,
            body: { required: true, content: json(courseInputSchema) },
          },
          responses: {
            200: {
              description:
                "Saves the course's details, access or status. A new address moves its lessons, and their old addresses redirect. With `baseUpdatedAt`, refuses a change made since.",
              content: json(adminCourseSchema),
            },
            400: errorResponse("A teacher isn't an author"),
            404: errorResponse("No course has that id"),
            409: errorResponse(
              "Another course has that address, or it changed elsewhere",
            ),
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(
            await courses.update(
              actor(c),
              c.req.valid("param").courseId,
              c.req.valid("json"),
            ),
            200,
          ),
      )
      .openapi(
        createRoute({
          method: "delete",
          path: "/admin/courses/{courseId}",
          tags,
          security: signedIn,
          request: { params: courseParams },
          responses: {
            200: {
              description:
                "Deletes the course, its lesson pages, and its learners' enrolments and progress.",
              content: json(courseRemovedSchema),
            },
            404: errorResponse("No course has that id"),
            409: errorResponse("A store bundle includes the course"),
            ...adminErrors,
          },
        }),
        async (c) => {
          const removed = await courses.remove(c.req.valid("param").courseId);
          c.set("auditDetails", removed);
          return c.json(removed, 200);
        },
      )
      .openapi(
        createRoute({
          method: "put",
          path: "/admin/courses/{courseId}/outline",
          tags,
          security: signedIn,
          request: {
            params: courseParams,
            body: { required: true, content: json(courseOutlineSchema) },
          },
          responses: {
            200: {
              description:
                "Saves the outline's order: the modules (new ones without an id; ones left out are deleted) and every lesson exactly once.",
              content: json(adminCourseSchema),
            },
            404: errorResponse("No course has that id"),
            409: errorResponse("The outline changed elsewhere"),
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(
            await courses.setOutline(
              actor(c),
              c.req.valid("param").courseId,
              c.req.valid("json"),
            ),
            200,
          ),
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/courses/{courseId}/lessons",
          tags,
          security: signedIn,
          request: {
            params: courseParams,
            body: { required: true, content: json(lessonCreateSchema) },
          },
          responses: {
            201: {
              description:
                "Adds a lesson at the end of a module: a new draft page at `/courses/<course>/<lesson>`, to write in the page editor.",
              content: json(addedLessonSchema),
            },
            404: errorResponse("No course or module has that id"),
            409: errorResponse("Another lesson has that address"),
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(
            await courses.addLesson(
              actor(c),
              c.req.valid("param").courseId,
              c.req.valid("json"),
            ),
            201,
          ),
      )
      .openapi(
        createRoute({
          method: "put",
          path: "/admin/courses/{courseId}/lessons/{lessonId}",
          tags,
          security: signedIn,
          request: {
            params: lessonParams,
            body: { required: true, content: json(lessonUpdateSchema) },
          },
          responses: {
            200: {
              description:
                "Renames a lesson (its page's draft title), sets it as a free preview, sets its length, or sets its video's chapters (PRD 128).",
              content: json(adminCourseSchema),
            },
            404: errorResponse("No lesson has that id"),
            ...adminErrors,
          },
        }),
        async (c) => {
          const { courseId, lessonId } = c.req.valid("param");
          return c.json(
            await courses.updateLesson(
              actor(c),
              courseId,
              lessonId,
              c.req.valid("json"),
            ),
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "delete",
          path: "/admin/courses/{courseId}/lessons/{lessonId}",
          tags,
          security: signedIn,
          request: { params: lessonParams },
          responses: {
            200: {
              description:
                "Deletes a lesson and its page; its old address no longer opens.",
              content: json(adminCourseSchema),
            },
            404: errorResponse("No lesson has that id"),
            ...adminErrors,
          },
        }),
        async (c) => {
          const { courseId, lessonId } = c.req.valid("param");
          return c.json(await courses.removeLesson(courseId, lessonId), 200);
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/lesson-pages/{pageId}",
          tags,
          security: signedIn,
          request: { params: z.object({ pageId: z.string().min(1).max(200) }) },
          responses: {
            200: {
              description:
                "The lesson a page is, with its course and module, for the page editor; null for a page that isn't a lesson.",
              content: json(pageLessonSchema.nullable()),
            },
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(await courses.pageLesson(c.req.valid("param").pageId), 200),
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/course-pages/preview",
          tags,
          security: signedIn,
          request: {
            query: z.object({
              course: z.string().max(200).optional().openapi({
                description:
                  "The course's address (its slug); left out, the newest published course.",
              }),
            }),
          },
          responses: {
            200: {
              description:
                "What the page editor previews the Course page with (PRD 156, part C1): the courses (drafts too for an admin; published ones for a content editor and the demo viewer, whose names are masked) and the one shown as its page shows it, with its sale. Only the published outline: no lesson's content.",
              content: json(coursePagePreviewSchema),
            },
            ...adminErrors,
          },
        }),
        async (c) => {
          const asked = c.req.valid("query").course;
          // Drafts only for an admin: a content editor designs with the
          // published courses, as with posts (PRD 156, part B).
          const drafts = c.get("session").user.role === "admin";
          const privacy = privacyOf(c);
          const items = (await courses.pageItems()).filter(
            (item) => drafts || item.status === "published",
          );
          const slug =
            asked ??
            items.find(
              (item) =>
                item.status === "published" &&
                (!privacy.masks || privacy.shows(item.id)),
            )?.slug ??
            items[0]?.slug;
          // A course that's gone, or a draft for anyone but an admin: the
          // sample, rather than an error.
          const page = slug
            ? await courses
                .site({ kind: "course", slug }, { staff: drafts })
                .catch((error) => {
                  if (error instanceof HTTPException && error.status === 404)
                    return null;
                  throw error;
                })
            : null;
          const course = page?.course.course;
          const shown =
            page && course
              ? {
                  ...page.course,
                  // Nobody buys a free course.
                  sale: course.access.free ? null : await saleOf(course.id),
                }
              : null;
          if (!privacy.masks) return c.json({ items, shown }, 200);
          // A read-only account designs with the sample course: a real
          // one's words, address and cover stay hidden, as Admin → Courses
          // hides them.
          return c.json(
            {
              items: items.map((item) =>
                privacy.shows(item.id)
                  ? item
                  : {
                      ...item,
                      slug: item.id,
                      title: privacy.text(item.title, item.id),
                      cover: null,
                    },
              ),
              shown: course && privacy.shows(course.id) ? shown : null,
            },
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/course-pages",
          tags,
          security: signedIn,
          responses: {
            200: {
              description:
                "Adds the Course and Course list pages the site doesn't have, published, from the site template. Ones already there are left alone.",
              content: json(adminCourseListSchema),
            },
            ...adminErrors,
          },
        }),
        async (c) => {
          const { created: added } = await pages.installTemplate(actor(c), {
            only: Object.values(coursePageSlugs),
          });
          c.set("auditDetails", { added });
          return c.json(await courses.list(), 200);
        },
      )
      // --- Cohorts and students (part B1) -------------------------------
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/courses/{courseId}/students",
          tags,
          security: signedIn,
          request: { params: courseParams, query: courseStudentsQuerySchema },
          responses: {
            200: {
              description:
                "Who's enrolled, newest first (the first 200 that match `q`, a name or email, and `cohort`, a cohort's id or `none`): each one's cohort, enrolled date, lessons done, last active time and quiz results, with the course's cohorts and quiz lessons.",
              content: json(courseStudentsSchema),
            },
            404: errorResponse("No course has that id"),
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(
            await courses.students(
              c.req.valid("param").courseId,
              c.req.valid("query"),
              privacyOf(c),
            ),
            200,
          ),
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/courses/{courseId}/funnel",
          tags,
          security: signedIn,
          request: { params: courseParams, query: funnelQuery },
          responses: {
            200: {
              description:
                "The course's completion funnel for the people who enrolled in the last `days` (7, 30 or 90; all time when left out), the team (admins and viewers) left out: enrolled, started, each published lesson completed and finished, with the lesson most people stop at, and for each step how many stopped there and how many of those left (cancelled a subscription the course started, or had a course order refunded). And what it brought in, the team's own left out: the subscriptions its offer started (matched by the course's id, or for older ones by its address in any language, current or former) with their new monthly revenue, how many were cancelled and how many renewed; the course's store sales (its share of each paid order, less refunds, by currency); and how the people enrolled got in.",
              content: json(courseFunnelSchema),
            },
            404: errorResponse("No course has that id"),
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(
            await courses.funnel(
              c.req.valid("param").courseId,
              courseFunnelQuerySchema.parse(c.req.valid("query")),
            ),
            200,
          ),
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/courses/{courseId}/funnel/export",
          tags,
          security: signedIn,
          request: { params: courseParams, query: funnelQuery },
          responses: {
            200: {
              description:
                "The course's revenue in the last `days` (7, 30 or 90; all time when left out) as CSV, oldest first: a row for each subscription its offer started, each store sale of the course, and their cancellations and refunds, the team's left out. Columns: date (UTC), kind (subscription, trial, cancellation, sale or refund), plan_or_product, amount (in the currency's units, never negative: a subscription's and a cancellation's is its monthly revenue, a sale's the course's share of the order, a refund's what of it came back), currency, and lesson_reached (how far the buyer got in the course). No names or email addresses, so the read-only viewer can download it too.",
              content: { "text/csv": { schema: z.string() } },
            },
            404: errorResponse("No course has that id"),
            ...adminErrors,
          },
        }),
        async (c) => {
          const { filename, csv } = await courses.revenueCsv(
            c.req.valid("param").courseId,
            courseFunnelQuerySchema.parse(c.req.valid("query")),
          );
          c.header("content-type", "text/csv; charset=utf-8");
          c.header("content-disposition", `attachment; filename="${filename}"`);
          c.header("cache-control", "no-store");
          return c.body(csv, 200);
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/courses/{courseId}/students",
          tags,
          security: signedIn,
          request: {
            params: courseParams,
            body: { required: true, content: json(studentEnrolInputSchema) },
          },
          responses: {
            200: {
              description:
                "Enrols someone by their account's email, which opens the course for them whatever its rules say, in a cohort (or the enrolling one when `cohortId` is left out). Someone already enrolled keeps their progress.",
              content: json(enrolmentSchema),
            },
            404: errorResponse("No account uses that email, or no such cohort"),
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(
            await courses.enrolStudent(
              c.req.valid("param").courseId,
              c.req.valid("json"),
            ),
            200,
          ),
      )
      .openapi(
        createRoute({
          method: "put",
          path: "/admin/courses/{courseId}/students/{enrolmentId}",
          tags,
          security: signedIn,
          request: {
            params: studentParams,
            body: { required: true, content: json(studentUpdateInputSchema) },
          },
          responses: {
            200: {
              description:
                "Moves someone to one of the course's cohorts (`null` for none). Lessons timed to the cohort follow its start date.",
              content: json(enrolmentSchema),
            },
            404: errorResponse("They aren't enrolled, or no such cohort"),
            ...adminErrors,
          },
        }),
        async (c) => {
          const { courseId, enrolmentId } = c.req.valid("param");
          return c.json(
            await courses.updateStudent(
              courseId,
              enrolmentId,
              c.req.valid("json"),
            ),
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "delete",
          path: "/admin/courses/{courseId}/students/{enrolmentId}",
          tags,
          security: signedIn,
          request: { params: studentParams },
          responses: {
            200: {
              description:
                "Takes someone off the course: their enrolment (and an admin's grant) goes, their lesson progress stays.",
              content: json(enrolmentSchema),
            },
            404: errorResponse("They aren't enrolled"),
            ...adminErrors,
          },
        }),
        async (c) => {
          const { courseId, enrolmentId } = c.req.valid("param");
          return c.json(
            await courses.removeStudent(courseId, enrolmentId),
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/courses/{courseId}/cohorts",
          tags,
          security: signedIn,
          request: {
            params: courseParams,
            body: { required: true, content: json(cohortInputSchema) },
          },
          responses: {
            200: {
              description:
                "Adds a cohort with its own start date. `enrolling` makes it the one new enrolments join (one per course).",
              content: json(cohortSchema),
            },
            404: errorResponse("No course has that id"),
            409: errorResponse("Another cohort just became the enrolling one"),
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(
            await courses.createCohort(
              c.req.valid("param").courseId,
              c.req.valid("json"),
            ),
            200,
          ),
      )
      .openapi(
        createRoute({
          method: "put",
          path: "/admin/courses/{courseId}/cohorts/{cohortId}",
          tags,
          security: signedIn,
          request: {
            params: cohortParams,
            body: { required: true, content: json(cohortUpdateSchema) },
          },
          responses: {
            200: {
              description:
                "Renames a cohort, moves its start date (its timed lessons move with it) or makes it the enrolling one.",
              content: json(cohortSchema),
            },
            404: errorResponse("No cohort has that id"),
            409: errorResponse("Another cohort just became the enrolling one"),
            ...adminErrors,
          },
        }),
        async (c) => {
          const { courseId, cohortId } = c.req.valid("param");
          return c.json(
            await courses.updateCohort(courseId, cohortId, c.req.valid("json")),
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "delete",
          path: "/admin/courses/{courseId}/cohorts/{cohortId}",
          tags,
          security: signedIn,
          request: { params: cohortParams },
          responses: {
            200: {
              description:
                "Deletes a cohort. Its students stay enrolled, in no cohort, so lessons timed to a cohort count from when each of them enrolled.",
              content: json(z.object({ cohorts: z.array(cohortSchema) })),
            },
            404: errorResponse("No cohort has that id"),
            ...adminErrors,
          },
        }),
        async (c) => {
          const { courseId, cohortId } = c.req.valid("param");
          return c.json(await courses.removeCohort(courseId, cohortId), 200);
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/courses/{courseId}/cohorts/{cohortId}/cohortless",
          tags,
          security: signedIn,
          request: { params: cohortParams },
          responses: {
            200: {
              description:
                "Moves every student in no cohort into this one, so lessons timed to a cohort count from its start for them too. Returns how many moved and the cohorts. Audited.",
              content: json(cohortlessMovedSchema),
            },
            404: errorResponse("No cohort has that id"),
            ...adminErrors,
          },
        }),
        async (c) => {
          const { courseId, cohortId } = c.req.valid("param");
          const moved = await courses.moveCohortless(courseId, cohortId);
          c.set("auditDetails", { moved: moved.moved });
          return c.json(moved, 200);
        },
      )
      // Course designs (PRD 156, part C2): Admin → Courses → Designs, and
      // each course's. The demo viewer reads them, with real titles
      // hidden; only an admin changes them.
      .route(
        "/",
        designRoutes({
          source: "course",
          path: "/admin/course-designs",
          tags,
          designs: courses.designs,
          pages,
          listSchema: courseDesignListSchema,
          deletedSchema: courseDesignDeletedSchema,
          titleOf: maskedTitles,
          choice: {
            path: "/admin/courses/{courseId}/design",
            param: "courseId",
            choose: courses.designs.choose,
          },
        }),
      )
  );
}
