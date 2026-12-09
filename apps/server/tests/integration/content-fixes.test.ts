import assert from "node:assert/strict";
import test from "node:test";
import {
  type FormDefinition,
  showcaseFormIds,
  showcaseForms,
  templateAnswers,
  templateGlossary,
} from "@repo/contracts";
import { createDatabase, eq, schema } from "@repo/db";
import {
  asFormerName,
  asReleased,
  contentFixes,
  describeContentFixes,
  runContentFixes,
} from "../../src/modules/pages/content-fixes.js";
import { sitePatchActor } from "../../src/modules/pages/template-patch.js";
import { emptyDatabases } from "./databases.js";

const fix = <Kind extends (typeof contentFixes)[number]["kind"]>(kind: Kind) =>
  contentFixes.find((item) => item.kind === kind) as Extract<
    (typeof contentFixes)[number],
    { kind: Kind }
  >;

// A site from before PRD 133: the Get started form as production has it
// (a person's step 2 paragraph, the old feature-page ends), a person's
// free-guide overlay, and answers and a glossary term as the release
// before wrote them. The fixes change each copy still exactly as it was,
// and leave the ones a person changed since; a second run finds nothing.
test("the content fixes change words still as they were, and leave a person's edits", {
  skip: !process.env.TEST_DATABASE_URL,
}, async (t) => {
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const made = await emptyDatabases([`content_fixes_${suffix}`]);
  if (!made) return t.skip("the test database's user can't create databases");
  const site = createDatabase(made.urls[0] as string);
  try {
    const { db } = site;
    const at = new Date("2000-01-02T00:00:00Z");
    const paragraph = fix("form-field");
    const ends = fix("form-ends");
    const overlay = fix("page-text");
    const form = showcaseForms.find(
      (item) => item.id === showcaseFormIds.getStarted,
    );
    assert.ok(form);
    // Production's form: the template's steps with a person's paragraph in
    // step 2, and the old ends.
    const old = structuredClone(form.definition) as FormDefinition;
    old.steps[1]?.fields.unshift({
      id: paragraph.field,
      key: "paragraph",
      type: "paragraph",
      label: paragraph.was,
      format: "markdown",
    } as FormDefinition["steps"][number]["fields"][number]);
    old.settings = { ...old.settings, ...ends.was } as typeof old.settings;
    // Since then a person reworded the draft's paragraph, not yet live.
    const draft = structuredClone(old);
    const own = "Our own words, not yet published.";
    (draft.steps[1]?.fields[0] as { label: string }).label = own;
    await db.insert(schema.forms).values({
      id: form.id,
      name: form.name,
      slug: form.slug,
      status: "live",
      draft,
      published: old,
      createdAt: at,
      updatedAt: at,
      publishedAt: at,
    });

    const layers = {
      ROOT: {
        type: { resolvedName: "Page" },
        isCanvas: true,
        props: {},
        nodes: [overlay.node],
        linkedNodes: {},
        hidden: false,
        displayName: "Page",
        custom: {},
      },
      [overlay.node]: {
        type: { resolvedName: "Text" },
        isCanvas: false,
        props: { tag: "p", text: overlay.was, preset: "body" },
        nodes: [],
        linkedNodes: {},
        hidden: false,
        displayName: "Text",
        custom: {},
        parent: "ROOT",
      },
    };
    const pageId = `overlay_${suffix}`;
    await db.insert(schema.pages).values({
      id: pageId,
      slug: overlay.slug,
      title: "Free guide",
      content: layers,
      published: { title: "Free guide", description: "", content: layers },
      publishedAt: at,
      createdAt: at,
      updatedAt: at,
    });

    const answer = templateAnswers.answers.find(
      (item) => item.slug === "how-long-should-an-ab-test-run",
    );
    const edited = templateAnswers.answers.find(
      (item) => item.slug === "what-to-ab-test-first",
    );
    const term = templateGlossary.terms.find((item) => item.slug === "webhook");
    assert.ok(answer && edited && term);
    await db.insert(schema.answers).values([
      {
        id: `answer_${suffix}`,
        slug: answer.slug,
        question: answer.question,
        shortAnswer: asReleased(answer.shortAnswer),
        body: asReleased(answer.body),
        status: "published",
        updatedAt: at,
      },
      // A person rewrote this one's explanation; its short answer is as
      // released.
      {
        id: `edited_${suffix}`,
        slug: edited.slug,
        question: edited.question,
        shortAnswer: asReleased(edited.shortAnswer),
        body: "A person's own explanation.",
        status: "published",
        updatedAt: at,
      },
    ]);
    await db.insert(schema.glossaryTerms).values({
      id: `term_${suffix}`,
      slug: term.slug,
      name: term.name,
      body: asReleased(term.body),
      status: "published",
      updatedAt: at,
    });

    const run = (apply: boolean) =>
      db.transaction((tx) =>
        runContentFixes(tx, {
          apply,
          at,
          actor: sitePatchActor,
          details: { sitePatch: true, templatePoint: 76 },
        }),
      );

    // The dry run lists them and writes nothing.
    const listed = await run(false);
    const report = describeContentFixes(listed, false);
    assert.match(
      report,
      /^Content fixes: 7 to make, 2 left alone where a person changed the words\./,
    );
    assert.match(
      report,
      /fix {6}Forms → Get started: what are you building\?: its step 2 paragraph says WithSeismic Starter, spelt right \(live\)/,
    );
    assert.match(
      report,
      /leave {4}Forms → Get started: what are you building\?: its step 2 paragraph says WithSeismic Starter, spelt right \(draft\)/,
    );
    assert.match(
      report,
      /fix {6}Forms → Get started: what are you building\?: its answers go to the code, the demo or an account \(draft and live\)/,
    );
    assert.match(
      report,
      /fix {6}\/overlays\/free-guide: its note speaks to visitors \(draft and live\)/,
    );
    assert.match(
      report,
      /fix {6}\/answers\/how-long-should-an-ab-test-run: its short answer/,
    );
    assert.match(
      report,
      /fix {6}\/answers\/how-long-should-an-ab-test-run: its explanation/,
    );
    assert.match(
      report,
      /fix {6}\/answers\/what-to-ab-test-first: its short answer/,
    );
    assert.match(
      report,
      /leave {4}\/answers\/what-to-ab-test-first: its explanation/,
    );
    assert.match(report, /fix {6}\/glossary\/webhook: its explanation/);
    const [untouched] = await db
      .select({ body: schema.glossaryTerms.body })
      .from(schema.glossaryTerms)
      .where(eq(schema.glossaryTerms.slug, term.slug));
    assert.equal(untouched?.body, asReleased(term.body));

    // Applied.
    assert.match(
      describeContentFixes(await run(true), true),
      /^Content fixes: 7 made, 2 left alone/,
    );
    const [stored] = await db
      .select()
      .from(schema.forms)
      .where(eq(schema.forms.id, form.id));
    const live = stored?.published as FormDefinition;
    const kept = stored?.draft as FormDefinition;
    assert.equal(live.steps[1]?.fields[0]?.label, paragraph.now);
    assert.equal(kept.steps[1]?.fields[0]?.label, own);
    // The ends are the template's in both copies.
    for (const copy of [live, kept]) {
      assert.equal(copy.settings.redirectUrl, ends.now.redirectUrl);
      assert.deepEqual(copy.settings.routes, ends.now.routes);
      // The rest of the settings stay.
      assert.equal(
        copy.settings.submitLabel,
        form.definition.settings.submitLabel,
      );
    }
    const [page] = await db
      .select()
      .from(schema.pages)
      .where(eq(schema.pages.id, pageId));
    const text = (content: unknown) =>
      (content as typeof layers)[overlay.node]?.props.text;
    assert.equal(text(page?.content), overlay.now);
    assert.equal(text(page?.published?.content), overlay.now);
    // The copy visitors saw is in the page's history.
    const versions = await db
      .select({ snapshot: schema.pageVersions.snapshot })
      .from(schema.pageVersions)
      .where(eq(schema.pageVersions.pageId, pageId));
    assert.ok(
      versions.some(
        (version) => text(version.snapshot.content) === overlay.was,
      ),
    );
    const answers = await db
      .select({
        slug: schema.answers.slug,
        shortAnswer: schema.answers.shortAnswer,
        body: schema.answers.body,
      })
      .from(schema.answers);
    const bySlug = new Map(answers.map((row) => [row.slug, row]));
    assert.equal(bySlug.get(answer.slug)?.shortAnswer, answer.shortAnswer);
    assert.equal(bySlug.get(answer.slug)?.body, answer.body);
    assert.equal(bySlug.get(edited.slug)?.shortAnswer, edited.shortAnswer);
    assert.equal(bySlug.get(edited.slug)?.body, "A person's own explanation.");
    const [fixedTerm] = await db
      .select({ body: schema.glossaryTerms.body })
      .from(schema.glossaryTerms)
      .where(eq(schema.glossaryTerms.slug, term.slug));
    assert.equal(fixedTerm?.body, term.body);
    // Each row it changed is in the audit log as the site patch.
    const entries = await db
      .select({
        action: schema.auditLog.action,
        actorId: schema.auditLog.actorId,
        details: schema.auditLog.details,
      })
      .from(schema.auditLog);
    assert.deepEqual(entries.map((entry) => entry.action).sort(), [
      "answer.updated",
      "answer.updated",
      "answer.updated",
      "form.updated",
      "form.updated",
      "glossary.updated",
      "page.updated",
    ]);
    for (const entry of entries) {
      assert.equal(entry.actorId, sitePatchActor.actorId);
      assert.equal(entry.details.contentFix, true);
      assert.equal(entry.details.templatePoint, 76);
    }

    // Nothing left to do but leave the person's words.
    const again = describeContentFixes(await run(false), false);
    assert.match(
      again,
      /^Content fixes: 0 to make, 2 left alone where a person changed the words\./,
    );
  } finally {
    await site.pool.end();
    await made.drop();
  }
});

