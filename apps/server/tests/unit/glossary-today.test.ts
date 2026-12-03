/*
 * Term of the day and the embed snippet (PRD 96, part B), pure: the same
 * term all day, every term once before any repeats, a topic's terms only,
 * the day turning over at midnight in the site's time zone, and a snippet
 * that escapes the term's name.
 */
import assert from "node:assert/strict";
import test from "node:test";
import {
  dateInZone,
  dayNumber,
  glossaryEmbedSnippet,
  stableHash,
  termOfTheDay,
  todayOrder,
} from "@repo/contracts";

const term = (id: string, topics: string[] = []) => ({
  id,
  name: id,
  topics: topics.map((slug) => ({ slug, name: slug })),
});
const terms = Array.from({ length: 7 }, (_, i) =>
  term(`term_${i}`, i % 2 ? ["pricing"] : ["growth"]),
);

test("the same day picks the same term, whatever order the terms come in", () => {
  const day = dayNumber("2026-12-03");
  const first = termOfTheDay(terms, day);
  assert.ok(first);
  assert.equal(termOfTheDay([...terms].reverse(), day)?.id, first.id);
  assert.equal(termOfTheDay(terms, day)?.id, first.id);
  // A hash, not the list's order: stable across runs and runtimes.
  assert.equal(stableHash("term_0"), stableHash("term_0"));
  assert.notEqual(stableHash("term_0"), stableHash("term_1"));
});

test("consecutive days walk through every term before one repeats", () => {
  const start = dayNumber("2026-12-03");
  const seen = Array.from(
    { length: terms.length },
    (_, i) => termOfTheDay(terms, start + i)?.id,
  );
  assert.equal(new Set(seen).size, terms.length);
  // Then round again, in the same order.
  assert.equal(termOfTheDay(terms, start + terms.length)?.id, seen[0]);
  assert.deepEqual(
    seen,
    Array.from(
      { length: terms.length },
      (_, i) => todayOrder(terms)[(start + i) % terms.length]?.id,
    ),
  );
  // Before 1970 too: the index never goes negative.
  assert.ok(termOfTheDay(terms, -3));
});

test("a topic keeps its terms, and nothing published is null", () => {
  const start = dayNumber("2026-12-03");
  const pricing = terms.filter((item) => item.id.match(/[135]$/));
  const seen = new Set(
    Array.from(
      { length: 6 },
      (_, i) => termOfTheDay(terms, start + i, { topic: "pricing" })?.id,
    ),
  );
  assert.deepEqual([...seen].sort(), pricing.map((item) => item.id).sort());
  assert.equal(termOfTheDay(terms, start, { topic: "nowhere" }), null);
  assert.equal(termOfTheDay([], start), null);
  // A blank topic is no topic.
  assert.equal(
    termOfTheDay(terms, start, { topic: "  " })?.id,
    termOfTheDay(terms, start)?.id,
  );
});

test("the day turns over at midnight in the site's time zone", () => {
  // 23:30 UTC on 3 December is already 4 December in Berlin, and still
  // 3 December in New York.
  const late = new Date("2026-12-03T23:30:00Z");
  assert.equal(dateInZone(late, "UTC"), "2026-12-03");
  assert.equal(dateInZone(late, "Europe/Berlin"), "2026-12-04");
  assert.equal(dateInZone(late, "America/New_York"), "2026-12-03");
  // An unknown zone reads as UTC.
  assert.equal(dateInZone(late, "Mars/Olympus"), "2026-12-03");
  assert.equal(dateInZone(late, ""), "2026-12-03");
  assert.equal(
    dayNumber(dateInZone(late, "Europe/Berlin")),
    dayNumber("2026-12-03") + 1,
  );
  assert.equal(dayNumber("1970-01-01"), 0);
  assert.equal(dayNumber("1970-01-02"), 1);
  // So Berlin gets the next day's term before UTC does.
  assert.equal(
    termOfTheDay(terms, dayNumber(dateInZone(late, "Europe/Berlin")))?.id,
    termOfTheDay(terms, dayNumber("2026-12-04"))?.id,
  );
});

test("the embed snippet is an iframe on the site's origin, its title escaped", () => {
  assert.equal(
    glossaryEmbedSnippet("https://example.com", {
      slug: "churn-rate",
      name: 'Churn "rate" <b>',
    }),
    '<iframe src="https://example.com/api/embed/glossary/churn-rate" title="Churn &quot;rate&quot; &lt;b&gt;: definition" width="100%" height="220" style="border:0" loading="lazy"></iframe>',
  );
});
