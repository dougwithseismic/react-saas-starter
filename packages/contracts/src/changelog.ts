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
