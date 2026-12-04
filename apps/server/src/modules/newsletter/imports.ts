/*
 * Newsletter import (PRD 100, part C1): posts and subscribers from
 * Substack, beehiiv, Ghost and Kit, for Admin → Newsletter → Import.
 *
 * A dry run reads the files and the site and says what importing would
 * do, writing nothing. Posts are added in one transaction, each keeping
 * where it came from (`origin`), so importing the same export again adds
 * only what's new and never overwrites a post edited here. A published
 * post comes over published, web only, with its own date: its email went
 * out from the old platform, and nothing here sends it again.
 *
 * Subscribers are added through the Audience on the admin's word that
 * they subscribed to this newsletter there (`consent`). An address already
 * here is left as it is. Nobody imported is emailed: no confirmation, no
 * welcome emails, no referral counted. Someone who'd unsubscribed there
 * comes over unsubscribed; someone who'd bounced or complained comes over
 * unsubscribed and suppressed, so no send ever reaches them.
 *
 * Paying subscribers' subscriptions move (part C3): they already bill in
 * the creator's Stripe account, at their price. The dry run reads Stripe
 * for each paying person's customer and says, row by row, whether their
 * subscription moves or why it can't; the import records each that moves
 * as one of billing's claims, linked to the workspace of whoever verifies
 * that address, through Stripe's webhook. Nothing is charged and nothing
 * here writes a subscription.
 *
 * Addresses leave this module only in the dry run's sample, masked for a
 * read-only account (PRD 114). The import's record keeps counts, never the
 * file.
 */
import {
  emptyNewsletterImportCounts,
  emptySubscriptionClaimCounts,
  type ImportedPost,
  type ImportedSubscriber,
  type ImportProblem,
  type NewsletterImport,
  type NewsletterImportCheck,
  type NewsletterImportCounts,
  NewsletterImportError,
  type NewsletterImportInput,
  type NewsletterImportRow,
  newsletterImportLimits,
  newsletterImportPlatformNames,
  parseNewsletterPosts,
  parseNewsletterSubscribers,
} from "@repo/contracts";
import { type Database, desc, inArray, schema } from "@repo/db";
import { HTTPException } from "hono/http-exception";
import { fullView, type Privacy } from "../../lib/demo-privacy.js";
import type { Audience } from "../audience/service.js";
import type { ClaimMatch, Claims } from "../billing/claims.js";

const {
  newsletterPosts: posts,
  newsletterSuppressions: suppressions,
  newsletterImports: imports,
} = schema;

/** Rows looked up or written at once. */
const chunk = 500;
function chunks<T>(items: readonly T[], size = chunk) {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size)
    out.push(items.slice(i, i + size));
  return out;
}

const day = (date: Date | null) =>
  date ? date.toISOString().slice(0, 10) : "";

/** Problems as the report lists them: the first few hundred, and a count. */
function capped(problems: readonly ImportProblem[]) {
  return {
    problems: problems.slice(0, newsletterImportLimits.problems),
    moreProblems: Math.max(
      0,
      problems.length - newsletterImportLimits.problems,
    ),
  };
}

const skippedOf = (problems: readonly ImportProblem[]) =>
  problems.filter((problem) => problem.skipped).length;

