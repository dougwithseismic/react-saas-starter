import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import type { ComponentData, PageContent } from "@repo/contracts";
import {
  componentInstanceBlock,
  countInstances,
  expandInstances,
  pagePath,
  publishedCopy,
  sameTree,
  sampleComponentIds,
  storePageSlugs,
  templateAnswers,
  templateComponents,
  templateGlossary,
  termKey,
  withSampleComponents,
} from "@repo/contracts";
import {
  and,
  createDatabase,
  type Database,
  eq,
  inArray,
  schema,
} from "@repo/db";
import { migrateDatabase } from "@repo/db/migrate";
import { createAnswers } from "../../src/modules/answers/service.js";
import { publishedBetween } from "../../src/modules/automations/publishes.js";
import { sitePatchComponents } from "../../src/modules/components/samples.js";
import { createGlossary } from "../../src/modules/glossary/service.js";
import { createAppEvents } from "../../src/modules/hooks/service.js";
import {
  describeSitePatch,
  type PatchAction,
  pageFingerprint,
  runSitePatch,
  sitePatchActor,
  type TemplatePageRow,
  templateReach,
  templateRows,
} from "../../src/modules/pages/template-patch.js";
import templateVersions from "../../src/modules/pages/template-versions.json" with {
  type: "json",
};
import {
  recordFirstVersions,
  recordVersion,
} from "../../src/modules/pages/versions.js";

type Node = {
  type: { resolvedName: string };
  props: Record<string, unknown>;
  nodes: string[];
};

