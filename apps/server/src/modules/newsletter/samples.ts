/*
 * The site template's first newsletter issue (PRD 106, part B), from
 * `templateNewsletterIssue` in the contracts. The site patch and site:reset
 * add it, as they add the sample spaces and the sample course, so a new
 * site's /newsletter isn't empty.
 *
 * Only to a newsletter with no posts, and only once. Once it's been added,
 * or an admin has written or deleted a post (the audit log says so), it
 * never comes back on its own: what the owner chose stays. It's published
 * on the web only, so it's never emailed. A `newsletter.samples_added`
 * audit entry records the add.
 *
 * Its byline is the answers library's author the template names, when the
 * site has them; without, it has none: nobody is made up to write it.
 */
import { randomUUID } from "node:crypto";
import { templateNewsletterIssue as issue } from "@repo/contracts";
import {
  count,
  type Database,
  eq,
  inArray,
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

/** What the issue's add did, or would do, or why it didn't. */
export type NewsletterSamples =
  | {
      /** The issue's title. */
      added: string;
      /** Whose byline it carries, or null when the site has no such author. */
      author: string | null;
      reason: null;
    }
  | { added: null; author: null; reason: string };

/**
 * Why the issue wouldn't be added, or null when it would: only to a
 * newsletter with no posts, that never had it and where nobody has written
 * or deleted a post.
 */
async function blocked(tx: Database): Promise<string | null> {
  const history = await tx
    .selectDistinct({ action: auditLog.action })
    .from(auditLog)
    .where(
      inArray(auditLog.action, [
        "newsletter.samples_added",
        "newsletter.post_created",
        "newsletter.post_deleted",
      ]),
    );
  if (history.some((entry) => entry.action === "newsletter.samples_added"))
    return "it was added before";
  const [existing] = await tx.select({ value: count() }).from(posts);
  if (existing?.value) return "the newsletter already has posts";
  if (history.length)
    return "an admin has written or deleted posts in Admin → Newsletter before";
  return null;
}

/**
 * Adds the template's first issue to a newsletter with no posts, once, in
 * one transaction (a savepoint inside the caller's), published on the web
 * only, with a `newsletter.samples_added` audit entry by the site patch.
 * With `apply` false, only says whether it would.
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
    const reason = await blocked(tx as unknown as Database);
    if (reason) return { added: null, author: null, reason };
    const [byline] = await tx
      .select({ id: authors.id, name: authors.name })
      .from(authors)
      .where(eq(authors.slug, issue.author))
      .limit(1);
    const result = {
      added: issue.title,
      author: byline?.name ?? null,
      reason: null,
    };
    if (!apply) return result;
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
      publishedAt: at,
      createdAt: at,
      updatedAt: at,
    });
    if (byline)
      await tx
        .insert(postAuthors)
        .values({ postId: issue.id, authorId: byline.id, position: 0 });
    await tx.insert(auditLog).values({
      id: randomUUID(),
      createdAt: at,
      actorId: sitePatchActor.actorId,
      actorEmail: sitePatchActor.actorEmail,
      action: "newsletter.samples_added",
      targetType: null,
      details: { post: issue.id },
    });
    return result;
  });
}

/** The site patch's and site:reset's one line about the newsletter. */
export function describeNewsletterSamples(
  result: NewsletterSamples,
  apply: boolean,
): string {
  if (!result.added)
    return `Newsletter: no first issue added, because ${result.reason}.`;
  const verb = apply ? "added" : "adds";
  const by = result.author ? `, by ${result.author}` : "";
  return `Newsletter: ${verb} the first issue, "${result.added}"${by}, published on the web only (it's never emailed). Admin → Newsletter can change it.`;
}
