import assert from "node:assert/strict";
import test from "node:test";
import { coursePageSlugs } from "@repo/contracts";
import { and, createDatabase, eq, inArray, like, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { hiddenInDemo } from "../../src/lib/demo-privacy.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { testIp } from "./client-ip.js";

/*
 * Course designs (PRD 156, part C2), against a database: the Course page
 * is courses' first design and default; a course that chose a design is
 * drawn with it at /courses/<slug>, the rest with the default; a draft
 * design or a deleted one falls back to the default. Setting the default
 * (never a draft), deleting (never the default or the Course page, naming
 * what moves), another page refused, Admin → Pages sending you to
 * Designs; the sitemap and search listing a course on its own published
 * design while the default isn't live; a running test of a course's page
 * on its editor's card; the demo viewer reading with titles
 * hidden, a content editor and a member not at all; and each change in the
 * audit log.
 */

// biome-ignore lint/suspicious/noExplicitAny: a test's loose read of JSON
type Json = Record<string, any>;

test("course designs: made, chosen, default, deleted", {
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
  const courseIds: string[] = [];
  const pageIds: string[] = [];
  const installed: string[] = [];
  // The site's settings before this test, put back exactly after it.
  const settingsBefore = await db.select().from(schema.siteSettings);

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
        [CLIENT_IP_HEADER]: testIp(),
        ...(cookie ? { cookie } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }
  async function ok(response: Response, status = 200): Promise<Json> {
    assert.equal(response.status, status, await response.clone().text());
    return response.json();
  }
  async function refused(response: Response, status: number) {
    assert.equal(response.status, status, await response.clone().text());
    return ((await response.json()) as Json).error?.message ?? "";
  }
  async function signup(name: string, role?: string) {
    const response = await auth.api.signUpEmail({
      body: {
        email: `${name}-${suffix}@example.com`,
        name: `${name} ${suffix}`,
        password: "correct-horse-battery-staple",
      },
      asResponse: true,
    });
    assert.equal(response.status, 200, await response.clone().text());
    const result = await response.json();
    users.push(result.user.id);
    if (role)
      await db
        .update(schema.user)
        .set({ role })
        .where(eq(schema.user.id, result.user.id));
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    return { cookie, id: result.user.id as string };
  }
  /** The design page an address is drawn with, as visitors get it. */
  async function drawnWith(path: string, cookie?: string) {
    const shown = await ok(
      await call("GET", `/api/pages?path=${encodeURIComponent(path)}`, cookie),
    );
    return shown.page.slug as string;
  }
  const designs = "/api/admin/course-designs";
  const chooseFor = (id: string) => `/api/admin/courses/${id}/design`;

  try {
    const admin = await signup("admin", "admin");
    const viewer = await signup("viewer", "viewer");
    const editor = await signup("editor", "content-editor");
    const member = await signup("member");
    // Admin changes need a passkey sign-in in the last 15 minutes.
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(inArray(schema.session.userId, [admin.id, viewer.id]));
    await db
      .insert(schema.siteSettings)
      .values({ id: "site", designDefaults: {} })
      .onConflictDoUpdate({
        target: schema.siteSettings.id,
        set: { designDefaults: {} },
      });

    // The course pages, from the template when this database hasn't them.
    const coursePages = () =>
      db
        .select()
        .from(schema.pages)
        .where(
          inArray(
            schema.pages.slug,
            Object.values(coursePageSlugs) as string[],
          ),
        );
    const before = await coursePages();
    await ok(await call("POST", "/api/admin/course-pages", admin.cookie));
    const after = await coursePages();
    installed.push(
      ...after
        .filter((row) => !before.some((had) => had.id === row.id))
        .map((row) => row.id),
    );
    const coursePage = after.find((row) => row.slug === coursePageSlugs.course);
    assert.ok(coursePage?.publishedAt, "the Course page is published");

    // Two published courses and a draft.
    const course = async (name: string, published = true) => {
      const slug = `${name}-${suffix}`;
      const made = await ok(
        await call("POST", "/api/admin/courses", admin.cookie, {
          title: `${name} ${suffix}`,
          slug,
        }),
        201,
      );
      courseIds.push(made.id);
      if (published)
        await db
          .update(schema.courses)
          .set({ status: "published", publishedAt: new Date() })
          .where(eq(schema.courses.id, made.id));
      return made as Json;
    };
    const launch = await course("launch");
    const grow = await course("grow");
    const later = await course("later", false);
    assert.equal(launch.designId, null, "a course starts on the default");

    /* Who can ------------------------------------------------------------- */

    assert.equal((await call("GET", designs)).status, 401);
    assert.equal((await call("GET", designs, member.cookie)).status, 403);
    assert.equal((await call("GET", designs, editor.cookie)).status, 403);
    assert.equal(
      (await call("POST", designs, editor.cookie, { title: "x" })).status,
      403,
    );
    assert.equal(
      (
        await call("PUT", chooseFor(launch.id), editor.cookie, {
          designId: null,
        })
      ).status,
      403,
    );
    for (const [method, path, body] of [
      ["POST", designs, { title: "x" }],
      ["POST", `${designs}/${coursePage.id}/duplicate`, undefined],
      ["PATCH", `${designs}/${coursePage.id}`, { title: "x" }],
      ["PUT", `${designs}/${coursePage.id}/default`, undefined],
      ["DELETE", `${designs}/${coursePage.id}`, undefined],
      ["PUT", chooseFor(launch.id), { designId: coursePage.id }],
    ] as const)
      assert.equal(
        (await call(method, path, viewer.cookie, body)).status,
        403,
        `${method} ${path} as the demo viewer`,
      );

    /* The list ------------------------------------------------------------ */

    let list = await ok(await call("GET", designs, admin.cookie));
    assert.equal(list.designs[0].id, coursePage.id, "the Course page first");
    assert.equal(list.designs[0].isDefault, true, "and the default");
    assert.ok(list.following >= 3, "courses without one follow it");
    assert.deepEqual(list.starters, []);
    assert.equal(
      await drawnWith(`/courses/${launch.slug}`),
      coursePageSlugs.course,
    );

    /* Made, chosen, drawn ------------------------------------------------- */

    const cover = await ok(
      await call("POST", designs, admin.cookie, {
        title: `Big cover ${suffix}`,
      }),
    );
    pageIds.push(cover.id);
    assert.equal(cover.slug, `courses/course/big-cover-${suffix}`);
    const [coverRow] = await db
      .select()
      .from(schema.pages)
      .where(eq(schema.pages.id, cover.id));
    assert.ok(coverRow?.publishedAt, "a new design is published");
    assert.deepEqual(
      coverRow?.content,
      coursePage.content,
      "it starts as the default's draft",
    );
    // It has no address of its own.
    assert.equal(
      (await call("GET", `/api/pages?path=/${cover.slug}`)).status,
      404,
    );

    assert.deepEqual(
      await ok(
        await call("PUT", chooseFor(launch.id), admin.cookie, {
          designId: cover.id,
        }),
      ),
      { designId: cover.id },
    );
    assert.equal(await drawnWith(`/courses/${launch.slug}`), cover.slug);
    assert.equal(
      await drawnWith(`/courses/${grow.slug}`),
      coursePageSlugs.course,
      "the others show the default",
    );
    // By its address too, as the agent tool may; a draft course's page is
    // drawn with its design for an admin.
    await ok(
      await call("PUT", chooseFor(later.slug), admin.cookie, {
        designId: cover.id,
      }),
    );
    assert.equal(
      (await call("GET", `/api/pages?path=/courses/${later.slug}`)).status,
      404,
      "a draft course is no one's but an admin's",
    );
    assert.equal(
      await drawnWith(`/courses/${later.slug}`, admin.cookie),
      cover.slug,
    );
    // The course's editor reads its design.
    const read = await ok(
      await call("GET", `/api/admin/courses/${launch.id}`, admin.cookie),
    );
    assert.equal(read.designId, cover.id);
    // The Course page chosen by name is the default.
    assert.deepEqual(
      await ok(
        await call("PUT", chooseFor(grow.id), admin.cookie, {
          designId: coursePage.id,
        }),
      ),
      { designId: null },
    );
    // Another source's design, or any other page, isn't a course's.
    const [other] = await db
      .select({ id: schema.pages.id })
      .from(schema.pages)
      .where(eq(schema.pages.slug, coursePageSlugs.list));
    assert.ok(other);
    assert.match(
      await refused(
        await call("PUT", chooseFor(grow.id), admin.cookie, {
          designId: other.id,
        }),
        400,
      ),
      /doesn't exist/,
    );
    assert.match(
      await refused(
        await call("PUT", chooseFor(`nope-${suffix}`), admin.cookie, {
          designId: null,
        }),
        404,
      ),
      /course/,
    );

    // The list says who chose what; the demo viewer reads titles hidden.
    list = await ok(await call("GET", designs, admin.cookie));
    const listed = (from: Json, id: string) =>
      from.designs.find((design: Json) => design.id === id);
    assert.deepEqual(
      listed(list, cover.id).courses.map((each: Json) => [
        each.title,
        each.status,
      ]),
      // By title: "later" before "launch".
      [
        [later.title, "draft"],
        [launch.title, "published"],
      ],
    );
    assert.equal(listed(list, cover.id).uses, 2);
    const viewed = await ok(await call("GET", designs, viewer.cookie));
    assert.deepEqual(
      listed(viewed, cover.id).courses.map((each: Json) => each.title),
      [hiddenInDemo, hiddenInDemo],
    );

    /* The sitemap and search, by the design each is drawn with ------------ */

    // The Course page unpublished, and no named default: a course on its
    // own published design still has a page, so it's listed and found; one
    // on the default answers 404, so it isn't.
    await ok(
      await call(
        "POST",
        `/api/admin/pages/${coursePage.id}/unpublish`,
        admin.cookie,
      ),
    );
    try {
      assert.equal(
        (await call("GET", `/api/pages?path=/courses/${grow.slug}`)).status,
        404,
      );
      assert.equal(await drawnWith(`/courses/${launch.slug}`), cover.slug);
      const sitemap = await (await call("GET", "/sitemap.xml")).text();
      assert.match(sitemap, new RegExp(`/courses/${launch.slug}<`));
      assert.doesNotMatch(sitemap, new RegExp(`/courses/${grow.slug}<`));
      const found = async (q: string) =>
        (
          await ok(
            await call("GET", `/api/site/search?q=${encodeURIComponent(q)}`),
          )
        ).results.map((result: Json) => result.path) as string[];
      assert.ok(
        (await found(launch.title)).includes(`/courses/${launch.slug}`),
        "a course on its own design is found",
      );
      assert.ok(
        !(await found(grow.title)).includes(`/courses/${grow.slug}`),
        "one on the unpublished default isn't",
      );
    } finally {
      await ok(
        await call(
          "POST",
          `/api/admin/pages/${coursePage.id}/publish`,
          admin.cookie,
        ),
      );
    }

    /* Design page SEO and access flags ------------------------------------ */

    const searchPaths = async (q: string) =>
      (
        await ok(
          await call("GET", `/api/site/search?q=${encodeURIComponent(q)}`),
        )
      ).results.map((result: Json) => result.path) as string[];
    const sitemapText = async () => (await call("GET", "/sitemap.xml")).text();
    const saveCover = async (body: Json) => {
      await ok(
        await call("PATCH", `/api/admin/pages/${cover.id}`, admin.cookie, body),
      );
      await ok(
        await call(
          "POST",
          `/api/admin/pages/${cover.id}/publish`,
          admin.cookie,
        ),
      );
    };
    await saveCover({ noindex: true });
    try {
      const xml = await sitemapText();
      assert.doesNotMatch(xml, new RegExp(`/courses/${launch.slug}<`));
      assert.match(xml, new RegExp(`/courses/${grow.slug}<`));
      const served = await ok(
        await call("GET", `/api/pages?path=/courses/${launch.slug}`),
      );
      assert.equal(served.page.noindex, true);

      await saveCover({ noindex: false, inSiteSearch: false });
      assert.match(await sitemapText(), new RegExp(`/courses/${launch.slug}<`));
      assert.ok(
        !(await searchPaths(launch.title)).includes(`/courses/${launch.slug}`),
        "course on leave-out-of-search design stays out of site search",
      );
      assert.ok(
        (await searchPaths(grow.title)).includes(`/courses/${grow.slug}`),
      );

      await saveCover({ noindex: false, inSiteSearch: true });
      const password = `course-pass-${suffix}`;
      await ok(
        await call(
          "PUT",
          `/api/admin/pages/${cover.id}/password`,
          admin.cookie,
          { password },
        ),
      );
      try {
        assert.doesNotMatch(
          await sitemapText(),
          new RegExp(`/courses/${launch.slug}<`),
        );
        assert.ok(
          !(await searchPaths(launch.title)).includes(
            `/courses/${launch.slug}`,
          ),
        );
        const locked = await ok(
          await call("GET", `/api/pages?path=/courses/${launch.slug}`),
        );
        assert.equal(locked.locked, true);
        assert.equal(locked.course, undefined);
        const unlocked = await call("POST", "/api/pages/unlock", undefined, {
          path: `/courses/${launch.slug}`,
          password,
        });
        assert.equal(unlocked.status, 204);
        const passCookie = unlocked.headers.get("set-cookie")?.split(";")[0];
        assert.ok(passCookie);
        const opened = await ok(
          await call(
            "GET",
            `/api/pages?path=/courses/${launch.slug}`,
            passCookie,
          ),
        );
        assert.equal(opened.locked, undefined);
        assert.equal(opened.course?.course?.slug, launch.slug);
      } finally {
        await ok(
          await call(
            "PUT",
            `/api/admin/pages/${cover.id}/password`,
            admin.cookie,
            { password: null },
          ),
        );
      }
    } finally {
      await saveCover({ noindex: false, inSiteSearch: true });
    }

    /* A split test of its page -------------------------------------------- */

    // A running test of the page a course is drawn with: its editor's Page
    // design card says choosing another design takes it out.
    const testId = crypto.randomUUID();
    await db.insert(schema.experiments).values({
      id: testId,
      name: `Cover test ${suffix}`,
      kind: "page",
      status: "running",
      allocation: "split",
      goal: { type: "event", event: "signup" },
      pageId: cover.id,
    });
    try {
      const inTest = async (id: string) =>
        (await ok(await call("GET", `/api/admin/courses/${id}`, admin.cookie)))
          .inPageTest;
      assert.equal(await inTest(launch.id), true);
      assert.equal(await inTest(grow.id), false, "the default isn't tested");
    } finally {
      await db
        .delete(schema.experiments)
        .where(eq(schema.experiments.id, testId));
    }

    /* A draft falls back -------------------------------------------------- */

    await ok(
      await call(
        "POST",
        `/api/admin/pages/${cover.id}/unpublish`,
        admin.cookie,
      ),
    );
    assert.equal(
      await drawnWith(`/courses/${launch.slug}`),
      coursePageSlugs.course,
      "a draft design's courses show the default",
    );
    assert.match(
      await refused(
        await call("PUT", `${designs}/${cover.id}/default`, admin.cookie),
        400,
      ),
      /draft/,
    );
    await ok(
      await call("POST", `/api/admin/pages/${cover.id}/publish`, admin.cookie),
    );
    assert.equal(await drawnWith(`/courses/${launch.slug}`), cover.slug);

    /* Rename, duplicate, the default -------------------------------------- */

    list = await ok(
      await call("PATCH", `${designs}/${cover.id}`, admin.cookie, {
        title: `Bigger cover ${suffix}`,
      }),
    );
    assert.equal(listed(list, cover.id).title, `Bigger cover ${suffix}`);
    const copy = await ok(
      await call("POST", `${designs}/${cover.id}/duplicate`, admin.cookie),
    );
    pageIds.push(copy.id);
    assert.equal(copy.title, `Bigger cover ${suffix} (copy)`);
    assert.ok(copy.slug.startsWith("courses/course/"));
    list = await ok(
      await call("PUT", `${designs}/${copy.id}/default`, admin.cookie),
    );
    assert.equal(list.designs[0].id, copy.id, "the default is first");
    assert.equal(
      await drawnWith(`/courses/${grow.slug}`),
      copy.slug,
      "courses on Default follow the new default",
    );
    assert.equal(
      await drawnWith(`/courses/${launch.slug}`),
      cover.slug,
      "a choice holds",
    );

    /* Deleting ------------------------------------------------------------ */

    assert.match(
      await refused(
        await call("DELETE", `${designs}/${copy.id}`, admin.cookie),
        400,
      ),
      /default/,
    );
    assert.match(
      await refused(
        await call("DELETE", `${designs}/${coursePage.id}`, admin.cookie),
        400,
      ),
      /Course page/,
    );
    // Admin → Pages sends you to Designs, and still keeps the Course page.
    assert.match(
      await refused(
        await call("DELETE", `/api/admin/pages/${cover.id}`, admin.cookie),
        400,
      ),
      /Admin → Courses → Designs/,
    );
    assert.match(
      await refused(
        await call(
          "POST",
          `/api/admin/pages/${cover.id}/duplicate`,
          admin.cookie,
        ),
        400,
      ),
      /Designs/,
    );
    assert.match(
      await refused(
        await call("DELETE", `/api/admin/pages/${coursePage.id}`, admin.cookie),
        400,
      ),
      /can't be deleted/,
    );
    const deleted = await ok(
      await call("DELETE", `${designs}/${cover.id}`, admin.cookie),
    );
    assert.deepEqual(
      deleted.moved.map((each: Json) => each.id).sort(),
      [launch.id, later.id].sort(),
      "its courses move to the default",
    );
    const moved = await db
      .select({ designId: schema.courses.designId })
      .from(schema.courses)
      .where(inArray(schema.courses.id, [launch.id, later.id]));
    assert.deepEqual(
      moved.map((row) => row.designId),
      [null, null],
    );
    assert.equal(await drawnWith(`/courses/${launch.slug}`), copy.slug);
    assert.match(
      await refused(
        await call("PUT", chooseFor(launch.id), admin.cookie, {
          designId: cover.id,
        }),
        400,
      ),
      /doesn't exist/,
    );

    // The default made a draft stops being it: the Course page draws, and
    // the draft can go, its name with it.
    await ok(
      await call("POST", `/api/admin/pages/${copy.id}/unpublish`, admin.cookie),
    );
    assert.equal(
      await drawnWith(`/courses/${grow.slug}`),
      coursePageSlugs.course,
    );
    list = await ok(await call("GET", designs, admin.cookie));
    assert.equal(listed(list, coursePage.id).isDefault, true);
    await ok(await call("DELETE", `${designs}/${copy.id}`, admin.cookie));
    const [settings] = await db
      .select({ defaults: schema.siteSettings.designDefaults })
      .from(schema.siteSettings)
      .where(eq(schema.siteSettings.id, "site"));
    assert.equal(settings?.defaults.course, undefined, "its name goes too");

    /* The audit log ------------------------------------------------------- */

    const logged = await db
      .select({
        action: schema.auditLog.action,
        targetType: schema.auditLog.targetType,
        targetId: schema.auditLog.targetId,
      })
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.actorId, admin.id),
          like(schema.auditLog.action, "course.design_%"),
        ),
      );
    const actions = new Set(logged.map((row) => row.action));
    for (const action of [
      "course.design_created",
      "course.design_duplicated",
      "course.design_renamed",
      "course.design_default_set",
      "course.design_deleted",
      "course.design_chosen",
    ])
      assert.ok(actions.has(action), action);
    assert.ok(
      logged.some(
        (row) =>
          row.action === "course.design_chosen" &&
          row.targetType === "course" &&
          row.targetId === launch.id,
      ),
    );
  } finally {
    if (courseIds.length)
      await db
        .delete(schema.courses)
        .where(inArray(schema.courses.id, courseIds));
    const created = [...pageIds, ...installed];
    if (created.length)
      await db.delete(schema.pages).where(inArray(schema.pages.id, created));
    await db.delete(schema.siteSettings);
    if (settingsBefore.length)
      await db.insert(schema.siteSettings).values(settingsBefore);
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