// A site PRD 133's fixes already ran on, as production was: the paragraph,
// the overlay's note, an answer and a glossary term under the former name,
// Operator Stack. PRD 144's run gives each today's name, leaves a term a
// person rewrote since, and finds nothing on a second run.
test("the content fixes rename words PRD 133 wrote, and leave a person's edits", {
  skip: !process.env.TEST_DATABASE_URL,
}, async (t) => {
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const made = await emptyDatabases([`content_fixes_${suffix}`]);
  if (!made) return t.skip("the test database's user can't create databases");
  const site = createDatabase(made.urls[0] as string);
  try {
    const { db } = site;
    const at = new Date("2000-01-02T00:00:00Z");
    const paragraph = fix("form-field");
    const overlay = fix("page-text");
    const [formerParagraph] = paragraph.interim ?? [];
    const [formerNote] = overlay.interim ?? [];
    assert.ok(formerParagraph && formerNote);
    const form = showcaseForms.find(
      (item) => item.id === showcaseFormIds.getStarted,
    );
    assert.ok(form);
    // The template's form (its ends are today's) with PRD 133's paragraph.
    const fixed = structuredClone(form.definition) as FormDefinition;
    fixed.steps[1]?.fields.unshift({
      id: paragraph.field,
      key: "paragraph",
      type: "paragraph",
      label: formerParagraph,
      format: "markdown",
    } as FormDefinition["steps"][number]["fields"][number]);
    await db.insert(schema.forms).values({
      id: form.id,
      name: form.name,
      slug: form.slug,
      status: "live",
      draft: fixed,
      published: fixed,
      createdAt: at,
      updatedAt: at,
      publishedAt: at,
    });
    const layers = {
      ROOT: {
        type: { resolvedName: "Page" },
        isCanvas: true,
        props: {},
        nodes: [overlay.node],
        linkedNodes: {},
        hidden: false,
        displayName: "Page",
        custom: {},
      },
      [overlay.node]: {
        type: { resolvedName: "Text" },
        isCanvas: false,
        props: { tag: "p", text: formerNote, preset: "body" },
        nodes: [],
        linkedNodes: {},
        hidden: false,
        displayName: "Text",
        custom: {},
        parent: "ROOT",
      },
    };
    const pageId = `overlay_${suffix}`;
    await db.insert(schema.pages).values({
      id: pageId,
      slug: overlay.slug,
      title: "Free guide",
      content: layers,
      published: { title: "Free guide", description: "", content: layers },
      publishedAt: at,
      createdAt: at,
      updatedAt: at,
    });
    const answer = templateAnswers.answers.find(
      (item) => item.slug === "how-long-should-an-ab-test-run",
    );
    const term = templateGlossary.terms.find((item) => item.slug === "webhook");
    const edited = templateGlossary.terms.find(
      (item) => item.slug === "ab-test",
    );
    assert.ok(answer && term && edited);
    assert.match(asFormerName(answer.body), /Operator Stack/);
    await db.insert(schema.answers).values({
      id: `answer_${suffix}`,
      slug: answer.slug,
      question: answer.question,
      shortAnswer: asFormerName(answer.shortAnswer),
      body: asFormerName(answer.body),
      status: "published",
      updatedAt: at,
    });
    await db.insert(schema.glossaryTerms).values([
      {
        id: `term_${suffix}`,
        slug: term.slug,
        name: term.name,
        body: asFormerName(term.body),
        status: "published",
        updatedAt: at,
      },
      // A person added a line to this one after PRD 133's fix.
      {
        id: `edited_${suffix}`,
        slug: edited.slug,
        name: edited.name,
        body: `${asFormerName(edited.body)}\n\nOur own line.`,
        status: "published",
        updatedAt: at,
      },
    ]);
    const run = (apply: boolean) =>
      db.transaction((tx) =>
        runContentFixes(tx, {
          apply,
          at,
          actor: sitePatchActor,
          details: { sitePatch: true, templatePoint: 77 },
        }),
      );
    const report = describeContentFixes(await run(false), false);
    assert.match(
      report,
      /^Content fixes: 5 to make, 1 left alone where a person changed the words\./,
    );
    assert.match(
      report,
      /fix {6}Forms → Get started: what are you building\?: its step 2 paragraph says WithSeismic Starter, spelt right \(draft and live\)/,
    );
    assert.match(
      report,
      /fix {6}\/overlays\/free-guide: its note speaks to visitors \(draft and live\)/,
    );
    assert.match(
      report,
      /fix {6}\/glossary\/webhook: its explanation says WithSeismic Starter/,
    );
    assert.match(
      report,
      /leave {4}\/glossary\/ab-test: its explanation says WithSeismic Starter/,
    );
    assert.match(
      describeContentFixes(await run(true), true),
      /^Content fixes: 5 made, 1 left alone/,
    );
    const [stored] = await db
      .select()
      .from(schema.forms)
      .where(eq(schema.forms.id, form.id));
    for (const copy of [stored?.published, stored?.draft])
      assert.equal(
        (copy as FormDefinition).steps[1]?.fields[0]?.label,
        paragraph.now,
      );
    const [page] = await db
      .select()
      .from(schema.pages)
      .where(eq(schema.pages.id, pageId));
    const text = (content: unknown) =>
      (content as typeof layers)[overlay.node]?.props.text;
    assert.equal(text(page?.content), overlay.now);
    assert.equal(text(page?.published?.content), overlay.now);
    const [renamed] = await db
      .select({
        shortAnswer: schema.answers.shortAnswer,
        body: schema.answers.body,
      })
      .from(schema.answers);
    assert.equal(renamed?.shortAnswer, answer.shortAnswer);
    assert.equal(renamed?.body, answer.body);
    const terms = await db
      .select({
        slug: schema.glossaryTerms.slug,
        body: schema.glossaryTerms.body,
      })
      .from(schema.glossaryTerms);
    const bySlug = new Map(terms.map((row) => [row.slug, row.body]));
    assert.equal(bySlug.get(term.slug), term.body);
    assert.match(bySlug.get(edited.slug) ?? "", /Operator Stack/);
    // Nothing left to do but leave the person's words.
    assert.match(
      describeContentFixes(await run(false), false),
      /^Content fixes: 0 to make, 1 left alone where a person changed the words\./,
    );
  } finally {
    await site.pool.end();
    await made.drop();
  }
});

