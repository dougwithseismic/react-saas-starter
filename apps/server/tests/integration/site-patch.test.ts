import assert from "node:assert/strict";
import test from "node:test";
import type { PageContent } from "@repo/contracts";
import {
  alternativesPath,
  competitors,
  formerHomePage,
  pagePath,
  showcaseFormIds,
  showcaseForms,
  showcaseOverlayIds,
  starterCode,
  storePageSlugs,
  templateAnswers,
  templateContent,
  templateDownload,
  templateGlossary,
  termKey,
  versusPath,
  withEachSampleSet,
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
import { createAnswers } from "../../src/modules/answers/service.js";
import { publishedBetween } from "../../src/modules/automations/publishes.js";
import {
  installShowcaseForms,
  showcasePagesHeld,
} from "../../src/modules/forms/showcases.js";
import { createGlossary } from "../../src/modules/glossary/service.js";
import { createAppEvents } from "../../src/modules/hooks/service.js";
import {
  describeSitePatch,
  type PatchAction,
  pageFingerprint,
  runSitePatch,
  sectionFingerprint,
  sectionWordsKey,
  sitePatchActor,
  type TemplatePageRow,
  templatePoint,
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
import { emptyDatabases } from "./databases.js";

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
    // A sample component's instance counts as the block it draws: whether
    // the patch writes instances or their layers depends on whether the
    // shared database's samples are ready (an earlier test deletes one).
    const blocks = (content: unknown) => {
      const nodes = withSampleComponents(
        content as PageContent,
        new Set(),
      ) as Record<string, Node>;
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
        // With each set of samples ready, as site:versions records it: the
        // patch wrote it with the ones the shared database has ready.
        [slug("old")]: [
          ...(known[slug("old")] ?? []),
          ...withEachSampleSet(page("old").content as PageContent).map(
            (content) => pageFingerprint({ ...page("old"), content }),
          ),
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

// A page a site made at an address before the template had it (its own
// /get-started, say) is the site's: the template's new sections aren't
// drafted into it. One whose history has the template's copy there is the
// template's, edited, and gets them. A made-up history: point 1 had home;
// point 2, this release, added the Stripe page.
test("a page of the site's own at an address the template came to later gets none of its sections", {
  skip: !process.env.TEST_DATABASE_URL,
}, async (t) => {
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const made = await emptyDatabases([`site_patch_own_${suffix}`]);
  if (!made) return t.skip("the test database's user can't create databases");
  const rows = templateRows();
  const pick = (slug: string) => {
    const found = rows.find((page) => page.slug === slug);
    if (!found) throw new Error(`No template page ${slug}`);
    return found;
  };
  const slug = "integrations/stripe";
  const points = {
    home: { [pageFingerprint(pick("home"))]: 1 },
    [slug]: { [pageFingerprint(pick(slug))]: 2 },
  };
  const history = {
    template: [pick("home"), pick(slug)],
    known: Object.fromEntries(
      Object.entries(points).map(([page, at]) => [page, Object.keys(at)]),
    ),
    earlier: Object.keys(points),
    since: { home: 1, [slug]: 2 },
    points,
    point: 2,
  };
  const snapshot = (page: TemplatePageRow) => ({
    title: page.title,
    description: page.description,
    content: page.content,
  });
  // Theirs: the template's page without its feature sections, so the
  // template has sections to draft into it, were it the template's.
  type Node = { nodes: string[]; type: { resolvedName: string } };
  const content = structuredClone(pick(slug).content) as Record<string, Node>;
  const root = content.ROOT as Node;
  root.nodes = root.nodes.filter((id) => {
    if (!content[id]?.type.resolvedName.startsWith("Feature")) return true;
    delete content[id];
    return false;
  });
  const own = {
    ...snapshot(pick(slug)),
    title: "Taking payments, our way",
    content: content as PageContent,
  };
  const ownId = `own_stripe_${suffix}`;
  const site = createDatabase(made.urls[0] as string);
  try {
    const { db } = site;
    const at = new Date("2026-06-01T10:00:00.000Z");
    await db.insert(schema.auditLog).values({
      id: crypto.randomUUID(),
      createdAt: at,
      actorId: `admin_${suffix}`,
      actorEmail: "admin@example.test",
      action: "page.template_installed",
      details: { templatePoint: 1 },
    });
    await db.insert(schema.pages).values([
      {
        id: `home_${suffix}`,
        slug: "home",
        ...snapshot(pick("home")),
        published: snapshot(pick("home")),
        publishedAt: at,
        createdAt: at,
        updatedAt: at,
      },
      {
        id: ownId,
        slug,
        ...own,
        published: own,
        publishedAt: at,
        createdAt: at,
        updatedAt: at,
      },
    ]);
    const stripe = async () => {
      const patch = await runSitePatch(db, { apply: false, ...history });
      assert.equal(patch.reached, 1);
      return patch.actions.find((action) => action.slug === slug);
    };
    const left = await stripe();
    assert.equal(left?.kind, "leave");
    assert.match(
      (left as { reason: string }).reason,
      /a page of the site's own is at this address/,
    );

    // Its history: theirs first, then the template's copy (put there with
    // --replace, say), then theirs again.
    const changes = { added: 0, changed: 0, removed: 0, moved: 0, fields: [] };
    await db.insert(schema.pageVersions).values(
      [own, snapshot(pick(slug)), own].map((published, index) => ({
        id: crypto.randomUUID(),
        pageId: ownId,
        number: index + 1,
        slug,
        snapshot: published,
        changes: index ? changes : { ...changes, first: true as const },
        createdAt: at,
      })),
    );
    const drafted = await stripe();
    assert.equal(drafted?.kind, "draft");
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

// The showcases (PRD 106) through the patch, on a brand-new site: their
// pages come with the forms they use and the launch checklist's download,
// in the audit log as the site patch, and the second run finds nothing.
// Then a person deletes a form, moves one overlay and deletes another: the
// next run puts none of them back, and leaves the moved one where it is.
test("the showcases come with their forms, once, and stay as a person left them", {
  skip: !process.env.TEST_DATABASE_URL,
}, async (t) => {
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const made = await emptyDatabases([`site_patch_showcases_${suffix}`]);
  if (!made) return t.skip("the test database's user can't create databases");
  const forms: Parameters<typeof runSitePatch>[1]["forms"] = (tx, options) =>
    installShowcaseForms(tx, options);
  const held = showcasePagesHeld;
  const site = createDatabase(made.urls[0] as string);
  try {
    const { db } = site;
    const dry = await runSitePatch(db, { apply: false, forms, held });
    assert.deepEqual(
      [...(dry.forms ?? [])].sort(),
      showcaseForms.map((form) => form.name).sort(),
    );
    const report = describeSitePatch(dry.actions, {
      apply: false,
      installed: dry.installed,
      forms: dry.forms,
    });
    assert.match(
      report,
      new RegExp(`Forms: ${showcaseForms.length} the showcases use to add`),
    );

    const applied = await runSitePatch(db, { apply: true, forms, held });
    assert.equal(applied.forms?.length, showcaseForms.length);
    const stored = await db
      .select({
        id: schema.forms.id,
        status: schema.forms.status,
        published: schema.forms.published,
      })
      .from(schema.forms);
    assert.deepEqual(
      stored.map((form) => form.id).sort(),
      showcaseForms.map((form) => form.id).sort(),
    );
    for (const form of stored) {
      assert.equal(form.status, "live", form.id);
      assert.ok(form.published, form.id);
    }
    // The content upgrade's download step, and the download it hands out.
    const steps = await db
      .select({ formId: schema.formDestinations.formId })
      .from(schema.formDestinations);
    assert.deepEqual(
      [...new Set(steps.map((step) => step.formId))].sort(),
      showcaseForms
        .filter((form) => form.destinations.length)
        .map((form) => form.id)
        .sort(),
    );
    const [download] = await db
      .select({ slug: schema.downloads.slug })
      .from(schema.downloads);
    assert.equal(download?.slug, templateDownload.slug);
    // The overlays have the template's own ids, which links name.
    const overlays = await db
      .select({ id: schema.pages.id })
      .from(schema.pages)
      .where(inArray(schema.pages.id, Object.values(showcaseOverlayIds)));
    assert.equal(overlays.length, Object.values(showcaseOverlayIds).length);
    // Each form, its steps and the download, in the audit log by the
    // patch, with its point.
    const audited = await db
      .select({
        action: schema.auditLog.action,
        targetId: schema.auditLog.targetId,
        details: schema.auditLog.details,
      })
      .from(schema.auditLog)
      .where(
        and(
          inArray(schema.auditLog.action, [
            "form.created",
            "form.destination_added",
            "download.created",
          ]),
          eq(schema.auditLog.actorId, sitePatchActor.actorId),
        ),
      );
    const of = (action: string) =>
      audited
        .filter((row) => row.action === action)
        .map((row) => row.targetId)
        .sort();
    assert.deepEqual(
      of("form.created"),
      showcaseForms.map((form) => form.id).sort(),
    );
    assert.deepEqual(
      of("form.destination_added"),
      showcaseForms
        .flatMap((form) => form.destinations.map(() => form.id))
        .sort(),
    );
    assert.deepEqual(of("download.created"), [
      "template_download_launch_checklist",
    ]);
    for (const row of audited)
      assert.equal(row.details.templatePoint, templatePoint, row.action);

    // Again: nothing to add.
    const again = await runSitePatch(db, { apply: false, forms, held });
    assert.ok(!again.actions.some((action) => action.kind === "add"));
    assert.deepEqual(again.forms, []);

    // A person deletes a form, moves one overlay and deletes another, as
    // the admin does: each in the audit log.
    const [form] = showcaseForms;
    assert.ok(form);
    const at = new Date();
    const person = { actorId: "owner", actorEmail: "owner@example.com" };
    await db.delete(schema.forms).where(eq(schema.forms.id, form.id));
    const movedId = showcaseOverlayIds.tryOverlay;
    const removedId = showcaseOverlayIds.welcomeBack;
    const [moved] = await db
      .update(schema.pages)
      .set({ slug: `overlays/our-own-${suffix}` })
      .where(eq(schema.pages.id, movedId))
      .returning({ slug: schema.pages.slug });
    const [removed] = await db
      .delete(schema.pages)
      .where(eq(schema.pages.id, removedId))
      .returning({ slug: schema.pages.slug });
    assert.ok(moved && removed);
    await db.insert(schema.auditLog).values([
      {
        id: crypto.randomUUID(),
        createdAt: at,
        ...person,
        action: "form.deleted",
        targetType: "form",
        targetId: form.id,
        targetLabel: form.name,
      },
      {
        id: crypto.randomUUID(),
        createdAt: at,
        ...person,
        action: "page.deleted",
        targetType: "page",
        targetId: removedId,
        targetLabel: pagePath(removed.slug),
      },
    ]);
    const after = await runSitePatch(db, { apply: true, forms, held });
    assert.deepEqual(after.forms, []);
    assert.ok(!after.actions.some((action) => action.kind === "add"));
    const left = new Map(
      after.actions.flatMap((action) =>
        action.kind === "leave" ? [[action.slug, action.reason]] : [],
      ),
    );
    const templateSlug = (id: string) =>
      templateRows().find((row) => row.id === id)?.slug ?? "";
    assert.match(left.get(templateSlug(movedId)) ?? "", /our-own/);
    assert.match(
      left.get(templateSlug(removedId)) ?? "",
      /a person deleted the template's page/,
    );
    assert.equal(
      (
        await db
          .select({ id: schema.forms.id })
          .from(schema.forms)
          .where(eq(schema.forms.id, form.id))
      ).length,
      0,
    );
    const [still] = await db
      .select({ slug: schema.pages.slug })
      .from(schema.pages)
      .where(eq(schema.pages.id, movedId));
    assert.equal(still?.slug, moved.slug);
  } finally {
    await site.pool.end();
    await made.drop();
  }
});

test("a showcase whose form can't be added is left out, and a moved one still gets its form", {
  skip: !process.env.TEST_DATABASE_URL,
}, async (t) => {
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const made = await emptyDatabases([`site_patch_held_${suffix}`]);
  if (!made) return t.skip("the test database's user can't create databases");
  const site = createDatabase(made.urls[0] as string);
  try {
    const { db } = site;
    const at = new Date();
    const person = { actorId: "owner", actorEmail: "owner@example.com" };
    const checklist = showcaseForms.find(
      (form) => form.id === showcaseFormIds.launchChecklist,
    );
    const helpful = showcaseForms.find(
      (form) => form.id === showcaseFormIds.helpful,
    );
    const tryForm = showcaseForms.find(
      (form) => form.id === showcaseFormIds.tryForm,
    );
    assert.ok(checklist && helpful && tryForm);
    // The site has a form of its own at Was this helpful?'s address, and a
    // person deleted the template's download before.
    await db.insert(schema.forms).values({
      id: `own_${suffix}`,
      name: "Our own",
      slug: helpful.slug,
      draft: helpful.definition,
    });
    await db.insert(schema.auditLog).values({
      id: crypto.randomUUID(),
      createdAt: at,
      ...person,
      action: "download.deleted",
      targetType: "download",
      targetId: "template_download_launch_checklist",
      targetLabel: templateDownload.title,
    });
    const options = {
      forms: ((tx, options) =>
        installShowcaseForms(tx, options)) satisfies Parameters<
        typeof runSitePatch
      >[1]["forms"],
      held: showcasePagesHeld,
    };
    const dry = await runSitePatch(db, { apply: false, ...options });
    const left = new Map(
      dry.actions.flatMap((action) =>
        action.kind === "leave" ? [[action.slug, action.reason]] : [],
      ),
    );
    assert.match(
      left.get(checklist.usedBy) ?? "",
      /can't be added: a person deleted the download its form sends/,
    );
    assert.match(
      left.get(helpful.usedBy) ?? "",
      /can't be added: another form is at its form's address/,
    );
    assert.deepEqual(
      [...(dry.forms ?? [])].sort(),
      showcaseForms
        .filter((form) => form !== checklist && form !== helpful)
        .map((form) => form.name)
        .sort(),
    );

    await runSitePatch(db, { apply: true, ...options });
    const pages = await db
      .select({ id: schema.pages.id })
      .from(schema.pages)
      .where(
        inArray(schema.pages.id, [
          showcaseOverlayIds.launchChecklist,
          showcaseOverlayIds.helpful,
        ]),
      );
    assert.deepEqual(pages, [], "no overlay with an empty form");
    const stored = await db.select({ id: schema.forms.id }).from(schema.forms);
    assert.deepEqual(
      stored.map((form) => form.id).sort(),
      [
        `own_${suffix}`,
        ...showcaseForms
          .filter((form) => form !== checklist && form !== helpful)
          .map((form) => form.id),
      ].sort(),
    );
    assert.deepEqual(
      await db.select({ id: schema.downloads.id }).from(schema.downloads),
      [],
    );

    // A person moves the sandbox overlay, and its form goes (without a
    // trace, as on a site that had it before forms came with it): found by
    // its id, the overlay still gets its form, in the audit log as whoever
    // installs it.
    await db
      .update(schema.pages)
      .set({ slug: `overlays/ours-${suffix}` })
      .where(eq(schema.pages.id, showcaseOverlayIds.tryForm));
    await db.delete(schema.forms).where(eq(schema.forms.id, tryForm.id));
    const added = await installShowcaseForms(db, { actor: person, at });
    assert.deepEqual(added, [{ id: tryForm.id, name: tryForm.name }]);
    const [entry] = await db
      .select({
        actorId: schema.auditLog.actorId,
        details: schema.auditLog.details,
      })
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.action, "form.created"),
          eq(schema.auditLog.targetId, tryForm.id),
          eq(schema.auditLog.actorId, person.actorId),
        ),
      );
    assert.deepEqual(entry, {
      actorId: person.actorId,
      details: { showcase: true },
    });
  } finally {
    await site.pool.end();
    await made.drop();
  }
});

// From PRD 106 to template point 75 the header's Get started went to a
// showcase page (since point 76 its button is Get the code). On a site
// that can't have that page yet (a form of its own is at its form's
// address), the header's update waits with it rather than publish a link
// to a missing page. The run says what it held back in its audit details,
// so once the address is free both come, though the site has reached the
// point Get started came in at and this release's template counts it as
// an earlier release's page: held back, it was never here, so it isn't
// taken for deleted.
test("the header's update waits for a Get started page that can't be added", {
  skip: !process.env.TEST_DATABASE_URL,
}, async (t) => {
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const made = await emptyDatabases([`site_patch_waits_${suffix}`]);
  if (!made) return t.skip("the test database's user can't create databases");
  const rows = templateRows();
  const current = rows.find((page) => page.slug === "site-header");
  const form = showcaseForms.find(
    (item) => item.id === showcaseFormIds.getStarted,
  );
  const getStarted = rows.find((page) => page.slug === form?.usedBy);
  /** A page with every link to `from` going to `to` instead. */
  const relink = <Page extends { content: PageContent }>(
    page: Page,
    from: string,
    to: string,
  ): Page => ({
    ...page,
    content: JSON.parse(
      JSON.stringify(page.content).replaceAll(
        JSON.stringify(from),
        JSON.stringify(to),
      ),
    ) as PageContent,
  });
  // The header with its button going to Get started, as it was until
  // point 75.
  const header =
    current &&
    getStarted &&
    relink(current, starterCode, pagePath(getStarted.slug));
  // A page the first run adds, so it writes to the audit log: one no
  // release had, so it stays out of template-versions.json's `earlier`
  // (which would count it as deleted) as the template moves on.
  const compare = rows.find((page) => page.slug === "compare");
  const hub = compare && { ...compare, slug: `patch-hub-${suffix}` };
  assert.ok(header && form && getStarted && hub);
  const path = pagePath(getStarted.slug);
  assert.ok(JSON.stringify(header.content).includes(JSON.stringify(path)));
  // The header as the release before had it: Get started went to sign-up.
  const old = {
    title: header.title,
    description: header.description,
    content: relink(header, path, "/sign-up").content,
  };
  assert.notEqual(pageFingerprint(old), pageFingerprint(header));
  const options = {
    template: [header, getStarted, hub],
    known: {
      [header.slug]: [pageFingerprint(old)],
      [getStarted.slug]: [pageFingerprint(getStarted)],
    },
    // The release before had no hub, so the first run adds it, whichever
    // point the template has reached since.
    earlier: templateVersions.earlier.filter((slug) => slug !== hub.slug),
    forms: ((tx, options) =>
      installShowcaseForms(tx, options)) satisfies Parameters<
      typeof runSitePatch
    >[1]["forms"],
    held: showcasePagesHeld,
  };
  const site = createDatabase(made.urls[0] as string);
  try {
    const { db } = site;
    const at = new Date("2000-01-02T00:00:00Z");
    const headerId = `header_${suffix}`;
    await db.insert(schema.pages).values({
      id: headerId,
      slug: header.slug,
      ...old,
      published: old,
      publishedAt: at,
      createdAt: at,
      updatedAt: at,
    });
    await db.insert(schema.forms).values({
      id: `own_${suffix}`,
      name: "Our own",
      slug: form.slug,
      draft: form.definition,
    });
    // The first run is the release Get started came in at; this one is
    // later, and has it among the earlier releases' pages.
    const cameIn = (templateVersions.since as Record<string, number>)[
      getStarted.slug
    ];
    assert.ok(cameIn !== undefined && cameIn < templatePoint);
    assert.ok((templateVersions.earlier as string[]).includes(getStarted.slug));
    const published = async () => {
      const [row] = await db
        .select({ published: schema.pages.published })
        .from(schema.pages)
        .where(eq(schema.pages.id, headerId));
      return JSON.stringify(row?.published?.content);
    };

    const dry = await runSitePatch(db, {
      apply: false,
      ...options,
      point: cameIn,
    });
    const left = new Map(
      dry.actions.flatMap((action) =>
        action.kind === "leave" ? [[action.slug, action.reason]] : [],
      ),
    );
    assert.match(
      left.get(getStarted.slug) ?? "",
      /can't be added: another form is at its form's address/,
    );
    assert.match(
      left.get(header.slug) ?? "",
      new RegExp(
        `^it links to ${path}, which can't be added yet, so it waits for it: another form is at its form's address`,
      ),
    );
    await runSitePatch(db, { apply: true, ...options, point: cameIn });
    assert.ok(!(await published()).includes(JSON.stringify(path)));
    assert.ok((await published()).includes(JSON.stringify("/sign-up")));
    const [entry] = await db
      .select({ details: schema.auditLog.details })
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.actorId, sitePatchActor.actorId),
          eq(schema.auditLog.targetLabel, pagePath(hub.slug)),
        ),
      );
    assert.equal(entry?.details.templatePoint, cameIn);
    assert.deepEqual(entry?.details.held, [getStarted.slug]);

    // The site's own form goes: Get started is added, and the header with
    // it.
    await db.delete(schema.forms).where(eq(schema.forms.id, `own_${suffix}`));
    const next = await runSitePatch(db, { apply: false, ...options });
    // The site has reached Get started's point (the hub's copy is a later
    // one's), which alone would make a missing Get started a deleted one.
    assert.ok((next.reached ?? 0) >= cameIn);
    assert.deepEqual(
      next.actions.map((action) => [action.slug, action.kind]),
      [
        [header.slug, "replace"],
        [getStarted.slug, "add"],
        [hub.slug, "current"],
      ],
    );
    await runSitePatch(db, { apply: true, ...options });
    assert.ok((await published()).includes(JSON.stringify(path)));
  } finally {
    await site.pool.end();
    await made.drop();
  }
});

// Template point 48 (PRD 115) on sites from the release before, with a
// made-up history from that point: the comparison hub and every comparison
// page are added; an untouched footer (without its Compare column) and home
// (with the hero's old words) are replaced. A home its owner edited keeps
// their edits and gets the hero's new words in its draft, once.
test("the comparison pages come to a site from the release before, and an edited home's hero gets its new words in a draft", {
  skip: !process.env.TEST_DATABASE_URL,
}, async (t) => {
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const made = await emptyDatabases([
    `site_patch_versus_${suffix}`,
    `site_patch_versus_edited_${suffix}`,
  ]);
  if (!made) return t.skip("the test database's user can't create databases");
  const rows = templateRows();
  const pick = (slug: string) => {
    const found = rows.find((page) => page.slug === slug);
    if (!found) throw new Error(`No template page ${slug}`);
    return found;
  };
  const diy = "compare/starter-vs-building-it-yourself";
  // The hub, each comparison and each "Alternatives to" page (part B).
  const versus = [
    "compare",
    ...competitors.map((entry) => versusPath(entry.key).slice(1)),
    ...competitors.map((entry) => alternativesPath(entry.key).slice(1)),
  ];
  // The home page before the Operator Stack look, whose hero (HomeHero) is the
  // section that takes new words; today's home has none.
  const home: TemplatePageRow = {
    slug: formerHomePage.slug,
    title: formerHomePage.title,
    description: formerHomePage.description,
    content: templateContent(formerHomePage, { sampleSections: true }),
  };
  const footer = pick("site-footer");
  /** A copy of the page with its first `block` changed by `change`. */
  const changed = (
    page: TemplatePageRow,
    block: string,
    change: (props: Record<string, unknown>) => Record<string, unknown>,
  ) => {
    const content = structuredClone(page.content) as Record<string, Node>;
    const node = Object.values(content).find(
      (each) => each.type?.resolvedName === block,
    ) as Node;
    node.props = change(node.props);
    return {
      page: { ...page, content: content as PageContent },
      node,
    };
  };
  const heroBefore = changed(home, "HomeHero", (props) => ({
    ...props,
    title: "Words the release before had",
  }));
  const homeBefore = heroBefore.page;
  const footerBefore = changed(footer, "SiteFooter", (props) => ({
    ...props,
    columns: (props.columns as unknown[]).slice(0, -1),
  })).page;
  const heroNow = Object.values(home.content as Record<string, Node>).find(
    (node) => node.type?.resolvedName === "HomeHero",
  ) as Node;
  const points: Record<string, Record<string, number>> = {
    home: { [pageFingerprint(homeBefore)]: 47, [pageFingerprint(home)]: 48 },
    "site-footer": {
      [pageFingerprint(footerBefore)]: 47,
      [pageFingerprint(footer)]: 48,
    },
    [diy]: { [pageFingerprint(pick(diy))]: 10 },
    ...Object.fromEntries(
      versus.map((slug) => [slug, { [pageFingerprint(pick(slug))]: 48 }]),
    ),
  };
  const history = {
    template: [home, footer, pick(diy), ...versus.map(pick)],
    known: Object.fromEntries(
      Object.entries(points).map(([slug, at]) => [slug, Object.keys(at)]),
    ),
    earlier: ["home", "site-footer", diy],
    since: {
      home: 1,
      "site-footer": 1,
      [diy]: 10,
      ...Object.fromEntries(versus.map((slug) => [slug, 48])),
    },
    points,
    point: 48,
    sections: {
      HomeHero: [
        sectionFingerprint(heroBefore.node),
        sectionFingerprint(heroNow),
      ],
    },
  };
  const snapshot = (page: TemplatePageRow) => ({
    title: page.title,
    description: page.description,
    content: page.content,
  });
  const at = new Date("2026-12-01T10:00:00.000Z");
  /** The site as the release before installed it, with `homeCopy` at /. */
  const install = async (
    db: Database,
    homeCopy: ReturnType<typeof snapshot>,
  ) => {
    await db.insert(schema.auditLog).values({
      id: crypto.randomUUID(),
      createdAt: at,
      actorId: `admin_${suffix}`,
      actorEmail: "admin@example.test",
      action: "page.template_installed",
      details: { templatePoint: 47 },
    });
    await db.insert(schema.pages).values(
      [
        { slug: "home", copy: homeCopy },
        { slug: "site-footer", copy: snapshot(footerBefore) },
        { slug: diy, copy: snapshot(pick(diy)) },
      ].map(({ slug, copy }) => ({
        id: `${slug.replaceAll("/", "_")}_${suffix}`,
        slug,
        ...copy,
        published: copy,
        publishedAt: at,
        createdAt: at,
        updatedAt: at,
      })),
    );
  };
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
  try {
    const site = createDatabase(made.urls[0] as string);
    try {
      const { db } = site;
      await install(db, snapshot(homeBefore));
      const dry = await runSitePatch(db, { apply: false, ...history });
      assert.equal(dry.reached, 47);
      assert.deepEqual(byKind(dry.actions), {
        home: "replace",
        "site-footer": "replace",
        [diy]: "current",
        ...Object.fromEntries(versus.map((slug) => [slug, "add"])),
      });
      await runSitePatch(db, { apply: true, ...history });
      const pages = await db
        .select({ slug: schema.pages.slug, published: schema.pages.published })
        .from(schema.pages);
      const published = (slug: string) =>
        JSON.stringify(pages.find((page) => page.slug === slug)?.published);
      for (const slug of versus) assert.ok(published(slug) !== undefined, slug);
      assert.match(published("compare/starter-vs-kajabi"), /"CostCurve"/);
      assert.match(published("compare"), /"VersusHero"/);
      assert.match(published("alternatives/kajabi"), /"Alternatives"/);
      // The footer has the Compare column now, and the home page the new words.
      for (const entry of competitors.filter((each) => each.footer))
        assert.ok(
          published("site-footer").includes(
            JSON.stringify(versusPath(entry.key)),
          ),
          entry.key,
        );
      assert.ok(!published("home").includes("Words the release before had"));
      const again = await runSitePatch(db, { apply: false, ...history });
      assert.deepEqual(
        [...new Set(again.actions.map((action) => action.kind))],
        ["current"],
      );
    } finally {
      await site.pool.end();
    }

    const edited = createDatabase(made.urls[1] as string);
    try {
      const { db } = edited;
      const ours = { ...snapshot(homeBefore), title: "Our home" };
      await install(db, ours);
      const dry = await runSitePatch(db, { apply: false, ...history });
      const planned = dry.actions.find((action) => action.slug === "home");
      assert.equal(planned?.kind, "draft");
      assert.deepEqual(planned?.kind === "draft" ? planned.refreshed : [], [
        "HomeHero",
      ]);
      assert.match(
        describeSitePatch(dry.actions, { apply: false, ...dry }),
        /draft {4}\/: gives HomeHero the template's new words/,
      );
      await runSitePatch(db, { apply: true, ...history });
      const [row] = await db
        .select({
          title: schema.pages.title,
          content: schema.pages.content,
          published: schema.pages.published,
        })
        .from(schema.pages)
        .where(eq(schema.pages.slug, "home"));
      // The draft has the new words and keeps the owner's title; visitors
      // see the owner's page until a person publishes it.
      assert.equal(row?.title, "Our home");
      const draftHero = Object.values(
        row?.content as Record<string, Node>,
      ).find((node) => node.type?.resolvedName === "HomeHero");
      assert.deepEqual(draftHero?.props, heroNow.props);
      assert.deepEqual(row?.published, ours);
      const entries = await db
        .select({ details: schema.auditLog.details })
        .from(schema.auditLog)
        .where(
          and(
            eq(schema.auditLog.actorId, sitePatchActor.actorId),
            eq(schema.auditLog.action, "page.updated"),
          ),
        );
      assert.equal(entries.length, 1);
      assert.deepEqual(entries[0]?.details.sections, [
        sectionWordsKey(heroNow),
      ]);
      // The owner throws the draft away: the words aren't offered again.
      await db
        .update(schema.pages)
        .set({ content: ours.content, updatedAt: at })
        .where(eq(schema.pages.slug, "home"));
      const again = await runSitePatch(db, { apply: false, ...history });
      assert.equal(
        byKind(again.actions).home,
        "leave: it's been edited, and the template's new sections were offered to it before",
      );
    } finally {
      await edited.pool.end();
    }
  } finally {
    await made.drop();
  }
});
