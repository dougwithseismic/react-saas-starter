/*
 * The site template's sample store (PRD 98, part A), on a database of its
 * own, since the samples go only into an empty store and only once: what
 * keeps them out, the site patch's dry run, the install with the template,
 * that a second install adds nothing, the Sample badge, and Remove sample
 * products, which deletes the unedited samples, keeps an edited one, and is
 * recorded in the audit log. Admins only. Then the payment plan and the
 * order bump two samples show (PRD 126): a new store comes with them, a
 * store that had the samples before gets them from the site patch on each
 * product that's still as it was added, an edited one is left alone, and a
 * second run changes nothing.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  type Cart,
  type CartChange,
  sampleCourse,
  templateStore,
} from "@repo/contracts";
import { asc, count, createDatabase, eq, inArray, schema } from "@repo/db";
import { migrateDatabase } from "@repo/db/migrate";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import {
  describeSitePatch,
  runSitePatch,
  sitePatchActor,
} from "../../src/modules/pages/template-patch.js";
import { createStoreSamples } from "../../src/modules/store/samples.js";
import { testIp } from "./client-ip.js";

/** A new database, migrated, or null when the test user can't make one. */
async function emptyDatabase(name: string) {
  const base = process.env.TEST_DATABASE_URL ?? "";
  const url = new URL(base);
  url.pathname = `/${name}`;
  const server = createDatabase(base);
  try {
    await server.pool.query(`CREATE DATABASE "${name}"`);
  } catch (error) {
    await server.pool.end();
    if ((error as { code?: string }).code === "42501") return null;
    throw error;
  }
  const drop = async () => {
    // A pool's end() resolves before its connections have closed (pg-pool
    // ends each client without waiting), so WITH (FORCE) straight after it
    // can kill one mid-close, and its "terminating connection" error lands
    // on a client nothing listens to. Wait for every connection to the
    // database to go; FORCE is only for one that never does.
    for (let tries = 0; tries < 100; tries++) {
      const { rows } = await server.pool.query<{ open: number }>(
        "select count(*)::int as open from pg_stat_activity where datname = $1",
        [name],
      );
      if (!rows[0]?.open) break;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    await server.pool.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await server.pool.end();
  };
  try {
    await migrateDatabase(
      url.toString(),
      fileURLToPath(
        new URL("../../../../packages/db/drizzle", import.meta.url),
      ),
    );
  } catch (error) {
    await drop();
    throw error;
  }
  return { url: url.toString(), drop };
}

test("the sample store: added with the template to an empty store, once, and removed but for what was edited", {
  skip: !process.env.TEST_DATABASE_URL,
}, async (t) => {
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const made = await emptyDatabase(`store_samples_${suffix}`);
  if (!made) return t.skip("the test database's user can't create databases");
  const env = readEnvironment({
    DATABASE_URL: made.url,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  try {
    const analytics = { capture() {}, identify() {}, async shutdown() {} };
    const auth = createAuth(db, env, analytics);
    const app = createApp(db, auth, env);
    const samples = createStoreSamples(db);
    const { products, categories } = templateStore;
    // With the sample bundle (PRD 93, part D1) and the sample course sold
    // alone (PRD 99, part C1), products too.
    const { bundles, courseProducts } = templateStore;
    const extras = [...bundles, ...courseProducts];
    const sampleIds = [...products, ...extras].map((product) => product.id);
    const hardback = "sample_product_fit_for_business_hardback";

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
          "x-forwarded-for": testIp(),
          ...(cookie ? { cookie } : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    }
    async function ok(response: Response) {
      assert.equal(response.status, 200, await response.clone().text());
      return response.json();
    }
    async function signup(name: string, role?: "admin" | "viewer") {
      const response = await auth.api.signUpEmail({
        body: {
          email: `${name}-${suffix}@example.com`,
          name,
          password: "correct-horse-battery-staple",
        },
        asResponse: true,
      });
      assert.equal(response.status, 200, await response.clone().text());
      const result = await response.json();
      const cookie = response.headers.get("set-cookie")?.split(";")[0];
      assert.ok(cookie);
      if (role) {
        await db
          .update(schema.user)
          .set({ role })
          .where(eq(schema.user.id, result.user.id));
        // Every admin write asks for a fresh sign-in; this one is fresh.
        await db
          .update(schema.session)
          .set({ passkeyVerifiedAt: new Date() })
          .where(eq(schema.session.userId, result.user.id));
      }
      return { cookie, id: result.user.id as string };
    }
    const tally = async () => {
      const [[p], [v], [c], [l]] = await Promise.all([
        db.select({ value: count() }).from(schema.storeProducts),
        db.select({ value: count() }).from(schema.storeVariants),
        db.select({ value: count() }).from(schema.storeCategories),
        db.select({ value: count() }).from(schema.storeProductCategories),
      ]);
      return {
        products: p?.value,
        variants: v?.value,
        categories: c?.value,
        links: l?.value,
      };
    };
    const audited = (action: string) =>
      db
        .select()
        .from(schema.auditLog)
        .where(eq(schema.auditLog.action, action));
    const patchStore = async (tx: unknown, write: boolean) => {
      const within = createStoreSamples(tx as typeof db);
      return within.describe(
        await within.install(sitePatchActor, { apply: write }),
        write,
      );
    };

    const admin = await signup("samples-admin", "admin");
    const viewer = await signup("samples-viewer", "viewer");
    const member = await signup("samples-member");

    // Only into an empty store: a product of the admin's keeps them out,
    // and so does a category.
    await db.insert(schema.storeProducts).values({
      id: `own_${suffix}`,
      slug: `own-${suffix}`,
      title: "Our own",
    });
    assert.deepEqual(await samples.install(sitePatchActor, { apply: false }), {
      added: null,
      reason: "the store already has products",
    });
    const blockedPatch = await runSitePatch(db, {
      apply: false,
      store: patchStore,
    });
    assert.equal(
      blockedPatch.store,
      "Store: no sample products added, because the store already has products.",
    );
    await db
      .delete(schema.storeProducts)
      .where(eq(schema.storeProducts.id, `own_${suffix}`));
    await db.insert(schema.storeCategories).values({
      id: `own_${suffix}`,
      slug: `own-${suffix}`,
      title: "Ours",
    });
    assert.deepEqual(await samples.install(sitePatchActor, { apply: false }), {
      added: null,
      reason: "the store already has categories",
    });
    await db
      .delete(schema.storeCategories)
      .where(eq(schema.storeCategories.id, `own_${suffix}`));

    // The site patch's dry run says, in one line, and writes nothing.
    const dry = await runSitePatch(db, { apply: false, store: patchStore });
    assert.equal(
      dry.store,
      "Store: adds 14 sample products in 5 categories. Admin → Store can remove them.",
    );
    const report = describeSitePatch(dry.actions, {
      apply: false,
      installed: dry.installed,
      store: dry.store,
    }).split("\n");
    assert.equal(report.at(-2), dry.store);
    assert.deepEqual(await tally(), {
      products: 0,
      variants: 0,
      categories: 0,
      links: 0,
    });
    assert.equal((await audited("store.samples_added")).length, 0);

    // Installing the template adds them, as the admin who installed it.
    assert.equal(
      (await call("POST", "/api/admin/pages/template", member.cookie)).status,
      403,
    );
    await ok(await call("POST", "/api/admin/pages/template", admin.cookie));
    const variantCount = [...products, ...extras].reduce(
      (sum, product) => sum + product.input.variants.length,
      0,
    );
    const linkCount = categories.reduce(
      (sum, category) => sum + category.input.productIds.length,
      0,
    );
    assert.deepEqual(await tally(), {
      products: 14,
      variants: variantCount,
      categories: 5,
      links: linkCount,
    });
    const rows = await db.select().from(schema.storeProducts);
    assert.deepEqual(rows.map((row) => row.id).sort(), [...sampleIds].sort());
    assert.ok(rows.every((row) => row.createdBy === admin.id));
    const [added, ...moreAdded] = await audited("store.samples_added");
    assert.equal(moreAdded.length, 0);
    assert.equal(added?.actorId, admin.id);
    // With the samples that came with a payment plan or an order bump.
    assert.deepEqual(added?.details, {
      products: 14,
      categories: 5,
      offers: [
        "sample_product_pricing_playbook",
        "sample_product_investor_update_templates",
      ],
    });
    // Guides keeps Fit for Business first.
    const guides = await db
      .select({ productId: schema.storeProductCategories.productId })
      .from(schema.storeProductCategories)
      .where(
        eq(schema.storeProductCategories.categoryId, "sample_category_guides"),
      )
      .orderBy(schema.storeProductCategories.position);
    assert.equal(guides[0]?.productId, "sample_product_fit_for_business");

    // The sample community, its events and poll, and the first newsletter
    // issue with its poll come with the template too, so /community and the
    // newsletter aren't empty; the community as the admin who installed it.
    const sampleActions = [
      "community.samples_added",
      "community.event_samples_added",
      "community.poll_sample_added",
      "newsletter.samples_added",
      "newsletter.poll_sample_added",
    ];
    const samplesAdded = async () =>
      Object.fromEntries(
        await Promise.all(
          sampleActions.map(
            async (action) => [action, (await audited(action)).length] as const,
          ),
        ),
      );
    assert.deepEqual(
      await samplesAdded(),
      Object.fromEntries(sampleActions.map((action) => [action, 1])),
    );
    const [spacesAdded] = await audited("community.samples_added");
    assert.equal(spacesAdded?.actorId, admin.id);
    const [{ value: spaceCount = 0 } = {}] = await db
      .select({ value: count() })
      .from(schema.communitySpaces);
    assert.ok(spaceCount > 0);

    // Once: installing again, or the site patch, adds nothing more.
    await ok(await call("POST", "/api/admin/pages/template", admin.cookie));
    assert.deepEqual(
      await samplesAdded(),
      Object.fromEntries(sampleActions.map((action) => [action, 1])),
    );
    const patched = await runSitePatch(db, { apply: true, store: patchStore });
    assert.equal(
      patched.store,
      "Store: no sample products added, because they were added before.",
    );
    assert.equal((await tally()).products, 14);
    assert.equal((await audited("store.samples_added")).length, 1);

    // The sample bundle holds the two guides and the sample course. A store
    // that had the samples before the bundle existed gets it from the site
    // patch, once.
    const bundleId = bundles[0]?.id as string;
    const bundleItems = () =>
      db
        .select()
        .from(schema.storeBundleItems)
        .where(eq(schema.storeBundleItems.bundleId, bundleId))
        .orderBy(schema.storeBundleItems.position);
    assert.deepEqual(
      (await bundleItems()).map((item) => item.productId ?? item.courseId),
      [
        "sample_product_fit_for_business",
        "sample_product_pricing_playbook",
        "sample_course_zero_to_one",
      ],
    );
    assert.deepEqual(await samples.addMissing(sitePatchActor), []);
    await db
      .delete(schema.storeProducts)
      .where(eq(schema.storeProducts.id, bundleId));
    assert.deepEqual(
      await samples.addMissing(sitePatchActor, { apply: false }),
      ["The Fit for Business bundle"],
    );
    const late = await runSitePatch(db, {
      apply: true,
      store: async (tx, write) => {
        const within = createStoreSamples(tx as unknown as typeof db);
        const result = await within.install(sitePatchActor, { apply: write });
        return within.describe(
          result,
          write,
          result.added
            ? []
            : await within.addMissing(sitePatchActor, { apply: write }),
        );
      },
    });
    assert.equal(
      late.store,
      "Store: no sample products added, because they were added before. Added the sample product The Fit for Business bundle.",
    );
    assert.equal((await bundleItems()).length, 3);
    assert.equal((await audited("store.product_created")).length, 1);
    assert.deepEqual(await samples.addMissing(sitePatchActor), []);
    const bundleRow = async () => {
      const [row] = await db
        .select({
          status: schema.storeProducts.status,
          publishedAt: schema.storeProducts.publishedAt,
        })
        .from(schema.storeProducts)
        .where(eq(schema.storeProducts.id, bundleId));
      return row;
    };
    // Everything it holds was an untouched sample: it went on sale.
    assert.equal((await bundleRow())?.status, "active");
    // A guide an admin made their own: the bundle comes as a draft, so it
    // isn't sold in it without them saying so.
    const guideId = "sample_product_pricing_playbook";
    const [guide] = await db
      .select({ title: schema.storeProducts.title })
      .from(schema.storeProducts)
      .where(eq(schema.storeProducts.id, guideId));
    const renameGuide = (title: string) =>
      db
        .update(schema.storeProducts)
        .set({ title })
        .where(eq(schema.storeProducts.id, guideId));
    await db
      .delete(schema.storeProducts)
      .where(eq(schema.storeProducts.id, bundleId));
    await renameGuide("Our pricing handbook");
    const asDraft = [
      "The Fit for Business bundle (as a draft, as some of what it holds was edited)",
    ];
    assert.deepEqual(
      await samples.addMissing(sitePatchActor, { apply: false }),
      asDraft,
    );
    assert.deepEqual(await samples.addMissing(sitePatchActor), asDraft);
    assert.deepEqual(await bundleRow(), { status: "draft", publishedAt: null });
    assert.equal((await bundleItems()).length, 3);
    // So is an edited sample course.
    await db
      .delete(schema.storeProducts)
      .where(eq(schema.storeProducts.id, bundleId));
    await renameGuide(guide?.title ?? "");
    await db
      .update(schema.courses)
      .set({ summary: "Our own course now." })
      .where(eq(schema.courses.id, "sample_course_zero_to_one"));
    assert.deepEqual(await samples.addMissing(sitePatchActor), asDraft);
    assert.equal((await bundleRow())?.status, "draft");
    // Back as the template has it, it goes on sale again.
    await db
      .delete(schema.storeProducts)
      .where(eq(schema.storeProducts.id, bundleId));
    await db
      .update(schema.courses)
      .set({ summary: sampleCourse.summary })
      .where(eq(schema.courses.id, "sample_course_zero_to_one"));
    assert.deepEqual(await samples.addMissing(sitePatchActor), [
      "The Fit for Business bundle",
    ]);
    assert.equal((await bundleRow())?.status, "active");

    // The sample course sold alone (PRD 99, part C1) comes with the
    // template, linked to the course; a store that had the samples before
    // gets it from the site patch the same way: on sale while the course
    // is the template's, as a draft once it's edited, and not at all
    // while another product sells the course.
    const courseProductId = courseProducts[0]?.id as string;
    const courseProduct = async () => {
      const [row] = await db
        .select({
          status: schema.storeProducts.status,
          kind: schema.storeProducts.kind,
          courseId: schema.storeProducts.courseId,
          price: schema.storeProducts.price,
        })
        .from(schema.storeProducts)
        .where(eq(schema.storeProducts.id, courseProductId));
      return row;
    };
    assert.deepEqual(await courseProduct(), {
      status: "active",
      kind: "course",
      courseId: "sample_course_zero_to_one",
      price: 2900,
    });
    const dropCourseProduct = () =>
      db
        .delete(schema.storeProducts)
        .where(eq(schema.storeProducts.id, courseProductId));
    await dropCourseProduct();
    assert.deepEqual(
      await samples.addMissing(sitePatchActor, { apply: false }),
      [sampleCourse.title],
    );
    assert.deepEqual(await samples.addMissing(sitePatchActor), [
      sampleCourse.title,
    ]);
    assert.equal((await courseProduct())?.status, "active");
    await dropCourseProduct();
    await db
      .update(schema.courses)
      .set({ summary: "Our own course now." })
      .where(eq(schema.courses.id, "sample_course_zero_to_one"));
    assert.deepEqual(await samples.addMissing(sitePatchActor), [
      `${sampleCourse.title} (as a draft, as the course was edited)`,
    ]);
    assert.equal((await courseProduct())?.status, "draft");
    await db
      .update(schema.courses)
      .set({ summary: sampleCourse.summary })
      .where(eq(schema.courses.id, "sample_course_zero_to_one"));
    // Another product sells it: nothing is added.
    await dropCourseProduct();
    await db.insert(schema.storeProducts).values({
      id: `own_course_${suffix}`,
      slug: `own-course-${suffix}`,
      title: "Our course",
      kind: "course",
      courseId: "sample_course_zero_to_one",
    });
    assert.deepEqual(await samples.addMissing(sitePatchActor), []);
    await db
      .delete(schema.storeProducts)
      .where(eq(schema.storeProducts.id, `own_course_${suffix}`));
    assert.deepEqual(await samples.addMissing(sitePatchActor), [
      sampleCourse.title,
    ]);
    assert.equal((await courseProduct())?.status, "active");

    // Admin → Store shows them as samples.
    const overview = await ok(
      await call("GET", "/api/admin/store", admin.cookie),
    );
    assert.deepEqual(overview.samples, { products: 14, categories: 5 });
    const listed = async () =>
      (await ok(await call("GET", "/api/admin/store/products", admin.cookie)))
        .items as { id: string; sample?: boolean }[];
    const badged = async () =>
      (await listed())
        .filter((item) => item.sample)
        .map((item) => item.id)
        .sort();
    assert.deepEqual(await badged(), [...sampleIds].sort());
    const categoryList = await ok(
      await call("GET", "/api/admin/store/categories", admin.cookie),
    );
    assert.ok(
      categoryList.categories.every(
        (category: { sample?: boolean }) => category.sample,
      ),
    );

    // Opening one and saving it unchanged leaves it a sample; changing it
    // makes it the admin's.
    const save = async (id: string, change: Record<string, unknown> = {}) => {
      const product = await ok(
        await call("GET", `/api/admin/store/products/${id}`, admin.cookie),
      );
      const { id: _id, createdAt, updatedAt, publishedAt, ...fields } = product;
      return ok(
        await call("PUT", `/api/admin/store/products/${id}`, admin.cookie, {
          ...fields,
          ...change,
          baseUpdatedAt: updatedAt,
        }),
      );
    };
    await save("sample_product_fit_for_business");
    assert.deepEqual(await badged(), [...sampleIds].sort());
    // So does one with the template's order bump, or its payment plan.
    await save("sample_product_pricing_playbook");
    await save("sample_product_investor_update_templates");
    assert.deepEqual(await badged(), [...sampleIds].sort());
    await save(hardback, { title: "Fit for Business, signed hardback" });
    assert.deepEqual(
      await badged(),
      sampleIds.filter((id) => id !== hardback).sort(),
    );
    // Guides and Desk hold it, and Merch holds Desk: theirs now too.
    const afterEdit = await ok(
      await call("GET", "/api/admin/store", admin.cookie),
    );
    assert.deepEqual(afterEdit.samples, { products: 13, categories: 2 });

    // Removing them: admins only.
    assert.equal(
      (await call("DELETE", "/api/admin/store/samples")).status,
      401,
    );
    for (const who of [member, viewer])
      assert.equal(
        (await call("DELETE", "/api/admin/store/samples", who.cookie)).status,
        403,
      );
    assert.equal((await tally()).products, 14);
    const removed = await ok(
      await call("DELETE", "/api/admin/store/samples", admin.cookie),
    );
    const expected = {
      removed: { products: 13, categories: 2 },
      kept: { products: 1, categories: 3 },
    };
    assert.deepEqual(removed, expected);
    const [entry, ...moreEntries] = await audited("store.samples_removed");
    assert.equal(moreEntries.length, 0);
    assert.equal(entry?.actorId, admin.id);
    assert.deepEqual(entry?.details, expected);

    // The edited hardback stays, in its categories, without the badge.
    assert.deepEqual(
      (await db.select().from(schema.storeProducts)).map((row) => row.id),
      [hardback],
    );
    assert.deepEqual(
      (
        await db
          .select({ id: schema.storeCategories.id })
          .from(schema.storeCategories)
      )
        .map((row) => row.id)
        .sort(),
      [
        "sample_category_desk",
        "sample_category_guides",
        "sample_category_merch",
      ],
    );
    const hardbackLinks = await db
      .select({ categoryId: schema.storeProductCategories.categoryId })
      .from(schema.storeProductCategories)
      .where(inArray(schema.storeProductCategories.productId, [hardback]));
    assert.equal(hardbackLinks.length, 2);
    assert.deepEqual(await badged(), []);
    assert.equal((await listed()).length, 1);
    const emptied = await ok(
      await call("GET", "/api/admin/store", admin.cookie),
    );
    assert.deepEqual(emptied.samples, { products: 0, categories: 0 });

    // Again removes nothing; and they never come back on their own.
    assert.deepEqual(
      await ok(await call("DELETE", "/api/admin/store/samples", admin.cookie)),
      { removed: { products: 0, categories: 0 }, kept: expected.kept },
    );
    await db.delete(schema.storeProducts);
    await db.delete(schema.storeCategories);
    assert.deepEqual(await samples.install(sitePatchActor, { apply: false }), {
      added: null,
      reason: "they were added before",
    });
  } finally {
    await pool.end();
    await made.drop();
  }
});

// --- The payment plan and the order bump two samples show (PRD 126) --------

const playbook = "sample_product_pricing_playbook";
const templates = "sample_product_investor_update_templates";
const manual = "sample_product_retention_field_manual";
const bumpText =
  "Add The Retention Field Manual: why customers leave, and what to do before they do";
const none = {
  bumpProductId: null,
  bumpPrice: null,
  bumpText: "",
  instalments: null,
  instalmentPrice: null,
};
const withBump = {
  ...none,
  bumpProductId: manual,
  bumpPrice: 1200,
  bumpText,
};
const withPlan = { ...none, instalments: 3, instalmentPrice: 300 };
const before =
  "Store: no sample products added, because they were added before.";
const plan =
  "the sample product Investor Update Templates a payment plan of 3 monthly payments.";
const bump = `the sample product The Pricing Playbook an order bump offering The Retention Field Manual.`;
const planLeft = (reason: string) =>
  `Left the sample product Investor Update Templates without a payment plan of 3 monthly payments, because ${reason}.`;
const bumpLeft = (reason: string) =>
  `Left the sample product The Pricing Playbook without an order bump offering The Retention Field Manual, because ${reason}.`;

/** A store of its own, without Stripe's keys, as production has none. */
async function offersStore(name: string) {
  const made = await emptyDatabase(name);
  if (!made) return null;
  const env = readEnvironment({
    DATABASE_URL: made.url,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  type Db = typeof db;
  /** The store's step as site-patch.ts runs it, and its line. */
  const patch = async (apply: boolean, within: Db = db) =>
    (
      await runSitePatch(within, {
        apply,
        store: async (tx, write) => {
          const samples = createStoreSamples(tx as unknown as Db);
          const result = await samples.install(sitePatchActor, {
            apply: write,
          });
          return samples.describe(
            result,
            write,
            result.added
              ? []
              : await samples.addMissing(sitePatchActor, { apply: write }),
            result.added
              ? []
              : await samples.addOffers(sitePatchActor, { apply: write }),
          );
        },
      })
    ).store;
  const productRows = (within: Db = db) =>
    within
      .select()
      .from(schema.storeProducts)
      .orderBy(asc(schema.storeProducts.id));
  const offersOf = async (id: string, within: Db = db) => {
    const [row] = await within
      .select({
        bumpProductId: schema.storeProducts.bumpProductId,
        bumpPrice: schema.storeProducts.bumpPrice,
        bumpText: schema.storeProducts.bumpText,
        instalments: schema.storeProducts.instalments,
        instalmentPrice: schema.storeProducts.instalmentPrice,
      })
      .from(schema.storeProducts)
      .where(eq(schema.storeProducts.id, id));
    return row;
  };
  /** The audit entries of the samples the patch gave theirs. */
  const given = () =>
    db
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.action, "store.sample_offers_added"))
      .orderBy(asc(schema.auditLog.targetId));
  const set = (
    id: string,
    values: Partial<typeof schema.storeProducts.$inferInsert>,
    within: Db = db,
  ) =>
    within
      .update(schema.storeProducts)
      .set(values)
      .where(eq(schema.storeProducts.id, id));
  /** Runs `scenario` in a transaction that's rolled back. */
  const undone = async (scenario: (tx: Db) => Promise<void>) => {
    const stop = new Error("undo");
    await db
      .transaction(async (tx) => {
        await scenario(tx as unknown as Db);
        throw stop;
      })
      .catch((error) => {
        if (error !== stop) throw error;
      });
  };
  return {
    env,
    db,
    patch,
    productRows,
    offersOf,
    given,
    set,
    undone,
    async close() {
      await pool.end();
      await made.drop();
    },
  };
}

test("a new store's samples come with a payment plan and an order bump, shown without Stripe's keys", {
  skip: !process.env.TEST_DATABASE_URL,
}, async (t) => {
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const store = await offersStore(`store_offers_new_${suffix}`);
  if (!store) return t.skip("the test database's user can't create databases");
  const { env, db, patch, offersOf, given } = store;
  try {
    const analytics = { capture() {}, identify() {}, async shutdown() {} };
    const app = createApp(db, createAuth(db, env, analytics), env);
    const samples = createStoreSamples(db);
    const call = (
      method: string,
      path: string,
      cookie?: string,
      body?: unknown,
    ) =>
      app.request(path, {
        method,
        headers: {
          "content-type": "application/json",
          origin: env.APP_ORIGIN,
          "x-forwarded-for": testIp(),
          ...(cookie ? { cookie } : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    async function ok<T>(response: Response) {
      assert.equal(response.status, 200, await response.clone().text());
      return response.json() as Promise<T>;
    }

    // A store that never had the samples has nothing to give them to.
    assert.deepEqual(await samples.addOffers(sitePatchActor), []);

    // The site patch on a new site: the samples, two of them with theirs.
    // (No sample course here, so the bundle holds the two guides and the
    // course isn't sold alone: 13 products.)
    assert.equal(
      await patch(true),
      "Store: added 13 sample products in 5 categories. Admin → Store can remove them.",
    );
    assert.deepEqual(await offersOf(playbook), withBump);
    assert.deepEqual(await offersOf(templates), withPlan);
    assert.deepEqual(await offersOf(manual), none);
    const [installed] = await db
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.action, "store.samples_added"));
    assert.deepEqual(installed?.details, {
      products: 13,
      categories: 5,
      offers: [playbook, templates],
    });
    // Samples, all of them, and nothing for the patch to give: not on the
    // next run, and not after an admin takes one off.
    const untouched = await samples.untouched();
    assert.equal(untouched.products.size, 13);
    assert.equal(untouched.categories.size, 5);
    assert.deepEqual(
      await samples.addOffers(sitePatchActor, { apply: false }),
      [],
    );
    assert.equal(await patch(true), before);
    assert.equal((await given()).length, 0);

    // What a visitor gets without Stripe's keys. The plan comes with the
    // product's page.
    const page = await ok<{
      store: {
        checkout: boolean;
        checkoutPreview: boolean;
        product: { instalments?: unknown };
      };
    }>(
      await call("GET", "/api/pages?path=/products/investor-update-templates"),
    );
    assert.equal(page.store.checkout, false);
    assert.equal(page.store.checkoutPreview, true);
    assert.deepEqual(page.store.product.instalments, {
      payments: 3,
      price: 300,
    });
    // The bump comes with a cart that has The Pricing Playbook in it, whose
    // checkout is the labelled preview, and ticks in at its bump price.
    const first = await call("POST", "/api/store/cart/items", undefined, {
      variantId: "sample_variant_pricing_playbook_1",
      quantity: 1,
    });
    const visitor = (first.headers.get("set-cookie") ?? "").match(
      /store_cart=([^;]*)/,
    )?.[1];
    assert.ok(visitor);
    const { cart } = await ok<CartChange>(first);
    assert.equal(cart.checkout, false);
    assert.equal(cart.checkoutPreview, true);
    assert.deepEqual(cart.bump, {
      variantId: "sample_variant_retention_field_manual_1",
      productId: manual,
      title: "The Retention Field Manual",
      image: "/site/store/retention-field-manual-cover.webp",
      kind: "digital",
      price: 1200,
      regularPrice: 1900,
      text: bumpText,
      added: false,
    });
    assert.equal(cart.instalments ?? null, null);
    const ticked = await ok<Cart>(
      await call("PUT", "/api/store/cart/bump", `store_cart=${visitor}`, {
        added: true,
      }),
    );
    assert.equal(ticked.subtotal, 1900 + 1200);
    assert.equal(ticked.bump?.added, true);
    // The plan is offered to a cart that's its product alone.
    const second = await call("POST", "/api/store/cart/items", undefined, {
      variantId: "sample_variant_investor_update_templates_1",
      quantity: 1,
    });
    const alone = (await ok<CartChange>(second)).cart;
    assert.deepEqual(alone.instalments, {
      payments: 3,
      price: 300,
      total: 900,
      chosen: false,
    });
    assert.equal(alone.bump ?? null, null);
    // Choosing it saves the choice, though nothing can be paid for here.
    const planCart = (second.headers.get("set-cookie") ?? "").match(
      /store_cart=([^;]*)/,
    )?.[1];
    assert.ok(planCart);
    const chosen = await ok<Cart>(
      await call(
        "PUT",
        "/api/store/cart/instalments",
        `store_cart=${planCart}`,
        {
          chosen: true,
        },
      ),
    );
    assert.equal(chosen.instalments?.chosen, true);
    assert.equal(chosen.checkout, false);

    // An admin who takes the plan off keeps it off: the product is theirs
    // now, and the patch doesn't put it back.
    await store.set(templates, { instalments: null, instalmentPrice: null });
    assert.equal(await patch(true), before);
    assert.deepEqual(await offersOf(templates), none);
    assert.ok(!(await samples.untouched()).products.has(templates));
    assert.equal((await given()).length, 0);
  } finally {
    await store.close();
  }
});

test("a store that had the samples before gets the payment plan and the order bump from the site patch: as added only, never over an edit, and once", {
  skip: !process.env.TEST_DATABASE_URL,
}, async (t) => {
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const store = await offersStore(`store_offers_old_${suffix}`);
  if (!store) return t.skip("the test database's user can't create databases");
  const { db, patch, productRows, offersOf, given, set, undone } = store;
  try {
    const samples = createStoreSamples(db);
    const bundle = "sample_product_fit_for_business_bundle";
    const original = templateStore.products.find(
      (product) => product.id === templates,
    );
    assert.ok(original);

    // The samples as a site got them before PRD 126's: the same catalogue,
    // none with a plan or a bump, and an audit entry that lists none.
    const earlier = {
      ...templateStore,
      products: templateStore.products.map((product) => ({
        ...product,
        input: { ...product.input, bump: null, instalments: null },
      })),
    };
    assert.deepEqual(
      (await createStoreSamples(db, earlier).install(sitePatchActor)).added,
      { products: 13, categories: 5 },
    );
    const [installed] = await db
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.action, "store.samples_added"));
    assert.deepEqual(installed?.details, { products: 13, categories: 5 });
    for (const row of await productRows())
      assert.deepEqual(await offersOf(row.id), none, row.id);
    // Still samples, each of them, though the template has moved on.
    const untouched = await samples.untouched();
    assert.equal(untouched.products.size, 13);
    assert.equal(untouched.categories.size, 5);

    // The dry run says what it would give, and writes nothing.
    let rows = await productRows();
    assert.equal(await patch(false), `${before} Gives ${bump} Gives ${plan}`);
    assert.deepEqual(await productRows(), rows);
    assert.equal((await given()).length, 0);

    // --- Never over an edit ------------------------------------------------
    // An edited product is left as it is, and the report says why.
    await set(templates, { description: "Our own templates." });
    await set(playbook, { price: 2500 });
    rows = await productRows();
    const leftBoth = `${before} ${bumpLeft("it was edited")} ${planLeft("it was edited")}`;
    assert.equal(await patch(false), leftBoth);
    assert.equal(await patch(true), leftBoth);
    assert.deepEqual(await productRows(), rows);
    assert.equal((await given()).length, 0);

    // A bump of the admin's own stays theirs.
    const theirs = {
      ...none,
      bumpProductId: "sample_product_launch_week_checklist",
      bumpPrice: 500,
      bumpText: "Add the checklist",
    };
    await set(playbook, { price: 1900, ...theirs });
    assert.equal(await patch(true), leftBoth);
    assert.deepEqual(await offersOf(playbook), theirs);

    // The product the bump offers edited: the playbook isn't pointed at
    // something its owner changed.
    await set(playbook, none);
    await set(manual, { price: 1000 });
    rows = await productRows();
    assert.equal(
      await patch(true),
      `${before} ${bumpLeft("The Retention Field Manual was edited")} ${planLeft("it was edited")}`,
    );
    assert.deepEqual(await productRows(), rows);
    await set(manual, { price: 1900 });

    // Taken out of its category, a product is the admin's too.
    await undone(async (tx) => {
      await tx
        .delete(schema.storeProductCategories)
        .where(eq(schema.storeProductCategories.productId, playbook));
      assert.equal(await patch(true, tx), leftBoth);
      assert.deepEqual(await offersOf(playbook, tx), none);
    });

    // The product the bump offers deleted: nothing to give, nothing said.
    await undone(async (tx) => {
      await tx
        .delete(schema.storeProducts)
        .where(eq(schema.storeProducts.id, manual));
      assert.equal(
        await patch(true, tx),
        `${before} ${planLeft("it was edited")}`,
      );
      assert.deepEqual(await offersOf(playbook, tx), none);
    });

    // Once the samples were removed, the patch gives nothing.
    await undone(async (tx) => {
      await tx.insert(schema.auditLog).values({
        id: crypto.randomUUID(),
        ...sitePatchActor,
        action: "store.samples_removed",
        targetType: null,
      });
      assert.deepEqual(
        await createStoreSamples(tx).addOffers(sitePatchActor),
        [],
      );
      assert.deepEqual(await offersOf(playbook, tx), none);
    });
    assert.equal((await given()).length, 0);

    // --- As it was added: given, and recorded ------------------------------
    // An edit elsewhere doesn't hold it back: the bundle that holds the
    // playbook is the admin's own now, and the plan's product still edited.
    await set(bundle, { price: 4500 });
    rows = await productRows();
    assert.equal(
      await patch(true),
      `${before} Gave ${bump} ${planLeft("it was edited")}`,
    );
    assert.deepEqual(await offersOf(playbook), withBump);
    // Only that row changed, and only in what it offers and when it was
    // saved (so an editor holding the old copy reloads).
    for (const [index, row] of (await productRows()).entries()) {
      const was = rows[index];
      assert.ok(was);
      if (row.id !== playbook) {
        assert.deepEqual(row, was, row.id);
        continue;
      }
      assert.ok(row.updatedAt > was.updatedAt);
      assert.deepEqual({ ...row, ...none, updatedAt: was.updatedAt }, was);
    }
    // Back as it was added, the other gets its plan on the next run.
    await set(templates, { description: original.input.description });
    assert.equal(await patch(false), `${before} Gives ${plan}`);
    assert.deepEqual(await offersOf(templates), none);
    assert.equal(await patch(true), `${before} Gave ${plan}`);
    assert.deepEqual(await offersOf(templates), withPlan);
    assert.deepEqual(
      (await given()).map((entry) => [
        entry.actorId,
        entry.actorEmail,
        entry.targetType,
        entry.targetId,
        entry.details,
      ]),
      [
        [
          "site-patch",
          "Site patch",
          "product",
          templates,
          {
            sample: true,
            sitePatch: true,
            instalments: { payments: 3, price: 300 },
          },
        ],
        [
          "site-patch",
          "Site patch",
          "product",
          playbook,
          {
            sample: true,
            sitePatch: true,
            bump: { productId: manual, price: 1200, text: bumpText },
          },
        ],
      ],
    );
    // Samples as the template has them now (but for the bundle's price,
    // which keeps what it holds).
    assert.ok((await samples.untouched()).products.has(templates));
    await set(bundle, { price: 3900 });
    assert.equal((await samples.untouched()).products.size, 13);
    assert.equal((await samples.untouched()).categories.size, 5);

    // --- Once ---------------------------------------------------------------
    // A second run changes nothing, and says nothing more.
    rows = await productRows();
    assert.equal(await patch(false), before);
    assert.equal(await patch(true), before);
    assert.deepEqual(await productRows(), rows);
    assert.equal((await given()).length, 2);

    // An admin who takes them off keeps them off: the products are theirs
    // now, and the patch never puts them back.
    await set(templates, none);
    await set(playbook, none);
    rows = await productRows();
    assert.equal(await patch(true), before);
    assert.deepEqual(await productRows(), rows);
    const kept = await samples.untouched();
    assert.ok(!kept.products.has(templates));
    assert.ok(!kept.products.has(playbook));
    assert.equal((await given()).length, 2);
  } finally {
    await store.close();
  }
});
