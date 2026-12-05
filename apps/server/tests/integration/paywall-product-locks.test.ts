import assert from "node:assert/strict";
import test from "node:test";
import { createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { locksNaming } from "../../src/modules/paywalls/product-locks.js";
import { testIp } from "./client-ip.js";

// The products "Bought a product" locks name (PRD 94, part C follow-up),
// against a database: Admin → Store won't delete one while a lock names it
// (a page's, a folder's, a Locked block in a page or a component, an
// answer's, a community space's), saying which, and deletes it once none
// does; a product no lock names deletes as before; and a community space
// can't be saved naming a product the store hasn't got.
test("products a lock names", {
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
  const auth = createAuth(db, env);
  const app = createApp(db, auth, env);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
  const users: string[] = [];
  const productIds: string[] = [];
  const pageIds: string[] = [];
  const folders: string[] = [];
  const answerIds: string[] = [];
  const spaceIds: string[] = [];
  const componentIds: string[] = [];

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
  async function refused(response: Response, status: number) {
    assert.equal(response.status, status, await response.clone().text());
    return (
      (await response.json()) as {
        error: { message: string; code?: string };
      }
    ).error;
  }
  async function signup(name: string) {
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
    return { cookie, id: result.user.id as string };
  }
  async function product(tag: string) {
    const id = `prod_${tag}_${suffix}`;
    productIds.push(id);
    await db.insert(schema.storeProducts).values({
      id,
      slug: id,
      title: `Guide ${tag}`,
      status: "active",
    });
    return id;
  }
  const lockedTree = (productId: string) => ({
    ROOT: {
      type: { resolvedName: "Page" },
      isCanvas: true,
      props: {},
      nodes: ["lock"],
    },
    lock: {
      type: { resolvedName: "Locked" },
      isCanvas: true,
      props: { rule: { products: [productId] } },
      nodes: [],
      parent: "ROOT",
    },
  });
  const remove = (productId: string, cookie: string) =>
    call("DELETE", `/api/admin/store/products/${productId}`, cookie);

  try {
    const admin = await signup("locks-admin");
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, admin.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, admin.id));

    const named = await product("named");
    const free = await product("free");
    const access = {
      rule: { products: [named] },
      paywall: null,
      visible: 0,
    };

    // Locks in every place one can be.
    const pageId = `page_lock_${suffix}`;
    const blockPageId = `page_block_${suffix}`;
    pageIds.push(pageId, blockPageId);
    await db.insert(schema.pages).values([
      {
        id: pageId,
        slug: `locked-${suffix}`,
        title: "Locked",
        content: {},
        access,
      },
      {
        id: blockPageId,
        slug: `block-${suffix}`,
        title: "Block",
        // Published only: the draft has moved on, the live page hasn't.
        content: {},
        published: {
          title: "Block",
          description: "",
          content: lockedTree(named),
        },
      },
    ]);
    const folder = `shelf-${suffix}`;
    folders.push(folder);
    await db.insert(schema.pageFolderAccess).values({ folder, access });
    const answerId = `answer_${suffix}`;
    answerIds.push(answerId);
    await db.insert(schema.answers).values({
      id: answerId,
      slug: `why-${suffix}`,
      question: "Why?",
      access,
    });
    const spaceId = `space_${suffix}`;
    spaceIds.push(spaceId);
    await db.insert(schema.communitySpaces).values({
      id: spaceId,
      slug: `buyers-${suffix}`,
      name: "Buyers",
      type: "discussion",
      access: { products: [named] },
    });
    const componentId = `component_${suffix}`;
    componentIds.push(componentId);
    await db.insert(schema.siteComponents).values({
      id: componentId,
      name: "Members box",
      draft: { tree: lockedTree(named), props: [], variants: [] },
    });

    const locks = await locksNaming(db, named);
    assert.deepEqual(
      new Set(locks),
      new Set([
        `the page /locked-${suffix}`,
        `a Locked block on /block-${suffix}`,
        `the folder /${folder}/`,
        `the answer /answers/why-${suffix}`,
        "the community space “Buyers”",
        "a Locked block in the component “Members box”",
      ]),
    );
    assert.deepEqual(await locksNaming(db, free), []);

    // Refused while a lock names it, saying which (three, and how many
    // more), so its buyers aren't locked out.
    const error = await refused(await remove(named, admin.cookie), 409);
    assert.equal(error.code, "PRODUCT_IN_LOCK");
    assert.match(error.message, /and 3 more/);
    assert.match(error.message, /archive it/);
    // A product no lock names deletes as before.
    assert.equal((await remove(free, admin.cookie)).status, 204);

    // A space can't name a product the store hasn't got; one it has saves.
    const spaceInput = (slug: string, products: string[]) => ({
      name: slug,
      slug: `${slug}-${suffix}`,
      type: "discussion",
      access: { products },
    });
    const missing = await refused(
      await call(
        "POST",
        "/api/admin/community/spaces",
        admin.cookie,
        spaceInput("gone", [free]),
      ),
      400,
    );
    assert.match(missing.message, /doesn't exist any more/);
    const saved = await call(
      "POST",
      "/api/admin/community/spaces",
      admin.cookie,
      spaceInput("bought", [named]),
    );
    assert.equal(saved.status, 201, await saved.clone().text());
    spaceIds.push(((await saved.json()) as { id: string }).id);

    // Each lock taken off, the last one lets it go.
    await db
      .update(schema.pages)
      .set({ access: null, published: null })
      .where(inArray(schema.pages.id, pageIds));
    await db
      .delete(schema.pageFolderAccess)
      .where(eq(schema.pageFolderAccess.folder, folder));
    await db
      .update(schema.answers)
      .set({ access: null })
      .where(eq(schema.answers.id, answerId));
    await db
      .update(schema.communitySpaces)
      .set({ access: { signedIn: true } })
      .where(inArray(schema.communitySpaces.id, spaceIds));
    const one = await refused(await remove(named, admin.cookie), 409);
    assert.match(
      one.message,
      /^A Locked block in the component “Members box” opens for its buyers/,
    );
    await db
      .update(schema.siteComponents)
      .set({ deletedAt: new Date() })
      .where(eq(schema.siteComponents.id, componentId));
    assert.equal((await remove(named, admin.cookie)).status, 204);
  } finally {
    if (componentIds.length)
      await db
        .delete(schema.siteComponents)
        .where(inArray(schema.siteComponents.id, componentIds));
    if (spaceIds.length)
      await db
        .delete(schema.communitySpaces)
        .where(inArray(schema.communitySpaces.id, spaceIds));
    if (answerIds.length)
      await db
        .delete(schema.answers)
        .where(inArray(schema.answers.id, answerIds));
    if (folders.length)
      await db
        .delete(schema.pageFolderAccess)
        .where(inArray(schema.pageFolderAccess.folder, folders));
    if (pageIds.length)
      await db.delete(schema.pages).where(inArray(schema.pages.id, pageIds));
    if (productIds.length)
      await db
        .delete(schema.storeProducts)
        .where(inArray(schema.storeProducts.id, productIds));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
