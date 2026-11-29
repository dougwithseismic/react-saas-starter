/*
 * Agents' page edits (PRD 58) without a database: the word diff the editor
 * shows, reading a field's text out of a tree, and the propose_page_edit
 * tool handing the edit to the pages module. The database flow is in
 * tests/integration/page-edits.test.ts.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { pageEditInputSchema, wordDiff } from "@repo/contracts";
import { createRegistry } from "../../src/modules/agent-tools/registry.js";
import {
  type AgentToolServices,
  startingTools,
} from "../../src/modules/agent-tools/tools.js";
import { textAt } from "../../src/modules/pages/edits.js";

test("the word diff keeps unchanged words and groups what changed", () => {
  assert.deepEqual(wordDiff("Same text", "Same text"), [
    { kind: "same", text: "Same text" },
  ]);
  assert.deepEqual(wordDiff("", ""), []);
  assert.deepEqual(
    wordDiff("Plans for every team", "Plans for growing teams"),
    [
      { kind: "same", text: "Plans for " },
      { kind: "removed", text: "every team" },
      { kind: "added", text: "growing teams" },
    ],
  );
  assert.deepEqual(wordDiff("", "New"), [{ kind: "added", text: "New" }]);
  assert.deepEqual(wordDiff("Gone", ""), [{ kind: "removed", text: "Gone" }]);
  // Joined back, each side is its text exactly.
  const before = "Start free, then pay per seat.\n\nCancel any time.";
  const after = "Start free, then $12 per seat a month.\n\nCancel any time.";
  const parts = wordDiff(before, after);
  const side = (kind: "added" | "removed") =>
    parts
      .filter((part) => part.kind === "same" || part.kind === kind)
      .map((part) => part.text)
      .join("");
  assert.equal(side("removed"), before);
  assert.equal(side("added"), after);
  // Very long texts fall back to one removed and one added run.
  const long = "word ".repeat(600);
  assert.deepEqual(
    wordDiff(long, `${long}more`).map((part) => part.kind),
    ["removed", "added"],
  );
});

test("textAt reads a string by its field key, or null", () => {
  const tree = {
    hero: {
      props: { title: "Hi", cards: [{ title: "One" }, { title: "Two" }] },
    },
  };
  assert.equal(textAt(tree, "hero:title"), "Hi");
  assert.equal(textAt(tree, "hero:cards.1.title"), "Two");
  assert.equal(textAt(tree, "hero:cards.2.title"), null);
  assert.equal(textAt(tree, "hero:cards"), null);
  assert.equal(textAt(tree, "gone:title"), null);
  assert.equal(textAt(tree, "nokey"), null);
});

test("propose_page_edit writes, is off by default and only stores the edit", async () => {
  const proposed: unknown[][] = [];
  const services = {
    pageEdits: {
      propose: async (...args: unknown[]) => {
        proposed.push(args);
        return {
          id: "edit-1",
          pageId: "p 1",
          page: { title: "Pricing" },
          status: "pending",
          fields: [
            {
              key: "faq:items.0.answer",
              label: "FAQ answer",
              sectionId: "faq",
            },
            { key: "hero:title", label: "Hero title", sectionId: "hero" },
          ],
        };
      },
    },
  } as unknown as AgentToolServices;
  const tool = createRegistry(startingTools(services)).get("propose_page_edit");
  assert.ok(tool);
  assert.equal(tool.audience, "admin");
  assert.equal(tool.annotations.readOnlyHint, false);
  const input = {
    pageId: "p 1",
    baseUpdatedAt: "2026-11-29T10:00:00.000Z",
    edits: [
      {
        sectionId: "hero",
        fields: [{ key: "hero:title", text: "Plans for growing teams" }],
      },
    ],
    note: "Mentions the new Team plan.",
  };
  const result = (await tool.handler(tool.input.parse(input), {
    session: { user: { id: "admin-1" } },
    headers: new Headers(),
  } as never)) as { edit: { id: string }; editor: string; message: string };
  assert.deepEqual(proposed, [["admin-1", input]]);
  assert.equal(result.edit.id, "edit-1");
  assert.equal(result.editor, "/admin/pages/p%201/edit");
  assert.match(result.message, /Proposed 2 changes in 2 sections of "Pricing"/);
  assert.match(result.message, /Nothing changes until a person accepts/);

  // The input needs a base and a note, and text only.
  const bad = (change: Record<string, unknown>) =>
    pageEditInputSchema.safeParse({ ...input, ...change }).success;
  assert.equal(bad({ baseUpdatedAt: "yesterday" }), false);
  assert.equal(bad({ note: " " }), false);
  assert.equal(bad({ edits: [] }), false);
  assert.equal(
    bad({ edits: [{ sectionId: "hero", fields: [{ key: "hero:title" }] }] }),
    false,
  );
  assert.equal(bad({ layout: "two columns" }), false);
});
