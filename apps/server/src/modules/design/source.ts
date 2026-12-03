/*
 * The workshop's code dock (PRD 108, part B): a component's source file,
 * read-only, for an admin working on their own machine.
 *
 * Only a development server has this route. app.ts mounts it outside
 * production, and the production build drops this module altogether:
 * tsdown.config.ts defines SERVER_BUILD, which removes the branch that
 * mounts it, and fails the build if the route is still in the bundle.
 * Production never serves source code.
 *
 * It answers only a request from this machine, by its address and its
 * host name both (a phone on the same network reaching the dev server, or
 * a site rebinding its name to 127.0.0.1, is refused), and only for a file
 * in an app's or a package's `src` folder: no `..`, no absolute paths, no
 * hidden files, no symlinks out, no node_modules.
 *
 * The Map's developer extras (PRD 107, part C) live here too, behind the
 * same gates and gone from production with the rest: which source files
 * differ from `main` (git's view, names only), and where the repo is on
 * this machine, for Open in editor.
 */
import { execFile } from "node:child_process";
import { realpathSync, statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { promisify } from "node:util";
import { type DesignChange, designSourceLimits } from "@repo/contracts";
import type { Context } from "hono";
import { Hono } from "hono";
import { createMiddleware } from "hono/factory";
import { HTTPException } from "hono/http-exception";
import { CLIENT_IP_HEADER, normalizeIp } from "../../lib/client-ip.js";
import type { AppEnv } from "../../lib/context.js";
import { requireAdmin } from "../../middleware/admin.js";
import type { Auth } from "../auth/auth.js";

/**
 * The refusal for anyone not on this machine. The production build looks
 * for it, word for word (tsdown.config.ts; a test keeps the two the same).
 */
export const notLocalMessage =
  "The code dock only answers requests from this machine.";

const sourceTree = /^(?:apps|packages)\/[a-z0-9][\w.-]*\/src\//;
const sourceFileName = /\.(?:tsx?|jsx?|mts|cts|css)$/;

/** Inside an app's or a package's source tree, as a repo-relative path. */
function inSourceTree(path: string) {
  const parts = path.split("/");
  return (
    sourceTree.test(path) &&
    sourceFileName.test(path) &&
    parts.every(
      (part) => part !== "" && !part.startsWith(".") && part !== "node_modules",
    )
  );
}

/** The repo: apps/server/src/modules/design is five folders down. */
export function sourceRepoRoot() {
  return resolve(import.meta.dirname, "../../../../..");
}

/**
 * The file a request names, as an absolute path on disk, or null when it
 * isn't a source file in the repo's apps or packages: a path that climbs
 * out, an absolute one, a hidden or built file, or a symlink that leads
 * anywhere else.
 */
export function sourceFile(root: string, requested: string): string | null {
  if (!requested || requested.length > designSourceLimits.path) return null;
  if (/[\0\\]/.test(requested) || isAbsolute(requested)) return null;
  if (!inSourceTree(requested)) return null;
  const found = realFileUnder(root, requested);
  // Where it really is, past any symlink, must pass the same test.
  return found && inSourceTree(found.inside) ? found.file : null;
}

/**
 * Where a relative path really leads under `root`, past any symlink: the
 * file's absolute path and its path from the root (with `/`), or null when
 * it leads out of the root or isn't a file. Compare with main's build
 * (main-build.ts) is read through it too.
 */
export function realFileUnder(
  root: string,
  requested: string,
): { file: string; inside: string } | null {
  try {
    const realRoot = realpathSync(root);
    const file = realpathSync(resolve(realRoot, requested));
    const inside = relative(realRoot, file).split(sep).join("/");
    if (!inside || inside === ".." || inside.startsWith("../")) return null;
    if (isAbsolute(inside) || !statSync(file).isFile()) return null;
    return { file, inside };
  } catch {
    return null;
  }
}

const loopbackNames = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);
const isLoopbackName = (name: string) =>
  loopbackNames.has(name) || name.endsWith(".localhost");

function isLoopbackAddress(value: string | undefined) {
  const ip = value && normalizeIp(value);
  return Boolean(ip && (ip === "::1" || /^127\./.test(ip)));
}

/**
 * Whether the request comes from this machine. The client address is the
 * one the server's entry point read from the socket (index.ts sets it and
 * drops any the request sent), and the host name must be this machine's
 * too, so a dev server reached from another device, through a proxy or by
 * a name rebound to 127.0.0.1 says no.
 */
export function isLocalRequest(c: Context<AppEnv>) {
  if (!isLoopbackAddress(c.req.header(CLIENT_IP_HEADER))) return false;
  const host = new URL(c.req.url).hostname.toLowerCase();
  if (!isLoopbackName(host)) return false;
  const origin = c.req.header("origin");
  if (origin) {
    try {
      if (!isLoopbackName(new URL(origin).hostname.toLowerCase())) return false;
    } catch {
      return false;
    }
  }
  // A proxy in between must have been on this machine too.
  for (const name of ["x-forwarded-for", "x-real-ip"]) {
    const value = c.req.header(name);
    if (value && !value.split(",").every((ip) => isLoopbackAddress(ip)))
      return false;
  }
  return !c.req.header("forwarded");
}

