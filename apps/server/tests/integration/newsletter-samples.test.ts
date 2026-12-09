/*
 * The newsletter's sample issues (PRD 106, part B): the tour and two
 * samples, on a database of their own, since they go only into a newsletter
 * with nothing of its own published and each only once, and the audit log
 * that says so can't be cleaned up: what keeps them out (an issue of the
 * owner's published, a post deleted before) and what doesn't (a draft), a
 * site that had the tour before getting only the samples, the site patch's
 * dry run and its line with and without the template's author, the add,
 * that a visitor reads them in the archive and nobody is emailed them, and
 * that they never come back once the owner has taken them away.
 */
import assert from "node:assert/strict";
import test from "node:test";
import {
  templateNewsletterIssues as issues,
  templateNewsletterIssue as tour,
} from "@repo/contracts";
import { createDatabase, type Database, eq, schema } from "@repo/db";
import {
  describeNewsletterSamples,
  installNewsletterSamples,
} from "../../src/modules/newsletter/samples.js";
import { createNewsletterPosts } from "../../src/modules/newsletter/service.js";
import {
  describeSitePatch,
  runSitePatch,
  sitePatchActor,
} from "../../src/modules/pages/template-patch.js";
import { emptyDatabases } from "./databases.js";

const day = 24 * 60 * 60_000;