export function createNewsletterImports(
  db: Database,
  {
    audience,
    claims,
    now = () => new Date(),
  }: {
    audience: Pick<Audience, "existingAddresses" | "importSubscribers">;
    // Billing's moved subscriptions (part C3); without them paying
    // subscribers join with the free copy, as while billing is off.
    claims?: Pick<Claims, "match" | "record" | "attachSource" | "counts">;
    now?: () => Date;
  },
) {
  /** The platform's files read, or a 400 saying why they can't be. */
  function read<T>(parse: () => T) {
    try {
      return parse();
    } catch (error) {
      if (error instanceof NewsletterImportError)
        throw new HTTPException(400, { message: error.message });
      throw error;
    }
  }

  /* Posts --------------------------------------------------------------- */

  function countPosts(
    added: readonly ImportedPost[],
    unchanged: number,
    skipped: number,
  ): NewsletterImportCounts {
    const counts = { ...emptyNewsletterImportCounts(), unchanged, skipped };
    for (const post of added) {
      counts.posts += 1;
      if (post.status === "draft") counts.drafts += 1;
      if (post.access && "paid" in post.access.rule) counts.paidPosts += 1;
    }
    return counts;
  }

  async function planPosts(input: NewsletterImportInput) {
    const file = read(() =>
      parseNewsletterPosts(input.platform, input.files, input.siteUrl),
    );
    const here = new Set<string>();
    for (const keys of chunks(file.posts.map((post) => post.key))) {
      const rows = await db
        .select({ origin: posts.origin })
        .from(posts)
        .where(inArray(posts.origin, keys));
      for (const row of rows) if (row.origin) here.add(row.origin);
    }
    const fresh = file.posts.filter((post) => !here.has(post.key));
    const skipped = skippedOf(file.problems);
    return {
      ...file,
      here,
      fresh,
      skipped,
      counts: countPosts(fresh, here.size, skipped),
    };
  }

  const postDetail = (post: ImportedPost) =>
    [
      post.status === "published"
        ? `Published ${day(post.publishedAt)}`.trim()
        : "Draft",
      post.access
        ? "paid" in post.access.rule
          ? "paid after the break"
          : "subscribers only after the break"
        : "",
      post.cover ? "with its cover" : "",
    ]
      .filter(Boolean)
      .join(" · ");

  /** Each post with a free slug: the platform's, or with -2, -3 added. */
  async function withSlugs(fresh: readonly ImportedPost[]) {
    const taken = new Set(
      (await db.select({ slug: posts.slug }).from(posts)).map(
        (row) => row.slug,
      ),
    );
    return fresh.map((post) => {
      let slug = post.slug;
      for (let n = 2; taken.has(slug); n += 1)
        slug = `${post.slug.slice(0, 95)}-${n}`;
      taken.add(slug);
      return { post, slug };
    });
  }

  async function importPosts(input: NewsletterImportInput, actorId: string) {
    const plan = await planPosts(input);
    const at = now();
    const added = new Set<string>();
    const fresh = await withSlugs(plan.fresh);
    await db.transaction(async (tx) => {
      for (const part of chunks(fresh, 100)) {
        const rows = await tx
          .insert(posts)
          .values(
            part.map(({ post, slug }) => ({
              id: crypto.randomUUID(),
              slug,
              title: post.title,
              subtitle: post.subtitle,
              cover: post.cover,
              body: post.body,
              paidBody: post.paidBody,
              access: post.access,
              status: post.status,
              // Its email went out from the old platform; a draft can
              // still be sent from here, by an admin.
              delivery: post.status === "published" ? "web" : "both",
              publishedAt:
                post.status === "published" ? (post.publishedAt ?? at) : null,
              origin: post.key,
              createdBy: actorId,
              updatedBy: actorId,
              createdAt: at,
              updatedAt: at,
            })),
          )
          .onConflictDoNothing({ target: posts.origin })
          .returning({ origin: posts.origin });
        for (const row of rows) if (row.origin) added.add(row.origin);
      }
    });
    // Any not added were taken by the same export imported at this moment.
    return {
      rows: plan.rows,
      problems: plan.problems,
      counts: countPosts(
        plan.fresh.filter((post) => added.has(post.key)),
        plan.posts.length - added.size,
        plan.skipped,
      ),
    };
  }

  /* Subscribers --------------------------------------------------------- */

  /**
   * The file's people and what happens to each paying person's Stripe
   * subscription, with those already here when the check asks. Stripe is
   * read before anything is written.
   */
  async function planPeople(
    input: NewsletterImportInput,
    { withHere = false } = {},
  ) {
    const file = read(() =>
      parseNewsletterSubscribers(input.platform, input.files),
    );
    const paying = file.subscribers.filter((person) => person.paid);
    const [here, matches] = await Promise.all([
      withHere
        ? audience.existingAddresses(
            file.subscribers.map((person) => person.email),
          )
        : new Set<string>(),
      claims
        ? claims.match(
            paying.flatMap((person) =>
              person.stripeCustomerId
                ? [{ email: person.email, customerId: person.stripeCustomerId }]
                : [],
            ),
          )
        : null,
    ]);
    const matchOf = (person: ImportedSubscriber) =>
      person.paid && person.stripeCustomerId
        ? (matches?.get(person.stripeCustomerId) ?? null)
        : null;
    // Each subscription that moves; every other paying person is unmatched,
    // and named in the problems when Stripe says why.
    const moving: Parameters<Claims["record"]>[0][number][] = [];
    const problems: ImportProblem[] = [...file.problems];
    let unmatched = 0;
    for (const person of paying) {
      const match = matchOf(person);
      if (match?.kind === "here") continue;
      if (match?.kind === "moves" && person.stripeCustomerId) {
        moving.push({
          subscriptionId: match.subscriptionId,
          customerId: person.stripeCustomerId,
          email: person.email,
          plan: match.plan,
        });
        continue;
      }
      unmatched += 1;
      if (match?.kind === "unmatched")
        problems.push({
          line: person.line,
          message: match.detail,
          skipped: false,
        });
    }
    problems.sort((a, b) => a.line - b.line);
    const notes: string[] = [];
    if (paying.length && !matches)
      notes.push(
        "Billing is off, so paying subscribers' Stripe subscriptions can't be checked or moved: they join with the free copy. Set the Stripe keys, then import again to move them.",
      );
    const noCustomer = paying.filter(
      (person) => !person.stripeCustomerId,
    ).length;
    if (noCustomer && matches)
      notes.push(
        `${noCustomer.toLocaleString("en-GB")} paying ${noCustomer === 1 ? "subscriber has" : "subscribers have"} no Stripe customer in the file, so ${noCustomer === 1 ? "their subscription" : "their subscriptions"} can't move: they join with the free copy. Comped and gifted subscribers never had one.`,
      );
    return { ...file, problems, here, matchOf, moving, unmatched, notes };
  }
  type PeoplePlan = Awaited<ReturnType<typeof planPeople>>;

  function countPeople(
    plan: PeoplePlan,
    added: readonly ImportedSubscriber[],
    unchanged: number,
    subscriptions: number,
  ): NewsletterImportCounts {
    const counts = {
      ...emptyNewsletterImportCounts(),
      unchanged,
      skipped: skippedOf(plan.problems),
      subscriptions,
      unmatched: plan.unmatched,
    };
    for (const person of added) {
      if (person.status === "subscribed") {
        counts.subscribers += 1;
        if (person.paid) counts.paid += 1;
      } else if (person.status === "unsubscribed") counts.unsubscribed += 1;
      else counts.suppressed += 1;
    }
    return counts;
  }

  /** What a paying person's subscription does, said in their row. */
  function paidDetail(person: ImportedSubscriber, match: ClaimMatch | null) {
    if (!person.paid) return "";
    if (match?.kind === "moves")
      return `pays ${match.price}: moves when they sign in with this address`;
    if (match) return match.detail;
    return person.stripeCustomerId
      ? "paying there: the free copy while billing is off"
      : "paying there, with no Stripe customer in the file: the free copy";
  }

  const personDetail = (
    person: ImportedSubscriber,
    match: ClaimMatch | null,
    here: boolean,
  ) =>
    (here
      ? ["Already here: left as it is", paidDetail(person, match)]
      : [
          person.status === "subscribed"
            ? "Subscribed"
            : person.status === "unsubscribed"
              ? "Unsubscribed there: kept off the list"
              : person.status === "bounced"
                ? "Bounced there: suppressed"
                : "Complained there: suppressed",
          paidDetail(person, match),
          person.status === "subscribed" && person.since
            ? `since ${day(person.since)}`
            : "",
        ]
    )
      .filter(Boolean)
      .join(" · ");

  /**
   * Adds the people not here yet. The Audience leaves an address it
   * already has as it is, and says which it added. Each paying person's
   * subscription that moves is kept for them, whether or not their address
   * was here already.
   */
  async function importPeople(
    input: NewsletterImportInput,
    actorId: string,
    importId: string,
  ) {
    const name = newsletterImportPlatformNames[input.platform];
    if (!input.consent)
      throw new HTTPException(400, {
        message: `Confirm these people subscribed to this newsletter on ${name}: only they can be added without confirming again`,
      });
    const plan = await planPeople(input);
    const added = await audience.importSubscribers(
      plan.subscribers.map((person) => ({
        email: person.email,
        subscribed: person.status === "subscribed",
        since: person.since,
      })),
      {
        source: `import:${input.platform}`,
        consentText: `Subscribed on ${name}, brought over by an import`,
      },
    );
    const people = plan.subscribers.filter((person) => added.has(person.email));
    const blocked = people.filter(
      (person) => person.status === "bounced" || person.status === "complained",
    );
    for (const part of chunks(blocked))
      await db
        .insert(suppressions)
        .values(
          part.map((person) => ({
            email: person.email,
            reason:
              person.status === "bounced"
                ? ("hard_bounce" as const)
                : ("complaint" as const),
            detail: `Imported from ${name}`,
            createdBy: actorId,
            createdAt: now(),
          })),
        )
        .onConflictDoNothing();
    const subscriptions =
      claims && plan.moving.length
        ? await claims.record(plan.moving, {
            source: `newsletter-import:${input.platform}`,
            sourceId: importId,
            actorId,
          })
        : 0;
    // Anyone with a verified account and a workspace is linked now; the
    // rest when they sign in.
    if (claims && subscriptions) await claims.attachSource(importId);
    return {
      rows: plan.rows,
      problems: plan.problems,
      notes: plan.notes,
      counts: countPeople(
        plan,
        people,
        plan.subscribers.length - people.length,
        subscriptions,
      ),
    };
  }

  /* The record ------------------------------------------------------------ */

  const recordOf = (row: typeof imports.$inferSelect): NewsletterImport => ({
    id: row.id,
    platform: row.platform as NewsletterImport["platform"],
    kind: row.kind as NewsletterImport["kind"],
    rows: row.rows,
    counts: { ...emptyNewsletterImportCounts(), ...row.counts },
    createdAt: row.createdAt.toISOString(),
  });

  return {
    /** The dry run: what importing would do. Writes nothing. */
    async check(
      input: NewsletterImportInput,
      privacy: Privacy = fullView,
    ): Promise<NewsletterImportCheck> {
      const take = newsletterImportLimits.sample;
      let plan: { rows: number; problems: ImportProblem[] };
      let counts: NewsletterImportCounts;
      let sample: NewsletterImportRow[];
      let notes: string[] = [];
      if (input.kind === "posts") {
        const posts = await planPosts(input);
        plan = posts;
        counts = posts.counts;
        sample = posts.posts.slice(0, take).map((post) => ({
          line: post.line,
          label: post.title,
          action: posts.here.has(post.key) ? "unchanged" : "create",
          detail: posts.here.has(post.key)
            ? "Imported before: left as it is"
            : postDetail(post),
        }));
      } else {
        const people = await planPeople(input, { withHere: true });
        plan = people;
        notes = people.notes;
        counts = countPeople(
          people,
          people.subscribers.filter((person) => !people.here.has(person.email)),
          people.here.size,
          people.moving.length,
        );
        sample = people.subscribers.slice(0, take).map((person) => ({
          line: person.line,
          label: privacy.email(person.email),
          action: people.here.has(person.email) ? "unchanged" : "create",
          detail: personDetail(
            person,
            people.matchOf(person),
            people.here.has(person.email),
          ),
        }));
      }
      return {
        platform: input.platform,
        kind: input.kind,
        rows: plan.rows,
        counts,
        sample,
        ...capped(plan.problems),
        notes,
      };
    },

    /**
     * Imports the files. Running it again adds only what's missing.
     * Subscribers need the admin's word that they subscribed there.
     */
    async apply(input: NewsletterImportInput, actorId: string) {
      const id = crypto.randomUUID();
      const { rows, problems, counts, notes } =
        input.kind === "posts"
          ? { ...(await importPosts(input, actorId)), notes: [] }
          : await importPeople(input, actorId, id);
      const [row] = await db
        .insert(imports)
        .values({
          id,
          platform: input.platform,
          kind: input.kind,
          rows,
          counts,
          createdBy: actorId,
          createdAt: now(),
        })
        .returning();
      if (!row) throw new Error("The import wasn't recorded");
      return { ...recordOf(row), ...capped(problems), notes };
    },

    /** The latest imports, newest first. */
    async list() {
      const rows = await db
        .select()
        .from(imports)
        .orderBy(desc(imports.createdAt), desc(imports.id))
        .limit(20);
      return {
        imports: rows.map(recordOf),
        subscriptions: claims
          ? await claims.counts("newsletter-import:")
          : emptySubscriptionClaimCounts(),
      };
    },
  };
}
export type NewsletterImports = ReturnType<typeof createNewsletterImports>;
