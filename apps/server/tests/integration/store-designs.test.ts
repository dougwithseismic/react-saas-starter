import assert from "node:assert/strict";
import test from "node:test";
import { storePageSlugs } from "@repo/contracts";
import { and, createDatabase, eq, inArray, like, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { hiddenInDemo } from "../../src/lib/demo-privacy.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { testIp } from "./client-ip.js";

/*
 * Product and category designs (PRD 156, part A2), against a database:
 * the Product and Category pages are each kind's first design and default;
 * a product or category that chose a design is drawn with it at
 * /products/<slug> or /shop/<slug>, the rest (and /shop) with the default;
 * a draft design or a deleted one falls back to the default. Setting the
 * default (never a draft), deleting (never the default or the first,
 * naming what moves), a delete waiting for a choice in progress, a design
 * of one kind refused for the other, Admin → Pages sending you to
 * Designs; the sitemap listing what's on its own published design while
 * the default isn't live; the demo viewer reading with titles hidden, a
 * content editor and a member not at all; and each change in the audit
 * log.
 */

// biome-ignore lint/suspicious/noExplicitAny: a test's loose read of JSON
type Json = Record<string, any>;

test("product and category designs: made, chosen, default, deleted", {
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
  const productIds: string[] = [];
  const categoryIds: string[] = [];
  const pageIds: string[] = [];
  const experimentIds: string[] = [];
  const installed: string[] = [];
  // The site's settings before this test, put back exactly after it: no
  // row if there was none, as later tests may count on.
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
  async function drawnWith(path: string) {
    const shown = await ok(
      await call("GET", `/api/pages?path=${encodeURIComponent(path)}`),
    );
    return shown.page.slug as string;
  }
  /** Until a statement in this database waits on a lock. */
  async function someoneWaits() {
    for (let tries = 0; tries < 250; tries++) {
      const { rows } = await pool.query<{ n: number }>(
        "select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'",
      );
      if ((rows[0]?.n ?? 0) > 0) return;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw new Error("Nothing waited on a lock");
  }
  const productDesigns = "/api/admin/store/product-designs";
  const categoryDesigns = "/api/admin/store/category-designs";
  const productDesign = (id: string) =>
    `/api/admin/store/products/${id}/design`;
  const categoryDesign = (id: string) =>
    `/api/admin/store/categories/${id}/design`;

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

    // The store's pages, from the template when this database hasn't them.
    const storePages = () =>
      db
        .select()
        .from(schema.pages)
        .where(
          inArray(schema.pages.slug, Object.values(storePageSlugs) as string[]),
        );
    const before = await storePages();
    await ok(await call("POST", "/api/admin/store/pages", admin.cookie));
    const after = await storePages();
    installed.push(
      ...after
        .filter((row) => !before.some((had) => had.id === row.id))
        .map((row) => row.id),
    );
    const productPage = after.find(
      (row) => row.slug === storePageSlugs.product,
    );
    const categoryPage = after.find(
      (row) => row.slug === storePageSlugs.category,
    );
    assert.ok(productPage?.publishedAt, "the Product page is published");
    assert.ok(categoryPage?.publishedAt, "the Category page is published");

    // Two products on sale and a category with them.
    const product = async (name: string) => {
      const slug = `${name}-${suffix}`;
      const made = await ok(
        await call("POST", "/api/admin/store/products", admin.cookie, {
          title: `${name} ${suffix}`,
          slug,
        }),
        201,
      );
      productIds.push(made.id);
      const saved = await ok(
        await call(
          "PUT",
          `/api/admin/store/products/${made.id}`,
          admin.cookie,
          {
            title: `${name} ${suffix}`,
            slug,
            status: "active",
            media: [{ src: "/media/tee.webp", alt: "A tee" }],
            price: 2500,
          },
        ),
      );
      return saved as Json;
    };
    const tee = await product("tee");
    const cap = await product("cap");
    assert.equal(tee.designId, null, "a product starts on the default");
    const category = await ok(
      await call("POST", "/api/admin/store/categories", admin.cookie, {
        title: `Tops ${suffix}`,
        slug: `tops-${suffix}`,
        productIds: [tee.id, cap.id],
      }),
      201,
    );
    categoryIds.push(category.id);
    assert.equal(category.designId, null);

    /* Who can ------------------------------------------------------------- */

    for (const path of [productDesigns, categoryDesigns]) {
      assert.equal((await call("GET", path)).status, 401);
      assert.equal((await call("GET", path, member.cookie)).status, 403);
      assert.equal((await call("GET", path, editor.cookie)).status, 403);
      assert.equal(
        (await call("POST", path, editor.cookie, { title: "x" })).status,
        403,
      );
    }
    for (const [method, path, body] of [
      ["POST", productDesigns, { title: "x" }],
      ["POST", `${productDesigns}/${productPage.id}/duplicate`, undefined],
      ["PATCH", `${productDesigns}/${productPage.id}`, { title: "x" }],
      ["PUT", `${productDesigns}/${productPage.id}/default`, undefined],
      ["DELETE", `${productDesigns}/${productPage.id}`, undefined],
      ["PUT", productDesign(tee.id), { designId: productPage.id }],
      ["PUT", categoryDesign(category.id), { designId: categoryPage.id }],
      ["POST", categoryDesigns, { title: "x" }],
    ] as const)
      assert.equal(
        (await call(method, path, viewer.cookie, body)).status,
        403,
        `${method} ${path} as the demo viewer`,
      );

    /* The lists ----------------------------------------------------------- */

    let products = await ok(await call("GET", productDesigns, admin.cookie));
    assert.equal(products.designs[0].id, productPage.id, "Product page first");
    assert.equal(products.designs[0].isDefault, true, "and the default");
    assert.ok(products.following >= 2, "products without one follow it");
    assert.deepEqual(products.starters, []);
    let categories = await ok(await call("GET", categoryDesigns, admin.cookie));
    assert.equal(categories.designs[0].id, categoryPage.id);
    assert.equal(categories.designs[0].isDefault, true);
    assert.equal(
      await drawnWith(`/products/${tee.slug}`),
      storePageSlugs.product,
    );
    assert.equal(
      await drawnWith(`/shop/${category.slug}`),
      storePageSlugs.category,
    );
    assert.equal(await drawnWith("/shop"), storePageSlugs.category);

    /* Made, chosen, drawn ------------------------------------------------- */

    const big = await ok(
      await call("POST", productDesigns, admin.cookie, {
        title: `Big photo ${suffix}`,
      }),
    );
    pageIds.push(big.id);
    assert.equal(big.slug, `store/product/big-photo-${suffix}`);
    const [bigRow] = await db
      .select()
      .from(schema.pages)
      .where(eq(schema.pages.id, big.id));
    assert.ok(bigRow?.publishedAt, "a new design is published");
    assert.deepEqual(
      bigRow?.content,
      productPage.content,
      "it starts as the default's draft",
    );
    const grid = await ok(
      await call("POST", categoryDesigns, admin.cookie, {
        title: `Grid ${suffix}`,
      }),
    );
    pageIds.push(grid.id);
    assert.equal(grid.slug, `store/category/grid-${suffix}`);

    assert.deepEqual(
      await ok(
        await call("PUT", productDesign(tee.id), admin.cookie, {
          designId: big.id,
        }),
      ),
      { designId: big.id },
    );
    assert.equal(await drawnWith(`/products/${tee.slug}`), big.slug);
    assert.equal(
      await drawnWith(`/products/${cap.slug}`),
      storePageSlugs.product,
      "the others show the default",
    );
    const [teeRow] = await db
      .select({ designId: schema.storeProducts.designId })
      .from(schema.storeProducts)
      .where(eq(schema.storeProducts.id, tee.id));
    assert.equal(teeRow?.designId, big.id);
    // A product in a test of the Product page's own (PRD 93, part D2) is
    // drawn with the Product page until the test ends, so the test keeps
    // the page it's of.
    const testId = `exp_designs_${suffix}`;
    await db.insert(schema.experiments).values({
      id: testId,
      name: `Tee test ${suffix}`,
      kind: "page",
      status: "running",
      allocation: "split",
      goal: {},
      pageId: productPage.id,
      productId: tee.id,
    });
    experimentIds.push(testId);
    assert.equal(
      await drawnWith(`/products/${tee.slug}`),
      storePageSlugs.product,
      "a product in its own page test shows the tested page",
    );
    const adminTee = `/api/admin/store/products/${tee.id}`;
    assert.equal(
      (await ok(await call("GET", adminTee, admin.cookie))).inPageTest,
      true,
      "its editor says why",
    );
    await db
      .update(schema.experiments)
      .set({ status: "completed" })
      .where(eq(schema.experiments.id, testId));
    assert.equal(await drawnWith(`/products/${tee.slug}`), big.slug);
    assert.equal(
      (await ok(await call("GET", adminTee, admin.cookie))).inPageTest,
      false,
    );
    // The Product page chosen by name is the default: a template reset
    // that puts it back as a new page has no choice of it to clear.
    assert.deepEqual(
      await ok(
        await call("PUT", productDesign(cap.id), admin.cookie, {
          designId: productPage.id,
        }),
      ),
      { designId: null },
    );
    // A product sold from a page of its own has no product page to design.
    await db
      .update(schema.storeProducts)
      .set({ kind: "ticket" })
      .where(eq(schema.storeProducts.id, cap.id));
    assert.match(
      await refused(
        await call("PUT", productDesign(cap.id), admin.cookie, {
          designId: big.id,
        }),
        404,
      ),
      /doesn't exist/,
    );
    await db
      .update(schema.storeProducts)
      .set({ kind: "physical" })
      .where(eq(schema.storeProducts.id, cap.id));
    // The product's editor reads its design.
    const read = await ok(
      await call("GET", `/api/admin/store/products/${tee.id}`, admin.cookie),
    );
    assert.equal(read.designId, big.id);

    await ok(
      await call("PUT", categoryDesign(category.id), admin.cookie, {
        designId: grid.id,
      }),
    );
    assert.equal(await drawnWith(`/shop/${category.slug}`), grid.slug);
    assert.equal(
      await drawnWith("/shop"),
      storePageSlugs.category,
      "the shop's own page is the default's",
    );

    // A design of one kind isn't the other's, nor is any other page.
    assert.match(
      await refused(
        await call("PUT", categoryDesign(category.id), admin.cookie, {
          designId: big.id,
        }),
        400,
      ),
      /doesn't exist/,
    );
    assert.equal(
      (
        await call("PUT", productDesign(cap.id), admin.cookie, {
          designId: categoryPage.id,
        })
      ).status,
      400,
    );
    assert.match(
      await refused(
        await call("PUT", productDesign(`nope-${suffix}`), admin.cookie, {
          designId: null,
        }),
        404,
      ),
      /product/,
    );

    // The list says who chose what; the demo viewer reads the titles hidden.
    products = await ok(await call("GET", productDesigns, admin.cookie));
    const listed = (list: Json, id: string) =>
      list.designs.find((design: Json) => design.id === id);
    assert.deepEqual(
      listed(products, big.id).products.map((each: Json) => each.title),
      [tee.title],
    );
    assert.equal(listed(products, big.id).products[0].status, "active");
    assert.equal(listed(products, big.id).uses, 1);
    const viewed = await ok(await call("GET", productDesigns, viewer.cookie));
    assert.deepEqual(
      listed(viewed, big.id).products.map((each: Json) => each.title),
      [hiddenInDemo],
    );

    /* The sitemap, by the design each is drawn with ----------------------- */

    // The Product and Category pages unpublished, and no named defaults:
    // what's on its own published design still has a page, so it's
    // listed; what's on a default, and /shop, answer 404 and aren't.
    for (const id of [productPage.id, categoryPage.id])
      await ok(
        await call("POST", `/api/admin/pages/${id}/unpublish`, admin.cookie),
      );
    try {
      const sitemap = await (await call("GET", "/sitemap.xml")).text();
      assert.match(sitemap, new RegExp(`/products/${tee.slug}<`));
      assert.doesNotMatch(sitemap, new RegExp(`/products/${cap.slug}<`));
      assert.match(sitemap, new RegExp(`/shop/${category.slug}<`));
      assert.doesNotMatch(sitemap, /\/shop</);
    } finally {
      for (const id of [productPage.id, categoryPage.id])
        await ok(
          await call("POST", `/api/admin/pages/${id}/publish`, admin.cookie),
        );
    }

    /* Design page SEO and access flags ------------------------------------ */

    const foundPaths = async (q: string) =>
      (
        await ok(
          await call("GET", `/api/site/search?q=${encodeURIComponent(q)}`),
        )
      ).results.map((result: Json) => result.path) as string[];
    const sitemapText = async () => (await call("GET", "/sitemap.xml")).text();
    const saveDesign = async (pageId: string, body: Json) => {
      await ok(
        await call("PATCH", `/api/admin/pages/${pageId}`, admin.cookie, body),
      );
      await ok(
        await call("POST", `/api/admin/pages/${pageId}/publish`, admin.cookie),
      );
    };
    await saveDesign(big.id, { noindex: true });
    await saveDesign(grid.id, { inSiteSearch: false });
    try {
      const xml = await sitemapText();
      assert.doesNotMatch(xml, new RegExp(`/products/${tee.slug}<`));
      assert.match(xml, new RegExp(`/products/${cap.slug}<`));
      const servedTee = await ok(
        await call("GET", `/api/pages?path=/products/${tee.slug}`),
      );
      assert.equal(servedTee.page.noindex, true);
      assert.ok(
        !(await foundPaths(`prints ${suffix}`)).includes(
          `/shop/${category.slug}`,
        ),
        "category on leave-out-of-search design stays out of site search",
      );
      assert.match(xml, new RegExp(`/shop/${category.slug}<`));

      await saveDesign(big.id, { noindex: false, inSiteSearch: false });
      assert.ok(
        !(await foundPaths(`tee ${suffix}`)).includes(`/products/${tee.slug}`),
        "product on leave-out-of-search design stays out of site search",
      );
      assert.ok(
        (await foundPaths(`cap ${suffix}`)).includes(`/products/${cap.slug}`),
      );

      await saveDesign(big.id, { noindex: false, inSiteSearch: true });
      const password = `store-pass-${suffix}`;
      await ok(
        await call("PUT", `/api/admin/pages/${big.id}/password`, admin.cookie, {
          password,
        }),
      );
      try {
        assert.doesNotMatch(
          await sitemapText(),
          new RegExp(`/products/${tee.slug}<`),
        );
        assert.ok(
          !(await foundPaths(`tee ${suffix}`)).includes(
            `/products/${tee.slug}`,
          ),
        );
        const locked = await ok(
          await call("GET", `/api/pages?path=/products/${tee.slug}`),
        );
        assert.equal(locked.locked, true);
        assert.equal(locked.store, undefined);
        const unlocked = await call("POST", "/api/pages/unlock", undefined, {
          path: `/products/${tee.slug}`,
          password,
        });
        assert.equal(unlocked.status, 204);
        const passCookie = unlocked.headers.get("set-cookie")?.split(";")[0];
        assert.ok(passCookie);
        const opened = await ok(
          await call(
            "GET",
            `/api/pages?path=/products/${tee.slug}`,
            passCookie,
          ),
        );
        assert.equal(opened.locked, undefined);
        assert.equal(opened.store?.product?.slug, tee.slug);
      } finally {
        await ok(
          await call(
            "PUT",
            `/api/admin/pages/${big.id}/password`,
            admin.cookie,
            { password: null },
          ),
        );
      }
    } finally {
      await saveDesign(big.id, { noindex: false, inSiteSearch: true });
      await saveDesign(grid.id, { noindex: false, inSiteSearch: true });
    }

    /* A draft falls back -------------------------------------------------- */

    await ok(
      await call("POST", `/api/admin/pages/${big.id}/unpublish`, admin.cookie),
    );
    assert.equal(
      await drawnWith(`/products/${tee.slug}`),
      storePageSlugs.product,
      "a draft design's products show the default",
    );
    assert.match(
      await refused(
        await call("PUT", `${productDesigns}/${big.id}/default`, admin.cookie),
        400,
      ),
      /draft/,
    );
    await ok(
      await call("POST", `/api/admin/pages/${big.id}/publish`, admin.cookie),
    );
    assert.equal(await drawnWith(`/products/${tee.slug}`), big.slug);

    /* Rename, duplicate, the default -------------------------------------- */

    products = await ok(
      await call("PATCH", `${productDesigns}/${big.id}`, admin.cookie, {
        title: `Bigger photo ${suffix}`,
      }),
    );
    assert.equal(listed(products, big.id).title, `Bigger photo ${suffix}`);
    const copy = await ok(
      await call("POST", `${productDesigns}/${big.id}/duplicate`, admin.cookie),
    );
    pageIds.push(copy.id);
    assert.equal(copy.title, `Bigger photo ${suffix} (copy)`);
    assert.ok(copy.slug.startsWith("store/product/"));

    products = await ok(
      await call("PUT", `${productDesigns}/${copy.id}/default`, admin.cookie),
    );
    assert.equal(products.designs[0].id, copy.id, "the default is first");
    assert.equal(
      await drawnWith(`/products/${cap.slug}`),
      copy.slug,
      "products on Default follow the new default",
    );
    assert.equal(
      await drawnWith(`/products/${tee.slug}`),
      big.slug,
      "a choice holds",
    );
    await ok(
      await call("PUT", `${categoryDesigns}/${grid.id}/default`, admin.cookie),
    );
    assert.equal(await drawnWith("/shop"), grid.slug, "/shop follows it");
    // /shop inherits the category default design's noindex flag.
    await saveDesign(grid.id, { noindex: true });
    try {
      assert.doesNotMatch(await sitemapText(), /\/shop</);
      const shopServed = await ok(await call("GET", "/api/pages?path=/shop"));
      assert.equal(shopServed.page.noindex, true);
    } finally {
      await saveDesign(grid.id, { noindex: false });
    }

    /* Deleting ------------------------------------------------------------ */

    assert.match(
      await refused(
        await call("DELETE", `${productDesigns}/${copy.id}`, admin.cookie),
        400,
      ),
      /default/,
    );
    assert.match(
      await refused(
        await call(
          "DELETE",
          `${productDesigns}/${productPage.id}`,
          admin.cookie,
        ),
        400,
      ),
      /Product page/,
    );
    // Admin → Pages sends you to Designs.
    assert.match(
      await refused(
        await call("DELETE", `/api/admin/pages/${big.id}`, admin.cookie),
        400,
      ),
      /Admin → Store → Designs/,
    );
    assert.match(
      await refused(
        await call(
          "POST",
          `/api/admin/pages/${big.id}/duplicate`,
          admin.cookie,
        ),
        400,
      ),
      /Designs/,
    );

    // A delete waits for a choice in progress, and moves what it chose:
    // the choice holds the product, then shares the page.
    let release = () => {};
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    let held = () => {};
    const holding = new Promise<void>((resolve) => {
      held = resolve;
    });
    const choosing = db.transaction(async (tx) => {
      await tx
        .select({ id: schema.storeProducts.id })
        .from(schema.storeProducts)
        .where(eq(schema.storeProducts.id, cap.id))
        .for("update");
      await tx
        .select({ id: schema.pages.id })
        .from(schema.pages)
        .where(eq(schema.pages.id, big.id))
        .for("share");
      held();
      await released;
      await tx
        .update(schema.storeProducts)
        .set({ designId: big.id })
        .where(eq(schema.storeProducts.id, cap.id));
    });
    await holding;
    const deleting = call(
      "DELETE",
      `${productDesigns}/${big.id}`,
      admin.cookie,
    );
    await someoneWaits();
    release();
    await choosing;
    const deleted = await ok(await deleting);
    assert.deepEqual(
      deleted.moved.map((each: Json) => each.id).sort(),
      [tee.id, cap.id].sort(),
      "both products move to the default",
    );
    const moved = await db
      .select({ designId: schema.storeProducts.designId })
      .from(schema.storeProducts)
      .where(inArray(schema.storeProducts.id, [tee.id, cap.id]));
    assert.deepEqual(
      moved.map((row) => row.designId),
      [null, null],
    );
    assert.equal(await drawnWith(`/products/${tee.slug}`), copy.slug);
    // A choice after finds it gone.
    assert.match(
      await refused(
        await call("PUT", productDesign(tee.id), admin.cookie, {
          designId: big.id,
        }),
        400,
      ),
      /doesn't exist/,
    );

    // The category default made a draft stops being it, and can go.
    await ok(
      await call("POST", `/api/admin/pages/${grid.id}/unpublish`, admin.cookie),
    );
    assert.equal(await drawnWith("/shop"), storePageSlugs.category);
    categories = await ok(await call("GET", categoryDesigns, admin.cookie));
    assert.equal(listed(categories, categoryPage.id).isDefault, true);
    const gridDeleted = await ok(
      await call("DELETE", `${categoryDesigns}/${grid.id}`, admin.cookie),
    );
    assert.deepEqual(
      gridDeleted.moved.map((each: Json) => each.id),
      [category.id],
    );
    const [settings] = await db
      .select({ defaults: schema.siteSettings.designDefaults })
      .from(schema.siteSettings)
      .where(eq(schema.siteSettings.id, "site"));
    assert.equal(settings?.defaults.category, undefined, "its name goes too");
    assert.equal(settings?.defaults.product, copy.id);
    assert.equal(
      await drawnWith(`/shop/${category.slug}`),
      storePageSlugs.category,
    );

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
          like(schema.auditLog.action, "store.%_design_%"),
        ),
      );
    const actions = new Set(logged.map((row) => row.action));
    for (const action of [
      "store.product_design_created",
      "store.product_design_duplicated",
      "store.product_design_renamed",
      "store.product_design_default_set",
      "store.product_design_deleted",
      "store.product_design_chosen",
      "store.category_design_created",
      "store.category_design_default_set",
      "store.category_design_deleted",
      "store.category_design_chosen",
    ])
      assert.ok(actions.has(action), action);
    assert.ok(
      logged.some(
        (row) =>
          row.action === "store.product_design_chosen" &&
          row.targetType === "product" &&
          row.targetId === tee.id,
      ),
    );
  } finally {
    if (experimentIds.length)
      await db
        .delete(schema.experiments)
        .where(inArray(schema.experiments.id, experimentIds));
    if (productIds.length)
      await db
        .delete(schema.storeProducts)
        .where(inArray(schema.storeProducts.id, productIds));
    if (categoryIds.length)
      await db
        .delete(schema.storeCategories)
        .where(inArray(schema.storeCategories.id, categoryIds));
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
