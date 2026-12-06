import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { agentProposalLimits, mediaUsageSchema } from "@repo/contracts";
import { getTableConfig, PgTable, schema } from "@repo/db";
import { createPublicDocs } from "../../src/modules/docs/service.js";
import { defineApp, withStarterJobs } from "../../src/modules/hooks/define.js";
import { idsNamedIn, inTurn } from "../../src/modules/media/usage-index.js";
import {
  mediaSources,
  unsearched,
} from "../../src/modules/media/usage-sources.js";

// PRD 131: a bulk delete removes every file nothing uses, so the usage
// search has to know every place a file can be kept. Column by column:
// text or JSON is either in a searched table (a source reads the whole
// row) or listed as not searched, with why; a foreign key to media_assets
// is read by a source, by id. A new column or table fails here until
// someone decides.

const holdsText = (type: string) =>
  ["text", "varchar", "json", "jsonb"].some((each) => type.startsWith(each));
const nameOf = (table: PgTable) => getTableConfig(table).name;
const library = nameOf(schema.mediaAssets);

/** A table's columns by what they could keep. */
function columnsOf(table: PgTable) {
  const config = getTableConfig(table);
  const toLibrary = new Set<string>();
  const otherKeys = new Set([
    ...config.columns.filter((column) => column.primary).map((c) => c.name),
    ...config.primaryKeys.flatMap((key) => key.columns.map((c) => c.name)),
  ]);
  for (const key of config.foreignKeys) {
    const { columns, foreignTable } = key.reference();
    for (const column of columns)
      (nameOf(foreignTable) === library ? toLibrary : otherKeys).add(
        column.name,
      );
  }
  return {
    /** Text or JSON that isn't a key: it could keep an address. */
    free: config.columns
      .filter(
        (column) =>
          holdsText(column.getSQLType()) &&
          !otherKeys.has(column.name) &&
          !toLibrary.has(column.name),
      )
      .map((column) => column.name),
    /** Foreign keys to media_assets: a file kept by id. */
    toLibrary: [...toLibrary],
  };
}

const tables = Object.values(schema).filter(
  (value) => value instanceof PgTable,
) as PgTable[];
const sources = mediaSources(agentProposalLimits.days);
const sourceOf = new Map(
  sources.all.map((source) => [nameOf(source.table), source]),
);
const listed = new Map<string, Set<string>>();
for (const group of unsearched)
  for (const [table, columns] of group.tables)
    listed.set(nameOf(table), new Set(columns));

test("every text or JSON column is searched for library files, or listed as not searched with why", () => {
  const undecided: string[] = [];
  for (const table of tables) {
    const name = nameOf(table);
    // A source reads its whole row, so every column it has is covered.
    if (sourceOf.has(name) && sourceOf.get(name)?.addresses !== false) continue;
    for (const column of columnsOf(table).free)
      if (!listed.get(name)?.has(column)) undecided.push(`${name}.${column}`);
  }
  assert.deepEqual(
    undecided.sort(),
    [],
    "Make the table a source (it can keep a /media/ address) or list the column under unsearched with why (apps/server/src/modules/media/usage-sources.ts)",
  );
});

test("every foreign key to media_assets is read by a source, by id", () => {
  const unread: string[] = [];
  for (const table of tables) {
    const name = nameOf(table);
    const ids = new Set(
      (sourceOf.get(name)?.ids ?? []).map((column) => column.name),
    );
    for (const column of columnsOf(table).toLibrary)
      if (!ids.has(column)) unread.push(`${name}.${column}`);
  }
  assert.deepEqual(
    unread.sort(),
    [],
    "Add the column to its source's `ids`: a file kept by id is in use",
  );
});

