/*
 * The publish notification (PRD 82, part A). Publishing is never touched:
 * the audit log already records every publish (`page.published`, and
 * `page.bulk_changed` when several pages were published at once), so a tick
 * reads what's new since its cursor and sends it as one message. A change
 * of the site's status (`site.status_changed`, PRD 92) is news too: the
 * whole site went up or came down.
 */
import {
  isOverlaySlug,
  isSiteMode,
  notFoundSlug,
  type PublishedItem,
  type PublishedKind,
  pageHasAddress,
  pagePath,
  publishedName,
  siteModeAction,
  siteModeCopy,
  siteParts,
} from "@repo/contracts";
import {
  and,
  asc,
  type Database,
  eq,
  gt,
  gte,
  inArray,
  lte,
  schema,
} from "@repo/db";
import { slackText } from "./report.js";

/** Entries a tick reads at most; publishes are rare, so this is plenty. */
const batch = 500;
const publishActions = [
  "page.published",
  "page.bulk_changed",
  "site.status_changed",
];
/** The item a change of the site's status is, by its entry's time. */
const statusItemId = "site-status";

/**
 * Where a tick's read should stop: `until`, or the last entry of a full
 * batch when more are waiting, so the next tick carries on from there
 * instead of skipping them.
 */
export async function publishBatchEnd(db: Database, after: Date, until: Date) {
  const { auditLog } = schema;
  const [last] = await db
    .select({ at: auditLog.createdAt })
    .from(auditLog)
    .where(
      and(
        inArray(auditLog.action, publishActions),
        gt(auditLog.createdAt, after),
        lte(auditLog.createdAt, until),
      ),
    )
    .orderBy(asc(auditLog.createdAt))
    .offset(batch - 1)
    .limit(1);
  return last?.at ?? until;
}

function kindOf(slug: string): PublishedKind {
  if (slug === siteParts.header) return "header";
  if (slug === siteParts.footer) return "footer";
  if (slug === notFoundSlug) return "not-found";
  if (isOverlaySlug(slug)) return "overlay";
  return "page";
}

/**
 * The live address, the home page for the header and footer, or the editor
 * (a page without an address: the coming soon and maintenance pages).
 */
function linkFor(origin: string, pageId: string, slug: string) {
  const kind = kindOf(slug);
  const path =
    kind === "page" && pageHasAddress(slug)
      ? pagePath(slug)
      : kind === "header" || kind === "footer"
        ? "/"
        : `/admin/pages/${encodeURIComponent(pageId)}/edit`;
  return new URL(path, origin).toString();
}

type Entry = {
  actorId: string;
  actorEmail: string;
  pageId: string;
  label: string | null;
  at: Date;
};

/**
 * The pages published in `(after, until]`, newest publish of each, oldest
 * first. A page published twice in the batch is one item with `times: 2`.
 */
