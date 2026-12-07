import assert from "node:assert/strict";
import test from "node:test";
import type { AdminSearchResult } from "@repo/contracts";
import { createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";

test("the admin's command bar finds records, as each role may see them", {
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
  // One word only these rows hold, so other suites' rows never match.
  const word = `zq${suffix}`;
  const users: string[] = [];
  const pageIds = Array.from({ length: 6 }, (_, n) => `as_page_${suffix}_${n}`);
  const overlayId = `as_overlay_${suffix}`;
  const spaceId = `as_space_${suffix}`;
  const realPostId = `as_post_${suffix}`;
  const samplePostId = `sample_as_post_${suffix}`;
  const sampleUserId = `sample_as_user_${suffix}`;
  const groupId = `as_group_${suffix}`;
  const affiliateId = `as_aff_${suffix}`;
  const orderId = `as_order_${suffix}`;
  const sampleOrderId = `sample_as_order_${suffix}`;
  const ids = {
    letter: `as_letter_${suffix}`,
    product: `as_product_${suffix}`,
    course: `as_course_${suffix}`,
    form: `as_form_${suffix}`,
    experiment: `as_experiment_${suffix}`,
  };

  async function call(path: string, cookie?: string) {
    return app.request(path, {
      headers: { origin: env.APP_ORIGIN, ...(cookie ? { cookie } : {}) },
    });
  }
  async function signup(name: string) {
    const response = await auth.api.signUpEmail({
      body: {
        email: `${name}-${suffix}@example.com`,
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
    return {
      cookie,
      id: result.user.id as string,
      email: `${name}-${suffix}@example.com`,
    };
  }
  async function find(q: string, cookie: string) {
    const response = await call(
      `/api/admin/search?q=${encodeURIComponent(q)}`,
      cookie,
    );
    assert.equal(response.status, 200, await response.clone().text());
    return (await response.json()) as AdminSearchResult;
  }
  const group = (result: AdminSearchResult, kind: string) =>
    result.groups.find((entry) => entry.kind === kind);
  const hitIds = (result: AdminSearchResult, kind: string) =>
    group(result, kind)?.hits.map((hit) => hit.id) ?? [];

  try {
    const admin = await signup("asadmin");
    const viewer = await signup("asviewer");
    const member = await signup("asmember");
    const editor = await signup("aseditor");
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, admin.id));
    await db
      .update(schema.user)
      .set({ role: "content-editor" })
      .where(eq(schema.user.id, editor.id));
    await db
      .update(schema.user)
      .set({ role: "viewer" })
      .where(eq(schema.user.id, viewer.id));

    // A record of each kind, named with the word.
    await db.insert(schema.user).values({
      id: sampleUserId,
      name: `Sample ${word}`,
      email: `sample-${suffix}@example.com`,
    });
    users.push(sampleUserId);
    await db.insert(schema.pages).values([
      ...pageIds.map((id, n) => ({
        id,
        slug: `as-${suffix}-${n}`,
        title: `${word} page ${n}`,
        content: {},
      })),
      // An overlay is a page too, but not one the Pages list shows.
      {
        id: overlayId,
        slug: `overlays/as-${suffix}`,
        title: `${word} overlay`,
        content: {},
      },
    ]);
    await db.insert(schema.newsletterPosts).values({
      id: ids.letter,
      slug: `as-letter-${suffix}`,
      title: `${word} letter`,
    });
    await db.insert(schema.storeProducts).values({
      id: ids.product,
      slug: `as-mug-${suffix}`,
      title: `${word} mug`,
    });
    await db.insert(schema.courses).values({
      id: ids.course,
      slug: `as-course-${suffix}`,
      title: `${word} course`,
    });
    await db.insert(schema.forms).values({
      id: ids.form,
      name: `${word} form`,
      slug: `as-form-${suffix}`,
      draft: {},
    });
    await db.insert(schema.experiments).values({
      id: ids.experiment,
      name: `${word} headline test`,
      kind: "page",
      status: "draft",
      allocation: "split",
      goal: { type: "signup" },
      pageId: pageIds[0] as string,
    });
    await db.insert(schema.communitySpaces).values({
      id: spaceId,
      slug: `as-space-${suffix}`,
      name: "Search space",
      type: "discussion",
      access: { signedIn: true },
    });
    await db.insert(schema.communityPosts).values([
      {
        id: realPostId,
        spaceId,
        authorId: member.id,
        title: `${word} real question`,
        body: "A member's own words.",
      },
      {
        id: samplePostId,
        spaceId,
        authorId: member.id,
        title: `${word} sample question`,
        body: "The demo's words.",
      },
    ]);
    await db.insert(schema.affiliateGroups).values({
      id: groupId,
      slug: `as-group-${suffix}`,
      name: "Search group",
    });
    await db.insert(schema.affiliates).values({
      id: affiliateId,
      userId: member.id,
      status: "approved",
      code: `${word}code`,
      pitch: "",
      groupId,
      payoutMethod: "paypal",
      payoutDetails: "",
    });
    await db.insert(schema.storeOrders).values([
      {
        id: orderId,
        status: "paid",
        name: `Buyer ${word}`,
        email: `real-buyer-${suffix}@example.com`,
        currency: "usd",
        subtotal: 1200,
        total: 1200,
      },
      {
        id: sampleOrderId,
        status: "paid",
        name: `Sample buyer ${word}`,
        email: `sample-buyer-${suffix}@example.com`,
        currency: "usd",
        subtotal: 900,
        total: 900,
      },
    ]);

    // Signed out, and signed in without the role, it answers nothing.
    assert.equal((await call(`/api/admin/search?q=${word}`)).status, 401);
    assert.equal(
      (await call(`/api/admin/search?q=${word}`, member.cookie)).status,
      403,
    );
    // One letter is too little to search on.
    assert.equal(
      (await call("/api/admin/search?q=a", admin.cookie)).status,
      400,
    );

    // An admin finds every kind, five of each at most.
    const all = await find(word, admin.cookie);
    assert.deepEqual(
      all.groups.map((entry) => entry.kind),
      [
        "pages",
        "posts",
        "products",
        "courses",
        "community",
        "people",
        "affiliates",
        "orders",
        "forms",
        "experiments",
      ],
    );
    const pages = group(all, "pages");
    assert.equal(pages?.hits.length, 5);
    assert.equal(pages?.more, true);
    assert.equal(pages?.seeAll, `/admin/pages?q=${word}`);
    assert.ok(!hitIds(all, "pages").includes(overlayId), "no overlays");
    assert.equal(
      pages?.hits[0]?.href,
      `/admin/pages/${pages?.hits[0]?.id}/edit`,
    );
    assert.deepEqual(hitIds(all, "posts"), [ids.letter]);
    assert.equal(group(all, "posts")?.more, false);
    assert.deepEqual(hitIds(all, "products"), [ids.product]);
    assert.equal(
      group(all, "products")?.hits[0]?.href,
      `/admin/store/products/${ids.product}`,
    );
    assert.deepEqual(hitIds(all, "courses"), [ids.course]);
    assert.equal(group(all, "courses")?.seeAll, `/admin/courses?q=${word}`);
    assert.deepEqual(hitIds(all, "forms"), [ids.form]);
    assert.deepEqual(hitIds(all, "experiments"), [ids.experiment]);
    assert.deepEqual(hitIds(all, "community").sort(), [
      realPostId,
      samplePostId,
    ]);
    const postHref = group(all, "community")?.hits[0]?.href ?? "";
    assert.match(postHref, new RegExp(`/as-space-${suffix}/`));
    // The admin lists no posts, so "See all" is the community's own search.
    assert.equal(
      group(all, "community")?.seeAll,
      `${postHref.split(`/as-space-${suffix}/`)[0]}?q=${word}`,
    );
    assert.deepEqual(
      hitIds(all, "people").sort(),
      [admin.id, member.id, sampleUserId, viewer.id, editor.id].sort(),
    );
    assert.deepEqual(hitIds(all, "affiliates"), [affiliateId]);
    assert.equal(
      group(all, "affiliates")?.hits[0]?.href,
      `/admin/affiliates?tab=affiliates&selected=${affiliateId}`,
    );
    assert.equal(
      group(all, "affiliates")?.seeAll,
      `/admin/affiliates?tab=affiliates&q=${word}`,
    );
    assert.deepEqual(hitIds(all, "orders").sort(), [orderId, sampleOrderId]);

    // An email finds that person, linked to their row in Users.
    const byEmail = await find(member.email, admin.cookie);
    assert.deepEqual(hitIds(byEmail, "people"), [member.id]);
    const person = group(byEmail, "people")?.hits[0];
    assert.equal(person?.title, `asmember ${word}`);
    assert.equal(person?.detail, member.email);
    assert.equal(person?.href, `/admin/users?selected=${member.id}`);
    assert.equal(
      group(byEmail, "people")?.seeAll,
      `/admin/users?q=${encodeURIComponent(member.email)}`,
    );
    // The affiliate's code finds them too.
    assert.deepEqual(
      hitIds(await find(`${word}code`, admin.cookie), "affiliates"),
      [affiliateId],
    );
    // LIKE's wildcards are words, not patterns.
    assert.deepEqual(hitIds(await find("%_%", admin.cookie), "pages"), []);

    // The demo viewer sees what the lists show it: content whole, and only
    // the demo's own people, orders and posts.
    const seen = await find(word, viewer.cookie);
    assert.equal(group(seen, "pages")?.hits.length, 5);
    assert.deepEqual(hitIds(seen, "products"), [ids.product]);
    assert.deepEqual(hitIds(seen, "people"), [sampleUserId]);
    assert.deepEqual(hitIds(seen, "orders"), [sampleOrderId]);
    assert.deepEqual(hitIds(seen, "community"), [samplePostId]);
    assert.equal(group(seen, "affiliates"), undefined);
    // A real person's email finds nothing, and nothing else gives them away.
    const leak = await find(member.email, viewer.cookie);
    assert.deepEqual(leak.groups, []);
    const code = await find(`${word}code`, viewer.cookie);
    assert.equal(group(code, "affiliates"), undefined);
    const text = JSON.stringify(seen);
    for (const secret of [
      member.email,
      `real-buyer-${suffix}@example.com`,
      "A member's own words.",
    ])
      assert.ok(!text.includes(secret), secret);

    // A content editor finds the pages they edit, and nothing else, though
    // every kind above matches the word.
    const edits = await find(word, editor.cookie);
    assert.deepEqual(
      edits.groups.map((entry) => entry.kind),
      ["pages"],
    );
    assert.equal(group(edits, "pages")?.hits.length, 5);
    assert.equal(group(edits, "pages")?.more, true);
    assert.ok(!hitIds(edits, "pages").includes(overlayId), "no overlays");
    // Nor does a person's email or an affiliate's code find them anything.
    assert.deepEqual((await find(member.email, editor.cookie)).groups, []);
    assert.deepEqual((await find(`${word}code`, editor.cookie)).groups, []);
    const edited = JSON.stringify(edits);
    for (const other of [
      member.email,
      `${word} letter`,
      `${word} mug`,
      `${word} real question`,
      `Buyer ${word}`,
    ])
      assert.ok(!edited.includes(other), other);
  } finally {
    await db
      .delete(schema.storeOrders)
      .where(inArray(schema.storeOrders.id, [orderId, sampleOrderId]));
    await db
      .delete(schema.affiliates)
      .where(eq(schema.affiliates.id, affiliateId));
    await db
      .delete(schema.affiliateGroups)
      .where(eq(schema.affiliateGroups.id, groupId));
    await db
      .delete(schema.communityPosts)
      .where(inArray(schema.communityPosts.id, [realPostId, samplePostId]));
    await db
      .delete(schema.communitySpaces)
      .where(eq(schema.communitySpaces.id, spaceId));
    await db
      .delete(schema.experiments)
      .where(eq(schema.experiments.id, ids.experiment));
    await db.delete(schema.forms).where(eq(schema.forms.id, ids.form));
    await db.delete(schema.courses).where(eq(schema.courses.id, ids.course));
    await db
      .delete(schema.storeProducts)
      .where(eq(schema.storeProducts.id, ids.product));
    await db
      .delete(schema.newsletterPosts)
      .where(eq(schema.newsletterPosts.id, ids.letter));
    await db
      .delete(schema.pages)
      .where(inArray(schema.pages.id, [...pageIds, overlayId]));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
