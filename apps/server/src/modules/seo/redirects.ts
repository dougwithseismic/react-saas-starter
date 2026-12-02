/*
 * Redirects admins add (PRD 80): exact addresses and "/blog/*" prefixes, read
 * at most once every ten seconds. Hits are counted in memory and added to
 * their rows within a minute, so serving a redirect never waits on a write.
 */
import {
  decodedPath,
  matchRedirect,
  parseRedirectCsv,
  type RedirectImportResult,
  redirectLimits,
  redirectRules,
  type SiteRedirect,
  type siteRedirectInputSchema,
} from "@repo/contracts";
import { type Database, desc, eq, inArray, schema, sql } from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { z } from "zod";
import type { Logger } from "../../lib/logger.js";
import { isUniqueViolation } from "../../lib/postgres-errors.js";

type Row = typeof schema.siteRedirects.$inferSelect;
type Input = z.output<typeof siteRedirectInputSchema>;
type Rule = Pick<SiteRedirect, "id" | "from" | "to" | "status">;

/** Where a request goes instead, and whether for good. */
export type Redirect = { location: string; status: 301 | 302 };

const table = schema.siteRedirects;
const status = (value: number) => (value === 302 ? 302 : 301);
const columns = (input: Input) => ({
  fromPath: input.from,
  toPath: input.to,
  status: input.status,
});