export async function publishedBetween(
  db: Database,
  origin: string,
  after: Date,
  until: Date,
): Promise<PublishedItem[]> {
  const { auditLog, pages, pageVersions, user } = schema;
  const rows = await db
    .select({
      action: auditLog.action,
      actorId: auditLog.actorId,
      actorEmail: auditLog.actorEmail,
      targetId: auditLog.targetId,
      targetLabel: auditLog.targetLabel,
      details: auditLog.details,
      createdAt: auditLog.createdAt,
    })
    .from(auditLog)
    .where(
      and(
        inArray(auditLog.action, publishActions),
        gt(auditLog.createdAt, after),
        lte(auditLog.createdAt, until),
      ),
    )
    .orderBy(asc(auditLog.createdAt))
    .limit(batch);
  const entries: Entry[] = [];
  const statuses: (Entry & { mode: string })[] = [];
  for (const row of rows) {
    const base = {
      actorId: row.actorId,
      actorEmail: row.actorEmail,
      at: row.createdAt,
    };
    if (row.action === "site.status_changed") {
      const mode = row.details.to;
      if (typeof mode === "string" && isSiteMode(mode))
        statuses.push({ ...base, pageId: statusItemId, label: null, mode });
    } else if (row.action === "page.published" && row.targetId)
      entries.push({ ...base, pageId: row.targetId, label: row.targetLabel });
    else if (
      row.action === "page.bulk_changed" &&
      row.details.action === "publish"
    ) {
      // The log keeps a long list of ids as "(changed)": then the pages
      // published by that request are the versions its admin published in
      // the two minutes before its entry.
      const ids = Array.isArray(row.details.ids)
        ? row.details.ids.filter((id): id is string => typeof id === "string")
        : row.actorId
          ? (
              await db
                .selectDistinct({ id: pageVersions.pageId })
                .from(pageVersions)
                .where(
                  and(
                    eq(pageVersions.publishedBy, row.actorId),
                    gte(
                      pageVersions.createdAt,
                      new Date(row.createdAt.getTime() - 120_000),
                    ),
                    lte(pageVersions.createdAt, row.createdAt),
                  ),
                )
            ).map((version) => version.id)
          : [];
      for (const id of ids) entries.push({ ...base, pageId: id, label: null });
    }
  }
  if (!entries.length && !statuses.length) return [];
  const ids = [...new Set(entries.map((entry) => entry.pageId))];
  const actorIds = [
    ...new Set([...entries, ...statuses].map((entry) => entry.actorId)),
  ];
  const [pageRows, people] = await Promise.all([
    ids.length
      ? db
          .select({
            id: pages.id,
            slug: pages.slug,
            title: pages.title,
            publishedAt: pages.publishedAt,
          })
          .from(pages)
          .where(inArray(pages.id, ids))
      : [],
    db
      .select({ id: user.id, name: user.name })
      .from(user)
      .where(inArray(user.id, actorIds)),
  ]);
  const byPage = new Map(pageRows.map((row) => [row.id, row]));
  const names = new Map(people.map((row) => [row.id, row.name]));
  const items = new Map<string, PublishedItem>();
  for (const entry of entries) {
    const page = byPage.get(entry.pageId);
    // A bulk publish lists every page asked for; one that failed, or was
    // deleted since, isn't news.
    if (!page && !entry.label) continue;
    if (page && !page.publishedAt && !entry.label) continue;
    const slug = page?.slug ?? entry.label?.replace(/^\//, "") ?? "";
    const previous = items.get(entry.pageId);
    items.delete(entry.pageId);
    items.set(entry.pageId, {
      pageId: entry.pageId,
      slug,
      title: page?.title ?? slug,
      kind: kindOf(slug),
      url: linkFor(origin, entry.pageId, slug),
      by: {
        id: entry.actorId,
        email: entry.actorEmail,
        name: names.get(entry.actorId) ?? null,
      },
      publishedAt: entry.at.toISOString(),
      times: (previous?.times ?? 0) + 1,
    });
  }
  // Only the latest change of status is news: where the site is now.
  const status = statuses.at(-1);
  if (status) {
    const mode = status.mode as keyof typeof siteModeCopy;
    items.set(statusItemId, {
      pageId: statusItemId,
      slug: "",
      title: siteModeCopy[mode].name,
      kind: "site-status",
      url: new URL("/admin/site/status", origin).toString(),
      by: {
        id: status.actorId,
        email: status.actorEmail,
        name: names.get(status.actorId) ?? null,
      },
      publishedAt: status.at.toISOString(),
      times: 1,
    });
  }
  return [...items.values()];
}

/** A stand-in for a test when nothing has been published yet. */
export function samplePublish(origin: string, by: PublishedItem["by"]) {
  return {
    pageId: "sample",
    slug: "pricing",
    title: "Pricing",
    kind: "page",
    url: new URL("/pricing", origin).toString(),
    by,
    publishedAt: new Date().toISOString(),
    times: 1,
  } satisfies PublishedItem;
}

const who = (item: PublishedItem) => item.by.name || item.by.email;
const times = (item: PublishedItem) =>
  item.times > 1 ? ` (${item.times} times)` : "";

export function publishTitle(items: PublishedItem[], test: boolean) {
  const [first] = items;
  const prefix = test ? "Test: " : "";
  if (items.length === 1 && first?.kind === "site-status")
    return `${prefix}${who(first)} ${siteModeAction(modeOf(first))}`;
  if (items.length === 1 && first)
    return `${prefix}${who(first)} published ${publishedName(first).replace(/^The /, "the ")}`;
  return items.some((item) => item.kind === "site-status")
    ? `${prefix}${items.length} changes published`
    : `${prefix}${items.length} pages published`;
}

/** The status a site-status item names by its title. */
function modeOf(item: PublishedItem) {
  const found = Object.entries(siteModeCopy).find(
    ([, copy]) => copy.name === item.title,
  );
  return found && isSiteMode(found[0]) ? found[0] : "live";
}

/** One line for the run log. */
export function publishSummary(items: PublishedItem[]) {
  const names = items.map((item) => publishedName(item));
  return names.length <= 3
    ? `Published ${names.join(", ")}`
    : `Published ${names.slice(0, 3).join(", ")} and ${names.length - 3} more`;
}

export function publishText(items: PublishedItem[], test: boolean) {
  return [
    publishTitle(items, test),
    "",
    ...items.map(
      (item) =>
        `${publishedName(item)}${times(item)}, by ${who(item)}: ${item.url}`,
    ),
  ].join("\n");
}

export function publishSlack(items: PublishedItem[], test: boolean) {
  const title = publishTitle(items, test);
  const lines = items.map(
    (item) =>
      `• <${item.url}|${slackText(publishedName(item))}>${times(item)} by ${slackText(who(item))}`,
  );
  return {
    text: slackText(title),
    blocks: [
      {
        type: "section",
        text: {
          type: "mrkdwn",
          text: `*${slackText(title)}*\n${lines.join("\n")}`.slice(0, 3000),
        },
      },
    ],
  };
}
