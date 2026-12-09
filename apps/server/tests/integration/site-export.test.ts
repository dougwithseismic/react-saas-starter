import assert from "node:assert/strict";
import test from "node:test";
import {
  contentEditorCode,
  levelProgress,
  parseCsv,
  readOnlyMessage,
  type SiteExportKind,
  siteExportKinds,
  siteExportPaths,
} from "@repo/contracts";
import { createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { readLevels } from "../../src/modules/community/points.js";

/*
 * Export what you own (PRD 134, part A), against a database: the site's
 * orders, customers, students and members as CSV for an admin, with the
 * demo's sample rows left out and a name that starts with "=" made safe
 * for a spreadsheet; refused to the read-only demo, a content editor, a
 * member and anyone signed out. Only rows carrying this run's suffix are
 * read, so other suites' rows never matter.
 */

test("site export: orders, customers, students and members as CSV, for admins only", {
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
  const id = (name: string) => `se_${name}_${suffix}`;
  const people = {
    ann: id("user_ann"),
    bob: id("user_bob"),
    carol: id("user_carol"),
    dave: id("user_dave"),
    sample: `sample_se_user_${suffix}`,
  };
  const order = {
    guest: id("order_guest"),
    first: id("order_first"),
    second: id("order_second"),
    dollars: id("order_dollars"),
    pending: id("order_pending"),
    sample: `sample_se_order_${suffix}`,
  };
  const course = id("course");
  const module = id("module");
  const lessonPages = [id("page_1"), id("page_2"), id("page_draft")];
  const lessonIds = [id("lesson_1"), id("lesson_2"), id("lesson_draft")];
  const space = id("space");
  const post = {
    annLive: id("post_ann"),
    annDeleted: id("post_ann_deleted"),
    annReply: id("post_ann_reply"),
    bobLive: id("post_bob"),
    bobHeld: id("post_bob_held"),
    sample: `sample_se_post_${suffix}`,
  };
  const emailOf = (name: string) => `${name}-${suffix}@example.com`;
  const at = (iso: string) => new Date(iso);

  async function call(path: string, cookie?: string) {
    return app.request(path, {
      headers: { origin: env.APP_ORIGIN, ...(cookie ? { cookie } : {}) },
    });
  }
  async function signup(name: string, role: string) {
    const response = await auth.api.signUpEmail({
      body: {
        email: emailOf(name),
        name: `${name} ${word}`,
        password: "correct-horse-battery-staple",
      },
      asResponse: true,
    });
    assert.equal(response.status, 200, await response.clone().text());
    const result = await response.json();
    users.push(result.user.id);
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    await db
      .update(schema.user)
      .set({ role })
      .where(eq(schema.user.id, result.user.id));
    return { cookie, id: result.user.id as string };
  }
  /** The kind's CSV as an admin gets it: its header and this run's rows. */
  async function exported(kind: SiteExportKind, cookie: string) {
    const response = await call(siteExportPaths[kind], cookie);
    const text = await response.text();
    assert.equal(response.status, 200, text);
    assert.equal(
      response.headers.get("content-type"),
      "text/csv; charset=utf-8",
    );
    assert.match(
      response.headers.get("content-disposition") ?? "",
      new RegExp(`^attachment; filename="${kind}-\\d{4}-\\d{2}-\\d{2}\\.csv"$`),
    );
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.ok(text.endsWith("\r\n"), "each line ends CRLF");
    assert.doesNotMatch(text, new RegExp(`sample_se_|Sample ${word}`));
    const { header, rows } = parseCsv(text);
    return {
      header,
      rows: rows
        .map((row) => row.cells)
        .filter((cells) => cells.some((cell) => cell.includes(suffix))),
    };
  }

  try {
    const admin = await signup("seadmin", "admin");
    const viewer = await signup("seviewer", "viewer");
    const editor = await signup("seeditor", "content-editor");
    const member = await signup("semember", "user");

    // The people: Ann's name would run as a formula in a spreadsheet.
    await db.insert(schema.user).values([
      { id: people.ann, name: `=Ann ${word}`, email: emailOf("ann") },
      { id: people.bob, name: `Bob ${word}`, email: emailOf("bob") },
      { id: people.carol, name: `Carol ${word}`, email: emailOf("carol") },
      { id: people.dave, name: `Dave ${word}`, email: emailOf("dave") },
      // A made-up person with the guest buyer's address: it's no account.
      { id: people.sample, name: `Sample ${word}`, email: emailOf("guest") },
    ]);
    users.push(...Object.values(people));

    /* Orders ------------------------------------------------------------ */
    const sold = {
      currency: "gbp",
      subtotal: 0,
      shipping: 0,
    };
    const numbers = await db
      .insert(schema.storeOrders)
      .values([
        {
          ...sold,
          id: order.guest,
          status: "paid",
          name: `Guest ${word}`,
          email: emailOf("guest"),
          currency: "jpy",
          total: 3000,
          paidAt: at("2026-11-01T10:00:00Z"),
        },
        {
          ...sold,
          id: order.first,
          status: "partially_refunded",
          userId: people.ann,
          name: `=Ann ${word}`,
          // As typed at checkout: the customer is the same address.
          email: `Ann-${suffix}@Example.com`,
          total: 5400,
          amountRefunded: 1000,
          promotionCodes: ["SAVE10", "promo_1Abc", "coupon:xyz"],
          fulfilledAt: at("2026-11-02T12:00:00Z"),
          trackingNumber: "TRACK123",
          paidAt: at("2026-11-02T10:00:00Z"),
        },
        {
          ...sold,
          id: order.second,
          status: "paid",
          userId: people.ann,
          name: `Ann Latest ${word}`,
          email: emailOf("ann"),
          total: 2000,
          cancelledAt: at("2026-11-03T11:00:00Z"),
          paidAt: at("2026-11-03T10:00:00Z"),
        },
        {
          ...sold,
          id: order.dollars,
          status: "refunded",
          userId: people.ann,
          name: `Ann Dollars ${word}`,
          email: emailOf("ann"),
          currency: "usd",
          total: 1500,
          amountRefunded: 1500,
          paidAt: at("2026-11-04T10:00:00Z"),
        },
        // Never paid: an abandoned checkout isn't an order.
        {
          ...sold,
          id: order.pending,
          status: "expired",
          name: `Never paid ${word}`,
          email: emailOf("pending"),
          total: 900,
        },
        // The demo's: left out.
        {
          ...sold,
          id: order.sample,
          status: "paid",
          name: `Sample ${word}`,
          email: emailOf("samplebuyer"),
          total: 4200,
          paidAt: at("2026-11-05T10:00:00Z"),
        },
      ])
      .returning({
        id: schema.storeOrders.id,
        number: schema.storeOrders.number,
      });
    const numberOf = (orderId: string) =>
      String(numbers.find((row) => row.id === orderId)?.number);
    const line = (
      orderId: string,
      position: number,
      title: string,
      unitPrice: number,
      quantity: number,
      extra: { variantTitle?: string; sku?: string } = {},
    ) => ({
      id: `${orderId}_${position}`,
      orderId,
      position,
      title,
      kind: "physical",
      unitPrice,
      quantity,
      ...extra,
    });
    await db.insert(schema.storeOrderItems).values([
      line(order.guest, 0, "Ebook", 3000, 1),
      line(order.first, 0, "Tee", 1200, 2, {
        variantTitle: "M / Sand",
        sku: "TEE-M",
      }),
      line(order.first, 1, "Mug", 3000, 1),
      line(order.second, 0, "Cap", 2000, 1),
      line(order.dollars, 0, "Poster", 1500, 1),
      line(order.pending, 0, "Cap", 900, 1),
      line(order.sample, 0, "Mug", 4200, 1),
    ]);

    /* A course ---------------------------------------------------------- */
    await db.insert(schema.pages).values(
      lessonPages.map((pageId, n) => ({
        id: pageId,
        slug: `se-lesson-${suffix}-${n}`,
        title: `Lesson ${n + 1}`,
        content: {},
        // The third is a draft: students don't see it, so it isn't counted.
        ...(n < 2
          ? {
              published: {
                title: `Lesson ${n + 1}`,
                description: "",
                content: {},
              },
              publishedAt: at("2026-10-01T00:00:00Z"),
            }
          : {}),
      })),
    );
    await db.insert(schema.courses).values({
      id: course,
      slug: `se-course-${suffix}`,
      title: `Course ${word}`,
      status: "published",
    });
    await db
      .insert(schema.courseModules)
      .values({ id: module, courseId: course, title: "Start" });
    await db.insert(schema.courseLessons).values(
      lessonIds.map((lessonId, n) => ({
        id: lessonId,
        courseId: course,
        moduleId: module,
        pageId: lessonPages[n] as string,
        position: n,
      })),
    );
    const bobEnrolment = id("enrolment_bob");
    await db.insert(schema.courseEnrolments).values([
      {
        id: id("enrolment_ann"),
        courseId: course,
        userId: people.ann,
        source: "purchase",
        createdAt: at("2026-11-02T10:05:00Z"),
        lastActiveAt: at("2026-11-06T09:00:00Z"),
      },
      {
        id: bobEnrolment,
        courseId: course,
        userId: people.bob,
        source: "free",
        createdAt: at("2026-11-03T08:00:00Z"),
        lastActiveAt: at("2026-11-07T09:00:00Z"),
        completedAt: at("2026-11-07T09:00:00Z"),
        firstCompletedAt: at("2026-11-07T09:00:00Z"),
      },
      {
        id: id("enrolment_sample"),
        courseId: course,
        userId: people.sample,
        source: "free",
      },
    ]);
    const done = (userId: string, lessonId: string) => ({
      userId,
      lessonId,
      courseId: course,
      completedAt: at("2026-11-06T09:00:00Z"),
    });
    await db.insert(schema.courseProgress).values([
      // Ann: one published lesson, and the draft, which isn't counted.
      done(people.ann, lessonIds[0] as string),
      done(people.ann, lessonIds[2] as string),
      { ...done(people.ann, lessonIds[1] as string), completedAt: null },
      done(people.bob, lessonIds[0] as string),
      done(people.bob, lessonIds[1] as string),
      done(people.sample, lessonIds[0] as string),
    ]);
    await db.insert(schema.courseCertificates).values({
      id: id("certificate_bob"),
      enrolmentId: bobEnrolment,
      courseId: course,
      name: `Bob ${word}`,
      courseTitle: `Course ${word}`,
      completedAt: at("2026-11-07T09:00:00Z"),
      issuedAt: at("2026-11-07T10:00:00Z"),
    });

    /* The community ----------------------------------------------------- */
    await db.insert(schema.communitySpaces).values({
      id: space,
      slug: `se-space-${suffix}`,
      name: "Export space",
      type: "discussion",
      access: { signedIn: true },
    });
    await db.insert(schema.communityPosts).values([
      { id: post.bobLive, spaceId: space, authorId: people.bob, body: "Hi" },
      { id: post.annLive, spaceId: space, authorId: people.ann, body: "Hello" },
      {
        id: post.annDeleted,
        spaceId: space,
        authorId: people.ann,
        body: "Gone",
        deletedAt: new Date(),
      },
      {
        id: post.annReply,
        spaceId: space,
        parentId: post.bobLive,
        authorId: people.ann,
        body: "Welcome",
      },
      // Waiting for a moderator: not up, so not counted.
      {
        id: post.bobHeld,
        spaceId: space,
        authorId: people.bob,
        body: "New",
        heldAt: new Date(),
      },
      { id: post.sample, spaceId: space, authorId: people.sample, body: "Hi" },
    ]);
    // Carol only reacted: to Ann's post, which earns Ann its points.
    await db.insert(schema.communityReactions).values({
      postId: post.annLive,
      userId: people.carol,
      reaction: "like",
    });
    await db.insert(schema.communityVisits).values([
      {
        userId: people.ann,
        firstAt: at("2026-11-01T09:00:00Z"),
        seenAt: at("2026-11-08T09:00:00Z"),
      },
      // Dave only came to look.
      {
        userId: people.dave,
        firstAt: at("2026-11-02T09:00:00Z"),
        seenAt: at("2026-11-02T09:30:00Z"),
      },
      { userId: people.sample },
    ]);
    await db.insert(schema.memberProfiles).values({
      userId: people.ann,
      handle: `ann${suffix}`,
    });
    await db.insert(schema.communityBans).values({ userId: people.bob });

    /* Who may download them --------------------------------------------- */
    for (const kind of siteExportKinds) {
      const path = siteExportPaths[kind];
      assert.equal((await call(path)).status, 401, `${kind} signed out`);
      const asMember = await call(path, member.cookie);
      assert.equal(asMember.status, 403, `${kind} for a member`);
      // The read-only demo: the exports carry people whole.
      const asViewer = await call(path, viewer.cookie);
      const viewed = await asViewer.text();
      assert.equal(asViewer.status, 403, viewed);
      assert.equal(JSON.parse(viewed).error.message, readOnlyMessage);
      // A content editor reaches only the pages and media routes.
      const asEditor = await call(path, editor.cookie);
      const edited = await asEditor.text();
      assert.equal(asEditor.status, 403, edited);
      assert.equal(JSON.parse(edited).error.code, contentEditorCode);
    }

    /* Orders: a row per line of each paid order, newest paid first ------ */
    const orders = await exported("orders", admin.cookie);
    assert.deepEqual(orders.header, [
      "order_id",
      "order_number",
      "paid_at",
      "status",
      "buyer_name",
      "buyer_email",
      "product",
      "variant",
      "sku",
      "quantity",
      "unit_price",
      "line_total",
      "order_total",
      "refunded",
      "currency",
      "discount_codes",
      "fulfilled_at",
      "cancelled_at",
      "tracking_number",
    ]);
    assert.deepEqual(orders.rows, [
      [
        order.dollars,
        numberOf(order.dollars),
        "2026-11-04T10:00:00.000Z",
        "refunded",
        `Ann Dollars ${word}`,
        emailOf("ann"),
        "Poster",
        "",
        "",
        "1",
        "15.00",
        "15.00",
        "15.00",
        "15.00",
        "USD",
        "",
        "",
        "",
        "",
      ],
      [
        order.second,
        numberOf(order.second),
        "2026-11-03T10:00:00.000Z",
        "paid",
        `Ann Latest ${word}`,
        emailOf("ann"),
        "Cap",
        "",
        "",
        "1",
        "20.00",
        "20.00",
        "20.00",
        "0.00",
        "GBP",
        "",
        "",
        "2026-11-03T11:00:00.000Z",
        "",
      ],
      [
        order.first,
        numberOf(order.first),
        "2026-11-02T10:00:00.000Z",
        "partially_refunded",
        // Prefixed, so a spreadsheet shows it rather than running it.
        `'=Ann ${word}`,
        `Ann-${suffix}@Example.com`,
        "Tee",
        "M / Sand",
        "TEE-M",
        "2",
        "12.00",
        "24.00",
        "54.00",
        "10.00",
        "GBP",
        // As typed: Stripe's own ids are left out.
        "SAVE10",
        "2026-11-02T12:00:00.000Z",
        "",
        "TRACK123",
      ],
      [
        order.first,
        numberOf(order.first),
        "2026-11-02T10:00:00.000Z",
        "partially_refunded",
        `'=Ann ${word}`,
        `Ann-${suffix}@Example.com`,
        "Mug",
        "",
        "",
        "1",
        "30.00",
        "30.00",
        "54.00",
        "10.00",
        "GBP",
        "SAVE10",
        "2026-11-02T12:00:00.000Z",
        "",
        "TRACK123",
      ],
      [
        order.guest,
        numberOf(order.guest),
        "2026-11-01T10:00:00.000Z",
        "paid",
        `Guest ${word}`,
        emailOf("guest"),
        "Ebook",
        "",
        "",
        "1",
        // Yen has no minor unit.
        "3000",
        "3000",
        "3000",
        "0",
        "JPY",
        "",
        "",
        "",
        "",
      ],
    ]);

    /* Customers: a row per buyer and currency --------------------------- */
    const customers = await exported("customers", admin.cookie);
    assert.deepEqual(customers.header, [
      "name",
      "email",
      "currency",
      "orders",
      "spent",
      "refunded",
      "first_order_at",
      "last_order_at",
      "has_account",
    ]);
    assert.deepEqual(customers.rows, [
      [
        `Ann Dollars ${word}`,
        emailOf("ann"),
        "USD",
        "1",
        "15.00",
        "15.00",
        "2026-11-04T10:00:00.000Z",
        "2026-11-04T10:00:00.000Z",
        "true",
      ],
      [
        // The name on their latest order; the address lower-cased, so
        // both orders are one customer's.
        `Ann Latest ${word}`,
        emailOf("ann"),
        "GBP",
        "2",
        "74.00",
        "10.00",
        "2026-11-02T10:00:00.000Z",
        "2026-11-03T10:00:00.000Z",
        "true",
      ],
      [
        `Guest ${word}`,
        emailOf("guest"),
        "JPY",
        "1",
        "3000",
        "0",
        "2026-11-01T10:00:00.000Z",
        "2026-11-01T10:00:00.000Z",
        // The made-up person with this address isn't an account.
        "false",
      ],
    ]);

    /* Students: a row per enrolment ------------------------------------- */
    const students = await exported("students", admin.cookie);
    assert.deepEqual(students.header, [
      "course_id",
      "course_title",
      "student_name",
      "student_email",
      "source",
      "enrolled_at",
      "lessons_completed",
      "lessons_total",
      "percent",
      "last_active_at",
      "completed_at",
      "certificate_issued_at",
    ]);
    assert.deepEqual(students.rows, [
      [
        course,
        `Course ${word}`,
        `Bob ${word}`,
        emailOf("bob"),
        "free",
        "2026-11-03T08:00:00.000Z",
        "2",
        "2",
        "100",
        "2026-11-07T09:00:00.000Z",
        "2026-11-07T09:00:00.000Z",
        "2026-11-07T10:00:00.000Z",
      ],
      [
        course,
        `Course ${word}`,
        `'=Ann ${word}`,
        emailOf("ann"),
        "purchase",
        "2026-11-02T10:05:00.000Z",
        "1",
        "2",
        "50",
        "2026-11-06T09:00:00.000Z",
        "",
        "",
      ],
    ]);

    /* Members: everyone who posted, replied, reacted or visited --------- */
    const levels = await readLevels(db);
    const standing = (points: number) => {
      const { level, name } = levelProgress(points, levels);
      return [String(level), name, String(points)];
    };
    const members = await exported("members", admin.cookie);
    assert.deepEqual(members.header, [
      "user_id",
      "name",
      "email",
      "handle",
      "level",
      "level_name",
      "points",
      "posts",
      "replies",
      "first_visit_at",
      "last_visit_at",
      "banned",
    ]);
    assert.deepEqual(members.rows, [
      [
        people.ann,
        `'=Ann ${word}`,
        emailOf("ann"),
        `ann${suffix}`,
        // Carol's reaction to her post.
        ...standing(levels.points.reaction),
        // Her deleted post isn't counted.
        "1",
        "1",
        "2026-11-01T09:00:00.000Z",
        "2026-11-08T09:00:00.000Z",
        "false",
      ],
      [
        people.bob,
        `Bob ${word}`,
        emailOf("bob"),
        "",
        // The course he finished.
        ...standing(levels.points.course),
        // His held post isn't up yet.
        "1",
        "0",
        "",
        "",
        "true",
      ],
      [
        people.carol,
        `Carol ${word}`,
        emailOf("carol"),
        "",
        ...standing(0),
        "0",
        "0",
        "",
        "",
        "false",
      ],
      [
        people.dave,
        `Dave ${word}`,
        emailOf("dave"),
        "",
        ...standing(0),
        "0",
        "0",
        "2026-11-02T09:00:00.000Z",
        "2026-11-02T09:30:00.000Z",
        "false",
      ],
    ]);
    // The admin never took part, so isn't a member.
    assert.ok(!members.rows.some((row) => row[0] === admin.id));
  } finally {
    await db
      .delete(schema.storeOrders)
      .where(inArray(schema.storeOrders.id, Object.values(order)));
    await db
      .delete(schema.communityPosts)
      .where(inArray(schema.communityPosts.id, Object.values(post)));
    await db
      .delete(schema.communitySpaces)
      .where(eq(schema.communitySpaces.id, space));
    await db.delete(schema.courses).where(eq(schema.courses.id, course));
    await db.delete(schema.pages).where(inArray(schema.pages.id, lessonPages));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
