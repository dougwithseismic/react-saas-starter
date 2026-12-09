/*
 * The template's faces for emails (PRD 146): `GET /api/email/fonts/<file>`
 * serves Tanker (under the FFL in assets/fonts) and Geist (OFL, from
 * Fontsource) on the site's own origin, so an email naming them without a
 * file of its own shows the site's type in the clients that load web fonts
 * (Apple Mail, iOS Mail, Thunderbird). Public, cached for a year, and
 * readable from any origin, as fonts in an email are fetched by the
 * reader's mail client, not the site.
 */
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { emailFontFiles, emailFontPath } from "@repo/contracts";
import { Hono } from "hono";
import type { AppEnv } from "../../lib/context.js";

const require = createRequire(import.meta.url);

/** A file under the server's assets folder, from src or the built dist. */
function asset(name: string) {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let depth = 0; depth < 6; depth += 1) {
    const candidate = join(dir, "assets", name);
    if (existsSync(candidate)) return candidate;
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  throw new Error(`Missing server asset ${name}`);
}

/** Each file the route serves, and where it is on disk. */
const sources: Record<string, () => string> = {
  "tanker-400.woff2": () => asset("fonts/Tanker-Regular.woff2"),
  ...Object.fromEntries(
    [400, 500, 600].map((weight) => [
      `geist-${weight}.woff2`,
      () =>
        require.resolve(
          `@fontsource/geist/files/geist-latin-${weight}-normal.woff2`,
        ),
    ]),
  ),
};

/** Whether a request is for one of these files: other origins may read it. */
export const isEmailFont = (path: string) => path.startsWith(emailFontPath(""));

export function emailFontRoutes() {
  const files = new Map<string, Promise<Uint8Array<ArrayBuffer>>>();
  const read = (file: string, path: string) => {
    let data = files.get(file);
    if (!data) {
      data = readFile(path).then((buffer) => new Uint8Array(buffer));
      // A failed read is tried again next time.
      data.catch(() => files.delete(file));
      files.set(file, data);
    }
    return data;
  };
  return new Hono<AppEnv>().get(emailFontPath(":file"), async (c) => {
    const file = c.req.param("file");
    const source = emailFontFiles.includes(file) ? sources[file] : undefined;
    if (!source) return c.notFound();
    const data = await read(file, source());
    return c.body(data, 200, {
      "Content-Type": "font/woff2",
      "Cache-Control": "public, max-age=31536000, immutable",
      "Access-Control-Allow-Origin": "*",
    });
  });
}
