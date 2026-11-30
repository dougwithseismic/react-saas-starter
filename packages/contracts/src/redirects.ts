import { z } from "zod";
import { backendPath, decodedPath } from "./site.js";
import { isSitePath } from "./vitals.js";

/*
 * Redirects admins add (PRD 80): an old address and where it now goes. The
 * rules live here so the editor and the server agree on what's allowed.
 *
 * - `from` is a site path ("/old-pricing"), or a prefix ending in "/*"
 *   ("/blog/*") that matches it and everything under it.
 * - `to` is a site path or an https address. Ending in "/*" (only when
 *   `from` does) carries the rest of the path across: "/blog/*" to
 *   "/articles/*" sends "/blog/hello" to "/articles/hello".
 */
export const redirectLimits = {
  path: 300,
  url: 2000,
  /** Rows one CSV import may hold. */
  importRows: 1000,
  csv: 300_000,
};

export const redirectStatuses = [301, 302] as const;
export type RedirectStatus = (typeof redirectStatuses)[number];
const statusSchema = z.literal(redirectStatuses, {
  error: "Use 301 or 302 for the status",
});

// Files the server or the web build answer before any redirect is looked up.
const servedFiles =
  /^\/(robots\.txt|sitemap\.xml|llms(-full)?\.txt)$|^\/(og|assets)(\/|$)/i;
const wildcard = "/*";

/**
 * The address as stored: one leading slash, no trailing one, and escapes
 * decoded the way a request's path is (so /%C3%BCber and /über are one).
 */
export function cleanRedirectPath(value: string) {
  const trimmed = decodedPath(value.trim());
  const star = trimmed.endsWith(wildcard);
  const base = (star ? trimmed.slice(0, -wildcard.length) : trimmed).replace(
    /\/+$/,
    "",
  );
  const path = `/${base.replace(/^\/+/, "")}`;
  if (!star) return path;
  return path === "/" ? wildcard : `${path}${wildcard}`;
}

