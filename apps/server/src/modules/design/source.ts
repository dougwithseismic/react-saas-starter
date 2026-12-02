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
 */
import { realpathSync, statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { designSourceLimits } from "@repo/contracts";
import type { Context } from "hono";
import { Hono } from "hono";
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
  let real: string;
  let realRoot: string;
  try {
    realRoot = realpathSync(root);
    real = realpathSync(resolve(realRoot, requested));
  } catch {
    return null;
  }
  // Where it really is, past any symlink, must pass the same test.
  const inside = relative(realRoot, real).split(sep).join("/");
  if (inside.startsWith("../") || isAbsolute(inside)) return null;
  if (!inSourceTree(inside)) return null;
  try {
    return statSync(real).isFile() ? real : null;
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

/** GET /api/admin/design/source?file=<repo-relative path> */
export function designSourceRoutes(
  auth: Auth,
  options: { root?: string } = {},
) {
  const app = new Hono<AppEnv>();
  const root = options.root ?? sourceRepoRoot();
  app.get(
    "/admin/design/source",
    async (c, next) => {
      if (!isLocalRequest(c))
        throw new HTTPException(403, { message: notLocalMessage });
      await next();
    },
    requireAdmin(auth),
    // An admin's alone: the read-only demo account opens admin pages, not
    // the source.
    async (c, next) => {
      if (c.get("session")?.user.role !== "admin")
        throw new HTTPException(403, {
          message: "Only an admin can read source files.",
        });
      await next();
    },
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
