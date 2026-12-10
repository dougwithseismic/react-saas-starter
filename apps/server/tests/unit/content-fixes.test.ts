import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  launchChecklistLine,
  montageClip,
  overlayFolder,
  showcaseFormIds,
  showcaseForms,
  starterCode,
  templateDownload,
} from "@repo/contracts";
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
      // What PRD 133 wrote there, under the former name, changes too;
      // words it never reached still said "the starter".
      if (fix.interim) {
        assert.equal(fix.interim.length, 1);
        assert.ok(fix.interim[0]?.includes(formerName));
      } else assert.match(fix.was, /\bthe starter\b/);
    }
});

// The follow-ups of 2026-12-09: words that said "the starter" get the
// template's today, which differ only in the name.
test("the launch checklist's and the montage's fixes write the template's words, with the product's name", () => {
  const line = contentFixes.find(
    (fix) => fix.kind === "page-text" && fix.node === "form-1",
  );
  const download = contentFixes.find((fix) => fix.kind === "download-text");
  const montage = contentFixes.find((fix) => fix.kind === "media-alt");
  assert.ok(line?.kind === "page-text");
  assert.ok(download?.kind === "download-text");
  assert.ok(montage?.kind === "media-alt");
  assert.equal(line.slug, `${overlayFolder}/launch-checklist`);
  assert.equal(line.now, launchChecklistLine);
  assert.equal(download.slug, templateDownload.slug);
  assert.equal(download.now, templateDownload.description);
  for (const fix of [line, download, montage]) {
    assert.ok(fix.now.includes(productName));
    assert.doesNotMatch(fix.now, /\b[Tt]he starter\b/);
    assert.equal(
      fix.now
        .replace(
          `a product built on ${productName}`,
          "a product built on the starter",
        )
        .replace(`${productName} in quick cuts`, "The starter in quick cuts"),
      fix.was,
    );
  }
  // The montage's four files, as production's record lists them.
  const published = JSON.parse(
    readFileSync(
      new URL("../../../../demos/published.json", import.meta.url),
      "utf8",
    ),
  ) as Record<string, { alt: string; files: Record<string, { id: string }> }>;
  const clip = published[montageClip.key];
  assert.ok(clip);
  assert.deepEqual(
    [...montage.ids].sort(),
    Object.values(clip.files)
      .map((file) => file.id)
      .sort(),
  );
  // The montage was recorded again (2026-12-10) with words of its own; the
  // fix only rewrites the old words where they're still stored. Either way
  // it names the product.
  assert.ok(clip.alt.includes(productName));
  assert.doesNotMatch(clip.alt, /\b[Tt]he starter\b/);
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