const git = promisify(execFile);

/** Runs git in the repo, with no shell, briefly; null if it fails. */
async function runGit(root: string, args: string[]) {
  try {
    const { stdout } = await git("git", args, {
      cwd: root,
      timeout: 5000,
      maxBuffer: 8 * 1024 * 1024,
    });
    return stdout;
  } catch {
    return null;
  }
}

/** `main`'s commit HEAD branched from: the local branch, else the remote's. */
async function mainBase(root: string) {
  for (const ref of ["main", "origin/main"]) {
    const base = await runGit(root, ["merge-base", "HEAD", ref]);
    if (base?.trim()) return base.trim();
  }
  return null;
}

/**
 * The Map's developer extras (PRD 107, part C): the source files that
 * differ from `main`, committed on this branch or not yet, as `new` (not
 * on `main`) or `changed`. Deleted files have no card and are left out, and
 * so is anything outside an app's or a package's `src` folder. Outside a
 * git checkout there are none.
 */
export async function sourceChanges(root: string) {
  const files = new Map<string, DesignChange["status"]>();
  const note = (status: DesignChange["status"], path: string | undefined) => {
    if (!path || !inSourceTree(path)) return;
    if (files.get(path) !== "new") files.set(path, status);
  };
  // What's committed since `main`, and what isn't committed, at once.
  const committed = async () => {
    const base = await mainBase(root);
    const diff = base
      ? await runGit(root, [
          "diff",
          "--name-status",
          "--no-renames",
          "-z",
          base,
          "HEAD",
        ])
      : null;
    return { base, diff };
  };
  const [{ base, diff }, status] = await Promise.all([
    committed(),
    runGit(root, [
      "status",
      "--porcelain=v1",
      "-z",
      "--untracked-files=all",
      "--no-renames",
    ]),
  ]);
  const parts = diff?.split("\0") ?? [];
  for (let at = 0; at + 1 < parts.length; at += 2) {
    const code = parts[at] ?? "";
    if (code.startsWith("D")) continue;
    note(code.startsWith("A") ? "new" : "changed", parts[at + 1]);
  }
  for (const entry of status?.split("\0") ?? []) {
    if (entry.length < 4) continue;
    const code = entry.slice(0, 2);
    if (code.includes("D")) continue;
    note(
      code === "??" || code.includes("A") ? "new" : "changed",
      entry.slice(3),
    );
  }
  return {
    base,
    files: [...files]
      .map(([file, change]) => ({ file, status: change }))
      .sort((a, b) => a.file.localeCompare(b.file)),
  };
}

/**
 * The local-only gates every route here shares, and compare with main's
 * (main-build.ts): this machine, an admin's session, and the admin role
 * itself. Its refusal is `notLocalMessage`, which fails the production
 * build, so any route behind it is kept out of production.
 */
export function localAdmin(auth: Auth, refusal: string) {
  return [
    createMiddleware<AppEnv>(async (c, next) => {
      if (!isLocalRequest(c))
        throw new HTTPException(403, { message: notLocalMessage });
      await next();
    }),
    requireAdmin(auth),
    // An admin's alone: the read-only demo account opens admin pages, not
    // the source.
    createMiddleware<AppEnv>(async (c, next) => {
      if (c.get("session")?.user.role !== "admin")
        throw new HTTPException(403, { message: refusal });
      await next();
    }),
  ] as const;
}

/**
 * GET /api/admin/design/source?file=<repo-relative path>, and the Map's
 * GET /api/admin/design/changes (PRD 107, part C).
 */
export function designSourceRoutes(
  auth: Auth,
  options: { root?: string } = {},
) {
  const app = new Hono<AppEnv>();
  const root = options.root ?? sourceRepoRoot();
  app.get(
    "/admin/design/changes",
    ...localAdmin(auth, "Only an admin can see what changed in the code."),
    async (c) => {
      const changes = await sourceChanges(root);
      c.header("cache-control", "no-store");
      return c.json({ root: realpathSync(root), ...changes }, 200);
    },
  );
  app.get(
    "/admin/design/source",
    ...localAdmin(auth, "Only an admin can read source files."),
    async (c) => {
      const requested = c.req.query("file") ?? "";
      const file = sourceFile(root, requested);
      if (!file)
        throw new HTTPException(404, {
          message: "There's no source file at that path.",
        });
      if (statSync(file).size > designSourceLimits.bytes)
        throw new HTTPException(413, {
          message: "That file is too large to show.",
        });
      const text = await readFile(file, "utf8");
      c.header("cache-control", "no-store");
      return c.json({ file: requested, text }, 200);
    },
  );
  return app;
}
