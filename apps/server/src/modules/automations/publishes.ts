/*
 * The publish notification (PRD 82, part A), one of the readers of the
 * app's event outbox (PRD 105, part B2). Publishing is never touched: every
 * publish (one page, a bulk publish, a schedule's or the site patch's)
 * raises `page.published`, so a tick reads what's new since its cursor and
 * sends it as one message, and its run lists the events it read, for the
 * delivery log. A change of the site's status (`site.status_changed`,
 * PRD 92) is news too: the whole site went up or came down.
 */
import {
  type AppEventPayload,
  isOverlaySlug,
  isSiteMode,
  notFoundSlug,
  type PublishedItem,
  type PublishedKind,
  pageHasAddress,
  pagePath,
  publishedName,
  type SiteMode,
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
  inArray,
  lte,
  schema,
} from "@repo/db";
import { slackText } from "./report.js";

/** Events a tick reads at most; publishes are rare, so this is plenty. */
const batch = 500;
const publishEvents = ["page.published", "site.status_changed"];
/** The item a change of the site's status is, by its event's time. */
const statusItemId = "site-status";
/**
 * Who did it when no one did: the site patch (pages/template-patch.ts)
 * and a launch whose admin is gone (site-status/service.ts), named as the
 * audit log names them.
 */
const systemActors: Record<string, string> = {
  "site-patch": "Site patch",
  "site-launch": "Scheduled launch",
};

/** The publish events raised in `(after, until]`; tests never count. */
const raisedBetween = (after: Date, until: Date) =>
  and(
    inArray(schema.appEvents.name, publishEvents),
    eq(schema.appEvents.test, false),
    gt(schema.appEvents.occurredAt, after),
    lte(schema.appEvents.occurredAt, until),
  );

/**
 * Where a tick's read should stop: `until`, or the last event of a full
 * batch when more are waiting, so the next tick carries on from there
 * instead of skipping them.
 */
export async function publishBatchEnd(db: Database, after: Date, until: Date) {
  const { appEvents } = schema;
  const [last] = await db
    .select({ at: appEvents.occurredAt })
    .from(appEvents)
    .where(raisedBetween(after, until))
    .orderBy(asc(appEvents.occurredAt), asc(appEvents.id))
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
  pageId: string;
  slug: string;
  title: string;
  at: Date;
};

/**
 * The pages published in `(after, until]`, newest publish of each, oldest
 * first, and the events they came from. A page published twice in the
 * batch is one item with `times: 2`.
 */
export async function publishesBetween(
  db: Database,
  origin: string,
  after: Date,
  until: Date,
): Promise<{ items: PublishedItem[]; eventIds: string[] }> {
  const { appEvents, pages, user } = schema;
  const rows = await db
    .select({
      id: appEvents.id,
      name: appEvents.name,
      payload: appEvents.payload,
      occurredAt: appEvents.occurredAt,
    })
    .from(appEvents)
    .where(raisedBetween(after, until))
    .orderBy(asc(appEvents.occurredAt), asc(appEvents.id))
    .limit(batch);
  const entries: Entry[] = [];
  const statuses: (Omit<Entry, "slug" | "title"> & { mode: SiteMode })[] = [];
  const eventIds: string[] = [];
  for (const row of rows) {
    if (row.name === "site.status_changed") {
      const changed = row.payload as Partial<
        AppEventPayload<"site.status_changed">
      >;
      if (
        typeof changed.to === "string" &&
        isSiteMode(changed.to) &&
        typeof changed.changedBy === "string"
      ) {
        statuses.push({
          actorId: changed.changedBy,
          pageId: statusItemId,
          at: row.occurredAt,
          mode: changed.to,
        });
        eventIds.push(row.id);
      }
      continue;
    }
    const published = row.payload as Partial<AppEventPayload<"page.published">>;
    if (published.page && typeof published.publishedBy === "string") {
      entries.push({
        actorId: published.publishedBy,
        pageId: published.page.id,
        slug: published.page.slug,
        title: published.page.title,
        at: row.occurredAt,
      });
      eventIds.push(row.id);
    }
  }
  if (!entries.length && !statuses.length) return { items: [], eventIds };
  const ids = [...new Set(entries.map((entry) => entry.pageId))];
  const actorIds = [
    ...new Set([...entries, ...statuses].map((entry) => entry.actorId)),
  ];
  const [pageRows, people] = await Promise.all([
    ids.length
      ? db
          .select({ id: pages.id, slug: pages.slug, title: pages.title })
          .from(pages)
          .where(inArray(pages.id, ids))
      : [],
    db
      .select({ id: user.id, name: user.name, email: user.email })
      .from(user)
      .where(inArray(user.id, actorIds)),
  ]);
  const byPage = new Map(pageRows.map((row) => [row.id, row]));
  const byPerson = new Map(people.map((row) => [row.id, row]));
  const by = (actorId: string): PublishedItem["by"] => {
    const person = byPerson.get(actorId);
    return {
      id: actorId,
      email: person?.email ?? systemActors[actorId] ?? "Someone",
      name: person?.name ?? null,
    };
  };
  const items = new Map<string, PublishedItem>();
  for (const entry of entries) {
    // The page as it's called now, or as it was then (deleted since).
    const page = byPage.get(entry.pageId);
    const slug = page?.slug ?? entry.slug;
    const previous = items.get(entry.pageId);
    items.delete(entry.pageId);
    items.set(entry.pageId, {
      pageId: entry.pageId,
      slug,
      title: page?.title ?? (entry.title || slug),
      kind: kindOf(slug),
      url: linkFor(origin, entry.pageId, slug),
      by: by(entry.actorId),
      publishedAt: entry.at.toISOString(),
      times: (previous?.times ?? 0) + 1,
    });
  }
  // Only the latest change of status is news: where the site is now.
  const status = statuses.at(-1);
  if (status)
    items.set(statusItemId, {
      pageId: statusItemId,
      slug: "",
      title: siteModeCopy[status.mode].name,
      kind: "site-status",
      url: new URL("/admin/site/status", origin).toString(),
      by: by(status.actorId),
      publishedAt: status.at.toISOString(),
      times: 1,
    });
  return { items: [...items.values()], eventIds };
}

/** The pages published in `(after, until]`, as the message lists them. */
export async function publishedBetween(
  db: Database,
  origin: string,
  after: Date,
  until: Date,
): Promise<PublishedItem[]> {
  return (await publishesBetween(db, origin, after, until)).items;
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
