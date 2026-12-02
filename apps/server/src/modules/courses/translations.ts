/*
 * Course translations (PRD 99, part C2). A course's own words in each of
 * the site's other languages (PRD 54): a draft by field key, published by
 * a person, served at /<language>/courses/<slug> and in its lessons'
 * player. The player's and course pages' fixed words are one set per
 * language for every course, live when saved. A lesson's body is its
 * page's translation, so a lesson links to its language's address only
 * once its page is published in it.
 */
import {
  type CourseTextField,
  type CourseTranslation,
  type CourseTranslationSave,
  type CourseTranslationSummary,
  coursePath,
  courseTextFields,
  courseTextLimit,
  courseWordDefaults,
  courseWordLabels,
  inLanguage,
  localisedPath,
  outdatedCourseKeys,
  type PublicCourse,
  type SiteCourse,
  type SiteLanguageCode,
  translateCourse,
} from "@repo/contracts";
import {
  and,
  asc,
  type Database,
  eq,
  inArray,
  isNotNull,
  schema,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";

const {
  courses,
  courseModules,
  courseLessons,
  courseTranslations,
  courseWords: wordRows,
  pages,
  pageTranslations,
} = schema;

type Languages = () => Promise<{
  defaultLanguage: string;
  languages: readonly string[];
}>;

/** One course's translation into one language. */
const which = (courseId: string, language: string) =>
  and(
    eq(courseTranslations.courseId, courseId),
    eq(courseTranslations.language, language),
  );

const notFound = (message = "That course doesn't exist") =>
  new HTTPException(404, { message });
const conflict = () =>
  new HTTPException(409, {
    message:
      "This translation changed since you opened it, maybe by an agent. Reload to see it.",
    cause: { code: "CONFLICT" },
  });

export function createCourseTranslations(
  db: Database,
  {
    languages,
    now = () => new Date(),
  }: { languages: Languages; now?: () => Date },
) {
  async function enabled(language: string) {
    const site = await languages();
    if (!site.languages.includes(language))
      throw new HTTPException(400, {
        message:
          "That language isn't one of the site's. Add it in Site settings → Languages first.",
      });
    return site;
  }

  /** The course's words as they are now: its draft details and its lessons' titles. */
  async function original(courseId: string) {
    const [row] = await db
      .select()
      .from(courses)
      .where(eq(courses.id, courseId));
    if (!row) throw notFound();
    const [modules, lessons] = await Promise.all([
      db
        .select({ id: courseModules.id, title: courseModules.title })
        .from(courseModules)
        .where(eq(courseModules.courseId, courseId))
        .orderBy(asc(courseModules.position), asc(courseModules.id)),
      db
        .select({
          id: courseLessons.id,
          moduleId: courseLessons.moduleId,
          title: pages.title,
        })
        .from(courseLessons)
        .innerJoin(pages, eq(pages.id, courseLessons.pageId))
        .where(eq(courseLessons.courseId, courseId))
        .orderBy(asc(courseLessons.position), asc(courseLessons.id)),
    ]);
    const fields = courseTextFields({
      title: row.title,
      summary: row.summary,
      about: row.about,
      seoTitle: row.seoTitle,
      seoDescription: row.seoDescription,
      outcomes: row.outcomes,
      faq: row.faq,
      followUp: row.followUp ?? null,
      modules: modules.map((module) => ({
        ...module,
        lessons: lessons.filter((lesson) => lesson.moduleId === module.id),
      })),
    });
    return { row, fields };
  }

  type Row = typeof courseTranslations.$inferSelect;

  function summary(
    slug: string,
    row: Row,
    fields: readonly CourseTextField[],
  ): CourseTranslationSummary {
    const keys = new Set(fields.map((field) => field.key));
    return {
      language: row.language as SiteLanguageCode,
      status: row.published ? "published" : "draft",
      hasUnpublishedChanges:
        !!row.published &&
        JSON.stringify(row.published) !== JSON.stringify(row.fields),
      translated: Object.entries(row.fields).filter(
        ([key, text]) => keys.has(key) && text.trim(),
      ).length,
      total: fields.length,
      outdated: outdatedCourseKeys(row.source, fields),
      draftedByAgent: row.draftedByAgent,
      path: inLanguage(row.language, coursePath(slug)),
      publishedAt: row.publishedAt?.toISOString() ?? null,
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async function rowOf(courseId: string, language: string) {
    const [row] = await db
      .select()
      .from(courseTranslations)
      .where(which(courseId, language));
    return row ?? null;
  }

  async function read(
    courseId: string,
    language: string,
  ): Promise<CourseTranslation> {
    const [{ row: course, fields }, row] = await Promise.all([
      original(courseId),
      rowOf(courseId, language),
    ]);
    const at = row?.updatedAt ?? course.updatedAt;
    const base: Row = row ?? {
      courseId,
      language,
      fields: {},
      published: null,
      source: {},
      draftedByAgent: false,
      updatedBy: null,
      createdAt: at,
      updatedAt: at,
      publishedAt: null,
    };
    return {
      ...summary(course.slug, base, fields),
      courseId,
      fields: fields.map((field) => ({
        key: field.key,
        label: field.label,
        original: field.text,
        text: base.fields[field.key] ?? "",
        max: courseTextLimit(field.key),
      })),
      baseUpdatedAt: at.toISOString(),
    };
  }

  /** The fields a save keeps: known keys, within their limits. */
  function cleanFields(
    fields: Record<string, string>,
    known: readonly CourseTextField[],
  ) {
    const keys = new Set(known.map((field) => field.key));
    const unknown = Object.keys(fields).filter((key) => !keys.has(key));
    if (unknown.length)
      throw new HTTPException(400, {
        message: `These aren't the course's fields: ${unknown.slice(0, 5).join(", ")}. Read them with get_course_text.`,
      });
    const long = Object.entries(fields).find(
      ([key, text]) => text.length > courseTextLimit(key),
    );
    if (long)
      throw new HTTPException(400, {
        message: `"${long[0]}" is longer than ${courseTextLimit(long[0])} characters.`,
      });
    return Object.fromEntries(
      Object.entries(fields).map(([key, text]) => [key, text.trim()]),
    );
  }

  /** The course's lessons whose pages are published in the language, at their address in it. */
  async function lessonPaths(course: PublicCourse, language: string) {
    const ids = course.modules.flatMap((module) =>
      module.lessons.map((lesson) => lesson.id),
    );
    const out = new Map<string, string>();
    if (!ids.length) return out;
    const rows = await db
      .select({ id: courseLessons.id, slug: pages.slug })
      .from(courseLessons)
      .innerJoin(pages, eq(pages.id, courseLessons.pageId))
      .innerJoin(
        pageTranslations,
        and(
          eq(pageTranslations.pageId, pages.id),
          eq(pageTranslations.language, language),
          isNotNull(pageTranslations.publishedAt),
        ),
      )
      .where(inArray(courseLessons.id, ids));
    for (const row of rows) out.set(row.id, localisedPath(language, row.slug));
    return out;
  }

  async function wordsOf(language: string) {
    const [row] = await db
      .select({ words: wordRows.words })
      .from(wordRows)
      .where(eq(wordRows.language, language));
    return row?.words ?? {};
  }

  return {
    async list(courseId: string) {
      const [{ row: course, fields }, site, rows] = await Promise.all([
        original(courseId),
        languages(),
        db
          .select()
          .from(courseTranslations)
          .where(eq(courseTranslations.courseId, courseId)),
      ]);
      return {
        defaultLanguage: site.defaultLanguage,
        languages: [...site.languages] as SiteLanguageCode[],
        translations: rows
          .filter((row) => site.languages.includes(row.language))
          .map((row) => summary(course.slug, row, fields)),
      };
    },

    async get(courseId: string, language: string) {
      await enabled(language);
      return read(courseId, language);
    },

    /**
     * Saves the draft: the fields sent change, the rest stay. With
     * `baseUpdatedAt`, refused when it changed since (an agent, another
     * tab). Never publishes.
     */
    async save(
      courseId: string,
      language: string,
      input: CourseTranslationSave,
      { actorId, agent = false }: { actorId: string | null; agent?: boolean },
    ) {
      await enabled(language);
      const { fields: known } = await original(courseId);
      const fields = cleanFields(input.fields, known);
      const source = Object.fromEntries(
        known
          .filter((field) => field.key in fields)
          .map((field) => [field.key, field.text]),
      );
      await db.transaction(async (tx) => {
        const [current] = await tx
          .select()
          .from(courseTranslations)
          .where(which(courseId, language))
          .for("update");
        if (
          current &&
          input.baseUpdatedAt &&
          new Date(input.baseUpdatedAt).getTime() !==
            current.updatedAt.getTime()
        )
          throw conflict();
        const at = now();
        if (current)
          await tx
            .update(courseTranslations)
            .set({
              fields: { ...current.fields, ...fields },
              source: { ...current.source, ...source },
              draftedByAgent: agent,
              updatedBy: actorId,
              updatedAt: at,
            })
            .where(which(courseId, language));
        else
          await tx.insert(courseTranslations).values({
            courseId,
            language,
            fields,
            source,
            draftedByAgent: agent,
            updatedBy: actorId,
            createdAt: at,
            updatedAt: at,
          });
      });
      return read(courseId, language);
    },

    /** Publishes the draft as it is, once it has a title. */
    async publish(
      courseId: string,
      language: string,
      { actorId, baseUpdatedAt }: { actorId: string; baseUpdatedAt?: string },
    ) {
      await enabled(language);
      await db.transaction(async (tx) => {
        const [current] = await tx
          .select()
          .from(courseTranslations)
          .where(which(courseId, language))
          .for("update");
        if (!current) throw notFound("There's no translation to publish yet");
        if (
          baseUpdatedAt &&
          new Date(baseUpdatedAt).getTime() !== current.updatedAt.getTime()
        )
          throw conflict();
        // An agent's draft is published by someone who has seen it.
        if (current.draftedByAgent && !baseUpdatedAt)
          throw new HTTPException(409, {
            message:
              "An agent wrote this draft. Open it and publish from the editor so you've seen it.",
            cause: { code: "CONFLICT" },
          });
        if (!current.fields.title?.trim())
          throw new HTTPException(400, {
            message: "Translate the course's title before publishing.",
          });
        const at = now();
        await tx
          .update(courseTranslations)
          .set({
            published: current.fields,
            publishedAt: at,
            draftedByAgent: false,
            updatedBy: actorId,
            updatedAt: at,
          })
          .where(which(courseId, language));
      });
      return read(courseId, language);
    },

    async unpublish(courseId: string, language: string, actorId: string) {
      const [row] = await db
        .update(courseTranslations)
        .set({
          published: null,
          publishedAt: null,
          updatedBy: actorId,
          updatedAt: now(),
        })
        .where(which(courseId, language))
        .returning({ courseId: courseTranslations.courseId });
      if (!row) throw notFound("There's no translation in that language");
      return read(courseId, language);
    },

    async remove(courseId: string, language: string) {
      const gone = await db
        .delete(courseTranslations)
        .where(which(courseId, language))
        .returning({ courseId: courseTranslations.courseId });
      if (!gone.length)
        throw notFound("There's no translation in that language");
      return { courseId, language };
    },

    /* The fixed words ------------------------------------------------------ */

    async words(language: string) {
      await enabled(language);
      const [row] = await db
        .select()
        .from(wordRows)
        .where(eq(wordRows.language, language));
      return {
        language: language as SiteLanguageCode,
        words: row?.words ?? {},
        defaults: { ...courseWordDefaults },
        labels: { ...courseWordLabels },
        updatedAt: row?.updatedAt.toISOString() ?? null,
      };
    },

    async saveWords(
      language: string,
      words: Record<string, string>,
      actorId: string,
    ) {
      await enabled(language);
      const kept = Object.fromEntries(
        Object.entries(words)
          .map(([key, text]) => [key, text.trim()] as const)
          .filter(([, text]) => text),
      );
      const at = now();
      await db
        .insert(wordRows)
        .values({ language, words: kept, updatedBy: actorId, updatedAt: at })
        .onConflictDoUpdate({
          target: wordRows.language,
          set: { words: kept, updatedBy: actorId, updatedAt: at },
        });
      return this.words(language);
    },

    /* The public side --------------------------------------------------------- */

    /**
     * What a course address shows in a language: the course in it (null
     * when its translation isn't published, so the address 404s), a
     * lesson's course in it where it's translated, or the list with the
     * translated courses' cards; each with the language's fixed words.
     */
    async localise(
      site: SiteCourse,
      language: string,
    ): Promise<SiteCourse | null> {
      if (site.kind === "list") {
        const ids = (site.courses ?? []).map((card) => card.id);
        const [words, rows] = await Promise.all([
          wordsOf(language),
          ids.length
            ? db
                .select({
                  courseId: courseTranslations.courseId,
                  published: courseTranslations.published,
                })
                .from(courseTranslations)
                .where(
                  and(
                    inArray(courseTranslations.courseId, ids),
                    eq(courseTranslations.language, language),
                    isNotNull(courseTranslations.publishedAt),
                  ),
                )
            : [],
        ]);
        const byId = new Map(rows.map((row) => [row.courseId, row.published]));
        return {
          ...site,
          words,
          courses: (site.courses ?? []).map((card) => {
            const fields = byId.get(card.id);
            return fields
              ? {
                  ...card,
                  title: fields.title?.trim() || card.title,
                  summary: fields.summary?.trim() || card.summary,
                  path: inLanguage(language, coursePath(card.slug)),
                }
              : card;
          }),
        };
      }
      const course = site.course;
      if (!course)
        return site.kind === "lesson"
          ? { ...site, words: await wordsOf(language) }
          : null;
      const [words, [row], paths] = await Promise.all([
        wordsOf(language),
        db
          .select({ published: courseTranslations.published })
          .from(courseTranslations)
          .where(
            and(
              which(course.id, language),
              isNotNull(courseTranslations.publishedAt),
            ),
          ),
        lessonPaths(course, language),
      ]);
      if (!row?.published && site.kind === "course") return null;
      return {
        ...site,
        words,
        course: translateCourse(course, row?.published ?? {}, paths),
      };
    },

    /** The languages a course is published in, for its alternates. */
    async publishedLanguages(courseId: string) {
      const site = await languages();
      if (!site.languages.length) return [];
      const rows = await db
        .select({ language: courseTranslations.language })
        .from(courseTranslations)
        .where(
          and(
            eq(courseTranslations.courseId, courseId),
            isNotNull(courseTranslations.publishedAt),
            inArray(courseTranslations.language, [...site.languages]),
          ),
        );
      return rows.map((row) => row.language);
    },
  };
}
export type CourseTranslations = ReturnType<typeof createCourseTranslations>;
