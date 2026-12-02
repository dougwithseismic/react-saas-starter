import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  type CourseImport,
  type CourseImportCheck,
  coursePageSlugs,
  readOnlyMessage,
} from "@repo/contracts";
import { and, createDatabase, eq, inArray, like, schema, sql } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import type { TransactionalEmail } from "../../src/modules/auth/email.js";
import { createCourseImports } from "../../src/modules/courses/imports.js";
import { createCourseMail } from "../../src/modules/courses/mail.js";

/*
 * Course import and translations (PRD 99, part C2), against a database:
 * the dry run writes nothing and says what applying would; applying a
 * Kajabi course file makes a draft course with its lessons, and applying
 * it again adds nothing; a Teachable student file makes accounts through
 * Better Auth (no password), enrolments and progress, and emails nobody;
 * a large one is queued and worked by the tick, with invitations only
 * when asked for, sent through the course emails; the read-only demo
 * viewer can't run any of it; and a course's published translation is
 * served at /fr/courses/<slug> while an unpublished one 404s.
 */

const fixture = (name: string) =>
  readFileSync(
    new URL(`../fixtures/course-import/${name}`, import.meta.url),
    "utf8",
  );

test("course import: dry run, apply, re-run, students, the queue, the viewer and translations", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const analytics = { capture() {}, identify() {}, async shutdown() {} };
  const auth = createAuth(db, env, analytics);
  const app = createApp(db, auth, env);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const users: string[] = [];
  const systemPages: string[] = [];
  const settingsBefore = await db.select().from(schema.siteSettings);
  const mine = (text: string) =>
    text
      .replace(/@example\.com/gi, `-${suffix}@example.com`)
      .replaceAll("Launch Week", `Launch Week ${suffix}`)
      .replaceAll("Pricing Clinic", `Pricing Clinic ${suffix}`);
  const address = (name: string) => `${name}-${suffix}@example.com`;

  async function call(
    method: string,
    path: string,
    cookie?: string,
    body?: unknown,
  ) {
    return app.request(path, {
      method,
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        ...(cookie ? { cookie } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }
  // biome-ignore lint/suspicious/noExplicitAny: a test's loose read of JSON
  async function ok<T = any>(response: Response, status = 200): Promise<T> {
    assert.equal(response.status, status, await response.clone().text());
    return response.json() as Promise<T>;
  }
  async function signup(name: string) {
    const response = await auth.api.signUpEmail({
      body: {
        email: address(name),
        name,
        password: "correct-horse-battery-staple",
      },
      asResponse: true,
    });
    assert.equal(response.status, 200, await response.clone().text());
    const result = await response.json();
    users.push(result.user.id);
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    return { cookie, id: result.user.id as string };
  }
  const userAt = async (email: string) =>
    (
      await db
        .select()
        .from(schema.user)
        .where(eq(sql`lower(${schema.user.email})`, email))
    )[0];
  const coursesFrom = (origin: string) =>
    db
      .select()
      .from(schema.courses)
      .where(like(schema.courses.origin, `${origin}%`));

  try {
    const admin = await signup("import-admin");
    const viewer = await signup("import-viewer");
    const member = await signup("import-member");
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, admin.id));
    await db
      .update(schema.user)
      .set({ role: "viewer" })
      .where(eq(schema.user.id, viewer.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, admin.id));

    const kajabi = {
      platform: "kajabi",
      kind: "course",
      file: mine(fixture("kajabi-course.csv")),
    };
    const origin = `kajabi:launch-week-${suffix}`;

    // Nobody but an admin runs an import; the demo viewer can't even dry-run one.
    for (const path of [
      "/api/admin/course-imports/check",
      "/api/admin/course-imports",
    ]) {
      const refused = await ok(
        await call("POST", path, viewer.cookie, kajabi),
        403,
      );
      assert.equal(refused.error.message, readOnlyMessage);
      await ok(await call("POST", path, member.cookie, kajabi), 403);
      await ok(await call("POST", path, undefined, kajabi), 401);
    }
    // Nor through an agent: the check says who has an account.
    const tool = await call(
      "POST",
      "/api/agent/tools/check_course_import",
      viewer.cookie,
      { input: kajabi },
    );
    assert.equal(tool.status, 403);
    assert.ok((await tool.text()).includes(readOnlyMessage));
    // An admin's agent can dry-run one.
    const byAgent = await call(
      "POST",
      "/api/agent/tools/check_course_import",
      admin.cookie,
      { input: kajabi },
    );
    assert.equal(byAgent.status, 200, await byAgent.clone().text());
    assert.match(await byAgent.text(), /"lessons":4/);
    assert.deepEqual(await coursesFrom(origin), []);

    // The dry run says what would come over, and writes nothing.
    const importsBefore = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(schema.courseImports);
    const check = await ok<CourseImportCheck>(
      await call(
        "POST",
        "/api/admin/course-imports/check",
        admin.cookie,
        kajabi,
      ),
    );
    assert.equal(check.rows, 5);
    assert.equal(check.counts.courses, 1);
    assert.equal(check.counts.modules, 3);
    assert.equal(check.counts.lessons, 4);
    assert.equal(check.counts.skipped, 1);
    assert.equal(check.courses[0]?.courseId, null);
    assert.deepEqual(
      check.sample.map((row) => [row.line, row.action]),
      [
        [2, "create"],
        [3, "create"],
        [4, "create"],
        [6, "create"],
      ],
    );
    assert.match(check.sample[2]?.detail ?? "", /kept as a link/);
    assert.deepEqual(
      check.problems.filter((problem) => problem.skipped).map((p) => p.line),
      [5],
    );
    assert.deepEqual(await coursesFrom(origin), []);
    const importsAfter = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(schema.courseImports);
    assert.deepEqual(importsAfter, importsBefore);

    // Applying it: a draft course, its modules in order, each lesson a page.
    const applied = await ok<CourseImport>(
      await call("POST", "/api/admin/course-imports", admin.cookie, kajabi),
    );
    assert.equal(applied.status, "done");
    assert.equal(applied.counts.lessons, 4);
    assert.equal(applied.counts.courses, 1);
    assert.equal(applied.courseTitle, `Launch Week ${suffix}`);
    assert.deepEqual(
      applied.problems.map((row) => [row.line, row.action]),
      [
        [4, "create"],
        [5, "skip"],
        [6, "create"],
      ],
    );
    const launchId = applied.courseId as string;
    const launch = await ok(
      await call("GET", `/api/admin/courses/${launchId}`, admin.cookie),
    );
    assert.equal(launch.status, "draft");
    assert.equal(launch.summary, "Imported from Kajabi.");
    assert.deepEqual(
      launch.modules.map(
        (module: { title: string; lessons: unknown[] }) =>
          `${module.title} (${module.lessons.length})`,
      ),
      [
        "Getting started (2)",
        "The build: Day one (1)",
        "The build: Day two (1)",
      ],
    );
    const welcome = launch.modules[0].lessons[0];
    assert.equal(welcome.title, "Welcome");
    assert.equal(welcome.minutes, 6);
    assert.equal(welcome.preview, true);
    const [welcomePage] = await db
      .select()
      .from(schema.pages)
      .where(eq(schema.pages.id, welcome.pageId));
    assert.ok(welcomePage?.publishedAt);
    assert.match(JSON.stringify(welcomePage?.content), /VideoEmbed/);
    assert.match(JSON.stringify(welcomePage?.content), /\*\*Launch Week/);
    // The audit log has the counts, never the file.
    const [logged] = await db
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.action, "course.imported"),
          eq(schema.auditLog.targetId, applied.id),
        ),
      );
    assert.ok(logged);
    assert.doesNotMatch(JSON.stringify(logged), /Post Body|youtube/i);

    // Again: the dry run finds it, and applying adds nothing.
    const again = await ok<CourseImportCheck>(
      await call(
        "POST",
        "/api/admin/course-imports/check",
        admin.cookie,
        kajabi,
      ),
    );
    assert.equal(again.courses[0]?.courseId, launchId);
    assert.equal(again.counts.courses, 0);
    assert.equal(again.counts.lessons, 0);
    assert.equal(again.counts.unchanged, 4);
    const reapplied = await ok<CourseImport>(
      await call("POST", "/api/admin/course-imports", admin.cookie, kajabi),
    );
    assert.equal(reapplied.courseId, launchId);
    assert.equal(reapplied.counts.lessons, 0);
    assert.equal(reapplied.counts.unchanged, 4);
    assert.equal((await coursesFrom(origin)).length, 1);

    // Once it's live, a lesson new to the file comes in as a draft page.
    const published = await ok(
      await call("PUT", `/api/admin/courses/${launchId}`, admin.cookie, {
        status: "published",
        baseUpdatedAt: (
          await ok(
            await call("GET", `/api/admin/courses/${launchId}`, admin.cookie),
          )
        ).updatedAt,
      }),
    );
    assert.equal(published.status, "published");
    const grown = await ok<CourseImport>(
      await call("POST", "/api/admin/course-imports", admin.cookie, {
        ...kajabi,
        file: `${kajabi.file}Launch Week ${suffix},Wrap-up,,Thank you,<p>Thanks.</p>,,,\n`,
      }),
    );
    assert.equal(grown.counts.lessons, 1);
    assert.equal(grown.counts.modules, 1);
    assert.equal(grown.counts.unchanged, 4);
    assert.ok(
      grown.problems.some((row) => /Added as a draft/.test(row.detail)),
    );
    const [wrapUp] = await db
      .select({ publishedAt: schema.pages.publishedAt })
      .from(schema.courseLessons)
      .innerJoin(schema.pages, eq(schema.pages.id, schema.courseLessons.pageId))
      .where(
        and(
          eq(schema.courseLessons.courseId, launchId),
          like(schema.courseLessons.origin, "%/wrap-up/%"),
        ),
      );
    assert.ok(wrapUp);
    assert.equal(wrapUp.publishedAt, null);

    // Students, from Teachable, into its course.
    const pricing = await ok<CourseImport>(
      await call("POST", "/api/admin/course-imports", admin.cookie, {
        platform: "teachable",
        kind: "course",
        file: mine(fixture("teachable-course.csv")),
      }),
    );
    const pricingId = pricing.courseId as string;
    assert.equal(pricing.counts.lessons, 4);
    // Grace already has an account here (not verified yet).
    const grace = await signup("grace");
    const students = {
      platform: "teachable",
      kind: "students",
      courseId: pricingId,
      file: mine(fixture("teachable-students.csv")),
    };
    // Invitations need the course emails, which this site hasn't set up.
    const noInvites = await ok(
      await call("POST", "/api/admin/course-imports/check", admin.cookie, {
        ...students,
        invite: true,
      }),
      400,
    );
    assert.match(noInvites.error.message, /LOOPS_COURSE_TEMPLATE_ID/);
    await ok(
      await call("POST", "/api/admin/course-imports", viewer.cookie, students),
      403,
    );
    const studentCheck = await ok<CourseImportCheck>(
      await call(
        "POST",
        "/api/admin/course-imports/check",
        admin.cookie,
        students,
      ),
    );
    assert.equal(studentCheck.counts.accounts, 3);
    assert.equal(studentCheck.counts.enrolments, 4);
    assert.equal(studentCheck.counts.progress, 6);
    assert.equal(studentCheck.counts.completed, 1);
    assert.equal(studentCheck.counts.invited, 0);
    assert.equal(studentCheck.queued, false);
    assert.deepEqual(
      studentCheck.sample.map((row) => [row.label, row.action]),
      [
        [address("ada"), "create"],
        [address("grace"), "create"],
        [address("alan"), "create"],
        [address("katherine"), "create"],
      ],
    );
    assert.match(studentCheck.sample[1]?.detail ?? "", /Has an account/);
    assert.equal(await userAt(address("ada")), undefined);

    const imported = await ok<CourseImport>(
      await call("POST", "/api/admin/course-imports", admin.cookie, students),
    );
    assert.equal(imported.status, "done");
    assert.equal(imported.done, imported.total);
    assert.deepEqual(
      { ...imported.counts },
      { ...studentCheck.counts, unchanged: 0, skipped: 0 },
    );
    // Alan's row came over, with what couldn't be read said by its line.
    assert.deepEqual(
      imported.problems.map((row) => [row.line, row.label]),
      [[4, "Line 4"]],
    );
    assert.match(imported.problems[0]?.detail ?? "", /progress "lots"/);
    assert.doesNotMatch(JSON.stringify(imported), /@example\.com/);
    // The rows keep no names or addresses once done.
    const rowData = await db
      .select({ data: schema.courseImportRows.data })
      .from(schema.courseImportRows)
      .where(eq(schema.courseImportRows.importId, imported.id));
    assert.ok(rowData.every((row) => row.data === null));

    const ada = await userAt(address("ada"));
    assert.ok(ada);
    users.push(ada.id);
    for (const name of ["alan", "katherine"]) {
      const made = await userAt(address(name));
      assert.ok(made);
      users.push(made.id);
    }
    assert.equal(ada.name, "Ada Lovelace");
    assert.equal(ada.emailVerified, false);
    // Better Auth made the account, with no password to sign in with.
    const adaAccounts = await db
      .select()
      .from(schema.account)
      .where(eq(schema.account.userId, ada.id));
    assert.ok(adaAccounts.every((row) => !row.password));
    const enrolments = await db
      .select()
      .from(schema.courseEnrolments)
      .where(eq(schema.courseEnrolments.courseId, pricingId));
    assert.equal(enrolments.length, 4);
    assert.ok(enrolments.every((row) => row.source === "import"));
    const adaEnrolment = enrolments.find((row) => row.userId === ada.id);
    assert.equal(
      adaEnrolment?.createdAt.toISOString(),
      "2026-02-01T10:00:00.000Z",
    );
    assert.equal(
      adaEnrolment?.completedAt?.toISOString(),
      "2026-03-01T10:00:00.000Z",
    );
    const progress = await db
      .select({
        userId: schema.courseProgress.userId,
        count: sql<number>`count(*)::int`,
      })
      .from(schema.courseProgress)
      .where(eq(schema.courseProgress.courseId, pricingId))
      .groupBy(schema.courseProgress.userId);
    assert.deepEqual(
      new Map(progress.map((row) => [row.userId, row.count])),
      new Map([
        [ada.id, 4],
        [grace.id, 2],
      ]),
    );
    // Nothing goes to them: "You finished" for Ada is claimed as skipped,
    // and the course emails' own run writes to none of them.
    const claims = async () =>
      db
        .select({
          kind: schema.courseEmails.kind,
          status: schema.courseEmails.status,
          enrolmentId: schema.courseEmails.enrolmentId,
        })
        .from(schema.courseEmails)
        .where(
          inArray(
            schema.courseEmails.enrolmentId,
            enrolments.map((row) => row.id),
          ),
        );
    assert.deepEqual(
      (await claims()).map((row) => [row.kind, row.status]),
      [["completed", "skipped"]],
    );

    // Again: nothing new, and nobody emailed.
    const reimported = await ok<CourseImport>(
      await call("POST", "/api/admin/course-imports", admin.cookie, students),
    );
    assert.equal(reimported.counts.accounts, 0);
    assert.equal(reimported.counts.enrolments, 0);
    assert.equal(reimported.counts.progress, 0);
    assert.equal(reimported.counts.unchanged, 4);

    // A large file: queued past the inline rows, worked by the tick, with
    // invitations because the owner asked (course emails set up here).
    await call("PUT", `/api/admin/courses/${pricingId}`, admin.cookie, {
      status: "published",
      baseUpdatedAt: (
        await ok(
          await call("GET", `/api/admin/courses/${pricingId}`, admin.cookie),
        )
      ).updatedAt,
    });
    const worker = createCourseImports(db, {
      auth,
      invitesReady: true,
      appOrigin: env.APP_ORIGIN,
      siteName: async () => "Acme",
      inlineRows: 2,
      background: false,
    });
    const bulk = [
      "Name,Email,Course,Percent Complete",
      ...["bulk1", "bulk2", "bulk3"].map(
        (name) => `${name},${address(name)},Pricing Clinic ${suffix},25`,
      ),
      `Grace Hopper,${address("grace")},Pricing Clinic ${suffix},50`,
    ].join("\n");
    const bulkInput = {
      platform: "teachable" as const,
      kind: "students" as const,
      courseId: pricingId,
      file: bulk,
      invite: true,
    };
    const bulkCheck = await worker.check(bulkInput);
    assert.equal(bulkCheck.queued, true);
    assert.equal(bulkCheck.counts.invited, 4);
    const queued = await worker.apply(bulkInput, admin.id);
    assert.equal(queued.status, "queued");
    assert.equal(queued.done, 0);
    assert.equal(await userAt(address("bulk1")), undefined);
    assert.equal(await worker.tick(), 1);
    assert.equal(await worker.tick(), 0);
    const worked = await worker.get(queued.id);
    assert.equal(worked.status, "done");
    assert.equal(worked.done, 4);
    assert.equal(worked.counts.accounts, 3);
    assert.equal(worked.counts.enrolments, 3);
    assert.equal(worked.counts.progress, 3);
    assert.equal(worked.counts.invited, 4);
    for (const name of ["bulk1", "bulk2", "bulk3"]) {
      const made = await userAt(address(name));
      assert.ok(made);
      users.push(made.id);
    }
    const everyone = await db
      .select({
        id: schema.courseEnrolments.id,
        userId: schema.courseEnrolments.userId,
      })
      .from(schema.courseEnrolments)
      .where(eq(schema.courseEnrolments.courseId, pricingId));
    const invites = await db
      .select()
      .from(schema.courseEmails)
      .where(
        and(
          inArray(
            schema.courseEmails.enrolmentId,
            everyone.map((row) => row.id),
          ),
          eq(schema.courseEmails.kind, "invite"),
        ),
      );
    assert.equal(invites.length, 4);
    assert.ok(invites.every((row) => row.status === "retry"));
    assert.match(
      JSON.stringify(invites[0]?.message),
      /\/sign-in\?redirect=%2Fcourses%2Fpricing-clinic-/,
    );
    // The same file again invites nobody twice.
    const twice = await worker.apply(bulkInput, admin.id);
    await worker.tick();
    assert.equal((await worker.get(twice.id)).counts.invited, 0);

    // The course emails send the invitations, once each, and nothing else
    // to anyone imported: no welcome, no nudge.
    const sent: TransactionalEmail[] = [];
    const mail = createCourseMail(db, {
      send: async (message) => {
        sent.push(message);
      },
      ready: true,
      appOrigin: env.APP_ORIGIN,
      secret: env.BETTER_AUTH_SECRET,
    });
    await mail.tick();
    await mail.tick();
    const importedAddresses = new Set(
      ["ada", "grace", "alan", "katherine", "bulk1", "bulk2", "bulk3"].map(
        address,
      ),
    );
    const toThem = sent.filter((message) =>
      importedAddresses.has(message.email),
    );
    assert.deepEqual(
      toThem.map((message) => message.subject).sort(),
      Array(4).fill(`Pricing Clinic ${suffix} has moved`),
    );
    assert.deepEqual(
      new Set(toThem.map((message) => message.email)),
      new Set(["bulk1", "bulk2", "bulk3", "grace"].map(address)),
    );

    // The list of imports: counts only.
    const list = await ok(
      await call("GET", "/api/admin/course-imports", viewer.cookie),
    );
    assert.ok(list.imports.some((row: { id: string }) => row.id === queued.id));
    assert.doesNotMatch(JSON.stringify(list), /@example\.com/);

    // Translations: French, published, at /fr/courses/<slug>.
    await db.delete(schema.siteSettings);
    await ok(
      await call("PUT", "/api/admin/site/languages", admin.cookie, {
        defaultLanguage: "en",
        languages: ["fr"],
      }),
    );
    const had = new Set(
      (
        await db
          .select({ slug: schema.pages.slug })
          .from(schema.pages)
          .where(inArray(schema.pages.slug, Object.values(coursePageSlugs)))
      ).map((row) => row.slug),
    );
    await ok(await call("POST", "/api/admin/course-pages", admin.cookie));
    for (const slug of Object.values(coursePageSlugs))
      if (!had.has(slug)) systemPages.push(slug);
    const slug = launch.slug as string;
    const page = (path: string) =>
      call("GET", `/api/pages?path=${encodeURIComponent(path)}`);
    assert.equal((await page(`/courses/${slug}`)).status, 200);
    assert.equal((await page(`/fr/courses/${slug}`)).status, 404);

    const translation = await ok(
      await call(
        "GET",
        `/api/admin/courses/${launchId}/translations/fr`,
        admin.cookie,
      ),
    );
    assert.equal(translation.translated, 0);
    const welcomeKey = `lesson.${welcome.id}`;
    assert.ok(
      translation.fields.some(
        (field: { key: string }) => field.key === welcomeKey,
      ),
    );
    // The viewer reads it but can't save it.
    await ok(
      await call(
        "PUT",
        `/api/admin/courses/${launchId}/translations/fr`,
        viewer.cookie,
        { fields: { title: "Non" } },
      ),
      403,
    );
    const saved = await ok(
      await call(
        "PUT",
        `/api/admin/courses/${launchId}/translations/fr`,
        admin.cookie,
        {
          fields: {
            title: `Semaine de lancement ${suffix}`,
            [welcomeKey]: "Bienvenue",
          },
          baseUpdatedAt: translation.baseUpdatedAt,
        },
      ),
    );
    assert.equal(saved.status, "draft");
    assert.equal(saved.translated, 2);
    // A draft isn't on the site yet.
    assert.equal((await page(`/fr/courses/${slug}`)).status, 404);
    await ok(
      await call(
        "POST",
        `/api/admin/courses/${launchId}/translations/fr/publish`,
        admin.cookie,
        { baseUpdatedAt: saved.baseUpdatedAt },
      ),
    );
    await ok(
      await call("PUT", "/api/admin/course-words/fr", admin.cookie, {
        words: { markComplete: "Marquer comme terminé" },
      }),
    );
    const french = await ok(await page(`/fr/courses/${slug}`));
    assert.equal(french.course.course.title, `Semaine de lancement ${suffix}`);
    assert.equal(french.course.course.modules[0].lessons[0].title, "Bienvenue");
    // Untranslated words keep the original's.
    assert.equal(french.course.course.modules[0].title, "Getting started");
    assert.equal(french.course.words.markComplete, "Marquer comme terminé");
    assert.ok(
      french.alternates.some(
        (alt: { language: string; path: string }) =>
          alt.language === "fr" && alt.path === `/fr/courses/${slug}`,
      ),
    );
    // The English page is unchanged.
    const english = await ok(await page(`/courses/${slug}`));
    assert.equal(english.course.course.title, `Launch Week ${suffix}`);
    assert.equal(english.course.words, undefined);
    // Unpublished, the address goes again.
    await ok(
      await call(
        "POST",
        `/api/admin/courses/${launchId}/translations/fr/unpublish`,
        admin.cookie,
      ),
    );
    assert.equal((await page(`/fr/courses/${slug}`)).status, 404);
  } finally {
    const imported = await db
      .select({ id: schema.courses.id })
      .from(schema.courses)
      .where(like(schema.courses.origin, `%-${suffix}%`));
    const ids = imported.map((row) => row.id);
    if (ids.length) {
      const lessonPages = await db
        .select({ id: schema.courseLessons.pageId })
        .from(schema.courseLessons)
        .where(inArray(schema.courseLessons.courseId, ids));
      await db
        .delete(schema.courseImports)
        .where(inArray(schema.courseImports.courseId, ids));
      await db.delete(schema.courses).where(inArray(schema.courses.id, ids));
      if (lessonPages.length)
        await db.delete(schema.pages).where(
          inArray(
            schema.pages.id,
            lessonPages.map((row) => row.id),
          ),
        );
    }
    if (systemPages.length)
      await db
        .delete(schema.pages)
        .where(inArray(schema.pages.slug, systemPages));
    await db
      .delete(schema.courseWords)
      .where(eq(schema.courseWords.language, "fr"));
    await db.delete(schema.siteSettings);
    if (settingsBefore.length)
      await db.insert(schema.siteSettings).values(settingsBefore);
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
