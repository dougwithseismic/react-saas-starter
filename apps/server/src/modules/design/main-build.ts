/*
 * Compare with main (PRD 110, part B): a component on the working branch
 * against the same component on `main`, for an admin on their own machine.
 *
 * `pnpm design:main` builds main's web app into the repo's
 * `node_modules/.cache/design-main` (scripts/design-main.ts). This serves
 * that build on the app's own origin, so a compare frame can draw main's
 * workshop frame beside the branch's, through the same message protocol.
 *
 * Behind the code dock's gate (source.ts): a development server only
 * (app.ts mounts it outside production, and the production build drops the
 * module: the gate's refusal is what tsdown.config.ts fails the build on),
 * a request from this machine only, and an admin's alone.
 */
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { designMainBuildSchema } from "@repo/contracts";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { getMimeType } from "hono/utils/mime";
import type { AppEnv } from "../../lib/context.js";
import type { Auth } from "../auth/auth.js";
import { localAdmin, realFileUnder, sourceRepoRoot } from "./source.js";

/** Where main's build is served from: its assets are built for this base. */
export const mainBuildBase = "/api/admin/design/main/";

/** Where `pnpm design:main` keeps main's checkout and build. */
export const mainBuildCache = (root = sourceRepoRoot()) =>
  resolve(root, "node_modules/.cache/design-main");

const fileSegment = /^[\w][\w.-]{0,199}$/;

/**
 * A file of the build a request names, as an absolute path, or null: at
 * most four folders down, no hidden or `..` parts, and nowhere a symlink
 * leads out of the build.
 */
export function mainBuildFile(dist: string, requested: string): string | null {
  const parts = requested.split("/");
  if (parts.length > 4 || !parts.every((part) => fileSegment.test(part)))
    return null;
  if (parts.some((part) => part.includes(".."))) return null;
  return realFileUnder(dist, requested)?.file ?? null;
}

/**
 * Runs before main's own scripts, in the frame: the address becomes the
 * workshop frame's, so main's router draws that route, with the query the
 * compare view asked for.
 */
const boot = `history.replaceState(history.state, "", "/admin/design/frame" + location.search);`;

const notBuilt = () =>
  new HTTPException(404, {
    message:
      "Main isn't built on this machine. Run pnpm design:main, then try again.",
  });

/**
 * GET /api/admin/design/main: which commit of main is built, or 404.
 * GET /api/admin/design/main/frame?<workshop frame query>: main's workshop
 * frame. GET /api/admin/design/main/<file>: the build's files.
 */
export function designMainRoutes(auth: Auth, options: { cache?: string } = {}) {
  const app = new Hono<AppEnv>();
  const cache = options.cache ?? mainBuildCache();
  const dist = resolve(cache, "dist");
  // `/*` takes the bare path too.
  app.use(
    "/admin/design/main/*",
    ...localAdmin(auth, "Only an admin can compare with main."),
    async (c, next) => {
      await next();
      // A built asset's name changes with its content, so it's kept;
      // nothing else is.
      if (!c.res.headers.has("cache-control"))
        c.header("cache-control", "no-store");
    },
  );
  app.get("/admin/design/main", async (c) => {
    let read: unknown;
    try {
      read = JSON.parse(await readFile(resolve(cache, "build.json"), "utf8"));
    } catch {
      throw notBuilt();
    }
    const build = designMainBuildSchema.safeParse(read);
    if (!build.success || !mainBuildFile(dist, "index.html")) throw notBuilt();
    return c.json(build.data, 200);
  });
  app.get("/admin/design/main/boot.js", (c) =>
    c.body(boot, 200, { "content-type": "text/javascript; charset=utf-8" }),
  );
  app.get("/admin/design/main/frame", async (c) => {
    const index = mainBuildFile(dist, "index.html");
    if (!index) throw notBuilt();
    const html = (await readFile(index, "utf8")).replace(
      /<head>/i,
      `<head><script src="${mainBuildBase}boot.js"></script>`,
    );
    return c.html(html, 200);
  });
  app.get("/admin/design/main/*", async (c) => {
    const requested = c.req.path.slice(mainBuildBase.length);
    const file = mainBuildFile(dist, requested);
    if (!file || requested === "index.html")
      throw new HTTPException(404, {
        message: "Main's build has no such file.",
      });
    return c.body(await readFile(file), 200, {
      "content-type": getMimeType(file) ?? "application/octet-stream",
      ...(requested.startsWith("assets/")
        ? { "cache-control": "private, max-age=31536000, immutable" }
        : {}),
    });
  });
  return app;
}