/** Why `from` (cleaned) can't be redirected, or null. */
function redirectFromProblem(from: string): string | null {
  if (from.length > redirectLimits.path) return "That address is too long";
  if (/[?#\s]/.test(from))
    return "Leave out the query and spaces: redirects match the path only";
  if (from === "/") return "The home page can't be redirected";
  if (from === wildcard) return "A redirect can't catch every address";
  if (from.includes("*") && !/^[^*]*\/\*$/.test(from))
    return "A * can only end the address, after a /, like /blog/*";
  const base = from.endsWith(wildcard) ? from.slice(0, -2) : from;
  if (!isSitePath(base) || backendPath.test(base))
    return "That address belongs to the app, so it can't be redirected";
  if (servedFiles.test(base))
    return "That address is one of the site's own files, so it can't be redirected";
  return null;
}

/** Why `to` can't be where `from` goes, or null. */
function redirectToProblem(from: string, to: string): string | null {
  if (!to) return "Say where it goes";
  if (to.length > redirectLimits.url) return "That address is too long";
  if (/\s/.test(to)) return "Leave out spaces";
  const carries = to.endsWith(wildcard);
  if (carries && !from.endsWith(wildcard))
    return "End the new address with /* only when the old one ends with /*";
  if (to.slice(0, carries ? -1 : undefined).includes("*"))
    return "A * can only end the new address, after a /";
  if (to.startsWith("/")) {
    if (to.startsWith("//")) return "Start a site address with a single /";
    if (cleanRedirectPath(to) === from) return "It can't redirect to itself";
    return null;
  }
  let url: URL;
  try {
    url = new URL(carries ? to.slice(0, -1) : to);
  } catch {
    return "Use a site address like /pricing, or a full https:// address";
  }
  if (url.protocol !== "https:") return "Use an https:// address";
  return null;
}

const redirectFromSchema = z
  .string()
  .trim()
  .min(1, "Say which old address")
  .max(redirectLimits.path + 10)
  .transform(cleanRedirectPath)
  .superRefine((value, ctx) => {
    const problem = redirectFromProblem(value);
    if (problem) ctx.addIssue({ code: "custom", message: problem });
  });

export const siteRedirectInputSchema = z
  .object({
    from: redirectFromSchema,
    to: z.string().trim().max(redirectLimits.url),
    status: statusSchema.default(301),
  })
  .superRefine((value, ctx) => {
    const problem = redirectToProblem(value.from, value.to);
    if (problem)
      ctx.addIssue({ code: "custom", message: problem, path: ["to"] });
  })
  .transform((value) => ({
    ...value,
    to: value.to.startsWith("/") ? cleanRedirectPath(value.to) : value.to,
  }));
export type SiteRedirectInput = z.input<typeof siteRedirectInputSchema>;

export const siteRedirectSchema = z.object({
  id: z.string(),
  from: z.string(),
  to: z.string(),
  status: statusSchema,
  hits: z.number().int(),
  lastHitAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type SiteRedirect = z.infer<typeof siteRedirectSchema>;
export const siteRedirectListSchema = z.object({
  redirects: z.array(siteRedirectSchema),
});

/** Redirects to delete at once, chosen in the list. */
export const redirectBulkDeleteSchema = z.object({
  ids: z
    .array(z.string().min(1).max(200))
    .min(1)
    .max(redirectLimits.importRows),
});
export const redirectBulkDeleteResultSchema = z.object({
  deleted: z.number().int(),
});

export const redirectImportSchema = z.object({
  csv: z.string().min(1).max(redirectLimits.csv),
});
export const redirectImportResultSchema = z.object({
  added: z.number().int(),
  updated: z.number().int(),
  refused: z.array(
    z.object({ line: z.number().int(), text: z.string(), reason: z.string() }),
  ),
});
export type RedirectImportResult = z.infer<typeof redirectImportResultSchema>;

/** One CSV line's cells, with "quoted, values" and "" escapes. */
function cells(line: string) {
  const out: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (quoted) {
      if (char === '"' && line[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"') quoted = true;
    else if (char === "," || char === ";" || char === "\t") {
      out.push(cell.trim());
      cell = "";
    } else cell += char;
  }
  out.push(cell.trim());
  return out;
}

/**
 * Reads `from,to[,status]` rows. A header row naming the columns is skipped,
 * blank lines are ignored, and every other line is either a redirect or a
 * refusal with its line number and why.
 */
export function parseRedirectCsv(csv: string) {
  const rows: {
    line: number;
    text: string;
    input: z.output<typeof siteRedirectInputSchema>;
  }[] = [];
  const refused: RedirectImportResult["refused"] = [];
  const lines = csv.replace(/^\uFEFF/, "").split(/\r?\n/);
  lines.forEach((text, index) => {
    const line = index + 1;
    if (!text.trim()) return;
    const [from = "", to = "", status = ""] = cells(text);
    if (line === 1 && /^(from|source|old)/i.test(from)) return;
    const parsed = siteRedirectInputSchema.safeParse({
      from,
      to,
      status: status ? Number(status) : undefined,
    });
    if (!parsed.success) {
      refused.push({
        line,
        text,
        reason: parsed.error.issues[0]?.message ?? "Not a redirect",
      });
      return;
    }
    rows.push({ line, text, input: parsed.data });
  });
  return { rows, refused };
}

type Rule = { from: string; to: string; status: number };

/**
 * The redirect for a path, if any: an exact `from` first, then the longest
 * wildcard prefix. Returns where it goes and with which status.
 */
export function matchRedirect<T extends Rule>(
  rules: { exact: Map<string, T>; prefixes: Map<string, T> },
  path: string,
): { rule: T; location: string } | null {
  const exact = rules.exact.get(path);
  if (exact) return { rule: exact, location: exact.to };
  // "/blog/2024/launch", then "/blog/2024", then "/blog".
  for (let base = path; base; base = base.slice(0, base.lastIndexOf("/"))) {
    const rule = rules.prefixes.get(base);
    if (!rule) continue;
    const location = rule.to.endsWith(wildcard)
      ? `${rule.to.slice(0, -2)}${path.slice(base.length)}` || "/"
      : rule.to;
    return { rule, location };
  }
  return null;
}

/** Rules grouped for `matchRedirect`: prefixes by the path they cover. */
export function redirectRules<T extends Rule>(list: T[]) {
  const exact = new Map<string, T>();
  const prefixes = new Map<string, T>();
  for (const rule of list)
    if (rule.from.endsWith(wildcard))
      prefixes.set(rule.from.slice(0, -2), rule);
    else exact.set(rule.from, rule);
  return { exact, prefixes };
}

/** `to` with a request's query carried across, after any query of its own. */
export function withQuery(to: string, search: string) {
  if (!search || search === "?") return to;
  return to.includes("?") ? `${to}&${search.slice(1)}` : `${to}${search}`;
}