test("the newsletter's sample issues: added once each to a newsletter with nothing of its own published, on the web only, and never back once taken away", {
  skip: !process.env.TEST_DATABASE_URL,
}, async (t) => {
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const made = await emptyDatabases([`newsletter_samples_${suffix}`]);
  if (!made) return t.skip("the test database's user can't create databases");
  const { db, pool } = createDatabase(made.urls[0] as string);
  const titles = issues.map((issue) => `"${issue.title}"`);
  const listed = `${titles[0]}, ${titles[1]} and ${titles[2]}`;
  const rollback = new Error("rollback");
  /** Runs `check` in a transaction it then undoes: audit entries can't be deleted. */
  async function undone(check: (tx: Database) => Promise<void>) {
    try {
      await db.transaction(async (tx) => {
        await check(tx as unknown as Database);
        throw rollback;
      });
    } catch (error) {
      if (error !== rollback) throw error;
    }
  }
  const postRows = () => db.select().from(schema.newsletterPosts);
  const added = () =>
    db
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.action, "newsletter.samples_added"));
  // The site patch with only its newsletter step, on a site the template
  // is on (its install entry below).
  const patch = async (apply: boolean) => {
    const run = await runSitePatch(db, {
      apply,
      template: [],
      newsletter: async (tx, options) =>
        describeNewsletterSamples(
          await installNewsletterSamples(tx, options),
          options.apply,
        ),
    });
    return {
      line: run.newsletter,
      report: describeSitePatch(run.actions, {
        apply,
        newsletter: run.newsletter,
      }),
    };
  };
  const audit = (action: string, details?: Record<string, unknown>) => ({
    id: crypto.randomUUID(),
    actorId: `admin_${suffix}`,
    actorEmail: "admin@example.test",
    action,
    details,
  });
  const own = (status: "draft" | "scheduled" | "published" | "archived") => ({
    id: `own_${suffix}`,
    slug: "hello",
    title: "Hello",
    subject: "Hello",
    status,
    publishedAt: status === "published" ? new Date() : null,
  });
  try {
    // Before the template is on the site, the patch doesn't reach it.
    assert.equal((await patch(false)).line, undefined);
    await db.insert(schema.auditLog).values(audit("page.template_installed"));

    // A draft of the owner's, or a post they wrote, doesn't keep them out:
    // visitors see nothing until something is published.
    await undone(async (tx) => {
      await tx.insert(schema.newsletterPosts).values(own("draft"));
      await tx.insert(schema.auditLog).values(audit("newsletter.post_created"));
      assert.deepEqual(
        (await installNewsletterSamples(tx, { apply: false })).added,
        issues.map((issue) => issue.title),
      );
    });
    // An issue of their own published, scheduled or archived, or a post
    // deleted before: none.
    for (const status of ["published", "scheduled", "archived"] as const)
      await undone(async (tx) => {
        await tx.insert(schema.newsletterPosts).values(own(status));
        assert.deepEqual(
          await installNewsletterSamples(tx),
          {
            added: null,
            author: null,
            reason: "the newsletter has issues of its own",
          },
          status,
        );
      });
    await undone(async (tx) => {
      await tx.insert(schema.auditLog).values(audit("newsletter.post_deleted"));
      assert.equal(
        describeNewsletterSamples(await installNewsletterSamples(tx), true),
        "Newsletter: no sample issues added, because an admin has deleted posts in Admin → Newsletter before.",
      );
    });
    // The tour taken off the archive by its owner (a draft again,
    // scheduled or archived): no samples beside it.
    for (const status of ["draft", "scheduled", "archived"] as const)
      await undone(async (tx) => {
        await tx.insert(schema.newsletterPosts).values({
          id: tour.id,
          slug: tour.slug,
          title: tour.title,
          subject: tour.title,
          status,
        });
        assert.equal(
          (await installNewsletterSamples(tx)).reason,
          "an admin has taken one of them off the archive",
          status,
        );
      });
    // A draft of the owner's at a sample's address: that one is left out,
    // and when nothing else is left, the reason says so.
    await undone(async (tx) => {
      await tx
        .insert(schema.newsletterPosts)
        .values({ ...own("draft"), slug: issues[0]?.slug as string });
      assert.deepEqual(
        (await installNewsletterSamples(tx, { apply: false })).added,
        issues.slice(1).map((issue) => issue.title),
      );
      await tx.insert(schema.auditLog).values(
        audit("newsletter.samples_added", {
          posts: issues.slice(1).map((issue) => issue.id),
        }),
      );
      assert.equal(
        (await installNewsletterSamples(tx)).reason,
        "posts of the newsletter's own have their addresses",
      );
    });
    // A site that had the tour before (its entry named one post) gets only
    // the samples, dated a week and two before it.
    await undone(async (tx) => {
      const toured = new Date("2026-12-01T09:00:00Z");
      await tx.insert(schema.newsletterPosts).values({
        id: tour.id,
        slug: tour.slug,
        title: tour.title,
        subject: tour.title,
        status: "published",
        publishedAt: toured,
      });
      await tx
        .insert(schema.auditLog)
        .values(audit("newsletter.samples_added", { post: tour.id }));
      const result = await installNewsletterSamples(tx);
      assert.equal(
        describeNewsletterSamples(result, true),
        `Newsletter: added 2 issues, ${titles[0]} and ${titles[1]}, published on the web only (they're never emailed). Admin → Newsletter can change them.`,
      );
      const dates = await tx
        .select({
          id: schema.newsletterPosts.id,
          at: schema.newsletterPosts.publishedAt,
        })
        .from(schema.newsletterPosts);
      assert.deepEqual(
        Object.fromEntries(dates.map((row) => [row.id, row.at?.getTime()])),
        {
          [issues[0]?.id as string]: toured.getTime() - 14 * day,
          [issues[1]?.id as string]: toured.getTime() - 7 * day,
          [tour.id]: toured.getTime(),
        },
      );
    });

    // Without the template's author, they have no byline: nobody's made up.
    assert.equal(
      (await patch(false)).line,
      `Newsletter: adds 3 issues, ${listed}, published on the web only (they're never emailed). Admin → Newsletter can change them.`,
    );
    await db.insert(schema.authors).values({
      id: `author_${suffix}`,
      slug: tour.author,
      name: "Sam Rivera",
    });
    const dry = await patch(false);
    assert.equal(
      dry.line,
      `Newsletter: adds 3 issues, ${listed}, by Sam Rivera, published on the web only (they're never emailed). Admin → Newsletter can change them.`,
    );
    assert.ok(dry.report.includes(dry.line ?? "-"), dry.report);
    assert.equal((await postRows()).length, 0);
    assert.equal((await added()).length, 0);

    const applied = await patch(true);
    assert.equal(
      applied.line,
      `Newsletter: added 3 issues, ${listed}, by Sam Rivera, published on the web only (they're never emailed). Admin → Newsletter can change them.`,
    );
    assert.ok(applied.report.includes(applied.line ?? "-"), applied.report);
    const stored = new Map((await postRows()).map((row) => [row.id, row]));
    assert.equal(stored.size, issues.length);
    for (const issue of issues) {
      const row = stored.get(issue.id);
      assert.deepEqual(
        [
          row?.slug,
          row?.title,
          row?.subtitle,
          row?.body,
          row?.status,
          row?.delivery,
        ],
        [
          issue.slug,
          issue.title,
          issue.subtitle,
          issue.body,
          "published",
          "web",
        ],
        issue.id,
      );
      assert.deepEqual(row?.cover, issue.cover, issue.id);
    }
    const [entry, ...more] = await added();
    assert.equal(more.length, 0);
    assert.equal(entry?.actorId, sitePatchActor.actorId);
    assert.deepEqual(entry?.details, {
      posts: issues.map((issue) => issue.id),
    });

    // A visitor reads them in the archive, the tour first, with their
    // byline; none was sent to anyone.
    const posts = createNewsletterPosts(db, {});
    const archive = await posts.archiveOf({ offset: 0 });
    assert.deepEqual(
      archive.posts.map((post) => post.slug),
      issues.map((issue) => issue.slug).reverse(),
    );
    assert.deepEqual(
      archive.posts.map((post) => post.authors.map((author) => author.name)),
      issues.map(() => ["Sam Rivera"]),
    );
    assert.equal((await db.select().from(schema.newsletterSends)).length, 0);

    // Again: nothing to add.
    assert.equal(
      (await patch(true)).line,
      "Newsletter: no sample issues added, because they were added before.",
    );
    assert.equal((await postRows()).length, issues.length);

    // The owner deletes them: they don't come back.
    await db.delete(schema.newsletterPosts);
    assert.equal(
      (await patch(true)).line,
      "Newsletter: no sample issues added, because they were added before.",
    );
    assert.equal((await postRows()).length, 0);
    assert.equal((await added()).length, 1);
  } finally {
    await pool.end();
    await made.drop();
  }
});
