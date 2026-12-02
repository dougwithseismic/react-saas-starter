/*
 * The workshop's code dock (PRD 108, part B): the route that reads a
 * source file answers only this machine, only an admin, and only for a file
 * in an app's or a package's src folder. The production build has no such
 * route at all (tsdown.config.ts fails the build if it does).
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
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
  designSourceRoutes,
  notLocalMessage,
  sourceChanges,
  sourceFile,
  sourceRepoRoot,
} from "../../src/modules/design/source.js";

/** A repo with a component, a secret beside it and a link out. */
function fixtureRepo() {
  const root = mkdtempSync(join(tmpdir(), "design-source-"));
  const outside = mkdtempSync(join(tmpdir(), "design-outside-"));
  mkdirSync(join(root, "packages/ui/src/components"), { recursive: true });
  mkdirSync(join(root, "apps/server/src"), { recursive: true });
  mkdirSync(join(root, "apps/web/dist"), { recursive: true });
  mkdirSync(join(root, "apps/web/src/node_modules/x"), { recursive: true });
  writeFileSync(
    join(root, "packages/ui/src/components/button.tsx"),
    "export function Button() {}\n",
  );
  writeFileSync(join(root, "apps/server/.env"), "BETTER_AUTH_SECRET=shh\n");
  writeFileSync(join(root, "apps/server/src/.env.ts"), "export {}\n");
  writeFileSync(join(root, "apps/web/dist/index.js"), "built\n");
  writeFileSync(join(root, "apps/web/src/node_modules/x/index.ts"), "x\n");
  writeFileSync(join(outside, "secret.ts"), "export const key = 1;\n");
  symlinkSync(
    join(outside, "secret.ts"),
    join(root, "apps/server/src/linked.ts"),
  );
  symlinkSync(outside, join(root, "apps/server/src/elsewhere"));
  return {
    root,
    done: () => {
      rmSync(root, { recursive: true, force: true });
      rmSync(outside, { recursive: true, force: true });
    },
  };
}

/** Better Auth's session lookup, as an admin, a member or no one. */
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

function appFor(root: string, role: string | null = "admin") {
  const app = new Hono<AppEnv>();
  app.onError(errorHandler({ error() {} } as never));
  app.route("/api", designSourceRoutes(fakeAuth(role), { root }));
  return app;
}

const local = { [CLIENT_IP_HEADER]: "127.0.0.1", cookie: "session=1" };
const get = (
  app: Hono<AppEnv>,
  file: string,
  headers: Record<string, string> = local,
  origin = "http://localhost:4300",
) =>
  app.request(
    `${origin}/api/admin/design/source?file=${encodeURIComponent(file)}`,
    { headers },
  );

test("an admin on this machine reads a component's source", async () => {
  const repo = fixtureRepo();
  try {
    const response = await get(
      appFor(repo.root),
      "packages/ui/src/components/button.tsx",
    );
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.deepEqual(await response.json(), {
      file: "packages/ui/src/components/button.tsx",
      text: "export function Button() {}\n",
    });
    // IPv6 loopback and 127.0.0.0/8 are this machine too.
    for (const ip of ["::1", "::ffff:127.0.0.1", "127.0.0.2"]) {
      const again = await get(
        appFor(repo.root),
        "packages/ui/src/components/button.tsx",
        { ...local, [CLIENT_IP_HEADER]: ip },
        "http://127.0.0.1:4300",
      );
      assert.equal(again.status, 200, ip);
    }
  } finally {
    repo.done();
  }
});

test("a request from anywhere but this machine is refused", async () => {
  const repo = fixtureRepo();
  const file = "packages/ui/src/components/button.tsx";
  try {
    const app = appFor(repo.root);
    const refused = async (
      headers: Record<string, string>,
      origin?: string,
    ) => {
      const response = await get(app, file, headers, origin);
      assert.equal(response.status, 403, JSON.stringify(headers));
      const body = (await response.json()) as { error: { message: string } };
      assert.equal(body.error.message, notLocalMessage);
    };
    // No address read from the socket, or another machine's.
    await refused({ cookie: "session=1" });
    await refused({ ...local, [CLIENT_IP_HEADER]: "192.168.1.20" });
    await refused({ ...local, [CLIENT_IP_HEADER]: "203.0.113.9" });
    // The dev server reached by another name: the LAN address, or a site
    // that rebinds its name to 127.0.0.1.
    await refused(local, "http://192.168.1.5:4300");
    await refused(local, "http://evil.example");
    // Asked from another site's page, or forwarded by a proxy for someone
    // else.
    await refused({ ...local, origin: "https://evil.example" });
    await refused({ ...local, "x-forwarded-for": "198.51.100.7" });
    await refused({ ...local, "x-real-ip": "198.51.100.7" });
    await refused({ ...local, forwarded: "for=198.51.100.7" });
  } finally {
    repo.done();
  }
});

test("only an admin reads it: not a member, and not the read-only demo account", async () => {
  const repo = fixtureRepo();
  const file = "packages/ui/src/components/button.tsx";
  try {
    assert.equal((await get(appFor(repo.root, null), file)).status, 401);
    assert.equal((await get(appFor(repo.root, "user"), file)).status, 403);
    const viewer = await get(appFor(repo.root, "viewer"), file);
    assert.equal(viewer.status, 403);
    assert.doesNotMatch(await viewer.text(), /export function Button/);
    assert.equal((await get(appFor(repo.root, "admin"), file)).status, 200);
  } finally {
    repo.done();
  }
});

