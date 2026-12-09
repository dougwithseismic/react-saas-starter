import assert from "node:assert/strict";
import test from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import {
  contentEditorCode,
  type DataExportState,
  readOnlyMessage,
  siteZipPath,
} from "@repo/contracts";
import { and, createDatabase, eq, inArray, schema } from "@repo/db";
import { strFromU8, unzipSync } from "fflate";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { createEmailSender } from "../../src/modules/auth/email.js";
import { createDataExports } from "../../src/modules/data-export/service.js";
import { fakeTransport } from "../../src/modules/email/transport.js";
import { testIp } from "./client-ip.js";

/*
 * Everything (PRD 134, part B), against a database: one zip of the whole
 * business for the site's admins, built off the request and emailed to the
 * admin who asked. Its lists, courses with their lessons' words and tables
 * hold this run's rows and none of the demo's sample ones, its CSV cells
 * can't run as formulas, and secrets are left out. One is built at a time
 * and three a day for the whole site; any admin downloads it until it
 * expires, and nobody else ever does.
 */

// biome-ignore lint/suspicious/noExplicitAny: a test's loose read of JSON
type Json = Record<string, any>;

test("site export: everything as one zip, for admins only", {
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
  const word = `zq${suffix}`;
  const users: string[] = [];
  const exportIds: string[] = [];
  const id = (name: string) => `sz_${name}_${suffix}`;
  const sample = (name: string) => `sample_sz_${name}_${suffix}`;
  const ids = {
    product: id("product"),
    sampleProduct: sample("product"),
    course: id("course"),
    module: id("module"),
    lesson: id("lesson"),
    lessonPage: id("lesson_page"),
    sampleCourse: sample("course"),
    sampleModule: sample("module"),
    sampleLesson: sample("lesson"),
    sampleLessonPage: id("sample_lesson_page"),
    page: id("page"),
    samplePage: sample("page"),
    post: id("newsletter_post"),
    samplePost: sample("newsletter_post"),
    subscriber: id("subscriber"),
    sampleSubscriber: sample("subscriber"),
    group: id("group"),
    affiliate: id("affiliate"),
    sampleAffiliate: sample("affiliate"),
    commission: id("commission"),
    sampleCommission: id("sample_affiliates_commission"),
    samplePerson: sample("person"),
    space: id("space"),
    communityPost: id("community_post"),
    formulaPost: id("formula_post"),
    samplePersonPost: id("sample_persons_post"),
    sampleCommunityPost: sample("community_post"),
  };
  const lessonSlug = `courses/sz-course-${suffix}/first-steps`;
  const lessonFile = `courses/sz-course-${suffix}/01-01-first-steps.md`;

  async function call(path: string, cookie?: string, method = "GET") {
    return app.request(path, {
      method,
      headers: {
        origin: env.APP_ORIGIN,
        [CLIENT_IP_HEADER]: testIp(),
        ...(cookie ? { cookie } : {}),
      },
    });
  }
  async function ok(response: Response, status = 200): Promise<Json> {
    assert.equal(response.status, status, await response.clone().text());
    return response.json();
  }
  async function signup(name: string, role: string) {
    const email = `${name}-${suffix}@example.com`;
    const response = await auth.api.signUpEmail({
      body: { email, name: `${name} ${word}`, password: "correct-horse-1" },
      asResponse: true,
    });
    assert.equal(response.status, 200, await response.clone().text());
    const result = await response.json();
    users.push(result.user.id);
    await db
      .update(schema.user)
      .set({ role })
      .where(eq(schema.user.id, result.user.id));
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    return { cookie, id: result.user.id as string, email };
  }
  /** Asks as `cookie` until the site's newest export is built. */
  async function built(cookie: string) {
    for (let tries = 0; tries < 300; tries += 1) {
      const state = (await ok(await call(siteZipPath, cookie))) as Json;
      if (state.export?.id && !exportIds.includes(state.export.id))
        exportIds.push(state.export.id);
      if (state.export?.status === "ready") return state as DataExportState;
      assert.notEqual(state.export?.status, "failed", state.export?.error);
      await sleep(100);
    }
    throw new Error("The export wasn't built");
  }
  async function unzip(url: string, cookie: string) {
    const response = await call(url, cookie);
    assert.equal(response.status, 200, await response.clone().text());
    assert.equal(response.headers.get("content-type"), "application/zip");
    const files = unzipSync(new Uint8Array(await response.arrayBuffer()));
    const text = Object.fromEntries(
      Object.entries(files).map(([name, bytes]) => [name, strFromU8(bytes)]),
    );
    const table = (name: string) =>
      JSON.parse(text[`json/${name}.json`] ?? "[]") as Json[];
    return { text, table, all: Object.values(text).join("\n") };
  }

  try {
    // Only this test asks for the site's export: start from none.
    await db
      .delete(schema.dataExports)
      .where(eq(schema.dataExports.kind, "site"));
    const admin = await signup("szadmin", "admin");
    const second = await signup("szsecond", "admin");
    const viewer = await signup("szviewer", "viewer");
    const editor = await signup("szeditor", "content-editor");
    const member = await signup("szmember", "user");
    // Admin changes need a recent passkey sign-in.
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(inArray(schema.session.userId, [admin.id, second.id]));
    await db.insert(schema.user).values({
      id: ids.samplePerson,
      name: `Sample ${word}`,
      email: `sample-${suffix}@example.com`,
    });
    users.push(ids.samplePerson);

    /* What the site owns, beside the demo's ---------------------------- */
    // A paid file's address is private to its buyers: never in the zip.
    const download = `https://files.example.test/private-${suffix}.zip`;
    await db.insert(schema.storeProducts).values([
      { id: ids.product, slug: ids.product, title: `Mug ${word}`, download },
      { id: ids.sampleProduct, slug: ids.sampleProduct, title: "Sample" },
    ]);
    await db.insert(schema.storeVariants).values([
      { id: id("variant"), productId: ids.product, sku: "MUG-BLUE" },
      { id: id("sample_variant"), productId: ids.sampleProduct, sku: "S" },
    ]);
    const words = (text: string) => ({
      ROOT: {
        type: { resolvedName: "Container" },
        props: {},
        nodes: ["text"],
      },
      text: { type: { resolvedName: "Text" }, props: { text }, nodes: [] },
    });
    await db.insert(schema.pages).values([
      {
        id: ids.lessonPage,
        slug: lessonSlug,
        title: "First steps",
        content: words(`Lesson words ${word}`),
      },
      {
        id: ids.sampleLessonPage,
        slug: `courses/sample-${suffix}/intro`,
        title: "Sample lesson",
        content: words(`Sample ${word}`),
      },
      {
        id: ids.page,
        slug: `sz-page-${suffix}`,
        title: `About ${word}`,
        content: words("About us"),
        // A visitors' password: never in the zip.
        passwordHash: `secret-hash-${suffix}`,
      },
      {
        id: ids.samplePage,
        slug: `sz-sample-page-${suffix}`,
        title: `Sample ${word}`,
        content: {},
      },
    ]);
    await db.insert(schema.courses).values([
      { id: ids.course, slug: `sz-course-${suffix}`, title: `Course ${word}` },
      {
        id: ids.sampleCourse,
        slug: `sz-sample-course-${suffix}`,
        title: `Sample ${word}`,
      },
    ]);
    await db.insert(schema.courseModules).values([
      { id: ids.module, courseId: ids.course, title: "Start here" },
      { id: ids.sampleModule, courseId: ids.sampleCourse, title: "Sample" },
    ]);
    await db.insert(schema.courseLessons).values([
      {
        id: ids.lesson,
        courseId: ids.course,
        moduleId: ids.module,
        pageId: ids.lessonPage,
        minutes: 5,
      },
      {
        id: ids.sampleLesson,
        courseId: ids.sampleCourse,
        moduleId: ids.sampleModule,
        pageId: ids.sampleLessonPage,
      },
    ]);
    await db.insert(schema.newsletterPosts).values([
      { id: ids.post, slug: ids.post, title: `Issue ${word}`, body: "Hi" },
      { id: ids.samplePost, slug: ids.samplePost, title: `Sample ${word}` },
    ]);
    const subscriber = (subscriberId: string, email: string) => ({
      id: subscriberId,
      email,
      status: "confirmed",
      source: "footer",
      confirmTokenHash: `confirm-${subscriberId}`,
      unsubscribeTokenHash: `unsubscribe-${subscriberId}`,
    });
    await db
      .insert(schema.subscribers)
      .values([
        subscriber(ids.subscriber, `reader-${suffix}@example.com`),
        subscriber(ids.sampleSubscriber, `sample-reader-${suffix}@example.com`),
      ]);
    await db
      .insert(schema.affiliateGroups)
      .values({ id: ids.group, slug: ids.group, name: "Zip partners" });
    const affiliate = (affiliateId: string, userId: string) => ({
      id: affiliateId,
      userId,
      status: "approved",
      code: `${affiliateId.startsWith("sample_") ? "szs" : "sza"}${suffix}`,
      pitch: "",
      groupId: ids.group,
      // Where they're paid is theirs alone: never in the zip.
      payoutMethod: `paypal-${suffix}`,
      payoutDetails: `payout-${affiliateId}@example.com`,
    });
    await db
      .insert(schema.affiliates)
      .values([
        affiliate(ids.affiliate, member.id),
        affiliate(ids.sampleAffiliate, ids.samplePerson),
      ]);
    const commission = (commissionId: string, affiliateId: string) => ({
      id: commissionId,
      affiliateId,
      invoiceId: `in_${commissionId}`,
      stripeEventId: `evt_${commissionId}`,
      currency: "usd",
      amountPaid: 5000,
      tax: 0,
      base: 5000,
      rateBasisPoints: 2000,
      earned: 1000,
      amount: 1000,
      status: "pending",
      earnedAt: new Date(),
      approvesAt: new Date(Date.now() + 30 * 86_400_000),
    });
    await db
      .insert(schema.affiliateCommissions)
      .values([
        commission(ids.commission, ids.affiliate),
        commission(ids.sampleCommission, ids.sampleAffiliate),
      ]);
    await db.insert(schema.communitySpaces).values({
      id: ids.space,
      slug: `sz-space-${suffix}`,
      name: `Lounge ${word}`,
      type: "discussion",
      access: { signedIn: true },
    });
    await db.insert(schema.communityPosts).values([
      {
        id: ids.communityPost,
        spaceId: ids.space,
        authorId: member.id,
        title: `Hello ${word}`,
        body: "Glad to be here",
      },
      // A title a spreadsheet would run as a formula.
      {
        id: ids.formulaPost,
        spaceId: ids.space,
        authorId: member.id,
        title: `=HYPERLINK("http://evil.example","${word}")`,
        body: "Click",
      },
      {
        id: ids.samplePersonPost,
        spaceId: ids.space,
        authorId: ids.samplePerson,
        body: `Sample ${word}`,
      },
      {
        id: ids.sampleCommunityPost,
        spaceId: ids.space,
        authorId: member.id,
        body: `Sample ${word}`,
      },
    ]);

    /* Who may ask ------------------------------------------------------- */
    assert.equal((await call(siteZipPath)).status, 401);
    assert.equal((await call(siteZipPath, undefined, "POST")).status, 401);
    for (const method of ["GET", "POST"]) {
      const asMember = await call(siteZipPath, member.cookie, method);
      assert.equal(asMember.status, 403, method);
      const asEditor = await call(siteZipPath, editor.cookie, method);
      assert.equal(asEditor.status, 403, method);
      assert.equal((await asEditor.json()).error.code, contentEditorCode);
      // The read-only demo: it's an export of people.
      const asViewer = await call(siteZipPath, viewer.cookie, method);
      assert.equal(asViewer.status, 403, method);
      assert.equal((await asViewer.json()).error.message, readOnlyMessage);
    }

    /* One at a time for the whole site ---------------------------------- */
    // Another admin's, held as building so no worker finishes it first.
    const held = crypto.randomUUID();
    await db.insert(schema.dataExports).values({
      id: held,
      userId: second.id,
      kind: "site",
      status: "building",
      claimToken: "held",
      leaseUntil: new Date(Date.now() + 3_600_000),
      expiresAt: new Date(Date.now() + 3_600_000),
    });
    try {
      // Every admin sees it: it's the site's, not the one who asked. Only
      // they get the email, so it says who they are.
      const seen = (await ok(await call(siteZipPath, admin.cookie))) as Json;
      assert.equal(seen.export?.id, held);
      assert.equal(seen.export?.status, "building");
      assert.equal(seen.export?.requestedBy, `szsecond ${word}`);
      const refused = await call(siteZipPath, admin.cookie, "POST");
      assert.equal(refused.status, 409);
      assert.match(
        (await refused.json()).error.message,
        /^An export of everything is already being built/,
      );
    } finally {
      await db
        .delete(schema.dataExports)
        .where(eq(schema.dataExports.id, held));
    }

    /* The email, through the account stream (a fake transport) ---------- */
    // The services below run two days ahead: every other suite's exports
    // have expired by their clock, so they never build one, and each check
    // deletes its own rows before the next, so the site's own clock never
    // sees them.
    const statusOf = async (exportId: string) => {
      const [row] = await db
        .select()
        .from(schema.dataExports)
        .where(eq(schema.dataExports.id, exportId));
      return row;
    };
    const forget = (gone: string[]) =>
      db.delete(schema.dataExports).where(inArray(schema.dataExports.id, gone));
    const transport = fakeTransport();
    const inTwoDays = () => new Date(Date.now() + 2 * 86_400_000);
    const mailing = createDataExports(db, {
      appOrigin: env.APP_ORIGIN,
      appName: env.APP_NAME,
      sendEmail: createEmailSender(
        {
          ...env,
          RESEND_API_KEY: "re_test_key",
          EMAIL_FROM: "hello@mail.example.test",
        },
        transport,
      ),
      now: inTwoDays,
    });
    const subject = {
      userId: admin.id,
      organizationId: null,
      kind: "site" as const,
    };
    const queued = await mailing.request(subject);
    assert.ok(queued.export?.id);
    exportIds.push(queued.export.id);
    assert.equal(queued.emails, true);
    await mailing.kick();
    assert.equal((await mailing.state(subject)).export?.status, "ready");
    const [email] = transport.sent();
    assert.equal(email?.to, admin.email);
    assert.equal(email?.stream, "account");
    assert.equal(email?.subject, "Your export of everything is ready");
    assert.ok(email?.text.includes("Admin → Site settings → Export"));
    assert.ok(email?.html.includes(`${env.APP_ORIGIN}/admin/site/export`));
    assert.equal(transport.sent().length, 1);
    await forget([queued.export.id]);

    /* A build that stopped part-way isn't built again ------------------ */
    // A site build found with its lease run out (the server restarted, or
    // ran out of memory) is failed, so it can't take the server down again;
    // an account's is still taken over and built (PRD 71). Their leases run
    // out only by the clock two days ahead.
    const ago = (ms: number) => new Date(inTwoDays().getTime() - ms);
    const stopped = createDataExports(db, {
      appOrigin: env.APP_ORIGIN,
      appName: env.APP_NAME,
      now: inTwoDays,
    });
    const [staleSite, staleAccount] = [
      crypto.randomUUID(),
      crypto.randomUUID(),
    ];
    exportIds.push(staleSite, staleAccount);
    await db.insert(schema.dataExports).values(
      [
        { id: staleSite, userId: second.id, kind: "site" },
        { id: staleAccount, userId: member.id, kind: "account" },
      ].map((row) => ({
        ...row,
        status: "building",
        claimToken: "gone",
        leaseUntil: ago(60_000),
        createdAt: ago(120_000),
        expiresAt: ago(-3_600_000),
      })),
    );
    await stopped.kick();
    const failedSite = await statusOf(staleSite);
    assert.equal(failedSite?.status, "failed");
    assert.equal(
      failedSite?.error,
      "The last build stopped part-way. Ask again.",
    );
    assert.equal(failedSite?.claimToken, null);
    assert.equal(failedSite?.leaseUntil, null);
    assert.equal(failedSite?.file, null);
    assert.equal((await statusOf(staleAccount))?.status, "ready");
    await forget([staleSite, staleAccount]);

    /* A build that runs too long is stopped ----------------------------- */
    const slow = createDataExports(db, {
      appOrigin: env.APP_ORIGIN,
      appName: env.APP_NAME,
      now: inTwoDays,
      siteBuildMs: 1,
    });
    const timed = await slow.request(subject);
    assert.ok(timed.export?.id);
    exportIds.push(timed.export.id);
    await slow.kick();
    const stoppedRow = await statusOf(timed.export.id);
    assert.equal(stoppedRow?.status, "failed");
    assert.match(stoppedRow?.error ?? "", /^It took longer than 15 minutes/);
    assert.equal(stoppedRow?.claimToken, null);
    assert.equal(stoppedRow?.file, null);
    await forget([timed.export.id]);

    /* Asking, and what's in it ------------------------------------------ */
    await ok(await call(siteZipPath, admin.cookie, "POST"), 202);
    const ready = await built(admin.cookie);
    assert.ok(ready.export?.downloadUrl);
    assert.equal(ready.export.requestedBy, `szadmin ${word}`);
    assert.match(
      ready.export.fileName ?? "",
      /^site-export-\d{4}-\d{2}-\d{2}\.zip$/,
    );
    const zip = await unzip(ready.export.downloadUrl, admin.cookie);
    const names = Object.keys(zip.text);
    for (const name of [
      "README.txt",
      "manifest.json",
      "orders.csv",
      "customers.csv",
      "students.csv",
      "members.csv",
      "courses.json",
      lessonFile,
      ...[
        "store_products",
        "store_variants",
        "pages",
        "newsletter_posts",
        "subscribers",
        "affiliates",
        "affiliate_commissions",
        "community_posts",
      ].flatMap((table) => [`json/${table}.json`, `csv/${table}.csv`]),
    ])
      assert.ok(names.includes(name), `${name} is in the zip`);
    assert.equal(names[0], "README.txt");
    assert.ok(zip.text["README.txt"]?.includes(admin.email));
    const manifest = JSON.parse(zip.text["manifest.json"] ?? "{}");
    assert.equal(manifest.kind, "site");
    assert.ok(
      (manifest.files as Json[]).some(
        (file) => file.name === "courses/" && file.rows >= 1,
      ),
    );

    // Courses: the course, its module and lesson, and the lesson's words.
    const course = (
      JSON.parse(zip.text["courses.json"] ?? "[]") as Json[]
    ).find((each) => each.id === ids.course);
    assert.equal(course?.title, `Course ${word}`);
    assert.equal(course?.modules?.[0]?.id, ids.module);
    const [lesson] = course?.modules?.[0]?.lessons ?? [];
    assert.equal(lesson?.id, ids.lesson);
    assert.equal(lesson?.title, "First steps");
    assert.equal(lesson?.slug, lessonSlug);
    assert.equal(lesson?.minutes, 5);
    assert.equal(lesson?.text_file, lessonFile);
    assert.equal(
      zip.text[lessonFile],
      `# First steps\n\nLesson words ${word}\n`,
    );

    // The tables hold this run's rows, with who and where beside them.
    const one = (table: string, rowId: string) =>
      zip.table(table).find((row) => row.id === rowId);
    assert.equal(one("store_products", ids.product)?.title, `Mug ${word}`);
    assert.equal(one("store_variants", id("variant"))?.sku, "MUG-BLUE");
    assert.equal(one("pages", ids.page)?.title, `About ${word}`);
    assert.equal(one("pages", ids.lessonPage)?.slug, lessonSlug);
    assert.equal(one("newsletter_posts", ids.post)?.title, `Issue ${word}`);
    const reader = one("subscribers", ids.subscriber);
    assert.equal(reader?.email, `reader-${suffix}@example.com`);
    const partner = one("affiliates", ids.affiliate);
    assert.equal(partner?.email, member.email);
    assert.equal(partner?.name, `szmember ${word}`);
    assert.equal(
      one("affiliate_commissions", ids.commission)?.affiliate_id,
      ids.affiliate,
    );
    const said = one("community_posts", ids.communityPost);
    assert.equal(said?.space_name, `Lounge ${word}`);
    assert.equal(said?.author_email, member.email);

    // Secrets are left out, and so is what's private to one person or is
    // Stripe's own: where affiliates are paid, a paid file's address, a
    // commission's Stripe event. Not in the JSON, not in the CSV.
    assert.ok(!("password_hash" in (one("pages", ids.page) ?? {})));
    assert.ok(!("confirm_token_hash" in (reader ?? {})));
    assert.ok(!zip.all.includes(`secret-hash-${suffix}`));
    assert.ok(!zip.all.includes(`confirm-${ids.subscriber}`));
    const header = (table: string) =>
      (zip.text[`csv/${table}.csv`] ?? "").split("\r\n")[0]?.split(",") ?? [];
    for (const [table, rowId, columns] of [
      ["affiliates", ids.affiliate, ["payout_method", "payout_details"]],
      ["store_products", ids.product, ["download"]],
      ["affiliate_commissions", ids.commission, ["stripe_event_id"]],
    ] as const) {
      assert.ok(header(table).includes("id"), `${table}.csv has a header`);
      for (const column of columns) {
        assert.ok(!(column in (one(table, rowId) ?? {})), `${table}.${column}`);
        assert.ok(!header(table).includes(column), `${table}.csv ${column}`);
      }
    }
    for (const left of [
      `paypal-${suffix}`,
      `payout-${ids.affiliate}@example.com`,
      download,
      `evt_${ids.commission}`,
    ])
      assert.ok(!zip.all.includes(left), `${left} is left out`);
    // The README says what's left out.
    for (const named of ["payout_details", "download", "stripe_event_id"])
      assert.ok(zip.text["README.txt"]?.includes(named), named);

    // The demo's sample rows, and what belongs to them, are nowhere.
    assert.ok(!zip.all.includes("sample_sz_"), "no sample ids");
    for (const left of [
      ids.sampleLessonPage,
      ids.sampleCommission,
      ids.samplePersonPost,
      `Sample ${word}`,
    ])
      assert.ok(!zip.all.includes(left), `${left} is left out`);

    // A formula is text in every CSV.
    const posts = zip.text["csv/community_posts.csv"] ?? "";
    assert.ok(
      posts.includes(`"'=HYPERLINK(""http://evil.example"",""${word}"")"`),
    );
    assert.ok(!/(^|,)"?=HYPERLINK/m.test(posts));

    /* Any admin downloads it; nobody else ------------------------------- */
    const theirs = (await ok(await call(siteZipPath, second.cookie))) as Json;
    assert.equal(theirs.export?.id, ready.export.id);
    assert.equal(
      (await call(ready.export.downloadUrl, second.cookie)).status,
      200,
    );
    for (const who of [member, editor, viewer])
      assert.equal(
        (await call(ready.export.downloadUrl, who.cookie)).status,
        404,
      );
    assert.equal((await call(ready.export.downloadUrl)).status, 401);

    /* Asking is audited; what's in it isn't ----------------------------- */
    let audited: Json | undefined;
    for (let tries = 0; tries < 40 && !audited; tries += 1) {
      [audited] = await db
        .select()
        .from(schema.auditLog)
        .where(
          and(
            eq(schema.auditLog.action, "site.exported"),
            eq(schema.auditLog.actorId, admin.id),
          ),
        );
      if (!audited) await sleep(50);
    }
    assert.ok(audited);
    assert.equal(audited.details.exportId, ready.export.id);

    /* Three a day for the whole site ------------------------------------- */
    const extra = [crypto.randomUUID(), crypto.randomUUID()];
    await db.insert(schema.dataExports).values(
      extra.map((each) => ({
        id: each,
        userId: second.id,
        kind: "site",
        status: "failed",
        expiresAt: new Date(Date.now() + 3_600_000),
      })),
    );
    exportIds.push(...extra);
    const limited = await call(siteZipPath, admin.cookie, "POST");
    assert.equal(limited.status, 429);
    assert.match((await limited.json()).error.message, /^That's 3 exports/);
    assert.equal(
      ((await ok(await call(siteZipPath, admin.cookie))) as Json).remaining,
      0,
    );

    /* A day on, it's gone ------------------------------------------------ */
    const tomorrow = createDataExports(db, {
      appOrigin: env.APP_ORIGIN,
      appName: env.APP_NAME,
      now: () => new Date(Date.now() + 25 * 60 * 60 * 1000),
    });
    assert.equal(await tomorrow.download(ready.export.id, admin.id), null);
    const later = await tomorrow.state(subject);
    assert.equal(later.export, null);
    assert.equal(later.remaining, 3);
    await db
      .update(schema.dataExports)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(schema.dataExports.id, ready.export.id));
    assert.equal(
      (await call(ready.export.downloadUrl, admin.cookie)).status,
      404,
    );
  } finally {
    if (exportIds.length)
      await db
        .delete(schema.dataExports)
        .where(inArray(schema.dataExports.id, exportIds));
    await db
      .delete(schema.communityPosts)
      .where(eq(schema.communityPosts.spaceId, ids.space));
    await db
      .delete(schema.communitySpaces)
      .where(eq(schema.communitySpaces.id, ids.space));
    await db
      .delete(schema.affiliateCommissions)
      .where(
        inArray(schema.affiliateCommissions.id, [
          ids.commission,
          ids.sampleCommission,
        ]),
      );
    await db
      .delete(schema.affiliates)
      .where(
        inArray(schema.affiliates.id, [ids.affiliate, ids.sampleAffiliate]),
      );
    await db
      .delete(schema.affiliateGroups)
      .where(eq(schema.affiliateGroups.id, ids.group));
    await db
      .delete(schema.subscribers)
      .where(
        inArray(schema.subscribers.id, [ids.subscriber, ids.sampleSubscriber]),
      );
    await db
      .delete(schema.newsletterPosts)
      .where(inArray(schema.newsletterPosts.id, [ids.post, ids.samplePost]));
    await db
      .delete(schema.courses)
      .where(inArray(schema.courses.id, [ids.course, ids.sampleCourse]));
    await db
      .delete(schema.pages)
      .where(
        inArray(schema.pages.id, [
          ids.lessonPage,
          ids.sampleLessonPage,
          ids.page,
          ids.samplePage,
        ]),
      );
    await db
      .delete(schema.storeProducts)
      .where(
        inArray(schema.storeProducts.id, [ids.product, ids.sampleProduct]),
      );
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
