/*
 * Compare with main (PRD 110, part B): the routes that serve a build of
 * main answer only this machine and only an admin, and only with the
 * build's own files. Like the code dock, the production build has no such
 * routes (tsdown.config.ts fails the build if they're in it).
 */
import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { Hono } from "hono";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import type { AppEnv } from "../../src/lib/context.js";
import { errorHandler } from "../../src/middleware/error-handler.js";
import type { Auth } from "../../src/modules/auth/auth.js";
import {
  designMainRoutes,
  mainBuildFile,
} from "../../src/modules/design/main-build.js";
import { notLocalMessage } from "../../src/modules/design/source.js";

/** A cache with main built, a secret beside it and a link out. */
function fixtureCache({ built = true } = {}) {
  const cache = mkdtempSync(join(tmpdir(), "design-main-"));
  const outside = mkdtempSync(join(tmpdir(), "design-main-outside-"));
  mkdirSync(join(cache, "dist/assets"), { recursive: true });
  mkdirSync(join(cache, "checkout/apps/server"), { recursive: true });
  if (built) {
    writeFileSync(
      join(cache, "dist/index.html"),
      '<!doctype html><html><head><script type="module" src="/api/admin/design/main/assets/index-abc.js"></script></head><body></body></html>',
    );
    writeFileSync(
      join(cache, "build.json"),
      JSON.stringify({
        ref: "origin/main",
        sha: "d52d6329",
        builtAt: "2026-12-03T10:00:00.000Z",
      }),
    );
  }
  writeFileSync(join(cache, "dist/assets/index-abc.js"), "console.log(1)\n");
  writeFileSync(join(cache, "dist/assets/index-abc.css"), "a{}\n");
  writeFileSync(join(cache, "checkout/apps/server/.env"), "SECRET=shh\n");
  writeFileSync(join(outside, "secret.js"), "secret\n");
  symlinkSync(join(outside, "secret.js"), join(cache, "dist/assets/linked.js"));
  return {
    cache,
    done: () => {
      rmSync(cache, { recursive: true, force: true });
      rmSync(outside, { recursive: true, force: true });
    },
  };
}

const fakeAuth = (role: string | null) =>
  ({
    api: {
      getSession: async () =>
        role === null
          ? null
          : {
              user: { id: "user_1", role },
              session: { id: "session_1", userId: "user_1" },
            },
    },
  }) as unknown as Auth;

function appFor(cache: string, role: string | null = "admin") {
  const app = new Hono<AppEnv>();
  app.onError(errorHandler({ error() {} } as never));
  app.route("/api", designMainRoutes(fakeAuth(role), { cache }));
  return app;
}

const local = { [CLIENT_IP_HEADER]: "127.0.0.1", cookie: "session=1" };
const get = (
  app: Hono<AppEnv>,
  path: string,
  headers: Record<string, string> = local,
  origin = "http://localhost:4300",
) => app.request(`${origin}/api/admin/design/main${path}`, { headers });

test("an admin on this machine opens main's build: what's built, its frame and its files", async () => {
  const fixture = fixtureCache();
  try {
    const app = appFor(fixture.cache);
    const status = await get(app, "");
    assert.equal(status.status, 200);
    assert.equal(status.headers.get("cache-control"), "no-store");
    assert.deepEqual(await status.json(), {
      ref: "origin/main",
      sha: "d52d6329",
      builtAt: "2026-12-03T10:00:00.000Z",
    });
    // The frame is main's page, with the boot script first, so main's
    // router draws its workshop frame with the query asked for.
    const frame = await get(app, "/frame?id=ui%3AButton&state=default");
    assert.equal(frame.status, 200);
    assert.equal(frame.headers.get("cache-control"), "no-store");
    const html = await frame.text();
    assert.match(
      html,
      /^<!doctype html><html><head><script src="\/api\/admin\/design\/main\/boot\.js"><\/script><script type="module"/,
    );
    const boot = await get(app, "/boot.js");
    assert.match(boot.headers.get("content-type") ?? "", /^text\/javascript/);
    assert.match(
      await boot.text(),
      /"\/admin\/design\/frame" \+ location\.search/,
    );
    const script = await get(app, "/assets/index-abc.js");
    assert.equal(script.status, 200);
    assert.match(script.headers.get("content-type") ?? "", /^text\/javascript/);
    assert.equal(await script.text(), "console.log(1)\n");
    // Named by its content, so kept; the frame and boot.js aren't.
    assert.equal(
      script.headers.get("cache-control"),
      "private, max-age=31536000, immutable",
    );
    assert.equal(boot.headers.get("cache-control"), "no-store");
    const sheet = await get(app, "/assets/index-abc.css");
    assert.match(sheet.headers.get("content-type") ?? "", /^text\/css/);
  } finally {
    fixture.done();
  }
});

test("main not built yet is 404, saying how to build it", async () => {
  const fixture = fixtureCache({ built: false });
  try {
    const app = appFor(fixture.cache);
    for (const path of ["", "/frame"]) {
      const response = await get(app, path);
      assert.equal(response.status, 404, path);
      assert.match(
        ((await response.json()) as { error: { message: string } }).error
          .message,
        /pnpm design:main/,
      );
    }
  } finally {
    fixture.done();
  }
});

test("a request from anywhere but this machine, or from anyone but an admin, is refused", async () => {
  const fixture = fixtureCache();
  try {
    for (const path of ["", "/frame", "/assets/index-abc.js"]) {
      for (const [headers, origin] of [
        [{ cookie: "session=1" }, undefined],
        [{ ...local, [CLIENT_IP_HEADER]: "192.168.1.20" }, undefined],
        [local, "http://192.168.1.5:4300"],
        [{ ...local, origin: "https://evil.example" }, undefined],
        [{ ...local, "x-forwarded-for": "198.51.100.7" }, undefined],
      ] as const) {
        const response = await get(
          appFor(fixture.cache),
          path,
          headers,
          origin,
        );
        assert.equal(
          response.status,
          403,
          `${path} ${JSON.stringify(headers)}`,
        );
        assert.equal(
          ((await response.json()) as { error: { message: string } }).error
            .message,
          notLocalMessage,
        );
      }
      assert.equal((await get(appFor(fixture.cache, null), path)).status, 401);
      assert.equal(
        (await get(appFor(fixture.cache, "user"), path)).status,
        403,
      );
      // The read-only demo account opens admin pages, not main's build.
      const viewer = await get(appFor(fixture.cache, "viewer"), path);
      assert.equal(viewer.status, 403);
      assert.doesNotMatch(await viewer.text(), /console\.log|d52d6329/);
    }
  } finally {
    fixture.done();
  }
});

test("only the build's own files: no way out of it", async () => {
  const fixture = fixtureCache();
  try {
    const app = appFor(fixture.cache);
    const dist = join(fixture.cache, "dist");
    for (const path of [
      "../build.json",
      "../checkout/apps/server/.env",
      "assets/../../build.json",
      ".hidden",
      "assets/linked.js",
      "assets/missing.js",
      "assets",
      "a/b/c/d/e.js",
    ])
      assert.equal(mainBuildFile(dist, path), null, path);
    for (const path of [
      "/index.html",
      "/assets/linked.js",
      "/assets/missing.js",
      "/assets/%2E%2E/%2E%2E/build.json",
      "/%2E%2E/checkout/apps/server/.env",
    ]) {
      const response = await get(app, path);
      assert.equal(response.status, 404, path);
    }
  } finally {
    fixture.done();
  }
});
