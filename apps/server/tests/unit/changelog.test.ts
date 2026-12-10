import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  changelogSchema,
  latestChangelogDate,
  parseChangelog,
} from "@repo/contracts";
import { changelogRoutes } from "../../src/modules/changelog/routes.js";
import { changelogFeed } from "../../src/modules/changelog/rss.js";
import {
  createChangelog,
  findChangelogFile,
} from "../../src/modules/changelog/service.js";

const sample = `# Changelog

## 2026-10-20

### Older entry · Fixed
- One line.

## 2026-10-21

### Creators can be paid through PayPal (PRD 37) · New
- Creators in 58 more countries can join and get paid. Choosing your
  country at sign-up says how we pay there.
- Payouts use \`PayPal\` or **Wise**.
- Try it: Settings → Payouts.

### A heading without a kind
- Ignored, as it isn't an entry.

### Faster pages · Improved
- Pages load sooner.
  Try it: any page.
`;

test("the changelog parses into days and entries, newest first", () => {
  const { days } = parseChangelog(sample);
  assert.deepEqual(
    days.map((day) => day.date),
    ["2026-10-21", "2026-10-20"],
  );
  const [paypal, faster] = days[0]?.entries ?? [];
  assert.equal(days[0]?.entries.length, 2);
  assert.deepEqual(paypal, {
    title: "Creators can be paid through PayPal",
    kind: "New",
    points: [
      "Creators in 58 more countries can join and get paid. Choosing your country at sign-up says how we pay there.",
      "Payouts use `PayPal` or **Wise**.",
    ],
    tryIt: "Settings → Payouts.",
  });
  // A "Try it:" partway through a bullet stays part of it.
  assert.deepEqual(faster?.points, ["Pages load sooner. Try it: any page."]);
  assert.equal(faster?.tryIt, null);
  assert.equal(days[1]?.entries[0]?.kind, "Fixed");
  assert.equal(latestChangelogDate({ days }), "2026-10-21");
  assert.equal(latestChangelogDate(parseChangelog("# Changelog\n")), null);
});

test("the repo's own CHANGELOG.md parses into the public shape", async () => {
  const file = findChangelogFile();
  assert.ok(file, "CHANGELOG.md should be found above the server");
  const text = await readFile(file, "utf8");
  // A merge that left its conflict markers behind.
  assert.doesNotMatch(text, /^(<{7}|\|{7}|={7}|>{7})( |$)/m);
  const changelog = changelogSchema.parse(parseChangelog(text));
  assert.ok(changelog.days.length > 0);
  for (const day of changelog.days)
    for (const entry of day.entries) {
      assert.ok(entry.points.length > 0, `${entry.title} has no bullets`);
      assert.doesNotMatch(entry.title, /PRD/);
    }
});

test("the route serves the file, cached, and an empty list without one", async () => {
  const dir = await mkdtemp(join(tmpdir(), "changelog-"));
  const file = join(dir, "CHANGELOG.md");
  await writeFile(file, sample);
  const response = await changelogRoutes(createChangelog({ file })).request(
    "/changelog",
  );
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "public, max-age=300");
  const body = changelogSchema.parse(await response.json());
  assert.equal(body.days[0]?.entries[0]?.title.startsWith("Creators"), true);

  // Kept after the first read unless reloading.
  const kept = createChangelog({ file });
  await kept.get();
  await writeFile(file, "# Changelog\n");
  assert.equal((await kept.get()).days.length, 2);
  assert.equal(
    (await createChangelog({ file, reload: true }).get()).days.length,
    0,
  );

  const missing = await changelogRoutes(
    createChangelog({ file: join(dir, "missing.md") }),
  ).request("/changelog");
  assert.deepEqual(await missing.json(), { days: [] });
});

test("the changelog feed lists every entry newest first, as plain text", () => {
  const feed = changelogFeed(
    parseChangelog(`# Changelog

## 2026-11-29

### Old links keep working (PRD 41) · Fixed
- Renamed answers send readers to their **new** address.
- Try it: [Answers](/answers).

## 2026-11-20

### Prices & plans · New
- Three plans.
`),
    { origin: "https://example.com", siteName: "Acme" },
  );
  assert.match(feed, /<title>Acme changelog<\/title>/);
  assert.match(
    feed,
    /rel="self" href|href="https:\/\/example.com\/changelog\/rss.xml" rel="self"/,
  );
  const titles = [...feed.matchAll(/<item>\s*<title>([^<]+)</g)].map(
    (m) => m[1],
  );
  assert.deepEqual(titles, ["Old links keep working", "Prices &amp; plans"]);
  assert.match(
    feed,
    /<description>Renamed answers send readers to their new address. Try it: Answers\.<\/description>/,
  );
  assert.match(feed, /<category>Fixed<\/category>/);
  assert.match(feed, /<pubDate>Sun, 29 Nov 2026 12:00:00 GMT<\/pubDate>/);
});
