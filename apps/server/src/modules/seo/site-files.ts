/*
 * Response headers and fixed-path files (PRD 80, part E). Files answer at
 * the addresses outside services look for (/ads.txt,
 * /.well-known/security.txt), read at most once every ten seconds and at
 * once after a change. Header rules are added to every answer the site's
 * pages and files give, last, so a rule can replace a secure default.
 */

import { createHash } from "node:crypto";
import {
  decodedPath,
  fileContentType,
  headersFor,
  isSitePath,
  type SiteFile,
  type SiteFileSummary,
  type SiteHeader,
  siteFileLimits,
} from "@repo/contracts";
import { type Database, desc, eq, schema, sql } from "@repo/db";
import type { MiddlewareHandler } from "hono";
import { HTTPException } from "hono/http-exception";

type Row = typeof schema.siteFiles.$inferSelect;
const table = schema.siteFiles;

/** A file as it's sent. */
export type ServedFile = { content: string; contentType: string; etag: string };

const size = (content: string) => Buffer.byteLength(content, "utf8");
const summary = (row: Pick<Row, "path" | "content" | "updatedAt">) => ({
  path: row.path,
  contentType: fileContentType(row.path, row.content),
  size: size(row.content),
  updatedAt: row.updatedAt.toISOString(),
});
const notFound = () =>
  new HTTPException(404, { message: "There's no file at that address" });

export function createSiteFiles(db: Database, ttl = 10_000) {
  let last: { at: number; files: Promise<Map<string, ServedFile>> } | null =
    null;
  async function load() {
    const rows = await db
      .select({ path: table.path, content: table.content })
      .from(table);
    return new Map(
      rows.map((row) => [
        row.path,
        {
          content: row.content,
          contentType: fileContentType(row.path, row.content),
          etag: `"${createHash("sha1").update(row.content).digest("base64url").slice(0, 16)}"`,
        },
      ]),
    );
  }
  function current() {
    if (!last || Date.now() - last.at > ttl) {
      const entry = { at: Date.now(), files: load() };
      entry.files.catch(() => {
        if (last === entry) last = null;
      });
      last = entry;
    }
    return last.files;
  }
  const clear = () => {
    last = null;
  };

  return {
    /** The file at `path` (as requested), or null. */
    async serve(path: string): Promise<ServedFile | null> {
      return (await current()).get(decodedPath(path)) ?? null;
    },
    clear,
    async list(): Promise<SiteFileSummary[]> {
      const rows = await db
        .select({
          path: table.path,
          content: table.content,
          updatedAt: table.updatedAt,
        })
        .from(table)
        .orderBy(desc(table.updatedAt), table.path);
      return rows.map(summary);
    },
    async get(path: string): Promise<SiteFile> {
      const [row] = await db.select().from(table).where(eq(table.path, path));
      if (!row) throw notFound();
      return { ...summary(row), content: row.content };
    },
    /**
     * Saves a new file at `path`; with `previousPath` it edits that file,
     * moving it when the two differ. Refused past the limit, or onto another
     * file's address.
     */
    async save(
      actorId: string,
      input: { path: string; content: string; previousPath?: string },
    ): Promise<SiteFile> {
      const moving =
        input.previousPath !== undefined && input.previousPath !== input.path;
      try {
        const row = await db.transaction(async (tx) => {
          // One save at a time, so two can't both slip under the limit.
          await tx.execute(
            sql`select pg_advisory_xact_lock(hashtext('site_files'))`,
          );
          const [{ count = 0 } = {}] = await tx
            .select({ count: sql<number>`count(*)::int` })
            .from(table);
          const [there] = await tx
            .select({ path: table.path })
            .from(table)
            .where(eq(table.path, input.path));
          // Saving over a file is an edit of that file (previousPath is its
          // own address), never a new file landing on it.
          if (there && input.previousPath !== input.path)
            throw new HTTPException(409, {
              message: "There's already a file at that address",
            });
          if (moving) {
            const [moved] = await tx
              .update(table)
              .set({
                path: input.path,
                content: input.content,
                updatedBy: actorId,
                updatedAt: new Date(),
              })
              .where(eq(table.path, input.previousPath as string))
              .returning();
            if (!moved) throw notFound();
            return moved;
          }
          if (!there && count >= siteFileLimits.files)
            throw new HTTPException(409, {
              message: `Up to ${siteFileLimits.files} files. Delete one first.`,
            });
          const values = {
            content: input.content,
            updatedBy: actorId,
            updatedAt: new Date(),
          };
          const [saved] = await tx
            .insert(table)
            .values({ path: input.path, ...values })
            .onConflictDoUpdate({ target: table.path, set: values })
            .returning();
          return saved as Row;
        });
        return { ...summary(row), content: row.content };
      } finally {
        clear();
      }
    },
    async remove(path: string) {
      const rows = await db
        .delete(table)
        .where(eq(table.path, path))
        .returning({ path: table.path });
      clear();
      if (!rows.length) throw notFound();
    },
  };
}
export type SiteFiles = ReturnType<typeof createSiteFiles>;

/**
 * Adds the admin's header rules to what the site's pages and files answer
 * (marked X-Render: on by the SEO routes). Registered before the secure
 * defaults, so it runs after them and a rule replaces a default. The app's
 * own screens are left alone: a strict policy there could lock the admin
 * out of the screen that undoes it.
 */
export function siteHeaders(
  rules: () => Promise<SiteHeader[]>,
): MiddlewareHandler {
  return async (c, next) => {
    await next();
    if (c.res.headers.get("X-Render") !== "on") return;
    const path = cleanPath(c.req.path);
    if (!isSitePath(path)) return;
    const saved = await rules().catch(() => []);
    if (!saved.length) return;
    for (const { name, value } of headersFor(saved, path)) {
      try {
        // Policies add up: a file's sandbox stays alongside the rule's.
        if (name.toLowerCase() === "content-security-policy")
          c.res.headers.append(name, value);
        else c.res.headers.set(name, value);
      } catch {
        // A rule saved before a check existed is skipped, never a 500.
      }
    }
  };
}

/** The request's address as rules are written: decoded, no trailing slash. */
function cleanPath(path: string) {
  return `/${decodedPath(path).replace(/^\/+|\/+$/g, "")}`;
}
