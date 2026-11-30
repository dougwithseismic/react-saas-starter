import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  demosPublishedSchema,
  docPageSchema,
  docsIndexSchema,
  docsSearchSchema,
  featureCatalogue,
  homeHeroBadges,
  siteTemplate,
} from "@repo/contracts";
import { checkDocVideos } from "../../src/modules/demo/clips.js";
import {
  docsSource,
  publicDocsRoutes,
} from "../../src/modules/docs/public-routes.js";
import { createPublicDocs, parseDoc } from "../../src/modules/docs/service.js";
import { findDocsFolder } from "../../src/modules/handbook/service.js";

const doc = (title: string, section: string, body: string, extra = "") =>
  `---\ntitle: ${title}\nsummary: About ${title.toLowerCase()}.\nsection: ${section}\n${extra}---\n\n${body}\n`;

async function folder() {
  const dir = await mkdtemp(join(tmpdir(), "public-docs-"));
  await writeFile(
    join(dir, "01-intro.md"),
    doc(
      "Introduction",
      "Get started",
      "# Introduction\n\nWhat it is.\n\n## Parts\n\nAccounts and billing.",
      "updated: 2026-11-20\n",
    ),
  );
  await writeFile(
    join(dir, "02-run-locally.md"),
    doc(
      "Run it locally",
      "Get started",
      "## Install\n\nRun `pnpm install`.\n\n## Start\n\nThen the webhook secret.",
    ),
  );
  await writeFile(
    join(dir, "20-billing.md"),
    doc(
      "Billing",
      "Billing",
      "## Plans\n\nSet the Stripe webhook secret.\n\nSet `STRIPE_SECRET_KEY` in _emphasis_.\n\n```\nwebhook in code\n```",
    ),
  );
  // Not docs: a reserved slug, a file without a number, a note.
  await writeFile(join(dir, "30-api.md"), doc("API", "Operate", "Hidden."));
  await writeFile(join(dir, "notes.md"), "Not a doc.");
  return dir;
}

test("a doc reads its frontmatter and drops a leading title", () => {
  const parsed = parseDoc(
    "01-intro.md",
    doc(
      "Introduction",
      "Get started",
      "# Introduction\n\n## Parts\n\nText.",
      "updated: 2026-11-20\n",
    ),
    new Date("2026-01-01T00:00:00Z"),
  );
  assert.ok(parsed);
  assert.equal(parsed.slug, "intro");
  assert.equal(parsed.section, "Get started");
  assert.equal(parsed.updatedAt, "2026-11-20T00:00:00.000Z");
  assert.equal(parsed.source, "docs/public/01-intro.md");
  assert.ok(parsed.markdown.startsWith("## Parts"));
  assert.deepEqual(parsed.headings, [{ depth: 2, text: "Parts", id: "parts" }]);
  // No date in the frontmatter: the file's own.
  assert.equal(
    parseDoc("02-x.md", doc("X", "Y", "Body"), new Date("2026-01-01T00:00:00Z"))
      ?.updatedAt,
    "2026-01-01T00:00:00.000Z",
  );
  assert.equal(parseDoc("05-search.md", doc("S", "Y", "B"), new Date()), null);
});

test("the index groups docs by section in file order", async () => {
  const docs = createPublicDocs({ dir: await folder() });
  const index = docsIndexSchema.parse(await docs.index());
  assert.deepEqual(
    index.sections.map((section) => [
      section.name,
      section.docs.map((d) => d.slug),
    ]),
    [
      ["Get started", ["intro", "run-locally"]],
      ["Billing", ["billing"]],
    ],
  );
});

test("a doc page carries the docs either side of it", async () => {
  const docs = createPublicDocs({ dir: await folder() });
  const page = docPageSchema.parse(await docs.page("run-locally"));
  assert.equal(page.previous?.slug, "intro");
  assert.equal(page.next?.slug, "billing");
  assert.equal((await docs.page("intro"))?.previous, null);
  assert.equal((await docs.page("billing"))?.next, null);
  assert.equal(await docs.page("api"), null);
});