// The site patch against a database: it adds, replaces and drafts in one
// go, keeps the old copy as a version, records each in the audit log as the
// site patch, never touches a page with other work on it (or one the site
// renamed, deleted or skipped), and finds nothing left to do the second
// time. Then a person restores the old copy, and the owner takes out the
// clip it was offered: neither is undone by the next run. Its own slugs, so
// it doesn't meet the template pages other tests install, and a day in 2000
// for its audit entries, which can't be deleted, so no other test reads them.
test("the site patch brings pages up to the template without overwriting anyone's work", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const { db, pool } = createDatabase(process.env.TEST_DATABASE_URL ?? "");
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const source = templateRows().find(
    (page) => page.slug === "integrations/stripe",
  );
  assert.ok(source);
  const slug = (name: string) => `patch-${name}-${suffix}`;
  const page = (name: string): TemplatePageRow => ({
    ...source,
    slug: slug(name),
  });
  const names = [
    "new",
    "old",
    "own",
    "busy",
    "draft",
    "renamed",
    "deleted",
    "skipped",
    "tested",
  ];
  const template = names.map(page);

  // As the release before left it: no clip.
  const old = structuredClone(source.content) as Record<string, Node>;
  const root = old.ROOT as Node;
  const clipId = root.nodes.find(
    (id) => old[id]?.type.resolvedName === "FeatureClip",
  );
  assert.ok(clipId);
  root.nodes = root.nodes.filter((id) => id !== clipId);
  delete old[clipId];
  const oldPage = {
    title: source.title,
    description: source.description,
    content: old as PageContent,
  };
  const own = structuredClone(old);
  const hero = Object.values(own).find(
    (node) => node.type.resolvedName === "SolutionHero",
  ) as Node;
  hero.props.title = "Our own words";

  const updatedAt = new Date("2026-11-01T10:00:00.000Z");
  const stored = (
    name: string,
    content: Record<string, unknown>,
    draft = content,
  ) => ({
    id: `patch_${name}_${suffix}`,
    slug: slug(name),
    title: source.title,
    description: source.description,
    content: draft,
    published: {
      title: source.title,
      description: source.description,
      content,
      headCode: "<meta name=keep>",
    },
    publishedAt: updatedAt,
    updatedAt,
  });
  const draftCopy = structuredClone(old);
  (
    Object.values(draftCopy).find(
      (node) => node.type.resolvedName === "SolutionHero",
    ) as Node
  ).props.title = "Not yet";
  const id = (name: string) => `patch_${name}_${suffix}`;
  const ids = ["old", "own", "busy", "draft", "skipped", "tested"].map(id);
  const known = Object.fromEntries(
    template.map((entry) => [entry.slug, [pageFingerprint(oldPage)]]),
  );
  const day = 24 * 60 * 60_000;
  const at = new Date(
    Date.UTC(2000, 0, 3, 12) + Math.floor(Math.random() * 300) * day,
  );
  // Each page it publishes raises page.published, as the command does,
  // which the publish notification reads.
  const appEvents = createAppEvents(db, { now: () => at, worker: false });
  const options = {
    known,
    template,
    earlier: [slug("deleted")],
    skip: [slug("skipped")],
    at,
    onPublished: appEvents.pagePublished,
  };
  const person = `patch-person-${suffix}`;

  try {
    await db
      .insert(schema.pages)
      .values([
        stored("old", old),
        stored("own", own),
        stored("busy", old),
        stored("draft", old, draftCopy),
        stored("skipped", old),
        stored("tested", old),
      ]);
    // Renamed: its old address redirects to the page it became.
    await db.insert(schema.pageRedirects).values({
      fromPath: pagePath(slug("renamed")),
      pageId: id("own"),
    });
    // A test set up to start next week.
    await db.insert(schema.experiments).values({
      id: `patch_test_${suffix}`,
      name: "Hero words",
      kind: "page",
      status: "draft",
      allocation: "split",
      goal: { kind: "form" },
      pageId: id("tested"),
      startsAt: new Date(at.getTime() + 7 * day),
    });
    await db.insert(schema.pageTranslations).values({
      pageId: `patch_busy_${suffix}`,
      language: "fr",
      title: "Stripe",
      content: old,
      updatedAt,
    });

    const patched = await runSitePatch(db, { apply: true, ...options });
    // Copies of the template's pages are here, so it was installed.
    assert.equal(patched.installed, true);
    const { actions } = patched;
    const named = (list: typeof actions) =>
      list.map((action) => [
        action.kind,
        action.slug.split("-")[1],
        action.kind === "leave"
          ? // Whether the shared database's audit log says how far its
            // template has got depends on the tests before.
            action.reason.replace(
              /, and (this site's template had it, so it was deleted|an earlier release's template had it, so it counts as deleted)$/,
              ", and its site had it",
            )
          : "",
      ]);
    assert.deepEqual(named(actions), [
      ["add", "new", ""],
      ["replace", "old", ""],
      ["draft", "own", ""],
      ["leave", "busy", "it has translations"],
      ["leave", "draft", "it has unpublished changes"],
      [
        "leave",
        "renamed",
        "it's missing, and its address redirects to another page, so it was renamed",
      ],
      ["leave", "deleted", "it's missing, and its site had it"],
      ["leave", "skipped", "skipped with --skip"],
      ["leave", "tested", "a test is scheduled to start on it"],
    ]);

    const rows = await db
      .select()
      .from(schema.pages)
      .where(
        inArray(
          schema.pages.slug,
          template.map((entry) => entry.slug),
        ),
      );
    const bySlug = new Map(rows.map((row) => [row.slug.split("-")[1], row]));
    const blocks = (content: unknown) => {
      const nodes = content as Record<string, Node>;
      return (nodes.ROOT?.nodes ?? []).map(
        (id) => nodes[id]?.type.resolvedName,
      );
    };
    const withClip = blocks(source.content);

    // Added and published.
    const added = bySlug.get("new");
    assert.deepEqual(blocks(added?.content), withClip);
    assert.deepEqual(blocks(added?.published?.content), withClip);

    // Replaced, keeping its own head code, with the old copy as a version.
    const replaced = bySlug.get("old");
    assert.deepEqual(blocks(replaced?.published?.content), withClip);
    assert.deepEqual(blocks(replaced?.content), withClip);
    assert.equal(replaced?.published?.headCode, "<meta name=keep>");
    assert.equal(replaced?.updatedAt.toISOString(), at.toISOString());
    const versions = await db
      .select()
      .from(schema.pageVersions)
      .where(eq(schema.pageVersions.pageId, `patch_old_${suffix}`));
    assert.ok(versions.length >= 1);

    // Edited: the clip is in the draft only, with the owner's words.
    const drafted = bySlug.get("own");
    assert.deepEqual(blocks(drafted?.content), withClip);
    assert.deepEqual(blocks(drafted?.published?.content), blocks(own));
    assert.ok(JSON.stringify(drafted?.content).includes("Our own words"));

    // Left alone.
    assert.deepEqual(bySlug.get("busy")?.content, old);
    assert.equal(
      bySlug.get("busy")?.updatedAt.toISOString(),
      updatedAt.toISOString(),
    );
    assert.deepEqual(bySlug.get("draft")?.content, draftCopy);

    // In the audit log, by the site patch, in the publish notification's
    // shape: the add and the replacement as publishes, the draft as an edit.
    const entries = await db
      .select()
      .from(schema.auditLog)
      .where(
        inArray(schema.auditLog.targetId, [
          added?.id ?? "",
          id("old"),
          id("own"),
          id("busy"),
        ]),
      );
    const entry = (pageId: string | undefined) =>
      entries.filter((each) => each.targetId === pageId);
    assert.equal(entries.length, 3);
    for (const each of entries) {
      assert.equal(each.actorId, sitePatchActor.actorId);
      assert.equal(each.actorEmail, "Site patch");
      assert.equal(each.targetType, "page");
      assert.equal(each.createdAt.toISOString(), at.toISOString());
    }
    assert.deepEqual(
      entry(added?.id).map((each) => [
        each.action,
        each.targetLabel,
        each.details.change,
        each.details.sections,
      ]),
      [
        [
          "page.published",
          pagePath(slug("new")),
          "add",
          ["FeatureClip:billing:"],
        ],
      ],
    );
    assert.deepEqual(
      entry(id("old")).map((each) => [each.action, each.details.change]),
      [["page.published", "replace"]],
    );
    assert.deepEqual(
      entry(id("own")).map((each) => [
        each.action,
        each.details.change,
        each.details.sections,
        each.details.added,
      ]),
      [
        [
          "page.updated",
          "draft",
          ["FeatureClip:billing:"],
          ["FeatureClip (billing clip)"],
        ],
      ],
    );
    const notified = await publishedBetween(
      db,
      "https://example.test",
      new Date(at.getTime() - 1),
      at,
    );
    assert.deepEqual(
      notified
        .filter((item) => item.slug.endsWith(suffix))
        .map((item) => [item.slug, item.by.email, item.url])
        .sort(),
      [
        [slug("new"), "Site patch", `https://example.test/${slug("new")}`],
        [slug("old"), "Site patch", `https://example.test/${slug("old")}`],
      ],
    );

    // Again: nothing to write.
    const { actions: again } = await runSitePatch(db, {
      apply: false,
      ...options,
    });
    assert.deepEqual(
      again.map((action) => action.kind),
      ["current", "current", ...names.slice(2).map(() => "leave")],
    );

    // A person restores the copy from before the patch and publishes it;
    // the owner of the edited page takes the clip out and publishes that.
    await db.insert(schema.user).values({
      id: person,
      name: "Owner",
      email: `${person}@example.test`,
      role: "admin",
    });
    const later = new Date(at.getTime() + day);
    await db.transaction(async (tx) => {
      const [before] = await tx
        .select()
        .from(schema.pages)
        .where(eq(schema.pages.id, id("old")));
      assert.ok(before);
      const restored = { ...oldPage, headCode: "<meta name=keep>" };
      await recordVersion(tx, before, restored, { actorId: person, at: later });
      await tx
        .update(schema.pages)
        .set({
          content: old,
          published: restored,
          publishedAt: later,
          updatedBy: person,
          updatedAt: later,
        })
        .where(eq(schema.pages.id, id("old")));
    });
    await db
      .update(schema.pages)
      .set({
        content: own,
        published: { ...oldPage, content: own },
        updatedAt: later,
      })
      .where(eq(schema.pages.id, id("own")));
    const { actions: third } = await runSitePatch(db, {
      apply: true,
      ...options,
      at: later,
    });
    assert.deepEqual(named(third).slice(0, 3), [
      ["current", "new", ""],
      [
        "leave",
        "old",
        "a person published this copy of the template's page (restoring a version, say), so it stays",
      ],
      [
        "leave",
        "own",
        "it's been edited, and the template's new sections were offered to it before",
      ],
    ]);
    const [kept] = await db
      .select({ content: schema.pages.content })
      .from(schema.pages)
      .where(eq(schema.pages.id, id("old")));
    assert.deepEqual(blocks(kept?.content), blocks(old));

    // The owner wants the template's page back after all: --replace drops
    // their edits and unpublished changes, and its history keeps the copy.
    await db
      .update(schema.pages)
      .set({ content: draftCopy })
      .where(eq(schema.pages.id, id("own")));
    const latest = new Date(later.getTime() + day);
    const { actions: forced } = await runSitePatch(db, {
      apply: true,
      ...options,
      replace: [slug("own")],
      at: latest,
    });
    assert.deepEqual(
      forced.find((action) => action.slug === slug("own")),
      { kind: "replace", slug: slug("own"), id: id("own"), forced: true },
    );
    const [back] = await db
      .select()
      .from(schema.pages)
      .where(eq(schema.pages.id, id("own")));
    assert.deepEqual(blocks(back?.content), withClip);
    assert.deepEqual(blocks(back?.published?.content), withClip);
    const ownVersions = await db
      .select({ id: schema.pageVersions.id })
      .from(schema.pageVersions)
      .where(eq(schema.pageVersions.pageId, id("own")));
    assert.ok(ownVersions.length >= 1);
    const [forcedEntry] = await db
      .select({ details: schema.auditLog.details })
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.targetId, id("own")),
          eq(schema.auditLog.createdAt, latest),
        ),
      );
    const details = forcedEntry?.details as { forced?: boolean } | undefined;
    assert.equal(details?.forced, true);

    // The restored page is made the template's again, and the next release
    // changes the template's page. Its live copy is the patch's now, so the
    // patch replaces it, though a person published an earlier version.
    const after = new Date(latest.getTime() + day);
    await runSitePatch(db, {
      apply: true,
      ...options,
      replace: [slug("old")],
      at: after,
    });
    const next = template.map((entry) =>
      entry.slug === slug("old")
        ? { ...entry, title: `${entry.title}, again` }
        : entry,
    );
    const { actions: release } = await runSitePatch(db, {
      apply: true,
      ...options,
      template: next,
      known: {
        ...known,
        [slug("old")]: [
          ...(known[slug("old")] ?? []),
          pageFingerprint(page("old")),
        ],
      },
      at: new Date(after.getTime() + day),
    });
    assert.deepEqual(
      release.find((action) => action.slug === slug("old")),
      { kind: "replace", slug: slug("old"), id: id("old") },
    );
  } finally {
    await db
      .delete(schema.appEvents)
      .where(
        and(
          eq(schema.appEvents.name, "page.published"),
          eq(schema.appEvents.occurredAt, at),
        ),
      );
    await db
      .delete(schema.pageTranslations)
      .where(inArray(schema.pageTranslations.pageId, ids));
    await db.delete(schema.pageVersions).where(
      inArray(
        schema.pageVersions.pageId,
        (
          await db
            .select({ id: schema.pages.id })
            .from(schema.pages)
            .where(
              inArray(
                schema.pages.slug,
                template.map((entry) => entry.slug),
              ),
            )
        ).map((row) => row.id),
      ),
    );
    await db.delete(schema.pages).where(
      inArray(
        schema.pages.slug,
        template.map((entry) => entry.slug),
      ),
    );
    await db.delete(schema.user).where(eq(schema.user.id, person));
    await pool.end();
  }
});

