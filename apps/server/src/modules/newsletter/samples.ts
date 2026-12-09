/*
 * The site template's newsletter issues (PRD 106, part B): the tour of the
 * site and two sample issues, from `templateNewsletterIssues` in the
 * contracts. The site patch and site:reset add them, as they add the sample
 * spaces and the sample course, so a new site's /newsletter isn't empty.
 *
 * Only to a newsletter with no issue of its own beyond drafts, and each
 * only once. An owner's drafts don't keep them out: until something is
 * published the archive is empty to visitors. Once an admin has published,
 * scheduled or archived an issue of their own, or deleted a post (the audit
 * log says so), they never come back on their own: what the owner chose
 * stays. They're
 * published on the web only, so they're never emailed. A
 * `newsletter.samples_added` audit entry records each add.
 *
 * Their byline is the answers library's author the template names, when the
 * site has them; without, they have none: nobody is made up to write them.
 * Dated a week apart, the tour newest, so it heads the archive.
 */
import { randomUUID } from "node:crypto";
import {
  templateNewsletterIssues as issues,
  type SampleNewsletterPost,
  templateNewsletterIssue,
} from "@repo/contracts";
import {
  and,
  count,
  type Database,
  eq,
  inArray,
  ne,
  notInArray,
  or,
  schema,
  sql,
  type Transaction,
} from "@repo/db";
import { sitePatchActor } from "../pages/template-patch.js";

const {
  auditLog,
  authors,
  newsletterPosts: posts,
  newsletterPostAuthors: postAuthors,
} = schema;

const day = 24 * 60 * 60_000;
const ids = issues.map((issue) => issue.id);

/** How long before the tour each issue is dated: a week apart, oldest first. */
const before = (issue: SampleNewsletterPost) =>
  (issues.length - 1 - issues.indexOf(issue)) * 7 * day;

/** What the issues' add did, or would do, or why it didn't. */
export type NewsletterSamples =
  | {
      /** The titles added, oldest first. */
      added: string[];
      /** Whose byline they carry, or null when the site has no such author. */
      author: string | null;
      reason: null;
    }
  | { added: null; author: null; reason: string };

/** The ids each `newsletter.samples_added` entry records. */
const recorded = (details: unknown): string[] => {
  const entry = details as { post?: unknown; posts?: unknown } | null;
  const list = Array.isArray(entry?.posts) ? entry.posts : [entry?.post];
  return list.filter((id): id is string => typeof id === "string");
};

/**
 * The issues that would be added, or why none would: only to a newsletter
 * with no issue of its own beyond drafts, where no post was ever deleted, and
 * each issue only if it was never added and isn't there.
 */
async function toAdd(
  tx: Database,
): Promise<{ add: SampleNewsletterPost[] } | { reason: string }> {
  const [deleted] = await tx
    .select({ id: auditLog.id })
    .from(auditLog)
    .where(eq(auditLog.action, "newsletter.post_deleted"))
    .limit(1);
  if (deleted)
    return {
      reason: "an admin has deleted posts in Admin → Newsletter before",
    };
  const [own] = await tx
    .select({ value: count() })
    .from(posts)
    .where(and(ne(posts.status, "draft"), notInArray(posts.id, ids)));
  if (own?.value) return { reason: "the newsletter has issues of its own" };
  const there = await tx
    .select({ id: posts.id, slug: posts.slug, status: posts.status })
    .from(posts)
    .where(
      or(
        inArray(posts.id, ids),
        inArray(
          posts.slug,
          issues.map((issue) => issue.slug),
        ),
      ),
    );
  // One of them taken off the archive (a draft again, scheduled or
  // archived): the owner has chosen, so none is added beside it.
  if (
    there.some((post) => ids.includes(post.id) && post.status !== "published")
  )
    return {
      reason: "an admin has taken one of them off the archive",
    };
  const entries = await tx
    .select({ details: auditLog.details })
    .from(auditLog)
    .where(eq(auditLog.action, "newsletter.samples_added"));
  const done = new Set(entries.flatMap((entry) => recorded(entry.details)));
  const fresh = issues.filter((issue) => !done.has(issue.id));
  if (!fresh.length) return { reason: "they were added before" };
  const taken = new Set(there.flatMap((post) => [post.id, post.slug]));
  const add = fresh.filter(
    (issue) => !taken.has(issue.id) && !taken.has(issue.slug),
  );
  if (add.length) return { add };
  // What's left is there already, or an owner's post has its address.
  const clash = fresh.some((issue) =>
    there.some((post) => post.slug === issue.slug && post.id !== issue.id),
  );
  return {
    reason: clash
      ? "posts of the newsletter's own have their addresses"
      : "they were added before",
  };
}