test("search lists matching docs with the line and heading", async () => {
  const docs = createPublicDocs({ dir: await folder() });
  const results = await docs.search("webhook");
  assert.deepEqual(
    results.map((result) => [result.slug, result.heading?.id, result.excerpt]),
    [
      // Code isn't searched for headings, but its line still counts.
      ["billing", "plans", "Set the Stripe webhook secret."],
      ["run-locally", "start", "Then the webhook secret."],
    ],
  );
  assert.equal((await docs.search("Billing"))[0]?.slug, "billing");
  // Names keep their underscores; emphasis loses its marks.
  assert.equal(
    (await docs.search("SECRET_KEY"))[0]?.excerpt,
    "Set STRIPE_SECRET_KEY in emphasis.",
  );
});

test("the routes serve the docs without a sign-in", async () => {
  const app = publicDocsRoutes(createPublicDocs({ dir: await folder() }));
  const index = await app.request("/docs");
  assert.equal(index.status, 200);
  assert.match(index.headers.get("cache-control") ?? "", /public/);
  docsIndexSchema.parse(await index.json());
  const search = await app.request("/docs/search?q=install");
  assert.equal(search.status, 200);
  assert.equal(
    docsSearchSchema.parse(await search.json()).results[0]?.slug,
    "run-locally",
  );
  assert.equal((await app.request("/docs/search?q=x")).status, 400);
  const page = await app.request("/docs/billing");
  assert.equal(page.status, 200);
  assert.equal(docPageSchema.parse(await page.json()).doc.title, "Billing");
  assert.equal((await app.request("/docs/missing")).status, 404);
});

test("the sitemap and llms files list the index and every doc", async () => {
  const entries = await docsSource(
    createPublicDocs({ dir: await folder() }),
  ).entries();
  assert.deepEqual(
    entries.map((entry) => entry.path),
    ["/docs", "/docs/intro", "/docs/run-locally", "/docs/billing"],
  );
  assert.match(entries[3]?.text ?? "", /Stripe webhook secret/);
  assert.deepEqual(
    await docsSource(createPublicDocs({ dir: null })).entries(),
    [],
  );
});

test("a translation in a language folder is served and listed only while the site offers it", async () => {
  const dir = await folder();
  await mkdir(join(dir, "fr"));
  await writeFile(
    join(dir, "fr", "02-run-locally.md"),
    doc(
      "Lancer en local",
      "Démarrer",
      "## Installer\n\nLancez `pnpm install`.",
    ),
  );
  // Not translations: no original with that slug, or not a language.
  await writeFile(
    join(dir, "fr", "09-orphan.md"),
    doc("Orphelin", "Démarrer", "Rien."),
  );
  await mkdir(join(dir, "drafts"));
  await writeFile(
    join(dir, "drafts", "01-intro.md"),
    doc("Draft", "Get started", "Draft."),
  );
  let offered = ["fr", "de"];
  const docs = createPublicDocs({
    dir,
    reload: true,
    languages: async () => ({
      defaultLanguage: "en",
      languages: offered as never,
    }),
  });
  const french = docPageSchema.parse(
    await docs.page("run-locally", { language: "fr" }),
  );
  assert.equal(french.doc.title, "Lancer en local");
  assert.equal(french.doc.source, "docs/public/fr/02-run-locally.md");
  assert.equal(french.language, "fr");
  assert.equal(french.path, "/fr/docs/run-locally");
  // The sidebar is the docs in French; there's none either side.
  assert.deepEqual(
    french.sections.flatMap((section) => section.docs.map((d) => d.slug)),
    ["run-locally"],
  );
  assert.equal(french.previous, null);
  assert.deepEqual(french.alternates, [
    { language: "en", path: "/docs/run-locally", isDefault: true },
    { language: "fr", path: "/fr/docs/run-locally", isDefault: false },
  ]);
  // The original lists its translation; an untranslated doc has none.
  const english = docPageSchema.parse(await docs.page("run-locally"));
  assert.deepEqual(english.alternates, french.alternates);
  assert.equal((await docs.page("intro"))?.alternates, undefined);
  // Untranslated, orphaned, or not a language: no page.
  assert.equal(await docs.page("intro", { language: "fr" }), null);
  assert.equal(await docs.page("orphan", { language: "fr" }), null);
  assert.equal(await docs.page("run-locally", { language: "de" }), null);
  assert.equal(await docs.page("intro", { language: "drafts" }), null);

  const routes = publicDocsRoutes(docs);
  assert.equal(
    (await routes.request("/docs/run-locally?language=fr")).status,
    200,
  );
  assert.equal((await routes.request("/docs/intro?language=fr")).status, 404);

  // The sitemap has the translation, each copy naming the other.
  const entries = await docsSource(docs).entries();
  const translated = entries.find(
    (entry) => entry.path === "/fr/docs/run-locally",
  );
  assert.ok(translated);
  assert.deepEqual(
    translated.alternates?.map((link) => link.hreflang),
    ["en", "fr", "x-default"],
  );
  assert.equal(
    entries.find((entry) => entry.path === "/docs/intro")?.alternates,
    undefined,
  );

  // Turning French off in Site settings takes the copy down.
  offered = ["de"];
  assert.equal(await docs.page("run-locally", { language: "fr" }), null);
  assert.equal(
    (await docsSource(docs).entries()).some((entry) =>
      entry.path.startsWith("/fr/"),
    ),
    false,
  );
});

