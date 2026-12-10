/*
 * Short links in bulk (PRD 148, part B2): a CSV of links made at once, and
 * every link exported with its numbers. The file is read by the same parser
 * the import dialog counts with (`parseLinkCsv`); here a key another link or
 * an affiliate has is refused too, and the rest go in together. Nothing logs
 * a row's contents.
 */
import { randomUUID } from "node:crypto";
import {
  type LinkImportResult,
  type LinkImportRow,
  linkCsvHeader,
  linkCsvNumbersHeader,
  linkImportLimits,
  linkImportTooManyRows,
  linkUtmKeys,
  moneyCell,
  parseLinkCsv,
  randomLinkKey,
  type ShortLink,
  toCsv,
} from "@repo/contracts";
import { type Database, inArray, schema } from "@repo/db";
import { HTTPException } from "hono/http-exception";
import { isUniqueViolation } from "../../lib/postgres-errors.js";
import type { Links } from "./service.js";

const links = schema.shortLinks;
const changes = schema.shortLinkChanges;

/** Rows a statement inserts at most, well under Postgres's parameter cap. */
const chunk = 200;

const healthText: Record<ShortLink["health"]["state"], string> = {
  unchecked: "Not checked yet",
  ok: "OK",
  broken: "Broken",
};

export function createLinkBulk(db: Database, service: Links) {
  /** Which of these keys a short link, an affiliate link or a code has. */
  async function taken(keys: string[]) {
    if (keys.length === 0) return new Set<string>();
    const [own, affiliateLinks, affiliates] = await Promise.all([
      db.select({ key: links.key }).from(links).where(inArray(links.key, keys)),
      db
        .select({ key: schema.affiliateLinks.key })
        .from(schema.affiliateLinks)
        .where(inArray(schema.affiliateLinks.key, keys)),
      db
        .select({ key: schema.affiliates.code })
        .from(schema.affiliates)
        .where(inArray(schema.affiliates.code, keys)),
    ]);
    return new Set(
      [...own, ...affiliateLinks, ...affiliates].map((row) => row.key),
    );
  }

  /** A free random key for each row without one, none the same. */
  async function randomKeys(count: number, used: Set<string>) {
    const out: string[] = [];
    for (let round = 0; out.length < count; round++) {
      if (round > 10)
        throw new HTTPException(409, {
          message: "Couldn't find free keys. Type a key on each row.",
        });
      const fresh = new Set<string>();
      while (fresh.size < count - out.length) {
        const key = randomLinkKey();
        if (!used.has(key)) fresh.add(key);
      }
      const gone = await taken([...fresh]);
      for (const key of fresh)
        if (!gone.has(key)) {
          out.push(key);
          used.add(key);
        }
    }
    return out;
  }

  return {
    /**
     * Makes every link a CSV holds. Rows it can't use are refused with
     * their line and why; the rest go in together, so a key another admin
     * takes meanwhile makes none of them.
     */
    async import(csv: string, by: string | null): Promise<LinkImportResult> {
      const parsed = parseLinkCsv(csv);
      if (!parsed.ok) throw new HTTPException(400, { message: parsed.message });
      if (parsed.rows.length > linkImportLimits.rows)
        throw new HTTPException(400, {
          message: linkImportTooManyRows(parsed.rows.length),
        });
      const refused = [...parsed.refused];
      const typed = parsed.rows.flatMap((row) =>
        row.input.key ? [row.input.key] : [],
      );
      const gone = await taken(typed);
      const kept: LinkImportRow[] = [];
      let newKeys = 0;
      for (const row of parsed.rows)
        if (row.move && row.input.key && gone.has(row.input.key)) {
          // A link moved from another tool keeps coming: with a new key.
          newKeys++;
          kept.push({
            ...row,
            input: { ...row.input, key: "" },
            move: { ...row.move, keyKept: false },
          });
        } else if (row.input.key && gone.has(row.input.key))
          refused.push({
            line: row.line,
            text: row.text,
            reason: `Key: "${row.input.key}" is taken by another link`,
          });
        else kept.push(row);
      refused.sort((a, b) => a.line - b.line);
      if (kept.length === 0) return { added: 0, refused, newKeys };
      const blanks = kept.filter((row) => !row.input.key).length;
      const spare = await randomKeys(blanks, new Set(typed));
      const now = new Date();
      const rows = kept.map(({ input, move }) => ({
        id: randomUUID(),
        key: input.key || (spare.pop() as string),
        title: input.title,
        destination: input.destination,
        utm: input.utm,
        tags: input.tags,
        expiresAt: null,
        maxClicks: null,
        fallback: null,
        qr: input.qr,
        preview: input.preview,
        targets: input.targets,
        rotation: input.rotation,
        importedFrom: move ? move.origin.address.slice(0, 300) : null,
        createdBy: by,
      }));
      try {
        await db.transaction(async (tx) => {
          for (let at = 0; at < rows.length; at += chunk) {
            const part = rows.slice(at, at + chunk);
            await tx.insert(links).values(part);
            await tx.insert(changes).values(
              part.map((row) => ({
                id: randomUUID(),
                linkId: row.id,
                fromDestination: null,
                toDestination: row.destination,
                source: "created" as const,
                changedBy: by,
                at: now,
              })),
            );
          }
        });
      } catch (error) {
        if (isUniqueViolation(error))
          throw new HTTPException(409, {
            message:
              "Another link took one of the file's keys meanwhile, so none were made. Import it again.",
          });
        throw error;
      }
      return { added: rows.length, refused, newKeys };
    },

    /**
     * Every link, live then archived, newest first: the import's columns,
     * then its short link and numbers. Values a spreadsheet would run as
     * formulas start with '. Affiliates' links (part C2) aren't the site's
     * to import, so they stay out.
     */
    async csv(now = new Date()) {
      const [live, archived] = await Promise.all([
        service.list({ kind: "links" }, now),
        service.list({ archived: true, kind: "links" }, now),
      ]);
      const rows = [...live.links, ...archived.links].map((link) => [
        link.key,
        link.destination,
        link.title,
        link.tags.join(", "),
        ...linkUtmKeys.map((key) => link.utm[key] ?? ""),
        link.url,
        link.recent.clicks,
        link.recent.scans,
        moneyCell(link.recent.revenue),
        link.total,
        link.health.state === "broken"
          ? (link.health.reason ?? healthText.broken)
          : healthText[link.health.state],
        link.archived ? "Yes" : "No",
        link.createdAt.slice(0, 10),
      ]);
      return `${toCsv([[...linkCsvHeader, ...linkCsvNumbersHeader], ...rows])}\r\n`;
    },
  };
}
export type LinkBulk = ReturnType<typeof createLinkBulk>;