test("the production build looks for the very refusal the route sends", () => {
  // tsdown.config.ts fails a build that holds this text. Reworded in one
  // place and not the other, the guard would pass every build quietly.
  const config = readFileSync(
    join(import.meta.dirname, "../../tsdown.config.ts"),
    "utf8",
  );
  const marker = /const devOnlyMarker =\s*"([^"]+)";/.exec(config)?.[1];
  assert.equal(marker, notLocalMessage);
  assert.match(config, /chunk\.code\.includes\(devOnlyMarker\)/);
});

test("only a file in an app's or a package's src folder: no way out", async () => {
  const repo = fixtureRepo();
  try {
    const app = appFor(repo.root);
    for (const path of [
      "",
      "apps/server/.env",
      "apps/server/src/.env.ts",
      "apps/server/src/../.env",
      "packages/ui/src/../../../apps/server/.env",
      "packages/ui/src/components/../../../../etc/passwd",
      "./packages/ui/src/components/button.tsx",
      "packages//ui/src/components/button.tsx",
      "packages\\ui\\src\\components\\button.tsx",
      "/etc/passwd",
      `${repo.root}/packages/ui/src/components/button.tsx`,
      "apps/web/dist/index.js",
      "apps/web/src/node_modules/x/index.ts",
      "apps/server/src/linked.ts",
      "apps/server/src/elsewhere/secret.ts",
      "packages/ui/src/components/missing.tsx",
      "packages/ui/src/components",
      "package.json",
      "packages/ui/package.json",
      `packages/ui/src/${"a/".repeat(200)}x.ts`,
    ]) {
      assert.equal(sourceFile(repo.root, path), null, path);
      const response = await get(app, path);
      assert.equal(response.status, 404, path);
    }
    // Encoded climbing is decoded first, then refused the same way.
    const encoded = await app.request(
      "http://localhost/api/admin/design/source?file=packages%2Fui%2Fsrc%2F%2E%2E%2F%2E%2E%2F%2E%2E%2Fapps%2Fserver%2F.env",
      { headers: local },
    );
    assert.equal(encoded.status, 404);
  } finally {
    repo.done();
  }
});

test("finds the real repo from its own folder", () => {
  const root = sourceRepoRoot();
  const file = sourceFile(root, "packages/ui/src/components/button.tsx");
  assert.ok(file);
  assert.match(readFileSync(file, "utf8"), /export function Button/);
});

/** A git repo on `main` with a component, then a branch that changes things. */
function gitRepo() {
  const repo = fixtureRepo();
  const run = (...args: string[]) =>
    execFileSync("git", args, { cwd: repo.root, stdio: "pipe" });
  const commit = (message: string) =>
    run(
      "-c",
      "user.name=Test",
      "-c",
      "user.email=test@example.com",
      "commit",
      "-qm",
      message,
    );
  run("init", "-q", "-b", "main");
  writeFileSync(join(repo.root, "README.md"), "Readme\n");
  writeFileSync(join(repo.root, "packages/ui/src/components/card.tsx"), "a\n");
  run("add", "packages/ui/src/components/card.tsx", "README.md");
  commit("Start");
  run("checkout", "-q", "-b", "work");
  // Committed on the branch: one file added that main never had.
  mkdirSync(join(repo.root, "apps/web/src/features/maps"), { recursive: true });
  writeFileSync(join(repo.root, "apps/web/src/features/maps/map.tsx"), "x\n");
  run("add", "apps/web/src/features/maps/map.tsx");
  commit("Map");
  // Not committed yet: a change, new files, and files that aren't source
  // (the fixture's .env and built output among them).
  writeFileSync(join(repo.root, "packages/ui/src/components/card.tsx"), "b\n");
  writeFileSync(join(repo.root, "README.md"), "Changed\n");
  return repo;
}

test("the Map's changes: source files that differ from main, for an admin on this machine", async () => {
  const repo = gitRepo();
  try {
    const changes = (role: string | null, headers = local) =>
      appFor(repo.root, role).request(
        "http://localhost:4300/api/admin/design/changes",
        { headers },
      );
    const response = await changes("admin");
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    const body = (await response.json()) as {
      root: string;
      base: string | null;
      files: { file: string; status: string }[];
    };
    assert.equal(body.root, realpathSync(repo.root));
    assert.match(body.base ?? "", /^[0-9a-f]{40}$/);
    // Names and states only: nothing outside a src folder (no README, no
    // .env, no built file, nothing under node_modules), and no contents.
    assert.deepEqual(body.files, [
      { file: "apps/server/src/linked.ts", status: "new" },
      { file: "apps/web/src/features/maps/map.tsx", status: "new" },
      { file: "packages/ui/src/components/button.tsx", status: "new" },
      { file: "packages/ui/src/components/card.tsx", status: "changed" },
    ]);
    assert.doesNotMatch(JSON.stringify(body), /export function|Changed|shh/);
    // The same gates as the code dock.
    assert.equal((await changes(null)).status, 401);
    assert.equal((await changes("user")).status, 403);
    assert.equal((await changes("viewer")).status, 403);
    const elsewhere = await changes("admin", {
      ...local,
      [CLIENT_IP_HEADER]: "192.168.1.20",
    });
    assert.equal(elsewhere.status, 403);
    assert.equal(
      ((await elsewhere.json()) as { error: { message: string } }).error
        .message,
      notLocalMessage,
    );
  } finally {
    repo.done();
  }
});

test("outside a git checkout there are no changes, and no error", async () => {
  const repo = fixtureRepo();
  try {
    assert.deepEqual(await sourceChanges(repo.root), { base: null, files: [] });
  } finally {
    repo.done();
  }
});