/**
 * Adds the template's issues to a newsletter with no issue of its own
 * beyond drafts, each once, in one transaction (a savepoint inside the
 * caller's), published on the web only, with a `newsletter.samples_added`
 * audit entry by the site patch. With `apply` false, only says whether it
 * would.
 */
export async function installNewsletterSamples(
  db: Database | Transaction,
  { apply = true, at = new Date() }: { apply?: boolean; at?: Date } = {},
): Promise<NewsletterSamples> {
  return (db as Database).transaction(async (tx) => {
    // One add at a time, so two can't both find the newsletter empty.
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext('newsletter-samples'))`,
    );
    const found = await toAdd(tx as unknown as Database);
    if ("reason" in found)
      return { added: null, author: null, reason: found.reason };
    const [byline] = await tx
      .select({ id: authors.id, name: authors.name })
      .from(authors)
      .where(eq(authors.slug, templateNewsletterIssue.author))
      .limit(1);
    const result = {
      added: found.add.map((issue) => issue.title),
      author: byline?.name ?? null,
      reason: null,
    };
    if (!apply) return result;
    // Dated before the tour: the one already there, or the one added now.
    const [tour] = await tx
      .select({ publishedAt: posts.publishedAt })
      .from(posts)
      .where(eq(posts.id, templateNewsletterIssue.id));
    const newest = tour?.publishedAt ?? at;
    for (const issue of found.add) {
      const when = new Date(newest.getTime() - before(issue));
      await tx.insert(posts).values({
        id: issue.id,
        slug: issue.slug,
        title: issue.title,
        subtitle: issue.subtitle,
        cover: issue.cover,
        body: issue.body,
        status: "published",
        // Never emailed: nobody's inbox gets it unasked.
        delivery: "web",
        subject: issue.title,
        publishedAt: when,
        createdAt: at,
        updatedAt: at,
      });
      if (byline)
        await tx
          .insert(postAuthors)
          .values({ postId: issue.id, authorId: byline.id, position: 0 });
    }
    await tx.insert(auditLog).values({
      id: randomUUID(),
      createdAt: at,
      actorId: sitePatchActor.actorId,
      actorEmail: sitePatchActor.actorEmail,
      action: "newsletter.samples_added",
      targetType: null,
      details: { posts: found.add.map((issue) => issue.id) },
    });
    return result;
  });
}

/** "A", "A" and "B", or "A", "B" and "C". */
const listed = (titles: string[]) => {
  const quoted = titles.map((title) => `"${title}"`);
  return quoted.length < 2
    ? (quoted[0] ?? "")
    : `${quoted.slice(0, -1).join(", ")} and ${quoted.at(-1)}`;
};

/** The site patch's and site:reset's one line about the newsletter. */
export function describeNewsletterSamples(
  result: NewsletterSamples,
  apply: boolean,
): string {
  if (!result.added)
    return `Newsletter: no sample issues added, because ${result.reason}.`;
  const one = result.added.length === 1;
  const verb = apply ? "added" : "adds";
  const what = one ? "1 issue" : `${result.added.length} issues`;
  const by = result.author ? `, by ${result.author}` : "";
  return one
    ? `Newsletter: ${verb} ${what}, ${listed(result.added)}${by}, published on the web only (it's never emailed). Admin → Newsletter can change it.`
    : `Newsletter: ${verb} ${what}, ${listed(result.added)}${by}, published on the web only (they're never emailed). Admin → Newsletter can change them.`;
}
