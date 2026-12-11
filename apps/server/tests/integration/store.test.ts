import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";
import {
  type SiteStore,
  storePageSlugs,
  storeSettingsDefaults,
  storeStructuredData,
} from "@repo/contracts";
import { createDatabase, eq, inArray, like, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { testIp } from "./client-ip.js";

// The store's catalogue (PRD 93, part A), against a database: who may
// open Admin → Store, the audit trail, variants made from options, the
// rule that a product needs a price and a cover image to go on sale, and
// what visitors get: the product and category pages (404 for a draft,
// a preview for an admin), structured data, the sitemap and site search.
test("the store's catalogue: admin, audit, variants and what visitors see", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  // The web app's index.html as the web service serves it; with no render
  // bundle a page renders as the shell, so the statuses are what's tested.
  const template = createServer((request, response) => {
    if (request.url?.endsWith("index.html")) {
      response.setHeader("content-type", "text/html");
      response.end(
        '<!doctype html><html><head><title>Site</title></head><body><div id="root"></div></body></html>',
      );
    } else {
      response.setHeader("content-type", "application/json");
      response.end("{}");
    }
  });
  await new Promise<void>((resolve) =>
    template.listen(0, "127.0.0.1", resolve),
  );
  const port = (template.address() as AddressInfo).port;
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    WEB_TEMPLATE_URL: `http://127.0.0.1:${port}`,
    WEB_SSR_ENTRY: "/nowhere/entry-server.js",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const analytics = { capture() {}, identify() {}, async shutdown() {} };
  const auth = createAuth(db, env, analytics);
  const app = createApp(db, auth, env);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
  const users: string[] = [];
  const productIds: string[] = [];
  const categoryIds: string[] = [];
  const pageRows: string[] = [];
  const oldShop = `old-shop-${suffix}`;
  let shopPassword = false;
  const [settingsBefore] = await db.select().from(schema.storeSettings);
  const pagesBefore = await db
    .select({ id: schema.pages.id })
    .from(schema.pages)
    .where(
      inArray(schema.pages.slug, Object.values(storePageSlugs) as string[]),
    );

  async function call(
    method: string,
    path: string,
    cookie?: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ) {
    return app.request(path, {
      method,
      redirect: "manual",
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        // Its own client address, so no rate limit another file used up
        // can refuse it.
        "x-forwarded-for": testIp(),
        ...(cookie ? { cookie } : {}),
        ...headers,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }
  /** A request from the web service's Caddy, for a page's HTML. */
  const visit = (path: string, cookie?: string) =>
    call("GET", path, cookie, undefined, { "X-Render-Request": "1" });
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
    users.push(result.user.id);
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
  async function ok(response: Response, status = 200) {
    assert.equal(response.status, status, await response.clone().text());
    return status === 204 ? null : response.json();
  }
  async function shown(path: string, cookie?: string) {
    const response = await call(
      "GET",
      `/api/pages?path=${encodeURIComponent(path)}`,
      cookie,
    );
    return {
      status: response.status,
      cache: response.headers.get("cache-control"),
      robots: response.headers.get("x-robots-tag"),
      body: (await response.json()) as {
        page: { slug: string };
        store?: SiteStore;
        path?: string;
      },
    };
  }
  async function audited(actorId: string, action: string) {
    return db
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.action, action))
      .then((rows) => rows.filter((row) => row.actorId === actorId));
  }

  try {
    const admin = await signup("store-admin", "admin");
    const viewer = await signup("store-viewer", "viewer");
    const member = await signup("store-member");

    // --- Who may open Admin → Store -------------------------------------
    for (const [method, path, body] of [
      ["GET", "/api/admin/store"],
      ["GET", "/api/admin/store/products"],
      ["POST", "/api/admin/store/products", { title: "X", slug: "x" }],
      [
        "PUT",
        "/api/admin/store/settings",
        { currency: "EUR", pricesIncludeTax: true },
      ],
      ["GET", "/api/admin/store/categories"],
      ["PUT", "/api/admin/store/category-order", { ids: ["a"] }],
      ["POST", "/api/admin/store/pages"],
    ] as const) {
      assert.equal(
        (await call(method, path, undefined, body)).status,
        401,
        `${method} ${path} signed out`,
      );
      assert.equal(
        (await call(method, path, member.cookie, body)).status,
        403,
        `${method} ${path} as a member`,
      );
    }
    // A viewer reads, never writes.
    await ok(await call("GET", "/api/admin/store", viewer.cookie));
    assert.equal(
      (
        await call("POST", "/api/admin/store/products", viewer.cookie, {
          title: "Nope",
          slug: `nope-${suffix}`,
        })
      ).status,
      403,
    );

    // --- Settings and the system pages ----------------------------------
    const overview = await ok(
      await call("GET", "/api/admin/store", admin.cookie),
    );
    assert.deepEqual(
      overview.pages.map((page: { kind: string }) => page.kind),
      ["product", "category"],
    );
    const withPages = await ok(
      await call("POST", "/api/admin/store/pages", admin.cookie),
    );
    for (const page of withPages.pages) {
      assert.ok(page.id, `the ${page.kind} page is there`);
      assert.equal(page.published, true);
    }
    if (pagesBefore.length < 2)
      assert.equal((await audited(admin.id, "store.pages_added")).length, 1);
    // A system page can't be deleted, only edited.
    const productPage = withPages.pages.find(
      (page: { kind: string }) => page.kind === "product",
    );
    assert.equal(
      (await call("DELETE", `/api/admin/pages/${productPage.id}`, admin.cookie))
        .status,
      400,
    );
    const settings = await ok(
      await call("PUT", "/api/admin/store/settings", admin.cookie, {
        currency: "GBP",
        pricesIncludeTax: false,
      }),
    );
    assert.deepEqual(settings, {
      ...storeSettingsDefaults,
      currency: "GBP",
      pricesIncludeTax: false,
    });
    assert.equal((await audited(admin.id, "store.settings_updated")).length, 1);
    assert.equal(
      (
        await call("PUT", "/api/admin/store/settings", admin.cookie, {
          currency: "XYZ",
          pricesIncludeTax: true,
        })
      ).status,
      400,
    );

    // --- Products -------------------------------------------------------
    const slug = `linen-tee-${suffix}`;
    const created = await ok(
      await call("POST", "/api/admin/store/products", admin.cookie, {
        title: "Linen tee",
        slug,
      }),
      201,
    );
    productIds.push(created.id);
    assert.equal(created.status, "draft");
    assert.equal(created.variants.length, 1, "one variant without options");
    assert.equal(
      (
        await call("POST", "/api/admin/store/products", admin.cookie, {
          title: "Another",
          slug,
        })
      ).status,
      409,
    );
    assert.equal((await audited(admin.id, "store.product_created")).length, 1);

    const save = (id: string, body: Record<string, unknown>) =>
      call("PUT", `/api/admin/store/products/${id}`, admin.cookie, body);
    // Active without a price or a cover: refused, saying which.
    const refused = await save(created.id, {
      title: "Linen tee",
      slug,
      status: "active",
    });
    assert.equal(refused.status, 400);
    assert.match(
      (await refused.json()).error.message,
      /Add a price and a cover image before making this product active/,
    );
    const coverOnly = await save(created.id, {
      title: "Linen tee",
      slug,
      status: "active",
      media: [{ src: "/media/tee.webp", alt: "The tee" }],
    });
    assert.equal(coverOnly.status, 400);
    assert.match((await coverOnly.json()).error.message, /^Add a price before/);

    const body = {
      title: "Linen tee",
      slug,
      description: "Soft **linen**, cut loose.",
      status: "active",
      media: [
        { src: "/media/tee.webp", alt: "The tee" },
        { src: "/media/tee-back.webp", alt: "Its back" },
      ],
      price: 2500,
      compareAtPrice: 3000,
      tags: ["summer"],
      options: [
        { name: "Size", values: ["S", "M"] },
        { name: "Colour", values: ["Sand"] },
      ],
      variants: [],
      trackStock: true,
    };
    const saved = await ok(await save(created.id, body));
    assert.equal(saved.status, "active");
    assert.deepEqual(
      saved.variants.map((variant: { options: string[] }) => variant.options),
      [
        ["S", "Sand"],
        ["M", "Sand"],
      ],
    );
    // Each variant has its own price, SKU and stock, and keeps its id.
    const [small, medium] = saved.variants;
    const priced = await ok(
      await save(created.id, {
        ...body,
        options: [
          { name: "Size", values: ["S", "M", "L"] },
          { name: "Colour", values: ["Sand"] },
        ],
        variants: [
          { ...small, sku: `TEE-S-${suffix}`, stock: 3 },
          { ...medium, sku: `TEE-M-${suffix}`, price: 2700, stock: 0 },
        ],
      }),
    );
    assert.equal(priced.variants.length, 3);
    assert.equal(priced.variants[0].id, small.id);
    assert.equal(priced.variants[0].stock, 3);
    assert.equal(priced.variants[1].id, medium.id);
    assert.equal(priced.variants[1].price, 2700);
    assert.equal(priced.variants[1].sku, `TEE-M-${suffix}`);
    assert.ok(priced.variants[2].id && priced.variants[2].id !== small.id);
    assert.ok((await audited(admin.id, "store.product_updated")).length >= 2);
    // The list says what each product needs.
    const listed = await ok(
      await call(
        "GET",
        `/api/admin/store/products?q=${encodeURIComponent(`TEE-S-${suffix}`)}`,
        admin.cookie,
      ),
    );
    assert.deepEqual(
      listed.items.map((row: { id: string }) => row.id),
      [created.id],
      "found by SKU",
    );
    assert.equal(listed.items[0].stock, 3);
    assert.deepEqual(listed.items[0].issues, []);

    const draftSlug = `draft-mug-${suffix}`;
    const draft = await ok(
      await call("POST", "/api/admin/store/products", admin.cookie, {
        title: "Draft mug",
        slug: draftSlug,
      }),
      201,
    );
    productIds.push(draft.id);
    const archivedSlug = `old-cap-${suffix}`;
    const archived = await ok(
      await call("POST", "/api/admin/store/products", admin.cookie, {
        title: "Old cap",
        slug: archivedSlug,
      }),
      201,
    );
    productIds.push(archived.id);
    await ok(
      await save(archived.id, {
        title: "Old cap",
        slug: archivedSlug,
        status: "archived",
      }),
    );

    // --- Saves made from an older copy ----------------------------------
    // A save from the copy `priced` replaced is refused, not written over
    // it; from the latest copy it goes.
    const behind = await save(created.id, {
      ...body,
      title: "Linen tee (old)",
      baseUpdatedAt: saved.updatedAt,
    });
    assert.equal(behind.status, 409);
    const behindError = (await behind.json()).error;
    assert.equal(behindError.code, "CONFLICT");
    assert.equal(
      behindError.message,
      "Someone else saved this product. Reload to see their changes.",
    );
    const current = await ok(
      await save(created.id, {
        ...body,
        options: priced.options,
        variants: priced.variants,
        baseUpdatedAt: priced.updatedAt,
      }),
    );
    assert.equal(current.title, "Linen tee");
    assert.deepEqual(
      current.variants.map((variant: { id: string }) => variant.id),
      priced.variants.map((variant: { id: string }) => variant.id),
    );

    // --- Changing options keeps the variants -----------------------------
    type Variant = {
      id: string;
      options: string[];
      sku: string;
      stock: number;
    };
    const mug = (change: Record<string, unknown>) =>
      save(draft.id, { title: "Draft mug", slug: draftSlug, ...change });
    const sized = await ok(
      await mug({ options: [{ name: "Size", values: ["S", "M"] }] }),
    );
    const [mugS, mugM] = sized.variants as Variant[];
    assert.ok(mugS && mugM);
    await ok(
      await mug({
        options: sized.options,
        variants: [{ ...mugS, sku: `MUG-S-${suffix}`, stock: 4 }, mugM],
      }),
    );
    const row = (variant: Variant) => [
      variant.id,
      variant.options.join("/"),
      variant.sku,
      variant.stock,
    ];
    // An option added without sending a variant: each keeps its own.
    const coloured = await ok(
      await mug({
        options: [
          { name: "Size", values: ["S", "M"] },
          { name: "Colour", values: ["Red"] },
        ],
      }),
    );
    assert.deepEqual(coloured.variants.map(row), [
      [mugS.id, "S/Red", `MUG-S-${suffix}`, 4],
      [mugM.id, "M/Red", "", 0],
    ]);
    // A value renamed: the editor sends its variants with the new value.
    const renamed = await ok(
      await mug({
        options: [
          { name: "Size", values: ["Small", "M"] },
          { name: "Colour", values: ["Red"] },
        ],
        variants: (coloured.variants as Variant[]).map((variant) =>
          variant.id === mugS.id
            ? { ...variant, options: ["Small", "Red"] }
            : variant,
        ),
      }),
    );
    assert.deepEqual(renamed.variants.map(row), [
      [mugS.id, "Small/Red", `MUG-S-${suffix}`, 4],
      [mugM.id, "M/Red", "", 0],
    ]);
    // A value taken out: only its combinations go.
    const fewer = await ok(
      await mug({
        options: [
          { name: "Size", values: ["M"] },
          { name: "Colour", values: ["Red"] },
        ],
      }),
    );
    assert.deepEqual(fewer.variants.map(row), [[mugM.id, "M/Red", "", 0]]);
    // The options in another order, sent without variants: each variant
    // keeps its values by name, with its id, SKU and stock.
    await ok(
      await mug({
        options: fewer.options,
        variants: [{ ...fewer.variants[0], sku: `MUG-M-${suffix}`, stock: 7 }],
      }),
    );
    const swapped = await ok(
      await mug({
        options: [
          { name: "Colour", values: ["Red", "Blue"] },
          { name: "Size", values: ["M"] },
        ],
      }),
    );
    assert.deepEqual(swapped.variants.map(row), [
      [mugM.id, "Red/M", `MUG-M-${suffix}`, 7],
      [swapped.variants[1].id, "Blue/M", "", 0],
    ]);
    assert.notEqual(swapped.variants[1].id, mugM.id);
    // Options that would make millions of combinations are refused at
    // once, before any is made.
    const values = (count: number) =>
      Array.from({ length: count }, (_, at) => `Value ${at}`);
    const started = performance.now();
    const huge = await mug({
      options: Array.from({ length: 8 }, (_, at) => ({
        name: `Option ${at}`,
        values: values(30),
      })),
    });
    assert.equal(huge.status, 400);
    assert.match((await huge.json()).error.message, /at most three options/);
    assert.ok(performance.now() - started < 1000, "refused straight away");
    const many = await mug({
      options: [0, 1, 2].map((at) => ({
        name: `Option ${at}`,
        values: values(30),
      })),
    });
    assert.equal(many.status, 400);
    assert.match((await many.json()).error.message, /combinations/);

    // --- Categories -----------------------------------------------------
    const categorySlug = `tops-${suffix}`;
    const category = await ok(
      await call("POST", "/api/admin/store/categories", admin.cookie, {
        title: "Tops",
        slug: categorySlug,
        description: "Shirts and tees.",
        productIds: [created.id, draft.id],
      }),
      201,
    );
    categoryIds.push(category.id);
    const hiddenSlug = `hidden-${suffix}`;
    const hidden = await ok(
      await call("POST", "/api/admin/store/categories", admin.cookie, {
        title: "Hidden",
        slug: hiddenSlug,
        status: "draft",
        parentId: category.id,
      }),
      201,
    );
    categoryIds.push(hidden.id);
    assert.equal(
      (
        await call("POST", "/api/admin/store/categories", admin.cookie, {
          title: "Too deep",
          slug: `deep-${suffix}`,
          parentId: hidden.id,
        })
      ).status,
      400,
      "categories nest one level",
    );
    // A category's products come in its own order, all at once.
    const inCategory = await ok(
      await call(
        "GET",
        `/api/admin/store/products?category=${category.id}`,
        admin.cookie,
      ),
    );
    assert.deepEqual(
      inCategory.items.map((row: { id: string }) => row.id),
      [created.id, draft.id],
    );
    assert.equal((await audited(admin.id, "store.category_created")).length, 2);

    // Saves made from an older copy of a category are refused too.
    type Listed = { id: string; updatedAt: string; productIds: string[] };
    const listCategory = async (id: string) => {
      const { categories } = await ok(
        await call("GET", "/api/admin/store/categories", admin.cookie),
      );
      const found = (categories as Listed[]).find((each) => each.id === id);
      assert.ok(found, `category ${id} is listed`);
      return found;
    };
    const saveCategory = (id: string, change: Record<string, unknown>) =>
      call("PUT", `/api/admin/store/categories/${id}`, admin.cookie, {
        title: "Tops",
        slug: categorySlug,
        description: "Shirts and tees.",
        ...change,
      });
    const loaded = await listCategory(category.id);
    await ok(
      await saveCategory(category.id, {
        productIds: [created.id, draft.id],
        baseUpdatedAt: loaded.updatedAt,
      }),
    );
    const staleCategory = await saveCategory(category.id, {
      productIds: [created.id],
      baseUpdatedAt: loaded.updatedAt,
    });
    assert.equal(staleCategory.status, 409);
    const staleCategoryError = (await staleCategory.json()).error;
    assert.equal(staleCategoryError.code, "CONFLICT");
    assert.equal(
      staleCategoryError.message,
      "Someone else saved this category. Reload to see their changes.",
    );
    assert.deepEqual((await listCategory(category.id)).productIds, [
      created.id,
      draft.id,
    ]);

    // Only the links that change are written: one it keeps in place isn't
    // touched (its row version stays), one added goes where the list puts
    // it, one taken out loses just that link.
    const linkRows = async () =>
      (
        await pool.query<{
          product: string;
          position: number;
          version: string;
        }>(
          "select product_id as product, position, xmin::text as version from store_product_categories where category_id = $1 order by position",
          [category.id],
        )
      ).rows;
    const [keptLink, movedLink] = await linkRows();
    assert.ok(keptLink && movedLink);
    await ok(
      await saveCategory(category.id, {
        productIds: [created.id, archived.id, draft.id],
        baseUpdatedAt: (await listCategory(category.id)).updatedAt,
      }),
    );
    const added = await linkRows();
    assert.deepEqual(
      added.map((link) => [link.product, link.position]),
      [
        [created.id, 0],
        [archived.id, 1],
        [draft.id, 2],
      ],
    );
    assert.equal(added[0]?.version, keptLink.version, "kept, not rewritten");
    assert.notEqual(added[2]?.version, movedLink.version, "moved");
    await ok(
      await saveCategory(category.id, {
        productIds: [created.id, draft.id],
        baseUpdatedAt: (await listCategory(category.id)).updatedAt,
      }),
    );
    const taken = await linkRows();
    assert.deepEqual(
      taken.map((link) => [link.product, link.position]),
      [
        [created.id, 0],
        [draft.id, 1],
      ],
    );
    assert.equal(taken[0]?.version, keptLink.version, "still not rewritten");

    // A product joining a category counts as saving the category, and a
    // category taking a product out counts as saving the product: an
    // editor holding the old copy of either can't undo the other.
    const listBefore = await listCategory(category.id);
    const cap = await ok(
      await call(
        "GET",
        `/api/admin/store/products/${archived.id}`,
        admin.cookie,
      ),
    );
    const joined = await ok(
      await save(archived.id, {
        title: "Old cap",
        slug: archivedSlug,
        status: "archived",
        categoryIds: [category.id],
        baseUpdatedAt: cap.updatedAt,
      }),
    );
    assert.deepEqual(joined.categoryIds, [category.id]);
    const undone = await saveCategory(category.id, {
      productIds: [created.id, draft.id],
      baseUpdatedAt: listBefore.updatedAt,
    });
    assert.equal(undone.status, 409, "the category's list changed since");
    const withCap = await listCategory(category.id);
    assert.deepEqual(withCap.productIds, [created.id, draft.id, archived.id]);
    await ok(
      await saveCategory(category.id, {
        productIds: [created.id, draft.id],
        baseUpdatedAt: withCap.updatedAt,
      }),
    );
    const rejoined = await save(archived.id, {
      title: "Old cap",
      slug: archivedSlug,
      status: "archived",
      categoryIds: [category.id],
      baseUpdatedAt: joined.updatedAt,
    });
    assert.equal(
      rejoined.status,
      409,
      "the product's categories changed since",
    );
    assert.equal((await rejoined.json()).error.code, "CONFLICT");
    assert.deepEqual((await listCategory(category.id)).productIds, [
      created.id,
      draft.id,
    ]);

    // Nesting is one level, checked as the save is written.
    const bottoms = await ok(
      await call("POST", "/api/admin/store/categories", admin.cookie, {
        title: "Bottoms",
        slug: `bottoms-${suffix}`,
      }),
      201,
    );
    categoryIds.push(bottoms.id);
    const underItself = await saveCategory(category.id, {
      parentId: category.id,
    });
    assert.equal(underItself.status, 400);
    const withChildren = await saveCategory(category.id, {
      productIds: [created.id, draft.id],
      parentId: bottoms.id,
    });
    assert.equal(withChildren.status, 400);
    assert.match(
      (await withChildren.json()).error.message,
      /has categories under it/,
    );
    const underChild = await call(
      "PUT",
      `/api/admin/store/categories/${bottoms.id}`,
      admin.cookie,
      { title: "Bottoms", slug: `bottoms-${suffix}`, parentId: hidden.id },
    );
    assert.equal(underChild.status, 400, "not under a category with a parent");

    // A new order names every category at one level, each once.
    const order = (ids: string[]) =>
      call("PUT", "/api/admin/store/category-order", admin.cookie, { ids });
    const { categories: everyCategory } = await ok(
      await call("GET", "/api/admin/store/categories", admin.cookie),
    );
    const topLevel = (
      everyCategory as { id: string; parentId: string | null }[]
    )
      .filter((each) => !each.parentId)
      .map((each) => each.id);
    assert.ok(topLevel.includes(category.id) && topLevel.includes(bottoms.id));
    for (const [what, ids] of [
      ["one left out", topLevel.slice(1)],
      ["one twice", [...topLevel, topLevel[0] as string]],
      ["another level's", [...topLevel, hidden.id]],
      ["only the one under it", [hidden.id, category.id]],
      ["one that doesn't exist", [...topLevel.slice(1), "nothing"]],
    ] as const)
      assert.equal((await order([...ids])).status, 400, what);
    const reversed = [...topLevel].reverse();
    const reordered = await ok(await order(reversed));
    assert.deepEqual(
      (reordered.categories as { id: string; parentId: string | null }[])
        .filter((each) => !each.parentId)
        .map((each) => each.id),
      reversed,
    );
    await ok(await order([hidden.id]), 200);

    // --- What visitors get ----------------------------------------------
    const page = await shown(`/products/${slug}`);
    assert.equal(page.status, 200);
    assert.equal(page.body.page.slug, storePageSlugs.product);
    assert.equal(page.body.path, `/products/${slug}`);
    assert.equal(page.cache, "public, max-age=60");
    const store = page.body.store;
    assert.ok(store?.product);
    assert.equal(store.currency, "GBP");
    assert.equal(store.pricesIncludeTax, false);
    assert.equal(store.product.title, "Linen tee");
    assert.deepEqual(
      store.product.variants.map((variant) => [
        variant.options.join("/"),
        variant.inStock,
        variant.left,
      ]),
      [
        ["S/Sand", true, 3],
        ["M/Sand", false, 0],
        ["L/Sand", false, 0],
      ],
    );
    assert.deepEqual(
      store.product.categories.map((each) => each.slug),
      [categorySlug],
    );
    // Its structured data: the Product with its offers and the trail.
    const data = storeStructuredData({
      origin: env.APP_ORIGIN,
      store,
    }) as Record<string, unknown>[];
    const product = data.find((item) => item["@type"] === "Product") as {
      offers: Record<string, unknown>;
      url: string;
    };
    assert.equal(product.url, `${env.APP_ORIGIN}/products/${slug}`);
    assert.equal(product.offers["@type"], "AggregateOffer");
    assert.equal(product.offers.lowPrice, "25.00");
    assert.equal(product.offers.highPrice, "27.00");
    const trail = data.find((item) => item["@type"] === "BreadcrumbList") as {
      itemListElement: { name: string }[];
    };
    assert.deepEqual(
      trail.itemListElement.map((item) => item.name),
      ["Home", "Shop", "Tops", "Linen tee"],
    );
    // Server-rendered at its address. A draft or archived one isn't
    // there: the render reads the 404s below (with no render bundle here,
    // it draws the shell; ssr-store.test.tsx in the web app checks the
    // render's own status and structured data).
    const rendered = await visit(`/products/${slug}`);
    assert.equal(rendered.status, 200);
    assert.equal(
      rendered.headers.get("cache-control"),
      "public, max-age=0, must-revalidate",
    );
    assert.equal(
      (await visit(`/products/${draftSlug}`)).headers.get("cache-control"),
      "public, max-age=0, must-revalidate",
      "a visitor's draft goes to the render, which answers 404",
    );

    for (const missing of [draftSlug, archivedSlug, `nothing-${suffix}`])
      assert.equal(
        (await shown(`/products/${missing}`)).status,
        404,
        `/products/${missing}`,
      );
    // An admin previews a draft at its address, kept by no one.
    const preview = await shown(`/products/${draftSlug}`, admin.cookie);
    assert.equal(preview.status, 200);
    assert.equal(preview.body.store?.preview, true);
    assert.equal(preview.cache, "private, no-store");
    assert.equal(preview.robots, "noindex");
    // The server render reads without cookies, so an admin gets the shell,
    // which loads the draft with theirs; kept by no one.
    const previewed = await visit(`/products/${draftSlug}`, admin.cookie);
    assert.equal(previewed.status, 200);
    assert.equal(previewed.headers.get("cache-control"), "private, no-store");
    // A member signed in is still a visitor, and so is the demo viewer:
    // drafts fill for an admin only.
    assert.equal(
      (await shown(`/products/${draftSlug}`, member.cookie)).status,
      404,
    );
    assert.equal(
      (await shown(`/products/${draftSlug}`, viewer.cookie)).status,
      404,
    );

    // The page editor previews the Product page with any product that has
    // a page, and the Category page with any category (PRD 156, part A1):
    // drafts and archived ones for an admin only. Only the admin side can
    // ask.
    const previewPath = "/api/admin/store/page-preview";
    for (const cookie of [undefined, member.cookie])
      assert.ok(
        [401, 403].includes(
          (await call("GET", `${previewPath}?kind=product`, cookie)).status,
        ),
      );
    const drafted = await ok(
      await call(
        "GET",
        `${previewPath}?kind=product&slug=${draftSlug}`,
        admin.cookie,
      ),
    );
    assert.equal(drafted.shown?.product?.slug, draftSlug);
    assert.equal(drafted.shown?.preview, true);
    const statusOf = (each: string) =>
      drafted.items.find((item: { slug: string }) => item.slug === each)
        ?.status;
    assert.equal(statusOf(draftSlug), "draft");
    assert.equal(statusOf(slug), "active");
    // Without a choice: the newest on sale.
    const newest = await ok(
      await call("GET", `${previewPath}?kind=product`, admin.cookie),
    );
    assert.equal(newest.shown?.product?.status, "active");
    // The demo viewer designs with the sample: no real draft, nor its name
    // or address; the products on sale listed by id, their names masked.
    const masked = await ok(
      await call(
        "GET",
        `${previewPath}?kind=product&slug=${draftSlug}`,
        viewer.cookie,
      ),
    );
    assert.equal(masked.shown, null);
    assert.ok(!JSON.stringify(masked).includes("Draft mug"));
    assert.ok(!JSON.stringify(masked).includes(draftSlug));
    assert.ok(
      !masked.items.some((item: { id: string }) => item.id === draft.id),
    );
    assert.ok(
      masked.items.every(
        (item: { status: string }) => item.status === "active",
      ),
    );
    const tops = await ok(
      await call(
        "GET",
        `${previewPath}?kind=category&slug=${categorySlug}`,
        admin.cookie,
      ),
    );
    assert.equal(tops.shown?.category?.title, "Tops");
    assert.ok(
      tops.items.some((item: { slug: string }) => item.slug === categorySlug),
    );
    const everyProduct = await ok(
      await call("GET", `${previewPath}?kind=category`, admin.cookie),
    );
    assert.equal(everyProduct.shown?.category, null);

    const shop = await shown(`/shop/${categorySlug}`);
    assert.equal(shop.status, 200);
    assert.equal(shop.body.page.slug, storePageSlugs.category);
    assert.equal(shop.body.store?.category?.title, "Tops");
    assert.equal((await shown("/shop")).body.store?.category, null);
    assert.equal((await shown(`/shop/${hiddenSlug}`)).status, 404);
    assert.equal((await visit(`/shop/${categorySlug}`)).status, 200);

    // The public lists show active products only.
    const everything = await ok(
      await call(
        "GET",
        `/api/store/products?source=category&category=${category.id}`,
      ),
    );
    assert.deepEqual(
      everything.items.map((item: { slug: string }) => item.slug),
      [slug],
    );
    assert.equal(everything.currency, "GBP");
    assert.equal(
      (await call("GET", `/api/store/products/${draft.id}`)).status,
      404,
    );
    const one = await ok(await call("GET", `/api/store/products/${slug}`));
    assert.equal(one.product.id, created.id);

    // --- Sitemap and search ---------------------------------------------
    const sitemap = await (await call("GET", "/sitemap.xml")).text();
    assert.ok(sitemap.includes(`/products/${slug}</loc>`), "product listed");
    assert.ok(
      sitemap.includes(`/shop/${categorySlug}</loc>`),
      "category listed",
    );
    assert.ok(sitemap.includes("/shop</loc>"), "the shop listed");
    assert.ok(!sitemap.includes(draftSlug), "no draft");
    assert.ok(!sitemap.includes(archivedSlug), "nothing archived");
    assert.ok(!sitemap.includes(hiddenSlug), "no draft category");
    assert.ok(!sitemap.includes("store/product"), "no system page");
    const search = async (q: string) =>
      (
        await ok(
          await call("GET", `/api/site/search?q=${encodeURIComponent(q)}`),
        )
      ).results as { path: string; kind: string }[];
    const hits = await search("linen tee");
    const hit = hits.find((each) => each.path === `/products/${slug}`);
    assert.ok(hit, "found by its title");
    assert.equal(hit.kind, "products");
    assert.ok(
      (await search(`TEE-M-${suffix}`)).some(
        (each) => each.path === `/products/${slug}`,
      ),
      "found by a SKU",
    );
    assert.ok(
      !(await search("draft mug")).some((each) =>
        each.path.includes(draftSlug),
      ),
    );

    // --- Pages made at a store address first ----------------------------
    // A page that had a product's or category's address before the store
    // reserved it keeps it: the page answers there, published or not, the
    // store's sitemap and search entries make way, and Admin → Store lists
    // it. No page can be created at or moved to such an address now.
    const tree = {
      ROOT: {
        type: { resolvedName: "Page" },
        isCanvas: true,
        props: {},
        nodes: [],
      },
    };
    const productPageId = `page-product-${suffix}`;
    const categoryPageId = `page-category-${suffix}`;
    const shopPageId = `page-shop-${suffix}`;
    pageRows.push(productPageId, categoryPageId, shopPageId);
    await db.insert(schema.pages).values([
      // Drafts: visitors get their 404, not the store.
      {
        id: productPageId,
        slug: `products/${slug}`,
        title: "Our old tee page",
        content: tree,
      },
      { id: shopPageId, slug: "shop", title: "Our old shop", content: tree },
      {
        id: categoryPageId,
        slug: `shop/${categorySlug}`,
        title: "Our old tops page",
        content: tree,
        published: {
          title: "Our old tops page",
          description: "",
          content: tree,
        },
        publishedAt: new Date(),
      },
    ]);
    // Saving the page still works (and clears what the site keeps).
    await ok(
      await call("PATCH", `/api/admin/pages/${categoryPageId}`, admin.cookie, {
        title: "Our tops page",
      }),
    );
    assert.equal((await shown(`/products/${slug}`)).status, 404);
    assert.equal((await shown("/shop")).status, 404);
    const topsPage = await shown(`/shop/${categorySlug}`);
    assert.equal(topsPage.status, 200);
    assert.equal(topsPage.body.page.slug, `shop/${categorySlug}`);
    assert.equal(topsPage.body.store, undefined);
    const { shadowingPages } = await ok(
      await call("GET", "/api/admin/store", admin.cookie),
    );
    assert.deepEqual(
      (shadowingPages as { id: string; path: string }[])
        .filter((each) => pageRows.includes(each.id))
        .map((each) => [each.id, each.path]),
      [
        [productPageId, `/products/${slug}`],
        [shopPageId, "/shop"],
        [categoryPageId, `/shop/${categorySlug}`],
      ],
    );
    const hiddenMap = await (await call("GET", "/sitemap.xml")).text();
    assert.ok(
      !hiddenMap.includes(`/products/${slug}</loc>`),
      "the product a draft page hides isn't listed",
    );
    assert.ok(!hiddenMap.includes("/shop</loc>"), "nor the shop");
    assert.equal(
      hiddenMap.split(`/shop/${categorySlug}</loc>`).length - 1,
      1,
      "a published page there is listed, once",
    );
    assert.ok(
      !(await search(`TEE-M-${suffix}`)).some(
        (each) => each.path === `/products/${slug}`,
      ),
      "the hidden product isn't found",
    );
    for (const address of [
      "shop",
      `products/new-${suffix}`,
      `shop/new-${suffix}`,
    ])
      assert.equal(
        (
          await call("POST", "/api/admin/pages", admin.cookie, {
            title: "New",
            slug: address,
          })
        ).status,
        400,
        `no new page at /${address}`,
      );
    assert.equal(
      (
        await call(
          "PATCH",
          `/api/admin/pages/${categoryPageId}`,
          admin.cookie,
          {
            slug: `shop/moved-${suffix}`,
          },
        )
      ).status,
      400,
      "no page moves to a store address",
    );
    // Copying one puts the copy at the top level, where a new page can go.
    const copy = await ok(
      await call(
        "POST",
        `/api/admin/pages/${categoryPageId}/duplicate`,
        admin.cookie,
      ),
      201,
    );
    pageRows.push(copy.id);
    assert.equal(copy.slug, `${categorySlug}-copy`);
    // The /shop folder can still have a password, and be renamed out of
    // the store's way (its password going with it), but not back. Its old
    // addresses don't redirect: the store has them now.
    const folderPassword = (folder: string, password: string | null) =>
      call("PUT", "/api/admin/page-folders/password", admin.cookie, {
        folder,
        password,
      });
    await ok(await folderPassword("shop", "open-sesame"), 204);
    shopPassword = true;
    await ok(await folderPassword("shop", null), 204);
    await ok(await folderPassword("shop", "open-sesame"), 204);
    await ok(
      await call("POST", "/api/admin/pages/move", admin.cookie, {
        moves: [
          { id: shopPageId, slug: oldShop },
          { id: categoryPageId, slug: `${oldShop}/${categorySlug}` },
        ],
        folder: { from: "shop", to: oldShop },
      }),
    );
    assert.deepEqual(
      (
        await db
          .select({ folder: schema.pageFolderPasswords.folder })
          .from(schema.pageFolderPasswords)
          .where(inArray(schema.pageFolderPasswords.folder, ["shop", oldShop]))
      ).map((row) => row.folder),
      [oldShop],
    );
    assert.equal(
      (
        await call("POST", "/api/admin/pages/move", admin.cookie, {
          moves: [
            { id: shopPageId, slug: "shop" },
            { id: categoryPageId, slug: `shop/${categorySlug}` },
          ],
          folder: { from: oldShop, to: "shop" },
        })
      ).status,
      400,
      "not renamed back to /shop",
    );
    assert.equal(
      (await visit(`/shop/${categorySlug}`)).headers.get("location"),
      null,
      "the old address doesn't redirect",
    );
    assert.equal(
      (await shown(`/shop/${categorySlug}`)).body.store?.category?.title,
      "Tops",
    );
    // Once the pages go, the store answers there again.
    await db.delete(schema.pages).where(inArray(schema.pages.id, pageRows));
    assert.equal(
      (await shown(`/products/${slug}`)).body.store?.product?.id,
      created.id,
    );
    assert.equal(
      (await shown(`/shop/${categorySlug}`)).body.store?.category?.title,
      "Tops",
    );
    assert.equal((await shown("/shop")).body.store?.category, null);

    // --- Deleting -------------------------------------------------------
    // Deleting a category counts as saving the products that were in it
    // and the categories under it: an editor still holding it gets
    // CONFLICT and Reloads, rather than a save that can never go through.
    const teeHeld = await ok(
      await call(
        "GET",
        `/api/admin/store/products/${created.id}`,
        admin.cookie,
      ),
    );
    assert.ok(teeHeld.categoryIds.includes(category.id));
    const hiddenHeld = await listCategory(hidden.id);
    await ok(
      await call(
        "DELETE",
        `/api/admin/store/categories/${category.id}`,
        admin.cookie,
      ),
      204,
    );
    categoryIds.splice(0, 1);
    const [moved] = await db
      .select()
      .from(schema.storeCategories)
      .where(eq(schema.storeCategories.id, hidden.id));
    assert.equal(moved?.parentId, null, "the ones under it move to the top");
    const teeStale = await save(created.id, {
      ...body,
      options: teeHeld.options,
      variants: teeHeld.variants,
      categoryIds: teeHeld.categoryIds,
      baseUpdatedAt: teeHeld.updatedAt,
    });
    assert.equal(teeStale.status, 409, "the product's categories changed");
    assert.equal((await teeStale.json()).error.code, "CONFLICT");
    const teeNow = await ok(
      await call(
        "GET",
        `/api/admin/store/products/${created.id}`,
        admin.cookie,
      ),
    );
    assert.deepEqual(teeNow.categoryIds, []);
    assert.ok(teeNow.updatedAt > teeHeld.updatedAt, "updatedAt moves forward");
    const hiddenStale = await call(
      "PUT",
      `/api/admin/store/categories/${hidden.id}`,
      admin.cookie,
      {
        title: "Hidden",
        slug: hiddenSlug,
        status: "draft",
        parentId: category.id,
        baseUpdatedAt: hiddenHeld.updatedAt,
      },
    );
    assert.equal(hiddenStale.status, 409, "its parent is gone");
    assert.equal((await hiddenStale.json()).error.code, "CONFLICT");
    // A save that sends no copy to compare is refused plainly.
    const intoGone = await save(draft.id, {
      title: "Draft mug",
      slug: draftSlug,
      categoryIds: [category.id],
    });
    assert.equal(intoGone.status, 400);
    assert.match(
      (await intoGone.json()).error.message,
      /categories was deleted/,
    );
    // Deleting a product counts as saving the categories it was in.
    await ok(
      await call(
        "PUT",
        `/api/admin/store/categories/${bottoms.id}`,
        admin.cookie,
        {
          title: "Bottoms",
          slug: `bottoms-${suffix}`,
          productIds: [archived.id],
        },
      ),
    );
    const bottomsHeld = await listCategory(bottoms.id);
    assert.deepEqual(bottomsHeld.productIds, [archived.id]);
    await ok(
      await call(
        "DELETE",
        `/api/admin/store/products/${archived.id}`,
        admin.cookie,
      ),
      204,
    );
    const bottomsStale = await call(
      "PUT",
      `/api/admin/store/categories/${bottoms.id}`,
      admin.cookie,
      {
        title: "Bottoms",
        slug: `bottoms-${suffix}`,
        productIds: [archived.id],
        baseUpdatedAt: bottomsHeld.updatedAt,
      },
    );
    assert.equal(bottomsStale.status, 409, "a product in it was deleted");
    assert.equal((await bottomsStale.json()).error.code, "CONFLICT");
    assert.deepEqual((await listCategory(bottoms.id)).productIds, []);
    assert.equal((await audited(admin.id, "store.product_deleted")).length, 1);
    assert.equal((await audited(admin.id, "store.category_deleted")).length, 1);
    const [entry] = await audited(admin.id, "store.product_deleted");
    assert.equal(entry?.targetType, "product");
    assert.equal(entry?.targetId, archived.id);
  } finally {
    if (productIds.length)
      await db
        .delete(schema.storeProducts)
        .where(inArray(schema.storeProducts.id, productIds));
    if (categoryIds.length)
      await db
        .delete(schema.storeCategories)
        .where(inArray(schema.storeCategories.id, categoryIds));
    if (pageRows.length)
      await db.delete(schema.pages).where(inArray(schema.pages.id, pageRows));
    await db
      .delete(schema.pageFolderPasswords)
      .where(
        inArray(
          schema.pageFolderPasswords.folder,
          shopPassword ? ["shop", oldShop] : [oldShop],
        ),
      );
    await db
      .delete(schema.storeProducts)
      .where(like(schema.storeProducts.slug, `%-${suffix}`));
    await db.delete(schema.storeSettings);
    if (settingsBefore)
      await db.insert(schema.storeSettings).values(settingsBefore);
    // The store's pages, if this test added them.
    if (pagesBefore.length === 0)
      await db
        .delete(schema.pages)
        .where(
          inArray(schema.pages.slug, Object.values(storePageSlugs) as string[]),
        );
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
    await new Promise((resolve) => template.close(resolve));
  }
});
