import assert from "node:assert/strict";
import test from "node:test";
import {
  commentBodyProblem,
  commentSettingsInputSchema,
} from "@repo/contracts";
import { blockedWordIn, hasLink } from "../../src/modules/comments/service.js";

// Comments on lessons and posts (PRD 101, part B): what a comment may say,
// and what sends one back for approval.

test("a comment is Markdown without headings or images, code allowed", () => {
  assert.equal(
    commentBodyProblem("**Bold**, _italic_ and [a link](https://example.com)"),
    null,
  );
  assert.equal(commentBodyProblem("- one\n- two"), null);
  assert.equal(commentBodyProblem("Run `pnpm dev`"), null);
  assert.equal(commentBodyProblem("```\nnpm run dev\n```"), null);
  assert.ok(commentBodyProblem("# A heading"));
  assert.ok(commentBodyProblem("![a picture](https://example.com/a.png)"));
  assert.equal(commentBodyProblem("   "), "Write something first.");
  assert.ok(commentBodyProblem("x".repeat(4001)));
});

test("blocked words match whole words in any case", () => {
  assert.equal(blockedWordIn("That's darn good", ["Darn"]), "Darn");
  assert.equal(blockedWordIn("DARN.", ["darn"]), "darn");
  assert.equal(blockedWordIn("darning socks", ["darn"]), null);
  assert.equal(blockedWordIn("a (b) c", ["(b)"]), "(b)");
  assert.equal(blockedWordIn("anything", ["", "  "]), null);
  assert.equal(blockedWordIn("Zürich ist schön", ["schön"]), "schön");
});

test("a link is a Markdown link or a bare address", () => {
  assert.equal(hasLink("See [this](https://example.com)"), true);
  assert.equal(hasLink("Go to https://example.com"), true);
  assert.equal(hasLink("Go to www.example.com"), true);
  assert.equal(hasLink("<https://example.com>"), true);
  assert.equal(hasLink("Just words, and a price: $5.00"), false);
  // An address in code isn't a link.
  assert.equal(hasLink("Run `curl https://example.com`"), false);
});

test("settings are saved a field at a time, within their limits", () => {
  assert.equal(
    commentSettingsInputSchema.safeParse({ rateCount: 3 }).success,
    true,
  );
  assert.equal(
    commentSettingsInputSchema.safeParse({ rateCount: 0 }).success,
    false,
  );
  assert.equal(
    commentSettingsInputSchema.safeParse({ posts: "everyone" }).success,
    false,
  );
  assert.equal(
    commentSettingsInputSchema.safeParse({ other: true }).success,
    false,
  );
});
