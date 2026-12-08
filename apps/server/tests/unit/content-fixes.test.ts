import assert from "node:assert/strict";
import test from "node:test";
import { showcaseFormIds, showcaseForms, starterCode } from "@repo/contracts";
import {
  asFormerName,
  asReleased,
  type ContentFixResult,
  contentFixes,
  describeContentFixes,
  formerName,
  isReleased,
  productName,
  releasedHash,
  templateText,
} from "../../src/modules/pages/content-fixes.js";
import { describeSitePatch } from "../../src/modules/pages/template-patch.js";

// The answers and the glossary are fixed where they're as the release
// before PRD 133 wrote them (the template's words with the renames undone)
// or as PRD 133 left them (the template's under the former name, PRD 144).
// Each must be that release's words exactly, or the fix never matches.
test("each answer and glossary fix rebuilds the words as released and as PRD 133 left them, which its hashes pin", () => {
  const released = contentFixes.filter(isReleased);
  assert.ok(released.length > 20);
  for (const fix of released) {
    const now = templateText(fix);
    assert.ok(now, `${fix.kind} ${fix.slug} ${fix.field}`);
    const was = asReleased(now);
    assert.notEqual(was, now, `${fix.slug} ${fix.field} changed`);
    assert.match(was, /\b[Tt]he starter\b/, fix.slug);
    assert.doesNotMatch(now, /\b[Tt]he starter\b/, fix.slug);
    assert.equal(releasedHash(was), fix.released, `${fix.slug} ${fix.field}`);
    const formerly = asFormerName(now);
    assert.notEqual(formerly, now, `${fix.slug} ${fix.field} names it`);
    assert.ok(now.includes(productName), fix.slug);
    assert.ok(!now.includes(formerName), fix.slug);
    assert.equal(
      releasedHash(formerly),
      fix.formerly,
      `${fix.slug} ${fix.field} under the former name`,
    );
  }
  // One fix a field.
  const keys = released.map((fix) => `${fix.kind} ${fix.slug} ${fix.field}`);
  assert.equal(new Set(keys).size, keys.length);
});

test("the Get started form's ends are the template's, and were the old feature pages", () => {
  const ends = contentFixes.find((fix) => fix.kind === "form-ends");
  assert.ok(ends?.kind === "form-ends");
  const form = showcaseForms.find(
    (item) => item.id === showcaseFormIds.getStarted,
  );
  assert.equal(ends.form, form?.id);
  assert.equal(ends.now.redirectUrl, starterCode);
  assert.deepEqual(ends.now.routes, form?.definition.settings.routes);
  assert.ok(JSON.stringify(ends.now.routes).includes("/sign-in?demo=1"));
  assert.equal(ends.was.redirectUrl, "/features");
  assert.equal(ends.was.routes.length, 5);
  // The production words it fixes, each to words that differ.
  for (const fix of contentFixes)
    if (fix.kind === "form-field" || fix.kind === "page-text") {
      assert.notEqual(fix.was, fix.now);
      assert.ok(fix.now.includes(productName));
      assert.ok(!fix.now.includes(formerName));
      // What PRD 133 wrote there, under the former name, changes too.
      assert.equal(fix.interim?.length, 1);
      assert.ok(fix.interim?.[0]?.includes(formerName));
    }
});

test("the report lists each fix, and each copy a person changed, which it leaves", () => {
  const results: ContentFixResult[] = [
    {
      label: "its note speaks to visitors",
      where: "/overlays/free-guide",
      fixed: ["draft", "live"],
      edited: [],
    },
    {
      label: "its step 2 paragraph says WithSeismic Starter, spelt right",
      where: "Forms → Get started",
      fixed: ["live"],
      edited: ["draft"],
    },
    {
      label: "its explanation says WithSeismic Starter",
      where: "/glossary/webhook",
      fixed: [],
      edited: ["its only copy"],
    },
  ];
  const dry = describeContentFixes(results, false);
  assert.match(
    dry,
    /^Content fixes: 2 to make, 2 left alone where a person changed the words\./,
  );
  assert.match(
    dry,
    /fix {6}\/overlays\/free-guide: its note speaks to visitors \(draft and live\)/,
  );
  assert.match(
    dry,
    /leave {4}Forms → Get started: its step 2 paragraph says WithSeismic Starter, spelt right \(draft\), as a person changed the words/,
  );
  assert.match(
    dry,
    /leave {4}\/glossary\/webhook: its explanation says WithSeismic Starter, as a person/,
  );
  assert.match(describeContentFixes(results, true), /^Content fixes: 2 made/);
  assert.equal(
    describeContentFixes([], false),
    "Content fixes: none to make. Each is made already or isn't on this site.",
  );
  // In the site patch's report, before its last line.
  const report = describeSitePatch([], { apply: false, fixes: dry });
  assert.ok(report.includes(dry));
  assert.match(report, /Nothing was written/);
});