// Words that said "the starter" until the follow-ups of 2026-12-09: the
// launch checklist's overlay line and download, and the montage clip's
// description on its files. Each copy still as it was gets the product's
// name; a file a person described since keeps their words.
test("the content fixes name the product in the launch checklist and the montage's description", {
  skip: !process.env.TEST_DATABASE_URL,
}, async (t) => {
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const made = await emptyDatabases([`content_fixes_name_${suffix}`]);
  if (!made) return t.skip("the test database's user can't create databases");
  const site = createDatabase(made.urls[0] as string);
  try {
    const { db } = site;
    const at = new Date("2000-01-02T00:00:00Z");
    const line = contentFixes.find(
      (item) => item.kind === "page-text" && item.node === "form-1",
    ) as Extract<(typeof contentFixes)[number], { kind: "page-text" }>;
    const download = fix("download-text");
    const montage = fix("media-alt");
    assert.ok(line && download && montage);

    const layers = {
      ROOT: {
        type: { resolvedName: "Page" },
        isCanvas: true,
        props: {},
        nodes: [line.node],
        linkedNodes: {},
        hidden: false,
        displayName: "Page",
        custom: {},
      },
      [line.node]: {
        type: { resolvedName: "Form" },
        isCanvas: false,
        props: { title: "Get The launch checklist", text: line.was },
        nodes: [],
        linkedNodes: {},
        hidden: false,
        displayName: "Form",
        custom: {},
        parent: "ROOT",
      },
    };
    await db.insert(schema.pages).values({
      id: `overlay_${suffix}`,
      slug: line.slug,
      title: "The launch checklist, after a guide",
      content: layers,
      published: {
        title: "The launch checklist, after a guide",
        description: "",
        content: layers,
      },
      publishedAt: at,
      createdAt: at,
      updatedAt: at,
    });
    await db.insert(schema.downloads).values({
      id: `download_${suffix}`,
      slug: download.slug,
      title: "The launch checklist",
      description: download.was,
      url: "/downloads/launch-checklist.html",
      createdAt: at,
      updatedAt: at,
    });
    // The video and its poster as published; a person described the
    // captions since.
    const [video, webm, poster, captions] = montage.ids as [
      string,
      string,
      string,
      string,
    ];
    const own = "Our own description of the tour.";
    await db.insert(schema.mediaAssets).values(
      [
        [video, "montage.mp4", "video", "video/mp4", montage.was],
        [poster, "montage.jpg", "image", "image/jpeg", montage.was],
        [captions, "montage.vtt", "captions", "text/vtt", own],
      ].map(([id, filename, kind, mime, alt]) => ({
        id: id as string,
        kind: kind as string,
        filename: filename as string,
        mime: mime as string,
        bytes: 1,
        alt: alt as string,
        folder: "Demos",
        revision: "aaaaaaaa",
        createdAt: at,
        updatedAt: at,
      })),
    );
    assert.ok(webm);

    const run = (apply: boolean) =>
      db.transaction((tx) =>
        runContentFixes(tx, {
          apply,
          at,
          actor: sitePatchActor,
          details: { sitePatch: true, templatePoint: 80 },
        }),
      );

    const report = describeContentFixes(await run(false), false);
    assert.match(
      report,
      /^Content fixes: 3 to make, 1 left alone where a person changed the words\./,
    );
    assert.match(
      report,
      /fix {6}Media → Demos: the montage clip's description names WithSeismic Starter \(montage\.mp4 and montage\.jpg\)/,
    );
    assert.match(report, /leave {4}Media → Demos: .*\(montage\.vtt\)/);
    assert.match(
      report,
      /fix {6}Audience → Downloads → launch-checklist: its description names WithSeismic Starter/,
    );
    assert.match(
      report,
      /fix {6}\/overlays\/launch-checklist: its line names WithSeismic Starter \(draft and live\)/,
    );

    await run(true);
    const files = await db
      .select({ id: schema.mediaAssets.id, alt: schema.mediaAssets.alt })
      .from(schema.mediaAssets);
    const alts = new Map(files.map((file) => [file.id, file.alt]));
    assert.equal(alts.get(video), montage.now);
    assert.equal(alts.get(poster), montage.now);
    assert.equal(alts.get(captions), own);
    assert.match(montage.now, /^WithSeismic Starter in quick cuts: /);
    const [stored] = await db
      .select({ description: schema.downloads.description })
      .from(schema.downloads);
    assert.equal(stored?.description, download.now);
    assert.match(download.now, /built on WithSeismic Starter/);
    const [page] = await db
      .select()
      .from(schema.pages)
      .where(eq(schema.pages.slug, line.slug));
    const text = (content: unknown) =>
      (content as typeof layers)[line.node]?.props.text;
    assert.equal(text(page?.content), line.now);
    assert.equal(text(page?.published?.content), line.now);
    const entries = await db
      .select({
        action: schema.auditLog.action,
        targetId: schema.auditLog.targetId,
      })
      .from(schema.auditLog);
    assert.deepEqual(entries.map((entry) => entry.action).sort(), [
      "download.updated",
      "media.updated",
      "media.updated",
      "page.updated",
    ]);

    // Nothing left to do but leave the person's words.
    assert.match(
      describeContentFixes(await run(false), false),
      /^Content fixes: 0 to make, 1 left alone where a person changed the words\./,
    );
  } finally {
    await site.pool.end();
    await made.drop();
  }
});