// A brand-new site: an empty database, migrated, the template never
// installed. Its own databases, as the shared one's audit log has other
// tests' installs in it, and audit entries can't be deleted. The second is
// a copy of the first, migrated, for a site the Install site template button
// installed and whose owner then deleted every page of it.
/**
 * New databases with the migrations run, the rest copied from the first
 * before anything's in it, and a way to drop them all; or null where the
 * test database's user can't create databases.
 */
async function emptyDatabases(names: string[]) {
  const base = process.env.TEST_DATABASE_URL ?? "";
  const urlOf = (name: string) => {
    const url = new URL(base);
    url.pathname = `/${name}`;
    return url.toString();
  };
  const server = createDatabase(base);
  try {
    await server.pool.query(`CREATE DATABASE "${names[0]}"`);
  } catch (error) {
    await server.pool.end();
    if ((error as { code?: string }).code === "42501") return null;
    throw error;
  }
  const drop = async () => {
    for (const name of names)
      await server.pool.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await server.pool.end();
  };
  try {
    await migrateDatabase(
      urlOf(names[0] as string),
      fileURLToPath(
        new URL("../../../../packages/db/drizzle", import.meta.url),
      ),
    );
    for (const name of names.slice(1))
      await server.pool.query(
        `CREATE DATABASE "${name}" TEMPLATE "${names[0]}"`,
      );
  } catch (error) {
    await drop();
    throw error;
  }
  return { urls: names.map(urlOf), drop };
}