function toRedirect(row: Row): SiteRedirect {
  return {
    id: row.id,
    from: row.fromPath,
    to: row.toPath,
    status: status(row.status),
    hits: row.hits,
    lastHitAt: row.lastHitAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

const notFound = () =>
  new HTTPException(404, { message: "That redirect doesn't exist" });
const pageThere =
  "A published page is at that address. Rename or unpublish it first.";
const sortLines = (list: RedirectImportResult["refused"]) =>
  list.sort((a, b) => a.line - b.line);

export function createSiteRedirects(
  db: Database,
  {
    pagePaths = async () => new Set(),
    fallback,
    logger,
  }: {
    /** Where published pages are: they're never redirected away. */
    pagePaths?: () => Promise<Set<string>>;
    /** Asked when no redirect here covers a path: a renamed page's (PRD 33). */
    fallback?: (path: string) => Promise<string | null>;
    logger?: Pick<Logger, "error">;
  } = {},
) {
  const ttl = 10_000;
  const flushAfter = 60_000;
  // The rules, and the page addresses read with them once a rule matches.
  let last: {
    at: number;
    rules: Promise<ReturnType<typeof redirectRules<Rule>>>;
    pages?: Promise<Set<string>>;
  } | null = null;
  const pending = new Map<string, { count: number; at: Date }>();
  let timer: ReturnType<typeof setTimeout> | null = null;

  function current() {
    if (!last || Date.now() - last.at > ttl) {
      const entry: NonNullable<typeof last> = {
        at: Date.now(),
        rules: db
          .select({
            id: table.id,
            from: table.fromPath,
            to: table.toPath,
            status: table.status,
          })
          .from(table)
          .then((rows) =>
            redirectRules(
              rows.map((row) => ({ ...row, status: status(row.status) })),
            ),
          ),
      };
      entry.rules.catch(() => {
        if (last === entry) last = null;
      });
      last = entry;
    }
    return last;
  }
  const clear = () => {
    last = null;
  };

  function hit(id: string) {
    const entry = pending.get(id);
    pending.set(id, { count: (entry?.count ?? 0) + 1, at: new Date() });
    timer ??= setTimeout(() => void flush(), flushAfter);
    timer.unref?.();
  }
  /** Adds the counted hits to their rows, in one statement. */
  async function flush() {
    if (timer) clearTimeout(timer);
    timer = null;
    if (pending.size === 0) return;
    const values = sql.join(
      [...pending].map(
        ([id, { count, at }]) =>
          sql`(${id}::text, ${count}::int, ${at.toISOString()}::timestamptz)`,
      ),
      sql`, `,
    );
    pending.clear();
    await db
      .execute(
        sql`update ${table} set hits = ${table.hits} + v.count, last_hit_at = v.at from (values ${values}) as v(id, count, at) where ${table.id} = v.id`,
      )
      .catch((error) => {
        logger?.error({ err: error }, "Redirect hits not saved");
      });
  }

  async function refuseTaken(from: string) {
    if ((await pagePaths()).has(from))
      throw new HTTPException(409, { message: pageThere });
  }
  async function guard<T>(work: () => Promise<T>) {
    try {
      return await work();
    } catch (error) {
      if (isUniqueViolation(error))
        throw new HTTPException(409, {
          message: "There's already a redirect from that address",
        });
      throw error;
    } finally {
      clear();
    }
  }
  async function removeMany(ids: string[]) {
    for (const id of ids) pending.delete(id);
    const rows = await guard(() =>
      db
        .delete(table)
        .where(inArray(table.id, ids))
        .returning({ id: table.id }),
    );
    return rows.length;
  }

  return {
    /**
     * Where a request for `path` goes: a redirect an admin added (counted),
     * unless a published page is there, then the fallback.
     */
    async resolve(path: string): Promise<Redirect | null> {
      const clean = decodedPath(path);
      const entry = current();
      const found = matchRedirect(await entry.rules, clean);
      if (found) {
        entry.pages ??= pagePaths();
        if (!(await entry.pages).has(clean)) {
          hit(found.rule.id);
          return { location: found.location, status: found.rule.status };
        }
      }
      const moved = await fallback?.(path);
      return moved ? { location: moved, status: 301 } : null;
    },
    /** Forgets the rules and page addresses, after an admin change. */
    clear,
    async list() {
      await flush();
      const rows = await db
        .select()
        .from(table)
        .orderBy(desc(table.createdAt), desc(table.id));
      return rows.map(toRedirect);
    },
    async add(actorId: string, input: Input) {
      await refuseTaken(input.from);
      const [row] = await guard(() =>
        db
          .insert(table)
          .values({
            id: crypto.randomUUID(),
            ...columns(input),
            createdBy: actorId,
          })
          .returning(),
      );
      return toRedirect(row as Row);
    },
    async update(id: string, input: Input) {
      await refuseTaken(input.from);
      const [row] = await guard(() =>
        db
          .update(table)
          .set({ ...columns(input), updatedAt: new Date() })
          .where(eq(table.id, id))
          .returning(),
      );
      if (!row) throw notFound();
      return toRedirect(row);
    },
    async remove(id: string) {
      if (!(await removeMany([id]))) throw notFound();
    },
    removeMany,
    /**
     * Adds or updates every redirect a CSV holds. Lines it can't use are
     * refused with their line number and why; the rest still go in.
     */
    async import(actorId: string, csv: string): Promise<RedirectImportResult> {
      const parsed = parseRedirectCsv(csv);
      if (parsed.rows.length > redirectLimits.importRows)
        throw new HTTPException(400, {
          message: `Import up to ${redirectLimits.importRows.toLocaleString("en-GB")} redirects at a time. This file has ${parsed.rows.length.toLocaleString("en-GB")}.`,
        });
      const refused = [...parsed.refused];
      // A later line for the same address wins, as it would typed in order.
      const byFrom = new Map(parsed.rows.map((row) => [row.input.from, row]));
      const taken = await pagePaths();
      const kept: typeof parsed.rows = [];
      for (const row of byFrom.values())
        if (taken.has(row.input.from))
          refused.push({ line: row.line, text: row.text, reason: pageThere });
        else kept.push(row);
      if (kept.length === 0)
        return { added: 0, updated: 0, refused: sortLines(refused) };
      const saved = await guard(() =>
        db
          .insert(table)
          .values(
            kept.map(({ input }) => ({
              id: crypto.randomUUID(),
              ...columns(input),
              createdBy: actorId,
            })),
          )
          .onConflictDoUpdate({
            target: table.fromPath,
            set: {
              toPath: sql`excluded.to_path`,
              status: sql`excluded.status`,
              updatedAt: sql`now()`,
            },
          })
          // A row Postgres inserted has no xmax; one it updated does.
          .returning({ inserted: sql<boolean>`(xmax = 0)` }),
      );
      const added = saved.filter((row) => row.inserted).length;
      return {
        added,
        updated: saved.length - added,
        refused: sortLines(refused),
      };
    },
  };
}
export type SiteRedirects = ReturnType<typeof createSiteRedirects>;
