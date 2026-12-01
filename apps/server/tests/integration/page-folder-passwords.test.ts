import assert from "node:assert/strict";
import test from "node:test";
import { and, createDatabase, eq, inArray, like, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { testIp } from "./client-ip.js";

// Folder passwords (PRD 80, part H), against a database.
test("a folder's password covers the pages in it, deepest first, and goes with it when renamed", {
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
  const pageIds: string[] = [];

  async function call(
    method: string,
    path: string,
    cookie?: string,
    body?: unknown,
  ) {
    return app.request(path, {
      method,
      redirect: "manual",
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        "x-forwarded-for": testIp(),
        "user-agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15",
        ...(cookie ? { cookie } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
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
  async function ok(response: Response, status = 200) {
    assert.equal(response.status, status, await response.clone().text());
    return status === 204 ? null : response.json();
  }
  const text = async (path: string) => (await call("GET", path)).text();

  try {
    const admin = await signup("folder-admin");
    const member = await signup("folder-member");
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, admin.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, admin.id));

    const word = `vaultword${suffix}`;
    // Published pages with a word to find them by.
    async function publishedPage(slug: string) {
      const page = await ok(
        await call("POST", "/api/admin/pages", admin.cookie, {
          title: `Page ${slug}`,
          slug,
        }),
        201,
      );
      pageIds.push(page.id);
      await ok(
        await call("PATCH", `/api/admin/pages/${page.id}`, admin.cookie, {
          content: {
            ROOT: {
              type: { resolvedName: "Page" },
              isCanvas: true,
              props: {},
              nodes: ["hero"],
            },
            hero: {
              type: { resolvedName: "Heading" },
              props: { text: `${word} on ${slug}`, level: 1 },
              nodes: [],
              parent: "ROOT",
            },
          },
        }),
      );
      await ok(
        await call("POST", `/api/admin/pages/${page.id}/publish`, admin.cookie),
      );
      return page as { id: string; slug: string };
    }
    const vault = `vault-${suffix}`;
    const plan = await publishedPage(`${vault}/plan`);
    const notes = await publishedPage(`${vault}/inner/notes`);
    const own = await publishedPage(`${vault}/own`);
    // Starts like the folder, but isn't in it.
    const beside = await publishedPage(`${vault}-beside`);
    // Outside the folder, with its own password: the same one.
    const outside = await publishedPage(`outside-${suffix}`);

    const view = async (slug: string, cookie?: string) => {
      const response = await call(
        "GET",
        `/api/pages?path=${encodeURIComponent(`/${slug}`)}`,
        cookie,
      );
      const body = await ok(response);
      return { locked: body.locked === true, body, response };
    };
    const unlock = (slug: string, password: string) =>
      call("POST", "/api/pages/unlock", undefined, {
        path: `/${slug}`,
        password,
      });
    const passOf = (response: Response) =>
      (response.headers.get("set-cookie") ?? "").split(";")[0] as string;
    const setFolder = (cookie: string, folder: string, value: string | null) =>
      call("PUT", "/api/admin/page-folders/password", cookie, {
        folder,
        password: value,
      });
    const list = async () =>
      (await ok(await call("GET", "/api/admin/pages", admin.cookie))) as {
        pages: {
          id: string;
          slug: string;
          passwordProtected: boolean;
          passwordFolder: string | null;
        }[];
        folderPasswords: string[];
      };
    const listed = async (id: string) =>
      (await list()).pages.find((entry) => entry.id === id);
    const find = async (query: string) =>
      (
        await ok(
          await call("GET", `/api/site/search?q=${encodeURIComponent(query)}`),
        )
      ).results.map((result: { path: string }) => result.path) as string[];

    assert.equal((await view(plan.slug)).locked, false);
    assert.ok((await text("/sitemap.xml")).includes(`/${plan.slug}<`));
    assert.ok((await find(word)).includes(`/${plan.slug}`));

    // Only admins set it, it's checked, and only for a folder with pages.
    const password = `folder-pass-${suffix}`;
    assert.equal((await setFolder(member.cookie, vault, password)).status, 403);
    assert.equal((await setFolder(admin.cookie, vault, "abc")).status, 400);
    assert.equal(
      (await setFolder(admin.cookie, `empty-${suffix}`, password)).status,
      404,
    );
    await ok(await setFolder(admin.cookie, vault, password), 204);
    const [row] = await db
      .select()
      .from(schema.pageFolderPasswords)
      .where(eq(schema.pageFolderPasswords.folder, vault));
    assert.ok(row && !row.passwordHash.includes(password), "stored hashed");
    assert.equal(row.updatedBy, admin.id);
    const [audit] = await db
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.actorId, admin.id),
          eq(schema.auditLog.action, "page.folder_password_changed"),
        ),
      );
    assert.ok(audit, "audited");
    assert.ok(!JSON.stringify(audit).includes(password), "without it");

    // The list says which pages it covers; the page beside it isn't one.
    const after = await list();
    assert.ok(after.folderPasswords.includes(vault));
    const entry = (id: string) => after.pages.find((page) => page.id === id);
    assert.equal(entry(plan.id)?.passwordFolder, vault);
    assert.equal(entry(plan.id)?.passwordProtected, false);
    assert.equal(entry(notes.id)?.passwordFolder, vault);
    assert.equal(entry(beside.id)?.passwordFolder, null);

    // Visitors get the lock in the folder, the page beside it as it is.
    const locked = await view(plan.slug);
    assert.equal(locked.locked, true);
    assert.ok(!JSON.stringify(locked.body).includes(word), "no content");
    assert.equal(
      locked.response.headers.get("cache-control"),
      "private, no-store",
    );
    assert.equal((await view(notes.slug)).locked, true);
    assert.equal((await view(beside.slug)).locked, false);
    // Out of the sitemap, the assistant files and site search.
    const sitemap = await text("/sitemap.xml");
    assert.ok(!sitemap.includes(`/${plan.slug}<`));
    assert.ok(!sitemap.includes(`/${notes.slug}<`));
    assert.ok(sitemap.includes(`/${beside.slug}<`));
    assert.ok(!(await text("/llms.txt")).includes(`/${plan.slug})`));
    assert.ok(
      !(await text("/llms-full.txt")).includes(`${word} on ${plan.slug}`),
    );
    const found = await find(word);
    assert.ok(!found.includes(`/${plan.slug}`));
    assert.ok(found.includes(`/${beside.slug}`));
    // Its audiences get nothing either.
    await db.insert(schema.pageRules).values({
      id: crypto.randomUUID(),
      pageId: plan.id,
      segment: "device",
      value: "desktop",
      label: "Desktop",
      content: {
        ROOT: {
          type: { resolvedName: "Page" },
          isCanvas: true,
          props: {},
          nodes: [],
        },
      },
    });
    const personalise = async (cookie?: string) =>
      (
        await ok(
          await call("POST", "/api/site/personalise", cookie, {
            slug: plan.slug,
          }),
        )
      ).content;
    assert.equal(await personalise(), null);

    // One right entry opens every page that asks for the folder's password.
    assert.equal((await unlock(plan.slug, "not-it")).status, 400);
    const right = await unlock(plan.slug, password);
    assert.equal(right.status, 204, await right.clone().text());
    const pass = passOf(right);
    assert.match(pass, new RegExp(`^page_pass_folder\\.vault-${suffix}=`));
    assert.match(right.headers.get("set-cookie") ?? "", /HttpOnly/);
    assert.equal((await view(plan.slug, pass)).locked, false);
    assert.equal((await view(notes.slug, pass)).locked, false);
    assert.ok(await personalise(pass), "the audience's copy, once in");
    // A forged folder cookie is still the lock.
    const forged = `${pass.split("=")[0]}=9999999999.forged`;
    assert.equal((await view(plan.slug, forged)).locked, true);

    // It never opens a page outside, even one with the same password.
    await ok(
      await call(
        "PUT",
        `/api/admin/pages/${outside.id}/password`,
        admin.cookie,
        {
          password,
        },
      ),
    );
    assert.equal((await view(outside.slug, pass)).locked, true);

    // A page's own password wins over its folder's.
    const ownPassword = `own-pass-${suffix}`;
    await ok(
      await call("PUT", `/api/admin/pages/${own.id}/password`, admin.cookie, {
        password: ownPassword,
      }),
    );
    assert.equal((await listed(own.id))?.passwordProtected, true);
    assert.equal((await view(own.slug, pass)).locked, true);
    assert.equal((await unlock(own.slug, password)).status, 400);
    const ownRight = await unlock(own.slug, ownPassword);
    assert.equal(ownRight.status, 204);
    assert.match(passOf(ownRight), new RegExp(`^page_pass_${own.id}=`));

    // The deepest folder's wins over the folders above it.
    const inner = `${vault}/inner`;
    const innerPassword = `inner-pass-${suffix}`;
    await ok(await setFolder(admin.cookie, inner, innerPassword), 204);
    assert.equal((await listed(notes.id))?.passwordFolder, inner);
    assert.equal((await view(notes.slug, pass)).locked, true);
    assert.equal((await unlock(notes.slug, password)).status, 400);
    const innerRight = await unlock(notes.slug, innerPassword);
    assert.equal(innerRight.status, 204);
    const innerPass = passOf(innerRight);
    assert.match(innerPass, /^page_pass_folder\.vault-[0-9a-f]+\.inner=/);
    assert.equal((await view(notes.slug, innerPass)).locked, false);
    assert.equal((await view(plan.slug, innerPass)).locked, true);
    assert.equal((await view(plan.slug, pass)).locked, false);

    // Renaming the folder carries its password and the inner folder's.
    const safe = `safe-${suffix}`;
    const folderPages = (await list()).pages.filter((page) =>
      page.slug.startsWith(`${vault}/`),
    );
    const rename = (to: string, pages = folderPages) =>
      call("POST", "/api/admin/pages/move", admin.cookie, {
        moves: pages.map((page) => ({
          id: page.id,
          slug: to + page.slug.slice(vault.length),
        })),
        folder: { from: vault, to },
      });
    // Not when a page of the folder would be left behind with no password.
    const partial = await rename(safe, folderPages.slice(0, 1));
    assert.equal(partial.status, 409, await partial.clone().text());
    assert.match((await partial.json()).error.message, /Reload/);
    assert.equal((await listed(plan.id))?.slug, plan.slug, "nothing moved");
    const renamed = await ok(await rename(safe));
    assert.ok(renamed.folderPasswords.includes(safe));
    assert.ok(renamed.folderPasswords.includes(`${safe}/inner`));
    assert.ok(!renamed.folderPasswords.includes(vault));
    const safePlan = `${safe}/plan`;
    assert.equal((await view(safePlan)).locked, true);
    assert.equal((await unlock(safePlan, password)).status, 204);
    assert.equal(
      (await unlock(`${safe}/inner/notes`, innerPassword)).status,
      204,
    );
    assert.equal((await unlock(`${safe}/own`, ownPassword)).status, 204);

    // A page moved out stops asking.
    await ok(
      await call("POST", "/api/admin/pages/move", admin.cookie, {
        moves: [{ id: plan.id, slug: `plan-${suffix}` }],
      }),
    );
    assert.equal((await view(`plan-${suffix}`)).locked, false);
    assert.equal((await listed(plan.id))?.passwordFolder, null);

    // A folder left without pages loses its password: a page made there
    // later is open until someone asks again.
    await ok(
      await call("POST", "/api/admin/pages/move", admin.cookie, {
        moves: [{ id: notes.id, slug: `${safe}/notes` }],
      }),
    );
    assert.ok(!(await list()).folderPasswords.includes(`${safe}/inner`));
    assert.equal((await listed(notes.id))?.passwordFolder, safe);

    // A copy that lands outside the folder keeps its password as its own;
    // one that stays in the folder asks for the folder's.
    const index = await publishedPage(safe);
    assert.equal((await listed(index.id))?.passwordFolder, safe);
    const duplicate = async (id: string) => {
      const copy = await ok(
        await call("POST", `/api/admin/pages/${id}/duplicate`, admin.cookie),
        201,
      );
      pageIds.push(copy.id);
      return copy as { id: string; slug: string };
    };
    const indexCopy = await duplicate(index.id);
    assert.equal(indexCopy.slug, `${safe}-copy`);
    assert.equal((await listed(indexCopy.id))?.passwordProtected, true);
    await ok(
      await call(
        "POST",
        `/api/admin/pages/${indexCopy.id}/publish`,
        admin.cookie,
      ),
    );
    assert.equal((await view(indexCopy.slug)).locked, true);
    assert.equal((await unlock(indexCopy.slug, password)).status, 204);
    const notesCopy = await duplicate(notes.id);
    const notesEntry = await listed(notesCopy.id);
    assert.equal(notesEntry?.passwordProtected, false);
    assert.equal(notesEntry?.passwordFolder, safe);

    // The home page is in no folder, so a "home" folder renames without it.
    const [home] = await db
      .select({ id: schema.pages.id })
      .from(schema.pages)
      .where(eq(schema.pages.slug, "home"));
    if (!home) {
      const made = await ok(
        await call("POST", "/api/admin/pages", admin.cookie, {
          title: "Home",
          slug: "home",
        }),
        201,
      );
      pageIds.push(made.id);
    }
    const underHome = await publishedPage(`home/inside-${suffix}`);
    await ok(await setFolder(admin.cookie, "home", password), 204);
    try {
      const moved = await ok(
        await call("POST", "/api/admin/pages/move", admin.cookie, {
          moves: [
            { id: underHome.id, slug: `start-${suffix}/inside-${suffix}` },
          ],
          folder: { from: "home", to: `start-${suffix}` },
        }),
      );
      assert.ok(moved.folderPasswords.includes(`start-${suffix}`));
      assert.ok(!moved.folderPasswords.includes("home"));
    } finally {
      await db
        .delete(schema.pageFolderPasswords)
        .where(eq(schema.pageFolderPasswords.folder, "home"));
    }

    // Removed, the folder is open and listed again.
    await ok(await setFolder(admin.cookie, safe, null), 204);
    assert.ok(!(await list()).folderPasswords.includes(safe));
    assert.equal((await view(`${safe}/notes`)).locked, false);
    assert.ok((await text("/sitemap.xml")).includes(`/${safe}/notes<`));
  } finally {
    if (pageIds.length)
      await db.delete(schema.pages).where(inArray(schema.pages.id, pageIds));
    await db
      .delete(schema.pageFolderPasswords)
      .where(like(schema.pageFolderPasswords.folder, `%${suffix}%`));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