test("the not-searched list names real columns once, and never a column a source already reads", () => {
  const seen = new Set<string>();
  for (const group of unsearched) {
    assert.ok(group.why.length > 20);
    for (const [table, columns] of group.tables) {
      const name = nameOf(table);
      assert.ok(!seen.has(name), `${name} is listed twice`);
      seen.add(name);
      assert.ok(
        !sourceOf.has(name) || sourceOf.get(name)?.addresses === false,
        `${name} is a source, so its columns are searched`,
      );
      const real = new Set(columnsOf(table).free);
      for (const column of columns)
        assert.ok(real.has(column), `${name}.${column} isn't a text column`);
    }
  }
  const names = sources.all.map((source) => nameOf(source.table));
  assert.deepEqual(
    names.filter((name, index) => names.indexOf(name) !== index),
    [],
  );
});

test("a source that names its rows says where to change them, and every source has a fallback", () => {
  for (const source of sources.all) {
    assert.ok(source.label, nameOf(source.table));
    assert.match(source.edit, /^\/admin\//, nameOf(source.table));
  }
  for (const source of sources.elsewhere)
    assert.ok(source.describe, `${nameOf(source.table)} names its rows`);
  for (const source of sources.core) {
    assert.equal(source.describe, undefined, nameOf(source.table));
    assert.ok(source.yields, `${nameOf(source.table)} says what it names`);
  }
});

test("every source Replace everywhere writes says what its published date means, and a row saved with another names that row's table", () => {
  // Replace everywhere moves `updated_at` on each row it writes, so an
  // editor opened before it is refused its save. Where the table also has
  // `published_at`, someone has to say what that date is: the day a
  // published copy last went live (it moves with a row that was in step,
  // or the row would read as having unpublished changes), or the day the
  // row first went live (it stays).
  const undecided: string[] = [];
  for (const source of sources.all) {
    const name = nameOf(source.table);
    const columns = new Set(
      getTableConfig(source.table).columns.map((column) => column.name),
    );
    const written =
      !source.manual && !source.blocks && source.addresses !== false;
    const dated = columns.has("published_at") && columns.has("updated_at");
    if (written && dated && !source.published) undecided.push(name);
    if (!written || !dated)
      assert.equal(source.published, undefined, `${name} has no such date`);
    if (source.parent) {
      const parent = getTableConfig(source.parent.table);
      const has = new Set(parent.columns.map((column) => column.name));
      assert.ok(has.has("id") && has.has("updated_at"), `${name}'s parent`);
      assert.ok(sourceOf.has(parent.name), `${name}'s parent is a source`);
    }
    // Only a source usages() names itself says where its rows' places are.
    if (source.places) {
      assert.ok(source.yields, name);
      assert.equal(source.describe, undefined, name);
    }
  }
  assert.deepEqual(
    undecided,
    [],
    'Say what `published_at` is on the source: "copy" (a published copy beside a draft) or "first" (the day it first went live), in apps/server/src/modules/media/usage-sources.ts',
  );
  // The record of replacements names files by id and is no place a file
  // shows: it's listed as not searched, and nothing points at the library.
  assert.deepEqual(
    [...(listed.get(nameOf(schema.mediaReplacements)) ?? [])].sort(),
    ["from_id", "to_id"],
  );
  assert.deepEqual(columnsOf(schema.mediaReplacements).toLibrary, []);
});

test("every source that names its rows gives a place Used on can show, whatever the row holds", () => {
  // A row whose every column answers: a string where one is read.
  const row = new Proxy(
    {},
    { get: (_, key) => (typeof key === "string" ? `the ${key}` : undefined) },
  );
  const seen = new Set<string>();
  for (const source of sources.elsewhere) {
    const describe = source.describe as (row: unknown) => object;
    const place = mediaUsageSchema.parse({ path: "", ...describe(row) });
    assert.ok(place.title.trim(), nameOf(source.table));
    assert.ok(place.id, nameOf(source.table));
    assert.match(place.edit, /^\/admin\//, nameOf(source.table));
    assert.notEqual(place.type, "page", nameOf(source.table));
    seen.add(place.type);
  }
  // Each kind of place has a source behind it.
  for (const type of [
    "course",
    "community",
    "term",
    "email",
    "member",
    "order",
  ])
    assert.ok(seen.has(type), type);
});

test("a file is named by its address, a video's media: id, or its place in a bucket", () => {
  const id = "0123456789abcdef0123456789abcdef";
  for (const text of [
    `<img src="/media/${id}/original.jpg">`,
    `::video{src="media:${id}"}`,
    `https://cdn.example.com/${id}/0a1b2c3d/1280.webp`,
    `https://s3.example.com/bucket/${id}/0a1b2c3d/original.mp4?x=1`,
  ])
    assert.deepEqual([...idsNamedIn(text)], [id], text);
  // An id on its own, or beside something that isn't a revision, names
  // nothing.
  for (const text of [id, `${id}/photos/a.jpg`, `/files/${id}.jpg`])
    assert.deepEqual([...idsNamedIn(text)], [], text);
});

test("sources are read a few at a time, in order", async () => {
  let running = 0;
  let most = 0;
  const done = await inTurn([5, 1, 4, 2, 3, 6, 0], 3, async (wait) => {
    running += 1;
    most = Math.max(most, running);
    await new Promise((resolve) => setTimeout(resolve, wait));
    running -= 1;
    return wait * 2;
  });
  assert.deepEqual(done, [10, 2, 8, 4, 6, 12, 0]);
  assert.equal(most, 3);
  assert.deepEqual(await inTurn([], 3, async () => 1), []);
});

test("the docs' videos: a folder that was there and has gone is an error for a delete, and an install without docs has none", async () => {
  const dir = await mkdtemp(join(tmpdir(), "media-docs-"));
  const id = "0123456789abcdef0123456789abcdef";
  const image = "a".repeat(32);
  const pdf = "b".repeat(32);
  const bucket = "c".repeat(32);
  await writeFile(
    join(dir, "01-intro.md"),
    `---\ntitle: Intro\nsummary: One.\nsection: Start\n---\n\n::video{src="media:${id}" title="Intro"}\n\n![A chart](/media/${image}/original.png) and [the guide](/media/${pdf}/original.pdf).\n\n![From the bucket](https://cdn.example.com/${bucket}/0a1b2c3d/1280.webp)\n`,
  );
  const docs = createPublicDocs({ dir, reload: true });
  // The video it plays, the image and the PDF its Markdown names, and an
  // image named by its address in a bucket.
  assert.deepEqual(
    (await docs.videoUses({ strict: true })).flatMap((use) => use.ids).sort(),
    [id, image, pdf, bucket].sort(),
  );
  await rm(dir, { recursive: true, force: true });
  // Not strict, a missing folder is no docs; a delete must know better.
  assert.deepEqual(await docs.videoUses(), []);
  await assert.rejects(docs.videoUses({ strict: true }), /can't be found/);
  // An install that never had the folder, or says it has none.
  assert.deepEqual(
    await createPublicDocs({ dir }).videoUses({ strict: true }),
    [],
  );
  assert.deepEqual(
    await createPublicDocs({ dir: null }).videoUses({ strict: true }),
    [],
  );
});

test("the starter's own jobs run beside the buyer's, and a buyer's job of the same name wins", () => {
  const run = () => {};
  const app = defineApp({ jobs: { nightly: { cron: "0 3 * * *", run } } });
  const withBin = withStarterJobs(app, {
    "media.purge-bin": { cron: "17 * * * *", run },
    nightly: { cron: "5 5 * * *", run },
  });
  assert.deepEqual(
    withBin.jobs.map((job) => [job.name, job.cron]),
    [
      ["nightly", "0 3 * * *"],
      ["media.purge-bin", "17 * * * *"],
    ],
  );
  assert.equal(withBin.job("media.purge-bin")?.cron, "17 * * * *");
  assert.equal(withBin.job("nightly")?.cron, "0 3 * * *");
  assert.equal(app.job("media.purge-bin"), undefined);
});
