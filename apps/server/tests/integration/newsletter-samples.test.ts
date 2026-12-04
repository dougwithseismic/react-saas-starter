/*
 * The newsletter's first issue (PRD 106, part B), on a database of its own,
 * since it goes only into a newsletter with no posts and only once, and the
 * audit log that says so can't be cleaned up: what keeps it out (a post
 * already there, posts written or deleted before), the site patch's dry run
 * and its line with and without the template's author, the add, that a
 * visitor reads it in the archive and nobody is emailed it, and that it
 * never comes back once the owner has taken it away.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { templateNewsletterIssue as issue } from "@repo/contracts";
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

test("the newsletter's first issue: added once to a newsletter with no posts, on the web only, and never back once taken away", {
  skip: !process.env.TEST_DATABASE_URL,
}, async (t) => {
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const made = await emptyDatabases([`newsletter_samples_${suffix}`]);
  if (!made) return t.skip("the test database's user can't create databases");
  const { db, pool } = createDatabase(made.urls[0] as string);
  const title = `"${issue.title}"`;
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
  const audit = (action: string) => ({
    id: crypto.randomUUID(),
    actorId: `admin_${suffix}`,
    actorEmail: "admin@example.test",
    action,
  });

  try {
    // Before the template is on the site, the patch doesn't reach it.
    assert.equal((await patch(false)).line, undefined);
    await db.insert(schema.auditLog).values(audit("page.template_installed"));

    // A post the owner wrote first, or posts written or deleted before:
    // no issue.
    await undone(async (tx) => {
      await tx.insert(schema.newsletterPosts).values({
        id: `own_${suffix}`,
        slug: "hello",
        title: "Hello",
        subject: "Hello",
        status: "draft",
      });
      assert.deepEqual(await installNewsletterSamples(tx), {
        added: null,
        author: null,
        reason: "the newsletter already has posts",
      });
    });
    for (const action of ["newsletter.post_created", "newsletter.post_deleted"])
      await undone(async (tx) => {
        await tx.insert(schema.auditLog).values(audit(action));
        assert.equal(
          describeNewsletterSamples(await installNewsletterSamples(tx), true),
          "Newsletter: no first issue added, because an admin has written or deleted posts in Admin → Newsletter before.",
          action,
        );
      });

    // Without the template's author, it has no byline: nobody's made up.
    assert.equal(
      (await patch(false)).line,
      `Newsletter: adds the first issue, ${title}, published on the web only (it's never emailed). Admin → Newsletter can change it.`,
    );
    await db.insert(schema.authors).values({
      id: `author_${suffix}`,
      slug: issue.author,
      name: "Sam Rivera",
    });
    const dry = await patch(false);
    assert.equal(
      dry.line,
      `Newsletter: adds the first issue, ${title}, by Sam Rivera, published on the web only (it's never emailed). Admin → Newsletter can change it.`,
    );
    assert.ok(dry.report.includes(dry.line ?? "-"), dry.report);
    assert.equal((await postRows()).length, 0);
    assert.equal((await added()).length, 0);

    const applied = await patch(true);
    assert.equal(
      applied.line,
      `Newsletter: added the first issue, ${title}, by Sam Rivera, published on the web only (it's never emailed). Admin → Newsletter can change it.`,
    );
    assert.ok(applied.report.includes(applied.line ?? "-"), applied.report);
    const [stored, ...others] = await postRows();
    assert.equal(others.length, 0);
    assert.deepEqual(
      [
        stored?.id,
        stored?.slug,
        stored?.title,
        stored?.subtitle,
        stored?.body,
        stored?.status,
        stored?.delivery,
      ],
      [
        issue.id,
        issue.slug,
        issue.title,
        issue.subtitle,
        issue.body,
        "published",
        "web",
      ],
    );
    assert.deepEqual(stored?.cover, issue.cover);
    const [entry, ...more] = await added();
    assert.equal(more.length, 0);
    assert.equal(entry?.actorId, sitePatchActor.actorId);
    assert.deepEqual(entry?.details, { post: issue.id });

    // A visitor reads it in the archive, with its byline; it was never
    // sent to anyone.
    const posts = createNewsletterPosts(db, {});
    const archive = await posts.archiveOf({ offset: 0 });
    assert.deepEqual(
      archive.posts.map((post) => [post.slug, post.title]),
      [[issue.slug, issue.title]],
    );
    assert.deepEqual(
      archive.posts[0]?.authors.map((author) => author.name),
      ["Sam Rivera"],
    );
    assert.equal((await db.select().from(schema.newsletterSends)).length, 0);

    // Again: nothing to add.
    assert.equal(
      (await patch(true)).line,
      "Newsletter: no first issue added, because it was added before.",
    );
    assert.equal((await postRows()).length, 1);

    // The owner deletes it: it doesn't come back.
    await db.delete(schema.newsletterPosts);
    assert.equal(
      (await patch(true)).line,
      "Newsletter: no first issue added, because it was added before.",
    );
    assert.equal((await postRows()).length, 0);
    assert.equal((await added()).length, 1);
  } finally {
    await pool.end();
    await made.drop();
  }
});