test("on a new, empty database the site patch adds every page, and a site that deleted them keeps them deleted", {
  skip: !process.env.TEST_DATABASE_URL,
}, async (t) => {
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const made = await emptyDatabases([
    `site_patch_new_${suffix}`,
    `site_patch_button_${suffix}`,
  ]);
  if (!made) return t.skip("the test database's user can't create databases");
  const [newUrl, buttonUrl] = made.urls as [string, string];
  const answers = async (tx: unknown) =>
    (await createAnswers(tx as Database).installTemplate(null)).created;
  // The template's glossary (PRD 96), as the site patch adds it.
  const glossary = async (tx: unknown, apply: boolean) =>
    (
      await createGlossary(tx as Database).installTemplate(null, {
        patch: true,
        apply,
      })
    ).created;
  const rows = templateRows();
  const earlier = new Set(templateVersions.earlier);
  const kinds = (actions: PatchAction[]) =>
    [...new Set(actions.map((action) => action.kind))].sort();
  try {
    const fresh = createDatabase(newUrl);
    try {
      const { db } = fresh;
      // A page a person made at one of the template's addresses: theirs,
      // not a copy of the template's, so the template still wasn't here.
      const own = rows.find((page) => page.slug === "pricing");
      assert.ok(own);
      const at = new Date();
      await db.insert(schema.pages).values({
        id: `own_pricing_${suffix}`,
        slug: "pricing",
        title: "Our prices",
        description: own.description,
        content: own.content,
        published: {
          title: "Our prices",
          description: own.description,
          content: own.content,
        },
        publishedAt: at,
        createdAt: at,
        updatedAt: at,
      });

      // A site the template isn't on and won't be (every page skipped)
      // gets no glossary either.
      const skipped = await runSitePatch(db, {
        apply: false,
        answers,
        glossary,
        skip: rows.map((page) => page.slug),
      });
      assert.equal(skipped.installed, false);
      assert.ok(!skipped.actions.some((action) => action.kind === "add"));
      assert.equal(skipped.glossary, undefined);

      const dry = await runSitePatch(db, { apply: false, answers, glossary });
      assert.equal(dry.installed, false);
      assert.equal(dry.glossary?.length, templateGlossary.terms.length);
      for (const action of dry.actions)
        if (action.slug !== "pricing")
          assert.equal(action.kind, "add", action.slug);
      assert.notEqual(
        dry.actions.find((action) => action.slug === "pricing")?.kind,
        "replace",
      );
      assert.deepEqual(dry.answers, []);

      const applied = await runSitePatch(db, {
        apply: true,
        answers,
        glossary,
      });
      assert.equal(applied.installed, false);
      assert.equal(
        applied.actions.filter((action) => action.kind === "add").length,
        rows.length - 1,
      );
      const pages = await db
        .select({
          slug: schema.pages.slug,
          title: schema.pages.title,
          published: schema.pages.published,
        })
        .from(schema.pages);
      assert.equal(pages.length, rows.length);
      for (const page of pages) assert.ok(page.published, page.slug);
      // Their own page is still theirs.
      assert.equal(
        pages.find((page) => page.slug === "pricing")?.published?.title,
        "Our prices",
      );
      // With the answers library the header, footer and pricing page link to.
      assert.equal(applied.answers.length, templateAnswers.answers.length);
      const published = await db
        .select({ slug: schema.answers.slug })
        .from(schema.answers)
        .where(eq(schema.answers.status, "published"));
      assert.equal(published.length, templateAnswers.answers.length);
      // And the glossary the Resources menu and footer link to, published.
      assert.equal(applied.glossary?.length, templateGlossary.terms.length);
      const terms = await db
        .select({ slug: schema.glossaryTerms.slug })
        .from(schema.glossaryTerms)
        .where(eq(schema.glossaryTerms.status, "published"));
      assert.equal(terms.length, templateGlossary.terms.length);

      // Again: the template is installed now, and nothing is left to add.
      const again = await runSitePatch(db, {
        apply: false,
        answers,
        glossary,
      });
      assert.equal(again.installed, true);
      assert.ok(!again.actions.some((action) => action.kind === "add"));
      assert.deepEqual(again.glossary, []);

      // A term the owner deleted stays deleted, and one they edited keeps
      // their words: the patch only adds.
      const [first, second] = templateGlossary.terms;
      assert.ok(first && second);
      await db
        .update(schema.glossaryTerms)
        .set({ shortDefinition: "Their own words." })
        .where(eq(schema.glossaryTerms.slug, second.slug));
      await db
        .delete(schema.glossaryTerms)
        .where(eq(schema.glossaryTerms.slug, first.slug));
      await db.insert(schema.auditLog).values({
        id: crypto.randomUUID(),
        actorId: `admin_${suffix}`,
        actorEmail: "admin@example.test",
        action: "glossary.deleted",
        targetType: "glossary_term",
        targetLabel: `/glossary/${first.slug}`,
      });
      const after = await runSitePatch(db, {
        apply: true,
        answers,
        glossary,
      });
      assert.deepEqual(after.glossary, []);
      const kept = await db
        .select({ shortDefinition: schema.glossaryTerms.shortDefinition })
        .from(schema.glossaryTerms)
        .where(eq(schema.glossaryTerms.slug, second.slug));
      assert.equal(kept[0]?.shortDefinition, "Their own words.");

      // The owner deletes every page: the patch's own audit entries say the
      // template was here, so they were deleted and stay so.
      await db.delete(schema.pages);
      const emptied = await runSitePatch(db, { apply: false, answers });
      assert.equal(emptied.installed, true);
      for (const action of emptied.actions)
        assert.equal(
          action.kind,
          earlier.has(action.slug) ? "leave" : "add",
          action.slug,
        );
    } finally {
      await fresh.pool.end();
    }

    // Installed with the button (its audit entry), then every page deleted.
    const button = createDatabase(buttonUrl);
    try {
      const { db } = button;
      assert.deepEqual(
        await templateReach(db, {
          slugs: rows.map((page) => page.slug),
          known: templateVersions.versions,
          points: templateVersions.points,
        }),
        { installed: false, reached: null },
      );
      await db.insert(schema.auditLog).values({
        id: crypto.randomUUID(),
        actorId: `admin_${suffix}`,
        actorEmail: "admin@example.test",
        action: "page.template_installed",
      });
      const patch = await runSitePatch(db, { apply: false, answers });
      assert.equal(patch.installed, true);
      // An install from before installs recorded their point, and no page
      // left to tell: as before, an earlier release's page was deleted.
      assert.equal(patch.reached, null);
      assert.deepEqual(
        kinds(patch.actions.filter((action) => earlier.has(action.slug))),
        ["leave"],
      );
      assert.match(
        describeSitePatch(patch.actions, { apply: false, ...patch }),
        /Nothing here says which release/,
      );

      // Published pages at /glossary or under it are hidden by the
      // glossary's own pages, and the patch names them; a draft there
      // isn't shown anyway.
      const at = new Date();
      const content = rows[0]?.content as PageContent;
      await db.insert(schema.pages).values(
        ["glossary", "glossary/old", "glossary/draft"].map((slug) => ({
          id: `glossary_page_${slug.replace("/", "_")}_${suffix}`,
          slug,
          title: `Our ${slug}`,
          content,
          ...(slug.endsWith("draft")
            ? {}
            : {
                published: { title: `Our ${slug}`, description: "", content },
                publishedAt: at,
              }),
          createdAt: at,
          updatedAt: at,
        })),
      );
      const reported = await runSitePatch(db, { apply: false, answers });
      assert.deepEqual(reported.hidden, ["glossary", "glossary/old"]);
      const told = describeSitePatch(reported.actions, {
        apply: false,
        ...reported,
      });
      assert.match(
        told,
        /The glossary answers at \/glossary and every address under it/,
      );
      assert.match(told, /hidden {3}\/glossary\/old/);

      // The glossary goes in whole or not at all: a name someone takes
      // while it's being written leaves every term out.
      const [first] = templateGlossary.terms;
      assert.ok(first);
      const ownId = `own_term_${suffix}`;
      await db.insert(schema.glossaryTerms).values({
        id: ownId,
        slug: `their-term-${suffix}`,
        name: `Their term ${suffix}`,
      });
      const racing = new Proxy(db, {
        get(target, key, receiver) {
          if (key !== "transaction") return Reflect.get(target, key, receiver);
          return async (...args: Parameters<Database["transaction"]>) => {
            await target
              .insert(schema.glossaryNames)
              .values({ key: termKey(first.name), termId: ownId });
            return target.transaction(...args);
          };
        },
      });
      await assert.rejects(
        createGlossary(racing).installTemplate(null),
        (error: { status?: number; message?: string }) =>
          error.status === 409 &&
          /took one of these names/.test(error.message ?? ""),
      );
      assert.deepEqual(
        (
          await db
            .select({ id: schema.glossaryTerms.id })
            .from(schema.glossaryTerms)
        ).map((row) => row.id),
        [ownId],
      );
    } finally {
      await button.pool.end();
    }
  } finally {
    await made.drop();
  }
});

