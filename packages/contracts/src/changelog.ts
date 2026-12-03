// The public changelog: CHANGELOG.md at the repo root, parsed into days and
// entries. The site's changelog page and its "New" marker read this shape.
import { z } from "zod";

/** The changelog as RSS, served by the API at the site's own address. */
export const changelogFeedPath = "/changelog/rss.xml";

export const changelogKinds = ["New", "Improved", "Fixed"] as const;
export const changelogKindSchema = z.enum(changelogKinds);
export type ChangelogKind = z.infer<typeof changelogKindSchema>;

export const changelogEntrySchema = z.object({
  title: z.string(),
  kind: changelogKindSchema,
  /** Bullets as inline Markdown, "Try it:" bullets excluded. */
  points: z.array(z.string()),
  /** Where to try it, from the entry's "Try it:" bullet. */
  tryIt: z.string().nullable(),
});
export type ChangelogEntry = z.infer<typeof changelogEntrySchema>;

export const changelogDaySchema = z.object({
  date: z.iso.date(),
  entries: z.array(changelogEntrySchema),
});
export type ChangelogDay = z.infer<typeof changelogDaySchema>;

export const changelogSchema = z.object({ days: z.array(changelogDaySchema) });
export type Changelog = z.infer<typeof changelogSchema>;

const dayHeading = /^##\s+(\d{4}-\d{2}-\d{2})\s*$/;
// "### Title (PRD 24) · New": the PRD number is for the team, so it's dropped.
const entryHeading = /^###\s+(.+?)\s+·\s+(New|Improved|Fixed)\s*$/;
const prdTag = /\s*\(PRD[^)]*\)/g;
const tryIt = /^Try it:\s*(.+)$/s;

/**
 * Parses the changelog's Markdown. Days are `## YYYY-MM-DD`, entries
 * `### Title · Kind`, and each `- ` bullet runs on over indented lines.
 * Anything else (the title, stray prose) is ignored. Days come out newest
 * first whatever order the file uses.
 */
export function parseChangelog(source: string): Changelog {
  const days: ChangelogDay[] = [];
  let day: ChangelogDay | null = null;
  let entry: ChangelogEntry | null = null;
  let bullet: string[] | null = null;

  const closeBullet = () => {
    if (!entry || !bullet) return;
    const text = bullet.join(" ").replace(/\s+/g, " ").trim();
    bullet = null;
    if (!text) return;
    // A bullet that starts "Try it:" says where to try the entry. One that
    // only mentions it midway stays a point, so its sentence reads whole.
    const found = tryIt.exec(text)?.[1]?.trim();
    if (found) entry.tryIt = entry.tryIt ? `${entry.tryIt} · ${found}` : found;
    else entry.points.push(text);
  };

  for (const line of source.split(/\r?\n/)) {
    const date = dayHeading.exec(line)?.[1];
    if (date) {
      closeBullet();
      entry = null;
      day = { date, entries: [] };
      days.push(day);
      continue;
    }
    const heading = entryHeading.exec(line);
    if (heading?.[1] && heading[2]) {
      closeBullet();
      entry = null;
      if (!day) continue;
      entry = {
        title: heading[1].replace(prdTag, "").trim(),
        kind: heading[2] as ChangelogKind,
        points: [],
        tryIt: null,
      };
      day.entries.push(entry);
      continue;
    }
    if (/^#{1,6}\s/.test(line)) {
      closeBullet();
      entry = null;
      continue;
    }
    if (!entry) continue;
    const start = /^[-*]\s+(.*)$/.exec(line);
    if (start) {
      closeBullet();
      bullet = [start[1] ?? ""];
    } else if (bullet && /^\s+\S/.test(line)) bullet.push(line.trim());
    else closeBullet();
  }
  closeBullet();
  return {
    days: days
      .filter((item) => item.entries.length > 0)
      .sort((a, b) => b.date.localeCompare(a.date)),
  };
}

/** The newest day with an entry, or null for an empty changelog. */
export function latestChangelogDate(changelog: Changelog) {
  return changelog.days[0]?.date ?? null;
}

/* What's new (PRD 95, part B) ------------------------------------------- */

/**
 * The What's new block: the changelog's newest entry, its date and a link
 * to it on the changelog page. Set to a window, it shows only while that
 * entry is recent, and an overlay holding it isn't shown otherwise, so a
 * "What's new" corner never offers month-old news.
 */
export const latestChangeBlockName = "LatestChange";

/** How recent the newest entry has to be, in days; 0 is however old. */
export const latestChangeWindows = [7, 14, 30, 90, 0] as const;
export const latestChangeWindowLabel = (days: number) =>
  days > 0 ? `From the last ${days} days` : "However old";

export type LatestChangeProps = {
  kicker: string;
  /** Days; 0 shows the newest entry however old it is. */
  within: number;
  linkLabel: string;
};

export const latestChangeDefaults: LatestChangeProps = {
  kicker: "What's new",
  within: 30,
  linkLabel: "Read more",
};

/** What the new-overlay gallery's cards show in place of the newest entry. */
export const latestChangeSample: { date: string; entry: ChangelogEntry } = {
  date: "2026-12-01",
  entry: {
    title: "Pick up where you left off",
    kind: "New",
    points: [
      "Your drafts now save as you type, so closing a tab never loses work.",
    ],
    tryIt: null,
  },
};

/** The changelog page's address for a day's entries. */
export const changelogDayHref = (date: string) => `/changelog#${date}`;

/** The newest day's first entry, or null for an empty changelog. */
export function latestChange(changelog: Changelog) {
  const day = changelog.days[0];
  const entry = day?.entries[0];
  return day && entry ? { date: day.date, entry } : null;
}

/** Whether a day ("2026-12-03") is within `within` days of `now`; 0 always is. */
export function isRecentChange(
  date: string,
  within: number | string,
  now: Date | number = Date.now(),
) {
  // The editor's choice field keeps its value as text.
  const days = Number(within);
  if (!(days > 0)) return true;
  const at = Date.parse(`${date}T00:00:00Z`);
  if (Number.isNaN(at)) return false;
  return Number(now) - at < (days + 1) * 86_400_000;
}

/**
 * The tightest window of the What's new blocks in an overlay's content, or
 * null when it holds none that has one: the page leaves the overlay out
 * once the newest entry is older than that.
 */
export function overlayNewsWindow(content: unknown): number | null {
  if (!content || typeof content !== "object") return null;
  let tightest: number | null = null;
  for (const node of Object.values(content as Record<string, unknown>)) {
    const value = node as {
      type?: { resolvedName?: string };
      props?: Partial<LatestChangeProps>;
    } | null;
    if (value?.type?.resolvedName !== latestChangeBlockName) continue;
    const within = Number(value.props?.within ?? latestChangeDefaults.within);
    if (within > 0 && (tightest === null || within < tightest))
      tightest = within;
  }
  return tightest;
}

/** A bullet's inline Markdown as plain words: code, emphasis and links. */
export const plainChangelogText = (markdown: string) =>
  markdown
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/(\*\*|__)(.+?)\1/g, "$2")
    .replace(/(^|[^\w*])[*_]([^*_]+?)[*_](?![\w*])/g, "$1$2")
    .replace(/\s+/g, " ")
    .trim();
