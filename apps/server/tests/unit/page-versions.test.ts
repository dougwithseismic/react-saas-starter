import assert from "node:assert/strict";
import test from "node:test";
import {
  pageVersionDiff,
  pageVersionListSchema,
  versionChanges,
  versionSummary,
} from "@repo/contracts";

// Page versions (PRD 81, part A): what changed between two published copies.

type Node = {
  type: { resolvedName: string };
  props: Record<string, unknown>;
  nodes: string[];
  parent?: string;
  hidden?: boolean;
  custom?: Record<string, unknown>;
  linkedNodes?: Record<string, string>;
};
const heading = (text: string, parent = "ROOT"): Node => ({
  type: { resolvedName: "Heading" },
  props: { text, level: 2 },
  nodes: [],
  parent,
});
function page(children: Record<string, Node>, order = Object.keys(children)) {
  const top = order.filter((id) => children[id]?.parent === "ROOT");
  return {
    title: "Pricing",
    description: "",
    content: {
      ROOT: {
        type: { resolvedName: "Page" },
        isCanvas: true,
        props: {},
        nodes: top,
      },
      ...children,
    } as Record<string, unknown>,
  };
}
const changesOf = (
  before: ReturnType<typeof page>,
  after: ReturnType<typeof page>,
) => pageVersionDiff(before, after);

test("the same copy has no changes, whatever order its keys are in", () => {
  const before = page({ a: heading("One"), b: heading("Two") });
  const reordered = page(
    {
      b: {
        parent: "ROOT",
        nodes: [],
        props: { level: 2, text: "Two" },
        type: { resolvedName: "Heading" },
      },
      a: heading("One"),
    },
    ["a", "b"],
  );
  assert.deepEqual(changesOf(before, reordered), { blocks: [], fields: [] });
});

test("blocks are matched by id: changed, added, removed", () => {
  const before = page({
    a: heading("One"),
    b: heading("Two"),
    c: heading("Three"),
  });
  const after = page({
    a: heading("One!"),
    b: heading("Two"),
    d: heading("Four"),
  });
  const diff = changesOf(before, after);
  assert.deepEqual(
    [...diff.blocks].sort((x, y) => x.id.localeCompare(y.id)),
    [
      { id: "a", change: "changed" },
      { id: "c", change: "removed" },
      { id: "d", change: "added" },
    ],
  );
  assert.equal(
    versionSummary(versionChanges(diff)),
    "Changed 1 block, added 1 block, removed 1 block",
  );
});

test("hiding a block or renaming it in Layers changes it", () => {
  const before = page({ a: heading("One") });
  const hidden = page({ a: { ...heading("One"), hidden: true } });
  const named = page({
    a: { ...heading("One"), custom: { displayName: "Hero" } },
  });
  assert.deepEqual(changesOf(before, hidden).blocks, [
    { id: "a", change: "changed" },
  ]);
  assert.deepEqual(changesOf(before, named).blocks, [
    { id: "a", change: "changed" },
  ]);
});

test("a block reordered among its siblings moved; the others did not", () => {
  const before = page({
    a: heading("A"),
    b: heading("B"),
    c: heading("C"),
    d: heading("D"),
  });
  const after = page(
    { a: heading("A"), b: heading("B"), c: heading("C"), d: heading("D") },
    ["a", "c", "d", "b"],
  );
  assert.deepEqual(changesOf(before, after).blocks, [
    { id: "b", change: "moved" },
  ]);
});

test("a block moved into another container moved", () => {
  const stack = (children: string[]): Node => ({
    type: { resolvedName: "Stack" },
    props: {},
    nodes: children,
    parent: "ROOT",
  });
  const before = page({ s: stack([]), a: heading("A") });
  const after = page({ s: stack(["a"]), a: heading("A", "s") });
  const diff = changesOf(before, after);
  // The stack's own settings are the same; only its children differ.
  assert.deepEqual(diff.blocks, [{ id: "a", change: "moved" }]);
  assert.equal(versionSummary(versionChanges(diff)), "Moved 1 block");
});

test("a new section counts once, not once per block inside it", () => {
  const section: Node = {
    type: { resolvedName: "Section" },
    props: {},
    nodes: ["x", "y"],
    parent: "ROOT",
  };
  const before = page({ a: heading("A") });
  const after = page({
    a: heading("A"),
    s: section,
    x: heading("X", "s"),
    y: heading("Y", "s"),
  });
  assert.deepEqual(changesOf(before, after).blocks, [
    { id: "s", change: "added" },
  ]);
  // And removing it again counts once too.
  assert.deepEqual(changesOf(after, before).blocks, [
    { id: "s", change: "removed" },
  ]);
});

test("page settings are compared with their defaults filled in", () => {
  const before = page({ a: heading("A") });
  const after = {
    ...page({ a: heading("A") }),
    title: "Plans",
    headCode: "",
    noindex: false,
    inSiteSearch: false,
    shareImage: "/share.png",
  };
  const diff = changesOf(before, after);
  assert.deepEqual(diff.fields, ["title", "shareImage", "inSiteSearch"]);
  assert.equal(
    versionSummary(versionChanges(diff)),
    "Changed title, share image, site search",
  );
});

test("the summary reads like the PRD's example", () => {
  assert.equal(
    versionSummary({
      added: 0,
      changed: 3,
      removed: 0,
      moved: 0,
      fields: ["title"],
    }),
    "Changed 3 blocks, title",
  );
  assert.equal(
    versionSummary({ added: 2, changed: 0, removed: 0, moved: 1, fields: [] }),
    "Added 2 blocks, moved 1 block",
  );
  assert.equal(
    versionSummary({ added: 0, changed: 0, removed: 0, moved: 0, fields: [] }),
    "Published again, no changes",
  );
  assert.equal(
    versionSummary({
      added: 0,
      changed: 0,
      removed: 0,
      moved: 0,
      fields: [],
      first: true,
    }),
    "First publish",
  );
  assert.equal(
    versionSummary({
      added: 0,
      changed: 0,
      removed: 0,
      moved: 0,
      fields: [],
      baseline: true,
    }),
    "Live before history began",
  );
});

test("the version list carries summaries, never content", () => {
  const parsed = pageVersionListSchema.parse({
    keep: 100,
    versions: [
      {
        id: "v1",
        number: 1,
        title: "Pricing",
        slug: "pricing",
        createdAt: new Date().toISOString(),
        publishedBy: null,
        changes: {
          added: 0,
          changed: 0,
          removed: 0,
          moved: 0,
          fields: [],
          first: true,
        },
        summary: "First publish",
        live: true,
        content: { ROOT: {} },
      },
    ],
  });
  assert.equal("content" in (parsed.versions[0] ?? {}), false);
});
