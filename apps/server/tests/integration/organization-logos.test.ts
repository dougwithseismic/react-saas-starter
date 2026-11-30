import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { readOnlyMessage } from "@repo/contracts";
import { and, createDatabase, eq, inArray, schema } from "@repo/db";
import sharp from "sharp";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { logoAsset } from "../../src/modules/organizations/logo.js";
import { CookieJar } from "../fixtures/passkey.js";

test("organisation logos: owners and admins upload one, everyone sees it, and replaced or deleted logos go", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const mediaDir = await mkdtemp(join(tmpdir(), "org-logos-"));
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    MEDIA_DIR: mediaDir,
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const analytics = { capture() {}, identify() {}, async shutdown() {} };
  const auth = createAuth(db, env, analytics);
  const app = createApp(db, auth, env);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const users: string[] = [];
  const organizations: string[] = [];
  let address = 0;
  const ip = () =>
    `10.90.${Math.floor(address / 250)}.${(address++ % 250) + 1}`;

  async function request(
    method: string,
    path: string,
    options: {
      cookie?: string;
      json?: unknown;
      bytes?: Uint8Array<ArrayBuffer>;
    } = {},
  ) {
    return app.request(path, {
      method,
      headers: {
        origin: env.APP_ORIGIN,
        [CLIENT_IP_HEADER]: ip(),
        ...(options.json === undefined
          ? {}
          : { "content-type": "application/json" }),
        ...(options.bytes
          ? { "content-type": "application/octet-stream" }
          : {}),
        ...(options.cookie ? { cookie: options.cookie } : {}),
      },
      ...(options.json === undefined
        ? {}
        : { body: JSON.stringify(options.json) }),
      ...(options.bytes ? { body: options.bytes } : {}),
    });
  }
  async function account(name: string) {
    const response = await request("POST", "/api/auth/sign-up/email", {
      json: {
        email: `${name}-${suffix}@example.com`,
        name,
        password: "correct-horse-battery-staple",
      },
    });
    assert.equal(response.status, 200, await response.clone().text());
    const result = (await response.json()) as { user: { id: string } };
    users.push(result.user.id);
    return { id: result.user.id, cookie: new CookieJar(response).header() };
  }
  const files = async () =>
    (await readdir(mediaDir, { recursive: true })).filter((name) =>
      name.endsWith(".webp"),
    );
  // One organisation's own logo files.
  const filesOf = async (id: string) =>
    (
      await readdir(
        join(mediaDir, "logos", logoAsset(env.BETTER_AUTH_SECRET, id)),
        { recursive: true },
      ).catch(() => [] as string[])
    ).filter((name) => name.endsWith(".webp"));
  const logoOf = async (id: string) =>
    (
      await db
        .select({ logo: schema.organization.logo })
        .from(schema.organization)
        .where(eq(schema.organization.id, id))
    )[0]?.logo ?? null;

  try {
    const owner = await account("owner");
    const admin = await account("admin");
    const member = await account("member");
    const viewer = await account("viewer");
    await db
      .update(schema.user)
      .set({ role: "viewer" })
      .where(eq(schema.user.id, viewer.id));
    const made = await request("POST", "/api/auth/organization/create", {
      cookie: owner.cookie,
      json: { name: "Logo Co", slug: `logo-co-${suffix}` },
    });
    assert.equal(made.status, 200, await made.clone().text());
    const org = (await made.json()) as { id: string };
    organizations.push(org.id);
    await db.insert(schema.member).values(
      (
        [
          [admin.id, "admin"],
          [member.id, "member"],
          [viewer.id, "owner"],
        ] as const
      ).map(([userId, role]) => ({
        id: `m-${role}-${userId.slice(0, 8)}-${suffix}`,
        organizationId: org.id,
        userId,
        role,
      })),
    );
    const path = `/api/organizations/${org.id}/logo`;
    const png = await sharp({
      create: { width: 600, height: 300, channels: 3, background: "#3355ff" },
    })
      .png()
      .toBuffer();

    // The owner uploads one: a 256 px square WebP at a new address.
    const saved = await request("PUT", path, {
      cookie: owner.cookie,
      bytes: png,
    });
    assert.equal(saved.status, 200, await saved.clone().text());
    const { logo } = (await saved.json()) as { logo: string };
    // In the organisation's own folder, named by the server's secret.
    assert.match(
      logo,
      new RegExp(
        `^/api/organization-logos/${logoAsset(env.BETTER_AUTH_SECRET, org.id)}/[0-9a-f]{8}\\.webp$`,
      ),
    );
    assert.equal(await logoOf(org.id), logo);
    const served = await request("GET", logo);
    assert.equal(served.status, 200);
    assert.equal(served.headers.get("content-type"), "image/webp");
    assert.match(served.headers.get("cache-control") ?? "", /immutable/);
    const meta = await sharp(
      new Uint8Array(await served.arrayBuffer()),
    ).metadata();
    assert.deepEqual(
      [meta.format, meta.width, meta.height],
      ["webp", 256, 256],
    );
    assert.equal((await files()).length, 1);

    // It's recorded in the organisation's audit log.
    const recorded = await db
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.actorId, owner.id),
          eq(schema.auditLog.action, "organization.updated"),
        ),
      );
    assert.equal(recorded.length, 1);
    assert.equal(recorded[0]?.targetId, org.id);

    // An admin replaces it; the old file goes.
    const replaced = await request("PUT", path, {
      cookie: admin.cookie,
      bytes: png,
    });
    assert.equal(replaced.status, 200, await replaced.clone().text());
    const next = ((await replaced.json()) as { logo: string }).logo;
    assert.notEqual(next, logo);
    assert.equal((await request("GET", logo)).status, 404);
    assert.equal((await files()).length, 1);

    // Members can't, the read-only demo account can't, and nothing but an
    // image is taken.
    const byMember = await request("PUT", path, {
      cookie: member.cookie,
      bytes: png,
    });
    assert.equal(byMember.status, 403);
    const byViewer = await request("PUT", path, {
      cookie: viewer.cookie,
      bytes: png,
    });
    assert.equal(byViewer.status, 403);
    assert.equal(
      ((await byViewer.json()) as { error: { message: string } }).error.message,
      readOnlyMessage,
    );
    const notImage = await request("PUT", path, {
      cookie: owner.cookie,
      bytes: new TextEncoder().encode(
        "<svg xmlns='http://www.w3.org/2000/svg'/>",
      ),
    });
    assert.equal(notImage.status, 415);
    assert.equal((await request("PUT", path, { bytes: png })).status, 401);

    // A logo can't point at another site.
    const outside = await request("POST", "/api/auth/organization/update", {
      cookie: owner.cookie,
      json: {
        organizationId: org.id,
        data: { logo: "https://tracker.example.net/pixel.gif" },
      },
    });
    assert.equal(outside.status, 400);
    assert.equal(await logoOf(org.id), next);

    // Nor at another organisation's file: not when creating one, not when
    // updating, and not a made-up address in its own folder either.
    const rival = await account("rival");
    const copied = await request("POST", "/api/auth/organization/create", {
      cookie: rival.cookie,
      json: { name: "Rival Co", slug: `rival-co-${suffix}`, logo: next },
    });
    assert.equal(copied.status, 400);
    const rivalMade = await request("POST", "/api/auth/organization/create", {
      cookie: rival.cookie,
      json: { name: "Rival Co", slug: `rival-co-${suffix}` },
    });
    assert.equal(rivalMade.status, 200, await rivalMade.clone().text());
    const rivalOrg = (await rivalMade.json()) as { id: string };
    organizations.push(rivalOrg.id);
    for (const logo of [
      next,
      `/api/organization-logos/${logoAsset(env.BETTER_AUTH_SECRET, rivalOrg.id)}/00000000.webp`,
    ]) {
      const set = await request("POST", "/api/auth/organization/update", {
        cookie: rival.cookie,
        json: { organizationId: rivalOrg.id, data: { logo } },
      });
      assert.equal(set.status, 400, logo);
    }
    // Even with Logo Co's address in its row, the rival's uploads, removal
    // and deletion only ever touch its own folder.
    const plant = () =>
      db
        .update(schema.organization)
        .set({ logo: next })
        .where(eq(schema.organization.id, rivalOrg.id));
    await plant();
    const rivalPath = `/api/organizations/${rivalOrg.id}/logo`;
    assert.equal(
      (await request("PUT", rivalPath, { cookie: rival.cookie, bytes: png }))
        .status,
      200,
    );
    assert.equal(
      (await request("DELETE", rivalPath, { cookie: rival.cookie })).status,
      200,
    );
    await plant();
    const rivalGone = await request("POST", "/api/auth/organization/delete", {
      cookie: rival.cookie,
      json: { organizationId: rivalOrg.id },
    });
    assert.equal(rivalGone.status, 200, await rivalGone.clone().text());
    assert.equal((await request("GET", next)).status, 200);
    assert.equal((await filesOf(org.id)).length, 1);

    // Clearing it through Better Auth's own endpoint deletes the file too.
    const cleared = await request("POST", "/api/auth/organization/update", {
      cookie: owner.cookie,
      json: { organizationId: org.id, data: { logo: null } },
    });
    assert.equal(cleared.status, 200, await cleared.clone().text());
    assert.equal(await logoOf(org.id), null);
    assert.deepEqual(await filesOf(org.id), []);

    // A file left by an upload that never finished goes with the next one,
    // and two uploads at once leave one logo with one file.
    const stray = join(
      mediaDir,
      "logos",
      logoAsset(env.BETTER_AUTH_SECRET, org.id),
      "deadbeef",
    );
    await mkdir(stray, { recursive: true });
    await writeFile(join(stray, "256.webp"), "left behind");
    const both = await Promise.all(
      [owner, admin].map((who) =>
        request("PUT", path, { cookie: who.cookie, bytes: png }),
      ),
    );
    assert.deepEqual(
      both.map((response) => response.status),
      [200, 200],
    );
    const current = await logoOf(org.id);
    assert.ok(current);
    assert.deepEqual(await filesOf(org.id), [
      `${current.split("/").at(-1)?.replace(".webp", "")}/256.webp`,
    ]);
    assert.equal((await request("GET", current)).status, 200);

    // Removing it goes back to initials and deletes the file.
    const removed = await request("DELETE", path, { cookie: owner.cookie });
    assert.equal(removed.status, 200, await removed.clone().text());
    assert.equal(await logoOf(org.id), null);
    assert.equal((await files()).length, 0);

    // Deleting the organisation deletes its logo.
    await request("PUT", path, { cookie: owner.cookie, bytes: png });
    assert.equal((await files()).length, 1);
    const deleted = await request("POST", "/api/auth/organization/delete", {
      cookie: owner.cookie,
      json: { organizationId: org.id },
    });
    assert.equal(deleted.status, 200, await deleted.clone().text());
    assert.equal((await files()).length, 0);
  } finally {
    if (organizations.length)
      await db
        .delete(schema.organization)
        .where(inArray(schema.organization.id, organizations));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
    await rm(mediaDir, { recursive: true, force: true });
  }
});