test("the repo's own docs all parse", async () => {
  const dir = findDocsFolder("public");
  assert.ok(dir, "docs/public is in the repo");
  const files = (await readdir(dir)).filter((file) => file.endsWith(".md"));
  assert.ok(files.length > 0);
  for (const file of files) {
    const source = await readFile(join(dir, file), "utf8");
    const parsed = parseDoc(file, source, new Date());
    assert.ok(parsed, `${file} is a doc`);
    assert.ok(parsed.summary, `${file} has a summary`);
    assert.doesNotMatch(source, /^\s*<[a-z]/m, `${file} has no HTML`);
  }
});

test("the repo's own docs only play the site's clips", async () => {
  // A doc's ::video names a feature's clip (the feature catalogue's) or a
  // clip in demos/published.json, which `pnpm demos:publish --apply`
  // writes; a typo fails here instead of shipping a doc with a hole in it.
  // A clip that isn't published yet is left out until it is.
  const dir = findDocsFolder("public");
  assert.ok(dir, "docs/public is in the repo");
  const published = demosPublishedSchema.parse(
    JSON.parse(
      await readFile(join(dir, "..", "..", "demos", "published.json"), "utf8"),
    ),
  );
  const docs: { source: string; markdown: string }[] = [];
  const read = async (folder: string, prefix: string) => {
    for (const entry of await readdir(folder, { withFileTypes: true })) {
      if (entry.isDirectory())
        await read(join(folder, entry.name), `${prefix}${entry.name}/`);
      else if (entry.name.endsWith(".md"))
        docs.push({
          source: `docs/public/${prefix}${entry.name}`,
          markdown: await readFile(join(folder, entry.name), "utf8"),
        });
    }
  };
  await read(dir, "");
  assert.ok(docs.length > 0);
  assert.deepEqual(checkDocVideos(docs, published), []);
});

test("the home hero's badges link to pages that exist", async () => {
  const dir = findDocsFolder("public");
  assert.ok(dir, "docs/public is in the repo");
  const docs = new Set(
    (await readdir(dir))
      .filter((file) => file.endsWith(".md"))
      .map((file) => file.replace(/^\d+-/, "").replace(/\.md$/, "")),
  );
  const pages = new Set(siteTemplate.map((page) => `/${page.slug}`));
  const anchors = new Set(featureCatalogue.map((feature) => feature.key));
  for (const badge of homeHeroBadges) {
    const doc = badge.href.match(/^\/docs\/([a-z0-9-]+)$/)?.[1];
    // A feature without a page of its own has a section on /features.
    const anchor = badge.href.match(/^\/features#([a-z0-9-]+)$/)?.[1];
    assert.ok(
      doc
        ? docs.has(doc)
        : anchor
          ? anchors.has(anchor)
          : pages.has(badge.href),
      `${badge.label} links to ${badge.href}, which exists`,
    );
  }
});