// A site installed from an older release that upgrades past a later one: a
// page that came in after its install is new to it, not deleted, and a page
// it had and deleted stays deleted. A made-up history of three points, so
// it doesn't hang on the template's own: point 1 had home, pricing and
// features; point 2 added about and changed home; point 3, this release,
// added contact and changed home again. Every slug is released (as on main).
test("a site installed from an older release gets the pages later releases added, and keeps its deletions", {
  skip: !process.env.TEST_DATABASE_URL,
}, async (t) => {
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const made = await emptyDatabases([`site_patch_older_${suffix}`]);
  if (!made) return t.skip("the test database's user can't create databases");
  const rows = templateRows();
  const pick = (slug: string) => {
    const found = rows.find((page) => page.slug === slug);
    if (!found) throw new Error(`No template page ${slug}`);
    return found;
  };
  const template = ["home", "pricing", "features", "about", "contact"].map(
    pick,
  );
  const home1 = { ...pick("home"), title: "Home, as point 1 had it" };
  const home2 = { ...pick("home"), title: "Home, as point 2 had it" };
  const points = {
    home: {
      [pageFingerprint(home1)]: 1,
      [pageFingerprint(home2)]: 2,
      [pageFingerprint(pick("home"))]: 3,
    },
    pricing: { [pageFingerprint(pick("pricing"))]: 1 },
    features: { [pageFingerprint(pick("features"))]: 1 },
    about: { [pageFingerprint(pick("about"))]: 2 },
    contact: { [pageFingerprint(pick("contact"))]: 3 },
  };
  const history = {
    template,
    known: Object.fromEntries(
      Object.entries(points).map(([slug, at]) => [slug, Object.keys(at)]),
    ),
    earlier: Object.keys(points),
    since: { home: 1, pricing: 1, features: 1, about: 2, contact: 3 },
    points,
    point: 3,
  };
  const site = createDatabase(made.urls[0] as string);
  try {
    const { db } = site;
    // Installed at point 1 with the button, before installs recorded a
    // point: home as point 1 had it, pricing since edited by the owner
    // (its first version is the template's), features since deleted.
    const at = new Date("2026-06-01T10:00:00.000Z");
    await db.insert(schema.auditLog).values({
      id: crypto.randomUUID(),
      createdAt: at,
      actorId: `admin_${suffix}`,
      actorEmail: "admin@example.test",
      action: "page.template_installed",
    });
    const snapshot = (page: TemplatePageRow) => ({
      title: page.title,
      description: page.description,
      content: page.content,
    });
    const edited = { ...snapshot(pick("pricing")), title: "Our prices" };
    await db.insert(schema.pages).values([
      {
        id: `home_${suffix}`,
        slug: "home",
        ...snapshot(home1),
        published: snapshot(home1),
        publishedAt: at,
        createdAt: at,
        updatedAt: at,
      },
      {
        id: `pricing_${suffix}`,
        slug: "pricing",
        ...edited,
        published: edited,
        publishedAt: at,
        createdAt: at,
        updatedAt: at,
      },
    ]);
    await db.transaction((tx) =>
      recordFirstVersions(
        tx,
        [
          { id: `home_${suffix}`, slug: "home", published: snapshot(home1) },
          {
            id: `pricing_${suffix}`,
            slug: "pricing",
            published: snapshot(pick("pricing")),
          },
        ],
        { actorId: null, at },
      ),
    );

    const byKind = (actions: PatchAction[]) =>
      Object.fromEntries(
        actions.map((action) => [
          action.slug,
          action.kind === "leave"
            ? `leave: ${action.reason}`
            : action.kind === "add" && action.later
              ? "add later"
              : action.kind,
        ]),
      );
    const dry = await runSitePatch(db, { apply: false, ...history });
    assert.equal(dry.installed, true);
    // Its pages' first versions say point 1.
    assert.equal(dry.reached, 1);
    const planned = byKind(dry.actions);
    assert.equal(planned.home, "replace");
    assert.ok(!["add", "replace"].includes(planned.pricing as string));
    assert.equal(
      planned.features,
      "leave: it's missing, and this site's template had it, so it was deleted",
    );
    assert.equal(planned.about, "add later");
    assert.equal(planned.contact, "add later");
    const report = describeSitePatch(dry.actions, { apply: false, ...dry });
    assert.match(report, /up to point 1 of its history/);
    assert.match(report, /add {6}\/about: new since this site's template/);

    // A page that was at /contact was deleted here (the owner's own, say):
    // the audit log keeps it out, though the point alone would add it.
    await db.insert(schema.auditLog).values({
      id: crypto.randomUUID(),
      actorId: `admin_${suffix}`,
      actorEmail: "admin@example.test",
      action: "page.deleted",
      targetType: "page",
      targetId: `contact_${suffix}`,
      targetLabel: "/contact",
    });
    const applied = await runSitePatch(db, { apply: true, ...history });
    const done = byKind(applied.actions);
    assert.equal(done.about, "add later");
    assert.equal(
      done.contact,
      "leave: it's missing, and the audit log shows its page was deleted",
    );
    const entries = await db
      .select({ details: schema.auditLog.details })
      .from(schema.auditLog)
      .where(eq(schema.auditLog.actorId, sitePatchActor.actorId));
    assert.ok(entries.length >= 2);
    for (const entry of entries) assert.equal(entry.details.templatePoint, 3);

    // The owner deletes the page the patch added: the patch's entries say
    // the site has point 3's template now, so it stays deleted.
    await db.delete(schema.pages).where(eq(schema.pages.slug, "about"));
    const again = await runSitePatch(db, { apply: false, ...history });
    assert.equal(again.reached, 3);
    assert.deepEqual(
      again.actions
        .filter((action) => action.kind === "add")
        .map((action) => action.slug),
      [],
    );
    assert.equal(
      byKind(again.actions).about,
      "leave: it's missing, and this site's template had it, so it was deleted",
    );
    assert.equal(byKind(again.actions).home, "current");
  } finally {
    await site.pool.end();
    await made.drop();
  }
});

// The store's two system pages (PRD 93, part A), which this release adds:
// a site whose template is from the release before gets both, published,
// though it deleted the pages it had; and once a later release lists them
// as an earlier release's, a site from before still gets them as new.
test("the site patch adds the store's Product and Category pages to a site from the release before", {
  skip: !process.env.TEST_DATABASE_URL,
}, async (t) => {
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const made = await emptyDatabases([
    `site_patch_store_${suffix}`,
    `site_patch_store_next_${suffix}`,
  ]);
  if (!made) return t.skip("the test database's user can't create databases");
  const storeSlugs = Object.values(storePageSlugs) as string[];
  // The release before the store's pages came in (PRD 93). Later releases
  // still add them, marked as having come in after the site's.
  const storeSince = templateVersions.since[storePageSlugs.product] as number;
  const previous = storeSince - 1;
  const later = templateVersions.point > storeSince;
  const newer = Object.entries(templateVersions.since as Record<string, number>)
    .filter(([slug, since]) => since > previous && !storeSlugs.includes(slug))
    .map(([slug]) => slug);
  const installedAt = async (db: Database) =>
    db.insert(schema.auditLog).values({
      id: crypto.randomUUID(),
      actorId: `admin_${suffix}`,
      actorEmail: "admin@example.test",
      action: "page.template_installed",
      details: { templatePoint: previous },
    });
  const store = (actions: PatchAction[]) =>
    actions
      .filter((action) => storeSlugs.includes(action.slug))
      .map((action) => ({
        slug: action.slug,
        kind: action.kind,
        later: action.kind === "add" ? Boolean(action.later) : false,
      }));
  try {
    const site = createDatabase(made.urls[0] as string);
    try {
      const { db } = site;
      await installedAt(db);
      const dry = await runSitePatch(db, { apply: false });
      assert.equal(dry.reached, previous);
      assert.deepEqual(store(dry.actions), [
        { slug: storePageSlugs.product, kind: "add", later },
        { slug: storePageSlugs.category, kind: "add", later },
      ]);
      // Pages later releases brought (the courses', PRD 99) come too.
      // Every other page was the site's and it deleted them.
      for (const action of dry.actions)
        if (!storeSlugs.includes(action.slug))
          assert.equal(
            action.kind,
            newer.includes(action.slug) ? "add" : "leave",
            action.slug,
          );

      await runSitePatch(db, { apply: true });
      const pages = await db
        .select({
          slug: schema.pages.slug,
          published: schema.pages.published,
          publishedAt: schema.pages.publishedAt,
        })
        .from(schema.pages);
      assert.deepEqual(
        pages.map((page) => page.slug).sort(),
        [...storeSlugs, ...newer].sort(),
      );
      for (const page of pages) {
        assert.ok(page.published, `${page.slug} is published`);
        assert.ok(page.publishedAt);
      }
      const again = await runSitePatch(db, { apply: false });
      assert.equal(again.reached, templateVersions.point);
      assert.deepEqual(
        store(again.actions).map((action) => action.kind),
        ["current", "current"],
      );
    } finally {
      await site.pool.end();
    }

    // The next release: both are an earlier release's pages, first at
    // this point. A site from the release before still gets them.
    const next = createDatabase(made.urls[1] as string);
    try {
      const { db } = next;
      await installedAt(db);
      const history = {
        earlier: [...templateVersions.earlier, ...storeSlugs],
        point: templateVersions.point + 1,
      };
      const dry = await runSitePatch(db, { apply: false, ...history });
      assert.deepEqual(store(dry.actions), [
        { slug: storePageSlugs.product, kind: "add", later: true },
        { slug: storePageSlugs.category, kind: "add", later: true },
      ]);
    } finally {
      await next.pool.end();
    }
  } finally {
    await made.drop();
  }
});

// The template's sample components (PRD 78, part A2) on a new site: the
// patch adds them before the pages, published and audited, with the about
// page made of their instances, and finds nothing to do the second time. An
// old template's copy nobody touched comes up to the template; one an admin
// changed, deleted or had purged is left alone, and the about page then
// holds instances only of the ones the site has. Its own database, as the
// components' ids are fixed.
test("the site patch adds the sample components once, and leaves one an admin changed or deleted alone", {
  skip: !process.env.TEST_DATABASE_URL,
}, async (t) => {
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const made = await emptyDatabases([`site_patch_components_${suffix}`]);
  if (!made) return t.skip("the test database's user can't create databases");
  const feature = templateComponents.find(
    (component) => component.id === sampleComponentIds.featureCard,
  );
  const stat = templateComponents.find(
    (component) => component.id === sampleComponentIds.statCard,
  );
  assert.ok(feature && stat);
  const sampleIds = [feature.id, stat.id];
  const template = templateRows().find((page) => page.slug === "about");
  assert.ok(template);
  const site = createDatabase(made.urls[0] as string);
  try {
    const { db } = site;
    const patch = (options: { apply: boolean; at?: Date }) =>
      runSitePatch(db, { ...options, components: sitePatchComponents });
    const components = () =>
      db
        .select()
        .from(schema.siteComponents)
        .where(inArray(schema.siteComponents.id, sampleIds))
        .orderBy(schema.siteComponents.id);
    const versions = async (id: string) =>
      (
        await db
          .select({ number: schema.siteComponentVersions.number })
          .from(schema.siteComponentVersions)
          .where(eq(schema.siteComponentVersions.componentId, id))
          .orderBy(schema.siteComponentVersions.number)
      ).map((row) => row.number);
    const entries = async () =>
      (
        await db
          .select({
            action: schema.auditLog.action,
            actorId: schema.auditLog.actorId,
            targetId: schema.auditLog.targetId,
            details: schema.auditLog.details,
          })
          .from(schema.auditLog)
          .where(eq(schema.auditLog.targetType, "component"))
          .orderBy(schema.auditLog.createdAt, schema.auditLog.targetId)
      ).filter((entry) => entry.actorId === sitePatchActor.actorId);
    const about = async () => {
      const [row] = await db
        .select({
          content: schema.pages.content,
          published: schema.pages.published,
        })
        .from(schema.pages)
        .where(eq(schema.pages.slug, "about"));
      assert.ok(row?.published);
      return {
        content: row.content as PageContent,
        published: row.published.content as PageContent,
      };
    };
    const kind = (actions: PatchAction[]) =>
      actions.find((action) => action.slug === "about")?.kind;
    const person = async (action: string, id: string) =>
      db.insert(schema.auditLog).values({
        id: crypto.randomUUID(),
        actorId: `admin_${suffix}`,
        actorEmail: "admin@example.test",
        action,
        targetType: "component",
        targetId: id,
      });

    // A dry run says it adds both, and writes nothing.
    const dry = await patch({ apply: false });
    assert.equal(
      dry.components,
      "Components: Adds the sample Feature card and Stat card, published, which the about page's cards are made of. Insert → Components in the page editor shows them.",
    );
    assert.equal(kind(dry.actions), "add");
    assert.deepEqual(await components(), []);

    const at = new Date();
    const applied = await patch({ apply: true, at });
    assert.match(
      describeSitePatch(applied.actions, { apply: true, ...applied }),
      /\nComponents: Added the sample Feature card and Stat card, published/,
    );
    const added = await components();
    assert.deepEqual(
      added.map((row) => [row.id, row.name]),
      [
        [feature.id, "Feature card"],
        [stat.id, "Stat card"],
      ],
    );
    for (const row of added) {
      const sample = templateComponents.find((each) => each.id === row.id);
      assert.ok(sample);
      assert.ok(sameTree(row.draft, sample.data), row.name);
      assert.ok(sameTree(row.published, publishedCopy(sample.data)), row.name);
      assert.equal(row.publishedAt?.getTime(), at.getTime());
      assert.equal(row.deletedAt, null);
      assert.deepEqual(await versions(row.id), [1]);
    }
    const created = await entries();
    assert.deepEqual(
      created.map((entry) => [entry.action, entry.targetId]),
      [
        ["component.created", feature.id],
        ["component.created", stat.id],
      ],
    );
    assert.deepEqual(created[0]?.details, {
      sitePatch: true,
      templatePoint: templateVersions.point,
      sample: true,
    });
    // The about page is their instances, published; live, it draws the
    // template's cards.
    const page = await about();
    assert.equal(countInstances(page.published, feature.id), 8);
    assert.equal(countInstances(page.published, stat.id), 4);
    assert.ok(sameTree(page.content, page.published));
    const live = new Map(
      added.map((row) => [row.id, row.published as ComponentData]),
    );
    const shown = expandInstances(page.published, live, { drafts: false });
    assert.ok(
      !Object.values(shown).some(
        (node) => node.type.resolvedName === componentInstanceBlock,
      ),
    );
    assert.ok(
      sameTree(
        shown,
        expandInstances(
          template.content,
          new Map(templateComponents.map((each) => [each.id, each.data])),
          { drafts: false },
        ),
      ),
    );

    // Again: nothing to do.
    const again = await patch({ apply: true });
    assert.equal(
      again.components,
      "Components: the sample components are up to date.",
    );
    assert.equal(kind(again.actions), "current");
    assert.equal((await entries()).length, 2);
    assert.deepEqual(
      (await components()).map((row) => row.updatedAt.getTime()),
      added.map((row) => row.updatedAt.getTime()),
    );

    // An old template's Stat card (no Dark variant) that nobody touched
    // comes up to the template, with a version; a Feature card an admin
    // changed stays theirs.
    const older = {
      ...stat.data,
      variants: stat.data.variants.filter((variant) => variant.id !== "dark"),
    };
    await db
      .update(schema.siteComponents)
      .set({ draft: older, published: older })
      .where(eq(schema.siteComponents.id, stat.id));
    const theirs = structuredClone(feature.data);
    const title = feature.data.props.find((prop) => prop.key === "title");
    assert.ok(title && theirs.tree[title.layer]);
    (
      theirs.tree[title.layer] as { props: Record<string, unknown> }
    ).props.text = "Their own title";
    await db
      .update(schema.siteComponents)
      .set({ draft: theirs })
      .where(eq(schema.siteComponents.id, feature.id));
    await person("component.updated", feature.id);
    const later = await patch({ apply: true });
    assert.equal(
      later.components,
      "Components: Brought the sample Stat card up to the template, as nobody had changed it; left Feature card alone, because an admin changed it. Insert → Components in the page editor shows them.",
    );
    const [kept, brought] = await components();
    assert.ok(sameTree(kept?.draft, theirs));
    assert.ok(sameTree(brought?.draft, stat.data));
    assert.ok(sameTree(brought?.published, publishedCopy(stat.data)));
    assert.deepEqual(await versions(stat.id), [1, 2]);
    assert.deepEqual(
      (await entries()).map((entry) => entry.action),
      ["component.created", "component.created", "component.published"],
    );
    assert.equal(kind(later.actions), "current");

    // An admin deletes the Stat card (its row is kept a week): it isn't
    // brought back, and the about page, still the template's, is written
    // with its stats as the plain layers they'd make.
    await db
      .update(schema.siteComponents)
      .set({ deletedAt: new Date() })
      .where(eq(schema.siteComponents.id, stat.id));
    await person("component.deleted", stat.id);
    const deleted = await patch({ apply: true });
    assert.equal(
      deleted.components,
      "Components: Left Feature card alone, because an admin changed it; left Stat card alone, because an admin deleted it.",
    );
    assert.equal(kind(deleted.actions), "replace");
    const without = await about();
    assert.equal(countInstances(without.published, feature.id), 8);
    assert.equal(countInstances(without.published, stat.id), 0);
    assert.ok(
      sameTree(
        without.published,
        withSampleComponents(template.content, new Set([feature.id])),
      ),
    );
    assert.ok((await components())[1]?.deletedAt);
    assert.equal(kind((await patch({ apply: false })).actions), "current");

    // Purged, its row gone and its entries kept: still not added again.
    await db
      .delete(schema.siteComponents)
      .where(eq(schema.siteComponents.id, stat.id));
    await person("component.purged", stat.id);
    const purged = await patch({ apply: true });
    assert.equal(purged.components, deleted.components);
    assert.equal(kind(purged.actions), "current");
    assert.deepEqual(
      (await components()).map((row) => row.id),
      [feature.id],
    );
  } finally {
    await site.pool.end();
    await made.drop();
  }
});
